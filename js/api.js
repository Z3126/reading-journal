/* 页间可选云端适配：只有显式配置 API 地址并登录后才发请求；默认离线模式不会发起任何网络调用。 */
(function (global) {
  "use strict";

  const SESSION_KEY = "yejian-session-v1";
  const API_KEY = "yejian-api-v1";

  function readStorage(key) {
    try {
      return global.localStorage.getItem(key);
    } catch (error) {
      return null;
    }
  }

  function writeStorage(key, value) {
    try {
      if (value === null) global.localStorage.removeItem(key);
      else global.localStorage.setItem(key, value);
      return true;
    } catch (error) {
      return false;
    }
  }

  function normalizeBase(value) {
    const trimmed = String(value || "")
      .trim()
      .replace(/\/+$/, "");
    if (!trimmed) return "";
    try {
      const url = new URL(trimmed, global.location.href);
      if (url.protocol !== "http:" && url.protocol !== "https:") return "";
      // 同源地址可以只写路径；跨源时保留完整地址。
      return url.origin === global.location.origin
        ? url.pathname.replace(/\/+$/, "") || ""
        : url.origin;
    } catch (error) {
      return "";
    }
  }

  // 链接里的 ?api= 只有在用户明确确认后才会生效或写入 localStorage。
  // 已保存过的同一个地址视为曾经确认过，直接沿用，避免每次打开都重复询问。
  let base = "";
  let pendingBase = "";

  function resolveBase() {
    const params = new URLSearchParams(global.location.search);
    if (params.has("api")) {
      const raw = params.get("api").trim();
      if (raw === "local" || raw === "off") {
        writeStorage(API_KEY, null);
        return "";
      }
      const normalized = normalizeBase(raw);
      if (!normalized) return "";
      const stored = normalizeBase(readStorage(API_KEY) || "");
      if (stored === normalized) return normalized;
      pendingBase = normalized;
      return "";
    }
    return normalizeBase(readStorage(API_KEY) || "");
  }

  base = resolveBase();

  class ApiError extends Error {
    constructor(message, status, fields) {
      super(message);
      this.name = "ApiError";
      this.status = status;
      this.fields = fields || {};
    }
  }

  function readSession() {
    try {
      const parsed = JSON.parse(readStorage(SESSION_KEY) || "null");
      if (!parsed || !parsed.token || !parsed.user) return null;
      // 服务端时间戳为毫秒数字；Number 同时兼容旧会话里可能的数字字符串。
      if (parsed.expiresAt && Number(parsed.expiresAt) <= Date.now()) {
        writeStorage(SESSION_KEY, null);
        return null;
      }
      return parsed;
    } catch (error) {
      return null;
    }
  }

  let session = base ? readSession() : null;

  function getPendingBase() {
    return pendingBase;
  }

  function confirmPendingApi() {
    if (!pendingBase) return false;
    const nextBase = pendingBase;
    const previous = normalizeBase(readStorage(API_KEY) || "");
    pendingBase = "";
    // 换到新的后端时不能把旧后端的会话令牌带过去。
    if (previous !== nextBase) {
      session = null;
      writeStorage(SESSION_KEY, null);
    }
    base = nextBase;
    writeStorage(API_KEY, nextBase);
    session = readSession();
    return true;
  }

  function rejectPendingApi() {
    if (!pendingBase) return;
    pendingBase = "";
    try {
      const url = new URL(global.location.href);
      url.searchParams.delete("api");
      global.history.replaceState(null, "", url.pathname + url.search + url.hash);
    } catch (error) {
      // 地址栏无法修改时仍保持离线，不写入地址。
    }
  }

  async function request(path, options) {
    if (!base) throw new ApiError("当前是离线模式，没有配置云端地址。", 0);
    const config = Object.assign({ method: "GET", body: null, auth: true }, options || {});
    const headers = { Accept: "application/json" };
    if (config.body !== null && config.body !== undefined)
      headers["Content-Type"] = "application/json";
    if (config.auth && session && session.token) headers.Authorization = "Bearer " + session.token;

    let response;
    try {
      response = await global.fetch(base + path, {
        method: config.method,
        headers: headers,
        body:
          config.body === null || config.body === undefined
            ? undefined
            : JSON.stringify(config.body),
        credentials: "omit",
        cache: "no-store",
      });
    } catch (error) {
      throw new ApiError("连接不上云端服务。请确认后端已启动，或者继续使用本机离线书架。", 0);
    }

    let data = null;
    const text = await response.text();
    if (text) {
      try {
        data = JSON.parse(text);
      } catch (error) {
        data = null;
      }
    }

    if (!response.ok) {
      if (response.status === 401 && config.auth && session) {
        session = null;
        writeStorage(SESSION_KEY, null);
        global.dispatchEvent(new CustomEvent("yejian:unauthorized"));
      }
      const message =
        data && typeof data.error === "string"
          ? data.error
          : "云端服务暂时没能完成这次请求（" + response.status + "）。";
      throw new ApiError(message, response.status, data && data.fields);
    }
    return data;
  }

  function saveSession(data) {
    session = { token: data.token, expiresAt: data.expiresAt, user: data.user };
    writeStorage(SESSION_KEY, JSON.stringify(session));
    return session;
  }

  async function login(username, password) {
    const data = await request("/api/auth/login", {
      method: "POST",
      auth: false,
      body: { username: username, password: password },
    });
    return saveSession(data);
  }

  async function register(username, password, displayName) {
    const data = await request("/api/auth/register", {
      method: "POST",
      auth: false,
      body: { username: username, password: password, displayName: displayName },
    });
    return saveSession(data);
  }

  async function logout() {
    try {
      if (session) await request("/api/auth/logout", { method: "POST" });
    } catch (error) {
      // 即使服务端已经过期或断线，也要清掉本机保存的会话。
    }
    session = null;
    writeStorage(SESSION_KEY, null);
  }

  const api = {
    get base() {
      return base;
    },
    get configured() {
      return Boolean(base);
    },
    getPendingBase: getPendingBase,
    confirmPendingApi: confirmPendingApi,
    rejectPendingApi: rejectPendingApi,
    ApiError: ApiError,
    request: request,
    login: login,
    register: register,
    logout: logout,
    getSession: function () {
      return session;
    },
    isAuthenticated: function () {
      return Boolean(base && session && session.token);
    },
    me: function () {
      return request("/api/auth/me");
    },
    getBooks: function () {
      return request("/api/books");
    },
    createBook: function (book) {
      return request("/api/books", { method: "POST", body: book });
    },
    updateBook: function (id, book) {
      return request("/api/books/" + encodeURIComponent(id), { method: "PUT", body: book });
    },
    deleteBook: function (id) {
      return request("/api/books/" + encodeURIComponent(id), { method: "DELETE" });
    },
    getEbooks: function () {
      return request("/api/ebooks", { auth: false });
    },
    getProgress: function () {
      return request("/api/reader/progress");
    },
    saveProgress: function (ebookId, progress) {
      return request("/api/reader/progress/" + encodeURIComponent(ebookId), {
        method: "PUT",
        body: progress,
      });
    },
    getNotes: function (ebookId) {
      const suffix = ebookId ? "?ebookId=" + encodeURIComponent(ebookId) : "";
      return request("/api/reader/notes" + suffix);
    },
    createNote: function (note) {
      return request("/api/reader/notes", { method: "POST", body: note });
    },
    updateNote: function (id, note) {
      return request("/api/reader/notes/" + encodeURIComponent(id), { method: "PUT", body: note });
    },
    deleteNote: function (id) {
      return request("/api/reader/notes/" + encodeURIComponent(id), { method: "DELETE" });
    },
  };

  global.YejianAPI = Object.freeze(api);
})(window);
