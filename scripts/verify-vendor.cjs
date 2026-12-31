/* 校验随网页分发的第三方运行库：
   1. package.json 对运行库的声明与 VENDOR.json 记录完全一致；
   2. assets/vendor 下每个文件的 SHA-256 与字节数同 VENDOR.json 一致；
   3. 已安装的 node_modules 包版本与清单一致，且清单指向的 dist 文件与随网页文件逐字节一致。 */
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const vendorDir = path.join(root, "assets", "vendor");
const manifest = JSON.parse(fs.readFileSync(path.join(vendorDir, "VENDOR.json"), "utf8"));
const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const failures = [];

function sha256(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function checkDeclaration(entry) {
  /* epubjs 是随网页分发的运行时依赖；jszip 只在开发期用于比对/重打包，放在 devDependencies。 */
  const section = entry.package === "epubjs" ? pkg.dependencies : pkg.devDependencies;
  const declared = section && section[entry.package];
  if (declared !== entry.version) {
    failures.push(
      `package.json 声明不符：${entry.package} 应为 ${entry.version}（${section === pkg.dependencies ? "dependencies" : "devDependencies"}），实际为 ${declared}`,
    );
  }
}

function checkInstalledPackage(name) {
  const packagePath = path.join(root, "node_modules", name, "package.json");
  if (!fs.existsSync(packagePath)) {
    console.warn(`[warn] 未安装 node_modules/${name}，跳过与已安装包的一致性比对（请先 npm ci）。`);
    return null;
  }
  const installed = JSON.parse(fs.readFileSync(packagePath, "utf8"));
  return installed.version;
}

for (const entry of manifest.files) {
  const target = path.join(vendorDir, entry.file);
  if (!fs.existsSync(target)) {
    failures.push(`缺少随网页文件：assets/vendor/${entry.file}`);
    continue;
  }
  const buffer = fs.readFileSync(target);
  const digest = sha256(buffer);
  if (digest !== entry.sha256) {
    failures.push(`SHA-256 不符：assets/vendor/${entry.file} 记录 ${entry.sha256}，实际 ${digest}`);
  }
  if (buffer.length !== entry.bytes) {
    failures.push(
      `字节数不符：assets/vendor/${entry.file} 记录 ${entry.bytes}，实际 ${buffer.length}`,
    );
  }
  checkDeclaration(entry);
}

for (const name of new Set(
  manifest.files.filter((entry) => entry.packagePath).map((entry) => entry.package),
)) {
  const entries = manifest.files.filter((entry) => entry.package === name && entry.packagePath);
  const expected = entries[0].version;
  const installedVersion = checkInstalledPackage(name);
  if (installedVersion && installedVersion !== expected) {
    failures.push(`已安装版本不符：${name} 应为 ${expected}，实际 ${installedVersion}。`);
    continue;
  }
  if (!installedVersion) continue;
  for (const entry of entries) {
    const installedFile = path.join(root, "node_modules", entry.package, entry.packagePath);
    if (!fs.existsSync(installedFile)) {
      failures.push(`已安装的 ${entry.package} 缺少 ${entry.packagePath}。`);
      continue;
    }
    if (sha256(fs.readFileSync(installedFile)) !== entry.sha256) {
      failures.push(
        `assets/vendor/${entry.file} 与 node_modules/${entry.package}/${entry.packagePath} 不是同一份文件。`,
      );
    }
  }
}

if (failures.length > 0) {
  console.error("随网页第三方组件校验失败：");
  for (const failure of failures) console.error("  - " + failure);
  process.exit(1);
}
console.log(`随网页第三方组件校验通过：${manifest.files.length} 个文件与清单一致。`);
for (const entry of manifest.files) {
  console.log(`  ${entry.file}  ${entry.package}@${entry.version}  sha256=${entry.sha256}`);
}
