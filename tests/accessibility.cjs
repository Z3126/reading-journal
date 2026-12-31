/* 无障碍验收：axe 自动扫描（严重/致命）、键盘焦点可见性、减少动态效果偏好。 */
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { launchChromium } = require("./browser.cjs");
const AxeBuilder = require("@axe-core/playwright").default;

const siteDir = path.resolve(__dirname, "..");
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

async function scan(page, label) {
  const results = await new AxeBuilder({ page }).analyze();
  const blocking = results.violations.filter(
    (item) => item.impact === "critical" || item.impact === "serious",
  );
  const detail = blocking
    .map(
      (item) =>
        item.id +
        "(" +
        item.nodes.length +
        "): " +
        item.nodes.map((node) => node.target.join(" ")).join(" | "),
    )
    .join("\n");
  ok(blocking.length === 0, label + "无 axe 严重/致命违规" + (detail ? "\n" + detail : ""));
  const all = results.violations.map((item) => item.id + ":" + item.impact).join(", ");
  console.log("    axe 全部违规：" + (all || "无"));
  return results.violations.length;
}

async function main() {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const baseUrl = "http://127.0.0.1:" + server.address().port + "/";
  const browser = await launchChromium();
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await page.goto(baseUrl, { waitUntil: "load" });
    await page.waitForSelector(".book-card");

    console.log("\n[1] axe：书架、账号面板、阅览室与阅读器");
    const shelfBad = await scan(page, "默认书架");
    await page.locator("#account-button").click();
    await page.waitForTimeout(150);
    await scan(page, "账号对话框");
    await page.keyboard.press("Escape");
    await page.locator('[data-workspace-tab="reading-room"]').click();
    await page.waitForFunction(
      () => document.querySelectorAll("#ebook-grid .ebook-open-btn").length === 3,
    );
    await page.waitForTimeout(350);
    await scan(page, "数字阅览室");
    await page.locator('[data-open-ebook="alice"]').click();
    await page.waitForFunction(
      () => {
        const label = document.getElementById("reader-chapter-label");
        return (
          !document.getElementById("reader-shell").hidden &&
          label.textContent.trim().length > 0 &&
          document.getElementById("reader-loading").hidden
        );
      },
      null,
      { timeout: 20000 },
    );
    await page.waitForTimeout(500);
    await scan(page, "阅读器打开后");
    ok(shelfBad === 0, "默认书架 axe 零违规（含中等/轻微）");

    console.log("\n[2] 键盘焦点与减少动态效果");
    await page.keyboard.press("Escape");
    await page.locator('[data-workspace-tab="library"]').click();
    await page.locator("#shelf").click({ position: { x: 2, y: 2 } });
    let focusOutline = "";
    for (let i = 0; i < 12; i += 1) {
      await page.keyboard.press("Tab");
      focusOutline = await page.evaluate(() => {
        const el = document.activeElement;
        if (!el || el === document.body) return "";
        const style = getComputedStyle(el);
        return style.outlineStyle + "|" + parseFloat(style.outlineWidth);
      });
      if (focusOutline.startsWith("solid|") && parseFloat(focusOutline.split("|")[1]) >= 2) break;
    }
    ok(
      focusOutline.startsWith("solid|") && parseFloat(focusOutline.split("|")[1]) >= 2,
      "Tab 聚焦时存在清晰的 :focus-visible 实线轮廓（" + focusOutline + "）",
    );

    await page.emulateMedia({ reducedMotion: "reduce" });
    const motion = await page.evaluate(() => {
      const button = document.querySelector(".primary-btn, .book-card button, .workspace-tab");
      const card = document.querySelector(".book-card");
      const html = document.documentElement;
      const b = button ? getComputedStyle(button) : null;
      const c = card ? getComputedStyle(card) : null;
      return {
        scroll: getComputedStyle(html).scrollBehavior,
        buttonTransition: b ? b.transitionDuration.split(",").map((v) => parseFloat(v)) : [],
        buttonAnimation: b ? b.animationDuration.split(",").map((v) => parseFloat(v)) : [],
        cardTransition: c ? c.transitionDuration.split(",").map((v) => parseFloat(v)) : [],
        cardAnimation: c ? c.animationDuration.split(",").map((v) => parseFloat(v)) : [],
      };
    });
    const maxDuration = Math.max(
      0,
      ...motion.buttonTransition,
      ...motion.buttonAnimation,
      ...motion.cardTransition,
      ...motion.cardAnimation,
    );
    ok(
      motion.scroll === "auto",
      "减少动态效果偏好下关闭平滑滚动（scroll-behavior: " + motion.scroll + "）",
    );
    ok(
      maxDuration <= 0.01,
      "减少动态效果偏好下按钮与书封过渡/动画时长近似为 0s（最大 " + maxDuration + "s）",
    );
    await context.close();
  } finally {
    await browser.close();
    await new Promise((resolve) => server.close(resolve));
  }
  console.log("\n无障碍验收通过：共 " + checks + " 项断言。");
}

main().catch((error) => {
  console.error("\n验收失败：" + (error && error.stack ? error.stack : error));
  process.exitCode = 1;
});
