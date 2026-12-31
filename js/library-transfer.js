/* 页间 · JSON 备份与本机到云端迁移
 * 负责导出、导入预览与应用，以及非阻塞的云端迁移提示条。
 */
(function (global) {
  "use strict";

  global.YejianLibraryTransfer = Object.freeze({
    create: function (ctx) {
      const state = ctx.state;
      const dom = ctx.dom;
      const API = ctx.API;
      const STORAGE_KEY = ctx.STORAGE_KEY;
      const IMPORT_BACKUP_KEY = ctx.IMPORT_BACKUP_KEY;
      const MAX_IMPORT_BYTES = ctx.MAX_IMPORT_BYTES;
      const IMPORT_FIELDS = ctx.IMPORT_FIELDS;

      /* ---------- 导出 / 导入界面 ---------- */

      function handleExportBooks() {
        if (ctx.isCloudMode() && state.cloudLoading) {
          ctx.showToast("云端书架还在读取，请稍候再导出。");
          return;
        }
        if (ctx.isCloudMode() && state.cloudLoadError) {
          ctx.showToast("云端书架读取失败，暂时无法导出。");
          return;
        }

        const payload = ctx.buildExportPayload(state.books, new Date());
        const blob = new Blob([JSON.stringify(payload, null, 2)], {
          type: "application/json;charset=utf-8",
        });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = ctx.exportFileName(new Date());
        link.style.display = "none";
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(function () {
          URL.revokeObjectURL(url);
        }, 1500);
        ctx.showToast("已导出当前书架的 " + payload.books.length + " 本书。");
      }

      function renderImportPreview() {
        if (!state.pendingImport) return;
        const checked = dom.importDialog.querySelector('input[name="import-mode"]:checked');
        const mode = checked && checked.value === "replace" ? "replace" : "merge";

        if (mode === "replace") {
          dom.importSummary.textContent =
            "“" +
            state.pendingImport.fileName +
            "” 里有 " +
            state.pendingImport.books.length +
            " 本书，将完整替换本机现有书架。执行前会自动备份原数据。";
          dom.confirmImportBtn.disabled = false;
          dom.confirmImportBtn.textContent = "覆盖本机书架";
          return;
        }

        const current = ctx.readLocalLibrarySnapshot();
        if (!current.ok) {
          dom.importSummary.textContent =
            "“" +
            state.pendingImport.fileName +
            "” 没有通过检查；当前本机书架也无法读取，已阻止合并。";
          dom.confirmImportBtn.disabled = true;
          dom.confirmImportBtn.textContent = "无法合并";
          return;
        }

        const existingIds = new Set(
          current.books.map(function (book) {
            return book.id;
          }),
        );
        let additions = 0;
        let updates = 0;
        state.pendingImport.books.forEach(function (book) {
          if (existingIds.has(book.id)) updates += 1;
          else additions += 1;
        });
        dom.importSummary.textContent =
          "“" +
          state.pendingImport.fileName +
          "” 里有 " +
          state.pendingImport.books.length +
          " 本书：" +
          additions +
          " 本新增，" +
          updates +
          " 本按 id 更新；其余现有书保留。";
        dom.confirmImportBtn.disabled = false;
        dom.confirmImportBtn.textContent = "合并到本机";
      }

      function openImportDialog() {
        if (!state.pendingImport) return;
        dom.importTitle.textContent = "把旧书架接回来";
        dom.importCloudNote.hidden = !ctx.isCloudMode();
        dom.importModeField.hidden = false;
        dom.importError.textContent = "";
        dom.importError.hidden = true;
        dom.cancelImportBtn.textContent = "取消";
        renderImportPreview();
        if (!dom.importDialog.open) dom.importDialog.showModal();
      }

      function showImportDialogError(fileName, message) {
        state.pendingImport = null;
        dom.importTitle.textContent = "这份备份没能读入";
        dom.importSummary.textContent =
          "“" + fileName + "” 没有通过检查；本机书架保持原样，没有写入任何内容。";
        dom.importCloudNote.hidden = !ctx.isCloudMode();
        dom.importModeField.hidden = true;
        dom.importError.textContent = message;
        dom.importError.hidden = false;
        dom.confirmImportBtn.disabled = true;
        dom.confirmImportBtn.textContent = "无法导入";
        dom.cancelImportBtn.textContent = "关闭";
        if (!dom.importDialog.open) dom.importDialog.showModal();
      }

      async function handleImportFile(file) {
        const seq = ++state.importReadSeq;
        if (!file) return;
        try {
          if (typeof file.text !== "function")
            throw new Error("当前浏览器无法读取这个文件，请换用新版浏览器。");
          if (file.size > MAX_IMPORT_BYTES)
            throw new Error("文件超过 2 MB，无法作为本机书架备份导入。");
          const text = await file.text();
          if (seq !== state.importReadSeq) return;
          const parsedBooks = ctx.parseImportText(text);
          if (seq !== state.importReadSeq) return;
          state.pendingImport = { fileName: file.name || "未命名文件", books: parsedBooks };
          openImportDialog();
        } catch (error) {
          if (seq !== state.importReadSeq) return;
          state.pendingImport = null;
          showImportDialogError(
            file.name || "这个文件",
            error && error.message ? error.message : "无法读取这个文件。",
          );
        } finally {
          dom.importFileInput.value = "";
        }
      }

      function applyPendingImport() {
        if (!state.pendingImport || dom.confirmImportBtn.disabled) return;
        const checked = dom.importDialog.querySelector('input[name="import-mode"]:checked');
        const mode = checked && checked.value === "replace" ? "replace" : "merge";
        const current = ctx.readLocalLibrarySnapshot();
        const importedCount = state.pendingImport.books.length;

        if (!current.ok) {
          dom.importError.textContent = "本机书架数据无法读取，已取消导入，原数据未被修改。";
          dom.importError.hidden = false;
          return;
        }

        const nextBooks =
          mode === "replace"
            ? state.pendingImport.books.map(function (book) {
                return Object.assign({}, book);
              })
            : ctx.mergeImportedBooks(current.books, state.pendingImport.books);

        try {
          localStorage.setItem(IMPORT_BACKUP_KEY, current.raw === null ? "[]" : current.raw);
        } catch (error) {
          dom.importError.textContent =
            "浏览器无法写入导入前备份（可能存储空间不足），已取消导入，原书架未改动。";
          dom.importError.hidden = false;
          return;
        }

        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(nextBooks));
        } catch (error) {
          try {
            if (current.raw === null) localStorage.removeItem(STORAGE_KEY);
            else localStorage.setItem(STORAGE_KEY, current.raw);
          } catch (restoreError) {
            // 写入失败时浏览器通常会保留旧值；尽力恢复备份。
          }
          dom.importError.textContent =
            "浏览器未允许写入本机书架，原书架未改动。请检查隐私模式或存储空间。";
          dom.importError.hidden = false;
          return;
        }

        state.pendingImport = null;
        state.migrationSummary = null;
        state.migrationDismissed = false;
        dom.importDialog.close();

        if (ctx.isCloudMode()) {
          renderMigrationBar();
          ctx.showToast("已导入 " + importedCount + " 本到本机书架；退出云端登录后可查看。");
          return;
        }

        state.books = nextBooks;
        ctx.resetFilters();
        renderMigrationBar();
        ctx.showToast(
          mode === "replace"
            ? "已用备份替换本机书架，共 " + nextBooks.length + " 本。"
            : "已合并到本机书架，共 " + nextBooks.length + " 本。",
        );
      }

      /* ---------- 本机书架迁移到云端 ---------- */

      function renderMigrationBar() {
        const local = ctx.readLocalLibrarySnapshot();
        const visible = Boolean(
          ctx.isCloudMode() &&
          !state.cloudLoading &&
          !state.cloudLoadError &&
          local.ok &&
          local.books.length > 0 &&
          !state.migrationDismissed,
        );
        dom.cloudMigrationBar.hidden = !visible;
        if (!visible) return;

        const count = local.books.length;
        dom.cloudMigrateBtn.disabled = state.migrationBusy;
        dom.cloudMigrateDismissBtn.disabled = state.migrationBusy;

        if (state.migrationSummary) {
          const summary = state.migrationSummary;
          dom.cloudMigrationTitle.textContent =
            summary.failed > 0 ? "本机书架合并未全部完成" : "本机书架已合并到云端";
          dom.cloudMigrationDesc.textContent =
            "本机 " + count + " 本仍完整保留在离线书架上；云端已有的同书名同作者图书不会重复新增。";
          dom.cloudMigrateBtn.hidden = summary.failed === 0;
          dom.cloudMigrateBtn.textContent = state.migrationBusy
            ? "正在合并…"
            : "重试合并本机 " + count + " 本";
          dom.cloudMigrateDismissBtn.textContent = "知道了";
          dom.cloudMigrationResult.hidden = false;
          let text =
            "新增 " +
            summary.added +
            " 本，更新 " +
            summary.updated +
            " 本，跳过 " +
            summary.skipped +
            " 本，失败 " +
            summary.failed +
            " 本。";
          if (summary.failed > 0) {
            text +=
              " 失败：" +
              summary.errors
                .slice(0, 3)
                .map(function (item) {
                  return "《" + item.title + "》" + item.message;
                })
                .join("；");
            if (summary.errors.length > 3) text += " 等";
          }
          dom.cloudMigrationResult.textContent = text;
          return;
        }

        dom.cloudMigrationTitle.textContent = "把本机书架也带过来？";
        dom.cloudMigrationDesc.textContent =
          "本机有 " +
          count +
          " 本书，可以合并到当前云端账号。相同书名和作者不会重复新增，本机数据会保留。";
        dom.cloudMigrateBtn.hidden = false;
        dom.cloudMigrateBtn.textContent = state.migrationBusy
          ? "正在合并…"
          : "把本机 " + count + " 本合并到云端";
        dom.cloudMigrateDismissBtn.textContent = "暂不导入";
        dom.cloudMigrationResult.hidden = true;
        dom.cloudMigrationResult.textContent = "";
      }

      function openMigrationDialog() {
        if (state.migrationBusy) return;
        const local = ctx.readLocalLibrarySnapshot();
        if (!local.ok) {
          ctx.showToast(local.message || "本机书架数据无法读取，暂时无法合并。");
          return;
        }
        if (local.books.length === 0) {
          ctx.showToast("本机书架是空的，没有可以合并的书。");
          renderMigrationBar();
          return;
        }
        dom.migrationTitle.textContent = "把本机 " + local.books.length + " 本书合并到云端？";
        dom.migrationDesc.textContent =
          "本机有 " +
          local.books.length +
          " 本书，可以合并到当前云端账号。相同书名和作者不会重复新增，本机数据会保留。";
        dom.migrationError.textContent = "";
        dom.migrationError.hidden = true;
        dom.confirmMigrationBtn.disabled = false;
        dom.cancelMigrationBtn.disabled = false;
        dom.confirmMigrationBtn.textContent = "合并到云端";
        if (!dom.migrationDialog.open) dom.migrationDialog.showModal();
      }

      function dismissMigration() {
        if (state.migrationBusy) return;
        if (dom.migrationDialog.open) dom.migrationDialog.close();
        state.migrationDismissed = true;
        renderMigrationBar();
        if (!state.migrationSummary) ctx.showToast("已暂不导入，本机书架保持不变。");
      }

      async function runCloudMigration() {
        if (state.migrationBusy) return;
        const localSnapshot = ctx.readLocalLibrarySnapshot();
        if (!localSnapshot.ok || localSnapshot.books.length === 0) {
          dom.migrationError.textContent =
            localSnapshot.message || "本机书架是空的，没有可以合并的书。";
          dom.migrationError.hidden = false;
          return;
        }
        if (!ctx.isCloudMode() || !API.isAuthenticated()) {
          dom.migrationError.textContent = "云端登录状态已变化，请重新登录后再合并。";
          dom.migrationError.hidden = false;
          return;
        }

        state.migrationBusy = true;
        dom.migrationError.hidden = true;
        dom.confirmMigrationBtn.disabled = true;
        dom.cancelMigrationBtn.disabled = true;
        dom.confirmMigrationBtn.textContent = "正在合并…";
        renderMigrationBar();

        const summary = {
          total: localSnapshot.books.length,
          added: 0,
          updated: 0,
          skipped: 0,
          failed: 0,
          errors: [],
        };
        const cloudSnapshot = state.books.slice();

        for (let index = 0; index < localSnapshot.books.length; index += 1) {
          const localBook = localSnapshot.books[index];
          try {
            if (!ctx.isCloudMode() || !API.isAuthenticated())
              throw new Error("云端登录已过期或已退出，已停止合并。");
            const payload = ctx.cloudBookPayload(localBook);
            const match = cloudSnapshot.find(function (item) {
              return item.title === localBook.title && item.author === localBook.author;
            });

            if (
              match &&
              IMPORT_FIELDS.every(function (field) {
                return match[field] === payload[field];
              })
            ) {
              summary.skipped += 1;
              continue;
            }

            if (match) {
              const updated = await API.updateBook(match.id, payload);
              const saved = ctx.sanitizeBook(
                updated && typeof updated === "object"
                  ? updated
                  : Object.assign({}, match, payload, { rating: payload.rating }),
              );
              const matchIndex = cloudSnapshot.indexOf(match);
              if (saved && matchIndex >= 0) cloudSnapshot[matchIndex] = saved;
              summary.updated += 1;
            } else {
              const created = await API.createBook(payload);
              const saved = ctx.sanitizeBook(
                created && typeof created === "object"
                  ? created
                  : Object.assign({}, localBook, { addedAt: Date.now() }),
              );
              cloudSnapshot.push(
                saved || ctx.sanitizeBook(Object.assign({}, localBook, { id: ctx.createId() })),
              );
              summary.added += 1;
            }
          } catch (error) {
            summary.failed += 1;
            summary.errors.push({
              title: localBook.title,
              message: error && error.message ? error.message : "请求失败",
            });
            if (!ctx.isCloudMode() || !API.isAuthenticated()) {
              for (let rest = index + 1; rest < localSnapshot.books.length; rest += 1) {
                summary.failed += 1;
                summary.errors.push({
                  title: localSnapshot.books[rest].title,
                  message: "云端登录已失效，尚未尝试。",
                });
              }
              break;
            }
          }
        }

        state.migrationSummary = summary;
        state.migrationBusy = false;
        dom.confirmMigrationBtn.disabled = false;
        dom.cancelMigrationBtn.disabled = false;
        dom.confirmMigrationBtn.textContent = "合并到云端";
        if (dom.migrationDialog.open) dom.migrationDialog.close();
        if (ctx.isCloudMode() && API.isAuthenticated()) await ctx.loadCloudBooks();
        renderMigrationBar();
        ctx.showToast(
          "迁移完成：新增 " +
            summary.added +
            " 本，更新 " +
            summary.updated +
            " 本，跳过 " +
            summary.skipped +
            " 本，失败 " +
            summary.failed +
            " 本。",
        );
      }

      return {
        handleExportBooks: handleExportBooks,
        renderImportPreview: renderImportPreview,
        openImportDialog: openImportDialog,
        showImportDialogError: showImportDialogError,
        handleImportFile: handleImportFile,
        applyPendingImport: applyPendingImport,
        renderMigrationBar: renderMigrationBar,
        openMigrationDialog: openMigrationDialog,
        dismissMigration: dismissMigration,
        runCloudMigration: runCloudMigration,
      };
    },
  });
})(typeof window !== "undefined" ? window : globalThis);
