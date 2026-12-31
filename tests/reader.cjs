/* 数字阅览室离线验收：真实 Chrome、本地 HTTP 服务与三本随项目分发的 EPUB。
   不依赖 Java 后端，也不需要联网。npm run test:reader 即可运行。 */
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { launchChromium } = require("./browser.cjs");

const siteDir = path.resolve(__dirname, "..");
const shotsDir = process.env.SCREENSHOT_DIR ? path.resolve(process.env.SCREENSHOT_DIR) : "";
if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });

const mime = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".epub": "application/epub+zip",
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
function assert(condition, message) {
  if (!condition) throw new Error("断言失败：" + message);
  checks += 1;
  console.log("  ✓ " + message);
}

function shot(page, name, options) {
  if (!shotsDir) return Promise.resolve();
  return page.screenshot(Object.assign({ path: path.join(shotsDir, name) }, options || {}));
}

async function waitForChapter(page) {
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
    { timeout: 15000 },
  );
}

async function main() {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = "http://127.0.0.1:" + server.address().port + "/";
  console.log("离线验收地址：" + baseUrl);
  const browser = await launchChromium();
  const runtimeErrors = [];
  const externalRequests = [];
  let vendorWarningSeen = false;

  function watch(page, label) {
    const localOrigin = new URL(baseUrl).origin;
    page.on("pageerror", (error) => runtimeErrors.push(label + " pageerror: " + error.message));
    page.on("console", (message) => {
      if (message.type() !== "error") return;
      // ePub.js 自身使用 iframe 时会触发 Chrome 的 unload 权限策略提示，不影响任何阅读行为。
      if (message.text().includes("Permissions policy violation: unload is not allowed")) {
        vendorWarningSeen = true;
        return;
      }
      runtimeErrors.push(label + " console.error: " + message.text());
    });
    page.on("response", (response) => {
      if (response.status() >= 400)
        runtimeErrors.push(label + " HTTP " + response.status() + ": " + response.url());
    });
    page.on("request", (request) => {
      const target = new URL(request.url());
      if (target.protocol.startsWith("http") && target.origin !== localOrigin)
        externalRequests.push(request.url());
    });
  }

  try {
    const desktop = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      locale: "zh-CN",
      colorScheme: "light",
    });
    const page = await desktop.newPage();
    watch(page, "desktop");

    console.log("\n[1] 从书架进入数字阅览室");
    await page.goto(baseUrl, { waitUntil: "networkidle" });
    assert(
      (await page.locator('[data-workspace-tab="reading-room"]').textContent()) === "数字阅览室",
      "顶部有数字阅览室入口",
    );
    assert(
      (await page.locator("#account-button").getAttribute("class")).includes("is-cloud") === false,
      "未配置后端时保持离线状态",
    );
    await page.locator('[data-workspace-tab="reading-room"]').click();
    await page.waitForFunction(() => document.querySelectorAll(".ebook-item").length === 3);
    assert(
      (await page.locator("#reading-room").isVisible()) &&
        (await page.locator("#shelf").isHidden()),
      "阅览室与书架是两个独立工作区",
    );
    const titles = await page.locator(".ebook-title").allTextContents();
    assert(
      JSON.stringify(titles) === JSON.stringify(["爱丽丝漫游奇境", "傲慢与偏见", "福尔摩斯冒险史"]),
      "三本公版馆藏均可点开",
    );
    const bylines = await page.locator(".ebook-byline").allTextContents();
    assert(
      bylines.some((line) => line.includes("Lewis Carroll · 12 节")) &&
        bylines.some((line) => line.includes("Jane Austen · 61 节")) &&
        bylines.some((line) => line.includes("Arthur Conan Doyle · 12 节")),
      "书目使用作品实际章数，而非 EPUB 包装文件数",
    );
    await shot(page, "reading-room-desktop.png");
    if (shotsDir)
      await page
        .locator("#reading-room")
        .screenshot({ path: path.join(shotsDir, "reading-room-desktop-full.png") });

    console.log("\n[2] 离线打开真实 EPUB：分页、目录、进度");
    await page.locator('button[data-open-ebook="alice"]').click();
    await waitForChapter(page);
    assert(
      (await page.locator("#reader-title").textContent()) === "爱丽丝漫游奇境" &&
        (await page.locator("#reader-original-title").textContent()) ===
          "Alice's Adventures in Wonderland",
      "阅读器展示中文书名与英文原题",
    );
    assert(
      (await page.locator("#reader-chapter-label").textContent()) === "卷首",
      "封面页显示友好章节名，不暴露 wrap0000 技术文件名",
    );
    assert(
      (await page.locator("#reader-error").isHidden()) &&
        (await page.locator("#reader-loading").isHidden()),
      "EPUB 在本地加载完成，没有错误覆盖层",
    );
    await page.waitForFunction(
      () => document.getElementById("reader-sync-state").textContent === "已保存到本机",
    );
    await page.waitForFunction(() => {
      const raw = JSON.parse(localStorage.getItem("yejian-reader-progress-v1") || "{}");
      return (
        raw.alice &&
        typeof raw.alice.location === "string" &&
        raw.alice.location.startsWith("epubcfi(")
      );
    });
    assert(
      (await page.locator("#reader-notes-toggle").getAttribute("aria-expanded")) === "true",
      "宽屏阅读时页边批注默认展开",
    );
    await page.locator("#reader-next-btn").click();
    await page.waitForTimeout(500);
    await page.locator("#reader-next-btn").click();
    await page.waitForFunction(() => {
      const raw = JSON.parse(localStorage.getItem("yejian-reader-progress-v1") || "{}");
      return raw.alice && raw.alice.percentage > 0 && raw.alice.location.startsWith("epubcfi(");
    });
    const firstProgress = await page.evaluate(
      () => JSON.parse(localStorage.getItem("yejian-reader-progress-v1")).alice,
    );
    assert(
      firstProgress.location.length > 0 &&
        firstProgress.percentage > 0 &&
        firstProgress.percentage < 100,
      "翻页后把 CFI 位置与 0–100 百分比存到本机",
    );
    assert(
      parseFloat(await page.locator("#reader-percent").textContent()) > 0,
      "进度条、百分比与阅读位置同步更新",
    );
    await page.waitForFunction(
      () => document.getElementById("reader-sync-state").textContent === "已保存到本机",
    );
    await shot(page, "reader-desktop.png");

    console.log("\n[3] 划词摘录、批注新增、修改与删除");
    const frame = page.frames().find((item) => item.url() === "about:srcdoc");
    assert(Boolean(frame), "正文由真实的 EPUB iframe 渲染");
    const selected = await frame.evaluate(() => {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      let node = walker.nextNode();
      while (node) {
        const parent = node.parentElement;
        if (node.textContent.trim().length >= 100 && parent && parent.getClientRects().length)
          break;
        node = walker.nextNode();
      }
      if (!node) return "";
      const range = document.createRange();
      range.setStart(node, 0);
      range.setEnd(node, 100);
      const selection = document.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      document.dispatchEvent(
        new MouseEvent("mouseup", { bubbles: true, clientX: 260, clientY: 320 }),
      );
      return selection.toString().trim();
    });
    assert(selected.length >= 80, "在英文正文中划选一句话");
    await page.waitForFunction(() => document.getElementById("selection-preview").hidden === false);
    assert(
      (await page.locator("#selection-excerpt").textContent()) === selected &&
        (await page.locator("#save-note-btn").isEnabled()),
      "选区进入批注面板，原文摘录保持一致",
    );
    await page.locator("#reader-comment").fill("读到这里，像跟着掉进了兔子洞。");
    await page.locator("#save-note-btn").click();
    await page.waitForFunction(() =>
      document.getElementById("reader-note-status").textContent.includes("摘录已保存"),
    );
    const savedNotes = await page.evaluate(() =>
      JSON.parse(localStorage.getItem("yejian-reader-notes-v1") || "[]"),
    );
    assert(
      savedNotes.length === 1 &&
        savedNotes[0].ebookId === "alice" &&
        savedNotes[0].comment === "读到这里，像跟着掉进了兔子洞。" &&
        savedNotes[0].excerpt === selected,
      "摘录原文、批注、书目与位置写入本机",
    );
    assert(
      (await page.locator("#reader-note-count").textContent()) === "1" &&
        (await page.locator(".reader-note").count()) === 1,
      "页边批注数量与列表同步更新",
    );
    await shot(page, "reader-with-note-desktop.png");
    await page.locator('[data-note-action="edit"]').click();
    await page.locator(".reader-note-edit-area").fill("兔子洞是故事的入口，也是好奇心的起点。");
    await page.locator('[data-note-action="save-edit"]').click();
    await page.waitForFunction(() =>
      JSON.parse(localStorage.getItem("yejian-reader-notes-v1") || "[]")[0].comment.includes(
        "好奇心的起点",
      ),
    );
    assert(
      (await page.locator(".reader-note-comment").textContent()).includes("好奇心的起点"),
      "编辑批注保存后重绘为最新文字",
    );
    await page.locator('[data-note-action="delete"]').click();
    await page.waitForFunction(
      () => JSON.parse(localStorage.getItem("yejian-reader-notes-v1") || "[]").length === 0,
    );
    assert(
      (await page.locator("#reader-note-count").textContent()) === "0" &&
        (await page.locator(".reader-note").count()) === 0,
      "删除摘录后本机记录与视图一起清空",
    );

    console.log("\n[4] 关闭后重新打开，续读上次位置");
    await page.locator("#reader-back-btn").click();
    await page.waitForFunction(() => document.getElementById("reader-shell").hidden);
    assert(
      ((await page.locator("body").getAttribute("class")) || "").includes("reader-open") === false,
      "返回阅览室时释放全屏阅读状态",
    );
    await page.locator('button[data-open-ebook="alice"]').click();
    await waitForChapter(page);
    await page.waitForFunction(
      (expected) =>
        Math.abs(parseFloat(document.getElementById("reader-percent").textContent) - expected) <=
        0.11,
      firstProgress.percentage,
    );
    assert(
      Math.abs(
        firstProgress.percentage - parseFloat(await page.locator("#reader-percent").textContent()),
      ) <= 0.11,
      "再次打开同一本书会恢复上次的阅读位置与百分比",
    );
    await page.locator("#reader-back-btn").click();
    await page.waitForFunction(() => document.getElementById("reader-shell").hidden);

    console.log("\n[5] 手机宽度与账号面板（只验证 UI，不发送登录请求）");
    const mobile = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      locale: "zh-CN",
      colorScheme: "light",
    });
    const phone = await mobile.newPage();
    watch(phone, "mobile");
    await phone.goto(baseUrl, { waitUntil: "networkidle" });
    assert(
      await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      "手机书架没有横向滚动",
    );
    await phone.locator('[data-workspace-tab="reading-room"]').click();
    await phone.waitForFunction(() => document.querySelectorAll(".ebook-item").length === 3);
    const mobileRoom = await phone.evaluate(() => ({
      fits: document.documentElement.scrollWidth <= window.innerWidth,
      columns: getComputedStyle(document.getElementById("ebook-grid")).gridTemplateColumns.split(
        " ",
      ).length,
    }));
    assert(mobileRoom.fits && mobileRoom.columns === 1, "手机阅览室为单列书单且无横向溢出");
    await shot(phone, "reading-room-mobile.png");
    await phone.locator('button[data-open-ebook="pride-prejudice"]').click();
    await waitForChapter(phone);
    await phone.waitForTimeout(350); // 等 220ms 的入场缩放结束后再量真实边界。
    const phoneShell = await phone.locator("#reader-shell").boundingBox();
    assert(
      phoneShell.x >= 0 &&
        phoneShell.x + phoneShell.width <= 390.5 &&
        Math.abs(phoneShell.height - 844) <= 1,
      "手机阅读器铺满视口且不越界",
    );
    assert(
      (await phone.locator("#reader-notes-toggle").getAttribute("aria-expanded")) === "false" &&
        (await phone.locator("#reader-notes-panel").isHidden()),
      "手机默认收起批注，给正文留出空间",
    );
    await shot(phone, "reader-mobile.png");
    await phone.locator("#reader-back-btn").click();
    await phone.waitForFunction(() => document.getElementById("reader-shell").hidden);

    console.log("\n[6] 可选云端入口：无后端时不发请求，只展示明确标识的演示账号");
    const cloudRequests = [];
    await phone.goto(baseUrl + "?api=http://127.0.0.1:50902", { waitUntil: "networkidle" });
    phone.on("request", (request) => {
      if (request.url().startsWith("http://127.0.0.1:50902")) cloudRequests.push(request.url());
    });
    await phone.locator("#account-button").click();
    await phone.waitForFunction(() => document.getElementById("account-dialog").open);
    const hint = await phone.locator(".account-demo-hint").textContent();
    assert(
      hint.includes("公开演示账号") && hint.includes("仅用于演示") && hint.includes("demo1234"),
      "演示凭据在面板上明确标注用途",
    );
    await phone.locator("#fill-demo-btn").click();
    assert(
      (await phone.locator("#account-username-input").inputValue()) === "demo" &&
        (await phone.locator("#account-password-input").inputValue()) === "demo1234",
      "填入按钮只预填公开演示账号，不会自动提交",
    );
    await shot(phone, "account-mobile.png");
    await phone.locator("#account-register-tab").click();
    assert(
      (await phone.locator("#display-name-field").isVisible()) &&
        (await phone.locator("#account-submit").textContent()) === "注册并同步",
      "切到注册时显示昵称输入并更新按钮文案",
    );
    await phone.locator("#account-login-tab").click();
    assert(
      (await phone.locator("#display-name-field").isHidden()) && cloudRequests.length === 0,
      "切回登录且整个面板操作没有触发网络请求",
    );
    await phone.locator("#close-account-dialog").click();
    assert(
      (await phone.evaluate(() => document.getElementById("account-dialog").open)) === false,
      "关闭按钮能收起账号对话框",
    );
    assert(externalRequests.length === 0, "全流程没有访问任何外部站点或 CDN");
    assert(
      runtimeErrors.length === 0,
      "除 ePub.js 自带的 Chrome 提示外没有页面错误、控制台错误或失败请求",
    );
    if (vendorWarningSeen)
      console.log(
        "  · 已知供应商提示：ePub.js iframe 触发 Chrome unload 权限策略警告，功能不受影响。",
      );
    console.log("\n离线阅读验收通过：共 " + checks + " 项断言。");
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((error) => {
  console.error("\n" + error.stack);
  process.exitCode = 1;
});
