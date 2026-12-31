/* 页间数字阅览室（入口）：本地 EPUB 渲染、阅读进度、原文摘录与页边批注。
 * 离线时只读写本机；连接并登录云端后，改由个人账号保存。
 * 核心工具、阅览室、生命周期、进度与批注分别位于 js/reader-*.js。
 */
(function (global) {
  "use strict";

  const nodes = global.YejianReaderDom.create();
  if (!nodes.shell || !nodes.grid) return;

  const API = global.YejianAPI;
  const Library = global.YejianEbooks;
  const state = {};
  const ctx = { API: API, Library: Library, nodes: nodes, state: state };
  Object.assign(ctx, global.YejianReaderCore.create(ctx));
  Object.assign(state, ctx.createInitialState());
  Object.assign(ctx, global.YejianReaderRoom.create(ctx));
  Object.assign(ctx, global.YejianReaderLifecycle.create(ctx));
  Object.assign(ctx, global.YejianReaderProgress.create(ctx));
  Object.assign(ctx, global.YejianReaderNotes.create(ctx));

  /* ---------- 翻页、键盘与关闭 ---------- */

  async function turnPage(direction) {
    if (!state.rendition || !state.readerOpen) return;
    try {
      if (direction > 0) await state.rendition.next();
      else await state.rendition.prev();
    } catch (error) {
      // 到达首尾时 ePub.js 会拒绝多余的翻页，不当作故障。
    }
  }

  function isEditableTarget(target) {
    return Boolean(
      target &&
      target.closest &&
      target.closest("input, textarea, select, [contenteditable='true']"),
    );
  }

  function handleRenditionKeyup(event) {
    if (!state.readerOpen || !event) return;
    if (event.key === "ArrowLeft" && !isEditableTarget(event.target)) turnPage(-1);
    if (event.key === "ArrowRight" && !isEditableTarget(event.target)) turnPage(1);
  }

  function readerFocusables() {
    return Array.prototype.slice
      .call(
        nodes.shell.querySelectorAll(
          "button:not([disabled]), a[href], textarea:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex='-1'])",
        ),
      )
      .filter(function (item) {
        return !item.hidden && item.getClientRects().length > 0;
      });
  }

  function handleGlobalKeydown(event) {
    if (!state.readerOpen) return;
    if (event.key === "Escape") {
      event.preventDefault();
      closeReader();
      return;
    }
    if (event.key === "Tab") {
      const items = readerFocusables();
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
      return;
    }
    if (!isEditableTarget(event.target)) {
      if (event.key === "ArrowLeft" && !event.altKey && !event.metaKey && !event.ctrlKey) {
        event.preventDefault();
        turnPage(-1);
      } else if (event.key === "ArrowRight" && !event.altKey && !event.metaKey && !event.ctrlKey) {
        event.preventDefault();
        turnPage(1);
      }
    }
  }

  function closeReader() {
    if (!state.readerOpen) return;
    ctx.saveProgressNow();
    // 最后的位置已经提交（或写入本机暂存），关闭后不再保留任何重试计时器。
    ctx.resetProgressSync();
    const closedBookId = state.currentBookId;
    state.loadToken += 1;
    state.readerOpen = false;
    state.currentBookId = null;
    state.editingNoteId = null;
    state.pendingSelection = null;
    ctx.destroyEngine();
    nodes.shell.hidden = true;
    nodes.shell.classList.remove("notes-open");
    document.body.classList.remove("reader-open");
    if (nodes.pageShell) nodes.pageShell.inert = false;
    state.currentNotes = [];
    ctx.renderRoom();
    const freshTrigger = nodes.grid.querySelector('[data-open-ebook="' + closedBookId + '"]');
    const target =
      state.lastFocused && state.lastFocused.isConnected ? state.lastFocused : freshTrigger;
    if (target) target.focus({ preventScroll: true });
    state.lastFocused = null;
  }

  /* ---------- 事件绑定 ---------- */

  nodes.grid.addEventListener("click", function (event) {
    const trigger =
      event.target instanceof Element ? event.target.closest("button[data-open-ebook]") : null;
    if (!trigger) return;
    ctx.openBook(trigger.dataset.openEbook);
  });

  nodes.back.addEventListener("click", closeReader);
  if (nodes.fontSmaller) {
    nodes.fontSmaller.addEventListener("click", function () {
      const index = ctx.FONT_LEVELS.indexOf(state.fontSizeLevel);
      if (index > 0) ctx.setFontLevel(ctx.FONT_LEVELS[index - 1]);
    });
  }
  if (nodes.fontLarger) {
    nodes.fontLarger.addEventListener("click", function () {
      const index = ctx.FONT_LEVELS.indexOf(state.fontSizeLevel);
      if (index < ctx.FONT_LEVELS.length - 1) ctx.setFontLevel(ctx.FONT_LEVELS[index + 1]);
    });
  }
  nodes.toggle.addEventListener("click", function () {
    ctx.setNotesOpen(!state.notesOpen);
  });
  nodes.notesClose.addEventListener("click", function () {
    ctx.setNotesOpen(false);
    nodes.toggle.focus({ preventScroll: true });
  });
  nodes.prev.addEventListener("click", function () {
    turnPage(-1);
  });
  nodes.next.addEventListener("click", function () {
    turnPage(1);
  });
  nodes.retry.addEventListener("click", function () {
    const book = Library.find(state.currentBookId);
    if (book && state.readerOpen) ctx.loadBook(book);
  });
  nodes.comment.addEventListener("input", ctx.updateCommentCount);
  nodes.saveNote.addEventListener("click", ctx.saveNewNote);
  nodes.notesList.addEventListener("click", function (event) {
    const trigger =
      event.target instanceof Element ? event.target.closest("button[data-note-action]") : null;
    if (!trigger) return;
    const holder = trigger.closest(".reader-note");
    if (!holder) return;
    const id = holder.dataset.noteId;
    const action = trigger.dataset.noteAction;
    if (action === "edit") ctx.startEditNote(id);
    if (action === "cancel-edit") {
      state.editingNoteId = null;
      ctx.renderNotes();
    }
    if (action === "save-edit") ctx.saveEditedNote(id);
    if (action === "delete") ctx.deleteNote(id);
  });
  document.addEventListener("keydown", handleGlobalKeydown);
  global.addEventListener("yejian:unauthorized", ctx.handleUnauthorized);

  ctx.handleRenditionKeyup = handleRenditionKeyup;
  global.YejianReader = Object.freeze({ refresh: ctx.refresh, open: ctx.openBook });

  // 先渲染本地馆藏，不等待网络；页面进入阅览室后再按需刷新云端数据。
  ctx.renderRoom();
  ctx.setRoomFootnote();
  ctx.updateFontControls();
})(window);
