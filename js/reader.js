/* 页间数字阅览室：本地 EPUB 渲染、阅读进度、原文摘录与页边批注。
   离线时只读写本机；连接并登录 Java 云端后，改由个人账号保存。 */
(function (global) {
  "use strict";

  const API = global.YejianAPI;
  const Library = global.YejianEbooks;
  const PROGRESS_KEY = "yejian-reader-progress-v1";
  const NOTES_KEY = "yejian-reader-notes-v1";
  const FONT_KEY = "yejian-reader-font-size-v1";
  const FONT_LEVELS = ["small", "medium", "large"];
  const FONT_OPTIONS = {
    small: { label: "小", size: "88%" },
    medium: { label: "中", size: "100%" },
    large: { label: "大", size: "118%" }
  };
  const COMMENT_MAX = 500;
  const EXCERPT_MAX = 1000;
  const LOCATION_MAX = 255;
  const SVG_NS = "http://www.w3.org/2000/svg";
  // 公版 EPUB 自带的样式年代较早：统一成纸书式衬线排版，并约束标题与媒体宽度，避免手机上撑破分页。
  const PAPER_THEME = {
    "body": {
      "font-family": 'Georgia, "Times New Roman", "Noto Serif", serif !important',
      "line-height": "1.72 !important",
      "color": "#2c2d27 !important",
      "background-color": "#fffdf7 !important",
      "text-align": "left !important",
      "overflow-wrap": "break-word"
    },
    "p": {
      "line-height": "1.72 !important",
      "orphans": "2",
      "widows": "2"
    },
    "h1": {
      "font-family": 'Georgia, "Times New Roman", "Noto Serif", serif !important',
      "font-size": "2em !important",
      "line-height": "1.28 !important",
      "letter-spacing": "0.01em !important",
      "word-spacing": "normal !important",
      "text-align": "center !important",
      "overflow-wrap": "break-word"
    },
    "h2": {
      "font-family": 'Georgia, "Times New Roman", "Noto Serif", serif !important',
      "font-size": "1.35em !important",
      "line-height": "1.35 !important",
      "letter-spacing": "0.01em !important",
      "word-spacing": "normal !important",
      "overflow-wrap": "break-word"
    },
    "h3, h4, h5, h6": {
      "font-family": 'Georgia, "Times New Roman", "Noto Serif", serif !important',
      "line-height": "1.4 !important",
      "overflow-wrap": "break-word"
    },
    "img": {
      "max-width": "100% !important"
    },
    "a:link, a:visited": {
      "color": "#0b6657 !important",
      "text-decoration": "none !important"
    }
  };

  const $ = function (id) { return document.getElementById(id); };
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
    notesList: $("reader-notes-list")
  };

  if (!nodes.shell || !nodes.grid) return;

  let roomCatalog = Library.all();
  let cloudProgress = new Map();
  let roomRequestId = 0;

  let readerOpen = false;
  let currentBookId = null;
  let engine = null;
  let rendition = null;
  let locationsReady = false;
  let loadToken = 0;
  let notesRevision = 0;
  let activeProgress = { ebookId: null, location: "", percentage: 0, updatedAt: 0 };
  let currentNotes = [];
  let editingNoteId = null;
  let pendingSelection = null;
  let notesOpen = true;
  let composerBusy = false;
  let noteActionBusy = false;
  let lastFocused = null;
  let progressTimer = 0;
  let cloudRetryTimer = 0;
  let cloudSaveSeq = 0;
  let cloudSaveChain = Promise.resolve();
  let highlightedLocations = new Set();
  let fontSizeLevel = readFontLevel();

  function element(tag, className, text) {
    const item = document.createElement(tag);
    if (className) item.className = className;
    if (text !== undefined && text !== null) item.textContent = text;
    return item;
  }

  function makeArrow() {
    const svg = document.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(SVG_NS, "path");
    path.setAttribute("d", "M5 12h14m-5-5 5 5-5 5");
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "2");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    svg.append(path);
    return svg;
  }

  function isCloudMode() {
    return Boolean(
      API &&
      API.isAuthenticated() &&
      document.documentElement.dataset.yejianMode === "cloud"
    );
  }

  function clampPercentage(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return 0;
    return Math.round(Math.max(0, Math.min(100, number)) * 100) / 100;
  }

  function normalizePercentage(value) {
    return clampPercentage(value);
  }

  function formatPercentage(value) {
    const number = clampPercentage(value);
    return number.toFixed(1).replace(/\.0$/, "") + "%";
  }

  function normalizeLocation(value) {
    return typeof value === "string" ? value.slice(0, LOCATION_MAX) : "";
  }

  function readJson(key) {
    try {
      const raw = global.localStorage.getItem(key);
      return raw === null ? null : JSON.parse(raw);
    } catch (error) {
      return null;
    }
  }

  function writeJson(key, value) {
    try {
      global.localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (error) {
      return false;
    }
  }

  function readFontLevel() {
    try {
      const saved = global.localStorage.getItem(FONT_KEY);
      return FONT_LEVELS.includes(saved) ? saved : "medium";
    } catch (error) {
      return "medium";
    }
  }

  function saveFontLevel(level) {
    try {
      global.localStorage.setItem(FONT_KEY, level);
      return true;
    } catch (error) {
      return false;
    }
  }

  function applyRenditionFontSize(target) {
    if (!target || !target.themes || typeof target.themes.fontSize !== "function") return;
    target.themes.fontSize(FONT_OPTIONS[fontSizeLevel].size);
  }

  function updateFontControls() {
    if (nodes.fontSmaller) nodes.fontSmaller.disabled = fontSizeLevel === "small";
    if (nodes.fontLarger) nodes.fontLarger.disabled = fontSizeLevel === "large";
    if (nodes.fontLabel) nodes.fontLabel.textContent = FONT_OPTIONS[fontSizeLevel].label;
    if (nodes.shell) nodes.shell.dataset.fontSize = fontSizeLevel;
  }

  function setFontLevel(nextLevel) {
    if (!FONT_LEVELS.includes(nextLevel) || nextLevel === fontSizeLevel) return;
    fontSizeLevel = nextLevel;
    saveFontLevel(fontSizeLevel);
    // 只改渲染样式，不重新 display，也不改写 CFI 与阅读进度。
    applyRenditionFontSize(rendition);
    updateFontControls();
  }

  /* ---------- 本机数据与云端对象的统一形状 ---------- */

  function normalizeProgress(raw) {
    if (!raw || typeof raw !== "object") return null;
    const ebookId = typeof raw.ebookId === "string" ? raw.ebookId : "";
    if (!Library.find(ebookId)) return null;
    return {
      ebookId: ebookId,
      location: normalizeLocation(raw.location),
      percentage: normalizePercentage(raw.percentage),
      updatedAt: Number.isFinite(Number(raw.updatedAt)) ? Number(raw.updatedAt) : 0
    };
  }

  function readLocalProgress() {
    const raw = readJson(PROGRESS_KEY);
    const map = new Map();
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return map;
    Object.keys(raw).forEach(function (key) {
      const item = normalizeProgress(Object.assign({ ebookId: key }, raw[key]));
      if (item) map.set(item.ebookId, item);
    });
    return map;
  }

  function writeLocalProgress(map) {
    const plain = {};
    map.forEach(function (value, key) { plain[key] = value; });
    return writeJson(PROGRESS_KEY, plain);
  }

  function normalizeNote(raw) {
    if (!raw || typeof raw !== "object") return null;
    const ebookId = typeof raw.ebookId === "string" ? raw.ebookId : "";
    const id = Number(raw.id);
    const excerpt = typeof raw.excerpt === "string" ? raw.excerpt.trim().slice(0, EXCERPT_MAX) : "";
    if (!Library.find(ebookId) || !Number.isFinite(id) || !excerpt) return null;
    return {
      id: id,
      ebookId: ebookId,
      excerpt: excerpt,
      comment: typeof raw.comment === "string" ? raw.comment.slice(0, COMMENT_MAX) : "",
      location: normalizeLocation(raw.location),
      percentage: normalizePercentage(raw.percentage),
      createdAt: Number.isFinite(Number(raw.createdAt)) ? Number(raw.createdAt) : Date.now()
    };
  }

  function readLocalNotes() {
    const raw = readJson(NOTES_KEY);
    if (!Array.isArray(raw)) return [];
    const seen = new Set();
    const notes = [];
    raw.forEach(function (item) {
      const note = normalizeNote(item);
      if (!note || seen.has(note.id)) return;
      seen.add(note.id);
      notes.push(note);
    });
    return notes;
  }

  function writeLocalNotes(notes) {
    return writeJson(NOTES_KEY, notes);
  }

  function nextLocalNoteId(notes) {
    let highest = Date.now();
    notes.forEach(function (note) {
      if (Number.isSafeInteger(note.id) && note.id > highest) highest = note.id;
    });
    return highest + 1;
  }

  function friendlyError(error) {
    if (error && typeof error.message === "string" && error.message.trim()) return error.message;
    return "请稍后再试。";
  }

  function formatTime(timestamp) {
    const date = new Date(Number(timestamp));
    if (Number.isNaN(date.getTime())) return "";
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    const hour = String(date.getHours()).padStart(2, "0");
    const minute = String(date.getMinutes()).padStart(2, "0");
    return month + "." + day + " " + hour + ":" + minute;
  }

  /* ---------- 数字阅览室 ---------- */

  function progressForDisplay(ebookId) {
    if (isCloudMode()) return cloudProgress.get(ebookId) || null;
    return readLocalProgress().get(ebookId) || null;
  }

  function createEbookCard(book) {
    const progress = progressForDisplay(book.id);
    const percentage = progress ? progress.percentage : 0;
    const started = Boolean(progress && (progress.percentage > 0 || progress.location));
    const article = element("article", "ebook-item");
    article.dataset.ebookId = book.id;

    const paper = element("div", "ebook-paper");
    const cover = element("div", "ebook-cover ebook-tone-" + book.palette);
    cover.dataset.tone = book.palette;
    const titleLength = String(book.originalTitle || "").length;
    if (titleLength > 31) cover.dataset.size = "xlong";
    else if (titleLength > 19) cover.dataset.size = "long";
    cover.append(element("span", "ebook-ribbon"));
    const seriesNumber = String(book.sourceUrl || "").split("/").filter(Boolean).pop() || "";
    cover.append(element("span", "ebook-series", "GUTENBERG · " + seriesNumber));
    const coverCopy = element("div", "ebook-cover-copy");
    coverCopy.append(element("span", "ebook-original-title", book.originalTitle));
    coverCopy.append(element("span", "ebook-original-author", book.originalAuthor));
    cover.append(coverCopy);
    const monogram = element("span", "ebook-monogram", book.monogram);
    monogram.setAttribute("aria-hidden", "true");
    cover.append(monogram);
    paper.append(cover);

    const copy = element("div", "ebook-copy");
    const meta = element("p", "ebook-meta");
    meta.append(element("span", "", book.category));
    meta.append(element("span", "", book.published + " 年"));
    meta.append(element("span", "", "英文原作"));
    copy.append(meta);
    copy.append(element("h4", "ebook-title", book.title));
    copy.append(element("p", "ebook-byline", "原著 " + book.originalAuthor + " · " + book.chapters + " 节"));
    copy.append(element("p", "ebook-blurb", book.blurb));

    const readingState = element("div", "ebook-reading-state");
    readingState.append(element("span", "", started ? "上次读到这里" : "还没翻开过"));
    readingState.append(element("strong", "", started ? formatPercentage(percentage) : "新书"));
    copy.append(readingState);
    const track = element("span", "ebook-progress-track");
    track.setAttribute("aria-hidden", "true");
    const fill = element("span");
    fill.style.width = (started ? percentage : 0) + "%";
    track.append(fill);
    copy.append(track);

    const openButton = element("button", "ebook-open-btn", started ? "继续阅读" : "翻开阅读");
    openButton.type = "button";
    openButton.dataset.openEbook = book.id;
    openButton.setAttribute("aria-label", (started ? "继续阅读《" : "翻开《") + book.title + "》");
    openButton.append(makeArrow());
    copy.append(openButton);

    article.append(paper, copy);
    return article;
  }

  function renderRoom() {
    nodes.grid.replaceChildren.apply(nodes.grid, roomCatalog.map(createEbookCard));
  }

  function defaultRoomMessage() {
    if (isCloudMode()) {
      const session = API.getSession();
      const name = session && session.user ? session.user.displayName : "读者";
      return "已登录「" + name + "」· 阅读进度与摘录会同步到你的个人账号。";
    }
    if (API && API.configured) {
      return "已连接云端服务。未登录时进度与摘录只保存在当前浏览器；登录后可跨设备同步。";
    }
    return "离线阅读的进度和摘录保存在当前浏览器；登录云端书库后，会保存到你的个人账号。";
  }

  function setRoomFootnote(message) {
    nodes.roomFootnote.textContent = message || defaultRoomMessage();
  }

  function mergeRemoteCatalog(remote) {
    if (!Array.isArray(remote)) return null;
    const merged = [];
    remote.forEach(function (item) {
      if (!item || typeof item !== "object") return;
      const local = Library.find(item.id);
      if (!local) return;
      merged.push(Object.assign({}, local, {
        title: typeof item.title === "string" && item.title ? item.title : local.title,
        originalTitle: typeof item.originalTitle === "string" && item.originalTitle ? item.originalTitle : local.originalTitle,
        author: typeof item.author === "string" && item.author ? item.author : local.author,
        originalAuthor: typeof item.originalAuthor === "string" && item.originalAuthor ? item.originalAuthor : local.originalAuthor,
        published: typeof item.published === "string" && item.published ? item.published : local.published,
        category: typeof item.category === "string" && item.category ? item.category : local.category,
        chapters: Number.isFinite(Number(item.chapters)) && Number(item.chapters) > 0 ? Number(item.chapters) : local.chapters,
        palette: item.palette === "mustard" || item.palette === "tomato" || item.palette === "blue" ? item.palette : local.palette,
        monogram: typeof item.monogram === "string" && item.monogram ? item.monogram : local.monogram,
        blurb: typeof item.blurb === "string" && item.blurb ? item.blurb : local.blurb
      }));
    });
    return merged.length ? merged : null;
  }

  async function refresh() {
    const requestId = ++roomRequestId;
    roomCatalog = Library.all();
    setRoomFootnote();
    renderRoom();

    if (!API || !API.configured) {
      cloudProgress = new Map();
      return;
    }

    const cloud = isCloudMode();
    const catalogRequest = API.getEbooks();
    const progressRequest = cloud ? API.getProgress() : Promise.resolve(null);
    const results = await Promise.allSettled([catalogRequest, progressRequest]);
    if (requestId !== roomRequestId) return;

    let catalogOk = false;
    if (results[0].status === "fulfilled") {
      const merged = mergeRemoteCatalog(results[0].value);
      if (merged) {
        roomCatalog = merged;
        catalogOk = true;
      }
    }

    let progressOk = false;
    if (cloud && isCloudMode() && results[1].status === "fulfilled" && Array.isArray(results[1].value)) {
      const next = new Map();
      results[1].value.forEach(function (item) {
        const normalized = normalizeProgress(item);
        if (normalized) next.set(normalized.ebookId, normalized);
      });
      cloudProgress = next;
      progressOk = true;
    }

    renderRoom();
    if (!catalogOk) {
      setRoomFootnote("暂时连接不上云端书目，仍可离线翻开这三本馆藏；进度与摘录会先保存在本机。");
    } else if (cloud && !progressOk) {
      setRoomFootnote("云端进度暂时没有读取成功，仍可继续阅读；稍后可重新打开阅览室再试。");
    } else {
      setRoomFootnote();
    }
  }

  /* ---------- 阅读器生命周期 ---------- */

  function updateProgressUI() {
    const percentage = clampPercentage(activeProgress.percentage);
    nodes.progressFill.style.width = percentage + "%";
    nodes.progressTrack.setAttribute("aria-valuenow", String(percentage));
    nodes.progressTrack.setAttribute("aria-valuetext", formatPercentage(percentage));
    nodes.percent.textContent = formatPercentage(percentage);
  }

  function setLoading(visible, message) {
    nodes.loading.hidden = !visible;
    if (message) nodes.loadingText.textContent = message;
  }

  function setNotesOpen(open) {
    notesOpen = Boolean(open);
    nodes.shell.classList.toggle("notes-open", notesOpen);
    nodes.toggle.setAttribute("aria-expanded", String(notesOpen));
  }

  function resetComposer() {
    pendingSelection = null;
    nodes.selectionPreview.hidden = true;
    nodes.selectionExcerpt.textContent = "";
    nodes.comment.value = "";
    nodes.noteStatus.textContent = "";
    updateCommentCount();
    updateComposerButtons();
  }

  function updateCommentCount() {
    nodes.commentCount.textContent = nodes.comment.value.length + " / " + COMMENT_MAX;
  }

  function updateComposerButtons() {
    nodes.saveNote.disabled = composerBusy || !pendingSelection;
    nodes.saveNote.textContent = composerBusy ? "保存中…" : "保存摘录";
  }

  function updateNoteCount() {
    nodes.noteCount.textContent = String(currentNotes.length);
  }

  function destroyEngine() {
    clearHighlights();
    if (rendition) {
      try { rendition.destroy(); } catch (error) { /* already torn down */ }
      rendition = null;
    }
    if (engine) {
      try { engine.destroy(); } catch (error) { /* already torn down */ }
      engine = null;
    }
    nodes.viewer.replaceChildren();
    locationsReady = false;
  }

  function showReaderError(error) {
    setLoading(false);
    nodes.error.hidden = false;
    nodes.errorText.textContent =
      "请检查是否通过本地 HTTP 服务访问页面，并确认 assets/ebooks/ 中的 EPUB 文件完整。原始信息：" +
      friendlyError(error);
    nodes.syncState.textContent = isCloudMode() ? "云端阅读" : "本机保存";
  }

  function openBook(id) {
    const book = Library.find(id);
    if (!book || readerOpen) return;

    lastFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    currentBookId = id;
    readerOpen = true;
    notesRevision = 0;
    editingNoteId = null;
    currentNotes = [];
    activeProgress = { ebookId: id, location: "", percentage: 0, updatedAt: 0 };
    highlightedLocations = new Set();

    nodes.title.textContent = book.title;
    nodes.originalTitle.textContent = book.originalTitle;
    nodes.chapterLabel.textContent = "";
    nodes.prev.disabled = true;
    nodes.next.disabled = true;
    nodes.error.hidden = true;
    nodes.syncState.textContent = isCloudMode() ? "正在读取云端进度…" : "本机保存";
    nodes.notesHint.textContent = "在书页上划选一句话，它就会出现在这里。你还可以在旁边写下自己的批注。";
    resetComposer();
    renderNotes();
    updateProgressUI();
    setNotesOpen(global.matchMedia("(min-width: 921px)").matches);

    nodes.shell.hidden = false;
    document.body.classList.add("reader-open");
    if (nodes.pageShell) nodes.pageShell.inert = true;
    nodes.back.focus({ preventScroll: true });
    loadBook(book);
  }

  async function loadBook(book) {
    const token = ++loadToken;
    destroyEngine();
    nodes.error.hidden = true;
    setLoading(true, "正在翻开书页…");
    nodes.syncState.textContent = isCloudMode() ? "正在读取云端进度…" : "本机保存";

    const revisionAtStart = notesRevision;
    const notesPromise = loadNotesFor(book.id);
    const savedProgress = await loadProgressFor(book.id);
    if (token !== loadToken) return;

    if (savedProgress) {
      activeProgress = {
        ebookId: book.id,
        location: normalizeLocation(savedProgress.location),
        percentage: normalizePercentage(savedProgress.percentage),
        updatedAt: Number(savedProgress.updatedAt) || 0
      };
    } else {
      activeProgress = { ebookId: book.id, location: "", percentage: 0, updatedAt: 0 };
    }
    updateProgressUI();

    notesPromise.then(function (result) {
      if (token !== loadToken || notesRevision !== revisionAtStart) return;
      currentNotes = result.notes;
      editingNoteId = null;
      renderNotes();
      updateNoteCount();
      if (result.error) nodes.noteStatus.textContent = result.error;
      applyHighlights();
    });

    try {
      if (typeof global.ePub !== "function") throw new Error("EPUB 阅读引擎未能载入");
      const fileUrl = new URL(book.file, global.location.href).href;
      const nextEngine = global.ePub(fileUrl);
      engine = nextEngine;
      await nextEngine.ready;
      if (token !== loadToken) return;

      setLoading(true, "正在排版书页…");
      const nextRendition = nextEngine.renderTo(nodes.viewer, {
        flow: "paginated",
        width: "100%",
        height: "100%",
        spread: "none",
        minSpreadWidth: 1200
      });
      rendition = nextRendition;
      nextRendition.themes.default(PAPER_THEME);
      applyRenditionFontSize(nextRendition);
      nextRendition.on("relocated", handleRelocated);
      nextRendition.on("selected", handleSelected);
      nextRendition.on("keyup", handleRenditionKeyup);

      let firstDisplayError = null;
      try {
        await nextRendition.display(activeProgress.location || undefined);
      } catch (error) {
        firstDisplayError = error;
      }
      if (token !== loadToken) return;
      if (firstDisplayError) {
        if (!activeProgress.location) throw firstDisplayError;
        // 旧位置可能来自损坏或不兼容的记录，回到卷首，不影响继续阅读。
        activeProgress.location = "";
        activeProgress.percentage = 0;
        updateProgressUI();
        await nextRendition.display();
        if (token !== loadToken) return;
      }

      setLoading(false);
      applyHighlights();
      refreshProgressFromCurrent();

      // 生成全书位置表后，把页码位置换算为可比较的百分比。生成期间不提前覆盖旧进度。
      try {
        await nextEngine.locations.generate(1450);
      } catch (error) {
        locationsReady = true;
        if (token === loadToken) refreshProgressFromCurrent(true);
        return;
      }
      if (token !== loadToken) return;
      locationsReady = true;
      refreshProgressFromCurrent();
    } catch (error) {
      if (token !== loadToken) return;
      showReaderError(error);
    }
  }

  function fallbackPercentage(location) {
    try {
      const spine = engine.spine.spineItems;
      if (!spine.length) return 0;
      const href = location && location.start ? location.start.href : "";
      let index = spine.findIndex(function (item) { return item.href === href; });
      if (index < 0) index = spine.findIndex(function (item) {
        return item.href && href && (item.href.endsWith(href) || href.endsWith(item.href));
      });
      if (index < 0) return 0;
      return spine.length <= 1 ? 0 : (index / spine.length) * 100;
    } catch (error) {
      return 0;
    }
  }

  function refreshProgressFromCurrent(allowFallback) {
    if (!readerOpen || !rendition || !engine) return;
    let location = null;
    try { location = rendition.currentLocation(); } catch (error) { location = null; }
    if (!location || !location.start || !location.start.cfi) return;
    const cfi = normalizeLocation(location.start.cfi);
    let percentage = NaN;
    try {
      if (engine.locations && engine.locations.length()) {
        percentage = Number(engine.locations.percentageFromCfi(cfi)) * 100;
      }
    } catch (error) {
      percentage = NaN;
    }
    if (!Number.isFinite(percentage)) {
      if (!allowFallback) return;
      percentage = fallbackPercentage(location);
    }
    activeProgress.location = cfi;
    activeProgress.percentage = normalizePercentage(percentage);
    activeProgress.updatedAt = Date.now();
    updateProgressUI();
    updateTurnButtons(location);
    scheduleProgressSave();
  }

  function chapterFor(location) {
    if (!location || !location.start) return "";
    let label = "";
    try {
      const nav = engine && engine.navigation && engine.navigation.get(location.start.href);
      if (nav && nav.label) label = String(nav.label);
    } catch (error) {
      label = "";
    }
    if (!label) {
      // 目录项常带 #片段，实际翻页位置只有章节文件；按同一文件回退匹配目录标题。
      try {
        const target = String(location.start.href || "").split("#")[0];
        const queue = (engine.navigation && engine.navigation.toc ? engine.navigation.toc : []).slice();
        while (queue.length && !label) {
          const item = queue.shift();
          if (!item) continue;
          const itemHref = String(item.href || "").split("#")[0];
          if (target && itemHref && (itemHref === target || itemHref.endsWith("/" + target) || target.endsWith("/" + itemHref))) {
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
        .split("/").pop()
        .replace(/\.(x?html?|xml)$/i, "")
        .replace(/[_\-]+/g, " ");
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
    if (!readerOpen || !location || !location.start) return;
    const chapter = chapterFor(location);
    nodes.chapterLabel.textContent = chapter;
    updateTurnButtons(location);
    if (!locationsReady) return;
    const cfi = normalizeLocation(location.start.cfi);
    let percentage = NaN;
    try {
      if (engine.locations && engine.locations.length()) {
        percentage = Number(engine.locations.percentageFromCfi(cfi)) * 100;
      }
    } catch (error) {
      percentage = NaN;
    }
    if (!Number.isFinite(percentage)) percentage = fallbackPercentage(location);
    activeProgress.location = cfi;
    activeProgress.percentage = normalizePercentage(percentage);
    activeProgress.updatedAt = Date.now();
    updateProgressUI();
    scheduleProgressSave();
  }

  /* ---------- 进度保存 ---------- */

  async function loadProgressFor(bookId) {
    if (isCloudMode()) {
      try {
        const list = await API.getProgress();
        if (!Array.isArray(list)) throw new Error("进度列表格式不正确");
        const next = new Map();
        list.forEach(function (item) {
          const normalized = normalizeProgress(item);
          if (normalized) next.set(normalized.ebookId, normalized);
        });
        cloudProgress = next;
        return next.get(bookId) || null;
      } catch (error) {
        if (readerOpen && currentBookId === bookId) {
          nodes.syncState.textContent = "云端进度未读取，先从头开始";
        }
        return null;
      }
    }
    return readLocalProgress().get(bookId) || null;
  }

  function scheduleProgressSave() {
    global.clearTimeout(progressTimer);
    progressTimer = global.setTimeout(saveProgressNow, isCloudMode() ? 750 : 300);
  }

  function queueCloudSave(payload) {
    const seq = ++cloudSaveSeq;
    global.clearTimeout(cloudRetryTimer);
    if (readerOpen && currentBookId === payload.ebookId) nodes.syncState.textContent = "正在同步…";
    cloudSaveChain = cloudSaveChain
      .catch(function () {})
      .then(function () {
        if (!isCloudMode()) throw new Error("__local_mode__");
        return API.saveProgress(payload.ebookId, {
          location: payload.location,
          percentage: payload.percentage
        });
      })
      .then(function (server) {
        if (seq !== cloudSaveSeq) return;
        const saved = normalizeProgress(Object.assign({}, payload, server || {}));
        cloudProgress.set(payload.ebookId, saved || payload);
        if (readerOpen && currentBookId === payload.ebookId) nodes.syncState.textContent = "已同步到云端";
      })
      .catch(function (error) {
        if (error && error.message === "__local_mode__") return;
        if (seq === cloudSaveSeq && isCloudMode()) {
          if (readerOpen && currentBookId === payload.ebookId) {
            nodes.syncState.textContent = "云端保存失败，稍后重试";
          }
          global.clearTimeout(cloudRetryTimer);
          cloudRetryTimer = global.setTimeout(function () {
            if (isCloudMode()) queueCloudSave(payload);
          }, 3200);
        }
      });
  }

  function saveProgressNow() {
    global.clearTimeout(progressTimer);
    progressTimer = 0;
    const bookId = activeProgress.ebookId;
    if (!bookId || !Library.find(bookId) || !activeProgress.location) return;
    const payload = {
      ebookId: bookId,
      location: normalizeLocation(activeProgress.location),
      percentage: normalizePercentage(activeProgress.percentage),
      updatedAt: Date.now()
    };
    activeProgress.updatedAt = payload.updatedAt;

    if (!isCloudMode()) {
      const map = readLocalProgress();
      map.set(bookId, payload);
      const saved = writeLocalProgress(map);
      if (readerOpen && currentBookId === bookId) {
        nodes.syncState.textContent = saved ? "已保存到本机" : "本机存储不可用";
      }
      return;
    }

    cloudProgress.set(bookId, payload);
    queueCloudSave(payload);
  }

  function handleUnauthorized() {
    if (!readerOpen || !currentBookId) return;
    const id = currentBookId;
    notesRevision += 1;
    clearHighlights();
    currentNotes = readLocalNotes().filter(function (note) { return note.ebookId === id; });
    editingNoteId = null;
    renderNotes();
    updateNoteCount();
    applyHighlights();
    nodes.syncState.textContent = "登录已过期，已切回本机保存";
    // 保留眼前正在读的位置，把后续进度写入当前浏览器的离线记录。
    if (activeProgress.location) saveProgressNow();
  }

  /* ---------- 原文摘录与页边批注 ---------- */

  async function loadNotesFor(bookId) {
    if (isCloudMode()) {
      try {
        const list = await API.getNotes(bookId);
        if (!Array.isArray(list)) throw new Error("摘录列表格式不正确");
        return {
          notes: list.map(normalizeNote).filter(function (note) {
            return Boolean(note && note.ebookId === bookId);
          }),
          error: ""
        };
      } catch (error) {
        return {
          notes: [],
          error: isCloudMode() ? "云端笔记暂时没有读取成功，稍后重新翻开可再试。" : ""
        };
      }
    }
    return {
      notes: readLocalNotes().filter(function (note) { return note.ebookId === bookId; }),
      error: ""
    };
  }

  function clearHighlights() {
    if (rendition) {
      highlightedLocations.forEach(function (location) {
        try { rendition.annotations.remove(location, "highlight"); } catch (error) { /* ignore */ }
      });
    }
    highlightedLocations = new Set();
  }

  function applyHighlights() {
    if (!rendition) return;
    clearHighlights();
    currentNotes.forEach(function (note) {
      if (!note.location || highlightedLocations.has(note.location)) return;
      try {
        rendition.annotations.highlight(
          note.location,
          { ebookId: note.ebookId, noteId: note.id },
          function () {},
          "yj-reader-highlight",
          { fill: "#F6CB5B", "fill-opacity": "0.36", "mix-blend-mode": "multiply" }
        );
        highlightedLocations.add(note.location);
      } catch (error) {
        // 位置来自其他版本或已失效时，不影响笔记文字和继续阅读。
      }
    });
  }

  function createNoteElement(note) {
    const editing = editingNoteId !== null && Number(editingNoteId) === Number(note.id);
    const article = element("article", "reader-note" + (editing ? " is-editing" : ""));
    article.dataset.noteId = String(note.id);
    article.append(element("p", "reader-note-excerpt", note.excerpt));

    if (editing) {
      const textarea = element("textarea", "reader-note-edit-area");
      textarea.maxLength = COMMENT_MAX;
      textarea.rows = 3;
      textarea.value = note.comment;
      textarea.setAttribute("aria-label", "修改这条摘录的批注");
      article.append(textarea);
      article.append(element("p", "reader-note-edit-hint", "只修改批注，摘录原文和位置保持不变。"));
    } else if (note.comment) {
      article.append(element("p", "reader-note-comment", note.comment));
    }

    const footer = element("div", "reader-note-footer");
    const meta = element("div", "reader-note-meta");
    meta.append(element("span", "", "读到 " + formatPercentage(note.percentage)));
    const time = formatTime(note.createdAt);
    if (time) meta.append(element("span", "", time));
    footer.append(meta);

    const actions = element("div", "reader-note-actions");
    function action(name, label, danger) {
      const button = element("button", "reader-note-action" + (danger ? " is-danger" : ""), label);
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
    if (editingNoteId !== null && !currentNotes.some(function (note) {
      return Number(note.id) === Number(editingNoteId);
    })) {
      editingNoteId = null;
    }
    if (!currentNotes.length) {
      nodes.notesList.replaceChildren(element("p", "notes-empty", "还没有留下摘录，从书里的一句开始。"));
    } else {
      nodes.notesList.replaceChildren.apply(nodes.notesList, currentNotes.map(createNoteElement));
    }
    updateNoteCount();
  }

  function handleSelected(cfiRange, contents) {
    if (!readerOpen || !currentBookId || composerBusy) return;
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
        const range = rendition.getRange(cfiRange);
        if (range) text = String(range);
      } catch (error) {
        text = "";
      }
    }
    const excerpt = text.replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim().slice(0, EXCERPT_MAX);
    if (!excerpt) return;
    pendingSelection = { excerpt: excerpt, location: normalizeLocation(String(cfiRange || "")) };
    if (!pendingSelection.location) return;
    nodes.selectionPreview.hidden = false;
    nodes.selectionExcerpt.textContent = pendingSelection.excerpt;
    nodes.comment.value = "";
    nodes.noteStatus.textContent = "";
    updateCommentCount();
    updateComposerButtons();
    setNotesOpen(true);
  }

  async function saveNewNote() {
    if (composerBusy || !pendingSelection || !currentBookId) return;
    const excerpt = pendingSelection.excerpt.trim().slice(0, EXCERPT_MAX);
    if (!excerpt) return;
    const comment = nodes.comment.value.trim().slice(0, COMMENT_MAX);
    const payload = {
      ebookId: currentBookId,
      excerpt: excerpt,
      comment: comment,
      location: normalizeLocation(pendingSelection.location),
      percentage: normalizePercentage(activeProgress.percentage)
    };
    composerBusy = true;
    updateComposerButtons();
    try {
      let saved = null;
      if (isCloudMode()) {
        saved = normalizeNote(await API.createNote(payload));
      } else {
        const notes = readLocalNotes();
        saved = normalizeNote(Object.assign({}, payload, {
          id: nextLocalNoteId(notes),
          createdAt: Date.now()
        }));
        if (saved) {
          notes.push(saved);
          writeLocalNotes(notes);
        }
      }
      if (!saved) throw new Error("返回的摘录格式不正确");
      notesRevision += 1;
      currentNotes = [saved].concat(currentNotes);
      editingNoteId = null;
      pendingSelection = null;
      nodes.selectionPreview.hidden = true;
      nodes.selectionExcerpt.textContent = "";
      nodes.comment.value = "";
      updateCommentCount();
      renderNotes();
      applyHighlights();
      nodes.noteStatus.textContent = "摘录已保存。";
    } catch (error) {
      // 会话过期时 handleUnauthorized 已经切回本机保存并说明原因。
      if (!isCloudMode()) return;
      nodes.noteStatus.textContent = "保存没有成功：" + friendlyError(error);
    } finally {
      composerBusy = false;
      updateComposerButtons();
    }
  }

  function startEditNote(id) {
    if (noteActionBusy) return;
    editingNoteId = id;
    nodes.noteStatus.textContent = "";
    renderNotes();
    const textarea = nodes.notesList.querySelector(".reader-note-edit-area");
    if (textarea) {
      textarea.focus();
      textarea.setSelectionRange(textarea.value.length, textarea.value.length);
    }
  }

  async function saveEditedNote(id) {
    if (noteActionBusy) return;
    const note = currentNotes.find(function (item) { return Number(item.id) === Number(id); });
    const textarea = nodes.notesList.querySelector(".reader-note-edit-area");
    if (!note || !textarea) return;
    const comment = textarea.value.trim().slice(0, COMMENT_MAX);
    noteActionBusy = true;
    try {
      let saved = null;
      if (isCloudMode()) {
        const updated = await API.updateNote(note.id, { comment: comment });
        saved = normalizeNote(Object.assign({}, note, updated || {}, { comment: comment }));
      } else {
        saved = normalizeNote(Object.assign({}, note, { comment: comment }));
        const all = readLocalNotes();
        const index = all.findIndex(function (item) { return Number(item.id) === Number(note.id); });
        if (index >= 0 && saved) {
          all[index] = saved;
          writeLocalNotes(all);
        }
      }
      if (!saved) throw new Error("返回的摘录格式不正确");
      notesRevision += 1;
      currentNotes = currentNotes.map(function (item) {
        return Number(item.id) === Number(note.id) ? saved : item;
      });
      editingNoteId = null;
      renderNotes();
      nodes.noteStatus.textContent = "批注已修改。";
    } catch (error) {
      if (!isCloudMode()) return;
      nodes.noteStatus.textContent = "修改没有保存：" + friendlyError(error);
    } finally {
      noteActionBusy = false;
    }
  }

  async function deleteNote(id) {
    if (noteActionBusy) return;
    const note = currentNotes.find(function (item) { return Number(item.id) === Number(id); });
    if (!note) return;
    noteActionBusy = true;
    try {
      if (isCloudMode()) {
        await API.deleteNote(note.id);
      } else {
        writeLocalNotes(readLocalNotes().filter(function (item) {
          return Number(item.id) !== Number(note.id);
        }));
      }
      notesRevision += 1;
      currentNotes = currentNotes.filter(function (item) { return Number(item.id) !== Number(note.id); });
      if (editingNoteId !== null && Number(editingNoteId) === Number(note.id)) editingNoteId = null;
      renderNotes();
      applyHighlights();
      nodes.noteStatus.textContent = "这条摘录已删除。";
    } catch (error) {
      if (!isCloudMode()) return;
      nodes.noteStatus.textContent = "删除没有成功：" + friendlyError(error);
    } finally {
      noteActionBusy = false;
    }
  }

  /* ---------- 翻页、键盘与关闭 ---------- */

  async function turnPage(direction) {
    if (!rendition || !readerOpen) return;
    try {
      if (direction > 0) await rendition.next();
      else await rendition.prev();
    } catch (error) {
      // 到达首尾时 ePub.js 会拒绝多余的翻页，不当作故障。
    }
  }

  function isEditableTarget(target) {
    return Boolean(target && target.closest && target.closest("input, textarea, select, [contenteditable='true']"));
  }

  function handleRenditionKeyup(event) {
    if (!readerOpen || !event) return;
    if (event.key === "ArrowLeft" && !isEditableTarget(event.target)) turnPage(-1);
    if (event.key === "ArrowRight" && !isEditableTarget(event.target)) turnPage(1);
  }

  function readerFocusables() {
    return Array.prototype.slice.call(nodes.shell.querySelectorAll(
      "button:not([disabled]), a[href], textarea:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex='-1'])"
    )).filter(function (item) {
      return !item.hidden && item.getClientRects().length > 0;
    });
  }

  function handleGlobalKeydown(event) {
    if (!readerOpen) return;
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
    if (!readerOpen) return;
    saveProgressNow();
    const closedBookId = currentBookId;
    loadToken += 1;
    readerOpen = false;
    currentBookId = null;
    editingNoteId = null;
    pendingSelection = null;
    destroyEngine();
    nodes.shell.hidden = true;
    nodes.shell.classList.remove("notes-open");
    document.body.classList.remove("reader-open");
    if (nodes.pageShell) nodes.pageShell.inert = false;
    currentNotes = [];
    renderRoom();
    const freshTrigger = nodes.grid.querySelector('[data-open-ebook="' + closedBookId + '"]');
    const target = lastFocused && lastFocused.isConnected ? lastFocused : freshTrigger;
    if (target) target.focus({ preventScroll: true });
    lastFocused = null;
  }

  /* ---------- 事件绑定 ---------- */

  nodes.grid.addEventListener("click", function (event) {
    const trigger = event.target instanceof Element ? event.target.closest("button[data-open-ebook]") : null;
    if (!trigger) return;
    openBook(trigger.dataset.openEbook);
  });

  nodes.back.addEventListener("click", closeReader);
  if (nodes.fontSmaller) {
    nodes.fontSmaller.addEventListener("click", function () {
      const index = FONT_LEVELS.indexOf(fontSizeLevel);
      if (index > 0) setFontLevel(FONT_LEVELS[index - 1]);
    });
  }
  if (nodes.fontLarger) {
    nodes.fontLarger.addEventListener("click", function () {
      const index = FONT_LEVELS.indexOf(fontSizeLevel);
      if (index < FONT_LEVELS.length - 1) setFontLevel(FONT_LEVELS[index + 1]);
    });
  }
  nodes.toggle.addEventListener("click", function () { setNotesOpen(!notesOpen); });
  nodes.notesClose.addEventListener("click", function () {
    setNotesOpen(false);
    nodes.toggle.focus({ preventScroll: true });
  });
  nodes.prev.addEventListener("click", function () { turnPage(-1); });
  nodes.next.addEventListener("click", function () { turnPage(1); });
  nodes.retry.addEventListener("click", function () {
    const book = Library.find(currentBookId);
    if (book && readerOpen) loadBook(book);
  });
  nodes.comment.addEventListener("input", updateCommentCount);
  nodes.saveNote.addEventListener("click", saveNewNote);
  nodes.notesList.addEventListener("click", function (event) {
    const trigger = event.target instanceof Element ? event.target.closest("button[data-note-action]") : null;
    if (!trigger) return;
    const holder = trigger.closest(".reader-note");
    if (!holder) return;
    const id = holder.dataset.noteId;
    const action = trigger.dataset.noteAction;
    if (action === "edit") startEditNote(id);
    if (action === "cancel-edit") {
      editingNoteId = null;
      renderNotes();
    }
    if (action === "save-edit") saveEditedNote(id);
    if (action === "delete") deleteNote(id);
  });
  document.addEventListener("keydown", handleGlobalKeydown);
  global.addEventListener("yejian:unauthorized", handleUnauthorized);

  global.YejianReader = Object.freeze({ refresh: refresh, open: openBook });

  // 先渲染本地馆藏，不等待网络；页面进入阅览室后再按需刷新云端数据。
  renderRoom();
  setRoomFootnote();
  updateFontControls();
})(window);
