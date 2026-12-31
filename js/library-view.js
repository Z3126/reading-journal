/* 页间 · 书架渲染
 * 只根据 state 生成统计、聚光卡片、书架卡片，并完成整页 render。
 */
(function (global) {
  "use strict";

  global.YejianLibraryView = Object.freeze({
    create: function (ctx) {
      const state = ctx.state;
      const dom = ctx.dom;
      /* ---------- 筛选与排序 ---------- */

      function getVisibleBooks() {
        const terms = state.query.trim().toLowerCase().split(/\s+/).filter(Boolean);

        const visible = state.books.filter(function (book) {
          if (state.filter !== "all" && book.status !== state.filter) return false;
          if (terms.length === 0) return true;

          const haystack = [book.title, book.author, book.category, book.note]
            .join("\n")
            .toLowerCase();
          return terms.every(function (term) {
            return haystack.includes(term);
          });
        });

        return visible.sort(function (a, b) {
          if (state.sortBy === "title") {
            return a.title.localeCompare(b.title, "zh-Hans-CN") || b.addedAt - a.addedAt;
          }
          if (state.sortBy === "rating") {
            return (
              (b.rating === null ? -1 : b.rating) - (a.rating === null ? -1 : a.rating) ||
              b.addedAt - a.addedAt
            );
          }
          return b.addedAt - a.addedAt;
        });
      }

      /* ---------- 渲染 ---------- */

      function renderStats() {
        const counts = { all: state.books.length, want: 0, reading: 0, read: 0 };
        state.books.forEach(function (book) {
          counts[book.status] += 1;
        });

        document.querySelectorAll("[data-count-for]").forEach(function (element) {
          element.textContent = String(counts[element.dataset.countFor]);
        });

        document.querySelectorAll("[data-filter]").forEach(function (button) {
          button.setAttribute("aria-pressed", String(button.dataset.filter === state.filter));
        });

        document.querySelectorAll("[data-stat-filter]").forEach(function (button) {
          button.setAttribute("aria-pressed", String(button.dataset.statFilter === state.filter));
        });
      }

      function renderSpotlight() {
        const readingBooks = state.books
          .filter(function (book) {
            return book.status === "reading";
          })
          .sort(function (a, b) {
            return b.addedAt - a.addedAt;
          });

        ctx.PALETTES.forEach(function (palette) {
          dom.heroArt.classList.remove("palette-" + palette);
        });

        const current = readingBooks[0];
        if (!current) {
          dom.heroArt.classList.add("palette-forest");
          dom.spotlightLabel.textContent = "下一本";
          dom.spotlightTitle.textContent = "下一本，读什么？";
          dom.spotlightTitle.dataset.length = "medium";
          dom.spotlightAuthor.textContent = "从书架里挑一本开始";
          dom.spotlightGlyph.textContent = "书";
          return;
        }

        dom.heroArt.classList.add("palette-" + current.palette);
        dom.spotlightLabel.textContent = "此刻正在读";
        dom.spotlightTitle.textContent = current.title;
        dom.spotlightAuthor.textContent = current.author;

        const characters = Array.from(current.title);
        dom.spotlightGlyph.textContent = characters[0] || "读";
        dom.spotlightTitle.dataset.length =
          characters.length <= 10 ? "short" : characters.length <= 16 ? "medium" : "long";
      }

      function createBookCard(book) {
        const card = ctx.node("article", "book-card");
        card.dataset.id = book.id;
        card.dataset.status = book.status;

        // 装饰性书封：与正文重复的信息不再让读屏器重复朗读。
        const cover = ctx.node("div", "book-cover palette-" + book.palette);
        cover.setAttribute("aria-hidden", "true");

        const coverBody = ctx.node("div", "cover-body");
        coverBody.append(ctx.node("span", "cover-category", book.category));
        coverBody.append(ctx.node("div", "cover-title", book.title));
        coverBody.append(ctx.node("span", "cover-author", book.author));
        cover.append(coverBody);
        cover.append(ctx.node("span", "cover-emblem", Array.from(book.title)[0] || "书"));

        const info = ctx.node("div", "book-info");
        const heading = ctx.node("div", "book-heading");
        const headingText = ctx.node("div", "book-text");
        headingText.append(ctx.node("h3", "book-title", book.title));
        headingText.append(ctx.node("p", "book-author", book.author));
        heading.append(headingText);

        const statusBadge = ctx.node(
          "span",
          "status-badge status-" + book.status,
          ctx.STATUS_META[book.status].label,
        );
        heading.append(statusBadge);
        info.append(heading);

        if (book.status === "read" && book.rating) {
          const ratingLine = ctx.node("div", "book-rating");
          ratingLine.setAttribute("role", "img");
          ratingLine.setAttribute("aria-label", "我的评分：" + book.rating + " 星，满分 5 星");
          const stars = ctx.node(
            "span",
            "book-rating-stars",
            "★".repeat(book.rating) + "☆".repeat(5 - book.rating),
          );
          stars.setAttribute("aria-hidden", "true");
          ratingLine.append(stars);
          info.append(ratingLine);
        }

        if (book.note) {
          info.append(ctx.node("p", "book-note", book.note));
        }

        const footer = ctx.node("div", "book-footer");
        footer.append(ctx.node("span", "book-category", book.category));

        const actions = ctx.node("div", "book-actions");
        const editButton = ctx.node("button", "text-btn", "编辑");
        editButton.type = "button";
        editButton.dataset.action = "edit";
        editButton.setAttribute("aria-label", "编辑《" + book.title + "》");

        const deleteButton = ctx.node("button", "text-btn text-btn-danger", "删除");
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
        dom.visibleCount.textContent = String(visible.length);

        dom.bookGrid.replaceChildren.apply(dom.bookGrid, visible.map(createBookCard));
        const isEmpty = visible.length === 0;
        dom.bookGrid.hidden = isEmpty;
        dom.emptyState.hidden = !isEmpty;

        if (!isEmpty) return;

        if (state.cloudLoading) {
          dom.emptyTitle.textContent = "正在读取你的云端书架";
          dom.emptyDesc.textContent = "书籍、评分和读书笔记都在账号里，马上就好。";
          dom.emptyAction.textContent = "请稍候";
          return;
        }

        if (ctx.isCloudMode() && state.cloudLoadError) {
          dom.emptyTitle.textContent = "云端书架暂时没能读取";
          dom.emptyDesc.textContent = state.cloudLoadError;
          dom.emptyAction.textContent = "重新读取";
          return;
        }

        if (state.books.length === 0) {
          dom.emptyTitle.textContent = "书架还是空的";
          dom.emptyDesc.textContent = "把最近想读的书添进来，第一本总是最特别的。";
          dom.emptyAction.textContent = "添一本书";
          return;
        }

        dom.emptyTitle.textContent = "没有找到这本书";
        dom.emptyDesc.textContent = state.query.trim()
          ? "换个关键词试试，或者清除筛选，看看书架上还有哪些书。"
          : "这个状态的书架还是空的，清除筛选看看其他书吧。";
        dom.emptyAction.textContent = "清除筛选";
      }

      function render() {
        renderStats();
        renderSpotlight();
        renderGrid();
      }

      function setFilter(nextFilter, shouldScroll) {
        state.filter = nextFilter;
        render();

        if (shouldScroll) {
          const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
          dom.shelf.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" });
        }
      }

      function resetFilters() {
        state.filter = "all";
        state.query = "";
        dom.searchInput.value = "";
        render();
      }

      return {
        getVisibleBooks: getVisibleBooks,
        renderStats: renderStats,
        renderSpotlight: renderSpotlight,
        createBookCard: createBookCard,
        renderGrid: renderGrid,
        render: render,
        setFilter: setFilter,
        resetFilters: resetFilters,
      };
    },
  });
})(typeof window !== "undefined" ? window : globalThis);
