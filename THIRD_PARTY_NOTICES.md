# ORIS第三方与来源声明
本仓库的许可分层见 [LICENSE](LICENSE)：原创前端代码为Apache-2.0；文案、数据文字、图片与视觉素材除另有说明外为CC BY-SA 3.0（例外见第二节）。`vendor/` 下第三方依赖适用各自的原许可证，不属于上述原创代码或CC BY-SA内容的授权范围。
## 一、第三方依赖
| 组件 | 版本 | 许可证 | 版权与文件 |
| --- | --- | --- | --- |
| Vue | 3.5.13 | MIT | Copyright (c) 2018-present Yuxi (Evan) You and Vue contributors；`vendor/vue.global.prod.js` 保留原版权头 |
| Apache ECharts | 5.6.0 | Apache License 2.0 | `vendor/echarts.min.js` 保留原版权头；内嵌的Microsoft TypeScript helper与 ZRender许可声明见原文件 |
| meilisearch-js | 0.60.0 | MIT | Copyright (c) 2020 Meili；`vendor/meilisearch.v0.60.0.bundle.js` 文件头已补齐MIT声明，`vendor/meilisearch.esm.js` 为兼容垫片 |
### MIT License
Copyright (c) 2020 Meili
Copyright (c) 2018-present Yuxi (Evan) You and Vue contributors

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions: The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

ECharts的 Apache License 2.0全文见本仓库 `LICENSE`；`vendor/echarts.min.js` 内嵌组件的版权/许可声明保留在原文件注释中。
## 二、源自维基的文本、数据与视觉素材（CC BY-SA 3.0）
除另有说明外，本仓库的文案、数据文字、图片与视觉素材按CC BY-SA 3.0共享（ https://creativecommons.org/licenses/by-sa/3.0/deed.zh-hans ）。其中源自RPC管理局中文分部维基（ https://rpc-wiki-cn.wikidot.com ）的部分，版权归原站各原作者。`shared/contests.js`、`shared/official-tags.js` 等文件内源自维基的文本与数据按CC BY-SA 3.0授权；这些文件中的原创程序代码仍适用Apache License 2.0。
- `shared/contests.js`：竞赛文案与赛程数据，来源为上述维基的竞赛归档页与7个竞赛页（`2026akicon`、`halloween-contest-2025`、`return-to-pasta-creepy-contest`、`queenmaker-event`、`autumn-contest-2019`、`2019-contest-1`、`logo-contest-2019`）。
- `shared/official-tags.js`：官方标签清单，来源 https://rpc-wiki-cn.wikidot.com/tagging-guide （目前版本为2026-12-28摘录）。
- 站点视觉素材：`favicon.png`、`header-logo.png`、`light-off.svg`、`light-on.svg`（站点图标与主题切换图）。
## 三、源自外部的图片
- 竞赛底图 `assets/contests/2026akicon.jpg`、`assets/contests/return-to-pasta-creepy-contest.jpg`、`queenmaker-event.png`：对应竞赛页（`2026akicon`、`return-to-pasta-creepy-contest`、`queenmaker-event`）的题头图／内联背景。
- `2026akicon.jpg`源自 https://pixabay.com/photos/watch-dorsay-paris-time-of-day-502194 ，授权协议为CC0。
- `return-to-pasta-creepy-contest.jpg`源自 https://pixabay.com/zh/photos/thames-london-river-uk-city-541456 ，授权协议为CC0。
- `queenmaker-event.png`属于公有领域。
