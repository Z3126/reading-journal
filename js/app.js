/* 页间 · 我的阅读记录
 * 纯原生 JavaScript：没有框架、没有构建步骤。
 * 默认离线：数据只保存在当前浏览器的 localStorage 中。
 * 显式配置 API 并登录后，书架才改为读写 Java 云端服务中的个人账号数据。
 */

(function () {
  "use strict";

  const STORAGE_KEY = "yejian-library-v1";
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
    document.documentElement.dataset.yejianMode = "cloud";
    filter = "all";
    query = "";
    sortBy = "recent";
    searchInput.value = "";
    sortSelect.value = "recent";
    books = [];
    cloudLoadError = "";
    render();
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
      showToast("已登录「" + name + "」，正在使用云端书架。");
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
      document.documentElement.dataset.yejianMode = "offline";
      books = loadBooks();
      setAccountBusy(false);
      resetFilters();
      renderAccount();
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
    document.documentElement.dataset.yejianMode = "offline";
    books = loadBooks();
    resetFilters();
    if (bookDialog.open) bookDialog.close();
    if (deleteDialog.open) deleteDialog.close();
    renderAccount();
    if (accountDialog.open) {
      accountSignedIn.hidden = true;
      accountAuth.hidden = false;
      setAccountMode(accountMode);
      accountError.textContent = "登录已过期，请重新登录。";
    }
    showToast("云端登录已过期，已切回本机离线书架。");
    refreshReadingRoom();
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

  // 点击遮罩关闭；点在对话框自身的边距上也仍然算在框内，不误关闭。
  [bookDialog, deleteDialog, accountDialog].forEach(function (dialog) {
    dialog.addEventListener("click", function (event) {
      if (event.target !== dialog) return;
      if (dialog === accountDialog && accountBusy) return;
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
    if (bookDialog.open || deleteDialog.open || accountDialog.open || document.body.classList.contains("reader-open")) return;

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

  document.documentElement.dataset.yejianMode = "offline";
  render();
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
