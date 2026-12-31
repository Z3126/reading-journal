/* 书架迁移、无障碍与阅读器字号验收。
   使用真实浏览器和本地静态服务；云端流程由页面路由提供确定性的内存 API，不访问真实后端。 */
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const assertStrict = require("node:assert/strict");
const { launchBrowser, browserName } = require("./browser.cjs");

const siteDir = path.resolve(__dirname, "..");
const STORAGE_KEY = "yejian-library-v1";
const BACKUP_KEY = STORAGE_KEY + "-import-backup";
const FONT_KEY = "yejian-reader-font-size-v1";
const REQUIRED_EXPORT_KEYS = [
  "id",
  "title",
  "author",
  "category",
  "status",
  "rating",
  "palette",
  "note",
  "addedAt",
];

const mime = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".epub": "application/epub+zip",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
};

const server = http.createServer((req, res) => {
  try {
    const url = new URL(req.url, "http://localhost");
    const pathname = url.pathname === "/" ? "/index.html" : decodeURIComponent(url.pathname);
    const full = path.resolve(siteDir, "." + pathname);
    if (!full.startsWith(siteDir + path.sep) && full !== siteDir) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }
    res.writeHead(200, {
      "Content-Type": mime[path.extname(full).toLowerCase()] || "application/octet-stream",
      "Cache-Control": "no-store",
    });
    res.end(fs.readFileSync(full));
  } catch (error) {
    res.writeHead(404);
    res.end("Not found");
  }
});

let checks = 0;
function ok(condition, message) {
  if (!condition) throw new Error("断言失败：" + message);
  checks += 1;
  console.log("  ✓ " + message);
}

function equal(actual, expected, message) {
  try {
    assertStrict.deepStrictEqual(actual, expected);
  } catch (error) {
    throw new Error("断言失败：" + message + "\n" + error.message, { cause: error });
  }
  checks += 1;
  console.log("  ✓ " + message);
}

function readLibrary(page) {
  return page.evaluate((key) => JSON.parse(localStorage.getItem(key) || "null"), STORAGE_KEY);
}

function rawLibrary(page) {
  return page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY);
}

async function waitForLibrary(page, count) {
  await page.waitForFunction(
    ({ key, count }) => {
      const raw = localStorage.getItem(key);
      if (!raw) return false;
      try {
        const list = JSON.parse(raw);
        return (
          Array.isArray(list) &&
          list.length === count &&
          document.getElementById("visible-count").textContent === String(count)
        );
      } catch (error) {
        return false;
      }
    },
    { key: STORAGE_KEY, count },
    { timeout: 10000 },
  );
}

async function downloadFrom(page, selector) {
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.locator(selector).click(),
  ]);
  const suggestedFilename = download.suggestedFilename();
  const filePath = await download.path();
  const text = fs.readFileSync(filePath, "utf8");
  return { suggestedFilename, text, buffer: Buffer.from(text, "utf8"), payload: JSON.parse(text) };
}

async function importText(page, name, text) {
  await page.locator("#import-file-input").setInputFiles({
    name,
    mimeType: "application/json",
    buffer: Buffer.from(text, "utf8"),
  });
  await page.waitForFunction(() => document.getElementById("import-dialog").open);
}

async function closeImport(page) {
  await page.locator("#cancel-import-btn").click();
  await page.waitForFunction(() => !document.getElementById("import-dialog").open);
}

async function confirmImport(page) {
  await page.locator("#confirm-import-btn").click();
  await page.waitForFunction(() => !document.getElementById("import-dialog").open);
}

function exportedBookFields(book) {
  const result = {};
  for (const key of REQUIRED_EXPORT_KEYS) result[key] = book[key];
  return result;
}

function withoutId(book) {
  const clone = JSON.parse(JSON.stringify(book));
  delete clone.id;
  return clone;
}

