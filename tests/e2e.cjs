/* 页间端到端验收：真实 Chrome + 本地临时 HTTP 服务。npm test 即可运行。 */
const http = require("node:http");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { launchChromium } = require("./browser.cjs");

const siteDir = path.resolve(__dirname, "..");
const shotsDir = process.env.SCREENSHOT_DIR
  ? path.resolve(process.env.SCREENSHOT_DIR)
  : path.join(os.tmpdir(), "reading-journal-shots");
fs.mkdirSync(shotsDir, { recursive: true });

const mime = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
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
    const body = fs.readFileSync(full);
    res.writeHead(200, {
      "Content-Type": mime[path.extname(full).toLowerCase()] || "application/octet-stream",
      "Cache-Control": "no-store",
    });
    res.end(body);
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

function same(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

async function main() {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = "http://127.0.0.1:" + server.address().port + "/";
  console.log("测试地址：" + baseUrl);

  const browser = await launchChromium();

  const runtimeErrors = [];
  function watch(page, label) {
    page.on("pageerror", (error) => runtimeErrors.push(label + " pageerror: " + error.message));
    page.on("console", (message) => {
      if (message.type() === "error")
        runtimeErrors.push(label + " console.error: " + message.text());
    });
    page.on("response", (response) => {
      if (response.status() >= 400)
        runtimeErrors.push(label + " HTTP " + response.status() + ": " + response.url());
    });
  }

  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      locale: "zh-CN",
      colorScheme: "light",
    });
    const page = await context.newPage();
    watch(page, "desktop");

    console.log("\n[1] 首次打开与初始渲染");
    await page.goto(baseUrl, { waitUntil: "load" });
    await page.waitForFunction(() => document.querySelectorAll(".book-card").length === 8);
    assert((await page.title()) === "页间 · 我的阅读记录", "页面标题正确");
    assert((await page.locator("#visible-count").textContent()) === "8", "初始显示 8 本书");
    const initialCounts = await page.evaluate(() =>
      Object.fromEntries(
        [...document.querySelectorAll(".filter-btn")].map((button) => [
          button.dataset.filter,
          Number(button.querySelector("span").textContent),
        ]),
      ),
    );
    assert(
      same(initialCounts, { all: 8, want: 3, reading: 2, read: 3 }),
      "初始统计 8 / 想读3 / 在读2 / 已读3",
    );
    const storedInitial = await page.evaluate(() =>
      JSON.parse(localStorage.getItem("yejian-library-v1")),
    );
    assert(Array.isArray(storedInitial) && storedInitial.length === 8, "首次打开已写入本地存储");
    assert(
      (await page.locator("#spotlight-title").textContent()) === "被讨厌的勇气",
      "首屏展示最近加入的在读书",
    );
    assert(
      (await page.locator("#hero-art").getAttribute("class")).includes("palette-forest"),
      "首屏书封使用在读书记忆色",
    );

    const layout = await page.evaluate(() => {
      const grid = document.getElementById("book-grid");
      return {
        innerWidth: innerWidth,
        clientWidth: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
        columns: getComputedStyle(grid).gridTemplateColumns.split(" ").length,
        cards: document.querySelectorAll(".book-card").length,
      };
    });
    assert(layout.columns === 4 && layout.cards === 8, "桌面为 4 列 8 张书卡");
    assert(layout.scrollWidth <= layout.clientWidth, "桌面没有整页横向滚动条");
    await page.screenshot({ path: path.join(shotsDir, "desktop-top.png") });
    await page.screenshot({ path: path.join(shotsDir, "desktop-full.png"), fullPage: true });

    console.log("\n[2] 添加图书：校验、选项联动、保存");
    await page.locator("#add-book-btn").click();
    assert(
      await page.locator("#book-dialog").evaluate((dialog) => dialog.open),
      "点击添加后对话框打开",
    );
    assert((await page.locator("#dialog-title").textContent()) === "添一本书", "添加模式标题正确");
    assert(await page.locator("#rating-field").isHidden(), "非已读状态不显示评分");
    await page.locator("#save-book-btn").click();
    assert(
      (await page.locator("#title-error").textContent()) === "请写下书名。",
      "空书名有友好提示",
    );
    assert(
      (await page.locator("#author-error").textContent()) === "请写下作者。",
      "空作者有友好提示",
    );
    assert(
      (await page.locator("#category-error").textContent()) === "请为这本书选一个分类。",
      "未选分类有友好提示",
    );
    assert(
      (await page.evaluate(() => document.activeElement && document.activeElement.id)) ===
        "book-title",
      "校验失败后焦点回到第一个无效字段",
    );
    assert(
      (await page.locator("#book-title").getAttribute("aria-invalid")) === "true",
      "无效字段标记 aria-invalid",
    );

    await page.locator("#book-title").fill("悉达多");
    assert(
      (await page.locator("#title-error").textContent()) === "",
      "重新输入书名后错误提示即时消失",
    );
    await page.locator("#book-author").fill("赫尔曼·黑塞");
    await page.locator("#book-category").selectOption({ label: "文学" });
    assert(
      (await page.locator("#book-title").getAttribute("aria-invalid")) === null,
      "修正后移除 aria-invalid",
    );

    await page.locator('input[name="status"][value="read"]').check({ force: true });
    assert(await page.locator("#rating-field").isVisible(), "切换为已读后出现评分字段");
    await page.locator("#book-rating").selectOption("5");
    await page.locator('input[name="palette"][value="plum"]').check({ force: true });
    const newNote = "智慧不能被传授，只能自己经历。";
    await page.locator("#book-note").fill(newNote);
    assert(
      (await page.locator("#note-count").textContent()) === newNote.length + " / 120",
      "笔记字数实时更新",
    );
    assert(
      (await page.locator('input[name="palette"]:checked').getAttribute("value")) === "plum",
      "可以选择梅紫封面色",
    );
    await page.locator("#save-book-btn").click();
    await page.waitForFunction(() => !document.getElementById("book-dialog").open);
    assert(
      (await page.locator("#toast").textContent()) === "《悉达多》已放进书架。",
      "添加成功有明确轻提示",
    );
    assert((await page.locator(".book-card").count()) === 9, "添加后书架有 9 本书");
    assert((await page.locator("#visible-count").textContent()) === "9", "可见数量更新为 9");
    const countsAfterAdd = await page.evaluate(() =>
      Object.fromEntries(
        [...document.querySelectorAll(".filter-btn")].map((button) => [
          button.dataset.filter,
          Number(button.querySelector("span").textContent),
        ]),
      ),
    );
    assert(same(countsAfterAdd, { all: 9, want: 3, reading: 2, read: 4 }), "新增已读书后统计联动");
    assert(
      (await page.locator(".book-card .book-title").first().textContent()) === "悉达多",
      "最近加入排序下新书排在最前",
    );

    let newCard = page
      .locator(".book-card")
      .filter({ has: page.locator(".book-title", { hasText: "悉达多" }) });
    assert((await newCard.count()) === 1, "书架中只找到一张《悉达多》卡片");
    assert(
      (await newCard.locator(".book-cover").getAttribute("class")).includes("palette-plum"),
      "卡片书封采用所选梅紫色",
    );
    assert((await newCard.locator(".status-badge").textContent()) === "已读", "状态徽标显示已读");
    assert((await newCard.locator(".book-rating-stars").textContent()) === "★★★★★", "显示五颗星");
    assert((await newCard.locator(".book-note").textContent()) === newNote, "卡片显示读书笔记");
    assert((await newCard.locator(".book-author").textContent()) === "赫尔曼·黑塞", "卡片显示作者");
    assert((await newCard.locator(".book-category").textContent()) === "文学", "卡片显示分类");
    const storedAfterAdd = await page.evaluate(() =>
      JSON.parse(localStorage.getItem("yejian-library-v1")),
    );
    const addedBook = storedAfterAdd[0];
    assert(
      storedAfterAdd.length === 9 &&
        addedBook.title === "悉达多" &&
        addedBook.author === "赫尔曼·黑塞" &&
        addedBook.category === "文学" &&
        addedBook.status === "read" &&
        addedBook.rating === 5 &&
        addedBook.palette === "plum" &&
        addedBook.note === newNote &&
        typeof addedBook.id === "string" &&
        typeof addedBook.addedAt === "number",
      "新增数据完整写入 localStorage",
    );
    const toasts = await page.evaluate(() =>
      document.documentElement.outerHTML.includes("&lt;script&gt;"),
    );
    assert(toasts === false, "页面不会把内容当成 HTML 重新解析");

    await page.reload({ waitUntil: "load" });
    await page.waitForFunction(() => document.querySelectorAll(".book-card").length === 9);
    newCard = page
      .locator(".book-card")
      .filter({ has: page.locator(".book-title", { hasText: "悉达多" }) });
    assert((await newCard.count()) === 1, "刷新页面后新增图书仍保留");
    assert((await newCard.locator(".book-note").textContent()) === newNote, "刷新后笔记仍保留");

    console.log("\n[3] 编辑：预填、评分联动、修改持久化");
    await newCard.locator('button[data-action="edit"]').click();
    assert(
      (await page.locator("#dialog-title").textContent()) === "编辑这本书",
      "编辑模式标题正确",
    );
    assert((await page.locator("#book-title").inputValue()) === "悉达多", "编辑时预填书名");
    assert((await page.locator("#book-author").inputValue()) === "赫尔曼·黑塞", "编辑时预填作者");
    assert((await page.locator("#book-category").inputValue()) === "文学", "编辑时预填分类");
    assert(
      (await page.locator('input[name="status"]:checked').getAttribute("value")) === "read",
      "编辑时选中已读",
    );
    assert(await page.locator("#rating-field").isVisible(), "编辑已读书时显示评分");
    assert((await page.locator("#book-rating").inputValue()) === "5", "编辑时预填评分");
    assert(
      (await page.locator('input[name="palette"]:checked').getAttribute("value")) === "plum",
      "编辑时预填封面色",
    );
    assert((await page.locator("#book-note").inputValue()) === newNote, "编辑时预填笔记");

    await page.locator('input[name="status"][value="reading"]').check({ force: true });
    assert(await page.locator("#rating-field").isHidden(), "改为在读后隐藏评分");
    assert((await page.locator("#book-rating").inputValue()) === "", "改为在读会清空评分值");
    await page.locator('input[name="status"][value="read"]').check({ force: true });
    await page.locator("#book-rating").selectOption("4");
    await page.locator('input[name="palette"][value="blue"]').check({ force: true });
    const editedNote = newNote + "再读一遍，还是喜欢。";
    await page.locator("#book-note").fill(editedNote);
    await page.locator("#save-book-btn").click();
    await page.waitForFunction(() => !document.getElementById("book-dialog").open);
    assert(
      (await page.locator("#toast").textContent()) === "已保存对《悉达多》的修改。",
      "编辑成功有明确轻提示",
    );
    newCard = page
      .locator(".book-card")
      .filter({ has: page.locator(".book-title", { hasText: "悉达多" }) });
    assert((await newCard.count()) === 1, "编辑后没有产生重复卡片");
    assert(
      (await newCard.locator(".book-rating-stars").textContent()) === "★★★★☆",
      "评分从 5 改为 4 后星星更新",
    );
    assert(
      (await newCard.locator(".book-cover").getAttribute("class")).includes("palette-blue"),
      "封面色改为钴蓝",
    );
    assert(
      (await newCard.locator(".book-note").textContent()) === editedNote,
      "笔记修改已反映到卡片",
    );
    let stored = await page.evaluate(() => JSON.parse(localStorage.getItem("yejian-library-v1")));
    let editedBook = stored.find((book) => book.id === addedBook.id);
    assert(
      stored.length === 9 &&
        editedBook.rating === 4 &&
        editedBook.palette === "blue" &&
        editedBook.note === editedNote,
      "编辑结果写入 localStorage 且保留原 id",
    );

    await newCard.locator('button[data-action="edit"]').click();
    await page.locator('input[name="status"][value="reading"]').check({ force: true });
    await page.locator("#save-book-btn").click();
    await page.waitForFunction(() => !document.getElementById("book-dialog").open);
    stored = await page.evaluate(() => JSON.parse(localStorage.getItem("yejian-library-v1")));
    editedBook = stored.find((book) => book.id === addedBook.id);
    assert(
      editedBook.status === "reading" && editedBook.rating === null,
      "改为在读并保存后清空评分",
    );
    const countsAfterStatus = await page.evaluate(() =>
      Object.fromEntries(
        [...document.querySelectorAll(".filter-btn")].map((button) => [
          button.dataset.filter,
          Number(button.querySelector("span").textContent),
        ]),
      ),
    );
    assert(
      same(countsAfterStatus, { all: 9, want: 3, reading: 3, read: 3 }),
      "修改阅读状态后统计同步更新",
    );
    assert(
      (await page.locator("#spotlight-title").textContent()) === "悉达多",
      "首屏换成最新加入的在读书",
    );
    assert(
      (await page.locator("#spotlight-glyph").textContent()) === "悉",
      "首屏书封装饰字跟随书名",
    );
    assert(
      (await page.locator("#hero-art").getAttribute("class")).includes("palette-blue"),
      "首屏书封配色跟随图书",
    );
    await page.reload({ waitUntil: "load" });
    await page.waitForFunction(() => document.querySelectorAll(".book-card").length === 9);
    assert(
      (await page.locator("#spotlight-title").textContent()) === "悉达多",
      "刷新后首屏仍展示已保存的在读书",
    );

    console.log("\n[4] 搜索、筛选、排序与无结果提示");
    const visibleCount = () => page.locator("#visible-count").textContent();
    await page.locator("#search-input").fill("孤独");
    assert(
      (await page.locator(".book-card").count()) === 1 && (await visibleCount()) === "1",
      "能搜索到读书笔记里的关键词",
    );
    assert(
      (await page.locator(".book-title").textContent()) === "献给阿尔吉侬的花束",
      "笔记搜索结果正确",
    );
    await page.locator("#search-input").fill("Robert 命名");
    assert((await page.locator(".book-card").count()) === 1, "多个关键词跨作者与笔记进行 AND 匹配");
    assert(
      (await page.locator(".book-title").textContent()) === "代码整洁之道",
      "多关键词命中正确的书",
    );
    await page.locator("#search-input").fill("不存在的关键词xyz");
    assert((await page.locator(".book-card").count()) === 0, "没有匹配结果时清空卡片");
    assert(await page.locator("#empty-state").isVisible(), "无结果时显示空状态");
    assert(
      (await page.locator("#empty-title").textContent()) === "没有找到这本书",
      "无结果标题准确",
    );
    assert(
      (await page.locator("#empty-action").textContent()) === "清除筛选",
      "非空书架无结果时提供清除筛选按钮",
    );
    await page.locator("#empty-action").click();
    assert((await page.locator("#search-input").inputValue()) === "", "清除筛选同时清空搜索框");
    assert(
      (await page.locator(".book-card").count()) === 9 && (await visibleCount()) === "9",
      "清除筛选后恢复全部藏书",
    );

    await page.locator(".shelf-heading h2").click();
    await page.keyboard.press("/");
    assert(
      (await page.evaluate(() => document.activeElement && document.activeElement.id)) ===
        "search-input",
      "按 / 快捷键聚焦搜索框",
    );

    await page.locator('.filter-btn[data-filter="read"]').click();
    assert((await page.locator(".book-card").count()) === 3, "筛选已读显示 3 本");
    assert(
      (await page.locator(".book-card .status-badge").allTextContents()).every(
        (text) => text === "已读",
      ),
      "已读筛选下卡片状态全部一致",
    );
    assert(
      (await page.locator('[data-stat-filter="read"]').getAttribute("aria-pressed")) === "true",
      "首屏统计按钮的选中状态与筛选器同步",
    );
    await page.locator('[data-stat-filter="want"]').click();
    assert((await page.locator(".book-card").count()) === 3, "点击首屏统计可筛出 3 本想读");
    await page.locator('.filter-btn[data-filter="reading"]').click();
    assert((await page.locator(".book-card").count()) === 3, "筛选在读显示 3 本");
    await page.locator('.filter-btn[data-filter="all"]').click();
    assert((await page.locator(".book-card").count()) === 9, "切回全部显示 9 本");

    await page.locator("#sort-select").selectOption("rating");
    let titles = await page.locator(".book-card .book-title").allTextContents();
    assert(
      same(titles, [
        "献给阿尔吉侬的花束",
        "小王子",
        "局外人",
        "悉达多",
        "被讨厌的勇气",
        "代码整洁之道",
        "人类简史",
        "也许你该找个人聊聊",
        "设计中的设计",
      ]),
      "按评分从高到低排序，同分按最近加入，未评分排在最后",
    );
    await page.locator("#sort-select").selectOption("title");
    titles = await page.locator(".book-card .book-title").allTextContents();
    let titleSorted = true;
    for (let i = 1; i < titles.length; i += 1) {
      if (titles[i - 1].localeCompare(titles[i], "zh-Hans-CN") > 0) titleSorted = false;
    }
    assert(titleSorted && titles.length === 9, "按中文书名排序为升序");
    await page.locator("#sort-select").selectOption("recent");
    assert(
      (await page.locator(".book-card .book-title").first().textContent()) === "悉达多",
      "切回最近加入后新书回到最前",
    );

    console.log("\n[5] 删除确认、取消与持久化");
    newCard = page
      .locator(".book-card")
      .filter({ has: page.locator(".book-title", { hasText: "悉达多" }) });
    await newCard.locator('button[data-action="delete"]').click();
    assert(
      await page.locator("#delete-dialog").evaluate((dialog) => dialog.open),
      "点击删除先打开确认框",
    );
    assert(
      (await page.locator("#delete-title").textContent()).includes("《悉达多》"),
      "确认框写明要删除的书名",
    );
    await page.locator("#cancel-delete-btn").click();
    await page.waitForFunction(() => !document.getElementById("delete-dialog").open);
    assert((await page.locator(".book-card").count()) === 9, "选择先留着后书仍在书架上");
    await newCard.locator('button[data-action="delete"]').click();
    await page.locator("#confirm-delete-btn").click();
    await page.waitForFunction(() => !document.getElementById("delete-dialog").open);
    assert(
      (await page.locator("#toast").textContent()) === "《悉达多》已从书架移除。",
      "确认删除后有轻提示",
    );
    assert((await page.locator(".book-card").count()) === 8, "确认删除后剩 8 本书");
    assert((await page.locator("#visible-count").textContent()) === "8", "删除后数量更新");
    stored = await page.evaluate(() => JSON.parse(localStorage.getItem("yejian-library-v1")));
    assert(
      stored.length === 8 && !stored.some((book) => book.id === addedBook.id),
      "删除同步到 localStorage",
    );
    assert(
      (await page.locator("#spotlight-title").textContent()) === "被讨厌的勇气",
      "删除在读书后首屏回退到下一本在读",
    );
    await page.reload({ waitUntil: "load" });
    await page.waitForFunction(() => document.querySelectorAll(".book-card").length === 8);
    assert(
      (await page.locator(".book-title", { hasText: "悉达多" }).count()) === 0,
      "刷新后被删除的书没有回来",
    );
    await context.close();

    console.log("\n[6] 389–390px 手机布局、对话框与触屏添加");
    const mobileContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 2,
      isMobile: true,
      hasTouch: true,
      locale: "zh-CN",
      colorScheme: "light",
    });
    const mobile = await mobileContext.newPage();
    watch(mobile, "mobile");
    await mobile.goto(baseUrl, { waitUntil: "load" });
    await mobile.waitForFunction(() => document.querySelectorAll(".book-card").length === 8);
    const mobileLayout = await mobile.evaluate(() => {
      const width = document.documentElement.clientWidth;
      const selectors = [
        ".site-header",
        ".hero-copy",
        ".hero-art",
        ".spotlight-book",
        ".reading-seal",
        ".shelf-heading",
        ".toolbar",
        ".book-grid",
        ".book-card",
        ".site-footer",
      ];
      const outside = [];
      selectors.forEach((selector) => {
        document.querySelectorAll(selector).forEach((element) => {
          const rect = element.getBoundingClientRect();
          if (rect.width > 0 && (rect.left < -0.5 || rect.right > width + 0.5)) {
            outside.push({
              selector: selector,
              left: Math.round(rect.left),
              right: Math.round(rect.right),
              width: width,
            });
          }
        });
      });
      const offenders = [...document.querySelectorAll("body *")]
        .map((element) => ({ element, rect: element.getBoundingClientRect() }))
        .filter(
          (item) => item.rect.width > 0 && (item.rect.left < -0.5 || item.rect.right > width + 0.5),
        )
        .map((item) => ({
          tag: item.element.tagName,
          id: item.element.id,
          cls: typeof item.element.className === "string" ? item.element.className : "",
          left: Math.round(item.rect.left * 10) / 10,
          right: Math.round(item.rect.right * 10) / 10,
        }));
      const startY = window.scrollY;
      window.scrollTo(9999, startY);
      const maxScrollX = window.scrollX;
      window.scrollTo(0, startY);
      return {
        width: width,
        innerWidth: innerWidth,
        scrollWidth: document.documentElement.scrollWidth,
        bodyScrollWidth: document.body.scrollWidth,
        visualWidth: window.visualViewport ? window.visualViewport.width : null,
        maxScrollX: maxScrollX,
        columns: getComputedStyle(document.getElementById("book-grid")).gridTemplateColumns.split(
          " ",
        ).length,
        outside: outside,
        offenders: offenders,
      };
    });
    assert(mobileLayout.columns === 2, "手机为 2 列书架");
    assert(
      mobileLayout.maxScrollX <= 0.5 &&
        mobileLayout.offenders.length === 0 &&
        mobileLayout.visualWidth === 390,
      "手机没有横向滚动，且所有可见元素都在 390px 视口内：" + JSON.stringify(mobileLayout),
    );
    assert(
      mobileLayout.outside.length === 0,
      "首屏、书封、工具栏、卡片和页脚均在 390px 视口内：" + JSON.stringify(mobileLayout.outside),
    );
    await mobile.screenshot({ path: path.join(shotsDir, "mobile-top.png") });
    await mobile.screenshot({ path: path.join(shotsDir, "mobile-full.png"), fullPage: true });

    await mobile.locator("#add-book-btn").click();
    const dialogBox = await mobile.locator("#book-dialog").boundingBox();
    assert(
      dialogBox &&
        dialogBox.x >= 0 &&
        dialogBox.y >= 0 &&
        dialogBox.x + dialogBox.width <= 390.5 &&
        dialogBox.y + dialogBox.height <= 844.5,
      "手机端添书对话框完整落在视口内：" + JSON.stringify(dialogBox),
    );
    await mobile.waitForTimeout(450);
    await mobile.screenshot({ path: path.join(shotsDir, "mobile-dialog.png") });
    await mobile.locator("#book-title").fill("按自己的节奏");
    await mobile.locator("#book-author").fill("测试作者");
    await mobile.locator("#book-category").selectOption({ label: "其他" });
    await mobile.locator('input[name="status"][value="reading"]').check({ force: true });
    await mobile.locator("#save-book-btn").click();
    await mobile.waitForFunction(() => !document.getElementById("book-dialog").open);
    assert((await mobile.locator(".book-card").count()) === 9, "手机端可完成添加并即时看到新书");
    assert(
      (await mobile.locator("#spotlight-title").textContent()) === "按自己的节奏",
      "手机端首屏同步更新在读书",
    );
    await mobileContext.close();

    console.log("\n[7] 空书架、损坏数据回退");
    const emptyContext = await browser.newContext({
      viewport: { width: 1200, height: 900 },
      locale: "zh-CN",
    });
    const emptyPage = await emptyContext.newPage();
    watch(emptyPage, "empty");
    await emptyPage.goto(baseUrl, { waitUntil: "load" });
    await emptyPage.evaluate(() => localStorage.setItem("yejian-library-v1", "[]"));
    await emptyPage.reload({ waitUntil: "load" });
    await emptyPage.waitForFunction(() => !document.getElementById("empty-state").hidden);
    assert(await emptyPage.locator("#book-grid").isHidden(), "没有书时隐藏书格");
    assert(
      (await emptyPage.locator("#empty-title").textContent()) === "书架还是空的",
      "空书架显示专属文案",
    );
    assert(
      (await emptyPage.locator("#empty-action").textContent()) === "添一本书",
      "空书架提供添加按钮",
    );
    assert(
      (await emptyPage.locator("#spotlight-title").textContent()) === "下一本，读什么？",
      "暂无在读时首屏使用温柔占位",
    );
    assert(
      (await emptyPage.evaluate(() => JSON.parse(localStorage.getItem("yejian-library-v1"))))
        .length === 0,
      "合法的空数组不会被示例数据覆盖",
    );
    await emptyPage.locator("#empty-action").click();
    assert(
      await emptyPage.locator("#book-dialog").evaluate((dialog) => dialog.open),
      "空状态按钮能打开添加对话框",
    );
    await emptyPage.keyboard.press("Escape");
    await emptyPage.waitForFunction(() => !document.getElementById("book-dialog").open);
    await emptyContext.close();

    const corruptContext = await browser.newContext({
      viewport: { width: 1200, height: 900 },
      locale: "zh-CN",
    });
    const corruptPage = await corruptContext.newPage();
    watch(corruptPage, "corrupt");
    await corruptPage.goto(baseUrl, { waitUntil: "load" });
    await corruptPage.evaluate(() =>
      localStorage.setItem("yejian-library-v1", "{这不是有效的JSON"),
    );
    await corruptPage.reload({ waitUntil: "load" });
    await corruptPage.waitForFunction(() => document.querySelectorAll(".book-card").length === 8);
    assert(
      (await corruptPage.evaluate(() =>
        localStorage.getItem("yejian-library-v1-unreadable-backup"),
      )) === "{这不是有效的JSON",
      "损坏数据先备份原文，不静默丢弃",
    );
    await corruptPage.locator("#toast.is-visible").waitFor({ timeout: 2500 });
    assert(
      (await corruptPage.locator("#toast").textContent()).includes("已恢复为示例书架"),
      "损坏数据回退时告知用户",
    );
    await corruptContext.close();

    assert(
      runtimeErrors.length === 0,
      "整个测试过程没有 JS 报错、console.error 或失败请求：" + JSON.stringify(runtimeErrors),
    );
    console.log("\n全部通过：" + checks + " 项断言。截图保存在 " + shotsDir);
  } finally {
    await browser.close();
  }
}

main()
  .catch((error) => {
    console.error("\n测试失败：" + error.message);
    console.error(error.stack);
    process.exitCode = 1;
  })
  .finally(() => server.close());
