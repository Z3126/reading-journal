# ADR 0001：可选云端会话的令牌保存在 localStorage

- 状态：已接受
- 日期：2026-12-27（2027-01-01 补充缓解措施与残余风险）
- 适用代码：`js/api.js` 中的 `yejian-session-v1`

## 背景

页间首先是离线可用的静态网站，部署在 GitHub Pages。云端同步是可选项，由用户通过页面参数 `?api=` 显式配置后端地址，或点击登录后才启用；不配置时页面不发起云端请求。

前端与 Java 后端不同源：页面通常来自 `https://z3126.github.io`，本机后端是 `http://localhost:8080`，也可以是部署的其他 HTTPS 地址。因此不能依赖“同站 Cookie 自动附带”的方式完成认证，跨域请求的成本也更高。

## 决定

登录或注册成功后，把服务端返回的 `token`、`expiresAt`、`user` 放进 `localStorage` 的 `yejian-session-v1`。访问受保护接口时使用 `Authorization: Bearer <token>`。退出时清除这个条目；页面不保存密码。默认不启用云端，离线书库与阅读数据保存在独立的 `localStorage` 键中。

选择它，是因为这种存储与现有无构建步骤的原生前端、GitHub Pages 托管和跨域本地后端相容。测试还需要验证登录、退出、过期、令牌被撤销后的回退，而 `localStorage` 的读写行为简单、可观察。

## 风险边界与约束

`localStorage` 对同源 JavaScript 可读，所以只要发生**同源 XSS**，令牌就可能被读取。防护重点是阻止脚本注入，而不是假设它能避开 XSS：

- 书籍、作者、笔记等用户文本写入 DOM 时应使用 `textContent` 或安全的文本节点，不能拼成 `innerHTML`。阅读器渲染的是随仓库提供的公版 EPUB，属于受信任的静态资源；导入的第三方 EPUB 若将来加入，必须独立评估脚本与 XSS 风险。
- 页面不应引入未知的第三方脚本或不可控 CDN。样式、阅读器和依赖均随仓库部署。
- 令牌有服务端过期时间，前端看到过期会清除会话；后端按令牌校验用户与角色，不把界面隐藏当作授权控制。令牌撤销或过期时，云端调用返回 401，前端清除本地会话并回到离线书架。
- `localStorage` 不用于存放密码。演示账号是公开的共享账号，不能写入个人真实数据。
- 这是面向个人工具与求职演示的取舍，不是面向高价值账户体系的最终方案。若未来支持第三方 EPUB、用户上传 HTML 或敏感数据，应改成后端设置 `HttpOnly`、`Secure`、`SameSite` Cookie，并同时设计 CSRF 防护、CORS `credentials` 与会话撤销。

## 其他方案的代价

`sessionStorage` 也能避开跨站自动发送，但关闭标签页即失效，不能支持“下次打开继续同步”。`HttpOnly` Cookie 能降低 XSS 读取令牌的风险，却要改变前后端认证与跨域配置，并在不同站点的 Cookie 策略下不稳定；当前选择没有承担这部分复杂度，同时明确记录它的边界。

## 补充：来源确认、CSP 与残余风险

2027-01-01 的整改没有改变令牌的存放位置，而是在同一决定下补了三层缓解：

1. `?api=` 不再静默写入 `localStorage`。地址规范化后先进入内存中的待确认状态，顶部横条与账号弹窗显示将要连接的后端来源（同源保存为路径，跨源保存为 origin）；用户点击“信任并连接”后才保存并启用登录，点击“保持离线”会移除地址栏参数且不写入配置。确认切换到不同后端时，旧后端的会话会被清除，避免把旧令牌发给新地址。
2. `index.html` 增加 CSP：`script-src 'self'` 不包含 `unsafe-inline` 或 `unsafe-eval`，`object-src 'none'`、`base-uri 'self'`、`form-action 'self'`。为兼容 EPUB.js 向正文 iframe 注入样式和本地 blob/data 资源，`style-src` 仍需 `'unsafe-inline' blob:`，`img-src`/`font-src` 允许 `data:`/`blob:`，`connect-src` 允许任意 http/https 以支持用户填写的后端地址。因此 CSP 能阻断内联脚本注入、插件与基址劫持，但不是完整的数据外带防线；同一来源的 XSS 仍然可以读取 `localStorage` 中的令牌，也可以把数据发往任意 http/https 地址。
3. 正文 iframe 关闭书内脚本与弹窗（见 README 的脚本边界说明）；当前只加载随仓库分发的三本公版 EPUB，不支持用户导入 EPUB，因此不存在把不可信书稿交给同一来源渲染的入口。

残余风险：令牌仍对同源 JavaScript 可读；后端逐请求校验令牌、过期与撤销，前端 401 时清除会话并退回离线书架。若以后支持用户上传 EPUB、HTML 片段或第三方脚本，或接入高价值账号，应先迁移到后端设置的 `HttpOnly`、`Secure`、`SameSite` Cookie，并配套 CSRF 防护、CORS `credentials` 与会话轮换，而不是继续叠加前端约束。
