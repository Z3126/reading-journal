/* 页间 · 我的阅读记录（入口）
 * 负责装配数据层与界面模块、共享状态、全局事件绑定和启动流程。
 * 数据层、账号、迁移、渲染、表单分别在 js/library-*.js 中；仍使用经典脚本，
 * 以便 file:// 与无构建部署直接打开，不引入运行时依赖。
 */

(function (global) {
  "use strict";

  const API = global.YejianAPI || { configured: false };
  const Reader = global.YejianReader || null;
  const dom = global.YejianLibraryDom.create();

  const state = {
    books: [],
    filter: "all",
    query: "",
    sortBy: "recent",
    editingId: null,
    pendingDeleteId: null,
    toastTimer: 0,
    currentWorkspace: "library",
    accountMode: "login",
    accountBusy: false,
    bookActionBusy: false,
    cloudLoadSeq: 0,
    cloudLoading: false,
    cloudLoadError: "",
    loggingOut: false,
    pendingImport: null,
    importReadSeq: 0,
    migrationDismissed: false,
    migrationBusy: false,
    migrationSummary: null,
  };

  function isCloudMode() {
    return Boolean(
      API.configured &&
      typeof API.isAuthenticated === "function" &&
      API.isAuthenticated() &&
      document.documentElement.dataset.yejianMode === "cloud",
    );
  }

  function showToast(message) {
    window.clearTimeout(state.toastTimer);
    dom.toast.textContent = message;
    dom.toast.classList.add("is-visible");
    state.toastTimer = window.setTimeout(function () {
      dom.toast.classList.remove("is-visible");
    }, 2800);
  }

  function renderApiTrust() {
    if (!dom.apiTrustBar) return;
    const pending = typeof API.getPendingBase === "function" ? API.getPendingBase() : "";
    dom.apiTrustBar.hidden = !pending;
    if (pending && dom.apiTrustOrigin) dom.apiTrustOrigin.textContent = pending;
  }

  const ctx = {
    state: state,
    dom: dom,
    API: API,
    Reader: Reader,
    isCloudMode: isCloudMode,
    showToast: showToast,
  };
  Object.assign(ctx, global.YejianLibraryStore.create(ctx));
  state.books = ctx.loadBooks();
  const startupNotice = ctx.getStartupNotice();
  Object.assign(ctx, global.YejianLibraryView.create(ctx));
  Object.assign(ctx, global.YejianLibraryActions.create(ctx));
  Object.assign(ctx, global.YejianLibraryAccount.create(ctx));
  Object.assign(ctx, global.YejianLibraryTransfer.create(ctx));

  /* ---------- 事件绑定 ---------- */

  if (dom.apiTrustAccept) {
    dom.apiTrustAccept.addEventListener("click", function () {
      if (typeof API.confirmPendingApi !== "function" || !API.confirmPendingApi()) return;
      renderApiTrust();
      ctx.renderAccount();
      ctx.renderMigrationBar();
      if (API.configured && API.isAuthenticated()) {
        ctx.activateCloud();
        showToast("已连接 " + API.base + "。");
      } else {
        showToast("已信任 " + API.base + "，可以登录云端书库了。");
      }
    });
  }
  if (dom.apiTrustReject) {
    dom.apiTrustReject.addEventListener("click", function () {
      if (typeof API.rejectPendingApi !== "function") return;
      API.rejectPendingApi();
      renderApiTrust();
      ctx.renderAccount();
      showToast("已保持离线，未保存这个后端地址。");
    });
  }

  dom.workspaceTabs.forEach(function (tab) {
    tab.addEventListener("click", function () {
      ctx.setWorkspace(tab.dataset.workspaceTab);
    });
  });

  dom.accountButton.addEventListener("click", ctx.openAccount);
  dom.closeAccountDialogBtn.addEventListener("click", function () {
    if (!state.accountBusy) dom.accountDialog.close();
  });
  dom.useOfflineBtn.addEventListener("click", function () {
    if (!state.accountBusy) dom.accountDialog.close();
  });
  dom.accountForm.addEventListener("submit", ctx.handleAccountSubmit);
  dom.authModeTabs.forEach(function (tab) {
    tab.addEventListener("click", function () {
      if (!state.accountBusy) ctx.setAccountMode(tab.dataset.authMode);
    });
  });
  dom.fillDemoBtn.addEventListener("click", function () {
    if (state.accountBusy) return;
    if (state.accountMode !== "login") ctx.setAccountMode("login");
    dom.accountUsernameInput.value = "demo";
    dom.accountPasswordInput.value = "demo1234";
    dom.accountDisplayNameInput.value = "";
    dom.accountError.textContent = "";
    showToast("已填入公开演示账号，点击“登录并同步”即可体验。");
    dom.accountSubmitBtn.focus();
  });
  dom.accountLogoutBtn.addEventListener("click", ctx.handleLogout);
  [dom.accountUsernameInput, dom.accountDisplayNameInput, dom.accountPasswordInput].forEach(
    function (input) {
      input.addEventListener("input", function () {
        if (dom.accountError.textContent) dom.accountError.textContent = "";
      });
    },
  );
  dom.accountDialog.addEventListener("close", function () {
    dom.accountError.textContent = "";
    if (!state.accountBusy) dom.accountPasswordInput.value = "";
  });
  window.addEventListener("yejian:unauthorized", ctx.handleUnauthorized);

  dom.addBookBtn.addEventListener("click", ctx.openAdd);
  dom.closeBookDialogBtn.addEventListener("click", ctx.closeBookDialog);
  dom.cancelBookDialogBtn.addEventListener("click", ctx.closeBookDialog);
  dom.bookForm.addEventListener("submit", ctx.handleSubmit);

  dom.bookForm.querySelectorAll('input[name="status"]').forEach(function (radio) {
    radio.addEventListener("change", function () {
      ctx.syncStatusFields(true);
    });
  });

  dom.titleInput.addEventListener("input", function () {
    if (dom.titleInput.hasAttribute("aria-invalid")) ctx.validateField("title");
  });
  dom.authorInput.addEventListener("input", function () {
    if (dom.authorInput.hasAttribute("aria-invalid")) ctx.validateField("author");
  });
  dom.categorySelect.addEventListener("change", function () {
    if (dom.categorySelect.hasAttribute("aria-invalid")) ctx.validateField("category");
  });
  dom.noteInput.addEventListener("input", function () {
    ctx.updateNoteCount();
    if (dom.noteInput.hasAttribute("aria-invalid")) ctx.validateField("note");
  });

  dom.bookDialog.addEventListener("close", function () {
    state.editingId = null;
    ctx.clearAllErrors();
  });

  dom.cancelDeleteBtn.addEventListener("click", function () {
    dom.deleteDialog.close();
  });
  dom.confirmDeleteBtn.addEventListener("click", ctx.confirmDelete);
  dom.deleteDialog.addEventListener("close", function () {
    state.pendingDeleteId = null;
  });

  dom.exportBooksBtn.addEventListener("click", ctx.handleExportBooks);
  dom.importBooksBtn.addEventListener("click", function () {
    dom.importFileInput.click();
  });
  dom.importFileInput.addEventListener("change", function () {
    const file = dom.importFileInput.files && dom.importFileInput.files[0];
    ctx.handleImportFile(file);
  });
  dom.importModeInputs.forEach(function (input) {
    input.addEventListener("change", ctx.renderImportPreview);
  });
  dom.closeImportDialogBtn.addEventListener("click", function () {
    dom.importDialog.close();
  });
  dom.cancelImportBtn.addEventListener("click", function () {
    dom.importDialog.close();
  });
  dom.confirmImportBtn.addEventListener("click", ctx.applyPendingImport);
  dom.importDialog.addEventListener("close", function () {
    state.pendingImport = null;
    dom.importError.hidden = true;
    dom.importError.textContent = "";
    dom.importModeField.hidden = false;
    dom.confirmImportBtn.disabled = false;
    dom.cancelImportBtn.textContent = "取消";
  });

  dom.cloudMigrateBtn.addEventListener("click", ctx.openMigrationDialog);
  dom.cloudMigrateDismissBtn.addEventListener("click", ctx.dismissMigration);
  dom.cancelMigrationBtn.addEventListener("click", ctx.dismissMigration);
  dom.confirmMigrationBtn.addEventListener("click", ctx.runCloudMigration);
  dom.migrationDialog.addEventListener("cancel", function (event) {
    if (state.migrationBusy) event.preventDefault();
  });
  dom.migrationDialog.addEventListener("close", function () {
    if (!state.migrationBusy) {
      dom.migrationError.hidden = true;
      dom.migrationError.textContent = "";
    }
  });
  dom.migrationDialog.addEventListener("click", function (event) {
    if (state.migrationBusy) return;
    if (event.target !== dom.migrationDialog) return;
    const rect = dom.migrationDialog.getBoundingClientRect();
    const inside =
      event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom;
    if (!inside) dom.migrationDialog.close();
  });

  // 点击遮罩关闭；点在对话框自身的边距上也仍然算在框内，不误关闭。
  [dom.bookDialog, dom.deleteDialog, dom.accountDialog, dom.importDialog].forEach(
    function (dialog) {
      dialog.addEventListener("click", function (event) {
        if (event.target !== dialog) return;
        if (dialog === dom.accountDialog && state.accountBusy) return;
        if (dialog === dom.importDialog && isCloudMode() && state.cloudLoading) return;
        const rect = dialog.getBoundingClientRect();
        const inside =
          event.clientX >= rect.left &&
          event.clientX <= rect.right &&
          event.clientY >= rect.top &&
          event.clientY <= rect.bottom;
        if (!inside) dialog.close();
      });
    },
  );

  dom.bookGrid.addEventListener("click", function (event) {
    const target =
      event.target instanceof Element ? event.target.closest("button[data-action]") : null;
    if (!target) return;

    const card = target.closest(".book-card");
    if (!card) return;

    if (target.dataset.action === "edit") ctx.openEdit(card.dataset.id);
    if (target.dataset.action === "delete") ctx.openDelete(card.dataset.id);
  });

  document.querySelectorAll("[data-filter]").forEach(function (button) {
    button.addEventListener("click", function () {
      ctx.setFilter(button.dataset.filter, false);
    });
  });

  document.querySelectorAll("[data-stat-filter]").forEach(function (button) {
    button.addEventListener("click", function () {
      ctx.setFilter(button.dataset.statFilter, true);
    });
  });

  dom.searchInput.addEventListener("input", function () {
    state.query = dom.searchInput.value;
    ctx.render();
  });
  // 某些浏览器点击搜索框里自带的清除按钮时只触发 search 事件。
  dom.searchInput.addEventListener("search", function () {
    state.query = dom.searchInput.value;
    ctx.render();
  });

  dom.sortSelect.addEventListener("change", function () {
    state.sortBy = dom.sortSelect.value;
    ctx.render();
  });

  dom.emptyAction.addEventListener("click", function () {
    if (isCloudMode() && state.cloudLoading) return;
    if (isCloudMode() && state.cloudLoadError) {
      ctx.loadCloudBooks();
      return;
    }
    if (state.books.length === 0) {
      ctx.openAdd();
    } else {
      ctx.resetFilters();
    }
  });

  document.addEventListener("keydown", function (event) {
    if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) return;
    if (
      dom.bookDialog.open ||
      dom.deleteDialog.open ||
      dom.accountDialog.open ||
      dom.importDialog.open ||
      dom.migrationDialog.open ||
      document.body.classList.contains("reader-open")
    )
      return;

    const active = document.activeElement;
    if (active instanceof Element) {
      if (active.isContentEditable) return;
      if (["INPUT", "TEXTAREA", "SELECT"].includes(active.tagName)) return;
    }

    event.preventDefault();
    dom.searchInput.focus();
  });

  // 同一个浏览器里开了多个页签时，让书架保持同步。
  window.addEventListener("storage", function (event) {
    if (isCloudMode()) return;
    if (event.key !== ctx.STORAGE_KEY || event.newValue === null) return;
    try {
      const parsed = JSON.parse(event.newValue);
      if (!Array.isArray(parsed)) return;
      state.books = ctx.normalizeBooks(parsed);
      ctx.render();
      showToast("书架已同步另一个页签里的修改。");
    } catch (error) {
      // 无效内容不覆盖当前正在查看的书架。
    }
  });

  /* ---------- 启动 ---------- */

  window.YejianLibraryTools = Object.freeze({
    exportFileName: ctx.exportFileName,
    buildExportPayload: ctx.buildExportPayload,
    parseImportText: ctx.parseImportText,
    mergeImportedBooks: ctx.mergeImportedBooks,
    mergeCloudIntoLocal: ctx.mergeCloudIntoLocal,
    pullCloudToLocal: ctx.pullCloudToLocal,
    readLocalLibrarySnapshot: ctx.readLocalLibrarySnapshot,
    cloudBookPayload: ctx.cloudBookPayload,
  });
  document.documentElement.dataset.yejianMode = "offline";
  renderApiTrust();
  ctx.render();
  ctx.renderMigrationBar();
  ctx.renderAccount();
  if (API.configured && API.isAuthenticated()) {
    ctx.activateCloud();
  }

  if (startupNotice) {
    window.setTimeout(function () {
      showToast(startupNotice);
    }, 500);
  }
})(typeof window !== "undefined" ? window : globalThis);
