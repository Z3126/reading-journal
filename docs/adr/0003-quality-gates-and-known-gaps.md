# ADR 0003：本地质量门禁、CI 契约与已知缺口

- 状态：已接受
- 日期：2026-12-31（2027-01-01 更新）
- 适用代码：`eslint.config.cjs`、`.prettierrc.json`、`scripts/prepare.cjs`、`scripts/verify-vendor.cjs`、`.github/workflows/frontend.yml`

## 背景

原项目依靠手写 Node 断言脚本验证浏览器行为，覆盖较广，但没有静态检查、统一格式、无障碍扫描，也没有自动证明前端能与真实后端 JAR 一起工作。代码风格问题和浏览器契约漂移只能在运行时或人工评审中发现。Husky 安装钩子还会在 CI 的 `npm ci` 阶段产生噪音或失败，质量门禁需要适配无 `.git` 的安装场景。

## 决定

采用 ESLint 10 推荐规则检查 JS、测试与脚本，使用 Prettier 3 统一 JS、测试、脚本、配置、设计令牌与 ADR 的格式；Prettier 忽略生成物与上游压缩资源。安装依赖时由 `scripts/prepare.cjs` 处理 Husky 初始化：在 CI（存在 `CI` 环境变量）、`HUSKY=0` 或无 `.git` 目录时静默跳过，只有本地开发检出才启用 lint-staged：JS、测试与脚本先 `eslint --fix` 再 Prettier，JSON/Markdown/YAML 先格式化。测试中的 `caughtErrors: none` 是有意配置：部分 `catch` 只需转成用户可见的通用错误，不记录底层异常细节。

`package.json` 的 `engines.node` 为 `>=20`，CI 固定使用 Node.js 20，本地开发与测试脚本要求相同的最低版本。`npm run test:all` 先执行 `npm run verify:vendor`（核对 `assets/vendor/` 中 EPUB.js、JSZip 与许可文件的 SHA-256 及字节数，并与锁定的 npm 包文件比对），再运行纯逻辑回归 `tests/reader-sync.cjs`、书架 `e2e.cjs`、阅读器 `reader.cjs`、迁移/导入导出 `migration.cjs` 与无障碍 `accessibility.cjs`。`tests/accessibility.cjs` 用 `@axe-core/playwright` 扫描四个界面，并检查键盘焦点和减少动态效果。

`frontend-ci` 在 Node 20、Ubuntu 24.04 上以 Chromium 与 WebKit 双矩阵运行：安装锁定依赖与对应浏览器内核，检查 lint、格式与 vendor 清单，再运行全部离线测试。浏览器由 `tests/browser.cjs` 按 `BROWSER=chromium|webkit` 选择；WebKit 上两处内核相关的断言会打印原因后跳过，对应流程仍由 Chromium 完整执行（拖选摘录批注流程与导入方式单选项的 `:focus-visible` 轮廓）。`Cross-repo browser contract` job 检出后端 `main`、编译打包并启动真实 JAR，再运行 `npm run test:cloud`；该测试在系统临时目录使用隔离 H2 文件库，并把前端静态服务器启动在后端 `app.cors.allowed-origins` 默认允许的本地来源端口（5173、3000、8080、5500 中首个可用者），避免随机端口触发 CORS 403。

## 边界

- axe 只证明测试过的页面和状态没有 serious/critical 违规；默认书架是零违规，其他页面仍有少量提示，不能等同于整套 WCAG 2.2 AA 认证。Firefox、真实 Safari、屏幕阅读器与实体手机未手测。
- 云端 CI 验证的是最新 `main` 上的本机 JAR，不是已托管的公网云端服务。GitHub Pages 仍是纯静态离线站；公开演示账号不能存放个人真实数据。
- Husky 只在本地安装依赖后生效，不能替代服务端 CI 或代码评审。
- `npm audit --omit=dev` 为 0；完整审计仍对 `epubjs@0.3.93` 及 `@xmldom/xmldom` 依赖树报告 1 个 moderate 与 1 个 high，未经浏览器回归不强行升级。
- 前端保持经典脚本与无构建发布，未迁移到 Vite/ESM（见 ADR 0002）；仅内置三本英文公版 EPUB，不支持用户导入 EPUB；云端书回流、进度待补传与冲突策略的边界见 ADR 0004。
