/* 页间阅读器 · 摘录与页边批注
 * 负责高亮、摘录创建、编辑、删除以及本机/云端同步。
 */
(function (global) {
  "use strict";

  global.YejianReaderNotes = Object.freeze({
    create: function (ctx) {
      const state = ctx.state;
      const nodes = ctx.nodes;
      const API = ctx.API;

      /* ---------- 原文摘录与页边批注 ---------- */

      async function loadNotesFor(bookId) {
        if (ctx.isCloudMode()) {
          try {
            const list = await API.getNotes(bookId);
            if (!Array.isArray(list)) throw new Error("摘录列表格式不正确");
            return {
              notes: list.map(ctx.normalizeNote).filter(function (note) {
                return Boolean(note && note.ebookId === bookId);
              }),
              error: "",
            };
          } catch (error) {
            return {
              notes: [],
              error: ctx.isCloudMode() ? "云端笔记暂时没有读取成功，稍后重新翻开可再试。" : "",
            };
          }
        }
        return {
          notes: ctx.readLocalNotes().filter(function (note) {
            return note.ebookId === bookId;
          }),
          error: "",
        };
      }

      function clearHighlights() {
        if (state.rendition) {
          state.highlightedLocations.forEach(function (location) {
            try {
              state.rendition.annotations.remove(location, "highlight");
            } catch (error) {
              /* ignore */
            }
          });
        }
        state.highlightedLocations = new Set();
      }

      function applyHighlights() {
        if (!state.rendition) return;
        clearHighlights();
        state.currentNotes.forEach(function (note) {
          if (!note.location || state.highlightedLocations.has(note.location)) return;
          try {
            state.rendition.annotations.highlight(
              note.location,
              { ebookId: note.ebookId, noteId: note.id },
              function () {},
              "yj-reader-highlight",
              { fill: "#F6CB5B", "fill-opacity": "0.36", "mix-blend-mode": "multiply" },
            );
            state.highlightedLocations.add(note.location);
          } catch (error) {
            // 位置来自其他版本或已失效时，不影响笔记文字和继续阅读。
          }
        });
      }

      function createNoteElement(note) {
        const editing =
          state.editingNoteId !== null && Number(state.editingNoteId) === Number(note.id);
        const article = ctx.element("article", "reader-note" + (editing ? " is-editing" : ""));
        article.dataset.noteId = String(note.id);
        article.append(ctx.element("p", "reader-note-excerpt", note.excerpt));

        if (editing) {
          const textarea = ctx.element("textarea", "reader-note-edit-area");
          textarea.maxLength = ctx.COMMENT_MAX;
          textarea.rows = 3;
          textarea.value = note.comment;
          textarea.setAttribute("aria-label", "修改这条摘录的批注");
          article.append(textarea);
          article.append(
            ctx.element("p", "reader-note-edit-hint", "只修改批注，摘录原文和位置保持不变。"),
          );
        } else if (note.comment) {
          article.append(ctx.element("p", "reader-note-comment", note.comment));
        }

        const footer = ctx.element("div", "reader-note-footer");
        const meta = ctx.element("div", "reader-note-meta");
        meta.append(ctx.element("span", "", "读到 " + ctx.formatPercentage(note.percentage)));
        const time = ctx.formatTime(note.createdAt);
        if (time) meta.append(ctx.element("span", "", time));
        footer.append(meta);

        const actions = ctx.element("div", "reader-note-actions");
        function action(name, label, danger) {
          const button = ctx.element(
            "button",
            "reader-note-action" + (danger ? " is-danger" : ""),
            label,
          );
          button.type = "button";
          button.dataset.noteAction = name;
          actions.append(button);
        }
        if (editing) {
          action("save-edit", "保存修改");
          action("cancel-edit", "取消");
        } else {
          action("edit", "编辑");
          action("delete", "删除", true);
        }
        footer.append(actions);
        article.append(footer);
        return article;
      }

      function renderNotes() {
        if (
          state.editingNoteId !== null &&
          !state.currentNotes.some(function (note) {
            return Number(note.id) === Number(state.editingNoteId);
          })
        ) {
          state.editingNoteId = null;
        }
        if (!state.currentNotes.length) {
          nodes.notesList.replaceChildren(
            ctx.element("p", "notes-empty", "还没有留下摘录，从书里的一句开始。"),
          );
        } else {
          nodes.notesList.replaceChildren.apply(
            nodes.notesList,
            state.currentNotes.map(createNoteElement),
          );
        }
        ctx.updateNoteCount();
      }

      function handleSelected(cfiRange, contents) {
        if (!state.readerOpen || !state.currentBookId || state.composerBusy) return;
        let text = "";
        try {
          const win = contents && contents.window;
          const selection = win && win.getSelection ? win.getSelection() : null;
          if (selection) text = String(selection);
        } catch (error) {
          text = "";
        }
        if (!text) {
          try {
            const range = state.rendition.getRange(cfiRange);
            if (range) text = String(range);
          } catch (error) {
            text = "";
          }
        }
        const excerpt = text
          .replace(/\u00a0/g, " ")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, ctx.EXCERPT_MAX);
        if (!excerpt) return;
        state.pendingSelection = {
          excerpt: excerpt,
          location: ctx.normalizeLocation(String(cfiRange || "")),
        };
        if (!state.pendingSelection.location) return;
        nodes.selectionPreview.hidden = false;
        nodes.selectionExcerpt.textContent = state.pendingSelection.excerpt;
        nodes.comment.value = "";
        nodes.noteStatus.textContent = "";
        ctx.updateCommentCount();
        ctx.updateComposerButtons();
        ctx.setNotesOpen(true);
      }

      async function saveNewNote() {
        if (state.composerBusy || !state.pendingSelection || !state.currentBookId) return;
        const excerpt = state.pendingSelection.excerpt.trim().slice(0, ctx.EXCERPT_MAX);
        if (!excerpt) return;
        const comment = nodes.comment.value.trim().slice(0, ctx.COMMENT_MAX);
        const payload = {
          ebookId: state.currentBookId,
          excerpt: excerpt,
          comment: comment,
          location: ctx.normalizeLocation(state.pendingSelection.location),
          percentage: ctx.normalizePercentage(state.activeProgress.percentage),
        };
        state.composerBusy = true;
        ctx.updateComposerButtons();
        try {
          let saved = null;
          if (ctx.isCloudMode()) {
            saved = ctx.normalizeNote(await API.createNote(payload));
          } else {
            const notes = ctx.readLocalNotes();
            saved = ctx.normalizeNote(
              Object.assign({}, payload, {
                id: ctx.nextLocalNoteId(notes),
                createdAt: Date.now(),
              }),
            );
            if (saved) {
              notes.push(saved);
              ctx.writeLocalNotes(notes);
            }
          }
          if (!saved) throw new Error("返回的摘录格式不正确");
          state.notesRevision += 1;
          state.currentNotes = [saved].concat(state.currentNotes);
          state.editingNoteId = null;
          state.pendingSelection = null;
          nodes.selectionPreview.hidden = true;
          nodes.selectionExcerpt.textContent = "";
          nodes.comment.value = "";
          ctx.updateCommentCount();
          renderNotes();
          applyHighlights();
          nodes.noteStatus.textContent = "摘录已保存。";
        } catch (error) {
          // 会话过期时 handleUnauthorized 已经切回本机保存并说明原因。
          if (!ctx.isCloudMode()) return;
          nodes.noteStatus.textContent = "保存没有成功：" + ctx.friendlyError(error);
        } finally {
          state.composerBusy = false;
          ctx.updateComposerButtons();
        }
      }

      function startEditNote(id) {
        if (state.noteActionBusy) return;
        state.editingNoteId = id;
        nodes.noteStatus.textContent = "";
        renderNotes();
        const textarea = nodes.notesList.querySelector(".reader-note-edit-area");
        if (textarea) {
          textarea.focus();
          textarea.setSelectionRange(textarea.value.length, textarea.value.length);
        }
      }

      async function saveEditedNote(id) {
        if (state.noteActionBusy) return;
        const note = state.currentNotes.find(function (item) {
          return Number(item.id) === Number(id);
        });
        const textarea = nodes.notesList.querySelector(".reader-note-edit-area");
        if (!note || !textarea) return;
        const comment = textarea.value.trim().slice(0, ctx.COMMENT_MAX);
        state.noteActionBusy = true;
        try {
          let saved = null;
          if (ctx.isCloudMode()) {
            const updated = await API.updateNote(note.id, { comment: comment });
            saved = ctx.normalizeNote(Object.assign({}, note, updated || {}, { comment: comment }));
          } else {
            saved = ctx.normalizeNote(Object.assign({}, note, { comment: comment }));
            const all = ctx.readLocalNotes();
            const index = all.findIndex(function (item) {
              return Number(item.id) === Number(note.id);
            });
            if (index >= 0 && saved) {
              all[index] = saved;
              ctx.writeLocalNotes(all);
            }
          }
          if (!saved) throw new Error("返回的摘录格式不正确");
          state.notesRevision += 1;
          state.currentNotes = state.currentNotes.map(function (item) {
            return Number(item.id) === Number(note.id) ? saved : item;
          });
          state.editingNoteId = null;
          renderNotes();
          nodes.noteStatus.textContent = "批注已修改。";
        } catch (error) {
          if (!ctx.isCloudMode()) return;
          nodes.noteStatus.textContent = "修改没有保存：" + ctx.friendlyError(error);
        } finally {
          state.noteActionBusy = false;
        }
      }

      async function deleteNote(id) {
        if (state.noteActionBusy) return;
        const note = state.currentNotes.find(function (item) {
          return Number(item.id) === Number(id);
        });
        if (!note) return;
        state.noteActionBusy = true;
        try {
          if (ctx.isCloudMode()) {
            await API.deleteNote(note.id);
          } else {
            ctx.writeLocalNotes(
              ctx.readLocalNotes().filter(function (item) {
                return Number(item.id) !== Number(note.id);
              }),
            );
          }
          state.notesRevision += 1;
          state.currentNotes = state.currentNotes.filter(function (item) {
            return Number(item.id) !== Number(note.id);
          });
          if (state.editingNoteId !== null && Number(state.editingNoteId) === Number(note.id))
            state.editingNoteId = null;
          renderNotes();
          applyHighlights();
          nodes.noteStatus.textContent = "这条摘录已删除。";
        } catch (error) {
          if (!ctx.isCloudMode()) return;
          nodes.noteStatus.textContent = "删除没有成功：" + ctx.friendlyError(error);
        } finally {
          state.noteActionBusy = false;
        }
      }

      return {
        loadNotesFor: loadNotesFor,
        clearHighlights: clearHighlights,
        applyHighlights: applyHighlights,
        createNoteElement: createNoteElement,
        renderNotes: renderNotes,
        handleSelected: handleSelected,
        saveNewNote: saveNewNote,
        startEditNote: startEditNote,
        saveEditedNote: saveEditedNote,
        deleteNote: deleteNote,
      };
    },
  });
})(typeof window !== "undefined" ? window : globalThis);
