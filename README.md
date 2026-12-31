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
- 工具栏提供“小 / 中 / 大”三档字号，仅调整正文排版，保持当前阅读位置、进度和摘录不变，选择结果保存在本机。
- 手机宽度下，正文显示在上方，批注面板变成可收起的底部区域，也可以展开阅读。

### 可选云端书架

- 默认不连接后端。配置了 API 地址后，右上角会变成“本机离线 · 可登录”，点开账号弹窗可以登录或注册账号，也可以直接填入页面标明的公开演示账号 `demo` / `demo1234`。演示账号是共享的，只用于体验同步流程。
- 登录后显示云端书架，账号面板提供退出按钮。本机离线书架单独保留：登录不会把本机书籍上传到云端，退出后页面回到原来的离线书架。
- 云端模式下，书内进度和摘录写入当前账号；服务端返回 401（会话过期或被撤销）时，前端清除本地会话并切回离线书架，同时提示重新登录。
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

- `index.html` 是单页入口，两个主视图为“我的书架”和“数字阅览室”，另有添加/编辑、删除确认、账号三个 `<dialog>` 弹窗。样式按依赖顺序加载 `css/tokens.css`、`css/styles.css`、`css/workspace.css`。
- `js/app.js` 是 330 行的薄入口，只装配并启动两个工作区。书架已拆为 `library-dom.js`（DOM 引用）、`library-store.js`（状态与持久化）、`library-view.js`（渲染）、`library-actions.js`（表单与交互）、`library-account.js`（账号）和 `library-transfer.js`（导入导出、云端迁移），全部是经典 IIFE 脚本，无需构建。
- `js/api.js`：封装 `fetch`。用 `?api=` 配置后端地址，同源地址保存为相对路径，跨源地址保存为 origin，`?api=off` 清除配置；请求使用 `cache: "no-store"`、`credentials: "omit"`，需要认证时带 `Authorization: Bearer <token>`；收到 401 时清理会话并广播 `yejian:unauthorized`。
- `js/reader.js` 是 177 行的薄入口，只装配并启动阅读器。`reader-core.js` 负责 EPUB 渲染、目录、翻页与字号，`reader-lifecycle.js` 管理打开与释放，`reader-progress.js` 管理位置、进度与云端串行提交，`reader-notes.js` 管理选区摘录、高亮与批注，`reader-dom.js` 与 `reader-room.js` 分别处理阅读器及阅览室界面。云端模式用 Promise 链串行提交进度，避免翻页过快时旧位置覆盖新位置；加载或保存失败时在界面上显示状态，不会删除本机的离线书架。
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
| `yejian-reader-notes-v1`              | 离线摘录、批注与对应位置                     |
| `yejian-reader-font-size-v1`          | 阅读器字号档位：`small`、`medium` 或 `large` |
| `yejian-api-v1`                       | 已保存的后端地址（相对路径或 origin）        |
| `yejian-session-v1`                   | 云端登录令牌、用户信息和过期时间             |

离线数据只属于当前浏览器、当前来源（协议、域名和端口）。换浏览器、换设备或换访问地址后看不到原来的离线书架，部署页面与 `http://localhost:5173` 的离线数据也互不相通。

### 与后端的分工

