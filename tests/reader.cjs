/* 数字阅览室离线验收：真实 Chrome、本地 HTTP 服务与三本随项目分发的 EPUB。
   不依赖 Java 后端，也不需要联网。npm run test:reader 即可运行。 */
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { launchBrowser, browserName } = require("./browser.cjs");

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
  const browser = await launchBrowser();
  const runtimeErrors = [];
  const externalRequests = [];
  let vendorWarningSeen = false;
  // 仅用于 S-19 行为探针：向已加沙箱的书页 iframe 注入脚本时，浏览器会打印一条“已阻止脚本执行”的提示。
  let sandboxProbeIssued = false;
  let blockedProbeReports = 0;

  function watch(page, label) {
    const localOrigin = new URL(baseUrl).origin;
    page.on("pageerror", (error) =>
      runtimeErrors.push(label + " pageerror: " + (error.stack || error.message)),
    );
    page.on("console", (message) => {
      if (message.type() !== "error") return;
      // ePub.js 自身使用 iframe 时会触发 Chrome 的 unload 权限策略提示，不影响任何阅读行为。
      if (message.text().includes("Permissions policy violation: unload is not allowed")) {
        vendorWarningSeen = true;
        return;
      }
      if (
        // WebKit 的控制台消息可能晚于探针读取才送达，因此按“探针已发出 + 有限条数”放行这条固定提示。
        sandboxProbeIssued &&
        blockedProbeReports < 6 &&
        message
          .text()
          .startsWith(
            "Blocked script execution in 'about:srcdoc' because the document's frame is sandboxed",
          )
      ) {
        blockedProbeReports += 1;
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
    const epubSandbox = await page.locator("#epub-viewer iframe").first().getAttribute("sandbox");
    assert(
      epubSandbox === "allow-same-origin",
      "内置 EPUB iframe 只保留同源渲染所需的沙箱权限，不授予脚本与弹窗（实际：" +
        epubSandbox +
        "）",
    );
    const epubFrame = page.frameLocator("#epub-viewer iframe").first();
    sandboxProbeIssued = true;
    await epubFrame.locator("body").evaluate((body) => {
      const probe = document.createElement("script");
      probe.textContent = "window.__yejianSandboxProbe = true;";
      body.appendChild(probe);
    });
    await page.waitForTimeout(120);
    const probeExecuted = await epubFrame
      .locator("body")
      .evaluate(() => window.__yejianSandboxProbe === true);
    assert(probeExecuted === false, "向书页 iframe 插入的脚本不会执行，沙箱脚本边界真实生效");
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

    const engineName = browserName();
    if (engineName === "webkit") {
      console.log(
        "\n[3] 划词摘录、批注新增、修改与删除（WebKit 跳过：自动化拖动选中正文时 WebKit 不向页面派发 selectionchange/mouseup，ePub.js 收不到选区事件；该流程由 Chromium 完整覆盖）",
      );
    } else {
      console.log("\n[3] 划词摘录、批注新增、修改与删除");
      const frame = page.frames().find((item) => item.url() === "about:srcdoc");
      assert(Boolean(frame), "正文由真实的 EPUB iframe 渲染");
      // 两种内核的字体度量不同，翻页后停留的屏也不同。向右翻页，直到当前屏真正可见一段
      // 至少 100 字符的英文正文，再用真实鼠标与键盘选中它，避免去选排版在屏幕外的隐藏栏位。
      const iframe = page.locator("#epub-viewer iframe").first();
      const findVisiblePassage = () =>
        iframe.evaluate((element) => {
          const rect = element.getBoundingClientRect();
          const visibleLeft = Math.max(0, -rect.left) + 8;
          const visibleRight = Math.min(window.innerWidth, window.innerWidth - rect.left) - 8;
          const walker = document.createTreeWalker(
            element.contentDocument.body,
            NodeFilter.SHOW_TEXT,
          );
          let node = walker.nextNode();
          while (node) {
            if (node.textContent.trim().length >= 100) {
              const range = element.contentDocument.createRange();
              range.setStart(node, 0);
              range.setEnd(node, 100);
              const lines = Array.from(range.getClientRects()).filter(
                (line) =>
                  line.width > 40 &&
                  line.left >= visibleLeft &&
                  line.right <= visibleRight &&
                  line.top >= 4 &&
                  line.bottom <= element.contentWindow.innerHeight - 4,
              );
              if (lines.length >= 2) {
                const first = lines[0];
                const last = lines[Math.min(lines.length - 1, 3)];
                return {
                  x1: rect.left + first.left + 2,
                  y1: rect.top + first.top + first.height / 2,
                  x2: rect.left + last.right - 2,
                  y2: rect.top + last.top + last.height / 2,
                };
              }
            }
            node = walker.nextNode();
          }
          return null;
        });
      let passage = null;
      for (let turn = 0; turn < 30 && !passage; turn += 1) {
        passage = await findVisiblePassage();
        if (passage) break;
        await page.locator("#reader-next-btn").click({ timeout: 5000 });
        await page.waitForTimeout(500);
      }
      assert(Boolean(passage), "翻到当前屏可见的英文正文段落");
      // 无头 Chromium 在沙箱 iframe 的正文上按住拖选会进入原生文本拖动流程，移动步骤迟迟不返回；
      // 改为“点一下落光标，再按住 Shift 点选区末尾”，仍是真实鼠标与键盘输入，选区照常触发 ePub.js 的 selected 事件。
      await page.mouse.click(passage.x1, passage.y1);
      await page.keyboard.down("Shift");
      await page.mouse.click(passage.x2, passage.y2);
      await page.keyboard.up("Shift");
      await page.waitForFunction(() => !document.getElementById("selection-preview").hidden, null, {
        timeout: 15000,
      });
      const selected = (await page.locator("#selection-excerpt").textContent()).trim();
      assert(selected.length >= 60, "在英文正文中划选一句话");
      await page.waitForFunction(
        () => document.getElementById("selection-preview").hidden === false,
      );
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
    }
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

    console.log("\n[6] 可选云端入口：?api= 先确认再启用，无后端时不发请求");
    const cloudRequests = [];
    phone.on("request", (request) => {
      if (request.url().startsWith("http://127.0.0.1:50902")) cloudRequests.push(request.url());
    });
    await phone.goto(baseUrl + "?api=http://127.0.0.1:50902", { waitUntil: "networkidle" });
    const pendingTrust = await phone.evaluate(() => ({
      barVisible: !document.getElementById("api-trust-bar").hidden,
      origin: document.getElementById("api-trust-origin").textContent,
      saved: localStorage.getItem("yejian-api-v1"),
      configured: window.YejianAPI.configured,
    }));
    assert(
      pendingTrust.barVisible &&
        pendingTrust.origin === "http://127.0.0.1:50902" &&
        pendingTrust.saved === null &&
        pendingTrust.configured === false &&
        cloudRequests.length === 0,
      "链接里的 ?api= 未经确认不生效、不写 localStorage、不发请求，并显示后端地址",
    );
    // 手机宽度下账号按钮在页头折叠，这里用脚本触发同一个点击处理器。
    await phone.evaluate(() => document.getElementById("account-button").click());
    assert(
      (await phone.evaluate(() => document.getElementById("account-dialog").open)) === false,
      "待确认期间账号面板不会启用云端登录",
    );
    await phone.locator("#api-trust-reject").click();
    const rejected = await phone.evaluate(() => ({
      barHidden: document.getElementById("api-trust-bar").hidden,
      saved: localStorage.getItem("yejian-api-v1"),
      configured: window.YejianAPI.configured,
      stillHasParam: new URL(location.href).searchParams.has("api"),
    }));
    assert(
      rejected.barHidden &&
        rejected.saved === null &&
        rejected.configured === false &&
        rejected.stillHasParam === false,
      "选择保持离线后不保存地址并从链接中移除 api 参数",
    );
    await phone.goto(baseUrl + "?api=http://127.0.0.1:50902", { waitUntil: "networkidle" });
    await phone.locator("#api-trust-accept").click();
    const accepted = await phone.evaluate(() => ({
      barHidden: document.getElementById("api-trust-bar").hidden,
      saved: localStorage.getItem("yejian-api-v1"),
      configured: window.YejianAPI.configured,
    }));
    assert(
      accepted.barHidden &&
        accepted.saved === "http://127.0.0.1:50902" &&
        accepted.configured === true &&
        cloudRequests.length === 0,
      "用户点击信任后才保存后端地址并启用登录入口，仍不主动发请求",
    );
    await phone.goto(baseUrl + "?api=http://127.0.0.1:50902", { waitUntil: "networkidle" });
    assert(
      await phone.evaluate(
        () =>
          document.getElementById("api-trust-bar").hidden && window.YejianAPI.configured === true,
      ),
      "已确认过的同一后端再次打开不再重复询问",
    );
    await phone.goto(baseUrl + "?api=http://127.0.0.1:50903", { waitUntil: "networkidle" });
    const switchedPending = await phone.evaluate(() => ({
      barVisible: !document.getElementById("api-trust-bar").hidden,
      saved: localStorage.getItem("yejian-api-v1"),
      configured: window.YejianAPI.configured,
    }));
    assert(
      switchedPending.barVisible &&
        switchedPending.saved === "http://127.0.0.1:50902" &&
        switchedPending.configured === false,
      "链接换成另一个后端时同样先确认，确认前沿用已保存的旧地址",
    );
    await phone.locator("#api-trust-accept").click();
    assert(
      (await phone.evaluate(() => localStorage.getItem("yejian-api-v1"))) ===
        "http://127.0.0.1:50903",
      "确认新后端后才替换保存的地址",
    );
    await phone.goto(baseUrl + "?api=http://127.0.0.1:50902", { waitUntil: "networkidle" });
    await phone.locator("#api-trust-accept").click();
    await phone.evaluate(() => document.getElementById("account-button").click());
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
    if (runtimeErrors.length > 0) console.log("  · runtimeErrors:", runtimeErrors);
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
