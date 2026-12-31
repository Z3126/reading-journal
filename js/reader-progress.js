/* 页间阅读器 · 进度保存
 * 离线写入本机；云端登录时单飞合并提交（只保留最新位置），失败后有限次指数退避，
 * 仍未成功则保留在本机暂存，下一次打开这本书或再次翻页时恢复同步。
 */
(function (global) {
  "use strict";

  const OUTBOX_KEY = "yejian-reader-pending-progress-v1";
  const MAX_RETRIES = 4;
  const RETRY_BASE_MS = 1000;
  const RETRY_MAX_MS = 30000;

  // attempt 从 1 开始：1s、2s、4s、8s…，封顶 30s。
  function nextRetryDelay(attempt) {
    const safe = Math.max(1, Number(attempt) || 1);
    return Math.min(RETRY_MAX_MS, RETRY_BASE_MS * Math.pow(2, safe - 1));
  }

  global.YejianReaderProgress = Object.freeze({
    MAX_RETRIES: MAX_RETRIES,
    OUTBOX_KEY: OUTBOX_KEY,
    nextRetryDelay: nextRetryDelay,
    create: function (ctx) {
      const state = ctx.state;
      const nodes = ctx.nodes;
      const API = ctx.API;
      const Library = ctx.Library;

      /* ---------- 本机暂存（按账号隔离） ---------- */

      function outboxOwner() {
        const session = API && typeof API.getSession === "function" ? API.getSession() : null;
        const user = session && session.user;
        return (user && (user.username || user.id)) || "anonymous";
      }

      function readOutbox() {
        try {
          const raw = global.localStorage.getItem(OUTBOX_KEY);
          const parsed = raw ? JSON.parse(raw) : {};
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
          return parsed;
        } catch (error) {
          return {};
        }
      }

      function writeOutbox(outbox) {
        try {
          global.localStorage.setItem(OUTBOX_KEY, JSON.stringify(outbox));
          return true;
        } catch (error) {
          return false;
        }
      }

      function outboxKey(bookId) {
        return outboxOwner() + "|" + bookId;
      }

      function outboxPayload(bookId) {
        const stored = readOutbox()[outboxKey(bookId)];
        if (!stored || typeof stored !== "object") return null;
        if (stored.ebookId !== bookId) return null;
        return ctx.normalizeProgress(stored);
      }

      function rememberOutbox(payload) {
        const normalized = ctx.normalizeProgress(payload);
        if (!normalized) return false;
        const outbox = readOutbox();
        const key = outboxKey(normalized.ebookId);
        const existing = ctx.normalizeProgress(outbox[key]);
        if (!existing || existing.updatedAt <= normalized.updatedAt) {
          outbox[key] = {
            ebookId: normalized.ebookId,
            location: normalized.location,
            percentage: normalized.percentage,
            updatedAt: normalized.updatedAt,
          };
          return writeOutbox(outbox);
        }
        return true;
      }

      function forgetOutbox(bookId) {
        const outbox = readOutbox();
        const key = outboxKey(bookId);
        if (!Object.prototype.hasOwnProperty.call(outbox, key)) return;
        delete outbox[key];
        writeOutbox(outbox);
      }

      /* ---------- 进度保存 ---------- */

      async function loadProgressFor(bookId) {
        if (ctx.isCloudMode()) {
          try {
            const list = await API.getProgress();
            if (!Array.isArray(list)) throw new Error("进度列表格式不正确");
            const next = new Map();
            list.forEach(function (item) {
              const normalized = ctx.normalizeProgress(item);
              if (normalized) next.set(normalized.ebookId, normalized);
            });
            state.cloudProgress = next;
            const serverEntry = next.get(bookId) || null;
            const pendingLocal = outboxPayload(bookId);
            if (pendingLocal && (!serverEntry || pendingLocal.updatedAt > serverEntry.updatedAt)) {
              // 上次没同步成功的本机进度比云端新：先用它继续阅读，并重新提交。
              next.set(bookId, pendingLocal);
              queueCloudSave(pendingLocal);
              return pendingLocal;
            }
            if (pendingLocal) forgetOutbox(bookId);
            return serverEntry;
          } catch (error) {
            if (state.readerOpen && state.currentBookId === bookId) {
              nodes.syncState.textContent = "云端进度未读取，先从头开始";
            }
            return null;
          }
        }
        return ctx.readLocalProgress().get(bookId) || null;
      }

      function scheduleProgressSave() {
        global.clearTimeout(state.progressTimer);
        state.progressTimer = global.setTimeout(saveProgressNow, ctx.isCloudMode() ? 750 : 300);
      }

      function setSyncText(payload, text) {
        if (state.readerOpen && state.currentBookId === payload.ebookId) {
          nodes.syncState.textContent = text;
        }
      }

      function queueCloudSave(payload) {
        state.cloudSaveSeq += 1;
        state.pendingCloudSave = { payload: payload, seq: state.cloudSaveSeq };
        // 新的位置是一次新的开始：清掉旧的退避计时与失败计数。
        global.clearTimeout(state.cloudRetryTimer);
        state.cloudRetryTimer = 0;
        state.cloudSaveAttempt = 0;
        if (!ctx.isCloudMode()) {
          state.pendingCloudSave = null;
          return;
        }
        rememberOutbox(payload);
        setSyncText(payload, "正在同步…");
        // 已有请求在途时不追加 Promise 链：它结束后只取 state.pendingCloudSave 里的最新位置。
        sendLatestCloudSave();
      }

      function sendLatestCloudSave() {
        if (state.cloudSaveInFlight) return;
        const pending = state.pendingCloudSave;
        if (!pending || !ctx.isCloudMode()) {
          state.pendingCloudSave = null;
          return;
        }
        const payload = pending.payload;
        const session = state.cloudSaveSession;
        state.pendingCloudSave = null;
        state.cloudSaveInFlight = true;
        let request;
        try {
          request = API.saveProgress(payload.ebookId, {
            location: payload.location,
            percentage: payload.percentage,
          });
        } catch (error) {
          request = Promise.reject(error);
        }
        Promise.resolve(request).then(
          function (server) {
            if (session !== state.cloudSaveSession) return;
            state.cloudSaveInFlight = false;
            state.cloudSaveAttempt = 0;
            const saved = ctx.normalizeProgress(Object.assign({}, payload, server || {}));
            if (saved) state.cloudProgress.set(payload.ebookId, saved);
            const pendingNewer =
              state.pendingCloudSave &&
              state.pendingCloudSave.payload.ebookId === payload.ebookId &&
              state.pendingCloudSave.payload.updatedAt >= payload.updatedAt;
            if (!pendingNewer) {
              forgetOutbox(payload.ebookId);
              setSyncText(payload, "已同步到云端");
            }
            sendLatestCloudSave();
          },
          function (error) {
            if (session !== state.cloudSaveSession) return;
            state.cloudSaveInFlight = false;
            onCloudSaveFailed(payload, error);
          },
        );
      }

      function onCloudSaveFailed(payload, error) {
        void error;
        if (!ctx.isCloudMode()) {
          state.pendingCloudSave = null;
          global.clearTimeout(state.cloudRetryTimer);
          state.cloudRetryTimer = 0;
          return;
        }
        state.cloudSaveAttempt += 1;
        // 失败位置已在请求前写入本机暂存；如果期间有更新的位置在等待，直接提交最新的。
        if (state.pendingCloudSave) {
          state.cloudSaveAttempt = 0;
          sendLatestCloudSave();
          return;
        }
        if (state.cloudSaveAttempt > MAX_RETRIES) {
          global.clearTimeout(state.cloudRetryTimer);
          state.cloudRetryTimer = 0;
          setSyncText(payload, "云端保存失败，已保存在本机，稍后重新打开可恢复");
          return;
        }
        const delay = nextRetryDelay(state.cloudSaveAttempt);
        setSyncText(
          payload,
          "云端保存失败，" +
            Math.round(delay / 1000) +
            " 秒后重试（第 " +
            state.cloudSaveAttempt +
            "/" +
            MAX_RETRIES +
            " 次）",
        );
        global.clearTimeout(state.cloudRetryTimer);
        state.cloudRetryTimer = global.setTimeout(function () {
          state.cloudRetryTimer = 0;
          if (!ctx.isCloudMode()) {
            state.pendingCloudSave = null;
            return;
          }
          if (state.cloudSaveInFlight) return;
          if (!state.pendingCloudSave) {
            state.pendingCloudSave = { payload: payload, seq: state.cloudSaveSeq };
          }
          sendLatestCloudSave();
        }, delay);
      }

      // 关闭阅读器或切回离线时调用：停止所有计时器，让在途请求的结果不再影响状态。
      function resetProgressSync() {
        global.clearTimeout(state.progressTimer);
        state.progressTimer = 0;
        global.clearTimeout(state.cloudRetryTimer);
        state.cloudRetryTimer = 0;
        state.cloudSaveSession += 1;
        state.cloudSaveInFlight = false;
        state.pendingCloudSave = null;
        state.cloudSaveAttempt = 0;
        state.cloudSaveSeq += 1;
      }

      function saveProgressNow() {
        global.clearTimeout(state.progressTimer);
        state.progressTimer = 0;
        const bookId = state.activeProgress.ebookId;
        if (!bookId || !Library.find(bookId) || !state.activeProgress.location) return;
        const payload = {
          ebookId: bookId,
          location: ctx.normalizeLocation(state.activeProgress.location),
          percentage: ctx.normalizePercentage(state.activeProgress.percentage),
          updatedAt: Date.now(),
        };
        state.activeProgress.updatedAt = payload.updatedAt;

        if (!ctx.isCloudMode()) {
          const map = ctx.readLocalProgress();
          map.set(bookId, payload);
          const saved = ctx.writeLocalProgress(map);
          if (state.readerOpen && state.currentBookId === bookId) {
            nodes.syncState.textContent = saved ? "已保存到本机" : "本机存储不可用";
          }
          return;
        }

        state.cloudProgress.set(bookId, payload);
        queueCloudSave(payload);
      }

      function handleUnauthorized() {
        if (!state.readerOpen || !state.currentBookId) return;
        const id = state.currentBookId;
        state.notesRevision += 1;
        ctx.clearHighlights();
        state.currentNotes = ctx.readLocalNotes().filter(function (note) {
          return note.ebookId === id;
        });
        state.editingNoteId = null;
        ctx.renderNotes();
        ctx.updateNoteCount();
        ctx.applyHighlights();
        nodes.syncState.textContent = "登录已过期，已切回本机保存";
        // 停止云端重试；把眼前的位置留成本机进度，同时记入该账号的待同步暂存。
        resetProgressSync();
        if (state.activeProgress.location) {
          state.activeProgress.updatedAt = Date.now();
          rememberOutbox(state.activeProgress);
          saveProgressNow();
        }
      }

      return {
        loadProgressFor: loadProgressFor,
        scheduleProgressSave: scheduleProgressSave,
        queueCloudSave: queueCloudSave,
        resetProgressSync: resetProgressSync,
        saveProgressNow: saveProgressNow,
        handleUnauthorized: handleUnauthorized,
      };
    },
  });
})(typeof window !== "undefined" ? window : globalThis);
