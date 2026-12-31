/* 页间阅读器 · 数字阅览室
 * 渲染公版馆藏卡片、合并云端目录，并在进入阅览室后按需刷新。
 */
(function (global) {
  "use strict";

  global.YejianReaderRoom = Object.freeze({
    create: function (ctx) {
      const state = ctx.state;
      const nodes = ctx.nodes;
      const API = ctx.API;
      const Library = ctx.Library;

      /* ---------- 数字阅览室 ---------- */

      function progressForDisplay(ebookId) {
        if (ctx.isCloudMode()) return state.cloudProgress.get(ebookId) || null;
        return ctx.readLocalProgress().get(ebookId) || null;
      }

      function createEbookCard(book) {
        const progress = progressForDisplay(book.id);
        const percentage = progress ? progress.percentage : 0;
        const started = Boolean(progress && (progress.percentage > 0 || progress.location));
        const article = ctx.element("article", "ebook-item");
        article.dataset.ebookId = book.id;

        const paper = ctx.element("div", "ebook-paper");
        const cover = ctx.element("div", "ebook-cover ebook-tone-" + book.palette);
        cover.dataset.tone = book.palette;
        const titleLength = String(book.originalTitle || "").length;
        if (titleLength > 31) cover.dataset.size = "xlong";
        else if (titleLength > 19) cover.dataset.size = "long";
        cover.append(ctx.element("span", "ebook-ribbon"));
        const seriesNumber =
          String(book.sourceUrl || "")
            .split("/")
            .filter(Boolean)
            .pop() || "";
        cover.append(ctx.element("span", "ebook-series", "GUTENBERG · " + seriesNumber));
        const coverCopy = ctx.element("div", "ebook-cover-copy");
        coverCopy.append(ctx.element("span", "ebook-original-title", book.originalTitle));
        coverCopy.append(ctx.element("span", "ebook-original-author", book.originalAuthor));
        cover.append(coverCopy);
        const monogram = ctx.element("span", "ebook-monogram", book.monogram);
        monogram.setAttribute("aria-hidden", "true");
        cover.append(monogram);
        paper.append(cover);

        const copy = ctx.element("div", "ebook-copy");
        const meta = ctx.element("p", "ebook-meta");
        meta.append(ctx.element("span", "", book.category));
        meta.append(ctx.element("span", "", book.published + " 年"));
        meta.append(ctx.element("span", "", "英文原作"));
        copy.append(meta);
        copy.append(ctx.element("h4", "ebook-title", book.title));
        copy.append(
          ctx.element(
            "p",
            "ebook-byline",
            "原著 " + book.originalAuthor + " · " + book.chapters + " 节",
          ),
        );
        copy.append(ctx.element("p", "ebook-blurb", book.blurb));

        const readingState = ctx.element("div", "ebook-reading-state");
        readingState.append(ctx.element("span", "", started ? "上次读到这里" : "还没翻开过"));
        readingState.append(
          ctx.element("strong", "", started ? ctx.formatPercentage(percentage) : "新书"),
        );
        copy.append(readingState);
        const track = ctx.element("span", "ebook-progress-track");
        track.setAttribute("aria-hidden", "true");
        const fill = ctx.element("span");
        fill.style.width = (started ? percentage : 0) + "%";
        track.append(fill);
        copy.append(track);

        const openButton = ctx.element(
          "button",
          "ebook-open-btn",
          started ? "继续阅读" : "翻开阅读",
        );
        openButton.type = "button";
        openButton.dataset.openEbook = book.id;
        openButton.setAttribute(
          "aria-label",
          (started ? "继续阅读《" : "翻开阅读《") + book.title + "》",
        );
        openButton.append(ctx.makeArrow());
        copy.append(openButton);

        article.append(paper, copy);
        return article;
      }

      function renderRoom() {
        nodes.grid.replaceChildren.apply(nodes.grid, state.roomCatalog.map(createEbookCard));
      }

      function defaultRoomMessage() {
        if (ctx.isCloudMode()) {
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
          merged.push(
            Object.assign({}, local, {
              title: typeof item.title === "string" && item.title ? item.title : local.title,
              originalTitle:
                typeof item.originalTitle === "string" && item.originalTitle
                  ? item.originalTitle
                  : local.originalTitle,
              author: typeof item.author === "string" && item.author ? item.author : local.author,
              originalAuthor:
                typeof item.originalAuthor === "string" && item.originalAuthor
                  ? item.originalAuthor
                  : local.originalAuthor,
              published:
                typeof item.published === "string" && item.published
                  ? item.published
                  : local.published,
              category:
                typeof item.category === "string" && item.category ? item.category : local.category,
              chapters:
                Number.isFinite(Number(item.chapters)) && Number(item.chapters) > 0
                  ? Number(item.chapters)
                  : local.chapters,
              palette:
                item.palette === "mustard" || item.palette === "tomato" || item.palette === "blue"
                  ? item.palette
                  : local.palette,
              monogram:
                typeof item.monogram === "string" && item.monogram ? item.monogram : local.monogram,
              blurb: typeof item.blurb === "string" && item.blurb ? item.blurb : local.blurb,
            }),
          );
        });
        return merged.length ? merged : null;
      }

      async function refresh() {
        const requestId = ++state.roomRequestId;
        state.roomCatalog = Library.all();
        setRoomFootnote();
        renderRoom();

        if (!API || !API.configured) {
          state.cloudProgress = new Map();
          return;
        }

        const cloud = ctx.isCloudMode();
        const catalogRequest = API.getEbooks();
        const progressRequest = cloud ? API.getProgress() : Promise.resolve(null);
        const results = await Promise.allSettled([catalogRequest, progressRequest]);
        if (requestId !== state.roomRequestId) return;

        let catalogOk = false;
        if (results[0].status === "fulfilled") {
          const merged = mergeRemoteCatalog(results[0].value);
          if (merged) {
            state.roomCatalog = merged;
            catalogOk = true;
          }
        }

        let progressOk = false;
        if (
          cloud &&
          ctx.isCloudMode() &&
          results[1].status === "fulfilled" &&
          Array.isArray(results[1].value)
        ) {
          const next = new Map();
          results[1].value.forEach(function (item) {
            const normalized = ctx.normalizeProgress(item);
            if (normalized) next.set(normalized.ebookId, normalized);
          });
          state.cloudProgress = next;
          progressOk = true;
        }

        renderRoom();
        if (!catalogOk) {
          setRoomFootnote(
            "暂时连接不上云端书目，仍可离线翻开这三本馆藏；进度与摘录会先保存在本机。",
          );
        } else if (cloud && !progressOk) {
          setRoomFootnote("云端进度暂时没有读取成功，仍可继续阅读；稍后可重新打开阅览室再试。");
        } else {
          setRoomFootnote();
        }
      }

      return {
        progressForDisplay: progressForDisplay,
        createEbookCard: createEbookCard,
        renderRoom: renderRoom,
        defaultRoomMessage: defaultRoomMessage,
        setRoomFootnote: setRoomFootnote,
        mergeRemoteCatalog: mergeRemoteCatalog,
        refresh: refresh,
      };
    },
  });
})(typeof window !== "undefined" ? window : globalThis);
