/* npm install 生命周期钩子：
   - CI、HUSKY=0、无 .git 目录（如源码压缩包或临时目录）时静默跳过，不产生任何输出或失败；
   - 其余情况（本地开发检出且已安装 husky）才执行 husky，配置 Git 钩子。 */
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

if (process.env.CI || process.env.HUSKY === "0") process.exit(0);
if (!fs.existsSync(path.join(root, ".git"))) process.exit(0);

const huskyBin = path.join(root, "node_modules", "husky", "bin.js");
if (!fs.existsSync(huskyBin)) process.exit(0);

const result = spawnSync(process.execPath, [huskyBin], { cwd: root, stdio: "inherit" });
if (result.error) {
  console.warn("husky 初始化失败（已跳过）：" + result.error.message);
  process.exit(0);
}
if (result.status !== 0) {
  console.warn("husky 初始化未完成（已跳过，不影响依赖安装）。");
}
process.exit(0);
