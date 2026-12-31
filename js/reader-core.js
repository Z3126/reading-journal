/* 页间阅读器 · 核心数据与工具
 * 阅读进度、摘录、字号的规范化与本地读写，以及共享状态的初值。
 */
(function (global) {
  "use strict";

  global.YejianReaderCore = Object.freeze({
    create: function (ctx) {
      const state = ctx.state;
      const nodes = ctx.nodes;
      const API = ctx.API;
      const Library = ctx.Library;

      const PROGRESS_KEY = "yejian-reader-progress-v1";
      const NOTES_KEY = "yejian-reader-notes-v1";
      const FONT_KEY = "yejian-reader-font-size-v1";
      const FONT_LEVELS = ["small", "medium", "large"];
      const FONT_OPTIONS = {
        small: { label: "小", size: "88%" },
        medium: { label: "中", size: "100%" },
        large: { label: "大", size: "118%" },
      };
      const COMMENT_MAX = 500;
      const EXCERPT_MAX = 1000;
      const LOCATION_MAX = 255;
      const SVG_NS = "http://www.w3.org/2000/svg";
      // 公版 EPUB 自带的样式年代较早：统一成纸书式衬线排版，并约束标题与媒体宽度，避免手机上撑破分页。
      const PAPER_THEME = {
        body: {
          "font-family": 'Georgia, "Times New Roman", "Noto Serif", serif !important',
          "line-height": "1.72 !important",
          color: "#2c2d27 !important",
          "background-color": "#fffdf7 !important",
          "text-align": "left !important",
          "overflow-wrap": "break-word",
        },
        p: {
          "line-height": "1.72 !important",
          orphans: "2",
          widows: "2",
        },
        h1: {
          "font-family": 'Georgia, "Times New Roman", "Noto Serif", serif !important',
          "font-size": "2em !important",
          "line-height": "1.28 !important",
          "letter-spacing": "0.01em !important",
          "word-spacing": "normal !important",
          "text-align": "center !important",
          "overflow-wrap": "break-word",
        },
        h2: {
          "font-family": 'Georgia, "Times New Roman", "Noto Serif", serif !important',
          "font-size": "1.35em !important",
          "line-height": "1.35 !important",
          "letter-spacing": "0.01em !important",
          "word-spacing": "normal !important",
          "overflow-wrap": "break-word",
        },
        "h3, h4, h5, h6": {
          "font-family": 'Georgia, "Times New Roman", "Noto Serif", serif !important',
          "line-height": "1.4 !important",
          "overflow-wrap": "break-word",
        },
        img: {
          "max-width": "100% !important",
        },
        "a:link, a:visited": {
          color: "#0b6657 !important",
          "text-decoration": "none !important",
        },
      };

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
          API && API.isAuthenticated() && document.documentElement.dataset.yejianMode === "cloud",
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
        target.themes.fontSize(FONT_OPTIONS[state.fontSizeLevel].size);
      }

      function updateFontControls() {
        if (nodes.fontSmaller) nodes.fontSmaller.disabled = state.fontSizeLevel === "small";
        if (nodes.fontLarger) nodes.fontLarger.disabled = state.fontSizeLevel === "large";
        if (nodes.fontLabel) nodes.fontLabel.textContent = FONT_OPTIONS[state.fontSizeLevel].label;
        if (nodes.shell) nodes.shell.dataset.fontSize = state.fontSizeLevel;
      }

      function setFontLevel(nextLevel) {
        if (!FONT_LEVELS.includes(nextLevel) || nextLevel === state.fontSizeLevel) return;
        state.fontSizeLevel = nextLevel;
        saveFontLevel(state.fontSizeLevel);
        // 只改渲染样式，不重新 display，也不改写 CFI 与阅读进度。
        applyRenditionFontSize(state.rendition);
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
          updatedAt: Number.isFinite(Number(raw.updatedAt)) ? Number(raw.updatedAt) : 0,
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
        map.forEach(function (value, key) {
          plain[key] = value;
        });
        return writeJson(PROGRESS_KEY, plain);
      }

      function normalizeNote(raw) {
        if (!raw || typeof raw !== "object") return null;
        const ebookId = typeof raw.ebookId === "string" ? raw.ebookId : "";
        const id = Number(raw.id);
        const excerpt =
          typeof raw.excerpt === "string" ? raw.excerpt.trim().slice(0, EXCERPT_MAX) : "";
        if (!Library.find(ebookId) || !Number.isFinite(id) || !excerpt) return null;
        return {
          id: id,
          ebookId: ebookId,
          excerpt: excerpt,
          comment: typeof raw.comment === "string" ? raw.comment.slice(0, COMMENT_MAX) : "",
          location: normalizeLocation(raw.location),
          percentage: normalizePercentage(raw.percentage),
          createdAt: Number.isFinite(Number(raw.createdAt)) ? Number(raw.createdAt) : Date.now(),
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
        if (error && typeof error.message === "string" && error.message.trim())
          return error.message;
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

      function createInitialState() {
        return {
          roomCatalog: Library.all(),
          cloudProgress: new Map(),
          roomRequestId: 0,
          readerOpen: false,
          currentBookId: null,
          engine: null,
          rendition: null,
          locationsReady: false,
          locationsTask: null,
          loadToken: 0,
          notesRevision: 0,
          activeProgress: { ebookId: null, location: "", percentage: 0, updatedAt: 0 },
          currentNotes: [],
          editingNoteId: null,
          pendingSelection: null,
          notesOpen: true,
          composerBusy: false,
          noteActionBusy: false,
          lastFocused: null,
          progressTimer: 0,
          cloudRetryTimer: 0,
          cloudSaveSeq: 0,
          cloudSaveInFlight: false,
          pendingCloudSave: null,
          cloudSaveAttempt: 0,
          cloudSaveSession: 0,
          highlightedLocations: new Set(),
          fontSizeLevel: readFontLevel(),
        };
      }

      return {
        element: element,
        makeArrow: makeArrow,
        isCloudMode: isCloudMode,
        clampPercentage: clampPercentage,
        normalizePercentage: normalizePercentage,
        formatPercentage: formatPercentage,
        normalizeLocation: normalizeLocation,
        readJson: readJson,
        writeJson: writeJson,
        readFontLevel: readFontLevel,
        saveFontLevel: saveFontLevel,
        applyRenditionFontSize: applyRenditionFontSize,
        updateFontControls: updateFontControls,
        setFontLevel: setFontLevel,
        normalizeProgress: normalizeProgress,
        readLocalProgress: readLocalProgress,
        writeLocalProgress: writeLocalProgress,
        normalizeNote: normalizeNote,
        readLocalNotes: readLocalNotes,
        writeLocalNotes: writeLocalNotes,
        nextLocalNoteId: nextLocalNoteId,
        friendlyError: friendlyError,
        formatTime: formatTime,
        createInitialState: createInitialState,
        PROGRESS_KEY: PROGRESS_KEY,
        NOTES_KEY: NOTES_KEY,
        FONT_KEY: FONT_KEY,
        FONT_LEVELS: FONT_LEVELS,
        FONT_OPTIONS: FONT_OPTIONS,
        COMMENT_MAX: COMMENT_MAX,
        EXCERPT_MAX: EXCERPT_MAX,
        LOCATION_MAX: LOCATION_MAX,
        SVG_NS: SVG_NS,
        PAPER_THEME: PAPER_THEME,
      };
    },
  });
})(typeof window !== "undefined" ? window : globalThis);
