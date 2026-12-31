# ADR 0002：无可视化构建的模块拆分与共享令牌

- 状态：已接受
- 日期：2026-12-31
- 适用代码：`js/app.js`、`js/reader.js`、`js/library-*.js`、`js/reader-*.js`、`css/tokens.css`

## 背景

项目直接在 GitHub Pages 上发布静态文件，没有打包器，也没有在本地保存页面后运行的构建步骤。最初书架逻辑集中在约 1300 行的 `app.js`，阅读器集中在约 1900 行的 `reader.js`，两份样式表各写自己的 `:root` 变量。随着导入导出、云端迁移、字号、无障碍与错误处理增多，文件难读、难以定位回归，改动也容易碰撞。

## 决定

把书架拆成 `library-dom`、`library-store`、`library-view`、`library-actions`、`library-account`、`library-transfer` 六个经典脚本，把阅读器拆成 `reader-core`、`reader-dom`、`reader-lifecycle`、`reader-progress`、`reader-notes`、`reader-room` 六个经典脚本。`app.js` 与 `reader.js` 保留为很小的启动入口。脚本仍用 IIFE 隔离作用域，只暴露显式协作的命名空间，不改为 ESM，不引入打包器，不改变页面加载方式或离线托管方式。

每个实现文件保持不超过 500 行。DOM 获取、状态持久化与渲染分离，导入导出与云端迁移只通过动作入口改变状态；阅读器的释放、进度提交与批注更新保持独立。颜色、字体、阴影、圆角等设计令牌统一放在 `css/tokens.css`，其余样式只引用变量。

## 后果

优点是可以单独审查每个状态转换和失败分支、便于测试和逐步阅读，部署仍是静态文件。代价是 `index.html` 需要按依赖顺序加载更多脚本，不能依赖打包器做 tree-shaking 或类型检查；异步状态仍需人工约束。新增脚本必须纳入 ESLint 与 Prettier 检查，避免再次出现巨型文件。

这不是“企业级微服务架构”，也没有把全部代码降到 500 行以内：它只约束本次拆出的实现文件，HTML、历史 CSS 与第三方压缩资源不在此列。