- 前端负责书架交互、离线存储、同步调用和错误提示；云端书目的增删改查、账号认证以及不同用户之间的数据隔离由 Java 后端完成。前端的长度、格式校验用于改善输入体验，不承担安全职责。
- 后端仓库：[java-book-manager](https://github.com/z3126/java-book-manager)。后端使用 Spring Boot 和 SQL 数据库，默认监听 8080 端口；本仓库不托管它，GitHub Pages 上也没有它。
- 安全边界：云端登录令牌由前端保存在 localStorage，没有单独的刷新令牌，过期或被撤销后回到离线模式。因为没有使用 HttpOnly Cookie，页面内一旦出现 XSS，令牌就可以被脚本读到；取舍与风险边界见 [ADR 0001](docs/adr/0001-session-token-in-localstorage.md)。这个账号服务是配合前端练习和作品展示的实现，不作为生产级身份服务使用。

### 关于 EPUB.js 的 off-canvas iframe

EPUB.js 会在阅读器容器里创建 iframe 来排版正文。测试环境中 Chrome 会对 iframe 输出一条 `Permissions policy violation: unload is not allowed` 警告，不影响翻页、选词和进度保存；自动化测试会忽略这一条已知警告，其他控制台错误和页面异常都会让测试失败。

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
│   └── vendor/                 EPUB.js、JSZip 及第三方许可说明
├── docs/screenshots/           README 中的截图
├── tests/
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
├── .husky/pre-commit          lint-staged 本地门禁
├── CHANGELOG.md               版本与整改记录
├── package.json
├── LICENSE
└── README.md
```

## 本地运行

需要 Python 3（或任意能托管静态文件的本地服务器）。不要直接双击 `index.html`，通过 `file://` 打开时浏览器会拦截 EPUB 的读取请求。

```powershell
cd reading-journal
python -m http.server 5173
```

浏览器打开 <http://localhost:5173/?api=off>。`?api=off` 会清除浏览器里保存的后端地址，确保页面以离线模式启动并停止调用云端接口；不想要某个旧地址时也可以用它重置。不带 `?api=` 时，页面会沿用上一次保存的配置，没有配置则按离线模式运行。

### 连接本地后端

1. 按 [java-book-manager 的说明](https://github.com/z3126/java-book-manager) 启动后端。默认地址是 `http://localhost:8080`，首次启动会创建演示账号 `demo` / `demo1234` 和示例数据。
2. 前端继续用上面的静态服务器，打开 <http://localhost:5173/?api=http://localhost:8080>。
3. 点右上角的“本机离线 · 可登录”，使用演示账号或新注册的账号登录，页面会切换到云端书架。

前端和后端在不同端口，后端只对本机来源（`localhost`、`127.0.0.1` 的任意端口）和 `https://z3126.github.io` 开放跨域，其他来源会返回 403。如果前端通过 HTTPS 访问，后端地址也必须是 HTTPS，否则浏览器会拦截混合内容。线上页面没有预设 API 地址，默认以离线模式使用；要在线上启用云端书架，需要准备一个可以从 HTTPS 访问的后端地址，再用 `?api=` 填入。

## 自动化测试

```powershell
npm install
npm run lint
npm run format:check
npm run test:all
```

也可以分开运行：`npm test` 只跑书架测试，`npm run test:reader` 只跑阅读器测试，`npm run test:migration` 只跑增强功能测试，`npm run test:a11y` 只跑无障碍测试。这四组测试不需要后端，会自动启动临时静态服务器和无头 Chromium。建议先执行 `npx playwright install chromium` 安装锁定版本浏览器；脚本也会优先使用 Playwright 浏览器，找不到时可退回本机 Chrome，或用环境变量 `CHROME_PATH` 指定可执行文件。CI 使用 Node.js 20 和 Playwright Chromium。截图输出到系统临时目录，不会写进仓库。

- `tests/e2e.cjs`：桌面和手机视口下的书架主流程，包括首次打开时的示例数据、添加与编辑的校验和持久化、搜索、筛选、排序、删除确认与取消、手机宽度下的布局和触屏添加、空书架、损坏数据回退，以及整轮测试没有 JS 报错、`console.error` 或失败请求。
- `tests/reader.cjs`：从书架进入阅览室、打开真实 EPUB 后的分页、目录与进度、划词摘录和批注的新增、修改、删除、关闭后重开继续续读、手机宽度布局、无后端时的账号入口与演示账号展示（只检查界面，不发送登录请求）。
- `tests/migration.cjs`：JSON 导出字段、坏文件与非法字段拒绝、原书架在失败时保持不变、导入导出的跨页面回环、覆盖前备份、按 ID 合并或覆盖、本机迁移到内存模拟云端的幂等与部分失败重试、减少动画偏好、键盘焦点样式、三档字号保持阅读进度与刷新后保留，以及手机布局。
- `tests/accessibility.cjs`：用 `@axe-core/playwright` 检查默认书架、账号对话框、数字阅览室和打开后的阅读器；另外验证 `:focus-visible` 焦点轮廓和 `prefers-reduced-motion` 下的动效收敛。

当前版本的测试结果（2026-12-31，Node.js + 本机 Chrome 实测）：

| 测试文件                  | 断言数 | 结果 |
| ------------------------- | ------ | ---- |
| `tests/e2e.cjs`           | 104    | 通过 |
| `tests/reader.cjs`        | 31     | 通过 |
| `tests/migration.cjs`     | 134    | 通过 |
| `tests/accessibility.cjs` | 8      | 通过 |
| 离线合计                  | 277    | 通过 |

无障碍的四项 axe 扫描没有 serious/critical 违规；默认书架进一步达到零违规（含 moderate/minor）。其余页面仍有少量不阻塞使用的提示，不能据此宣称整站达到 WCAG AA。阅读器测试会打印一条已知的 ePub.js iframe `unload` 权限策略警告，属于预期输出。

`npm run lint` 使用 ESLint 10 检查全部前端与测试脚本，`npm run format:check` 检查全部 JS、测试、配置、设计令牌与 ADR。`npm install` 会通过 Husky 启用 pre-commit 钩子，对暂存文件运行 lint-staged；如果只克隆了仓库、尚未安装依赖，则钩子尚未启用。这里“本机实测”指当前工作区生成的离线证据，远端 CI 是否同步通过以 GitHub Actions 页面为准。

### 对接真实 Java 后端（可选）

先在同级仓库 `java-book-manager` 执行 `mvn package`，再在本仓库执行 `npm run test:cloud`。该脚本在系统临时目录启动打包好的 JAR，使用随机端口和独立 H2 文件库，不会访问已有开发数据；它通过真实账号面板注册随机读者，验收注册、云端空书架、新增带评分和笔记的书、保存并恢复 EPUB 阅读进度、退出后旧令牌失效、重新登录后数据仍在、匿名访问私有书目被拒绝，以及请求 `/v3/api-docs` 契约。需要 Java 17 或更高版本，也可用 `BACKEND_JAR` 和 `JAVA_EXE` 指定路径。此测试是联调验收：2026-12-31 实测 **28 项断言通过**，不包含在上面 277 项离线断言里。

CI 的 `Cross-repo browser contract` job 会检出后端 `main`、打包 JAR，再运行同一套 28 项浏览器联调，因此后端与前端的最新 `main` 契约会被持续验证。它验证的是本机 Chromium 对真实 JAR 的端到端行为，不是公网部署的云端服务。

## 已知范围

- 只内置三本英文公版 EPUB，没有中文译本；暂不支持导入自己的 EPUB。字号仅提供小、中、大三档，不是任意字号或字体选择。
- 离线模式依赖 localStorage，没有 Service Worker；断网刷新页面取决于浏览器自身的缓存，需要跨设备使用时请通过云端账号。
- 离线书架与云端书架仍是两个独立数据源。登录提示只把本机书籍合并到云端；退出登录不会复制云端内容到本机。JSON 导入导出针对书籍信息，不包含阅读进度、摘录与批注；云端模式导入只更新本机，离线期间的阅读进度和摘录也不会在下次登录时自动上传。
- 云端阅读进度以最后一次提交为准，没有多端冲突合并；演示账号为所有访问者共用。
- 自动化测试只覆盖本机 Chrome，尚未覆盖其他浏览器和实体手机；手机布局在测试中使用 390px 宽的视口。
- 后端默认使用本地开发与演示配置；GitHub Pages 只发布前端静态文件。
- `npm audit --omit=dev` 当前为 0；完整 `npm audit` 对本项目锁定的 `epubjs@0.3.93` 及 `@xmldom/xmldom` 依赖树仍报告 1 个 moderate 和 1 个 high，不能据此宣称依赖零漏洞。它们不涉及账号令牌处理，但仍会随 EPUB 渲染器进入浏览器，需要在升级或替换验证后再消除。
- 仓库只有 `frontend-ci` 的静态浏览器验收与本地 JAR 契约，不是真实公网账号、云端托管或移动端设备兼容性证明。

## 第三方资源与许可

- 本仓库代码以 MIT 许可发布，见 [LICENSE](LICENSE)。
- [EPUB.js](https://github.com/futurepress/epub.js) 0.3.93：BSD-2-Clause；[JSZip](https://github.com/Stuk/jszip) 3.10.2：MIT 或 GPL-3.0 双许可。压缩后的脚本放在 `assets/vendor/`，来源、版本和许可见 [assets/vendor/THIRD_PARTY.md](assets/vendor/THIRD_PARTY.md) 以及同目录的 `epubjs-LICENSE.txt`。
- 三本英文书来自 Project Gutenberg（#11、#1342、#1661），原作在美国属于公有领域。页面上的中文书名、作者名、分类与简介是为本项目整理的文字，不是 EPUB 的译文；各书保留了原始版权与许可页。
