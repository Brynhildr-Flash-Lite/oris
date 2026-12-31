// MeiliSearch 前端库本地托管入口（v0.60.0，npm 最新稳定版）
// 许可：meilisearch-js v0.60.0，MIT，Copyright (c) 2020 Meili；全文见 ../THIRD_PARTY_NOTICES.md。
// 说明：meilisearch-js 自 0.60.0 起将主类更名为 Meilisearch（小写 s），
// 不再导出旧名 MeiliSearch。前端 loadSdk() 仍按旧名检查，
// 故这里补一个别名导出作为兼容垫片；其余导出原样透传。
export * from "./meilisearch.v0.60.0.bundle.js";
export { Meilisearch as MeiliSearch } from "./meilisearch.v0.60.0.bundle.js";
