/* 页间 · 书架数据层
 * localStorage 读写、示例书架、严格校验，以及 JSON 备份解析与合并。
 * 不直接操作页面，所有读取都返回新对象，避免界面意外共享引用。
 */
(function (global) {
  "use strict";

  // 云端 → 本机回流（纯函数，不读写存储，便于单独测试）：
  // 1. 本机已有同 id 的书：它是这本云端书的镜像，用云端的当前状态刷新它；
  // 2. 本机已有同书名、同作者的独立记录：保留本机记录，不合并、不覆盖；
  // 3. 本机没有的云端书：整本追加到本机书架。
  function mergeCloudIntoLocal(existing, incoming) {
    const result = existing.map(function (book) {
      return Object.assign({}, book);
    });
    const indexById = new Map();
    result.forEach(function (book, index) {
      indexById.set(book.id, index);
    });
    let added = 0;
    let updated = 0;
    let kept = 0;
    incoming.forEach(function (rawCloudBook) {
      if (!rawCloudBook || typeof rawCloudBook !== "object" || !rawCloudBook.id) return;
      const cloudBook = Object.assign({}, rawCloudBook);
      if (indexById.has(cloudBook.id)) {
        const index = indexById.get(cloudBook.id);
        result[index] = cloudBook;
        updated += 1;
        return;
      }
      const natural = result.find(function (book) {
        return book.title === cloudBook.title && book.author === cloudBook.author;
      });
      if (natural) {
        kept += 1;
        return;
      }
      indexById.set(cloudBook.id, result.length);
      result.push(cloudBook);
      added += 1;
    });
    return { books: result, added: added, updated: updated, kept: kept };
  }

  global.YejianLibraryStore = Object.freeze({
    mergeCloudIntoLocal: mergeCloudIntoLocal,
    create: function () {
      const STORAGE_KEY = "yejian-library-v1";
      const IMPORT_BACKUP_KEY = STORAGE_KEY + "-import-backup";
      const MAX_IMPORT_BYTES = 2 * 1024 * 1024;
      const IMPORT_FIELDS = ["title", "author", "category", "status", "rating", "palette", "note"];

      const STATUS_META = {
        want: { label: "想读" },
        reading: { label: "在读" },
        read: { label: "已读" },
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
          palette: "forest",
        },
        {
          title: "献给阿尔吉侬的花束",
          author: "丹尼尔·凯斯",
          category: "小说",
          status: "read",
          rating: 5,
          note: "有些聪明，让人更孤独。",
          palette: "tomato",
        },
        {
          title: "代码整洁之道",
          author: "Robert C. Martin",
          category: "计算机",
          status: "reading",
          rating: null,
          note: "从命名开始，慢慢改。",
          palette: "blue",
        },
        {
          title: "小王子",
          author: "安托万·德·圣-埃克苏佩里",
          category: "文学",
          status: "read",
          rating: 5,
          note: "重要的事，要用心看。",
          palette: "sky",
        },
        {
          title: "人类简史",
          author: "尤瓦尔·赫拉利",
          category: "历史",
          status: "want",
          rating: null,
          note: "等读完手头这本再开始。",
          palette: "mustard",
        },
        {
          title: "局外人",
          author: "阿尔贝·加缪",
          category: "文学",
          status: "read",
          rating: 4,
          note: "荒诞，也许只是诚实。",
          palette: "plum",
        },
        {
          title: "也许你该找个人聊聊",
          author: "洛莉·戈特利布",
          category: "心理",
          status: "want",
          rating: null,
          note: "难受的时候，先听听自己。",
          palette: "tomato",
        },
        {
          title: "设计中的设计",
          author: "原研哉",
          category: "设计",
          status: "want",
          rating: null,
          note: "把习以为常的东西重新看一遍。",
          palette: "forest",
        },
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
            addedAt: now - index * 86400000,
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

        const status = Object.prototype.hasOwnProperty.call(STATUS_META, raw.status)
          ? raw.status
          : "want";
        const ratingNumber = Number(raw.rating);
        const rating =
          status === "read" &&
          Number.isInteger(ratingNumber) &&
          ratingNumber >= 1 &&
          ratingNumber <= 5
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
          addedAt: Number.isFinite(addedAtNumber) ? addedAtNumber : Date.now(),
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

      function persist(list) {
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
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
              addedAt: book.addedAt,
            };
          }),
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
        if (
          typeof raw.status !== "string" ||
          !Object.prototype.hasOwnProperty.call(STATUS_META, raw.status)
        ) {
          throw new Error(prefix + "status 只能是 want、reading 或 read。");
        }
        if (!Object.prototype.hasOwnProperty.call(raw, "rating")) {
          throw new Error(prefix + "缺少必填的 rating（1–5 的整数，或表示未评分的 null）。");
        }
        if (
          raw.rating !== null &&
          !(Number.isInteger(raw.rating) && raw.rating >= 1 && raw.rating <= 5)
        ) {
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
          addedAt: raw.addedAt,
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
          throw new Error("不是有效的 JSON 文件，请确认内容没有损坏或被截断。", { cause: error });
        }

        let rawBooks;
        if (Array.isArray(parsed)) {
          rawBooks = parsed;
        } else {
          if (!parsed || typeof parsed !== "object") {
            throw new Error(
              "无法识别这份备份：顶层应为图书数组，或带 version、books 的页间导出对象。",
            );
          }
          if (parsed.source !== undefined && parsed.source !== "yejian") {
            throw new Error("无法识别这份备份：source 应为 yejian。");
          }
          if (parsed.version !== 1) {
            throw new Error(
              "无法识别这份备份：仅支持 version 为 1 的页间导出文件，或直接导入图书数组。",
            );
          }
          if (
            parsed.exportedAt !== undefined &&
            (typeof parsed.exportedAt !== "string" || Number.isNaN(Date.parse(parsed.exportedAt)))
          ) {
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
            throw new Error(
              "第 " + (index + 1) + " 本书：id " + book.id + " 与前面的记录重复，请检查备份。",
            );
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

      function getStartupNotice() {
        return startupNotice;
      }

      function cloudBookPayload(book) {
        return {
          title: book.title,
          author: book.author,
          category: book.category,
          status: book.status,
          rating: book.rating,
          palette: book.palette,
          note: book.note,
        };
      }

      function pullCloudToLocal(cloudBooks) {
        const snapshot = readLocalLibrarySnapshot();
        if (!snapshot.ok) {
          return {
            ok: false,
            added: 0,
            updated: 0,
            kept: 0,
            saved: false,
            message: snapshot.message,
          };
        }
        const merged = mergeCloudIntoLocal(
          snapshot.books,
          Array.isArray(cloudBooks) ? cloudBooks : [],
        );
        if (merged.added === 0 && merged.updated === 0) {
          return { ok: true, added: 0, updated: 0, kept: merged.kept, saved: true };
        }
        const saved = persist(merged.books);
        return {
          ok: saved,
          added: merged.added,
          updated: merged.updated,
          kept: merged.kept,
          saved: saved,
        };
      }

      return {
        STORAGE_KEY: STORAGE_KEY,
        IMPORT_BACKUP_KEY: IMPORT_BACKUP_KEY,
        MAX_IMPORT_BYTES: MAX_IMPORT_BYTES,
        IMPORT_FIELDS: IMPORT_FIELDS,
        STATUS_META: STATUS_META,
        CATEGORIES: CATEGORIES,
        PALETTES: PALETTES,
        SEED_BOOKS: SEED_BOOKS,
        node: node,
        createId: createId,
        buildSeedBooks: buildSeedBooks,
        startupNotice: startupNotice,
        sanitizeBook: sanitizeBook,
        normalizeBooks: normalizeBooks,
        loadBooks: loadBooks,
        persist: persist,
        exportFileName: exportFileName,
        buildExportPayload: buildExportPayload,
        validateImportedBook: validateImportedBook,
        parseImportText: parseImportText,
        mergeImportedBooks: mergeImportedBooks,
        readLocalLibrarySnapshot: readLocalLibrarySnapshot,
        mergeCloudIntoLocal: mergeCloudIntoLocal,
        pullCloudToLocal: pullCloudToLocal,
        cloudBookPayload: cloudBookPayload,
        getStartupNotice: getStartupNotice,
      };
    },
  });

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { mergeCloudIntoLocal: mergeCloudIntoLocal };
  }
})(typeof window !== "undefined" ? window : globalThis);
