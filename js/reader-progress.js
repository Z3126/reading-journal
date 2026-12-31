/* 页间阅读器 · 进度保存
 * 离线写入本机，云端登录时按序同步并处理失效回退。
 */
(function (global) {
  "use strict";

  global.YejianReaderProgress = Object.freeze({
    create: function (ctx) {
      const state = ctx.state;
      const nodes = ctx.nodes;
      const API = ctx.API;
      const Library = ctx.Library;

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
            return next.get(bookId) || null;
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

      function queueCloudSave(payload) {
        const seq = ++state.cloudSaveSeq;
        global.clearTimeout(state.cloudRetryTimer);
        if (state.readerOpen && state.currentBookId === payload.ebookId)
          nodes.syncState.textContent = "正在同步…";
        state.cloudSaveChain = state.cloudSaveChain
          .catch(function () {})
          .then(function () {
            if (!ctx.isCloudMode()) throw new Error("__local_mode__");
            return API.saveProgress(payload.ebookId, {
              location: payload.location,
              percentage: payload.percentage,
            });
          })
          .then(function (server) {
            if (seq !== state.cloudSaveSeq) return;
            const saved = ctx.normalizeProgress(Object.assign({}, payload, server || {}));
            state.cloudProgress.set(payload.ebookId, saved || payload);
            if (state.readerOpen && state.currentBookId === payload.ebookId)
              nodes.syncState.textContent = "已同步到云端";
          })
          .catch(function (error) {
            if (error && error.message === "__local_mode__") return;
            if (seq === state.cloudSaveSeq && ctx.isCloudMode()) {
              if (state.readerOpen && state.currentBookId === payload.ebookId) {
                nodes.syncState.textContent = "云端保存失败，稍后重试";
              }
              global.clearTimeout(state.cloudRetryTimer);
              state.cloudRetryTimer = global.setTimeout(function () {
                if (ctx.isCloudMode()) queueCloudSave(payload);
              }, 3200);
            }
          });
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
        // 保留眼前正在读的位置，把后续进度写入当前浏览器的离线记录。
        if (state.activeProgress.location) saveProgressNow();
      }

      return {
        loadProgressFor: loadProgressFor,
        scheduleProgressSave: scheduleProgressSave,
        queueCloudSave: queueCloudSave,
        saveProgressNow: saveProgressNow,
        handleUnauthorized: handleUnauthorized,
      };
    },
  });
})(typeof window !== "undefined" ? window : globalThis);
