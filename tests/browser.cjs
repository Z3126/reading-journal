/* 统一浏览器启动策略：
   - BROWSER=chromium（默认）| webkit：选择 Playwright 浏览器内核；
   - Chromium 显式 CHROME_PATH：供本机 Chrome / Edge 兜底；
   - 已安装 Playwright 浏览器：CI 与跨内核测试直接使用固定版本；
   - Chromium 否则退回本机已安装的 Chrome 通道，并给出可执行的修复提示。 */
const fs = require("node:fs");
const { chromium, webkit } = require("playwright-core");

function browserName() {
  const value = String(process.env.BROWSER || "chromium")
    .trim()
    .toLowerCase();
  if (value !== "chromium" && value !== "webkit") {
    throw new Error(`不支持的 BROWSER=${value}，可选值为 chromium 或 webkit。`);
  }
  return value;
}

function chromiumOptions() {
  if (process.env.CHROME_PATH) return { executablePath: process.env.CHROME_PATH };
  if (fs.existsSync(chromium.executablePath())) return {};
  return { channel: "chrome" };
}

async function launchBrowser(options) {
  const name = browserName();
  if (name === "webkit") {
    if (process.env.CHROME_PATH) {
      console.warn("BROWSER=webkit 时忽略 CHROME_PATH，改用 Playwright WebKit。");
    }
    if (!fs.existsSync(webkit.executablePath())) {
      throw new Error(
        "尚未安装 Playwright WebKit。请先执行 npx playwright install webkit（CI 中使用 npx playwright install --with-deps chromium webkit）。",
      );
    }
    return webkit.launch({ headless: true, ...(options || {}) });
  }
  return chromium.launch({ ...chromiumOptions(), headless: true, ...(options || {}) });
}

/* 旧名字保留给已有调用方；新代码请使用 launchBrowser()。 */
async function launchChromium(options) {
  return launchBrowser(options);
}

module.exports = { launchBrowser, launchChromium, browserName };
