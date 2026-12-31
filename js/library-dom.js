/* 页间 · 页面节点
 * 集中查询一次 DOM，模块通过 dom.<name> 使用稳定节点。
 */
(function (global) {
  "use strict";

  global.YejianLibraryDom = Object.freeze({
    create: function () {
      const addBookBtn = document.getElementById("add-book-btn");
      const heroArt = document.getElementById("hero-art");
      const spotlightLabel = document.getElementById("spotlight-label");
      const spotlightTitle = document.getElementById("spotlight-title");
      const spotlightAuthor = document.getElementById("spotlight-author");
      const spotlightGlyph = document.getElementById("spotlight-glyph");
      const shelf = document.getElementById("shelf");
      const visibleCount = document.getElementById("visible-count");
      const searchInput = document.getElementById("search-input");
      const sortSelect = document.getElementById("sort-select");
      const bookGrid = document.getElementById("book-grid");
      const emptyState = document.getElementById("empty-state");
      const emptyTitle = document.getElementById("empty-title");
      const emptyDesc = document.getElementById("empty-desc");
      const emptyAction = document.getElementById("empty-action");
      const toast = document.getElementById("toast");
      const workspaceTabs = document.querySelectorAll("[data-workspace-tab]");
      const heroSection = document.querySelector(".hero");
      const readingRoom = document.getElementById("reading-room");

      const bookDialog = document.getElementById("book-dialog");
      const bookForm = document.getElementById("book-form");
      const dialogTitle = document.getElementById("dialog-title");
      const dialogSubtitle = document.getElementById("dialog-subtitle");
      const closeBookDialogBtn = document.getElementById("close-book-dialog");
      const cancelBookDialogBtn = document.getElementById("cancel-book-dialog");
      const saveBookBtn = document.getElementById("save-book-btn");
      const titleInput = document.getElementById("book-title");
      const authorInput = document.getElementById("book-author");
      const categorySelect = document.getElementById("book-category");
      const ratingField = document.getElementById("rating-field");
      const ratingSelect = document.getElementById("book-rating");
      const noteInput = document.getElementById("book-note");
      const noteCount = document.getElementById("note-count");

      const deleteDialog = document.getElementById("delete-dialog");
      const deleteTitle = document.getElementById("delete-title");
      const deleteDesc = document.getElementById("delete-desc");
      const cancelDeleteBtn = document.getElementById("cancel-delete-btn");
      const confirmDeleteBtn = document.getElementById("confirm-delete-btn");

      const accountButton = document.getElementById("account-button");
      const storageLabel = document.getElementById("storage-label");
      const accountDialog = document.getElementById("account-dialog");
      const accountForm = document.getElementById("account-form");
      const accountTitle = document.getElementById("account-title");
      const accountSubtitle = document.getElementById("account-subtitle");
      const closeAccountDialogBtn = document.getElementById("close-account-dialog");
      const accountSignedIn = document.getElementById("account-signed-in");
      const accountAuth = document.getElementById("account-auth");
      const accountAvatar = document.getElementById("account-avatar");
      const accountDisplayName = document.getElementById("account-display-name-text");
      const accountUsername = document.getElementById("account-username-text");
      const accountLogoutBtn = document.getElementById("account-logout-btn");
      const authModeTabs = document.querySelectorAll("[data-auth-mode]");
      const fillDemoBtn = document.getElementById("fill-demo-btn");
      const accountUsernameInput = document.getElementById("account-username-input");
      const accountDisplayNameInput = document.getElementById("account-display-name-input");
      const accountDisplayNameField = document.getElementById("display-name-field");
      const accountPasswordInput = document.getElementById("account-password-input");
      const accountError = document.getElementById("account-error");
      const accountSubmitBtn = document.getElementById("account-submit");
      const useOfflineBtn = document.getElementById("use-offline-btn");
      const accountOrigin = document.getElementById("account-origin");
      const apiTrustBar = document.getElementById("api-trust-bar");
      const apiTrustOrigin = document.getElementById("api-trust-origin");
      const apiTrustAccept = document.getElementById("api-trust-accept");
      const apiTrustReject = document.getElementById("api-trust-reject");

      const exportBooksBtn = document.getElementById("export-books-btn");
      const importBooksBtn = document.getElementById("import-books-btn");
      const importFileInput = document.getElementById("import-file-input");
      const importDialog = document.getElementById("import-dialog");
      const importTitle = document.getElementById("import-title");
      const importSummary = document.getElementById("import-summary");
      const importCloudNote = document.getElementById("import-cloud-note");
      const importModeField = document.getElementById("import-mode-field");
      const importModeInputs = importDialog.querySelectorAll('input[name="import-mode"]');
      const importError = document.getElementById("import-error");
      const closeImportDialogBtn = document.getElementById("close-import-dialog");
      const cancelImportBtn = document.getElementById("cancel-import-btn");
      const confirmImportBtn = document.getElementById("confirm-import-btn");

      const cloudMigrationBar = document.getElementById("cloud-migration-bar");
      const cloudMigrationTitle = document.getElementById("cloud-migration-title");
      const cloudMigrationDesc = document.getElementById("cloud-migration-desc");
      const cloudMigrateBtn = document.getElementById("cloud-migrate-btn");
      const cloudMigrateDismissBtn = document.getElementById("cloud-migrate-dismiss-btn");
      const cloudMigrationResult = document.getElementById("cloud-migration-result");
      const migrationDialog = document.getElementById("migration-dialog");
      const migrationTitle = document.getElementById("migration-title");
      const migrationDesc = document.getElementById("migration-desc");
      const migrationError = document.getElementById("migration-error");
      const cancelMigrationBtn = document.getElementById("cancel-migration-btn");
      const confirmMigrationBtn = document.getElementById("confirm-migration-btn");
      return {
        addBookBtn: addBookBtn,
        heroArt: heroArt,
        spotlightLabel: spotlightLabel,
        spotlightTitle: spotlightTitle,
        spotlightAuthor: spotlightAuthor,
        spotlightGlyph: spotlightGlyph,
        shelf: shelf,
        visibleCount: visibleCount,
        searchInput: searchInput,
        sortSelect: sortSelect,
        bookGrid: bookGrid,
        emptyState: emptyState,
        emptyTitle: emptyTitle,
        emptyDesc: emptyDesc,
        emptyAction: emptyAction,
        toast: toast,
        workspaceTabs: workspaceTabs,
        heroSection: heroSection,
        readingRoom: readingRoom,
        bookDialog: bookDialog,
        bookForm: bookForm,
        dialogTitle: dialogTitle,
        dialogSubtitle: dialogSubtitle,
        closeBookDialogBtn: closeBookDialogBtn,
        cancelBookDialogBtn: cancelBookDialogBtn,
        saveBookBtn: saveBookBtn,
        titleInput: titleInput,
        authorInput: authorInput,
        categorySelect: categorySelect,
        ratingField: ratingField,
        ratingSelect: ratingSelect,
        noteInput: noteInput,
        noteCount: noteCount,
        deleteDialog: deleteDialog,
        deleteTitle: deleteTitle,
        deleteDesc: deleteDesc,
        cancelDeleteBtn: cancelDeleteBtn,
        confirmDeleteBtn: confirmDeleteBtn,
        accountButton: accountButton,
        storageLabel: storageLabel,
        accountDialog: accountDialog,
        accountForm: accountForm,
        accountTitle: accountTitle,
        accountSubtitle: accountSubtitle,
        closeAccountDialogBtn: closeAccountDialogBtn,
        accountSignedIn: accountSignedIn,
        accountAuth: accountAuth,
        accountAvatar: accountAvatar,
        accountDisplayName: accountDisplayName,
        accountUsername: accountUsername,
        accountLogoutBtn: accountLogoutBtn,
        authModeTabs: authModeTabs,
        fillDemoBtn: fillDemoBtn,
        accountUsernameInput: accountUsernameInput,
        accountDisplayNameInput: accountDisplayNameInput,
        accountDisplayNameField: accountDisplayNameField,
        accountPasswordInput: accountPasswordInput,
        accountError: accountError,
        accountSubmitBtn: accountSubmitBtn,
        useOfflineBtn: useOfflineBtn,
        accountOrigin: accountOrigin,
        apiTrustBar: apiTrustBar,
        apiTrustOrigin: apiTrustOrigin,
        apiTrustAccept: apiTrustAccept,
        apiTrustReject: apiTrustReject,
        exportBooksBtn: exportBooksBtn,
        importBooksBtn: importBooksBtn,
        importFileInput: importFileInput,
        importDialog: importDialog,
        importTitle: importTitle,
        importSummary: importSummary,
        importCloudNote: importCloudNote,
        importModeField: importModeField,
        importModeInputs: importModeInputs,
        importError: importError,
        closeImportDialogBtn: closeImportDialogBtn,
        cancelImportBtn: cancelImportBtn,
        confirmImportBtn: confirmImportBtn,
        cloudMigrationBar: cloudMigrationBar,
        cloudMigrationTitle: cloudMigrationTitle,
        cloudMigrationDesc: cloudMigrationDesc,
        cloudMigrateBtn: cloudMigrateBtn,
        cloudMigrateDismissBtn: cloudMigrateDismissBtn,
        cloudMigrationResult: cloudMigrationResult,
        migrationDialog: migrationDialog,
        migrationTitle: migrationTitle,
        migrationDesc: migrationDesc,
        migrationError: migrationError,
        cancelMigrationBtn: cancelMigrationBtn,
        confirmMigrationBtn: confirmMigrationBtn,
      };
    },
  });
})(typeof window !== "undefined" ? window : globalThis);
