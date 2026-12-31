/* ================================================================
 * search.js — 查询通道共享模块（辞渊计划，无构建方案）
 * 内容：SDK 加载（meilisearch.esm.js 0.60）、multiSearch 封装、
 *       page_status 默认过滤与归档开关、格式化/转义工具、
 *       URL 状态读写（pushState/popstate）、请求体预检（16k）、
 *       论坛分类静态映射。
 * ================================================================ */

import { beijingDay } from "/shared/tools.js";

const SDK_URLS = ["/vendor/meilisearch.esm.js"];
export const PAGE_SIZE = 20;
const REQUEST_TIMEOUT_MS = 10000;
// 请求体预检上限：与 nginx client_max_body_size 16k 对应
export const MAX_BODY_BYTES = 16000;

/* ---------- SDK 加载 ---------- */
let clientPromise = null;
export function loadClient() {
  if (!clientPromise) {
    clientPromise = (async () => {
      for (const url of SDK_URLS) {
        try {
          const mod = await import(url);
          const Ctor = mod.MeiliSearch || mod.Meilisearch;
          if (typeof Ctor === "function") {
            // 浏览器不持有密钥：由 Nginx 反代时注入
            return new Ctor({ host: window.location.origin, apiKey: "", timeout: REQUEST_TIMEOUT_MS });
          }
        } catch (err) {
          console.warn("[rpc-search] SDK 加载失败：", url, err);
        }
      }
      throw new Error("SDK加载失败（web/vendor文件缺失或损坏）");
    })();
  }
  return clientPromise;
}

