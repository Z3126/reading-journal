# ADR 0003：本地质量门禁、CI 契约与已知缺口

- 状态：已接受
- 日期：2026-12-31
- 适用代码：`eslint.config.cjs`、`.prettierrc.json`、`.husky/pre-commit`、`.github/workflows/frontend.yml`

## 背景

原项目依靠手写 Node 断言脚本验证浏览器行为，覆盖较广，但没有静态检查、统一格式、无障碍扫描，也没有自动证明前端能与真实后端 JAR 一起工作。代码风格问题和浏览器契约漂移只能在运行时或人工评审中发现。

## 决定

采用 ESLint 10 推荐规则检查 JS 与测试，使用 Prettier 3 统一 JS、测试、配置、设计令牌与 ADR 的格式。安装依赖后通过 Husky 运行 lint-staged：JS 和测试先 `eslint --fix` 再 Prettier，JSON/Markdown/YAML/令牌先格式化。测试中的 `caughtErrors: none` 是有意配置：部分 `catch` 只需转成用户可见的通用错误，不记录底层异常详情。

`tests/accessibility.cjs` 用 `@axe-core/playwright` 扫描四个界面，并检查键盘焦点和减少动态效果。保留原有 269 项离线断言，再加上 8 项无障碍断言。`test:cloud` 用真实 Chromium、真实账号面板、真实 JAR 与隔离 H2 数据库验证 28 项云端契约。

`frontend-ci` 在 Node 20、Ubuntu 24.04 上安装锁定依赖和 Chromium，先检查 lint/格式，再运行离线测试。另一个 `Cross-repo browser contract` job 检出后端 `main`、编译打包并启动真实 JAR，运行同一套云端联调。后端仓库也有独立的 Spotless、Maven 验证与跨仓库契约 job。

## 边界

- axe 只证明测试过的页面和状态没有 serious/critical 违规；默认书架是零违规，其他页面仍有少量提示，不能等同于整套 WCAG 2.2 AA 认证。屏幕阅读器、实体手机和其他浏览器未手测。
- 云端 CI 验证的是最新 `main` 上的本机 JAR，不是已托管的公网云端服务。GitHub Pages 仍是纯静态离线站；公开演示账号不能存放个人真实数据。
- Husky 只在本地安装依赖后生效，不能替代服务端 CI 或代码评审。
- 漏洞治理目前只达到最小验证：`npm audit --omit=dev` 为 0，但完整审计仍对 `epubjs@0.3.93` 及 `@xmldom/xmldom` 依赖树报告 1 个 moderate 与 1 个 high。未在未验证兼容性的情况下强行升级或隐藏告警。
- 未新增中文 EPUB、本机自定义 EPUB 导入、真实公网部署、性能平台化或全部脚本一键格式化。这些是未完成/未采纳的范围，不应写成已交付。
