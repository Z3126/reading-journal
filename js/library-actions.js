/* 页间 · 书籍表单与删除操作
 * 负责新增、编辑、删除、字段校验和打开/关闭模态框。
 */
(function (global) {
  "use strict";

  global.YejianLibraryActions = Object.freeze({
    create: function (ctx) {
      const state = ctx.state;
      const dom = ctx.dom;
      const API = ctx.API;

      const FIELD_CONFIG = {
        title: { input: dom.titleInput, error: document.getElementById("title-error") },
        author: { input: dom.authorInput, error: document.getElementById("author-error") },
        category: { input: dom.categorySelect, error: document.getElementById("category-error") },
        note: { input: dom.noteInput, error: document.getElementById("note-error") },
      };

      /* ---------- 表单 ---------- */

      function setFieldError(name, message) {
        const field = FIELD_CONFIG[name];
        field.error.textContent = message;
        if (message) {
          field.input.setAttribute("aria-invalid", "true");
        } else {
          field.input.removeAttribute("aria-invalid");
        }
      }

      function clearAllErrors() {
        Object.keys(FIELD_CONFIG).forEach(function (name) {
          setFieldError(name, "");
        });
      }

      function validateField(name) {
        let message = "";

        if (name === "title") {
          const value = dom.titleInput.value.trim();
          if (!value) message = "请写下书名。";
          else if (value.length > 60) message = "书名最多 60 个字。";
        } else if (name === "author") {
          const value = dom.authorInput.value.trim();
          if (!value) message = "请写下作者。";
          else if (value.length > 40) message = "作者最多 40 个字。";
        } else if (name === "category") {
          if (!ctx.CATEGORIES.includes(dom.categorySelect.value))
            message = "请为这本书选一个分类。";
        } else if (name === "note") {
          if (dom.noteInput.value.length > 120) message = "读书笔记最多 120 个字。";
        }

        setFieldError(name, message);
        return !message;
      }

      function selectedStatus() {
        const checked = dom.bookForm.querySelector('input[name="status"]:checked');
        return checked ? checked.value : "want";
      }

      function selectedPalette() {
        const checked = dom.bookForm.querySelector('input[name="palette"]:checked');
        return checked && ctx.PALETTES.includes(checked.value) ? checked.value : "forest";
      }

      function syncStatusFields(resetRating) {
        const isRead = selectedStatus() === "read";
        dom.ratingField.hidden = !isRead;
        if (!isRead && resetRating) dom.ratingSelect.value = "";
      }

      function updateNoteCount() {
        dom.noteCount.textContent = dom.noteInput.value.length + " / 120";
      }

      function openAdd() {
        state.editingId = null;
        dom.bookForm.reset();
        clearAllErrors();
        syncStatusFields(true);
        updateNoteCount();

        // 新书默认轮换封面色，让书架看起来更有层次；仍然可以手动更改。
        const defaultPalette = ctx.PALETTES[state.books.length % ctx.PALETTES.length];
        const paletteRadio = dom.bookForm.querySelector(
          'input[name="palette"][value="' + defaultPalette + '"]',
        );
        if (paletteRadio) paletteRadio.checked = true;

        dom.dialogTitle.textContent = "添一本书";
        dom.dialogSubtitle.textContent = "记下书名和作者，剩下的慢慢补。";
        dom.saveBookBtn.textContent = "放进书架";

        dom.bookDialog.showModal();
        dom.titleInput.focus();
      }

      function openEdit(id) {
        const book = state.books.find(function (item) {
          return item.id === id;
        });
        if (!book) return;

        state.editingId = book.id;
        dom.bookForm.reset();
        clearAllErrors();

        dom.titleInput.value = book.title;
        dom.authorInput.value = book.author;
        dom.categorySelect.value = book.category;
        dom.noteInput.value = book.note;

        const statusRadio = dom.bookForm.querySelector(
          'input[name="status"][value="' + book.status + '"]',
        );
        if (statusRadio) statusRadio.checked = true;

        const paletteRadio = dom.bookForm.querySelector(
          'input[name="palette"][value="' + book.palette + '"]',
        );
        if (paletteRadio) paletteRadio.checked = true;

        syncStatusFields(false);
        dom.ratingSelect.value = book.rating === null ? "" : String(book.rating);
        updateNoteCount();

        dom.dialogTitle.textContent = "编辑这本书";
        dom.dialogSubtitle.textContent = "读到哪里，就记到哪里，随时可以回来改。";
        dom.saveBookBtn.textContent = "保存修改";

        dom.bookDialog.showModal();
        dom.titleInput.focus();
        dom.titleInput.setSelectionRange(dom.titleInput.value.length, dom.titleInput.value.length);
      }

      function closeBookDialog() {
        if (dom.bookDialog.open) dom.bookDialog.close();
      }

      async function handleSubmit(event) {
        event.preventDefault();
        if (state.bookActionBusy) return;

        // 先校验所有字段，让用户一次看清需要改哪里；再把焦点放到第一个无效项。
        const invalidNames = ["title", "author", "category", "note"].filter(function (name) {
          return !validateField(name);
        });
        if (invalidNames.length > 0) {
          FIELD_CONFIG[invalidNames[0]].input.focus();
          return;
        }

        const status = selectedStatus();
        const ratingValue = status === "read" ? Number(dom.ratingSelect.value) : NaN;
        const rating =
          Number.isInteger(ratingValue) && ratingValue >= 1 && ratingValue <= 5
            ? ratingValue
            : null;
        const fields = {
          title: dom.titleInput.value.trim(),
          author: dom.authorInput.value.trim(),
          category: dom.categorySelect.value,
          status: status,
          rating: rating,
          palette: selectedPalette(),
          note: dom.noteInput.value.trim(),
        };

        if (ctx.isCloudMode()) {
          const wasEditing = Boolean(state.editingId);
          const targetId = state.editingId;
          state.bookActionBusy = true;
          dom.saveBookBtn.disabled = true;
          dom.saveBookBtn.textContent = "保存中…";
          try {
            let saved;
            if (wasEditing) {
              if (
                !state.books.some(function (book) {
                  return book.id === targetId;
                })
              ) {
                dom.bookDialog.close();
                ctx.showToast("这本书已经不在书架上了，没有保存修改。");
                return;
              }
              saved = await API.updateBook(targetId, fields);
            } else {
              saved = await API.createBook(fields);
            }
            if (!ctx.isCloudMode()) return;
            const normalized = ctx.sanitizeBook(saved);
            if (!normalized) throw new Error("服务器返回的图书数据格式不正确。");

            if (wasEditing) {
              const index = state.books.findIndex(function (book) {
                return book.id === targetId;
              });
              if (index >= 0) state.books[index] = normalized;
              else state.books.unshift(normalized);
              ctx.render();
              dom.bookDialog.close();
              ctx.showToast("已保存对《" + normalized.title + "》的修改。");
              return;
            }

            state.books.unshift(normalized);
            const visibleAfterAdd = ctx.getVisibleBooks().some(function (book) {
              return book.id === normalized.id;
            });
            if (!visibleAfterAdd) {
              state.filter = "all";
              state.query = "";
              dom.searchInput.value = "";
            }
            ctx.render();
            dom.bookDialog.close();
            ctx.showToast("《" + normalized.title + "》已放进云端书架。");
            return;
          } catch (error) {
            // 401 已由全局处理器切回离线并给出过期提示，不再用“保存/删除失败”覆盖它。
            if (!ctx.isCloudMode()) return;
            if (error && error.fields) {
              ["title", "author", "category", "note"].forEach(function (name) {
                if (error.fields[name]) setFieldError(name, String(error.fields[name]));
              });
            }
            ctx.showToast("没有保存：" + (error && error.message ? error.message : "请稍后再试。"));
            return;
          } finally {
            state.bookActionBusy = false;
            dom.saveBookBtn.disabled = false;
            dom.saveBookBtn.textContent = state.editingId ? "保存修改" : "放进书架";
          }
        }

        if (state.editingId) {
          const index = state.books.findIndex(function (book) {
            return book.id === state.editingId;
          });
          if (index === -1) {
            dom.bookDialog.close();
            ctx.showToast("这本书已经不在书架上了，没有保存修改。");
            return;
          }

          const savedTitle = fields.title;
          state.books[index] = Object.assign({}, state.books[index], fields);
          const stored = ctx.persist(state.books);
          ctx.render();
          dom.bookDialog.close();
          ctx.showToast(
            stored
              ? "已保存对《" + savedTitle + "》的修改。"
              : "已更新《" + savedTitle + "》，但浏览器未允许本地保存，刷新后可能丢失。",
          );
          return;
        }

        const newBook = Object.assign({ id: ctx.createId(), addedAt: Date.now() }, fields);
        state.books.unshift(newBook);
        const stored = ctx.persist(state.books);

        // 添加后如果当前搜索或筛选会把它藏起来，就回到全部书架，避免“加完却找不到”。
        const visibleAfterAdd = ctx.getVisibleBooks().some(function (book) {
          return book.id === newBook.id;
        });
        if (!visibleAfterAdd) {
          state.filter = "all";
          state.query = "";
          dom.searchInput.value = "";
        }

        ctx.render();
        dom.bookDialog.close();
        ctx.showToast(
          stored
            ? "《" + newBook.title + "》已放进书架。"
            : "《" + newBook.title + "》已放进书架，但浏览器未允许本地保存，刷新后可能丢失。",
        );
      }

      /* ---------- 删除确认 ---------- */

      function openDelete(id) {
        const book = state.books.find(function (item) {
          return item.id === id;
        });
        if (!book) return;

        state.pendingDeleteId = book.id;
        dom.deleteTitle.textContent = "要把《" + book.title + "》从书架上拿走吗？";
        dom.deleteDesc.textContent = "删除后无法恢复，已经写下的那句读书笔记也会一起消失。";
        dom.deleteDialog.showModal();
        dom.cancelDeleteBtn.focus();
      }

      async function confirmDelete() {
        if (!state.pendingDeleteId || state.bookActionBusy) return;

        const index = state.books.findIndex(function (book) {
          return book.id === state.pendingDeleteId;
        });
        if (index === -1) {
          dom.deleteDialog.close();
          return;
        }

        if (ctx.isCloudMode()) {
          const targetId = state.pendingDeleteId;
          const cloudTitle = state.books[index].title;
          state.bookActionBusy = true;
          dom.confirmDeleteBtn.disabled = true;
          dom.confirmDeleteBtn.textContent = "删除中…";
          try {
            await API.deleteBook(targetId);
            if (!ctx.isCloudMode()) return;
            const latestIndex = state.books.findIndex(function (book) {
              return book.id === targetId;
            });
            if (latestIndex >= 0) state.books.splice(latestIndex, 1);
            ctx.render();
            dom.deleteDialog.close();
            ctx.showToast("《" + cloudTitle + "》已从云端书架移除。");
            window.requestAnimationFrame(function () {
              dom.addBookBtn.focus({ preventScroll: true });
            });
          } catch (error) {
            if (!ctx.isCloudMode()) return;
            ctx.showToast("没有删除：" + (error && error.message ? error.message : "请稍后再试。"));
          } finally {
            state.bookActionBusy = false;
            dom.confirmDeleteBtn.disabled = false;
            dom.confirmDeleteBtn.textContent = "确认删除";
          }
          return;
        }

        const removedTitle = state.books[index].title;
        state.books.splice(index, 1);
        const stored = ctx.persist(state.books);
        ctx.render();
        dom.deleteDialog.close();
        ctx.showToast(
          stored
            ? "《" + removedTitle + "》已从书架移除。"
            : "《" + removedTitle + "》已移除，但浏览器未允许本地保存，刷新后可能恢复。",
        );

        // 被点的“删除”按钮已经随卡片消失，把焦点交给页面上仍然存在的添加按钮。
        window.requestAnimationFrame(function () {
          dom.addBookBtn.focus({ preventScroll: true });
        });
      }

      return {
        setFieldError: setFieldError,
        clearAllErrors: clearAllErrors,
        validateField: validateField,
        selectedStatus: selectedStatus,
        selectedPalette: selectedPalette,
        syncStatusFields: syncStatusFields,
        updateNoteCount: updateNoteCount,
        openAdd: openAdd,
        openEdit: openEdit,
        closeBookDialog: closeBookDialog,
        handleSubmit: handleSubmit,
        openDelete: openDelete,
        confirmDelete: confirmDelete,
        FIELD_CONFIG: FIELD_CONFIG,
      };
    },
  });
})(typeof window !== "undefined" ? window : globalThis);
