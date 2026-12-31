# ORIS

**ORIS**为辞渊计划（Project Lexicon Infiniti）的前端部分：RPC管理局中文维基的搜索界面。14个静态页面，无构建步骤。
> 本仓库**只含前端**。页面通过同源 `/multi-search` 网关读取数据，需要后端服务配合；只部署本仓库不会产生数据。

## 版本
- 前端（CalVer）：**ORIS-261231.1**
- 组合发布号：**Project Lexicon Infiniti release-261231.1**
- 对应后端：**ConWorm v0.1.1**（不在此仓库）
**0.x不承诺兼容**：在后端0.2提供对外 `/api/v1` 并开始API兼容承诺之前，页面契约与数据结构都可能变化。

## 目录
- `*.html` — 14个页面（9个根页面 + `tools/` 5个工具页）
- `shared/` — 共享模块：`api.js`、`search.js`（查询通道与 `safeExternalUrl`）、`shell.js`（导航／外壳）、`tools.js`、`diff.js`、`contests.js`、`official-tags.js`
- `common.css` — 共享样式
- `vendor/` — 本地托管依赖（Vue 3、ECharts、MeiliSearch）
- `favicon.png`、`header-logo.png`、`light-off.svg`、`light-on.svg` — 站点图标与主题切换图
- `assets/contests/` — 3张竞赛底图：`2026akicon.jpg`、`queenmaker-event.png`、`return-to-pasta-creepy-contest.jpg`（来源与许可见 `THIRD_PARTY_NOTICES.md`）
- `LICENSE`、`THIRD_PARTY_NOTICES.md` — 分层许可声明与第三方声明；`CHANGELOG.md` — 变更记录

## 部署与运行
- 把本目录作为站点根目录同源提供（例如nginx `root /srv/oris-web;`）。
- 页面通过同源 `POST /multi-search` 网关访问搜索后端（请求体上限16k）；需要相应网关与数据服务。
- 无构建、无包管理器：直接静态托管即可；通过 `file://` 打开无法加载ES module。
- MPA路由使用 `try_files $uri $uri/ =404;`：不存在的路径返回404，不回落首页。

### 反向代理与密钥边界
- 反向代理**只**放行 `POST /multi-search`（拒绝其它方法），请求体上限16k，并在网关层注入**只读Search-Only Key**（占位符 `<SEARCH_ONLY_API_KEY>`）。
- 浏览器端不持有密钥（`shared/search.js` 中 `apiKey: ""`）。**严禁**暴露后端管理端口或管理API，严禁在网关或前端使用Master / Admin等高权限密钥。
- 建议响应头：`X-Content-Type-Options: nosniff`、`X-Frame-Options: SAMEORIGIN`、`Referrer-Policy: strict-origin-when-cross-origin`。

### CSP
推荐指令：
`default-src 'self'; script-src 'self' 'sha256-<14个内联脚本哈希>' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' https://www.wikidot.com https://d2qhngyckgiutd.cloudfront.net data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'self'; form-action 'self'`
- 14个页面各有一段内联 `<script type="module">`。对标签内脚本原文按UTF-8做 SHA-256、base64编码，以 `'sha256-…'` 加入 `script-src`（换行归一为LF）；任何内联模块脚本改动（含注释）都要重算并同步14/14。本仓库不含部署侧CSP配置。
- **当前必需 `'unsafe-eval'`**：`vendor/vue.global.prod.js` 是含运行时模板编译器的Vue全局构建，模板编译调用 `Function()`。样式使用内联 `<style>` 与 `:style`，故 `style-src` 需要 `'unsafe-inline'`。这是已知的CSP弱点；**未来版本**计划把14页内联模块脚本外提为同源 `.js` 并改用预编译渲染函数 + `vue.runtime.global.prod.js`，以消除 `'unsafe-eval'`。
- 用户明细页头像由浏览器直接请求 `https://www.wikidot.com/avatar.php?userid=<id>`（可重定向到 `https://d2qhngyckgiutd.cloudfront.net`），带 `referrerpolicy="no-referrer"`；这是全站唯一自动发往第三方的图片请求（会暴露访客IP），故 `img-src` 放行这两个域。

## License
本项目采用**分层授权**：
- **原创前端代码**（HTML、CSS与 JavaScript等原创部分）适用**Apache License 2.0**，全文见 [`LICENSE`](LICENSE)。
- 除另有说明外，**文案、数据文字、图片与视觉素材**（含源自RPC管理局中文分部维基的竞赛文案、官方标签清单、站点图标等）适用 **CC BY-SA 3.0**，详见 [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md)；使用或转载时请署名原站及原作者并以相同方式共享。
- 第三方依赖（Vue、ECharts、Meilisearch等）适用各自许可证。
本项目是社区只读检索前端，不代表RPC管理局中文分部维基、原站或原作者立场。数据与内容来源：https://rpc-wiki-cn.wikidot.com 。
