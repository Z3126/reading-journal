/* 页间阅读器 · 打开、加载与关闭
 * 负责 EPUB 引擎生命周期、目录/章节定位与进度 UI 更新。
 */
(function (global) {
  "use strict";

  global.YejianReaderLifecycle = Object.freeze({
    create: function (ctx) {
      const state = ctx.state;
      const nodes = ctx.nodes;
      const Library = ctx.Library;

      /* ---------- 阅读器生命周期 ---------- */

      function updateProgressUI() {
        const percentage = ctx.clampPercentage(state.activeProgress.percentage);
        nodes.progressFill.style.width = percentage + "%";
        nodes.progressTrack.setAttribute("aria-valuenow", String(percentage));
        nodes.progressTrack.setAttribute("aria-valuetext", ctx.formatPercentage(percentage));
        nodes.percent.textContent = ctx.formatPercentage(percentage);
      }

      function setLoading(visible, message) {
        nodes.loading.hidden = !visible;
        if (message) nodes.loadingText.textContent = message;
      }

      function setNotesOpen(open) {
        state.notesOpen = Boolean(open);
        nodes.shell.classList.toggle("notes-open", state.notesOpen);
        nodes.toggle.setAttribute("aria-expanded", String(state.notesOpen));
      }

      function resetComposer() {
        state.pendingSelection = null;
        nodes.selectionPreview.hidden = true;
        nodes.selectionExcerpt.textContent = "";
        nodes.comment.value = "";
        nodes.noteStatus.textContent = "";
        updateCommentCount();
        updateComposerButtons();
      }

      function updateCommentCount() {
        nodes.commentCount.textContent = nodes.comment.value.length + " / " + ctx.COMMENT_MAX;
      }

      function updateComposerButtons() {
        nodes.saveNote.disabled = state.composerBusy || !state.pendingSelection;
        nodes.saveNote.textContent = state.composerBusy ? "保存中…" : "保存摘录";
      }

      function updateNoteCount() {
        nodes.noteCount.textContent = String(state.currentNotes.length);
      }

      // ePub.js 0.3.93 的 Section.destroy() 会把 section.hooks 整个置空。关闭阅读器时若某章节的加载
      // Promise 尚未返回，它随后执行 this.hooks.content.trigger 会抛 TypeError（WebKit 可复现）。
      // 销毁前保留一个已清空、不再注入任何内容的钩子壳，让在途加载安静结束，不影响销毁行为。
      function detachPendingSectionHooks(engine) {
        const items = engine && engine.spine && engine.spine.spineItems;
        if (!Array.isArray(items)) return;
        items.forEach(function (section) {
          if (!section || !section.hooks || typeof section.destroy !== "function") return;
          const hooks = section.hooks;
          const originalDestroy = section.destroy;
          section.destroy = function () {
            originalDestroy.call(this);
            if (hooks.content && typeof hooks.content.clear === "function") hooks.content.clear();
            if (hooks.serialize && typeof hooks.serialize.clear === "function")
              hooks.serialize.clear();
            this.hooks = hooks;
          };
        });
      }

      function destroyEngine() {
        ctx.clearHighlights();
        if (state.rendition) {
          try {
            state.rendition.destroy();
          } catch (error) {
            /* already torn down */
          }
          state.rendition = null;
        }
        const engine = state.engine;
        const locationsTask = state.locationsTask;
        state.engine = null;
        state.locationsTask = null;
        const releaseEngine = () => {
          if (!engine) return;
          try {
            detachPendingSectionHooks(engine);
            engine.destroy();
          } catch (error) {
            /* already torn down */
          }
        };
        if (engine) {
          // ePub.js 的 locations.generate() 在书被销毁后仍会继续访问位置数组，产生无人接收的 Promise 拒绝。
          // 视图已同步移除；引擎本体等这一轮位置生成结束后再销毁，避免关闭阅读器时暴露出该竞态。
          if (locationsTask) locationsTask.then(releaseEngine, releaseEngine);
          else releaseEngine();
        }
        nodes.viewer.replaceChildren();
        state.locationsReady = false;
      }

      function showReaderError(error) {
        setLoading(false);
        nodes.error.hidden = false;
        nodes.errorText.textContent =
          "请检查是否通过本地 HTTP 服务访问页面，并确认 assets/ebooks/ 中的 EPUB 文件完整。原始信息：" +
          ctx.friendlyError(error);
        nodes.syncState.textContent = ctx.isCloudMode() ? "云端阅读" : "本机保存";
      }

      function openBook(id) {
        const book = Library.find(id);
        if (!book || state.readerOpen) return;

        state.lastFocused =
          document.activeElement instanceof HTMLElement ? document.activeElement : null;
        state.currentBookId = id;
        state.readerOpen = true;
        state.notesRevision = 0;
        state.editingNoteId = null;
        state.currentNotes = [];
        state.activeProgress = { ebookId: id, location: "", percentage: 0, updatedAt: 0 };
        state.highlightedLocations = new Set();

        nodes.title.textContent = book.title;
        nodes.originalTitle.textContent = book.originalTitle;
        nodes.chapterLabel.textContent = "";
        nodes.prev.disabled = true;
        nodes.next.disabled = true;
        nodes.error.hidden = true;
        nodes.syncState.textContent = ctx.isCloudMode() ? "正在读取云端进度…" : "本机保存";
        nodes.notesHint.textContent =
          "在书页上划选一句话，它就会出现在这里。你还可以在旁边写下自己的批注。";
        resetComposer();
        ctx.renderNotes();
        updateProgressUI();
        setNotesOpen(global.matchMedia("(min-width: 921px)").matches);

        nodes.shell.hidden = false;
        document.body.classList.add("reader-open");
        if (nodes.pageShell) nodes.pageShell.inert = true;
        nodes.back.focus({ preventScroll: true });
        loadBook(book);
      }

      async function loadBook(book) {
        const token = ++state.loadToken;
        destroyEngine();
        nodes.error.hidden = true;
        setLoading(true, "正在翻开书页…");
        nodes.syncState.textContent = ctx.isCloudMode() ? "正在读取云端进度…" : "本机保存";

        const revisionAtStart = state.notesRevision;
        const notesPromise = ctx.loadNotesFor(book.id);
        const savedProgress = await ctx.loadProgressFor(book.id);
        if (token !== state.loadToken) return;

        if (savedProgress) {
          state.activeProgress = {
            ebookId: book.id,
            location: ctx.normalizeLocation(savedProgress.location),
            percentage: ctx.normalizePercentage(savedProgress.percentage),
            updatedAt: Number(savedProgress.updatedAt) || 0,
          };
        } else {
          state.activeProgress = { ebookId: book.id, location: "", percentage: 0, updatedAt: 0 };
        }
        updateProgressUI();

        notesPromise.then(function (result) {
          if (token !== state.loadToken || state.notesRevision !== revisionAtStart) return;
          state.currentNotes = result.notes;
          state.editingNoteId = null;
          ctx.renderNotes();
          updateNoteCount();
          if (result.error) nodes.noteStatus.textContent = result.error;
          ctx.applyHighlights();
        });

        try {
          if (typeof global.ePub !== "function") throw new Error("EPUB 阅读引擎未能载入");
          const fileUrl = new URL(book.file, global.location.href).href;
          const nextEngine = global.ePub(fileUrl);
          state.engine = nextEngine;
          await nextEngine.ready;
          if (token !== state.loadToken) return;

          setLoading(true, "正在排版书页…");
          const nextRendition = nextEngine.renderTo(nodes.viewer, {
            flow: "paginated",
            width: "100%",
            height: "100%",
            spread: "none",
            minSpreadWidth: 1200,
            // 内置公版 EPUB 只需要排版与文本选择：不给书内 iframe 执行脚本或弹窗的能力。
            allowScriptedContent: false,
            allowPopups: false,
          });
          state.rendition = nextRendition;
          nextRendition.themes.default(ctx.PAPER_THEME);
          ctx.applyRenditionFontSize(nextRendition);
          nextRendition.on("relocated", handleRelocated);
          nextRendition.on("selected", ctx.handleSelected);
          nextRendition.on("keyup", ctx.handleRenditionKeyup);

          let firstDisplayError = null;
          try {
            await nextRendition.display(state.activeProgress.location || undefined);
          } catch (error) {
            firstDisplayError = error;
          }
          if (token !== state.loadToken) return;
          if (firstDisplayError) {
            if (!state.activeProgress.location) throw firstDisplayError;
            // 旧位置可能来自损坏或不兼容的记录，回到卷首，不影响继续阅读。
            state.activeProgress.location = "";
            state.activeProgress.percentage = 0;
            updateProgressUI();
            await nextRendition.display();
            if (token !== state.loadToken) return;
          }

          setLoading(false);
          ctx.applyHighlights();
          refreshProgressFromCurrent();

          // 生成全书位置表后，把页码位置换算为可比较的百分比。生成期间不提前覆盖旧进度。
          const locationsTask = nextEngine.locations.generate(1450);
          state.locationsTask = locationsTask;
          try {
            await locationsTask;
          } catch (error) {
            if (state.locationsTask === locationsTask) state.locationsTask = null;
            state.locationsReady = true;
            if (token === state.loadToken) refreshProgressFromCurrent(true);
            return;
          }
          if (state.locationsTask === locationsTask) state.locationsTask = null;
          if (token !== state.loadToken) return;
          state.locationsReady = true;
          refreshProgressFromCurrent();
        } catch (error) {
          if (token !== state.loadToken) return;
          showReaderError(error);
        }
      }

      function fallbackPercentage(location) {
        try {
          const spine = state.engine.spine.spineItems;
          if (!spine.length) return 0;
          const href = location && location.start ? location.start.href : "";
          let index = spine.findIndex(function (item) {
            return item.href === href;
          });
          if (index < 0)
            index = spine.findIndex(function (item) {
              return item.href && href && (item.href.endsWith(href) || href.endsWith(item.href));
            });
          if (index < 0) return 0;
          return spine.length <= 1 ? 0 : (index / spine.length) * 100;
        } catch (error) {
          return 0;
        }
      }

      function refreshProgressFromCurrent(allowFallback) {
        if (!state.readerOpen || !state.rendition || !state.engine) return;
        let location;
        try {
          location = state.rendition.currentLocation();
        } catch (error) {
          location = null;
        }
        if (!location || !location.start || !location.start.cfi) return;
        const cfi = ctx.normalizeLocation(location.start.cfi);
        let percentage = NaN;
        try {
          if (state.engine.locations && state.engine.locations.length()) {
            percentage = Number(state.engine.locations.percentageFromCfi(cfi)) * 100;
          }
        } catch (error) {
          percentage = NaN;
        }
        if (!Number.isFinite(percentage)) {
          if (!allowFallback) return;
          percentage = fallbackPercentage(location);
        }
        state.activeProgress.location = cfi;
        state.activeProgress.percentage = ctx.normalizePercentage(percentage);
        state.activeProgress.updatedAt = Date.now();
        updateProgressUI();
        updateTurnButtons(location);
        ctx.scheduleProgressSave();
      }

      function chapterFor(location) {
        if (!location || !location.start) return "";
        let label = "";
        try {
          const nav =
            state.engine &&
            state.engine.navigation &&
            state.engine.navigation.get(location.start.href);
          if (nav && nav.label) label = String(nav.label);
        } catch (error) {
          label = "";
        }
        if (!label) {
          // 目录项常带 #片段，实际翻页位置只有章节文件；按同一文件回退匹配目录标题。
          try {
            const target = String(location.start.href || "").split("#")[0];
            const queue = (
              state.engine.navigation && state.engine.navigation.toc
                ? state.engine.navigation.toc
                : []
            ).slice();
            while (queue.length && !label) {
              const item = queue.shift();
              if (!item) continue;
              const itemHref = String(item.href || "").split("#")[0];
              if (
                target &&
                itemHref &&
                (itemHref === target ||
                  itemHref.endsWith("/" + target) ||
                  target.endsWith("/" + itemHref))
              ) {
                if (item.label) label = String(item.label);
              }
              if (Array.isArray(item.subitems)) queue.push.apply(queue, item.subitems);
            }
          } catch (error) {
            label = "";
          }
        }
        if (label) return label.replace(/\s+/g, " ").trim();
        if (!label && location.start.href) {
          label = String(location.start.href)
            .split("/")
            .pop()
            .replace(/\.(x?html?|xml)$/i, "")
            .replace(/[_-]+/g, " ");
        }
        // 有些 Gutenberg 出版物把卷首拆成 wrap0000 这类包装文件；不要把它当成章节名展示给读者。
        if (/^(wrap\d+|cover|coverpage|titlepage|titlewrapper)$/i.test(label.replace(/\s+/g, ""))) {
          return location.start.index === 0 ? "卷首" : "";
        }
        return label.replace(/\s+/g, " ").trim();
      }

      function updateTurnButtons(location) {
        const atStart = !location || Boolean(location.atStart);
        const atEnd = !location || Boolean(location.atEnd);
        nodes.prev.disabled = atStart;
        nodes.next.disabled = atEnd;
      }

      function handleRelocated(location) {
        if (!state.readerOpen || !location || !location.start) return;
        const chapter = chapterFor(location);
        nodes.chapterLabel.textContent = chapter;
        labelRenditionFrames();
        updateTurnButtons(location);
        if (!state.locationsReady) return;
        const cfi = ctx.normalizeLocation(location.start.cfi);
        let percentage = NaN;
        try {
          if (state.engine.locations && state.engine.locations.length()) {
            percentage = Number(state.engine.locations.percentageFromCfi(cfi)) * 100;
          }
        } catch (error) {
          percentage = NaN;
        }
        if (!Number.isFinite(percentage)) percentage = fallbackPercentage(location);
        state.activeProgress.location = cfi;
        state.activeProgress.percentage = ctx.normalizePercentage(percentage);
        state.activeProgress.updatedAt = Date.now();
        updateProgressUI();
        ctx.scheduleProgressSave();
      }

      function labelRenditionFrames() {
        const title = "《" + nodes.title.textContent + "》正文";
        Array.prototype.forEach.call(nodes.viewer.querySelectorAll("iframe"), function (frame) {
          if (frame.title !== title) frame.title = title;
        });
      }

      return {
        updateProgressUI: updateProgressUI,
        setLoading: setLoading,
        setNotesOpen: setNotesOpen,
        resetComposer: resetComposer,
        updateCommentCount: updateCommentCount,
        updateComposerButtons: updateComposerButtons,
        updateNoteCount: updateNoteCount,
        destroyEngine: destroyEngine,
        showReaderError: showReaderError,
        openBook: openBook,
        loadBook: loadBook,
        fallbackPercentage: fallbackPercentage,
        refreshProgressFromCurrent: refreshProgressFromCurrent,
        chapterFor: chapterFor,
        updateTurnButtons: updateTurnButtons,
        handleRelocated: handleRelocated,
      };
    },
  });
})(typeof window !== "undefined" ? window : globalThis);
