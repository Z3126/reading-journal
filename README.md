# 页间 · 我的阅读记录

[![frontend-ci](https://github.com/Z3126/reading-journal/actions/workflows/frontend.yml/badge.svg?branch=main)](https://github.com/Z3126/reading-journal/actions/workflows/frontend.yml)

页间是一个个人阅读管理网页：把想读、在读、已读的书放在同一张书架上，记录评分和读书笔记，也可以在浏览器里阅读三本英文公版 EPUB。前端用原生 HTML、CSS 和 JavaScript 写成，没有构建步骤。

在线访问：<https://z3126.github.io/reading-journal/>

项目最初是前端课程学习期间的练习，用来练 DOM 操作、表单校验、本地存储和响应式布局；后来在原有书架上补了数字阅览室（基于 EPUB.js）和可选的账号同步。云端部分依赖单独的 Java 后端仓库 [java-book-manager](https://github.com/z3126/java-book-manager)，本仓库不含后端代码，GitHub Pages 也不运行 Java 服务。不连接后端时，页面就是一个在本机浏览器里使用的离线工具。

## 功能

### 书架

- 首页统计全部、想读、在读、已读的藏书数量，并展示最近加入的在读图书。
- 每本书记录书名、作者、分类、阅读状态、1–5 星评分（可不评分）、最多 120 字的读书笔记和封面配色。
- 首次打开自带 8 本示例藏书（想读 3、在读 2、已读 3），可以直接修改或删除。
- 支持按状态筛选；按书名、作者、分类或笔记做多关键词搜索，多个关键词需要同时命中；按最近加入、书名或评分排序。
- 添加和编辑共用一张表单，书名和作者必填，格式错误提示在对应字段下方。删除前弹出确认框，并说明该书的笔记会一并删除。
- 书架保存在 localStorage，同一浏览器的多个标签页通过 `storage` 事件保持同步。存储被禁用或配额不足时给出提示；读到损坏的旧数据会先把原值备份到独立键，再回退到示例藏书。
- 支持把当前书架导出为带版本号的 JSON 文件（`yejian-books-YYYYMMDD.json`，含书名、作者、分类、状态、评分、笔记与封面色），也可以从自家导出文件或纯书目数组导入。导入逐项校验并按 ID 去重合并（同 ID 更新，其余追加），也可选择覆盖本机书架；写入失败会恢复原值，覆盖前还会在 `yejian-library-v1-import-backup` 留存上一版。无效文件不会改动现有书架。云端模式下可导出当前云书架；导入始终只写本机，不修改云端数据。
- 登录云端且本机有书时，会显示不遮挡操作的迁移提示条，可在确认框中预览并选择“合并到云端”或暂不迁移。合并以书名和作者匹配：内容一致跳过，有差异则更新云端条目，本地新增的书则创建；不会删除云端已有书目，单本失败可重试，成功后刷新云书架且重复执行结果一致。
- 支持键盘操作、清晰的 `:focus-visible` 焦点样式与语义化表单；检测到 `prefers-reduced-motion: reduce` 时关闭飞入、翻转等装饰动画和过渡。无障碍回归使用 axe-core，检查范围与已知局限见下文。

### 数字阅览室

- 内置三本英文公版书：_Alice's Adventures in Wonderland_（Gutenberg #11）、_Pride and Prejudice_（#1342）、_The Adventures of Sherlock Holmes_（#1661）。书籍和脚本随仓库提供，不依赖外部 CDN。
- 阅览室列表显示每本书已读到的百分比。进入后正文按分页方式单栏排版，可以按目录跳转章节，也可以上一页、下一页翻页。
- 键盘 ←、→ 翻页，Esc 关闭；焦点在输入框或笔记编辑区时不会触发翻页。阅读器打开时，Tab 焦点只在阅读器内循环。
- 在正文中选中一句话，可以写一段不超过 500 字的批注并保存为摘录。摘录列表支持修改批注和删除，摘录原文与位置不变；重新打开书时会恢复已保存的高亮。
- 阅读位置按 EPUB CFI 记录，同时保存百分比；再次打开同一本书会回到上次位置。翻页、关闭阅读器都会保存，离线模式延迟 300ms、云端模式延迟 750ms 防抖。
- 云端保存同一时间最多一个请求在途，期间的新位置只保留最新一份待提交快照，不累积 Promise 链；失败后按 1s、2s、4s、8s 指数退避最多重试 4 次，最后位置同时暂存在本机 `yejian-reader-pending-progress-v1`，下次在云端模式打开同一本书时自动补传；关闭阅读器或会话过期会清理计时器，旧请求的结果不再改写界面或本机暂存。
- 工具栏提供“小 / 中 / 大”三档字号，仅调整正文排版，保持当前阅读位置、进度和摘录不变，选择结果保存在本机。
- 手机宽度下，正文显示在上方，批注面板变成可收起的底部区域，也可以展开阅读。

### 可选云端书架

- 默认不连接后端。首次通过 `?api=` 指定后端时，页面不会自动保存地址或启用云端，而是在顶部显示规范化后的后端地址（同源保存为路径，跨源只保存 origin），用户点击“信任并连接”后才写入 `yejian-api-v1`；选择“保持离线”会移除地址栏参数且不写入配置。账号弹窗同样显示当前或待确认的后端地址；确认切换到不同后端时会清除旧后端的登录会话。确认后右上角会变成“本机离线 · 可登录”，点开账号弹窗可以登录或注册账号，也可以直接填入页面标明的公开演示账号 `demo` / `demo1234`。演示账号是共享的，只用于体验同步流程。
- 登录后显示云端书架，账号面板提供退出按钮。本机离线书架单独保留：登录不会自动把本机书籍上传到云端，需在迁移提示条确认后合并；登录后、退出登录或会话过期时，会把已加载的云端书架回流到本机离线书架：同 ID 的记录按云端刷新，同书名同作者的本机独立记录保留，云端独有的书追加，重复合并不会重复新增。本机写入失败时保留原值不做部分覆盖。
- 云端模式下，书内进度和摘录写入当前账号；离线模式保存的阅读进度在下次云端模式打开同一本书时按 `updatedAt` 较新者补传，离线摘录与批注暂不自动上传；服务端返回 401（会话过期或被撤销）时，前端清除本地会话并切回离线书架，同时提示重新登录。
- 注册需要 3–20 位字母、数字或下划线组成的用户名，1–30 字符的显示名，以及 8–72 个字符的密码（UTF-8 编码不超过 72 字节）。密码只随登录、注册请求发送，不写入 localStorage。

## 截图

截图由无头 Chrome 在本机离线模式下生成，使用的是仓库自带的示例数据，时间与摘录内容均为演示值。

| 桌面书架                                           | 数字阅览室                                               |
| -------------------------------------------------- | -------------------------------------------------------- |
| ![桌面书架首页](docs/screenshots/desktop-home.png) | ![数字阅览室](docs/screenshots/reading-room-desktop.png) |

| 桌面阅读器：分页正文与页边批注                     |
| -------------------------------------------------- |
| ![桌面阅读器](docs/screenshots/reader-desktop.png) |

| 手机书架                                      | 添加图书                                              | 手机阅读器                                        |
| --------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------- |
| ![手机书架](docs/screenshots/mobile-home.png) | ![添加图书弹窗](docs/screenshots/mobile-add-book.png) | ![手机阅读器](docs/screenshots/reader-mobile.png) |

| 手机数字阅览室                                              | 云端书架入口                                     |
| ----------------------------------------------------------- | ------------------------------------------------ |
| ![手机数字阅览室](docs/screenshots/reading-room-mobile.png) | ![账号弹窗](docs/screenshots/account-mobile.png) |

<details>
<summary>桌面书架完整页面截图</summary>

![桌面书架完整页面](docs/screenshots/desktop-full.png)

</details>

## 技术实现

- `index.html` 是单页入口，两个主视图为“我的书架”和“数字阅览室”，另有添加/编辑、删除确认、账号三个 `<dialog>` 弹窗。样式按依赖顺序加载 `css/tokens.css`、`css/styles.css`、`css/workspace.css`。页面通过 CSP `meta` 限定脚本只从自身来源加载（`script-src 'self'`，无 `unsafe-inline`），`object-src 'none'`、`base-uri 'self'`、`form-action 'self'`；为兼容 EPUB.js 的样式注入与本地 blob 资源，`style-src` 允许内联，图片与字体允许 `data:`/`blob:`，`frame-src` 允许 `self` 与 `blob:`，`connect-src` 允许任意 http/https 以支持用户填写的后端地址。
- `js/app.js` 是 330 行的薄入口，只装配并启动两个工作区。书架已拆为 `library-dom.js`（DOM 引用）、`library-store.js`（状态与持久化）、`library-view.js`（渲染）、`library-actions.js`（表单与交互）、`library-account.js`（账号）和 `library-transfer.js`（导入导出、云端迁移），全部是经典 IIFE 脚本，无需构建。
- `js/api.js`：封装 `fetch`。用 `?api=` 指定后端地址，规范化后先进入内存中的待确认状态，由用户确认后才保存，`?api=off` 清除配置；请求使用 `cache: "no-store"`、`credentials: "omit"`，需要认证时带 `Authorization: Bearer <token>`；收到 401 时清理会话并广播 `yejian:unauthorized`。
- `js/reader.js` 是薄入口，只装配并启动阅读器。`reader-core.js` 负责 EPUB 渲染、目录、翻页与字号，`reader-lifecycle.js` 管理打开与释放，`reader-progress.js` 管理位置、进度与云端提交，`reader-notes.js` 管理选区摘录、高亮与批注，`reader-dom.js` 与 `reader-room.js` 分别处理阅读器及阅览室界面。云端进度提交采用单请求在途加最新快照合并，失败有限退避并写本机待补传队列；加载或保存失败时在界面上显示状态，不会删除本机的离线书架。
- `js/ebooks.js`：三本内置 EPUB 的书目信息（书名、作者、分类、文件路径、中文简介等）。
- `css/tokens.css` 是唯一设计令牌来源（颜色、字体、阴影、圆角等）；`css/styles.css` 负责书架界面；`css/workspace.css` 负责数字阅览室、阅读器、账号弹窗等扩展界面。拆分取舍见 [ADR 0002](docs/adr/0002-classic-scripts-without-build.md)。
- 书目和笔记文字通过 `textContent` 写入页面，不拼接 HTML 字符串。页面没有使用框架，也没有 Service Worker；这里的“离线”指页面打开后数据保存在本机、不需要后端接口。

### 浏览器里的数据

| localStorage 键                       | 内容                                         |
| ------------------------------------- | -------------------------------------------- |
| `yejian-library-v1`                   | 离线书架：书目、状态、评分、笔记             |
| `yejian-library-v1-unreadable-backup` | 读取失败时备份的原始值                       |
| `yejian-library-v1-import-backup`     | 覆盖导入前自动保留的一版本机书架             |
| `yejian-reader-progress-v1`           | 离线阅读进度：EPUB CFI、百分比               |
| `yejian-reader-pending-progress-v1`   | 云端保存失败后暂存在本机、等待补传的最近进度 |
| `yejian-reader-notes-v1`              | 离线摘录、批注与对应位置                     |
| `yejian-reader-font-size-v1`          | 阅读器字号档位：`small`、`medium` 或 `large` |
| `yejian-api-v1`                       | 已保存的后端地址（相对路径或 origin）        |
| `yejian-session-v1`                   | 云端登录令牌、用户信息和过期时间             |

离线数据只属于当前浏览器、当前来源（协议、域名和端口）。换浏览器、换设备或换访问地址后看不到原来的离线书架，部署页面与 `http://localhost:5173` 的离线数据也互不相通。

### 与后端的分工

- 前端负责书架交互、离线存储、同步调用和错误提示；云端书目的增删改查、账号认证以及不同用户之间的数据隔离由 Java 后端完成。前端的长度、格式校验用于改善输入体验，不承担安全职责。
- 后端仓库：[java-book-manager](https://github.com/z3126/java-book-manager)。后端使用 Spring Boot 和 SQL 数据库，默认监听 8080 端口；本仓库不托管它，GitHub Pages 上也没有它。
- 安全边界：云端登录令牌由前端保存在 localStorage，没有单独的刷新令牌，过期或被撤销后回到离线模式。因为没有使用 HttpOnly Cookie，页面内一旦出现 XSS，令牌就可以被脚本读到；取舍与风险边界见 [ADR 0001](docs/adr/0001-session-token-in-localstorage.md)。这个账号服务是配合前端练习和作品展示的实现，不作为生产级身份服务使用。

### 关于 EPUB.js 的正文 iframe 与脚本边界

EPUB.js 会在阅读器容器里创建 iframe 来排版正文。阅读器在 `renderTo` 中显式传入 `allowScriptedContent: false`、`allowPopups: false`，EPUB.js 生成的 iframe 只带 `sandbox="allow-same-origin"`：书内脚本、内联事件处理器、`javascript:` 链接和弹窗都不能执行，而翻页、样式注入、选词、高亮和目录跳转仍正常。保留 `allow-same-origin` 是因为 EPUB.js 需要从父页面访问 iframe 文档来排版和标注；当前只加载三本随仓库分发的公版 EPUB，不支持用户导入自己的 EPUB，因此不为不可信 EPUB 做隔离承诺。将来若支持导入第三方 EPUB，应把正文迁移到独立来源（或移除 `allow-same-origin` 并验证 EPUB.js 兼容性）后再开放。

测试环境中 Chrome 会对 iframe 输出一条 `Permissions policy violation: unload is not allowed` 警告，不影响翻页、选词和进度保存；自动化测试会忽略这一条已知警告，其他控制台错误和页面异常都会让测试失败。阅读器测试会向内置 iframe 注入一段探测脚本，确认它被执行策略拦截。

## 目录

```
reading-journal/
├── index.html                  单页入口
├── css/
│   ├── tokens.css              共享设计令牌
│   ├── styles.css              书架界面
│   └── workspace.css           阅览室、阅读器、账号弹窗
├── js/
│   ├── app.js                  薄入口：装配两个工作区
│   ├── api.js                  云端接口封装
│   ├── ebooks.js               内置 EPUB 书目信息
│   ├── library-*.js            书架 DOM、存储、视图、交互、账号、迁移
│   ├── reader-*.js             阅读器核心、生命周期、进度、批注、阅览室
│   └── reader.js               薄入口：装配阅读器
├── assets/
│   ├── favicon.svg
│   ├── ebooks/                 三本英文公版 EPUB
│   └── vendor/                 EPUB.js、JSZip、VENDOR.json 来源与哈希清单
├── scripts/
│   ├── verify-vendor.cjs       校验 vendor 文件 SHA-256 与锁定 npm 包一致
│   └── prepare.cjs             CI/无 .git 时静默跳过的 husky 安装钩子
├── docs/screenshots/           README 中的截图
├── tests/
│   ├── reader-sync.cjs         同步合并、退避、关闭清理的纯逻辑回归
│   ├── e2e.cjs                 书架主流程测试
│   ├── reader.cjs              阅读器、摘录与账号入口测试
│   ├── migration.cjs           导入导出、迁移、无障碍与字号测试
│   ├── cloud-e2e.cjs           可选的真实后端联调验收
│   ├── accessibility.cjs       axe-core、键盘焦点与减少动效验收
│   └── browser.cjs             本地与 CI 共用的浏览器启动策略
├── docs/adr/                  架构取舍记录
├── .github/workflows/frontend.yml  离线验收、lint、格式与跨仓库云端契约
├── eslint.config.cjs          ESLint flat config
├── .prettierrc.json           Prettier 约定
├── .editorconfig              编辑器缩进与换行约定
├── .prettierignore            生成物与上游资源不参与格式化
├── .husky/pre-commit          lint-staged 本地门禁
├── CHANGELOG.md               版本记录
├── package.json
├── LICENSE
└── README.md
```

## 本地运行

运行页面只需任意能托管静态文件的本地服务器（例如 Python 3 自带的 `http.server`）。开发与测试脚本需要 Node.js 20 或更高版本（见 `package.json` 的 `engines.node`）。不要直接双击 `index.html`，通过 `file://` 打开时浏览器会拦截 EPUB 的读取请求。

```powershell
cd reading-journal
python -m http.server 5173
```

浏览器打开 <http://localhost:5173/?api=off>。`?api=off` 会清除浏览器里保存的后端地址，确保页面以离线模式启动并停止调用云端接口；不想要某个旧地址时也可以用它重置。不带 `?api=` 时，页面会沿用上一次保存的配置，没有配置则按离线模式运行。首次用 `?api=` 指定其他后端地址时，页面只会显示待确认的后端地址，点击顶部“信任并连接”后才保存并启用。

### 连接本地后端

1. 按 [java-book-manager 的说明](https://github.com/z3126/java-book-manager) 启动后端。默认地址是 `http://localhost:8080`，首次启动会创建演示账号 `demo` / `demo1234` 和示例数据。
2. 前端继续用上面的静态服务器，打开 <http://localhost:5173/?api=http://localhost:8080>，确认顶部显示的后端地址无误后点击“信任并连接”；选择“保持离线”则不会保存该地址。
3. 点右上角的“本机离线 · 可登录”，使用演示账号或新注册的账号登录，页面会切换到云端书架。

前端和后端在不同端口，后端默认只放行 `app.cors.allowed-origins` 中列出的精确来源（当前为 `http://localhost:5173`、`:3000`、`:8080`、`http://localhost`、`http://127.0.0.1:5500`、`:8080`、`http://127.0.0.1` 与 `https://z3126.github.io`），其他来源的预检会返回 403；静态服务器若换了端口，需要在启动后端时用 `APP_CORS_ALLOWED_ORIGINS` 把该来源加入允许列表。如果前端通过 HTTPS 访问，后端地址也必须是 HTTPS，否则浏览器会拦截混合内容。线上页面没有预设 API 地址，默认以离线模式使用；要在线上启用云端书架，需要准备一个可以从 HTTPS 访问的后端地址，再用 `?api=` 填入。

## 自动化测试

```powershell
npm install
npm run lint
npm run format:check
npm run test:all
```

`test:all` 不需要后端，会先运行 `npm run verify:vendor` 校验 `assets/vendor/` 中 EPUB.js、JSZip 与许可文件的 SHA-256 和锁定的 npm 包一致，再依次运行纯逻辑回归与四组浏览器测试。也可以分开运行：`npm run test:sync`（纯逻辑，不启动浏览器）、`npm test`（书架）、`npm run test:reader`（阅读器）、`npm run test:migration`（导入导出、迁移与字号）、`npm run test:a11y`（无障碍）。

浏览器测试默认使用 Playwright 锁定的无头 Chromium；找不到 Playwright 浏览器时会退回本机 Chrome，或用 `CHROME_PATH` 指定 Chromium 可执行文件。设置 `BROWSER=webkit` 可切换到 Playwright WebKit：先执行 `npx playwright install chromium webkit`，再运行 `BROWSER=webkit npm run test:all`（PowerShell 用 `$env:BROWSER = "webkit"`）。CI 的 `frontend-ci` 在 Node.js 20 上以 Chromium、WebKit 双矩阵运行同一套离线验收，并执行 lint、格式检查和 vendor 校验。截图输出到系统临时目录，不会写进仓库。

- `tests/reader-sync.cjs`：在 Node 中用内存存储、可控计时器和模拟 API 验证：云端书回流本机的合并规则与幂等、退避序列、单请求在途只保留最新位置、失败重试上限、关闭阅读器或会话过期后清理计时器且旧结果不改写状态、离线暂存按时间较新者补传。
- `tests/e2e.cjs`：桌面和手机视口下的书架主流程，包括首次打开时的示例数据、添加与编辑的校验和持久化、搜索、筛选、排序、删除确认与取消、手机宽度下的布局和触屏添加、空书架、损坏数据回退，以及整轮测试没有 JS 报错、`console.error` 或失败请求。
- `tests/reader.cjs`：从书架进入阅览室、打开真实 EPUB 后的分页、目录与进度、划词摘录和批注的新增、修改、删除、关闭后重开继续续读、手机宽度布局、无后端时的账号入口与演示账号展示（只检查界面，不发送登录请求）。
- `tests/migration.cjs`：JSON 导出字段、坏文件与非法字段拒绝、原书架在失败时保持不变、导入导出的跨页面回环、覆盖前备份、按 ID 合并或覆盖、本机迁移到内存模拟云端的幂等与部分失败重试、减少动画偏好、键盘焦点样式、三档字号保持阅读进度与刷新后保留，以及手机布局。
- `tests/accessibility.cjs`：用 `@axe-core/playwright` 检查默认书架、账号对话框、数字阅览室和打开后的阅读器；另外验证 `:focus-visible` 焦点轮廓和 `prefers-reduced-motion` 下的动效收敛。

WebKit 上有两处内核相关的测试跳过，跳过时会打印原因，对应断言仍由 Chromium 执行：自动化拖动选词时 WebKit 不向页面派发 `selectionchange`/`mouseup`，EPUB.js 收不到选区事件，因此划词摘录、批注增改删流程只在 Chromium 走完整交互；Playwright WebKit 的键盘导航不会让原生单选项匹配 `:focus-visible`，导入方式单选项的外层焦点轮廓由 Chromium 断言。

无障碍的 axe 扫描没有 serious/critical 违规；默认书架进一步达到零违规（含 moderate/minor）。其余页面仍有少量不阻塞使用的提示，不能据此宣称整站达到 WCAG AA。阅读器测试会打印一条已知的 EPUB.js iframe `unload` 权限策略警告，属于预期输出。

`npm run lint` 使用 ESLint 10 检查全部前端、测试与脚本，`npm run format:check` 检查 JS、测试、脚本、配置、设计令牌、工作流与 ADR。`npm install`/`npm ci` 会运行 `scripts/prepare.cjs`：在 CI（`CI` 环境变量存在）、`HUSKY=0` 或没有 `.git` 目录时静默跳过；本地开发检出且已安装 husky 时启用 pre-commit 钩子并运行 lint-staged。远端 CI 与 GitHub Pages 的部署状态以 GitHub Actions 页面为准。

### 对接真实 Java 后端（可选）

先在同级仓库 `java-book-manager` 执行 `mvn package`，再在本仓库执行 `npm run test:cloud`。该脚本在系统临时目录启动打包好的 JAR，使用随机端口和独立 H2 文件库，不会访问已有开发数据；它通过真实账号面板注册随机读者，验收注册、云端空书架、新增带评分和笔记的书、保存并恢复 EPUB 阅读进度、退出后旧令牌失效、重新登录后数据仍在、匿名访问私有书目被拒绝，以及请求 `/v3/api-docs` 契约。需要 Java 17 或更高版本，也可用 `BACKEND_JAR` 和 `JAVA_EXE` 指定路径。这套测试需要真实 JAR，不在 `test:all` 中。

CI 的 `Cross-repo browser contract` job 会检出后端 `main`、打包 JAR，再运行同一套浏览器联调，因此前后端最新 `main` 的契约会被持续验证。它验证的是本机 Chromium 对真实 JAR 的端到端行为，不是公网部署的云端服务。

## 已知范围

- 只内置三本英文公版 EPUB，没有中文译本；暂不支持导入自己的 EPUB，因此阅读器的 iframe 沙箱边界只针对内置公版书，未提供面向不可信 EPUB 的隔离。字号仅提供小、中、大三档，不是任意字号或字体选择。
- 离线模式依赖 localStorage，没有 Service Worker；断网刷新页面取决于浏览器自身的缓存，需要跨设备使用时请通过云端账号。
- 离线书架与云端书架的双向合并只覆盖书籍信息：登录/退出时云端书回流本机（同 ID 刷新、同书名同作者的本机独立记录保留），本机独有的书仍需用户确认后才迁移到云端；JSON 导入导出不含阅读进度、摘录与批注，云端模式下导入只更新本机。
- 阅读进度有本机待补传队列：云端保存失败或离线期间保存的进度，在下次云端模式打开同一本书时按客户端 `updatedAt` 较新者补传，较旧的一方被忽略；不做多端 CFI 冲突合并，设备时钟偏差可能导致后写被忽略。离线摘录与批注不自动上传、不参与双向合并；演示账号为所有访问者共用。
- 登录令牌仍保存在 localStorage，没有 HttpOnly Cookie 或独立刷新令牌；CSP、`?api=` 确认和会话过期只是在当前无构建静态站下的缓解，同源 XSS 仍可读取令牌。完整取舍见 [ADR 0001](docs/adr/0001-session-token-in-localstorage.md)。
- 前端保持无构建的经典脚本（IIFE）与命名空间协作，未迁移到 Vite/ESM；取舍见 [ADR 0002](docs/adr/0002-classic-scripts-without-build.md)。
- 自动化测试覆盖 Playwright Chromium 与 WebKit（各含上述打印后跳过的内核相关断言），尚未覆盖 Firefox、真实 Safari 手测和实体手机；手机布局在测试中使用 390px 宽的视口。
- 后端默认使用本地开发与演示配置；GitHub Pages 只发布前端静态文件。
- 完整 `npm audit` 对锁定的 `epubjs@0.3.93` 及 `@xmldom/xmldom` 依赖树仍会报告 1 个 moderate 和 1 个 high，生产依赖审计为 0；它们不涉及账号令牌处理，但会随 EPUB 渲染器进入浏览器，需要在升级或替换并完成浏览器验证后再消除。
- 仓库只有 `frontend-ci` 的静态浏览器验收与本地 JAR 契约，不是真实公网账号、云端托管或移动端设备兼容性证明。

## 第三方资源与许可

- 本仓库代码以 MIT 许可发布，见 [LICENSE](LICENSE)。
- [EPUB.js](https://github.com/futurepress/epub.js) 0.3.93：BSD-2-Clause；[JSZip](https://github.com/Stuk/jszip) 3.10.2：MIT 或 GPL-3.0 双许可。页面直接加载 `assets/vendor/` 下的压缩脚本，不从 `node_modules` 或 CDN 加载；`package.json` 以精确版本声明同名 npm 包（`epubjs` 在 `dependencies`，`jszip` 在 `devDependencies`）仅用于来源核对与 `npm run verify:vendor` 比对。每个随仓库文件的 npm 来源、版本、许可、字节数与 SHA-256 记录在 [assets/vendor/VENDOR.json](assets/vendor/VENDOR.json)，另有 [assets/vendor/THIRD_PARTY.md](assets/vendor/THIRD_PARTY.md) 与同目录的 `epubjs-LICENSE.txt`。
- 三本英文书来自 Project Gutenberg（#11、#1342、#1661），原作在美国属于公有领域。页面上的中文书名、作者名、分类与简介是为本项目整理的文字，不是 EPUB 的译文；各书保留了原始版权与许可页。
