# 更新记录

## [1.2.0] - 2027-01-01

### 安全与边界

- `?api=` 指定的后端地址不再静默写入 localStorage：页面先展示规范化后的来源，用户点击“信任并连接”后才保存并启用；选择“保持离线”会移除地址栏参数且不写入配置，确认切换到不同后端会清除旧后端的登录会话。账号弹窗同时展示当前或待确认的后端地址。
- `index.html` 增加 CSP：`script-src 'self'`（不放开内联脚本）、`object-src 'none'`、`base-uri 'self'`、`form-action 'self'`；为兼容 EPUB.js 的样式注入与本地 blob 资源，`style-src` 保留内联，图片与字体允许 `data:`/`blob:`，`frame-src` 允许 `self` 与 `blob:`，`connect-src` 允许 http/https 以支持用户填写的后端。
- 阅读器中书内 iframe 显式关闭 `allowScriptedContent`、`allowPopups`，只保留 `allow-same-origin`：书内脚本、内联事件处理器与弹窗不能执行，翻页、选词、高亮与目录跳转保持可用。当前仍不支持用户导入 EPUB，不为不可信 EPUB 提供隔离承诺。
- ADR 0001 补充说明 localStorage 令牌在 CSP、来源确认与会话过期下的缓解和残余风险。

### 同步与恢复

- 云端进度保存改为单请求在途、只保留最新待提交快照，不再累积 Promise 链；失败按 1s、2s、4s、8s 指数退避最多重试 4 次，关闭阅读器或会话过期时清理计时器，旧请求的结果不再改写界面状态或本机暂存。
- 保存失败或离线期间的阅读进度写入本机 `yejian-reader-pending-progress-v1`，下次云端模式打开同一本书时按 `updatedAt` 较新者补传。
- 登录加载云端书架、退出登录或会话过期时，把云端书回流到本机离线书架：同 ID 记录按云端刷新，同书名同作者的本机独立记录保留，云端独有的书追加，重复合并不会重复新增；本机写入失败时不部分覆盖。合并逻辑是纯函数并有独立回归测试。
- 修复关闭阅读器后，仍在加载的章节因 EPUB.js 置空 `section.hooks` 在 WebKit 上抛出 `TypeError` 的问题。

### 依赖、工具与跨浏览器

- `epubjs@0.3.93` 与 `jszip@3.10.2` 在 `package.json` 中精确声明（`epubjs` 在 `dependencies`，`jszip` 在 `devDependencies`），页面运行时仍加载 `assets/vendor/` 中的文件；新增 `assets/vendor/VENDOR.json` 记录来源、版本、许可、字节数与 SHA-256，`npm run verify:vendor` 重新计算并核对，已接入 `test:all` 与 CI。
- `engines.node` 设为 `>=20`，CI 使用 Node.js 20；`prepare` 改为 `scripts/prepare.cjs`，在 CI、`HUSKY=0` 或无 `.git` 目录时静默跳过，本地开发检出才启用 husky。
- CI 离线验收增加 WebKit 矩阵（Chromium、WebKit），测试启动器支持 `BROWSER=webkit`；新增 `.editorconfig`。
- 云端联调测试改为在后端默认允许的本地来源端口启动静态服务器，适配后端按精确来源校验 CORS 的行为。
- 新增 ADR 0004 记录云端书回流、进度待补传与冲突策略。

### 测试

- 新增 `tests/reader-sync.cjs`：不启动浏览器的回归，覆盖云端书回流合并与幂等、退避序列、单请求在途只保留最新位置、失败重试上限、关闭与会话过期后的清理，以及离线暂存的较新者补传。
- `tests/reader.cjs` 增加 iframe 脚本拦截探测、沙箱属性断言与真实鼠标拖选；`tests/migration.cjs` 与测试启动器适配 WebKit 与端到端流程。WebKit 上两项内核相关的断言在打印原因后跳过，对应断言仍由 Chromium 执行：自动化拖选不触发页面 `selectionchange`/`mouseup`，以及键盘导航下原生单选项不匹配 `:focus-visible`。

### 已知限制

- 双向合并只覆盖书籍信息；阅读进度按客户端 `updatedAt` 较新者补传，不做多端 CFI 冲突合并，设备时钟偏差可能让后写被忽略；离线摘录与批注不自动上传，也不参与双向合并。详见 ADR 0004。
- 登录令牌仍保存在 localStorage，没有 HttpOnly Cookie 或独立刷新令牌；CSP、来源确认和会话过期只是当前无构建静态站下的缓解，同源 XSS 仍可读取令牌。
- 仅内置三本英文公版 EPUB，不支持用户导入自己的 EPUB。
- 前端保持无构建的经典脚本（IIFE）与命名空间协作，未迁移到 Vite/ESM（评估见 ADR 0002）。
- 自动化测试覆盖 Chromium 与 WebKit（含上述已知跳过），尚未覆盖 Firefox、真实 Safari 手测与实体手机。
- 完整 `npm audit` 仍对 `epubjs@0.3.93`/`@xmldom/xmldom` 依赖树报告 1 个 moderate 和 1 个 high；`npm audit --omit=dev` 为 0。

## [1.1.0] - 2026-12-31

### 新增

- 导出 JSON、校验并导入（覆盖或按 ID 合并），覆盖与合并前保留本机备份；坏文件不改动现有书架。
- 登录后的本机到云端合并非阻塞迁移：按书名与作者匹配、同 ID 不覆盖云端独有字段、单本失败可重试、重复执行幂等。
- 阅读器三档字号并保持当前 CFI、进度与刷新后偏好。
- `tests/accessibility.cjs`：axe-core 扫描、`:focus-visible` 和 `prefers-reduced-motion` 回归。
- 真实 JAR 的云端浏览器契约测试与前端跨仓库 CI。

### 变更

- `app.js` 与 `reader.js` 拆为薄入口及职责单一的 `library-*.js`、`reader-*.js` 模块，全部实现文件不超过 500 行。
- 设计令牌集中到 `css/tokens.css`；书架与扩展样式只引用变量。
- 静态检查采用 ESLint 10，格式采用 Prettier 3；Husky + lint-staged 在本地提交前运行。
- 修正字号变化、云端登出、导入合并及快速翻页等边界，增加可读状态提示与无效数据保护。

### 已知限制

- 仅 Chromium 自动化；未覆盖 WebKit 与实体手机。
- 仅三本英文公版 EPUB，暂不支持用户导入自己的 EPUB。
- 完整 `npm audit` 有 1 个 moderate 与 1 个 high（`epubjs`/`@xmldom/xmldom` 依赖树），生产依赖审计为 0。
- GitHub Pages 仅托管离线前端；云端依赖单独后端。