/* ---------- multiSearch 封装（全部页面统一：POST /multi-search，1 请求合并） ---------- */
/** 从 MeiliSearch 报错中提取缺失的索引名（"Index `rpc_threads` not found"）。 */
export function missingIndexesOf(err) {
  const set = new Set();
  const text = String((err && err.message) || err || "");
  for (const m of text.matchAll(/Index `([^`]+)` not found/g)) set.add(m[1]);
  return set;
}

/** queries: [{indexUid, q, filter, sort, facets, limit, offset, ...}] → results 数组（与传入顺序一致）。
 *  优雅降级：缺失索引（如论坛索引未收录）循环剔除后重试——一次报错只列一个索引名，
 *  两个论坛索引同时缺失时需连续剔除（单次重试会在第二次调用再次抛错穿透）；
 *  被剔除位置返回 null（调用方按 null 显示"未收录"占位，其余查询不受影响）。 */
export async function multiSearch(client, queries) {
  let current = queries.map((q, i) => ({ q, i }));  // 记录原始位置，供最后对齐
  while (true) {
    try {
      const res = await client.multiSearch({ queries: current.map((x) => x.q) });
      const results = (res && res.results) || [];
      if (current.length === queries.length) return results;  // 无剔除：原样返回
      const aligned = [];
      let k = 0;
      for (let i = 0; i < queries.length; i++) {
        if (current.some((x) => x.i === i)) aligned.push(results[k++] || null);
        else aligned.push(null);
      }
      return aligned;
    } catch (err) {
      const missing = missingIndexesOf(err);
      if (!missing.size) throw err;
      const remaining = current.filter((x) => !missing.has(x.q.indexUid));
      if (!remaining.length || remaining.length === current.length) throw err;
      current = remaining;   // 每轮严格收缩，循环必然终止
    }
  }
}

/* ---------- page_status 默认过滤与归档开关 ---------- */
/** archived=true → 移除 page_status=1（展示已归档/已删除）；默认只展示存活。 */
export function withPageStatus(filters, archived) {
  const list = filters ? [...filters] : [];
  if (!archived) list.unshift("page_status = 1");
  return list;
}

/* ---------- 论坛分类静态映射（forum_categories 常见 10 类） ---------- */
export const FORUM_CATEGORIES = [
  { id: "6220661", name: "通告", group: "网站公告和提案" },
  { id: "6220159", name: "提案", group: "网站公告和提案" },
  { id: "6220552", name: "RPC讨论区", group: "一般讨论" },
  { id: "6220553", name: "其它", group: "一般讨论" },
  { id: "6220554", name: "草稿", group: "翻译与写作" },
  { id: "6220555", name: "想法和头脑风暴", group: "翻译与写作" },
  { id: "6220556", name: "翻译", group: "翻译与写作" },
  { id: "6221474", name: "新手报道区", group: "新手区" },
  { id: "6220158", name: "单页讨论区", group: "单页讨论" },
  { id: "6234499", name: "hidden", group: "hidden" },
];

export function categoryName(id) {
  const c = FORUM_CATEGORIES.find((c) => c.id === String(id));
  return c ? c.name : (id ? "分类 " + id : "");
}

/* ---------- 格式化/转义 ---------- */
export function esc(text) {
  return String(text ?? "")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}
/* 安全高亮：_formatted 先整串 esc，再只还原引擎唯一合法的高亮标记 <em>/</em>；quoteFilter 是过滤串字面量的唯一转义（先 \ 后 "）。 */
export function safeHighlight(formatted) { return esc(formatted).replaceAll("&lt;em&gt;", "<em>").replaceAll("&lt;/em&gt;", "</em>"); }
export function quoteFilter(v) { return String(v).replaceAll("\\", "\\\\").replaceAll('"', '\\"'); }

export function fmtRating(r) {
  return Number.isInteger(r) ? String(r) : Number(r).toFixed(1);
}

/** 日期显示：索引时间戳是 UTC，站上一律显示**北京日历日**（beijingDay 是唯一天口径源）。 */
export function fmtDate(iso) {
  return beijingDay(iso);
}

export function fmtDateZh(iso) {
  const s = fmtDate(iso);
  return s ? s.slice(0, 4) + " 年 " + s.slice(5, 7) + " 月 " + s.slice(8, 10) + " 日" : "";
}

/* ---------- 修订标记字母 → 中文（唯一映射源，页面明细 / 用户明细共用） ---------- */
/** N 创建页面 / S 编辑内容 / A 编辑标签 / M 编辑元信息 / T 重命名 / R 页面移动 /
 *  F 附件操作。历史脏数据里的动作按钮字母（V 检视版本 等）后端已修正不再入库，
 *  此处再过滤 V 兜底；S/T 同现只显示「编辑内容」（重命名通常伴随内容变更）；
 *  未知字母原样保留。 */
const ACTION_LABELS = {
  N: "创建页面", S: "编辑内容", A: "编辑标签",
  M: "编辑元信息", T: "重命名", R: "页面移动",
  F: "附件操作",
};

export function actionsText(actions) {
  const list = (Array.isArray(actions) ? actions : String(actions || "").split(""))
    .filter((x) => x !== "V");
  const shown = list.includes("S") && list.includes("T")
    ? list.filter((x) => x !== "T")
    : list;
  if (!shown.length) return "—";
  return shown.map((x) => ACTION_LABELS[x] || x).join("、");
}

export function debounce(fn, ms) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}

/* ---------- 请求体预检（16k） ---------- */
export function bodyBytes(obj) {
  try {
    return new TextEncoder().encode(JSON.stringify(obj)).length;
  } catch (_) {
    return JSON.stringify(obj).length * 3; // 兜底估算（UTF-8 中文约 3 字节/字）
  }
}

export function overLimitMessage(bytes) {
  return "请求内容过长：当前查询约 " + bytes + " 字节，超过服务端限制（" + MAX_BODY_BYTES + " 字节）。请减少筛选条件后重试";
}

/* ---------- URL 状态读写（?q=&type=&sort=…；pushState + popstate 恢复） ---------- */
/* 页面组沿用无前缀键；讨论组两段使用独立前缀键（主题 t*，帖文 p*）；
   无前缀 thread_id / related / user_id 留在表内仅供读取历史深链。 */
const KNOWN_KEYS = ["q", "type", "sort", "order", "userjump", "tagmode", "tags", "minrating", "author",
                           "from", "to", "archived",
                           "tsort", "tcat", "tauthor", "trelated", "tfrom", "tto",
                           "psort", "pauthor", "prelated", "pthread", "pfrom", "pto", "puser",
                           "thread_id", "related", "user_id"];

export function readParams() {
  const sp = new URLSearchParams(location.search);
  const out = {};
  for (const k of KNOWN_KEYS) out[k] = sp.get(k) ?? "";
  return out;
}

function buildURL(params) {
  const sp = new URLSearchParams();
  for (const k of KNOWN_KEYS) {
    const v = params[k];
    if (v !== undefined && v !== null && v !== "" && v !== false) sp.set(k, String(v));
  }
  const qs = sp.toString();
  return qs ? location.pathname + "?" + qs : location.pathname;
}

/** 地址栏是否已等价于该参数状态（逐键比较，回避 URL 编码差异）。 */
function stateMatches(params) {
  const cur = new URLSearchParams(location.search);
  for (const k of KNOWN_KEYS) {
    const want = params[k];
    const wantStr = (want === undefined || want === null || want === false) ? "" : String(want);
    if (wantStr !== (cur.get(k) ?? "")) return false;
  }
  return true;
}

/** 写入历史：状态已等价则不写（否则 popstate 之后会再复制一条等价记录，
 *  后退键被吞在同一状态上）。 */
export function pushState(params) {
  if (stateMatches(params)) return;
  history.pushState(null, "", buildURL(params));
}

/** 注册 popstate：回调收到 readParams() 后的新状态。 */
export function onPopState(fn) {
  window.addEventListener("popstate", () => fn(readParams()));
}

/* ---------- 错误文案统一出口 ---------- */
export function errReason(err) {
  const code = err && typeof err.cause === "number" ? err.cause : "";
  if (code === 413) return "请求体超过服务端限制（413）";
  if (err && err.name === "AbortError") return "请求超时";
  if (code) return "HTTP " + code;
  return (err && err.message) || String(err);
}

export function localPreviewHint(reason) {
  return "请求失败（" + reason + "）。若为本地预览，这是正常现象——部署后由Nginx将 /multi-search代理到MeiliSearch";
}
/* ---------- 工具页共用：全库分页扫描（绕开 maxTotalHits=1000） ----------
 * 引擎默认 maxTotalHits=1000：单次 offset 分页拿不到第 1000 条以后。工具页要「拉全」
 * 时按 created_at desc 逐页取：每页 limit=pageLimit，下一页用 `created_at <= 上一页末条`
 * （**含**边界 + 按主键去重，避免同一时间戳跨页丢条目；整页重复则记 note 停止）。
 * fields 必须包含索引主键（去重靠它）。返回 { docs, complete, rounds, note }；
 * res 为 null（索引未收录）时 docs 为空并给出 note。
 * 请求体极小（空关键词 + 单一 filter），不触 16k；响应体不受 16k 限制。 */
export async function scanAllDocs(client, opts) {
  const { indexUid, fields, filter = [], pageLimit = 1000, maxRounds = 8,
          sortField = "created_at" } = opts || {};
  const docs = [];
  const seen = new Set();
  let rounds = 0, complete = false, note = "", cursor = null;
  while (rounds < maxRounds) {
    const conds = filter.slice();
    if (cursor) conds.push(sortField + ' <= "' + quoteFilter(cursor) + '"');
    const q = { indexUid, q: "", limit: pageLimit, offset: 0, attributesToRetrieve: fields };
    if (sortField) q.sort = [sortField + ":desc"];
    if (conds.length) q.filter = conds;
    // 逐页过 16k 预检（正常情况恒过：空关键词 + 单一游标 filter 只有几百字节；
    // 只有当调用方传入超大 filter 时才会命中，此时如实停止而不是被 nginx 413）
    if (bodyBytes({ queries: [q] }) > MAX_BODY_BYTES) {
      note = "查询条件过于复杂，只统计到前 " + docs.length + " 条";
      break;
    }
    let res = null;
    try {
      [res] = await multiSearch(client, [q]);
    } catch (err) {
      // 唯一子查询的索引缺失时 multiSearch 会抛（没有可剔除的剩余查询）→
      // 工具页按「未收录」优雅降级，绝不白屏
      if (missingIndexesOf(err).has(indexUid)) { rounds++; note = "内容尚未收录（稍后刷新重试）"; break; }
      throw err;
    }
    rounds++;
    if (!res) { note = "内容尚未收录（稍后刷新重试）"; break; }
    const hits = res.hits || [];
    let added = 0;
    for (const h of hits) {
      const key = h.id != null ? String(h.id) : JSON.stringify(h);
      if (!seen.has(key)) { seen.add(key); docs.push(h); added++; }
    }
    if (hits.length < pageLimit) { complete = true; break; }
    const last = sortField ? hits[hits.length - 1][sortField] : null;
    if (!last) { note = "部分内容缺少时间信息，只统计到前 " + docs.length + " 条"; break; }
    if (added === 0) { note = "同一时间的新增过多，只统计到前 " + docs.length + " 条"; break; }
    cursor = String(last);
  }
  if (!complete && !note) note = "数据量超出单次统计上限，只统计到前 " + docs.length + " 条";
  return { docs, complete, rounds, note };
}

/* ---------- 工具页共用：面元全量补拉（绕开 maxValuesPerFacet） ----------
 * facet 返回值受索引设置 maxValuesPerFacet 限制（rpc = 1000）：用
 * `facet NOT IN [已取值…]` 逐轮补拉，直到某轮**无新键**（取全）或无法继续。
 * 每轮过 bodyBytes 预检：排除列表装不进 16k 时对半缩短（note 记明），此时若再无新键
 * 即判「可能未取全」——绝不静默截断。第 2 轮起新增的键其计数只是下界（排除过滤后的
 * 分布），用 partial 数组标出，调用方应在状态行说明。
 * 返回 { dist, complete, rounds, note, partial }。 */
export async function collectFacetValues(client, opts) {
  const { indexUid, facet, filter = [], maxRounds = 8 } = opts || {};
  const dist = {};
  const partial = [];
  let excluded = [], rounds = 0, complete = false, note = "";
  const quote = (v) => '"' + quoteFilter(v) + '"';
  const buildFilter = (list) => {
    const conds = filter.slice();
    if (list.length) conds.push(facet + " NOT IN [" + list.map(quote).join(", ") + "]");
    return conds;
  };
  while (rounds < maxRounds) {
    let conds = buildFilter(excluded);
    let q = { indexUid, q: "", limit: 0, facets: [facet], filter: conds };
    let trimmed = false;
    while (excluded.length && bodyBytes({ queries: [q] }) > MAX_BODY_BYTES) {
      excluded = excluded.slice(0, Math.floor(excluded.length / 2));
      conds = buildFilter(excluded);
      q.filter = conds;
      trimmed = true;
    }
    let res = null;
    try {
      [res] = await multiSearch(client, [q]);
    } catch (err) {
      if (missingIndexesOf(err).has(indexUid)) { rounds++; note = "内容尚未收录（稍后刷新重试）"; break; }
      throw err;
    }
    rounds++;
    if (!res) { note = "内容尚未收录（稍后刷新重试）"; break; }
    const d = (res.facetDistribution && res.facetDistribution[facet]) || {};
    let added = 0;
    for (const k of Object.keys(d)) {
      if (!(k in dist)) { dist[k] = d[k]; added++; if (rounds > 1) partial.push(k); }
    }
    if (added === 0) {
      complete = !trimmed;
      if (trimmed) note = "数量超出单次统计上限，可能未统计全";
      break;
    }
    excluded = Object.keys(dist);
    if (trimmed) note = "数量较多，可能未统计全";
  }
  if (!complete && !note) note = "已达单次统计上限，可能未统计全";
  return { dist, complete, rounds, note, partial };
}

/** 外链协议白名单：仅接受可被 new URL 解析且协议为 http:/https: 的绝对地址；其余返回空串。 */
export function safeExternalUrl(raw) {
  try { const u = new URL(String(raw ?? "")); return (u.protocol === "https:" || u.protocol === "http:") ? u.href : ""; } catch (err) { return ""; }
}
