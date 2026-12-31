/* 页间阅读器 · 页面节点
 * 集中查询一次阅读器外壳节点；缺少外壳时由入口提前退出。
 */
(function (global) {
  "use strict";

  global.YejianReaderDom = Object.freeze({
    create: function () {
      const $ = function (id) {
        return document.getElementById(id);
      };
      const nodes = {
        shell: $("reader-shell"),
        pageShell: document.querySelector(".page-shell"),
        grid: $("ebook-grid"),
        roomFootnote: $("room-sync-state"),
        title: $("reader-title"),
        originalTitle: $("reader-original-title"),
        chapterLabel: $("reader-chapter-label"),
        back: $("reader-back-btn"),
        fontSmaller: $("reader-font-smaller"),
        fontLarger: $("reader-font-larger"),
        fontLabel: $("reader-font-label"),
        toggle: $("reader-notes-toggle"),
        noteCount: $("reader-note-count"),
        frame: $("reader-frame"),
        viewer: $("epub-viewer"),
        loading: $("reader-loading"),
        loadingText: $("reader-loading-text"),
        error: $("reader-error"),
        errorText: $("reader-error-text"),
        retry: $("reader-retry-btn"),
        prev: $("reader-prev-btn"),
        next: $("reader-next-btn"),
        progressTrack: $("reader-progress-track"),
        progressFill: $("reader-progress-fill"),
        percent: $("reader-percent"),
        syncState: $("reader-sync-state"),
        notesPanel: $("reader-notes-panel"),
        notesClose: $("reader-notes-close-btn"),
        notesHint: $("reader-notes-hint"),
        selectionPreview: $("selection-preview"),
        selectionExcerpt: $("selection-excerpt"),
        comment: $("reader-comment"),
        commentCount: $("reader-comment-count"),
        saveNote: $("save-note-btn"),
        noteStatus: $("reader-note-status"),
        notesList: $("reader-notes-list"),
      };
      return nodes;
    },
  });
})(typeof window !== "undefined" ? window : globalThis);
