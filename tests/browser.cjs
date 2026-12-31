/* 统一浏览器启动策略：
   - 显式 CHROME_PATH：供本机 Chrome / Edge 兜底；
   - 已安装 Playwright 浏览器：CI 与跨内核测试直接使用固定版本；
   - 否则退回本机已安装的 Chrome 通道，并给出可执行的修复提示。 */
const fs = require("node:fs");
const { chromium } = require("playwright-core");

function chromiumOptions() {
  if (process.env.CHROME_PATH) return { executablePath: process.env.CHROME_PATH };
  if (fs.existsSync(chromium.executablePath())) return {};
  return { channel: "chrome" };
}

async function launchChromium(options) {
  return chromium.launch({ ...chromiumOptions(), headless: true, ...(options || {}) });
}

module.exports = { launchChromium };
