/* 页间 · 我的阅读记录
 * 纯原生 JavaScript：没有框架、没有构建步骤。
 * 默认离线：数据只保存在当前浏览器的 localStorage 中。
 * 显式配置 API 并登录后，书架才改为读写 Java 云端服务中的个人账号数据。
 */

(function () {
  "use strict";

  const STORAGE_KEY = "yejian-library-v1";
  const IMPORT_BACKUP_KEY = STORAGE_KEY + "-import-backup";
  const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
  const IMPORT_FIELDS = ["title", "author", "category", "status", "rating", "palette", "note"];
  const API = window.YejianAPI || { configured: false };
  const Reader = window.YejianReader || null;

  function isCloudMode() {
    return Boolean(
      API.configured &&
      typeof API.isAuthenticated === "function" &&
      API.isAuthenticated() &&
      document.documentElement.dataset.yejianMode === "cloud"
    );
  }

  const STATUS_META = {
    want: { label: "想读" },
    reading: { label: "在读" },
    read: { label: "已读" }
  };

  const CATEGORIES = ["文学", "小说", "历史", "心理", "社科", "计算机", "设计", "其他"];
  const PALETTES = ["forest", "tomato", "mustard", "blue", "plum", "sky"];

  const SEED_BOOKS = [
    {
      title: "被讨厌的勇气",
      author: "岸见一郎、古贺史健",
      category: "心理",
      status: "reading",
      rating: null,
      note: "课题分离，先读到这里。",
      palette: "forest"
    },
    {
      title: "献给阿尔吉侬的花束",
      author: "丹尼尔·凯斯",
      category: "小说",
      status: "read",
      rating: 5,
      note: "有些聪明，让人更孤独。",
      palette: "tomato"
    },
    {
      title: "代码整洁之道",
      author: "Robert C. Martin",
      category: "计算机",
      status: "reading",
      rating: null,
      note: "从命名开始，慢慢改。",
      palette: "blue"
    },
    {
      title: "小王子",
      author: "安托万·德·圣-埃克苏佩里",
      category: "文学",
      status: "read",
      rating: 5,
      note: "重要的事，要用心看。",
      palette: "sky"
    },
    {
      title: "人类简史",
      author: "尤瓦尔·赫拉利",
      category: "历史",
      status: "want",
      rating: null,
      note: "等读完手头这本再开始。",
      palette: "mustard"
    },
    {
      title: "局外人",
      author: "阿尔贝·加缪",
      category: "文学",
      status: "read",
      rating: 4,
      note: "荒诞，也许只是诚实。",
      palette: "plum"
    },
    {
      title: "也许你该找个人聊聊",
      author: "洛莉·戈特利布",
      category: "心理",
      status: "want",
      rating: null,
      note: "难受的时候，先听听自己。",
      palette: "tomato"
    },
    {
      title: "设计中的设计",
      author: "原研哉",
      category: "设计",
      status: "want",
      rating: null,
      note: "把习以为常的东西重新看一遍。",
      palette: "forest"
    }
  ];

  /* ---------- 小工具 ---------- */

  function node(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function createId() {
    if (window.crypto && typeof window.crypto.randomUUID === "function") {
      return window.crypto.randomUUID();
    }
    return "book-" + Date.now() + "-" + Math.random().toString(16).slice(2);
  }

  function buildSeedBooks() {
    const now = Date.now();
    return SEED_BOOKS.map(function (book, index) {
      return {
        id: "seed-" + (index + 1),
        title: book.title,
        author: book.author,
        category: book.category,
        status: book.status,
        rating: book.rating,
        note: book.note,
        palette: book.palette,
        addedAt: now - index * 86400000
      };
    });
  }

  /* ---------- 读取本地数据 ---------- */

  let startupNotice = "";

  function sanitizeBook(raw) {
    if (!raw || typeof raw !== "object") return null;

    const title = typeof raw.title === "string" ? raw.title.trim().slice(0, 60) : "";
    const author = typeof raw.author === "string" ? raw.author.trim().slice(0, 40) : "";
    if (!title || !author) return null;

    const status = Object.prototype.hasOwnProperty.call(STATUS_META, raw.status) ? raw.status : "want";
    const ratingNumber = Number(raw.rating);
    const rating =
      status === "read" && Number.isInteger(ratingNumber) && ratingNumber >= 1 && ratingNumber <= 5
        ? ratingNumber
        : null;
    const addedAtNumber = Number(raw.addedAt);

    return {
      id: typeof raw.id === "string" && raw.id ? raw.id : createId(),
      title: title,
      author: author,
      category: CATEGORIES.includes(raw.category) ? raw.category : "其他",
      status: status,
      rating: rating,
      note: typeof raw.note === "string" ? raw.note.trim().slice(0, 120) : "",
      palette: PALETTES.includes(raw.palette) ? raw.palette : "forest",
      addedAt: Number.isFinite(addedAtNumber) ? addedAtNumber : Date.now()
    };
  }

  function normalizeBooks(list) {
    const seenIds = new Set();
    const result = [];
    list.forEach(function (raw) {
      const book = sanitizeBook(raw);
      if (!book) return;
      if (seenIds.has(book.id)) book.id = createId();
      seenIds.add(book.id);
      result.push(book);
    });
    return result;
  }

  function loadBooks() {
    let raw;
    try {
      raw = localStorage.getItem(STORAGE_KEY);
    } catch (error) {
      startupNotice = "浏览器未允许读取本地存储，本次记录可能无法保留。";
      return buildSeedBooks();
    }

    if (raw === null) {
      const seeded = buildSeedBooks();
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded));
      } catch (error) {
        startupNotice = "浏览器未允许保存本地数据，刷新或关闭页面后记录可能丢失。";
      }
      return seeded;
    }

    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) throw new Error("存储内容不是图书列表");

      const books = normalizeBooks(parsed);
      if (parsed.length > 0 && books.length === 0) throw new Error("存储内容无法识别");
      return books;
    } catch (error) {
      // 保留原始文本，万一以后需要手动恢复；不静默覆盖掉唯一的线索。
      try {
        localStorage.setItem(STORAGE_KEY + "-unreadable-backup", raw);
      } catch (backupError) {
        // 存储不可用时忽略备份失败。
      }

      const seeded = buildSeedBooks();
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded));
        startupNotice = "原有记录无法读取，已恢复为示例书架。";
      } catch (writeError) {
        startupNotice = "原有记录无法读取，已恢复为示例书架；当前浏览器也未允许保存。";
      }
      return seeded;
    }
  }

  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(books));
      return true;
    } catch (error) {
      console.warn("页间：无法写入 localStorage。", error);
      return false;
    }
  }

  /* ---------- JSON 备份、导入与校验 ---------- */

  function exportFileName(date) {
    const value = date instanceof Date ? date : new Date();
    const month = String(value.getMonth() + 1).padStart(2, "0");
    const day = String(value.getDate()).padStart(2, "0");
    return "yejian-books-" + value.getFullYear() + month + day + ".json";
  }

  function buildExportPayload(list, now) {
    const date = now instanceof Date ? now : new Date();
    return {
      version: 1,
      exportedAt: date.toISOString(),
      source: "yejian",
      books: (Array.isArray(list) ? list : []).map(function (book) {
        return {
          id: book.id,
          title: book.title,
          author: book.author,
          category: book.category,
          status: book.status,
          rating: book.rating,
          palette: book.palette,
          note: book.note,
          addedAt: book.addedAt
        };
      })
    };
  }

  function validateImportedBook(raw, index) {
    const prefix = "第 " + (index + 1) + " 本书：";
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      throw new Error(prefix + "应是一个图书对象。");
    }
    if (typeof raw.id !== "string" || !raw.id.trim()) {
      throw new Error(prefix + "缺少必填的 id（非空字符串）。");
    }
    if (typeof raw.title !== "string" || !raw.title.trim()) {
      throw new Error(prefix + "缺少必填的 title（书名，非空字符串）。");
    }
    if (raw.title.trim().length > 60) {
      throw new Error(prefix + "title 最长 60 个字符。");
    }
    if (typeof raw.author !== "string" || !raw.author.trim()) {
      throw new Error(prefix + "缺少必填的 author（作者，非空字符串）。");
    }
    if (raw.author.trim().length > 40) {
      throw new Error(prefix + "author 最长 40 个字符。");
    }
    if (raw.category === undefined || raw.category === null) {
      throw new Error(prefix + "缺少必填的 category（分类）。");
    }
    if (typeof raw.category !== "string" || !CATEGORIES.includes(raw.category)) {
      throw new Error(prefix + "category 不在支持范围内：" + CATEGORIES.join("、") + "。");
    }
    if (raw.status === undefined || raw.status === null) {
      throw new Error(prefix + "缺少必填的 status（想读 want / 在读 reading / 已读 read）。");
    }
    if (typeof raw.status !== "string" || !Object.prototype.hasOwnProperty.call(STATUS_META, raw.status)) {
      throw new Error(prefix + "status 只能是 want、reading 或 read。");
    }
    if (!Object.prototype.hasOwnProperty.call(raw, "rating")) {
      throw new Error(prefix + "缺少必填的 rating（1–5 的整数，或表示未评分的 null）。");
    }
    if (raw.rating !== null && !(Number.isInteger(raw.rating) && raw.rating >= 1 && raw.rating <= 5)) {
      throw new Error(prefix + "rating 必须是 null 或 1–5 的整数。");
    }
    if (raw.rating !== null && raw.status !== "read") {
      throw new Error(prefix + "rating 只有已读（read）的书才能有分数；其他状态请设为 null。");
    }
    if (raw.palette === undefined || raw.palette === null) {
      throw new Error(prefix + "缺少必填的 palette（封面配色）。");
    }
    if (typeof raw.palette !== "string" || !PALETTES.includes(raw.palette)) {
      throw new Error(prefix + "palette 不在支持范围内：" + PALETTES.join("、") + "。");
    }
    if (typeof raw.note !== "string") {
      throw new Error(prefix + "缺少必填的 note（读书笔记，可为空字符串）。");
    }
    if (raw.note.trim().length > 120) {
      throw new Error(prefix + "note 最长 120 个字符。");
    }
    if (typeof raw.addedAt !== "number" || !Number.isFinite(raw.addedAt) || raw.addedAt < 0) {
      throw new Error(prefix + "addedAt 必须是有效的毫秒时间戳（非负数字）。");
    }

    return {
      id: raw.id,
      title: raw.title.trim(),
      author: raw.author.trim(),
      category: raw.category,
      status: raw.status,
      rating: raw.rating,
      palette: raw.palette,
      note: raw.note.trim(),
      addedAt: raw.addedAt
    };
  }

  function parseImportText(text) {
    if (typeof text !== "string") throw new Error("导入内容必须是 JSON 文本。");
    const source = text.replace(/^\uFEFF/, "").trim();
    if (!source) throw new Error("文件是空的，没有可导入的内容。");

    let parsed;
    try {
      parsed = JSON.parse(source);
    } catch (error) {
      throw new Error("不是有效的 JSON 文件，请确认内容没有损坏或被截断。");
    }

    let rawBooks;
    if (Array.isArray(parsed)) {
      rawBooks = parsed;
    } else {
      if (!parsed || typeof parsed !== "object") {
        throw new Error("无法识别这份备份：顶层应为图书数组，或带 version、books 的页间导出对象。");
      }
      if (parsed.source !== undefined && parsed.source !== "yejian") {
        throw new Error("无法识别这份备份：source 应为 yejian。");
      }
      if (parsed.version !== 1) {
        throw new Error("无法识别这份备份：仅支持 version 为 1 的页间导出文件，或直接导入图书数组。");
      }
      if (parsed.exportedAt !== undefined && (typeof parsed.exportedAt !== "string" || Number.isNaN(Date.parse(parsed.exportedAt)))) {
        throw new Error("无法识别这份备份：exportedAt 应为 ISO 时间字符串。");
      }
      if (!Array.isArray(parsed.books)) {
        throw new Error("无法识别这份备份：缺少 books 图书数组。");
      }
      rawBooks = parsed.books;
    }

    const seenIds = new Set();
    return rawBooks.map(function (raw, index) {
      const book = validateImportedBook(raw, index);
      if (seenIds.has(book.id)) {
        throw new Error("第 " + (index + 1) + " 本书：id " + book.id + " 与前面的记录重复，请检查备份。");
      }
      seenIds.add(book.id);
      return book;
    });
  }

  function mergeImportedBooks(existing, incoming) {
    const result = existing.map(function (book) {
      return Object.assign({}, book);
    });
    const indexById = new Map();
    result.forEach(function (book, index) {
      indexById.set(book.id, index);
    });
    incoming.forEach(function (book) {
      if (indexById.has(book.id)) {
        result[indexById.get(book.id)] = Object.assign({}, book);
      } else {
        indexById.set(book.id, result.length);
        result.push(Object.assign({}, book));
      }
    });
    return result;
  }

  // 云端迁移只读取本机离线键，不把当前云端 books 当作本机数据。
  function readLocalLibrarySnapshot() {
    let raw;
    try {
      raw = localStorage.getItem(STORAGE_KEY);
    } catch (error) {
      return { ok: false, books: [], raw: null, message: "浏览器未允许读取本机书架。" };
    }
    if (raw === null) return { ok: true, books: [], raw: null };
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) throw new Error("本机书架不是图书列表");
      const localBooks = normalizeBooks(parsed);
      if (parsed.length > 0 && localBooks.length === 0) throw new Error("本机书架内容无法识别");
      return { ok: true, books: localBooks, raw: raw };
    } catch (error) {
      return { ok: false, books: [], raw: raw, message: "本机书架数据无法读取。" };
    }
  }

  function cloudBookPayload(book) {
    return {
      title: book.title,
      author: book.author,
      category: book.category,
      status: book.status,
      rating: book.rating,
      palette: book.palette,
      note: book.note
    };
  }

  /* ---------- 页面节点 ---------- */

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

  const FIELD_CONFIG = {
    title: { input: titleInput, error: document.getElementById("title-error") },
    author: { input: authorInput, error: document.getElementById("author-error") },
    category: { input: categorySelect, error: document.getElementById("category-error") },
    note: { input: noteInput, error: document.getElementById("note-error") }
  };

  /* ---------- 状态 ---------- */

  let books = loadBooks();
  let filter = "all";
  let query = "";
  let sortBy = "recent";
  let editingId = null;
  let pendingDeleteId = null;
  let toastTimer = 0;
  let currentWorkspace = "library";
  let accountMode = "login";
  let accountBusy = false;
  let bookActionBusy = false;
  let cloudLoadSeq = 0;
  let cloudLoading = false;
  let cloudLoadError = "";
  let loggingOut = false;
  let pendingImport = null;
  let importReadSeq = 0;
  let migrationDismissed = false;
  let migrationBusy = false;
  let migrationSummary = null;

  /* ---------- 轻提示 ---------- */

  function showToast(message) {
    window.clearTimeout(toastTimer);
    toast.textContent = message;
    toast.classList.add("is-visible");
    toastTimer = window.setTimeout(function () {
      toast.classList.remove("is-visible");
    }, 2800);
  }

  /* ---------- 工作区与可选云端账号 ---------- */

  function refreshReadingRoom() {
    if (currentWorkspace === "reading-room" && Reader) Reader.refresh();
  }

  function setWorkspace(name) {
    currentWorkspace = name === "reading-room" ? "reading-room" : "library";
    const inRoom = currentWorkspace === "reading-room";
    workspaceTabs.forEach(function (tab) {
      const active = tab.dataset.workspaceTab === currentWorkspace;
      if (active) tab.setAttribute("aria-current", "page");
      else tab.removeAttribute("aria-current");
    });
    heroSection.hidden = inRoom;
    shelf.hidden = inRoom;
    readingRoom.hidden = !inRoom;
    window.scrollTo({ top: 0, behavior: "auto" });
    if (inRoom) refreshReadingRoom();
  }

  function setAccountMode(mode) {
    accountMode = mode === "register" ? "register" : "login";
    authModeTabs.forEach(function (tab) {
      const selected = tab.dataset.authMode === accountMode;
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
    });
    accountDisplayNameField.hidden = accountMode !== "register";
    accountPasswordInput.setAttribute("autocomplete", accountMode === "register" ? "new-password" : "current-password");
    accountSubmitBtn.textContent = accountMode === "register" ? "注册并同步" : "登录并同步";
    if (!accountBusy) accountError.textContent = "";
  }

  function renderAccount() {
    const session = API.configured && API.isAuthenticated() ? API.getSession() : null;
    accountButton.classList.toggle("is-cloud", Boolean(API.configured));

    if (session && session.user) {
      const displayName = session.user.displayName || session.user.username || "读者";
      accountSignedIn.hidden = false;
      accountAuth.hidden = true;
      accountAvatar.textContent = Array.from(displayName)[0] || "读";
      accountDisplayName.textContent = displayName;
      accountUsername.textContent = "@" + (session.user.username || "reader");
      storageLabel.textContent = "已登录 · " + displayName;
      accountButton.setAttribute("aria-label", "云端账号：" + displayName + "，打开账号窗口");
      if (!loggingOut) {
        accountLogoutBtn.disabled = accountBusy;
        accountLogoutBtn.textContent = "退出登录";
      }
    } else {
      accountSignedIn.hidden = true;
      accountAuth.hidden = false;
      storageLabel.textContent = API.configured ? "本机离线 · 可登录" : "本机离线模式";
      accountButton.setAttribute("aria-label", API.configured ? "本机离线模式，打开登录或注册窗口" : "本机离线模式");
    }
  }

  function openAccount() {
    if (!API.configured) {
      showToast("当前是离线模式。若要登录云端书库，请通过 ?api=http://localhost:8080 打开本页。");
      return;
    }
    accountError.textContent = "";
    renderAccount();
    if (API.isAuthenticated()) {
      accountSignedIn.hidden = false;
      accountAuth.hidden = true;
    } else {
      accountSignedIn.hidden = true;
      accountAuth.hidden = false;
      setAccountMode(accountMode);
    }
    if (!accountDialog.open) accountDialog.showModal();
    if (API.isAuthenticated()) accountLogoutBtn.focus();
    else accountUsernameInput.focus();
  }

  function setAccountBusy(busy) {
    accountBusy = Boolean(busy);
    accountSubmitBtn.disabled = accountBusy;
    accountLogoutBtn.disabled = accountBusy;
    fillDemoBtn.disabled = accountBusy;
    if (accountLogoutBtn) {
      accountLogoutBtn.textContent = accountBusy && loggingOut ? "正在退出…" : "退出登录";
    }
    if (accountBusy) {
      accountSubmitBtn.textContent = accountMode === "register" ? "正在注册…" : "正在登录…";
    } else {
      accountSubmitBtn.textContent = accountMode === "register" ? "注册并同步" : "登录并同步";
    }
  }

  function validateAccountForm() {
    const username = accountUsernameInput.value.trim();
    const password = accountPasswordInput.value;
    const displayName = accountDisplayNameInput.value.trim();
    if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) {
      return { message: "用户名需为 3–20 位字母、数字或下划线，不能有空格。", input: accountUsernameInput };
    }
    const passwordCharacters = Array.from(password).length;
    const passwordBytes = new TextEncoder().encode(password).length;
    if (passwordCharacters < 8 || passwordCharacters > 72) {
      return { message: "密码需为 8–72 个字符，首尾空格也会算在密码里。", input: accountPasswordInput };
    }
    if (passwordBytes > 72) {
      return { message: "密码的 UTF-8 编码不能超过 72 字节（中文通常每个字占 3 字节）。", input: accountPasswordInput };
    }
    if (accountMode === "register") {
      const nameLength = Array.from(displayName).length;
      if (nameLength < 1 || nameLength > 30) {
        return { message: "显示名称需为 1–30 个字符。", input: accountDisplayNameInput };
      }
    }
    return null;
  }

  async function activateCloud() {
    if (!API.configured || !API.isAuthenticated()) return false;
    migrationBusy = false;
    migrationDismissed = false;
    migrationSummary = null;
    pendingImport = null;
    importReadSeq += 1;
    if (importDialog.open) importDialog.close();
    if (migrationDialog.open) migrationDialog.close();
    document.documentElement.dataset.yejianMode = "cloud";
    filter = "all";
    query = "";
    sortBy = "recent";
    searchInput.value = "";
    sortSelect.value = "recent";
    books = [];
    cloudLoadError = "";
    render();
    renderMigrationBar();
    renderAccount();
    return loadCloudBooks();
  }

  async function loadCloudBooks() {
    if (!isCloudMode()) return false;
    const seq = ++cloudLoadSeq;
    cloudLoading = true;
    cloudLoadError = "";
    render();
    try {
      const list = await API.getBooks();
      if (seq !== cloudLoadSeq || !isCloudMode()) return false;
      books = normalizeBooks(Array.isArray(list) ? list : []);
      return true;
    } catch (error) {
      if (seq !== cloudLoadSeq || !isCloudMode()) return false;
      books = [];
      cloudLoadError = error && error.message ? error.message : "请稍后重试。";
      return false;
    } finally {
      if (seq === cloudLoadSeq && isCloudMode()) {
        cloudLoading = false;
        render();
        renderMigrationBar();
        refreshReadingRoom();
      }
    }
  }

  async function handleAccountSubmit(event) {
    event.preventDefault();
    if (accountBusy) return;
    const invalid = validateAccountForm();
    if (invalid) {
      accountError.textContent = invalid.message;
      invalid.input.focus();
      return;
    }
    const username = accountUsernameInput.value.trim();
    const password = accountPasswordInput.value;
    const displayName = accountDisplayNameInput.value.trim();
    accountError.textContent = "";
    setAccountBusy(true);

    let session;
    try {
      session = accountMode === "register"
        ? await API.register(username, password, displayName)
        : await API.login(username, password);
    } catch (error) {
      setAccountBusy(false);
      accountError.textContent = error && error.message ? error.message : "暂时无法连接云端账号服务，请稍后再试。";
      return;
    }

    accountPasswordInput.value = "";
    setAccountBusy(false);
    renderAccount();
    if (accountDialog.open) accountDialog.close();
    showToast("已登录，正在同步云端书架…");
    await activateCloud();
    if (isCloudMode()) {
      const name = session && session.user && session.user.displayName ? session.user.displayName : "读者";
      const local = readLocalLibrarySnapshot();
      showToast(
        local.ok && local.books.length > 0
          ? "已登录「" + name + "」，可把本机 " + local.books.length + " 本书合并到云端。"
          : "已登录「" + name + "」，正在使用云端书架。"
      );
    }
  }

  async function handleLogout() {
    if (accountBusy || !API.configured) return;
    loggingOut = true;
    setAccountBusy(true);
    try {
      await API.logout();
    } finally {
      loggingOut = false;
      cloudLoadSeq += 1;
      cloudLoading = false;
      cloudLoadError = "";
      migrationBusy = false;
      migrationDismissed = false;
      migrationSummary = null;
      pendingImport = null;
      importReadSeq += 1;
      if (importDialog.open) importDialog.close();
      if (migrationDialog.open) migrationDialog.close();
      document.documentElement.dataset.yejianMode = "offline";
      books = loadBooks();
      setAccountBusy(false);
      resetFilters();
      renderAccount();
      renderMigrationBar();
      if (accountDialog.open) accountDialog.close();
      showToast("已退出登录，回到本机离线书架。");
      refreshReadingRoom();
    }
  }

  function handleUnauthorized() {
    if (!API.configured || loggingOut) return;
    cloudLoadSeq += 1;
    cloudLoading = false;
    cloudLoadError = "";
    migrationBusy = false;
    migrationDismissed = false;
    migrationSummary = null;
    pendingImport = null;
    importReadSeq += 1;
    document.documentElement.dataset.yejianMode = "offline";
    books = loadBooks();
    resetFilters();
    if (bookDialog.open) bookDialog.close();
    if (deleteDialog.open) deleteDialog.close();
    if (importDialog.open) importDialog.close();
    if (migrationDialog.open) migrationDialog.close();
    renderAccount();
    renderMigrationBar();
    if (accountDialog.open) {
      accountSignedIn.hidden = true;
      accountAuth.hidden = false;
      setAccountMode(accountMode);
      accountError.textContent = "登录已过期，请重新登录。";
    }
    showToast("云端登录已过期，已切回本机离线书架。");
    refreshReadingRoom();
  }

  /* ---------- 导出 / 导入界面 ---------- */

  function handleExportBooks() {
    if (isCloudMode() && cloudLoading) {
      showToast("云端书架还在读取，请稍候再导出。");
      return;
    }
    if (isCloudMode() && cloudLoadError) {
      showToast("云端书架读取失败，暂时无法导出。");
      return;
    }

    const payload = buildExportPayload(books, new Date());
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = exportFileName(new Date());
    link.style.display = "none";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(function () {
      URL.revokeObjectURL(url);
    }, 1500);
    showToast("已导出当前书架的 " + payload.books.length + " 本书。");
  }

  function renderImportPreview() {
    if (!pendingImport) return;
    const checked = importDialog.querySelector('input[name="import-mode"]:checked');
    const mode = checked && checked.value === "replace" ? "replace" : "merge";

    if (mode === "replace") {
      importSummary.textContent =
        "“" + pendingImport.fileName + "” 里有 " + pendingImport.books.length + " 本书，将完整替换本机现有书架。执行前会自动备份原数据。";
      confirmImportBtn.disabled = false;
      confirmImportBtn.textContent = "覆盖本机书架";
      return;
    }

    const current = readLocalLibrarySnapshot();
    if (!current.ok) {
      importSummary.textContent = "“" + pendingImport.fileName + "” 没有通过检查；当前本机书架也无法读取，已阻止合并。";
      confirmImportBtn.disabled = true;
      confirmImportBtn.textContent = "无法合并";
      return;
    }

    const existingIds = new Set(current.books.map(function (book) { return book.id; }));
    let additions = 0;
    let updates = 0;
    pendingImport.books.forEach(function (book) {
      if (existingIds.has(book.id)) updates += 1;
      else additions += 1;
    });
    importSummary.textContent =
      "“" + pendingImport.fileName + "” 里有 " + pendingImport.books.length + " 本书：" +
      additions + " 本新增，" + updates + " 本按 id 更新；其余现有书保留。";
    confirmImportBtn.disabled = false;
    confirmImportBtn.textContent = "合并到本机";
  }

  function openImportDialog() {
    if (!pendingImport) return;
    importTitle.textContent = "把旧书架接回来";
    importCloudNote.hidden = !isCloudMode();
    importModeField.hidden = false;
    importError.textContent = "";
    importError.hidden = true;
    cancelImportBtn.textContent = "取消";
    renderImportPreview();
    if (!importDialog.open) importDialog.showModal();
  }

  function showImportDialogError(fileName, message) {
    pendingImport = null;
    importTitle.textContent = "这份备份没能读入";
    importSummary.textContent = "“" + fileName + "” 没有通过检查；本机书架保持原样，没有写入任何内容。";
    importCloudNote.hidden = !isCloudMode();
    importModeField.hidden = true;
    importError.textContent = message;
    importError.hidden = false;
    confirmImportBtn.disabled = true;
    confirmImportBtn.textContent = "无法导入";
    cancelImportBtn.textContent = "关闭";
    if (!importDialog.open) importDialog.showModal();
  }

  async function handleImportFile(file) {
    const seq = ++importReadSeq;
    if (!file) return;
    try {
      if (typeof file.text !== "function") throw new Error("当前浏览器无法读取这个文件，请换用新版浏览器。");
      if (file.size > MAX_IMPORT_BYTES) throw new Error("文件超过 2 MB，无法作为本机书架备份导入。");
      const text = await file.text();
      if (seq !== importReadSeq) return;
      const parsedBooks = parseImportText(text);
      if (seq !== importReadSeq) return;
      pendingImport = { fileName: file.name || "未命名文件", books: parsedBooks };
      openImportDialog();
    } catch (error) {
      if (seq !== importReadSeq) return;
      pendingImport = null;
      showImportDialogError(file.name || "这个文件", error && error.message ? error.message : "无法读取这个文件。");
    } finally {
      importFileInput.value = "";
    }
  }

  function applyPendingImport() {
    if (!pendingImport || confirmImportBtn.disabled) return;
    const checked = importDialog.querySelector('input[name="import-mode"]:checked');
    const mode = checked && checked.value === "replace" ? "replace" : "merge";
    const current = readLocalLibrarySnapshot();
    const importedCount = pendingImport.books.length;

    if (!current.ok) {
      importError.textContent = "本机书架数据无法读取，已取消导入，原数据未被修改。";
      importError.hidden = false;
      return;
    }

    const nextBooks = mode === "replace"
      ? pendingImport.books.map(function (book) { return Object.assign({}, book); })
      : mergeImportedBooks(current.books, pendingImport.books);

    try {
      localStorage.setItem(IMPORT_BACKUP_KEY, current.raw === null ? "[]" : current.raw);
    } catch (error) {
      importError.textContent = "浏览器无法写入导入前备份（可能存储空间不足），已取消导入，原书架未改动。";
      importError.hidden = false;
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
      importError.textContent = "浏览器未允许写入本机书架，原书架未改动。请检查隐私模式或存储空间。";
      importError.hidden = false;
      return;
    }

    pendingImport = null;
    migrationSummary = null;
    migrationDismissed = false;
    importDialog.close();

    if (isCloudMode()) {
      renderMigrationBar();
      showToast("已导入 " + importedCount + " 本到本机书架；退出云端登录后可查看。");
      return;
    }

    books = nextBooks;
    resetFilters();
    renderMigrationBar();
    showToast(
      mode === "replace"
        ? "已用备份替换本机书架，共 " + nextBooks.length + " 本。"
        : "已合并到本机书架，共 " + nextBooks.length + " 本。"
    );
  }

  /* ---------- 本机书架迁移到云端 ---------- */

  function renderMigrationBar() {
    const local = readLocalLibrarySnapshot();
    const visible = Boolean(
      isCloudMode() &&
      !cloudLoading &&
      !cloudLoadError &&
      local.ok &&
      local.books.length > 0 &&
      !migrationDismissed
    );
    cloudMigrationBar.hidden = !visible;
    if (!visible) return;

    const count = local.books.length;
    cloudMigrateBtn.disabled = migrationBusy;
    cloudMigrateDismissBtn.disabled = migrationBusy;

    if (migrationSummary) {
      const summary = migrationSummary;
      cloudMigrationTitle.textContent = summary.failed > 0 ? "本机书架合并未全部完成" : "本机书架已合并到云端";
      cloudMigrationDesc.textContent = "本机 " + count + " 本仍完整保留在离线书架上；云端已有的同书名同作者图书不会重复新增。";
      cloudMigrateBtn.hidden = summary.failed === 0;
      cloudMigrateBtn.textContent = migrationBusy ? "正在合并…" : "重试合并本机 " + count + " 本";
      cloudMigrateDismissBtn.textContent = "知道了";
      cloudMigrationResult.hidden = false;
      let text =
        "新增 " + summary.added + " 本，更新 " + summary.updated + " 本，跳过 " + summary.skipped +
        " 本，失败 " + summary.failed + " 本。";
      if (summary.failed > 0) {
        text += " 失败：" + summary.errors.slice(0, 3).map(function (item) {
          return "《" + item.title + "》" + item.message;
        }).join("；");
        if (summary.errors.length > 3) text += " 等";
      }
      cloudMigrationResult.textContent = text;
      return;
    }

    cloudMigrationTitle.textContent = "把本机书架也带过来？";
    cloudMigrationDesc.textContent = "本机有 " + count + " 本书，可以合并到当前云端账号。相同书名和作者不会重复新增，本机数据会保留。";
    cloudMigrateBtn.hidden = false;
    cloudMigrateBtn.textContent = migrationBusy ? "正在合并…" : "把本机 " + count + " 本合并到云端";
    cloudMigrateDismissBtn.textContent = "暂不导入";
    cloudMigrationResult.hidden = true;
    cloudMigrationResult.textContent = "";
  }

  function openMigrationDialog() {
    if (migrationBusy) return;
    const local = readLocalLibrarySnapshot();
    if (!local.ok) {
      showToast(local.message || "本机书架数据无法读取，暂时无法合并。");
      return;
    }
    if (local.books.length === 0) {
      showToast("本机书架是空的，没有可以合并的书。");
      renderMigrationBar();
      return;
    }
    migrationTitle.textContent = "把本机 " + local.books.length + " 本书合并到云端？";
    migrationDesc.textContent =
      "本机有 " + local.books.length + " 本书，可以合并到当前云端账号。相同书名和作者不会重复新增，本机数据会保留。";
    migrationError.textContent = "";
    migrationError.hidden = true;
    confirmMigrationBtn.disabled = false;
    cancelMigrationBtn.disabled = false;
    confirmMigrationBtn.textContent = "合并到云端";
    if (!migrationDialog.open) migrationDialog.showModal();
  }

  function dismissMigration() {
    if (migrationBusy) return;
    if (migrationDialog.open) migrationDialog.close();
    migrationDismissed = true;
    renderMigrationBar();
    if (!migrationSummary) showToast("已暂不导入，本机书架保持不变。");
  }

  async function runCloudMigration() {
    if (migrationBusy) return;
    const localSnapshot = readLocalLibrarySnapshot();
    if (!localSnapshot.ok || localSnapshot.books.length === 0) {
      migrationError.textContent = localSnapshot.message || "本机书架是空的，没有可以合并的书。";
      migrationError.hidden = false;
      return;
    }
    if (!isCloudMode() || !API.isAuthenticated()) {
      migrationError.textContent = "云端登录状态已变化，请重新登录后再合并。";
      migrationError.hidden = false;
      return;
    }

    migrationBusy = true;
    migrationError.hidden = true;
    confirmMigrationBtn.disabled = true;
    cancelMigrationBtn.disabled = true;
    confirmMigrationBtn.textContent = "正在合并…";
    renderMigrationBar();

    const summary = { total: localSnapshot.books.length, added: 0, updated: 0, skipped: 0, failed: 0, errors: [] };
    const cloudSnapshot = books.slice();

    for (let index = 0; index < localSnapshot.books.length; index += 1) {
      const localBook = localSnapshot.books[index];
      try {
        if (!isCloudMode() || !API.isAuthenticated()) throw new Error("云端登录已过期或已退出，已停止合并。");
        const payload = cloudBookPayload(localBook);
        const match = cloudSnapshot.find(function (item) {
          return item.title === localBook.title && item.author === localBook.author;
        });

        if (match && IMPORT_FIELDS.every(function (field) { return match[field] === payload[field]; })) {
          summary.skipped += 1;
          continue;
        }

        if (match) {
          const updated = await API.updateBook(match.id, payload);
          const saved = sanitizeBook(
            updated && typeof updated === "object" ? updated : Object.assign({}, match, payload, { rating: payload.rating })
          );
          const matchIndex = cloudSnapshot.indexOf(match);
          if (saved && matchIndex >= 0) cloudSnapshot[matchIndex] = saved;
          summary.updated += 1;
        } else {
          const created = await API.createBook(payload);
          const saved = sanitizeBook(
            created && typeof created === "object" ? created : Object.assign({}, localBook, { addedAt: Date.now() })
          );
          cloudSnapshot.push(saved || sanitizeBook(Object.assign({}, localBook, { id: createId() })));
          summary.added += 1;
        }
      } catch (error) {
        summary.failed += 1;
        summary.errors.push({
          title: localBook.title,
          message: error && error.message ? error.message : "请求失败"
        });
        if (!isCloudMode() || !API.isAuthenticated()) {
          for (let rest = index + 1; rest < localSnapshot.books.length; rest += 1) {
            summary.failed += 1;
            summary.errors.push({ title: localSnapshot.books[rest].title, message: "云端登录已失效，尚未尝试。" });
          }
          break;
        }
      }
    }

    migrationSummary = summary;
    migrationBusy = false;
    confirmMigrationBtn.disabled = false;
    cancelMigrationBtn.disabled = false;
    confirmMigrationBtn.textContent = "合并到云端";
    if (migrationDialog.open) migrationDialog.close();
    if (isCloudMode() && API.isAuthenticated()) await loadCloudBooks();
    renderMigrationBar();
    showToast(
      "迁移完成：新增 " + summary.added + " 本，更新 " + summary.updated + " 本，跳过 " + summary.skipped +
      " 本，失败 " + summary.failed + " 本。"
    );
  }

  /* ---------- 筛选与排序 ---------- */

  function getVisibleBooks() {
    const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);

    const visible = books.filter(function (book) {
      if (filter !== "all" && book.status !== filter) return false;
      if (terms.length === 0) return true;

      const haystack = [book.title, book.author, book.category, book.note].join("\n").toLowerCase();
      return terms.every(function (term) {
        return haystack.includes(term);
      });
    });

    return visible.sort(function (a, b) {
      if (sortBy === "title") {
        return a.title.localeCompare(b.title, "zh-Hans-CN") || b.addedAt - a.addedAt;
      }
      if (sortBy === "rating") {
        return (b.rating === null ? -1 : b.rating) - (a.rating === null ? -1 : a.rating) || b.addedAt - a.addedAt;
      }
      return b.addedAt - a.addedAt;
    });
  }

  /* ---------- 渲染 ---------- */

  function renderStats() {
    const counts = { all: books.length, want: 0, reading: 0, read: 0 };
    books.forEach(function (book) {
      counts[book.status] += 1;
    });

    document.querySelectorAll("[data-count-for]").forEach(function (element) {
      element.textContent = String(counts[element.dataset.countFor]);
    });

    document.querySelectorAll("[data-filter]").forEach(function (button) {
      button.setAttribute("aria-pressed", String(button.dataset.filter === filter));
    });

    document.querySelectorAll("[data-stat-filter]").forEach(function (button) {
      button.setAttribute("aria-pressed", String(button.dataset.statFilter === filter));
    });
  }

  function renderSpotlight() {
    const readingBooks = books
      .filter(function (book) {
        return book.status === "reading";
      })
      .sort(function (a, b) {
        return b.addedAt - a.addedAt;
      });

    PALETTES.forEach(function (palette) {
      heroArt.classList.remove("palette-" + palette);
    });

    const current = readingBooks[0];
    if (!current) {
      heroArt.classList.add("palette-forest");
      spotlightLabel.textContent = "下一本";
      spotlightTitle.textContent = "下一本，读什么？";
      spotlightTitle.dataset.length = "medium";
      spotlightAuthor.textContent = "从书架里挑一本开始";
      spotlightGlyph.textContent = "书";
      return;
    }

    heroArt.classList.add("palette-" + current.palette);
    spotlightLabel.textContent = "此刻正在读";
    spotlightTitle.textContent = current.title;
    spotlightAuthor.textContent = current.author;

    const characters = Array.from(current.title);
    spotlightGlyph.textContent = characters[0] || "读";
    spotlightTitle.dataset.length = characters.length <= 10 ? "short" : characters.length <= 16 ? "medium" : "long";
  }

  function createBookCard(book) {
    const card = node("article", "book-card");
    card.dataset.id = book.id;
    card.dataset.status = book.status;

    // 装饰性书封：与正文重复的信息不再让读屏器重复朗读。
    const cover = node("div", "book-cover palette-" + book.palette);
    cover.setAttribute("aria-hidden", "true");

    const coverBody = node("div", "cover-body");
    coverBody.append(node("span", "cover-category", book.category));
    coverBody.append(node("div", "cover-title", book.title));
    coverBody.append(node("span", "cover-author", book.author));
    cover.append(coverBody);
    cover.append(node("span", "cover-emblem", Array.from(book.title)[0] || "书"));

    const info = node("div", "book-info");
    const heading = node("div", "book-heading");
    const headingText = node("div", "book-text");
    headingText.append(node("h3", "book-title", book.title));
    headingText.append(node("p", "book-author", book.author));
    heading.append(headingText);

    const statusBadge = node("span", "status-badge status-" + book.status, STATUS_META[book.status].label);
    heading.append(statusBadge);
    info.append(heading);

    if (book.status === "read" && book.rating) {
      const ratingLine = node("div", "book-rating");
      ratingLine.setAttribute("aria-label", "我的评分：" + book.rating + " 星，满分 5 星");
      const stars = node("span", "book-rating-stars", "★".repeat(book.rating) + "☆".repeat(5 - book.rating));
      stars.setAttribute("aria-hidden", "true");
      ratingLine.append(stars);
      info.append(ratingLine);
    }

    if (book.note) {
      info.append(node("p", "book-note", book.note));
    }

    const footer = node("div", "book-footer");
    footer.append(node("span", "book-category", book.category));

    const actions = node("div", "book-actions");
    const editButton = node("button", "text-btn", "编辑");
    editButton.type = "button";
    editButton.dataset.action = "edit";
    editButton.setAttribute("aria-label", "编辑《" + book.title + "》");

    const deleteButton = node("button", "text-btn text-btn-danger", "删除");
    deleteButton.type = "button";
    deleteButton.dataset.action = "delete";
    deleteButton.setAttribute("aria-label", "删除《" + book.title + "》");

    actions.append(editButton, deleteButton);
    footer.append(actions);
    info.append(footer);

    card.append(cover, info);
    return card;
  }

  function renderGrid() {
    const visible = getVisibleBooks();
    visibleCount.textContent = String(visible.length);

    bookGrid.replaceChildren.apply(bookGrid, visible.map(createBookCard));
    const isEmpty = visible.length === 0;
    bookGrid.hidden = isEmpty;
    emptyState.hidden = !isEmpty;

    if (!isEmpty) return;

    if (cloudLoading) {
      emptyTitle.textContent = "正在读取你的云端书架";
      emptyDesc.textContent = "书籍、评分和读书笔记都在账号里，马上就好。";
      emptyAction.textContent = "请稍候";
      return;
    }

    if (isCloudMode() && cloudLoadError) {
      emptyTitle.textContent = "云端书架暂时没能读取";
      emptyDesc.textContent = cloudLoadError;
      emptyAction.textContent = "重新读取";
      return;
    }

    if (books.length === 0) {
      emptyTitle.textContent = "书架还是空的";
      emptyDesc.textContent = "把最近想读的书添进来，第一本总是最特别的。";
      emptyAction.textContent = "添一本书";
      return;
    }

    emptyTitle.textContent = "没有找到这本书";
    emptyDesc.textContent = query.trim()
      ? "换个关键词试试，或者清除筛选，看看书架上还有哪些书。"
      : "这个状态的书架还是空的，清除筛选看看其他书吧。";
    emptyAction.textContent = "清除筛选";
  }

  function render() {
    renderStats();
    renderSpotlight();
    renderGrid();
  }

  function setFilter(nextFilter, shouldScroll) {
    filter = nextFilter;
    render();

    if (shouldScroll) {
      const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      shelf.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" });
    }
  }

  function resetFilters() {
    filter = "all";
    query = "";
    searchInput.value = "";
    render();
  }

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
      const value = titleInput.value.trim();
      if (!value) message = "请写下书名。";
      else if (value.length > 60) message = "书名最多 60 个字。";
    } else if (name === "author") {
      const value = authorInput.value.trim();
      if (!value) message = "请写下作者。";
      else if (value.length > 40) message = "作者最多 40 个字。";
    } else if (name === "category") {
      if (!CATEGORIES.includes(categorySelect.value)) message = "请为这本书选一个分类。";
    } else if (name === "note") {
      if (noteInput.value.length > 120) message = "读书笔记最多 120 个字。";
    }

    setFieldError(name, message);
    return !message;
  }

  function selectedStatus() {
    const checked = bookForm.querySelector('input[name="status"]:checked');
    return checked ? checked.value : "want";
  }

  function selectedPalette() {
    const checked = bookForm.querySelector('input[name="palette"]:checked');
    return checked && PALETTES.includes(checked.value) ? checked.value : "forest";
  }

  function syncStatusFields(resetRating) {
    const isRead = selectedStatus() === "read";
    ratingField.hidden = !isRead;
    if (!isRead && resetRating) ratingSelect.value = "";
  }

  function updateNoteCount() {
    noteCount.textContent = noteInput.value.length + " / 120";
  }

  function openAdd() {
    editingId = null;
    bookForm.reset();
    clearAllErrors();
    syncStatusFields(true);
    updateNoteCount();

    // 新书默认轮换封面色，让书架看起来更有层次；仍然可以手动更改。
    const defaultPalette = PALETTES[books.length % PALETTES.length];
    const paletteRadio = bookForm.querySelector('input[name="palette"][value="' + defaultPalette + '"]');
    if (paletteRadio) paletteRadio.checked = true;

    dialogTitle.textContent = "添一本书";
    dialogSubtitle.textContent = "记下书名和作者，剩下的慢慢补。";
    saveBookBtn.textContent = "放进书架";

    bookDialog.showModal();
    titleInput.focus();
  }

  function openEdit(id) {
    const book = books.find(function (item) {
      return item.id === id;
    });
    if (!book) return;

    editingId = book.id;
    bookForm.reset();
    clearAllErrors();

    titleInput.value = book.title;
    authorInput.value = book.author;
    categorySelect.value = book.category;
    noteInput.value = book.note;

    const statusRadio = bookForm.querySelector('input[name="status"][value="' + book.status + '"]');
    if (statusRadio) statusRadio.checked = true;

    const paletteRadio = bookForm.querySelector('input[name="palette"][value="' + book.palette + '"]');
    if (paletteRadio) paletteRadio.checked = true;

    syncStatusFields(false);
    ratingSelect.value = book.rating === null ? "" : String(book.rating);
    updateNoteCount();

    dialogTitle.textContent = "编辑这本书";
    dialogSubtitle.textContent = "读到哪里，就记到哪里，随时可以回来改。";
    saveBookBtn.textContent = "保存修改";

    bookDialog.showModal();
    titleInput.focus();
    titleInput.setSelectionRange(titleInput.value.length, titleInput.value.length);
  }

  function closeBookDialog() {
    if (bookDialog.open) bookDialog.close();
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (bookActionBusy) return;

    // 先校验所有字段，让用户一次看清需要改哪里；再把焦点放到第一个无效项。
    const invalidNames = ["title", "author", "category", "note"].filter(function (name) {
      return !validateField(name);
    });
    if (invalidNames.length > 0) {
      FIELD_CONFIG[invalidNames[0]].input.focus();
      return;
    }

    const status = selectedStatus();
    const ratingValue = status === "read" ? Number(ratingSelect.value) : NaN;
    const rating = Number.isInteger(ratingValue) && ratingValue >= 1 && ratingValue <= 5 ? ratingValue : null;
    const fields = {
      title: titleInput.value.trim(),
      author: authorInput.value.trim(),
      category: categorySelect.value,
      status: status,
      rating: rating,
      palette: selectedPalette(),
      note: noteInput.value.trim()
    };

    if (isCloudMode()) {
      const wasEditing = Boolean(editingId);
      const targetId = editingId;
      bookActionBusy = true;
      saveBookBtn.disabled = true;
      saveBookBtn.textContent = "保存中…";
      try {
        let saved;
        if (wasEditing) {
          if (!books.some(function (book) { return book.id === targetId; })) {
            bookDialog.close();
            showToast("这本书已经不在书架上了，没有保存修改。");
            return;
          }
          saved = await API.updateBook(targetId, fields);
        } else {
          saved = await API.createBook(fields);
        }
        if (!isCloudMode()) return;
        const normalized = sanitizeBook(saved);
        if (!normalized) throw new Error("服务器返回的图书数据格式不正确。");

        if (wasEditing) {
          const index = books.findIndex(function (book) { return book.id === targetId; });
          if (index >= 0) books[index] = normalized;
          else books.unshift(normalized);
          render();
          bookDialog.close();
          showToast("已保存对《" + normalized.title + "》的修改。");
          return;
        }

        books.unshift(normalized);
        const visibleAfterAdd = getVisibleBooks().some(function (book) {
          return book.id === normalized.id;
        });
        if (!visibleAfterAdd) {
          filter = "all";
          query = "";
          searchInput.value = "";
        }
        render();
        bookDialog.close();
        showToast("《" + normalized.title + "》已放进云端书架。");
        return;
      } catch (error) {
        // 401 已由全局处理器切回离线并给出过期提示，不再用“保存/删除失败”覆盖它。
        if (!isCloudMode()) return;
        if (error && error.fields) {
          ["title", "author", "category", "note"].forEach(function (name) {
            if (error.fields[name]) setFieldError(name, String(error.fields[name]));
          });
        }
        showToast("没有保存：" + (error && error.message ? error.message : "请稍后再试。"));
        return;
      } finally {
        bookActionBusy = false;
        saveBookBtn.disabled = false;
        saveBookBtn.textContent = editingId ? "保存修改" : "放进书架";
      }
    }

    if (editingId) {
      const index = books.findIndex(function (book) {
        return book.id === editingId;
      });
      if (index === -1) {
        bookDialog.close();
        showToast("这本书已经不在书架上了，没有保存修改。");
        return;
      }

      const savedTitle = fields.title;
      books[index] = Object.assign({}, books[index], fields);
      const stored = persist();
      render();
      bookDialog.close();
      showToast(
        stored
          ? "已保存对《" + savedTitle + "》的修改。"
          : "已更新《" + savedTitle + "》，但浏览器未允许本地保存，刷新后可能丢失。"
      );
      return;
    }

    const newBook = Object.assign({ id: createId(), addedAt: Date.now() }, fields);
    books.unshift(newBook);
    const stored = persist();

    // 添加后如果当前搜索或筛选会把它藏起来，就回到全部书架，避免“加完却找不到”。
    const visibleAfterAdd = getVisibleBooks().some(function (book) {
      return book.id === newBook.id;
    });
    if (!visibleAfterAdd) {
      filter = "all";
      query = "";
      searchInput.value = "";
    }

    render();
    bookDialog.close();
    showToast(
      stored
        ? "《" + newBook.title + "》已放进书架。"
        : "《" + newBook.title + "》已放进书架，但浏览器未允许本地保存，刷新后可能丢失。"
    );
  }

  /* ---------- 删除确认 ---------- */

  function openDelete(id) {
    const book = books.find(function (item) {
      return item.id === id;
    });
    if (!book) return;

    pendingDeleteId = book.id;
    deleteTitle.textContent = "要把《" + book.title + "》从书架上拿走吗？";
    deleteDesc.textContent = "删除后无法恢复，已经写下的那句读书笔记也会一起消失。";
    deleteDialog.showModal();
    cancelDeleteBtn.focus();
  }

  async function confirmDelete() {
    if (!pendingDeleteId || bookActionBusy) return;

    const index = books.findIndex(function (book) {
      return book.id === pendingDeleteId;
    });
    if (index === -1) {
      deleteDialog.close();
      return;
    }

    if (isCloudMode()) {
      const targetId = pendingDeleteId;
      const cloudTitle = books[index].title;
      bookActionBusy = true;
      confirmDeleteBtn.disabled = true;
      confirmDeleteBtn.textContent = "删除中…";
      try {
        await API.deleteBook(targetId);
        if (!isCloudMode()) return;
        const latestIndex = books.findIndex(function (book) { return book.id === targetId; });
        if (latestIndex >= 0) books.splice(latestIndex, 1);
        render();
        deleteDialog.close();
        showToast("《" + cloudTitle + "》已从云端书架移除。");
        window.requestAnimationFrame(function () {
          addBookBtn.focus({ preventScroll: true });
        });
      } catch (error) {
        if (!isCloudMode()) return;
        showToast("没有删除：" + (error && error.message ? error.message : "请稍后再试。"));
      } finally {
        bookActionBusy = false;
        confirmDeleteBtn.disabled = false;
        confirmDeleteBtn.textContent = "确认删除";
      }
      return;
    }

    const removedTitle = books[index].title;
    books.splice(index, 1);
    const stored = persist();
    render();
    deleteDialog.close();
    showToast(
      stored
        ? "《" + removedTitle + "》已从书架移除。"
        : "《" + removedTitle + "》已移除，但浏览器未允许本地保存，刷新后可能恢复。"
    );

    // 被点的“删除”按钮已经随卡片消失，把焦点交给页面上仍然存在的添加按钮。
    window.requestAnimationFrame(function () {
      addBookBtn.focus({ preventScroll: true });
    });
  }

  /* ---------- 事件绑定 ---------- */

  workspaceTabs.forEach(function (tab) {
    tab.addEventListener("click", function () {
      setWorkspace(tab.dataset.workspaceTab);
    });
  });

  accountButton.addEventListener("click", openAccount);
  closeAccountDialogBtn.addEventListener("click", function () {
    if (!accountBusy) accountDialog.close();
  });
  useOfflineBtn.addEventListener("click", function () {
    if (!accountBusy) accountDialog.close();
  });
  accountForm.addEventListener("submit", handleAccountSubmit);
  authModeTabs.forEach(function (tab) {
    tab.addEventListener("click", function () {
      if (!accountBusy) setAccountMode(tab.dataset.authMode);
    });
  });
  fillDemoBtn.addEventListener("click", function () {
    if (accountBusy) return;
    if (accountMode !== "login") setAccountMode("login");
    accountUsernameInput.value = "demo";
    accountPasswordInput.value = "demo1234";
    accountDisplayNameInput.value = "";
    accountError.textContent = "";
    showToast("已填入公开演示账号，点击“登录并同步”即可体验。");
    accountSubmitBtn.focus();
  });
  accountLogoutBtn.addEventListener("click", handleLogout);
  [accountUsernameInput, accountDisplayNameInput, accountPasswordInput].forEach(function (input) {
    input.addEventListener("input", function () {
      if (accountError.textContent) accountError.textContent = "";
    });
  });
  accountDialog.addEventListener("close", function () {
    accountError.textContent = "";
    if (!accountBusy) accountPasswordInput.value = "";
  });
  window.addEventListener("yejian:unauthorized", handleUnauthorized);

  addBookBtn.addEventListener("click", openAdd);
  closeBookDialogBtn.addEventListener("click", closeBookDialog);
  cancelBookDialogBtn.addEventListener("click", closeBookDialog);
  bookForm.addEventListener("submit", handleSubmit);

  bookForm.querySelectorAll('input[name="status"]').forEach(function (radio) {
    radio.addEventListener("change", function () {
      syncStatusFields(true);
    });
  });

  titleInput.addEventListener("input", function () {
    if (titleInput.hasAttribute("aria-invalid")) validateField("title");
  });
  authorInput.addEventListener("input", function () {
    if (authorInput.hasAttribute("aria-invalid")) validateField("author");
  });
  categorySelect.addEventListener("change", function () {
    if (categorySelect.hasAttribute("aria-invalid")) validateField("category");
  });
  noteInput.addEventListener("input", function () {
    updateNoteCount();
    if (noteInput.hasAttribute("aria-invalid")) validateField("note");
  });

  bookDialog.addEventListener("close", function () {
    editingId = null;
    clearAllErrors();
  });

  cancelDeleteBtn.addEventListener("click", function () {
    deleteDialog.close();
  });
  confirmDeleteBtn.addEventListener("click", confirmDelete);
  deleteDialog.addEventListener("close", function () {
    pendingDeleteId = null;
  });

  exportBooksBtn.addEventListener("click", handleExportBooks);
  importBooksBtn.addEventListener("click", function () {
    importFileInput.click();
  });
  importFileInput.addEventListener("change", function () {
    const file = importFileInput.files && importFileInput.files[0];
    handleImportFile(file);
  });
  importModeInputs.forEach(function (input) {
    input.addEventListener("change", renderImportPreview);
  });
  closeImportDialogBtn.addEventListener("click", function () {
    importDialog.close();
  });
  cancelImportBtn.addEventListener("click", function () {
    importDialog.close();
  });
  confirmImportBtn.addEventListener("click", applyPendingImport);
  importDialog.addEventListener("close", function () {
    pendingImport = null;
    importError.hidden = true;
    importError.textContent = "";
    importModeField.hidden = false;
    confirmImportBtn.disabled = false;
    cancelImportBtn.textContent = "取消";
  });

  cloudMigrateBtn.addEventListener("click", openMigrationDialog);
  cloudMigrateDismissBtn.addEventListener("click", dismissMigration);
  cancelMigrationBtn.addEventListener("click", dismissMigration);
  confirmMigrationBtn.addEventListener("click", runCloudMigration);
  migrationDialog.addEventListener("cancel", function (event) {
    if (migrationBusy) event.preventDefault();
  });
  migrationDialog.addEventListener("close", function () {
    if (!migrationBusy) {
      migrationError.hidden = true;
      migrationError.textContent = "";
    }
  });
  migrationDialog.addEventListener("click", function (event) {
    if (migrationBusy) return;
    if (event.target !== migrationDialog) return;
    const rect = migrationDialog.getBoundingClientRect();
    const inside =
      event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom;
    if (!inside) migrationDialog.close();
  });

  // 点击遮罩关闭；点在对话框自身的边距上也仍然算在框内，不误关闭。
  [bookDialog, deleteDialog, accountDialog, importDialog].forEach(function (dialog) {
    dialog.addEventListener("click", function (event) {
      if (event.target !== dialog) return;
      if (dialog === accountDialog && accountBusy) return;
      if (dialog === importDialog && (isCloudMode() && cloudLoading)) return;
      const rect = dialog.getBoundingClientRect();
      const inside =
        event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom;
      if (!inside) dialog.close();
    });
  });

  bookGrid.addEventListener("click", function (event) {
    const target = event.target instanceof Element ? event.target.closest("button[data-action]") : null;
    if (!target) return;

    const card = target.closest(".book-card");
    if (!card) return;

    if (target.dataset.action === "edit") openEdit(card.dataset.id);
    if (target.dataset.action === "delete") openDelete(card.dataset.id);
  });

  document.querySelectorAll("[data-filter]").forEach(function (button) {
    button.addEventListener("click", function () {
      setFilter(button.dataset.filter, false);
    });
  });

  document.querySelectorAll("[data-stat-filter]").forEach(function (button) {
    button.addEventListener("click", function () {
      setFilter(button.dataset.statFilter, true);
    });
  });

  searchInput.addEventListener("input", function () {
    query = searchInput.value;
    render();
  });
  // 某些浏览器点击搜索框里自带的清除按钮时只触发 search 事件。
  searchInput.addEventListener("search", function () {
    query = searchInput.value;
    render();
  });

  sortSelect.addEventListener("change", function () {
    sortBy = sortSelect.value;
    render();
  });

  emptyAction.addEventListener("click", function () {
    if (isCloudMode() && cloudLoading) return;
    if (isCloudMode() && cloudLoadError) {
      loadCloudBooks();
      return;
    }
    if (books.length === 0) {
      openAdd();
    } else {
      resetFilters();
    }
  });

  document.addEventListener("keydown", function (event) {
    if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) return;
    if (
      bookDialog.open || deleteDialog.open || accountDialog.open || importDialog.open || migrationDialog.open ||
      document.body.classList.contains("reader-open")
    ) return;

    const active = document.activeElement;
    if (active instanceof Element) {
      if (active.isContentEditable) return;
      if (["INPUT", "TEXTAREA", "SELECT"].includes(active.tagName)) return;
    }

    event.preventDefault();
    searchInput.focus();
  });

  // 同一个浏览器里开了多个页签时，让书架保持同步。
  window.addEventListener("storage", function (event) {
    if (isCloudMode()) return;
    if (event.key !== STORAGE_KEY || event.newValue === null) return;
    try {
      const parsed = JSON.parse(event.newValue);
      if (!Array.isArray(parsed)) return;
      books = normalizeBooks(parsed);
      render();
      showToast("书架已同步另一个页签里的修改。");
    } catch (error) {
      // 无效内容不覆盖当前正在查看的书架。
    }
  });

  /* ---------- 启动 ---------- */

  window.YejianLibraryTools = Object.freeze({
    exportFileName: exportFileName,
    buildExportPayload: buildExportPayload,
    parseImportText: parseImportText,
    mergeImportedBooks: mergeImportedBooks,
    readLocalLibrarySnapshot: readLocalLibrarySnapshot,
    cloudBookPayload: cloudBookPayload
  });
  document.documentElement.dataset.yejianMode = "offline";
  render();
  renderMigrationBar();
  renderAccount();
  if (API.configured && API.isAuthenticated()) {
    activateCloud();
  }

  if (startupNotice) {
    window.setTimeout(function () {
      showToast(startupNotice);
    }, 500);
  }
})();