async function main() {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = "http://127.0.0.1:" + server.address().port + "/";
  console.log("功能验收地址：" + baseUrl);
  const browser = await launchBrowser();
  const runtimeErrors = [];
  let blockedSandboxScripts = 0;
  const blockedSandboxNotice =
    "Blocked script execution in 'about:srcdoc' because the document's frame is sandboxed";

  function watch(page, label, options) {
    const settings = options || {};
    page.on("pageerror", (error) => runtimeErrors.push(label + " pageerror: " + error.message));
    page.on("console", (message) => {
      if (message.type() !== "error") return;
      const text = message.text();
      if (text.includes("Permissions policy violation: unload is not allowed")) return;
      // 书页 iframe 只允许同源排版，不授予脚本权限。浏览器拦截其中的脚本时会打印这条
      // 提示；它是沙箱生效的预期结果，不能作为应用 JS 错误。Chromium 与 WebKit 的
      // 上报时机不同：可能出现在首次渲染，也可能稍后出现在已打开阅读器的页面上。
      if (text.startsWith(blockedSandboxNotice)) {
        blockedSandboxScripts += 1;
        return;
      }
      if (settings.ignoreNetworkErrors && text.includes("Failed to load resource")) return;
      runtimeErrors.push(label + " console.error: " + text);
    });
    if (!settings.ignoreNetworkErrors) {
      page.on("response", (response) => {
        if (response.status() >= 400)
          runtimeErrors.push(label + " HTTP " + response.status() + ": " + response.url());
      });
    }
  }

  try {
    /* ------------------------------------------------------------------ */
    console.log("\n[1] 离线导出 JSON：文件名、包装结构与逐字段一致性");
    const offlineContext = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      locale: "zh-CN",
      colorScheme: "light",
      acceptDownloads: true,
    });
    const offlinePage = await offlineContext.newPage();
    watch(offlinePage, "offline");
    await offlinePage.goto(baseUrl, { waitUntil: "load" });
    await offlinePage.waitForFunction(() => document.querySelectorAll(".book-card").length === 8);
    const originalRaw = await rawLibrary(offlinePage);
    const original = await readLibrary(offlinePage);
    equal(original.length, 8, "初始本机书架有 8 本书");

    const exported = await downloadFrom(offlinePage, "#export-books-btn");
    ok(
      /^yejian-books-\d{8}\.json$/.test(exported.suggestedFilename),
      "下载文件名形如 yejian-books-YYYYMMDD.json：" + exported.suggestedFilename,
    );
    ok(
      exported.payload && exported.payload.version === 1 && exported.payload.source === "yejian",
      "导出顶层包含 version:1 与 source:yejian",
    );
    ok(
      typeof exported.payload.exportedAt === "string" &&
        !Number.isNaN(Date.parse(exported.payload.exportedAt)),
      "导出顶层包含可解析的 exportedAt 时间",
    );
    ok(
      Array.isArray(exported.payload.books) && exported.payload.books.length === 8,
      "导出 books 数组包含当前 8 本书",
    );
    ok(
      exported.payload.books.every((book) =>
        REQUIRED_EXPORT_KEYS.every((key) => Object.prototype.hasOwnProperty.call(book, key)),
      ),
      "每本导出书都具备 id/title/author/category/status/rating/palette/note/addedAt 九个字段",
    );
    equal(
      exported.payload.books,
      original,
      "导出 books 与本机 localStorage 逐字段完全一致（含评分与笔记）",
    );
    ok(
      exported.payload.books.some(
        (book) => book.status === "read" && book.rating !== null && book.note.length > 0,
      ),
      "导出样本覆盖已读评分与笔记",
    );

    /* ------------------------------------------------------------------ */
    console.log("\n[2] 坏文件被明确拒绝：原书架与界面均不被改动");
    const base = original[0];
    const badCases = [
      {
        name: "broken.json",
        text: "{ 这不是 JSON",
        expect: "JSON",
        label: "损坏的 JSON 给出明确错误",
      },
      {
        name: "version.json",
        text: JSON.stringify({ version: 2, books: [] }),
        expect: "version",
        label: "不支持的版本被拒绝",
      },
      {
        name: "missing-books.json",
        text: JSON.stringify({ version: 1 }),
        expect: "books",
        label: "缺少 books 数组被拒绝",
      },
      {
        name: "wrong-books.json",
        text: JSON.stringify({ version: 1, books: {} }),
        expect: "books",
        label: "books 不是数组被拒绝",
      },
      {
        name: "top-level-string.json",
        text: JSON.stringify("hello"),
        expect: "顶层",
        label: "顶层不是数组或导出对象被拒绝",
      },
      {
        name: "missing-id.json",
        text: JSON.stringify([withoutId(base)]),
        expect: "id",
        label: "缺少必填 id 被拒绝",
      },
      {
        name: "missing-title.json",
        text: JSON.stringify([Object.assign({}, base, { title: "   " })]),
        expect: "title",
        label: "缺失或空白的 title 被拒绝",
      },
      {
        name: "unknown-status.json",
        text: JSON.stringify([Object.assign({}, base, { status: "paused" })]),
        expect: "status",
        label: "未知 status 被拒绝",
      },
      {
        name: "unknown-palette.json",
        text: JSON.stringify([Object.assign({}, base, { palette: "neon" })]),
        expect: "palette",
        label: "未知 palette 被拒绝",
      },
      {
        name: "bad-rating.json",
        text: JSON.stringify([Object.assign({}, base, { status: "read", rating: 6 })]),
        expect: "rating",
        label: "越界评分被拒绝",
      },
      {
        name: "duplicate-id.json",
        text: JSON.stringify([base, Object.assign({}, base, { title: "重复编号" })]),
        expect: "重复",
        label: "重复 id 被拒绝",
      },
    ];
    for (const item of badCases) {
      await importText(offlinePage, item.name, item.text);
      ok(
        (await offlinePage.locator("#import-title").textContent()) === "这份备份没能读入",
        item.label + "：弹窗标题为拒绝态",
      );
      ok(
        (await offlinePage.locator("#import-error").isVisible()) &&
          (await offlinePage.locator("#import-error").textContent()).includes(item.expect),
        item.label + "：错误提示包含「" + item.expect + "」",
      );
      ok(
        (await offlinePage.locator("#confirm-import-btn").isDisabled()) &&
          (await offlinePage.locator("#confirm-import-btn").textContent()) === "无法导入",
        item.label + "：确认按钮被禁用",
      );
      await closeImport(offlinePage);
    }
    equal(await rawLibrary(offlinePage), originalRaw, "所有坏文件关闭后原本机数据逐字节未变");
    equal(await offlinePage.locator(".book-card").count(), 8, "所有坏文件关闭后书架仍显示 8 本");
    ok(
      (await offlinePage.evaluate(
        (key) => localStorage.getItem(key + "-import-backup"),
        STORAGE_KEY,
      )) === null,
      "被拒绝的导入不会写入导入前备份键",
    );

    /* ------------------------------------------------------------------ */
    console.log("\n[3] 导出的文件在新浏览器上下文中完整回环（覆盖导入）");
    const restoreContext = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      locale: "zh-CN",
      colorScheme: "light",
    });
    const restorePage = await restoreContext.newPage();
    watch(restorePage, "restore");
    await restorePage.goto(baseUrl, { waitUntil: "load" });
    await restorePage.waitForFunction(() => document.querySelectorAll(".book-card").length === 8);
    await restorePage.evaluate((key) => localStorage.setItem(key, "[]"), STORAGE_KEY);
    await restorePage.reload({ waitUntil: "load" });
    await waitForLibrary(restorePage, 0);
    ok(
      (await restorePage.locator("#empty-title").textContent()) === "书架还是空的" &&
        (await restorePage.locator("#empty-state").isVisible()),
      "新上下文清空为本机空书架",
    );

    await importText(restorePage, "yejian-roundtrip.json", exported.text);
    ok(
      (await restorePage.locator("#import-title").textContent()) === "把旧书架接回来" &&
        (await restorePage.locator("#confirm-import-btn").isEnabled()),
      "有效导出文件进入可确认的导入弹窗",
    );
    ok(
      (await restorePage.locator("#import-summary").textContent()).includes("8 本"),
      "导入摘要显示识别到 8 本书",
    );
    await restorePage.locator('#import-dialog input[name="import-mode"][value="replace"]').check();
    ok(
      (await restorePage.locator("#confirm-import-btn").textContent()) === "覆盖本机书架",
      "选择覆盖后确认按钮文案同步",
    );
    await confirmImport(restorePage);
    await waitForLibrary(restorePage, 8);
    equal(
      await readLibrary(restorePage),
      original,
      "清空后导入导出文件，8 本书的所有字段、评分与笔记完全恢复",
    );
    equal(
      await restorePage.evaluate((key) => localStorage.getItem(key), BACKUP_KEY),
      "[]",
      "覆盖导入前把原书架（空数组）备份到 import-backup 键",
    );
    ok(await restorePage.locator("#empty-state").isHidden(), "恢复后空状态隐藏");
    equal(await restorePage.locator(".book-card").count(), 8, "恢复后界面渲染 8 张书卡");
    await restorePage.reload({ waitUntil: "load" });
    await restorePage.waitForFunction(() => document.querySelectorAll(".book-card").length === 8);
    equal(await readLibrary(restorePage), original, "刷新后恢复结果仍持久且字段一致");

    /* ------------------------------------------------------------------ */
    console.log("\n[4] 直接数组兼容与合并导入：同 id 更新、其余保留、新增追加");
    const mergeSource = JSON.parse(originalRaw);
    const updatedFirst = Object.assign({}, mergeSource[0], {
      status: "read",
      rating: 2,
      palette: "plum",
      note: "合并更新后的笔记",
    });
    const appendedBook = {
      id: "import-new-1",
      title: "新导入的书",
      author: "导入作者",
      category: "其他",
      status: "want",
      rating: null,
      palette: "mustard",
      note: "来自纯数组备份",
      addedAt: 1760000000000,
    };
    await importText(restorePage, "plain-array.json", JSON.stringify([updatedFirst, appendedBook]));
    ok(
      (await restorePage.locator("#confirm-import-btn").textContent()) === "合并到本机",
      "纯数组文件默认以合并方式导入",
    );
    await confirmImport(restorePage);
    await waitForLibrary(restorePage, 9);
    const expectedMerged = mergeSource
      .map((book, index) => (index === 0 ? updatedFirst : book))
      .concat([appendedBook]);
    equal(
      await readLibrary(restorePage),
      expectedMerged,
      "合并导入更新同 id 书并追加新书，其余 7 本不变",
    );
    equal(
      JSON.parse(await restorePage.evaluate((key) => localStorage.getItem(key), BACKUP_KEY)),
      original,
      "合并导入前把原 8 本书完整备份到 import-backup 键",
    );
    ok(await restorePage.locator("#import-error").isHidden(), "有效导入结束后错误提示隐藏");
    ok(
      (await restorePage.locator("#book-grid").textContent()).includes("新导入的书") &&
        (await restorePage.locator("#book-grid").textContent()).includes("合并更新后的笔记"),
      "合并结果在书架界面可见",
    );

    /* ------------------------------------------------------------------ */
    console.log("\n[5] 云端登录后的非阻塞迁移提示、暂不导入与合并/幂等/更新");
    const cloud = {
      books: [],
      seq: 0,
      failCreateTitle: "",
      calls: { login: 0, create: 0, update: 0, delete: 0, list: 0 },
    };
    const cloudContext = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      locale: "zh-CN",
      colorScheme: "light",
      acceptDownloads: true,
    });
    const cloudPage = await cloudContext.newPage();
    watch(cloudPage, "cloud", { ignoreNetworkErrors: true });
    await cloudContext.route("**/api/**", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      const method = request.method();
      const jsonHeaders = {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
        "Access-Control-Allow-Origin": "*",
        "Access-Control-Allow-Headers": "Authorization, Content-Type",
        "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
      };
      const send = (status, body) =>
        route.fulfill({
          status,
          headers: jsonHeaders,
          body: body === undefined ? "" : JSON.stringify(body),
        });

      if (method === "OPTIONS") return send(204, undefined);
      if (url.pathname === "/api/auth/login" && method === "POST") {
        cloud.calls.login += 1;
        const body = request.postDataJSON() || {};
        if (body.username !== "migrator" || body.password !== "Passw0rd!test")
          return send(401, { error: "用户名或密码不正确" });
        return send(200, {
          token: "mock-token",
          expiresAt: new Date(Date.now() + 3600 * 1000).toISOString(),
          user: { username: "migrator", displayName: "迁移读者" },
        });
      }
      if (url.pathname === "/api/auth/logout" && method === "POST") return send(204, undefined);
      if (!(request.headers().authorization || "").includes("Bearer mock-token"))
        return send(401, { error: "登录已过期" });
      if (url.pathname === "/api/books" && method === "GET") {
        cloud.calls.list += 1;
        return send(200, cloud.books);
      }
      if (url.pathname === "/api/books" && method === "POST") {
        cloud.calls.create += 1;
        const body = request.postDataJSON() || {};
        if (cloud.failCreateTitle && body.title === cloud.failCreateTitle)
          return send(500, { error: "模拟写入失败：云端暂时不可用" });
        const saved = Object.assign({ id: "cloud-" + ++cloud.seq, addedAt: Date.now() }, body);
        cloud.books.push(saved);
        return send(201, saved);
      }
      const updateMatch = url.pathname.match(/^\/api\/books\/([^/]+)$/);
      if (updateMatch && method === "PUT") {
        cloud.calls.update += 1;
        const index = cloud.books.findIndex(
          (book) => book.id === decodeURIComponent(updateMatch[1]),
        );
        if (index < 0) return send(404, { error: "云端没有这本书" });
        const body = request.postDataJSON() || {};
        cloud.books[index] = Object.assign({}, cloud.books[index], body, {
          id: cloud.books[index].id,
        });
        return send(200, cloud.books[index]);
      }
      if (updateMatch && method === "DELETE") {
        cloud.calls.delete += 1;
        const id = decodeURIComponent(updateMatch[1]);
        cloud.books = cloud.books.filter((book) => book.id !== id);
        return send(204, undefined);
      }
      return send(404, { error: "模拟 API 没有这个路由：" + method + " " + url.pathname });
    });

    // 不同源地址才会被 api.js 识别为独立 API（同源无路径的地址会被归一化为空）。
    const cloudApiBase = "http://api.yejian.test";
    const cloudUrl = baseUrl + "?api=" + encodeURIComponent(cloudApiBase);
    await cloudPage.goto(cloudUrl, { waitUntil: "load" });
    await cloudPage.locator("#api-trust-accept").click();
    await cloudPage.waitForFunction(
      () => document.getElementById("api-trust-bar").hidden && window.YejianAPI.configured,
    );
    await cloudPage.waitForFunction(() => document.querySelectorAll(".book-card").length === 8);
    const cloudLocalBefore = await rawLibrary(cloudPage);
    const cloudInitial = await readLibrary(cloudPage);
    const withoutSeedTimestamp = (list) =>
      list.map((book) => {
        const fields = exportedBookFields(book);
        delete fields.addedAt;
        return fields;
      });
    equal(
      withoutSeedTimestamp(cloudInitial),
      withoutSeedTimestamp(original),
      "登录前本机仍是原始 8 本书（除本次打开生成的示例时间戳外，字段与离线样本一致）",
    );
    await cloudPage.locator("#account-button").click();
    await cloudPage.waitForFunction(() => document.getElementById("account-dialog").open);
    await cloudPage.locator("#account-username-input").fill("migrator");
    await cloudPage.locator("#account-password-input").fill("Passw0rd!test");
    await cloudPage.locator("#account-submit").click();
    await cloudPage.waitForFunction(() => {
      const bar = document.getElementById("cloud-migration-bar");
      const title = document.getElementById("empty-title");
      return (
        bar &&
        !bar.hidden &&
        document.querySelectorAll(".book-card").length === 0 &&
        title &&
        title.textContent === "书架还是空的"
      );
    });
    ok(cloud.calls.login === 1 && cloud.calls.list >= 1, "登录走现有 API 接口并加载云端书架");
    ok(
      (await cloudPage.locator("#empty-title").textContent()) === "书架还是空的" &&
        (await cloudPage.locator("#empty-title").isVisible()),
      "云端空书架主标题保持「书架还是空的」",
    );
    ok(
      (await cloudPage.locator("#toast").textContent()).includes("本机 8 本书"),
      "登录成功后以轻提示告知可导入本机 8 本书",
    );
    ok(
      (await cloudPage.locator("#cloud-migration-bar").isVisible()) &&
        (await cloudPage.locator("#cloud-migrate-btn").textContent()) === "把本机 8 本合并到云端",
      "非阻塞迁移条可见，按钮写明「把本机 8 本合并到云端」",
    );
    ok(
      !(await cloudPage.locator("#migration-dialog").evaluate((dialog) => dialog.open)),
      "登录后不会自动弹出阻塞式迁移对话框",
    );
    equal(await rawLibrary(cloudPage), cloudLocalBefore, "登录与云端加载不改动本机 8 本书");
    equal(cloud.books.length, 0, "初始云端账号书架为空");

    await cloudPage.locator("#cloud-migrate-dismiss-btn").click();
    await cloudPage.waitForFunction(() => document.getElementById("cloud-migration-bar").hidden);
    ok(
      (await cloudPage.locator("#cloud-migration-bar").isHidden()) &&
        cloud.calls.create === 0 &&
        cloud.calls.update === 0,
      "点「暂不导入」只收起迁移条，不写云端、不清本机",
    );
    equal(await rawLibrary(cloudPage), cloudLocalBefore, "暂不导入后本机数据原样保留");

    await cloudPage.reload({ waitUntil: "load" });
    await cloudPage.waitForFunction(() => {
      const bar = document.getElementById("cloud-migration-bar");
      return bar && !bar.hidden && document.querySelectorAll(".book-card").length === 0;
    });
    ok(
      (await cloudPage.locator("#cloud-migrate-btn").textContent()) === "把本机 8 本合并到云端",
      "刷新后会话保持，迁移提示条重新可用",
    );
    await cloudPage.locator("#cloud-migrate-btn").click();
    await cloudPage.waitForFunction(() => document.getElementById("migration-dialog").open);
    ok(
      (await cloudPage.locator("#migration-title").textContent()) === "把本机 8 本书合并到云端？",
      "选择合并后打开确认对话框",
    );
    await cloudPage.locator("#confirm-migration-btn").click();
    await cloudPage.waitForFunction(() => {
      const result = document.getElementById("cloud-migration-result");
      return (
        !result.hidden &&
        result.textContent.includes("新增 8 本，更新 0 本，跳过 0 本，失败 0 本。") &&
        document.querySelectorAll(".book-card").length === 8
      );
    });
    ok(
      (await cloudPage.locator("#cloud-migration-title").textContent()) === "本机书架已合并到云端",
      "首次合并完成后迁移条显示成功标题",
    );
    ok(
      (await cloudPage.locator("#cloud-migration-result").textContent()) ===
        "新增 8 本，更新 0 本，跳过 0 本，失败 0 本。",
      "首次合并结果显示新增 8、更新 0、跳过 0、失败 0",
    );
    ok(
      cloud.calls.create === 8 &&
        cloud.calls.update === 0 &&
        cloud.calls.delete === 0 &&
        cloud.books.length === 8,
      "首次合并逐本创建 8 条云端记录，无删除请求",
    );
    const expectedPayloads = cloudInitial.map((book, index) => {
      const fields = exportedBookFields(book);
      delete fields.addedAt; // 云端由服务端生成 id 与 addedAt，客户端只提交可编辑字段。
      return Object.assign(fields, { id: "cloud-" + (index + 1) });
    });
    equal(
      cloud.books.map((book) => ({
        id: book.id,
        title: book.title,
        author: book.author,
        category: book.category,
        status: book.status,
        rating: book.rating,
        palette: book.palette,
        note: book.note,
      })),
      expectedPayloads,
      "云端 8 本书逐字段保留分类、状态、评分、笔记与配色",
    );
    equal(await rawLibrary(cloudPage), cloudLocalBefore, "合并到云端后本机 8 本书完整保留、不删除");
    ok(
      await cloudPage.locator("#cloud-migrate-btn").isHidden(),
      "成功后隐藏再次合并按钮，仅保留结果说明",
    );

    await cloudPage.reload({ waitUntil: "load" });
    await cloudPage.waitForFunction(() => {
      const bar = document.getElementById("cloud-migration-bar");
      return bar && !bar.hidden && document.querySelectorAll(".book-card").length === 8;
    });
    const createsAfterFirst = cloud.calls.create;
    await cloudPage.locator("#cloud-migrate-btn").click();
    await cloudPage.waitForFunction(() => document.getElementById("migration-dialog").open);
    await cloudPage.locator("#confirm-migration-btn").click();
    await cloudPage.waitForFunction(() => {
      const result = document.getElementById("cloud-migration-result");
      return (
        !result.hidden &&
        result.textContent.includes("新增 0 本，更新 0 本，跳过 8 本，失败 0 本。")
      );
    });
    ok(
      cloud.calls.create === createsAfterFirst &&
        cloud.calls.update === 0 &&
        cloud.calls.delete === 0 &&
        cloud.books.length === 8,
      "再次合并全部跳过：不重复创建、不更新、不删除",
    );
    ok(
      (await cloudPage.locator("#cloud-migration-result").textContent()) ===
        "新增 0 本，更新 0 本，跳过 8 本，失败 0 本。",
      "第二次合并报告新增 0、更新 0、跳过 8、失败 0",
    );
    equal(await rawLibrary(cloudPage), cloudLocalBefore, "重复合并后本机数据仍不变");

    cloud.books[0] = Object.assign({}, cloud.books[0], {
      palette: "plum",
      note: "云端旧笔记",
      status: "reading",
      rating: null,
    });
    await cloudPage.reload({ waitUntil: "load" });
    await cloudPage.waitForFunction(() => {
      const bar = document.getElementById("cloud-migration-bar");
      return bar && !bar.hidden && document.querySelectorAll(".book-card").length === 8;
    });
    const updatesBefore = cloud.calls.update;
    const createsBeforeUpdate = cloud.calls.create;
    await cloudPage.locator("#cloud-migrate-btn").click();
    await cloudPage.waitForFunction(() => document.getElementById("migration-dialog").open);
    await cloudPage.locator("#confirm-migration-btn").click();
    await cloudPage.waitForFunction(() => {
      const result = document.getElementById("cloud-migration-result");
      return (
        !result.hidden &&
        result.textContent.includes("新增 0 本，更新 1 本，跳过 7 本，失败 0 本。")
      );
    });
    const migratedFirst = cloudInitial[0];
    const cloudFirst = cloud.books[0];
    ok(
      cloudFirst.title === migratedFirst.title &&
        cloudFirst.palette === migratedFirst.palette &&
        cloudFirst.note === migratedFirst.note &&
        cloudFirst.status === migratedFirst.status &&
        cloudFirst.rating === migratedFirst.rating &&
        cloudFirst.category === migratedFirst.category &&
        cloudFirst.author === migratedFirst.author,
      "同书名同作者且字段不同：更新云端记录为本机完整内容",
    );
    ok(
      cloud.calls.update === updatesBefore + 1 &&
        cloud.calls.create === createsBeforeUpdate &&
        cloud.calls.delete === 0 &&
        cloud.books.length === 8,
      "更新路径仅发 1 次 PUT，不新增或删除其他云端书",
    );
    ok(
      (await cloudPage.locator("#cloud-migration-result").textContent()) ===
        "新增 0 本，更新 1 本，跳过 7 本，失败 0 本。",
      "更新路径报告新增 0、更新 1、跳过 7、失败 0",
    );

    /* ------------------------------------------------------------------ */
    console.log("\n[6] 云端迁移部分失败：逐项报错、本机不丢、可安全重试");
    cloud.books = [];
    cloud.failCreateTitle = "小王子";
    await cloudPage.reload({ waitUntil: "load" });
    await cloudPage.waitForFunction(() => {
      const bar = document.getElementById("cloud-migration-bar");
      return bar && !bar.hidden && document.querySelectorAll(".book-card").length === 0;
    });
    const createsBeforeFail = cloud.calls.create;
    await cloudPage.locator("#cloud-migrate-btn").click();
    await cloudPage.waitForFunction(() => document.getElementById("migration-dialog").open);
    await cloudPage.locator("#confirm-migration-btn").click();
    await cloudPage.waitForFunction(() => {
      const result = document.getElementById("cloud-migration-result");
      return !result.hidden && result.textContent.includes("失败 1 本。");
    });
    ok(
      (await cloudPage.locator("#cloud-migration-title").textContent()) ===
        "本机书架合并未全部完成",
      "部分失败时迁移条标题明确提示未全部完成",
    );
    const failureText = await cloudPage.locator("#cloud-migration-result").textContent();
    ok(
      failureText.includes("新增 7 本，更新 0 本，跳过 0 本，失败 1 本。") &&
        failureText.includes("《小王子》") &&
        failureText.includes("模拟写入失败"),
      "部分失败结果列出新增 7、失败 1，并逐项指出书名与失败原因",
    );
    ok(
      (await cloudPage.locator("#cloud-migrate-btn").textContent()) === "重试合并本机 8 本" &&
        (await cloudPage.locator("#cloud-migrate-btn").isEnabled()),
      "失败后保留可点击的「重试合并本机 8 本」按钮",
    );
    ok(
      cloud.calls.create === createsBeforeFail + 8 && cloud.books.length === 7,
      "失败项未写入但其余 7 本已保存到云端",
    );
    equal(await rawLibrary(cloudPage), cloudLocalBefore, "迁移部分失败后本机 8 本书完整保留");
    ok(
      await cloudPage.locator("#cloud-migrate-btn").isVisible(),
      "部分失败时迁移条保持可见以便重试",
    );

    cloud.failCreateTitle = "";
    await cloudPage.locator("#cloud-migrate-btn").click();
    await cloudPage.waitForFunction(() => document.getElementById("migration-dialog").open);
    await cloudPage.locator("#confirm-migration-btn").click();
    await cloudPage.waitForFunction(() => {
      const result = document.getElementById("cloud-migration-result");
      return (
        !result.hidden &&
        result.textContent.includes("跳过 7 本") &&
        result.textContent.includes("失败 0 本。")
      );
    });
    ok(
      (await cloudPage.locator("#cloud-migration-result").textContent()) ===
        "新增 1 本，更新 0 本，跳过 7 本，失败 0 本。",
      "重试只补建失败的那一本，其余 7 本识别为已存在并跳过",
    );
    ok(
      cloud.books.length === 8 &&
        (await cloudPage.locator("#cloud-migration-title").textContent()) ===
          "本机书架已合并到云端",
      "重试成功后云端补齐 8 本且标题恢复成功态",
    );
    equal(await rawLibrary(cloudPage), cloudLocalBefore, "重试完成后本机数据仍完整保留");

    /* ------------------------------------------------------------------ */
    console.log("\n[7] 云端模式导出当前云端书架、导入只写本机离线键");
    const cloudExport = await downloadFrom(cloudPage, "#export-books-btn");
    ok(
      cloudExport.payload.version === 1 && cloudExport.payload.books.length === 8,
      "云端模式导出当前云端 8 本书",
    );
    equal(
      cloudExport.payload.books.map((book) => book.id),
      cloud.books.map((book) => book.id),
      "云端导出逐本使用当前云端 id 与顺序",
    );
    ok(
      /^yejian-books-\d{8}\.json$/.test(cloudExport.suggestedFilename),
      "云端导出文件同样使用可读日期文件名",
    );

    const cloudBookCountBeforeImport = cloud.books.length;
    const localOnlyBook = Object.assign({}, cloudInitial[0], {
      note: "云端期间只改本机",
      palette: "mustard",
    });
    await importText(cloudPage, "cloud-local-only.json", JSON.stringify([localOnlyBook]));
    ok(
      (await cloudPage.locator("#import-cloud-note").isVisible()) &&
        (await cloudPage.locator("#import-cloud-note").textContent()).includes(
          "退出登录后即可看到",
        ),
      "云端模式下导入弹窗明确说明只更新本机离线书架",
    );
    await confirmImport(cloudPage);
    await cloudPage.waitForFunction(() =>
      document.getElementById("toast").textContent.includes("退出云端登录后可查看"),
    );
    const localAfterCloudImport = await readLibrary(cloudPage);
    ok(
      localAfterCloudImport.length === 8 && localAfterCloudImport[0].note === "云端期间只改本机",
      "云端模式导入更新本机 localStorage 的对应记录",
    );
    ok(
      cloud.books.length === cloudBookCountBeforeImport &&
        cloud.books[0].note === cloudInitial[0].note &&
        cloud.calls.update === updatesBefore + 1 &&
        cloud.calls.delete === 0,
      "云端模式导入不写当前云书架，云端记录与请求计数不变",
    );
    equal(
      await cloudPage.locator(".book-card").count(),
      8,
      "云端模式导入后当前界面仍显示云端 8 本，不混入本机修改",
    );

    console.log("\n[7b] 云端书架回流本机：云端独有书追加、同 id 镜像刷新、退出后仍可见");
    const cloudOnly = {
      id: "cloud-only-9",
      title: "云端独有的一本书",
      author: "云端作者",
      category: "文学",
      status: "read",
      rating: 4,
      palette: "blue",
      note: "只在云端写过",
      addedAt: Date.now(),
    };
    cloud.books.push(cloudOnly);
    await cloudPage.reload({ waitUntil: "load" });
    await cloudPage.waitForFunction(() => document.querySelectorAll(".book-card").length === 9);
    const localAfterPull = await readLibrary(cloudPage);
    ok(
      localAfterPull.length === 9 &&
        localAfterPull.some((book) => book.id === "cloud-only-9" && book.note === "只在云端写过") &&
        localAfterPull.some((book) => book.id === "seed-1" && book.note === "云端期间只改本机"),
      "云端独有的书回流到本机书架，本机已有的独立记录与批注保持原样",
    );
    cloud.books = cloud.books.map((book) =>
      book.id === "cloud-only-9"
        ? Object.assign({}, book, { status: "reading", note: "云端更新后的批注" })
        : book,
    );
    await cloudPage.reload({ waitUntil: "load" });
    await cloudPage.waitForFunction(() => document.querySelectorAll(".book-card").length === 9);
    const localAfterMirrorRefresh = await readLibrary(cloudPage);
    ok(
      localAfterMirrorRefresh.find((book) => book.id === "cloud-only-9").note ===
        "云端更新后的批注" &&
        localAfterMirrorRefresh.filter((book) => book.title === "云端独有的一本书").length === 1,
      "同 id 的云端镜像记录按云端最新状态刷新，且不产生重复",
    );
    await cloudPage.locator("#account-button").click();
    await cloudPage.waitForFunction(() => document.getElementById("account-dialog").open);
    await cloudPage.locator("#account-logout-btn").click();
    await cloudPage.waitForFunction(
      () =>
        document.documentElement.dataset.yejianMode === "offline" &&
        document.querySelectorAll(".book-card").length === 9,
    );
    const localAfterLogout = await readLibrary(cloudPage);
    ok(
      localAfterLogout.length === 9 &&
        localAfterLogout.find((book) => book.id === "cloud-only-9").note === "云端更新后的批注" &&
        localAfterLogout.find((book) => book.id === "seed-1").note === "云端期间只改本机",
      "退出登录后本机离线书架保留云端回流的新书和更新，本机独立批注不丢",
    );

    /* ------------------------------------------------------------------ */
    console.log("\n[8] 无障碍：reduced motion 关闭非必要动效，focus-visible 清晰可见");
    const reducedContext = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      locale: "zh-CN",
      colorScheme: "light",
      reducedMotion: "reduce",
      acceptDownloads: true,
    });
    const reducedPage = await reducedContext.newPage();
    watch(reducedPage, "reduced-motion");
    await reducedPage.goto(baseUrl, { waitUntil: "load" });
    await reducedPage.waitForFunction(() => document.querySelectorAll(".book-card").length === 8);
    const scrollBehavior = await reducedPage.evaluate(
      () => getComputedStyle(document.documentElement).scrollBehavior,
    );
    ok(scrollBehavior === "auto", "reduced motion 下整页滚动为 auto，不做平滑滚动");

    await reducedPage.locator(".book-card").first().hover();
    const hoverMotion = await reducedPage.evaluate(() => {
      const cover = document.querySelector(".book-card .book-cover");
      const style = getComputedStyle(cover);
      const seconds = style.transitionDuration.split(",").map((value) => parseFloat(value));
      return {
        transform: style.transform,
        durations: seconds,
        durationProperty: style.transitionDuration,
      };
    });
    ok(
      hoverMotion.transform === "none" && hoverMotion.durations.every((value) => value <= 0.001),
      "reduced motion 下悬停书封不位移且过渡时长被压缩：" + hoverMotion.durationProperty,
    );

    await reducedPage.locator("#export-books-btn").hover();
    const buttonMotion = await reducedPage.evaluate(() => {
      const style = getComputedStyle(document.getElementById("export-books-btn"));
      return { transform: style.transform, duration: style.transitionDuration };
    });
    ok(
      buttonMotion.transform === "none" &&
        buttonMotion.duration.split(",").every((value) => parseFloat(value) <= 0.001),
      "reduced motion 下工具按钮悬停不位移且过渡被关闭",
    );

    await reducedPage.locator("#add-book-btn").click();
    await reducedPage.waitForFunction(() => document.getElementById("book-dialog").open);
    const dialogMotion = await reducedPage.evaluate(() => {
      const style = getComputedStyle(document.getElementById("book-dialog"));
      return {
        animationDuration: style.animationDuration,
        transitionDuration: style.transitionDuration,
      };
    });
    ok(
      dialogMotion.animationDuration.split(",").every((value) => parseFloat(value) <= 0.001) &&
        dialogMotion.transitionDuration.split(",").every((value) => parseFloat(value) <= 0.001),
      "reduced motion 下对话框打开动画被压缩",
    );
    await reducedPage.locator("#close-book-dialog").click();
    await reducedPage.waitForFunction(() => !document.getElementById("book-dialog").open);

    const toastsBefore = await reducedPage.evaluate(
      () => getComputedStyle(document.getElementById("toast")).animationDuration,
    );
    const toastDownload = downloadFrom(reducedPage, "#export-books-btn");
    await reducedPage.waitForFunction(() =>
      document.getElementById("toast").classList.contains("is-visible"),
    );
    const toastMotion = await reducedPage.evaluate(() => {
      const style = getComputedStyle(document.getElementById("toast"));
      return {
        animationDuration: style.animationDuration,
        transitionDuration: style.transitionDuration,
      };
    });
    ok(
      toastMotion.animationDuration.split(",").every((value) => parseFloat(value) <= 0.001) &&
        toastMotion.transitionDuration.split(",").every((value) => parseFloat(value) <= 0.001),
      "reduced motion 下 toast 进出场动画被压缩（隐藏时 " + toastsBefore + "）",
    );
    await toastDownload;

    await reducedPage.locator("#export-books-btn").focus();
    await reducedPage.keyboard.press("Tab");
    await reducedPage.keyboard.press("Shift+Tab");
    const focusInfo = await reducedPage.evaluate(() => {
      const element = document.activeElement;
      const style = getComputedStyle(element);
      return {
        id: element.id,
        focusVisible: element.matches(":focus-visible"),
        outlineStyle: style.outlineStyle,
        outlineWidth: parseFloat(style.outlineWidth),
        outlineOffset: parseFloat(style.outlineOffset),
        outlineColor: style.outlineColor,
      };
    });
    ok(
      focusInfo.id === "export-books-btn" && focusInfo.focusVisible,
      "键盘 Tab/Shift+Tab 聚焦导出按钮并命中 :focus-visible",
    );
    ok(
      focusInfo.outlineStyle !== "none" &&
        focusInfo.outlineWidth >= 2 &&
        focusInfo.outlineOffset >= 1 &&
        focusInfo.outlineColor !== "rgba(0, 0, 0, 0)",
      "新增工具按钮获得清晰可见的 outline（宽 " +
        focusInfo.outlineWidth +
        "px，偏移 " +
        focusInfo.outlineOffset +
        "px）",
    );

    await importText(reducedPage, "focus-sample.json", JSON.stringify([base]));
    // 用真实的 Tab 键进入单选组：部分内核不把脚本 focus() 视为键盘焦点，原生 Tab 才能触发 :focus-visible。
    for (let tab = 0; tab < 8; tab += 1) {
      const onRadio = await reducedPage.evaluate(
        () => document.activeElement && document.activeElement.name === "import-mode",
      );
      if (onRadio) break;
      await reducedPage.keyboard.press("Tab");
    }
    await reducedPage.waitForFunction(
      () => document.activeElement && document.activeElement.name === "import-mode",
    );
    await reducedPage.keyboard.press("ArrowDown");
    const radioFocus = await reducedPage.evaluate(() => {
      const input = document.querySelector('#import-dialog input[name="import-mode"]:focus');
      if (!input) return null;
      const label = input.closest(".import-choice");
      const style = getComputedStyle(label);
      return {
        value: input.value,
        selected: input.checked,
        visible: elementVisible(label),
        outlineStyle: style.outlineStyle,
        outlineWidth: parseFloat(style.outlineWidth),
        outlineColor: style.outlineColor,
      };
      function elementVisible(element) {
        const rect = element.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      }
    });
    ok(
      radioFocus && radioFocus.value === "replace" && radioFocus.selected,
      "导入选项可用方向键切换焦点与选择",
    );
    if (browserName() === "webkit") {
      console.log(
        "  - WebKit 跳过：Playwright WebKit 的键盘导航不会让原生单选项匹配 :focus-visible（实测 matches(':focus-visible') 为 false），该轮廓由 Chromium 断言覆盖",
      );
    } else {
      ok(
        radioFocus &&
          radioFocus.outlineStyle !== "none" &&
          radioFocus.outlineWidth >= 2 &&
          radioFocus.outlineColor !== "rgba(0, 0, 0, 0)",
        "导入方式单选项外层也有清晰 focus-visible 轮廓",
      );
    }
    await closeImport(reducedPage);

    /* ------------------------------------------------------------------ */
    console.log("\n[9] 阅读器字号：只改排版、CFI 与进度不丢、刷新后偏好保留、手机可用");
    const fontContext = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      locale: "zh-CN",
      colorScheme: "light",
    });
    const fontPage = await fontContext.newPage();
    watch(fontPage, "reader-font");
    await fontPage.goto(baseUrl, { waitUntil: "networkidle" });
    await fontPage.locator('[data-workspace-tab="reading-room"]').click();
    await fontPage.waitForFunction(() => document.querySelectorAll(".ebook-item").length === 3);
    await fontPage.locator('button[data-open-ebook="alice"]').click();
    await waitForReaderReady(fontPage);

    ok(
      (await fontPage.locator("#reader-font-label").textContent()) === "中" &&
        (await fontPage.locator("#reader-font-smaller").isEnabled()) &&
        (await fontPage.locator("#reader-font-larger").isEnabled()),
      "默认字号为「中」，A− 与 A+ 均可用",
    );
    await fontPage.locator("#reader-next-btn").click();
    await fontPage.waitForTimeout(500);
    await fontPage.locator("#reader-next-btn").click();
    await fontPage.waitForFunction(() => {
      const raw = JSON.parse(localStorage.getItem("yejian-reader-progress-v1") || "{}");
      return (
        raw.alice &&
        typeof raw.alice.location === "string" &&
        raw.alice.location.startsWith("epubcfi(") &&
        raw.alice.percentage > 0
      );
    });
    await fontPage.waitForFunction(
      () => document.getElementById("reader-sync-state").textContent === "已保存到本机",
    );
    const beforeFont = await readProgress(fontPage);
    const beforePercent = parseFloat(await fontPage.locator("#reader-percent").textContent());
    ok(
      beforeFont.location.length > 0 && beforeFont.percentage > 0 && beforePercent > 0,
      "翻页后已有有效 CFI、百分比与本机进度",
    );
    const mediumSize = await readerBodyFontSize(fontPage);
    ok(
      Number.isFinite(mediumSize) && mediumSize > 0,
      "读取到 EPUB iframe 正文的默认字号：" + mediumSize + "px",
    );

    await fontPage.locator("#reader-font-larger").click();
    await fontPage.waitForFunction(
      ({ key }) =>
        localStorage.getItem(key) === "large" &&
        document.getElementById("reader-font-label").textContent === "大",
      { key: FONT_KEY },
    );
    await fontPage.waitForTimeout(600);
    const largeSize = await readerBodyFontSize(fontPage);
    ok(
      largeSize > mediumSize,
      "点击 A+ 后 EPUB iframe 正文实际变大：" + mediumSize + "px → " + largeSize + "px",
    );
    ok(
      (await fontPage.locator("#reader-font-larger").isDisabled()) &&
        (await fontPage.locator("#reader-font-smaller").isEnabled()),
      "到「大」后 A+ 禁用，A− 可用",
    );
    ok(
      (await fontPage.evaluate(() => document.getElementById("reader-shell").dataset.fontSize)) ===
        "large",
      "阅读器外壳标记同步为 large",
    );
    const afterLarge = await checkProgressKept(fontPage, beforeFont, beforePercent, "调大到「大」");

    await fontPage.locator("#reader-font-smaller").click();
    await fontPage.waitForFunction(
      () => document.getElementById("reader-font-label").textContent === "中",
    );
    await fontPage.waitForTimeout(400);
    const backToMediumSize = await readerBodyFontSize(fontPage);
    ok(
      Math.abs(backToMediumSize - mediumSize) < 0.2,
      "A− 回到「中」后正文字号恢复默认：" + backToMediumSize + "px",
    );
    await fontPage.locator("#reader-font-smaller").click();
    await fontPage.waitForFunction(
      ({ key }) =>
        localStorage.getItem(key) === "small" &&
        document.getElementById("reader-font-label").textContent === "小",
      { key: FONT_KEY },
    );
    await fontPage.waitForTimeout(600);
    const smallSize = await readerBodyFontSize(fontPage);
    ok(
      smallSize < mediumSize,
      "再点 A− 到「小」后正文字号实际变小：" + mediumSize + "px → " + smallSize + "px",
    );
    ok(
      (await fontPage.locator("#reader-font-smaller").isDisabled()) &&
        (await fontPage.locator("#reader-font-larger").isEnabled()),
      "到「小」后 A− 禁用，A+ 可用",
    );
    const afterSmall = await checkProgressKept(fontPage, beforeFont, beforePercent, "调小到「小」");
    ok(
      afterSmall.location === afterLarge.location || afterSmall.percentage > 0,
      "两次字号切换后仍停留在同一处阅读位置，未从卷首重开",
    );

    await fontPage.reload({ waitUntil: "networkidle" });
    ok(
      (await fontPage.evaluate((key) => localStorage.getItem(key), FONT_KEY)) === "small",
      "刷新页面后仍保存字号偏好 small",
    );
    await fontPage.locator('[data-workspace-tab="reading-room"]').click();
    await fontPage.waitForFunction(() => document.querySelectorAll(".ebook-item").length === 3);
    await fontPage.locator('button[data-open-ebook="alice"]').click();
    await waitForReaderReady(fontPage);
    try {
      await fontPage.waitForFunction(() => {
        const raw = JSON.parse(localStorage.getItem("yejian-reader-progress-v1") || "{}");
        return raw.alice && raw.alice.percentage > 0;
      });
    } catch (error) {
      console.log(
        "重开阅读器进度状态：" +
          JSON.stringify(
            await fontPage.evaluate(() => ({
              saved: JSON.parse(localStorage.getItem("yejian-reader-progress-v1") || "{}"),
              uiPercent: document.getElementById("reader-percent")?.textContent,
              chapter: document.getElementById("reader-chapter-label")?.textContent,
              loadingHidden: document.getElementById("reader-loading")?.hidden,
              sync: document.getElementById("reader-sync-state")?.textContent,
            })),
          ),
      );
      throw error;
    }
    ok(
      (await fontPage.locator("#reader-font-label").textContent()) === "小" &&
        (await fontPage.locator("#reader-font-smaller").isDisabled()) &&
        (await fontPage.locator("#reader-font-larger").isEnabled()),
      "重新打开阅读器后字号按钮与标签恢复「小」",
    );
    const reopenedSize = await readerBodyFontSize(fontPage);
    ok(
      Math.abs(reopenedSize - smallSize) < 0.2,
      "重新打开 EPUB 后 iframe 正文直接使用保存的小字号：" + reopenedSize + "px",
    );
    await fontPage.waitForFunction(
      (expected) =>
        Math.abs(parseFloat(document.getElementById("reader-percent").textContent) - expected) <=
        0.25,
      afterSmall.percentage,
      { timeout: 10000 },
    );
    const reopenedPercent = parseFloat(await fontPage.locator("#reader-percent").textContent());
    ok(
      Math.abs(reopenedPercent - afterSmall.percentage) <= 0.25,
      "字号偏好保留的同时续读到上次进度（" +
        afterSmall.percentage +
        "% → " +
        reopenedPercent +
        "%）",
    );
    const reopenedProgress = await readProgress(fontPage);
    ok(
      reopenedProgress.location.startsWith("epubcfi(") &&
        Math.abs(reopenedProgress.percentage - afterSmall.percentage) <= 0.25,
      "刷新后续读的 CFI 与保存进度一致",
    );
    await fontPage.locator("#reader-back-btn").click();
    await fontPage.waitForFunction(() => document.getElementById("reader-shell").hidden);

    const mobileContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      locale: "zh-CN",
      colorScheme: "light",
    });
    const mobilePage = await mobileContext.newPage();
    watch(mobilePage, "reader-font-mobile");
    await mobilePage.goto(baseUrl, { waitUntil: "networkidle" });
    await mobilePage.locator('[data-workspace-tab="reading-room"]').click();
    await mobilePage.waitForFunction(() => document.querySelectorAll(".ebook-item").length === 3);
    await mobilePage.locator('button[data-open-ebook="alice"]').click();
    await waitForReaderReady(mobilePage);
    const mobileBox = await mobilePage.evaluate(() => {
      const group = document.querySelector(".reader-font-controls").getBoundingClientRect();
      const smaller = document.getElementById("reader-font-smaller").getBoundingClientRect();
      const larger = document.getElementById("reader-font-larger").getBoundingClientRect();
      return {
        innerWidth: innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        group: { left: group.left, right: group.right, top: group.top, bottom: group.bottom },
        smaller: {
          left: smaller.left,
          right: smaller.right,
          width: smaller.width,
          height: smaller.height,
        },
        larger: {
          left: larger.left,
          right: larger.right,
          width: larger.width,
          height: larger.height,
        },
      };
    });
    ok(
      mobileBox.scrollWidth <= mobileBox.innerWidth &&
        mobileBox.group.left >= 0 &&
        mobileBox.group.right <= mobileBox.innerWidth &&
        mobileBox.smaller.left >= 0 &&
        mobileBox.smaller.right <= mobileBox.innerWidth &&
        mobileBox.larger.left >= 0 &&
        mobileBox.larger.right <= mobileBox.innerWidth,
      "390px 手机上字号控件完整位于视口内且无横向滚动",
    );
    ok(
      mobileBox.smaller.width >= 28 &&
        mobileBox.smaller.height >= 28 &&
        mobileBox.larger.width >= 28 &&
        mobileBox.larger.height >= 28,
      "手机端 A−/A+ 点击区域保持可用尺寸",
    );
    await mobilePage.locator("#reader-font-smaller").click();
    await mobilePage.waitForFunction(
      () => document.getElementById("reader-font-label").textContent === "小",
    );
    await mobilePage.locator("#reader-font-larger").click();
    await mobilePage.waitForFunction(
      () => document.getElementById("reader-font-label").textContent === "中",
    );
    ok(
      (await mobilePage.evaluate((key) => localStorage.getItem(key), FONT_KEY)) === "medium",
      "手机端点 A− 到「小」、再点 A+ 回到「中」并保存偏好",
    );

    /* ------------------------------------------------------------------ */
    console.log("\n[10] 运行期错误汇总");
    ok(
      runtimeErrors.length === 0,
      "全流程没有 JS 报错或意外 console.error/失败请求" +
        (runtimeErrors.length ? "：" + JSON.stringify(runtimeErrors) : ""),
    );
    if (blockedSandboxScripts > 0) {
      console.log(
        "  ✓ 浏览器拦截了书页沙箱内 " + blockedSandboxScripts + " 条脚本执行提示，未计入应用错误",
      );
    }
    console.log("\n新增功能验收通过：共 " + checks + " 项断言。");
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
}

