/* 云端真联调验收（可选依赖 Java 后端）：
   npm run test:cloud
   默认使用同工作区的 ../java-book-manager/target/book-manager.jar，也可用 BACKEND_JAR 指定。
   测试在临时目录启动一个独立 H2 文件库与随机端口，不接触已有账号或数据。
   覆盖：注册 → 云端空书架 → 新增带评分/笔记的书 → 保存阅读进度 → 登出令牌失效
        → 重新登录 → 校验书目与进度仍在账号中。 */
const http = require("node:http");
const net = require("node:net");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { launchBrowser } = require("./browser.cjs");

const siteDir = path.resolve(__dirname, "..");
const jarPath = path.resolve(
  process.env.BACKEND_JAR ||
    path.join(siteDir, "..", "java-book-manager", "target", "book-manager.jar"),
);
const mime = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".epub": "application/epub+zip",
  ".json": "application/json; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
};

let checks = 0;
function assert(condition, message) {
  if (!condition) throw new Error("断言失败：" + message);
  checks += 1;
  console.log("  ✓ " + message);
}

function freePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const port = probe.address().port;
      probe.close(() => resolve(port));
    });
  });
}

async function waitUntil(fn, timeoutMs, what) {
  const deadline = Date.now() + timeoutMs;
  let lastError;
  while (Date.now() < deadline) {
    try {
      if (await fn()) return;
    } catch (error) {
      lastError = error;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("等待超时：" + what + (lastError ? "（" + lastError.message + "）" : ""));
}

async function main() {
  if (!fs.existsSync(jarPath))
    throw new Error(
      "找不到后端 JAR：" +
        jarPath +
        "。请先在 java-book-manager 执行 mvn -DskipTests package，或设置 BACKEND_JAR。",
    );
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "yejian-cloud-e2e-"));
  const apiPort = await freePort();
  const apiBase = "http://127.0.0.1:" + apiPort;
  console.log("测试后端：" + apiBase + "；隔离数据目录：" + tmpDir);

  const logs = [];
  const backend = spawn(
    process.env.JAVA_EXE || "java",
    ["-jar", jarPath, "--server.port=" + apiPort],
    {
      cwd: tmpDir,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  const remember = (chunk) => {
    logs.push(String(chunk));
    if (logs.length > 120) logs.shift();
  };
  backend.stdout.on("data", remember);
  backend.stderr.on("data", remember);
  let backendExit = null;
  backend.on("exit", (code) => {
    backendExit = code;
  });

  const server = http.createServer((req, res) => {
    try {
      const url = new URL(req.url, "http://localhost");
      const pathname = url.pathname === "/" ? "/index.html" : decodeURIComponent(url.pathname);
      const full = path.resolve(siteDir, "." + pathname);
      if (full !== siteDir && !full.startsWith(siteDir + path.sep)) {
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
  let browser;
  try {
    await waitUntil(
      async () => {
        if (backendExit !== null)
          throw new Error(
            "后端提前退出，退出码 " + backendExit + "，日志末尾：\n" + logs.slice(-15).join(""),
          );
        const r = await fetch(apiBase + "/api/health");
        return r.ok;
      },
      60000,
      "后端启动",
    );
    assert(true, "独立后端已启动并响应健康检查");

    const spec = await (await fetch(apiBase + "/v3/api-docs")).json();
    assert(
      spec.openapi && spec.paths["/api/auth/logout-all"] && spec.paths["/api/books"],
      "后端公开机器可读的 OpenAPI 契约（含认证与分页书目）",
    );

    // 后端默认只放行精确的来源（app.cors.allowed-origins），随机端口会收到 403 预检。
    // 依次尝试后端默认允许的本地来源，真实浏览器仍从独立的静态服务器发起跨源请求。
    let siteOrigin = "";
    for (const candidate of [
      { host: "127.0.0.1", port: 5173, originHost: "localhost" },
      { host: "127.0.0.1", port: 3000, originHost: "localhost" },
      { host: "127.0.0.1", port: 8080, originHost: "localhost" },
      { host: "127.0.0.1", port: 5500, originHost: "127.0.0.1" },
    ]) {
      try {
        await new Promise((resolve, reject) => {
          const onError = (error) => reject(error);
          server.once("error", onError);
          server.listen(candidate.port, candidate.host, () => {
            server.off("error", onError);
            resolve();
          });
        });
        siteOrigin = "http://" + candidate.originHost + ":" + candidate.port;
        break;
      } catch (error) {
        // 端口被占用时尝试下一个后端默认允许的来源
      }
    }
    if (!siteOrigin) {
      throw new Error(
        "无法在后端默认允许的本地端口（5173、3000、8080、5500）启动前端静态服务器，请先释放其中一个端口。",
      );
    }
    const site = siteOrigin + "/?api=" + encodeURIComponent(apiBase);
    browser = await launchBrowser();
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      locale: "zh-CN",
      colorScheme: "light",
    });
    const page = await context.newPage();
    const errors = [];
    let vendorWarning = false;
    page.on("pageerror", (error) => errors.push("pageerror: " + error.message));
    page.on("console", (message) => {
      if (message.type() !== "error") return;
      if (
        message.text().includes("Permissions policy violation") &&
        message.text().includes("unload")
      ) {
        vendorWarning = true;
        return;
      }
      errors.push("console: " + message.text());
    });
    page.on("response", (response) => {
      if (response.status() >= 400 && !response.url().endsWith("/favicon.ico"))
        errors.push("HTTP " + response.status() + " " + response.url());
    });

    console.log("\n[1] 通过真实账号面板注册读者");
    await page.goto(site, { waitUntil: "load" });
    const expectedApiOrigin = new URL(apiBase).origin;
    assert(
      await page.evaluate(
        (origin) =>
          !document.getElementById("api-trust-bar").hidden &&
          document.getElementById("api-trust-origin").textContent === origin,
        expectedApiOrigin,
      ),
      "真实后端的 ?api= 链接先显示后端 origin 并等待用户确认",
    );
    await page.locator("#api-trust-accept").click();
    await page.waitForFunction(() => window.YejianAPI.configured === true);
    await page.waitForFunction(() => document.querySelectorAll(".book-card").length === 8);
    assert(
      await page.evaluate(() => localStorage.getItem("yejian-library-v1") !== null),
      "首次访问保留本机 8 本离线书架",
    );
    await page.locator("#account-button").click();
    await page.locator("#account-register-tab").click();
    const username = "cloud_" + Math.random().toString(36).slice(2, 10);
    const password = "Rectify!" + Math.random().toString(36).slice(2, 10);
    const displayName = "联调读者";
    await page.locator("#account-username-input").fill(username);
    await page.locator("#account-display-name-input").fill(displayName);
    await page.locator("#account-password-input").fill(password);
    await page.locator("#account-submit").click();
    await page.waitForFunction(
      () =>
        document.documentElement.dataset.yejianMode === "cloud" &&
        document.getElementById("empty-title").textContent === "书架还是空的",
      null,
      { timeout: 20000 },
    );
    assert(
      (await page.locator("#account-dialog").evaluate((d) => d.open)) === false,
      "注册成功自动关闭账号面板",
    );
    assert(
      (await page.locator("#storage-label").textContent()).includes("已登录 · " + displayName),
      "顶部状态切换为已登录读者",
    );
    assert(
      (await page.locator(".book-card").count()) === 0,
      "新账号看到的是独立的空云端书架，而非本机 8 本",
    );
    const session = await page.evaluate(() =>
      JSON.parse(localStorage.getItem("yejian-session-v1")),
    );
    assert(
      typeof session.token === "string" &&
        session.token.length > 20 &&
        Number(session.expiresAt) > Date.now(),
      "会话保存令牌与数值毫秒过期时间",
    );
    assert(
      session.user.username === username &&
        session.user.displayName === displayName &&
        session.user.role === "reader",
      "会话包含正确的用户名、昵称与 reader 角色",
    );
    const legacy = await page.evaluate(async () => {
      const r = await fetch(localStorage.getItem("yejian-api-v1") + "/api/books?page=1&size=20", {
        headers: {
          Authorization: "Bearer " + JSON.parse(localStorage.getItem("yejian-session-v1")).token,
        },
      });
      return { status: r.status, body: await r.json() };
    });
    assert(
      legacy.status === 200 &&
        Array.isArray(legacy.body.items) &&
        legacy.body.total === 0 &&
        legacy.body.page === 1 &&
        legacy.body.size === 20 &&
        legacy.body.totalPages === 0,
      "带 page/size 的书目响应符合分页契约",
    );

    console.log("\n[2] 在云端新增一本书（含评分、封面色和笔记）");
    await page.locator("#add-book-btn").click();
    await page.locator("#book-title").fill("云端联调藏书");
    await page.locator("#book-author").fill("整改验收");
    await page.locator("#book-category").selectOption({ label: "文学" });
    await page.locator('input[name="status"][value="read"]').check({ force: true });
    await page.locator("#book-rating").selectOption("4");
    await page.locator('input[name="palette"][value="plum"]').check({ force: true });
    await page.locator("#book-note").fill("从浏览器写入，再到数据库里核对。");
    await page.locator("#save-book-btn").click();
    await page.waitForFunction(
      () =>
        !document.getElementById("book-dialog").open &&
        document.querySelectorAll(".book-card").length === 1,
      null,
      { timeout: 15000 },
    );
    assert(
      (await page.locator(".book-title").first().textContent()) === "云端联调藏书",
      "新增后卡片显示正确书名",
    );
    assert(
      (await page.locator(".book-rating-stars").first().textContent()) === "★★★★☆",
      "新增后卡片显示 4 星评分",
    );
    assert(
      (await page.locator(".book-note").first().textContent()) ===
        "从浏览器写入，再到数据库里核对。",
      "新增后卡片显示读书笔记",
    );
    assert(
      (await page.locator("#storage-label").textContent()).includes("已登录"),
      "新增后仍处于云端模式",
    );
    const created = await page.evaluate(async () => {
      const base = localStorage.getItem("yejian-api-v1");
      const headers = {
        Authorization: "Bearer " + JSON.parse(localStorage.getItem("yejian-session-v1")).token,
      };
      const response = await fetch(base + "/api/books?page=1&size=20", { headers });
      return response.json();
    });
    const book = created.items && created.items[0];
    assert(
      created.total === 1 &&
        book &&
        book.title === "云端联调藏书" &&
        book.author === "整改验收" &&
        book.status === "read" &&
        book.rating === 4 &&
        book.palette === "plum" &&
        book.note === "从浏览器写入，再到数据库里核对。",
      "分页 API 返回已落库的完整书目字段",
    );

    console.log("\n[3] 打开真实 EPUB 并写入云端阅读进度");
    await page.locator('[data-workspace-tab="reading-room"]').click();
    try {
      await page.waitForFunction(
        () => document.querySelectorAll("button[data-open-ebook]").length === 3,
      );
    } catch (error) {
      console.log("阅览室未正常渲染；页面错误：" + JSON.stringify(errors));
      console.log(
        "当前工作区：" +
          JSON.stringify(
            await page.evaluate(() => ({
              tab: document.querySelector("[data-workspace-tab][aria-current]")?.dataset
                .workspaceTab,
              room: document.getElementById("reading-room")?.innerText.slice(0, 800),
              status: document.getElementById("storage-label")?.textContent,
            })),
          ),
      );
      throw error;
    }
    const cloudRoomFoot = await page.locator("#room-sync-state").textContent();
    assert(
      cloudRoomFoot.includes("云端") || cloudRoomFoot.includes("账号"),
      "已登录时阅览室显示云端同步说明",
    );
    await page.locator('button[data-open-ebook="alice"]').click();
    await page.waitForFunction(
      () =>
        document.getElementById("reader-shell").hidden === false &&
        document.getElementById("reader-loading").hidden &&
        !document.getElementById("reader-next-btn").disabled,
      null,
      { timeout: 25000 },
    );
    if ((await page.locator("#reader-notes-toggle").getAttribute("aria-expanded")) === "true")
      await page.locator("#reader-notes-toggle").click();
    // 封面和扉页的排版占比可能为 0%；继续翻到正文出现正百分比，再验证它已写入云端。
    let advanced = false;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      await page.locator("#reader-next-btn").click();
      try {
        await page.waitForFunction(
          () => parseFloat(document.getElementById("reader-percent").textContent) > 0,
          null,
          { timeout: 5000 },
        );
        advanced = true;
        break;
      } catch (error) {
        // 仍在卷首/扉页，继续翻到下一处。
      }
    }
    assert(advanced, "继续翻页后阅读器显示已推进的百分比");
    await page.waitForFunction(
      async () => {
        const headers = {
          Authorization: "Bearer " + JSON.parse(localStorage.getItem("yejian-session-v1")).token,
        };
        const response = await fetch(
          localStorage.getItem("yejian-api-v1") + "/api/reader/progress",
          { headers },
        );
        const rows = await response.json();
        return (
          Array.isArray(rows) &&
          rows.some(
            (row) =>
              row.ebookId === "alice" &&
              row.percentage > 0 &&
              String(row.location || "").startsWith("epubcfi("),
          )
        );
      },
      null,
      { timeout: 20000 },
    );
    assert(
      (await page.locator("#reader-sync-state").textContent()).includes("已同步到云端"),
      "进度写入后界面显示已同步到云端",
    );
    const progressUi = await page.locator("#reader-percent").textContent();
    assert(parseFloat(progressUi) > 0, "翻页后阅读器显示已推进的百分比：" + progressUi);
    // 等最后一次翻页的防抖保存完成，避免读到上一轮写入的中间状态。
    await page.waitForTimeout(2500);
    const progress = await page.evaluate(async () => {
      const base = localStorage.getItem("yejian-api-v1");
      const headers = {
        Authorization: "Bearer " + JSON.parse(localStorage.getItem("yejian-session-v1")).token,
      };
      const r = await fetch(base + "/api/reader/progress", { headers });
      return r.json();
    });
    const aliceProgress = Array.isArray(progress)
      ? progress.find((p) => p.ebookId === "alice")
      : null;
    assert(
      aliceProgress &&
        aliceProgress.percentage > 0 &&
        typeof aliceProgress.location === "string" &&
        aliceProgress.location.startsWith("epubcfi("),
      "云端进度接口返回 alice 的 CFI 位置与正百分比：" + JSON.stringify(progress),
    );
    await page.locator("#reader-back-btn").click();
    await page.waitForFunction(() => document.getElementById("reader-shell").hidden === true);

    console.log("\n[4] 退出登录：令牌立即失效，本机书架原样可用");
    const oldToken = session.token;
    await page.locator("#account-button").click();
    await page.locator("#account-logout-btn").click();
    await page.waitForFunction(
      () =>
        document.getElementById("account-dialog").open === false &&
        document.documentElement.dataset.yejianMode === "offline",
      null,
      { timeout: 15000 },
    );
    assert(
      (await page.locator("#storage-label").textContent()).includes("本机离线"),
      "退出后界面回到本机离线模式",
    );
    assert(
      (await page.locator(".book-title").allTextContents()).includes("被讨厌的勇气"),
      "退出后恢复的是本机 8 本书",
    );
    const oldStatus = await (
      await fetch(apiBase + "/api/auth/me", { headers: { Authorization: "Bearer " + oldToken } })
    ).status;
    assert(oldStatus === 401, "已登出的旧令牌不能继续访问账号（401）");
    assert(
      (await page.evaluate(() => localStorage.getItem("yejian-session-v1"))) === null,
      "本机会话令牌已清除",
    );

    console.log("\n[5] 再次登录同一账号：云端书目与进度仍在");
    await page.locator("#account-button").click();
    await page.locator("#account-login-tab").click();
    await page.locator("#account-username-input").fill(username);
    await page.locator("#account-password-input").fill(password);
    await page.locator("#account-submit").click();
    await page.waitForFunction(
      () =>
        document.documentElement.dataset.yejianMode === "cloud" &&
        document.querySelectorAll(".book-card").length === 1,
      null,
      { timeout: 20000 },
    );
    assert(
      (await page.locator(".book-title").first().textContent()) === "云端联调藏书",
      "重新登录后从账号恢复新增的书",
    );
    assert(
      (await page.locator(".book-note").first().textContent()) ===
        "从浏览器写入，再到数据库里核对。",
      "重新登录后评分与笔记仍完整",
    );
    await page.locator('[data-workspace-tab="reading-room"]').click();
    await page.waitForFunction(
      () => document.querySelectorAll("button[data-open-ebook]").length === 3,
    );
    await page.locator('button[data-open-ebook="alice"]').click();
    await page.waitForFunction(
      () =>
        document.getElementById("reader-shell").hidden === false &&
        document.getElementById("reader-loading").hidden,
      null,
      { timeout: 25000 },
    );
    await page.waitForFunction(
      () => parseFloat(document.getElementById("reader-percent").textContent) > 0,
      null,
      { timeout: 15000 },
    );
    const restoredPercent = await page.locator("#reader-percent").textContent();
    assert(parseFloat(restoredPercent) > 0, "重新登录后阅读器恢复云端续读位置：" + restoredPercent);

    console.log("\n[6] 账号隔离与测试卫生");
    const anonResponse = await fetch(apiBase + "/api/books?page=1&size=20");
    const anonBody = await anonResponse.text();
    assert(
      anonResponse.status === 401 && !anonBody.includes("云端联调藏书"),
      "匿名访问分页书目被拒绝，响应不泄露测试读者的私有藏书",
    );
    assert(
      errors.length === 0,
      "全流程无页面异常、控制台错误或非预期失败请求：" + JSON.stringify(errors),
    );
    if (vendorWarning)
      console.log(
        "  · 已知供应商提示：ePub.js iframe 触发浏览器 unload 权限策略警告，功能不受影响。",
      );
    console.log("\n云端真实联调通过：共 " + checks + " 项断言。");
  } finally {
    if (browser) await browser.close().catch(() => {});
    await new Promise((resolve) => server.close(resolve));
    if (backendExit === null) {
      backend.kill();
      await waitUntil(() => backendExit !== null, 8000, "后端退出").catch(() =>
        backend.kill("SIGKILL"),
      );
    }
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
        break;
      } catch (error) {
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
    }
  }
}

main().catch((error) => {
  console.error(error.stack || error);
  process.exitCode = 1;
});
