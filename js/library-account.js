/* 页间 · 工作区与云端账号
 * 负责登录、注册、退出、云端读写与登录态失效回退。
 */
(function (global) {
  "use strict";

  global.YejianLibraryAccount = Object.freeze({
    create: function (ctx) {
      const state = ctx.state;
      const dom = ctx.dom;
      const API = ctx.API;
      const Reader = ctx.Reader;

      /* ---------- 工作区与可选云端账号 ---------- */

      function refreshReadingRoom() {
        if (state.currentWorkspace === "reading-room" && Reader) Reader.refresh();
      }

      function setWorkspace(name) {
        state.currentWorkspace = name === "reading-room" ? "reading-room" : "library";
        const inRoom = state.currentWorkspace === "reading-room";
        dom.workspaceTabs.forEach(function (tab) {
          const active = tab.dataset.workspaceTab === state.currentWorkspace;
          if (active) tab.setAttribute("aria-current", "page");
          else tab.removeAttribute("aria-current");
        });
        dom.heroSection.hidden = inRoom;
        dom.shelf.hidden = inRoom;
        dom.readingRoom.hidden = !inRoom;
        window.scrollTo({ top: 0, behavior: "auto" });
        if (inRoom) refreshReadingRoom();
      }

      function setAccountMode(mode) {
        state.accountMode = mode === "register" ? "register" : "login";
        dom.authModeTabs.forEach(function (tab) {
          const selected = tab.dataset.authMode === state.accountMode;
          tab.setAttribute("aria-selected", String(selected));
          tab.tabIndex = selected ? 0 : -1;
        });
        dom.accountDisplayNameField.hidden = state.accountMode !== "register";
        dom.accountPasswordInput.setAttribute(
          "autocomplete",
          state.accountMode === "register" ? "new-password" : "current-password",
        );
        dom.accountSubmitBtn.textContent =
          state.accountMode === "register" ? "注册并同步" : "登录并同步";
        if (!state.accountBusy) dom.accountError.textContent = "";
      }

      function renderAccount() {
        const session = API.configured && API.isAuthenticated() ? API.getSession() : null;
        dom.accountButton.classList.toggle("is-cloud", Boolean(API.configured));

        if (session && session.user) {
          const displayName = session.user.displayName || session.user.username || "读者";
          dom.accountSignedIn.hidden = false;
          dom.accountAuth.hidden = true;
          dom.accountAvatar.textContent = Array.from(displayName)[0] || "读";
          dom.accountDisplayName.textContent = displayName;
          dom.accountUsername.textContent = "@" + (session.user.username || "reader");
          dom.storageLabel.textContent = "已登录 · " + displayName;
          dom.accountButton.setAttribute(
            "aria-label",
            "云端账号：" + displayName + "，打开账号窗口",
          );
          if (!state.loggingOut) {
            dom.accountLogoutBtn.disabled = state.accountBusy;
            dom.accountLogoutBtn.textContent = "退出登录";
          }
        } else {
          dom.accountSignedIn.hidden = true;
          dom.accountAuth.hidden = false;
          dom.storageLabel.textContent = API.configured ? "本机离线 · 可登录" : "本机离线模式";
          dom.accountButton.setAttribute(
            "aria-label",
            API.configured ? "本机离线模式，打开登录或注册窗口" : "本机离线模式",
          );
        }
        if (dom.accountOrigin) {
          const originText = API.configured
            ? API.base
            : typeof API.getPendingBase === "function"
              ? API.getPendingBase()
              : "";
          dom.accountOrigin.hidden = !originText;
          dom.accountOrigin.textContent = "";
          if (originText) {
            dom.accountOrigin.append("云端后端：");
            const code = document.createElement("code");
            code.textContent = originText;
            dom.accountOrigin.append(code);
            if (!API.configured) dom.accountOrigin.append("（等待你确认，尚未启用）");
          }
        }
      }

      function openAccount() {
        if (!API.configured) {
          const pending = typeof API.getPendingBase === "function" ? API.getPendingBase() : "";
          if (pending) {
            ctx.showToast("请先确认是否信任链接里的后端地址（见页面上方），确认后才能登录。");
            return;
          }
          ctx.showToast(
            "当前是离线模式。若要登录云端书库，请通过 ?api=http://localhost:8080 打开本页。",
          );
          return;
        }
        dom.accountError.textContent = "";
        renderAccount();
        if (API.isAuthenticated()) {
          dom.accountSignedIn.hidden = false;
          dom.accountAuth.hidden = true;
        } else {
          dom.accountSignedIn.hidden = true;
          dom.accountAuth.hidden = false;
          setAccountMode(state.accountMode);
        }
        if (!dom.accountDialog.open) dom.accountDialog.showModal();
        if (API.isAuthenticated()) dom.accountLogoutBtn.focus();
        else dom.accountUsernameInput.focus();
      }

      function setAccountBusy(busy) {
        state.accountBusy = Boolean(busy);
        dom.accountSubmitBtn.disabled = state.accountBusy;
        dom.accountLogoutBtn.disabled = state.accountBusy;
        dom.fillDemoBtn.disabled = state.accountBusy;
        if (dom.accountLogoutBtn) {
          dom.accountLogoutBtn.textContent =
            state.accountBusy && state.loggingOut ? "正在退出…" : "退出登录";
        }
        if (state.accountBusy) {
          dom.accountSubmitBtn.textContent =
            state.accountMode === "register" ? "正在注册…" : "正在登录…";
        } else {
          dom.accountSubmitBtn.textContent =
            state.accountMode === "register" ? "注册并同步" : "登录并同步";
        }
      }

      function validateAccountForm() {
        const username = dom.accountUsernameInput.value.trim();
        const password = dom.accountPasswordInput.value;
        const displayName = dom.accountDisplayNameInput.value.trim();
        if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) {
          return {
            message: "用户名需为 3–20 位字母、数字或下划线，不能有空格。",
            input: dom.accountUsernameInput,
          };
        }
        const passwordCharacters = Array.from(password).length;
        const passwordBytes = new TextEncoder().encode(password).length;
        if (passwordCharacters < 8 || passwordCharacters > 72) {
          return {
            message: "密码需为 8–72 个字符，首尾空格也会算在密码里。",
            input: dom.accountPasswordInput,
          };
        }
        if (passwordBytes > 72) {
          return {
            message: "密码的 UTF-8 编码不能超过 72 字节（中文通常每个字占 3 字节）。",
            input: dom.accountPasswordInput,
          };
        }
        if (state.accountMode === "register") {
          const nameLength = Array.from(displayName).length;
          if (nameLength < 1 || nameLength > 30) {
            return { message: "显示名称需为 1–30 个字符。", input: dom.accountDisplayNameInput };
          }
        }
        return null;
      }

      async function activateCloud() {
        if (!API.configured || !API.isAuthenticated()) return false;
        state.migrationBusy = false;
        state.migrationDismissed = false;
        state.migrationSummary = null;
        state.pendingImport = null;
        state.importReadSeq += 1;
        if (dom.importDialog.open) dom.importDialog.close();
        if (dom.migrationDialog.open) dom.migrationDialog.close();
        document.documentElement.dataset.yejianMode = "cloud";
        state.filter = "all";
        state.query = "";
        state.sortBy = "recent";
        dom.searchInput.value = "";
        dom.sortSelect.value = "recent";
        state.books = [];
        state.cloudLoadError = "";
        ctx.render();
        ctx.renderMigrationBar();
        renderAccount();
        return loadCloudBooks();
      }

      async function loadCloudBooks() {
        if (!ctx.isCloudMode()) return false;
        const seq = ++state.cloudLoadSeq;
        state.cloudLoading = true;
        state.cloudLoadError = "";
        ctx.render();
        try {
          const list = await API.getBooks();
          if (seq !== state.cloudLoadSeq || !ctx.isCloudMode()) return false;
          state.books = ctx.normalizeBooks(Array.isArray(list) ? list : []);
          // 云端 → 本机回流：新增云端独有的书，刷新同 id 的云端镜像，不覆盖本机独立记录。
          ctx.pullCloudToLocal(state.books);
          return true;
        } catch (error) {
          if (seq !== state.cloudLoadSeq || !ctx.isCloudMode()) return false;
          state.books = [];
          state.cloudLoadError = error && error.message ? error.message : "请稍后重试。";
          return false;
        } finally {
          if (seq === state.cloudLoadSeq && ctx.isCloudMode()) {
            state.cloudLoading = false;
            ctx.render();
            ctx.renderMigrationBar();
            refreshReadingRoom();
          }
        }
      }

      async function handleAccountSubmit(event) {
        event.preventDefault();
        if (state.accountBusy) return;
        const invalid = validateAccountForm();
        if (invalid) {
          dom.accountError.textContent = invalid.message;
          invalid.input.focus();
          return;
        }
        const username = dom.accountUsernameInput.value.trim();
        const password = dom.accountPasswordInput.value;
        const displayName = dom.accountDisplayNameInput.value.trim();
        dom.accountError.textContent = "";
        setAccountBusy(true);

        let session;
        try {
          session =
            state.accountMode === "register"
              ? await API.register(username, password, displayName)
              : await API.login(username, password);
        } catch (error) {
          setAccountBusy(false);
          dom.accountError.textContent =
            error && error.message ? error.message : "暂时无法连接云端账号服务，请稍后再试。";
          return;
        }

        dom.accountPasswordInput.value = "";
        setAccountBusy(false);
        renderAccount();
        if (dom.accountDialog.open) dom.accountDialog.close();
        ctx.showToast("已登录，正在同步云端书架…");
        await activateCloud();
        if (ctx.isCloudMode()) {
          const name =
            session && session.user && session.user.displayName ? session.user.displayName : "读者";
          const local = ctx.readLocalLibrarySnapshot();
          ctx.showToast(
            local.ok && local.books.length > 0
              ? "已登录「" + name + "」，可把本机 " + local.books.length + " 本书合并到云端。"
              : "已登录「" + name + "」，正在使用云端书架。",
          );
        }
      }

      async function handleLogout() {
        if (state.accountBusy || !API.configured) return;
        state.loggingOut = true;
        setAccountBusy(true);
        try {
          await API.logout();
        } finally {
          state.loggingOut = false;
          state.cloudLoadSeq += 1;
          state.cloudLoading = false;
          state.cloudLoadError = "";
          state.migrationBusy = false;
          state.migrationDismissed = false;
          state.migrationSummary = null;
          state.pendingImport = null;
          state.importReadSeq += 1;
          if (dom.importDialog.open) dom.importDialog.close();
          if (dom.migrationDialog.open) dom.migrationDialog.close();
          document.documentElement.dataset.yejianMode = "offline";
          ctx.pullCloudToLocal(state.books);
          state.books = ctx.loadBooks();
          setAccountBusy(false);
          ctx.resetFilters();
          renderAccount();
          ctx.renderMigrationBar();
          if (dom.accountDialog.open) dom.accountDialog.close();
          ctx.showToast("已退出登录，回到本机离线书架。");
          refreshReadingRoom();
        }
      }

      function handleUnauthorized() {
        if (!API.configured || state.loggingOut) return;
        state.cloudLoadSeq += 1;
        state.cloudLoading = false;
        state.cloudLoadError = "";
        state.migrationBusy = false;
        state.migrationDismissed = false;
        state.migrationSummary = null;
        state.pendingImport = null;
        state.importReadSeq += 1;
        document.documentElement.dataset.yejianMode = "offline";
        ctx.pullCloudToLocal(state.books);
        state.books = ctx.loadBooks();
        ctx.resetFilters();
        if (dom.bookDialog.open) dom.bookDialog.close();
        if (dom.deleteDialog.open) dom.deleteDialog.close();
        if (dom.importDialog.open) dom.importDialog.close();
        if (dom.migrationDialog.open) dom.migrationDialog.close();
        renderAccount();
        ctx.renderMigrationBar();
        if (dom.accountDialog.open) {
          dom.accountSignedIn.hidden = true;
          dom.accountAuth.hidden = false;
          setAccountMode(state.accountMode);
          dom.accountError.textContent = "登录已过期，请重新登录。";
        }
        ctx.showToast("云端登录已过期，已切回本机离线书架。");
        refreshReadingRoom();
      }

      return {
        refreshReadingRoom: refreshReadingRoom,
        setWorkspace: setWorkspace,
        setAccountMode: setAccountMode,
        renderAccount: renderAccount,
        openAccount: openAccount,
        setAccountBusy: setAccountBusy,
        validateAccountForm: validateAccountForm,
        activateCloud: activateCloud,
        loadCloudBooks: loadCloudBooks,
        handleAccountSubmit: handleAccountSubmit,
        handleLogout: handleLogout,
        handleUnauthorized: handleUnauthorized,
      };
    },
  });
})(typeof window !== "undefined" ? window : globalThis);