async function readProgress(page) {
  return page.evaluate(
    () => JSON.parse(localStorage.getItem("yejian-reader-progress-v1") || "{}").alice,
  );
}

async function readerBodyFontSize(page) {
  return page
    .evaluate(() => {
      const frames = Array.from(document.querySelectorAll("#epub-viewer iframe"));
      for (const frame of frames) {
        try {
          const doc = frame.contentDocument;
          if (!doc || !doc.body) continue;
          const text = (doc.body.textContent || "").trim();
          const rect = frame.getBoundingClientRect();
          if (text.length < 10 || rect.width <= 0 || rect.height <= 0) continue;
          const bodySize = parseFloat(getComputedStyle(doc.body).fontSize);
          const paragraph = doc.querySelector("p");
          const paragraphSize = paragraph
            ? parseFloat(getComputedStyle(paragraph).fontSize)
            : bodySize;
          if (Number.isFinite(bodySize) && bodySize > 0)
            return { body: bodySize, paragraph: paragraphSize };
        } catch (error) {
          // 尝试下一个可见正文 iframe。
        }
      }
      return null;
    })
    .then((sizes) => (sizes ? sizes.body : NaN));
}

async function waitForReaderReady(page) {
  await page.waitForFunction(
    () => {
      const label = document.getElementById("reader-chapter-label");
      const loading = document.getElementById("reader-loading");
      return (
        document.getElementById("reader-shell").hidden === false &&
        label.textContent.trim().length > 0 &&
        loading.hidden
      );
    },
    null,
    { timeout: 20000 },
  );
  await page.waitForTimeout(400);
}

async function checkProgressKept(page, before, beforePercent, label) {
  const progress = await readProgress(page);
  const percent = parseFloat(await page.locator("#reader-percent").textContent());
  ok(
    typeof progress.location === "string" &&
      progress.location.startsWith("epubcfi(") &&
      percent > 0,
    label + "后仍保存有效 CFI 与正数阅读百分比（" + percent + "%）",
  );
  ok(
    Math.abs(progress.percentage - before.percentage) <= 12 &&
      Math.abs(percent - beforePercent) <= 12,
    label + "后进度保持在原位置附近，没有重置到 0%（" + beforePercent + "% → " + percent + "%）",
  );
  ok(
    (await page.locator("#reader-loading").isHidden()) &&
      (await page.locator("#reader-error").isHidden()),
    label + "后 EPUB 仍正常显示，没有错误覆盖层",
  );
  ok(
    (await page.locator("#reader-chapter-label").textContent()).trim().length > 0,
    label + "后章节标题仍然可读",
  );
  return progress;
}

main().catch((error) => {
  console.error("\n验收失败：" + (error && error.stack ? error.stack : error));
  process.exitCode = 1;
});
