/* ================================================================
 * api.js — 业务意图查询层（无构建的原生 ESM）
 * 页面只调用这里的业务意图函数；索引名 / 查询字段 / 过滤表达式都收在本文件。
 * 实现仍走 /multi-search（shared/search.js 的 loadClient + 查询助手），
 * 不建服务、不加构建步骤。
 * 函数名 / 入参 / 出参即未来端点契约：0.2 建服务时只改本文件内部实现，页面零改动。
 * ================================================================ */
import { loadClient, withPageStatus, collectFacetValues, scanAllDocs, multiSearch, bodyBytes, MAX_BODY_BYTES, fmtDate, quoteFilter } from "/shared/search.js";
import { contestWorkFilter, HUB_MARKS, SORTS } from "/shared/contests.js";
import { beijingDayBounds } from "/shared/tools.js";

/** 标签面元全量（多轮补拉 + 完整性报告）。
 *  返回状态：partial（一次调用只覆盖该业务意图的一部分——多轮补拉）。
 *  出参 { dist, complete, rounds, note, partial }（前端领域对象，原样透传
 *  collectFacetValues 的返回）：dist = 标签 → 页面数；complete = 是否取全；
 *  partial = 第 2 轮起才取到的标签（其页面数为下限）。
 *  入参 opts（批次参数，不改变业务语义）：maxRounds（可选，默认 8）= 补拉轮数上限
 *  （标签体检页不传 → 8；标签分析页首屏预算传 3）。
 *  未来对应 GET /api/v1/tag-facets。 */
export async function getTagFacetTotals(opts = {}) {
  const client = await loadClient();
  return collectFacetValues(client, {
    indexUid: "rpc",
    facet: "tags",
    filter: withPageStatus([], false),   // 默认只统计存活页面（page_status = 1）
    maxRounds: opts.maxRounds ?? 8,
  });
}

/** rpc 全库扫描（统计 / 编号占用 / 分析基础；多轮补拉 + 完整性报告）。
 *  返回状态：partial（一次调用只覆盖该业务意图的一部分——多轮补拉）。
 *  出参 { docs, complete, rounds, note }（前端领域对象，原样透传 scanAllDocs 的
 *  返回）：docs = 页面领域对象数组；complete = 是否取全；rounds = 已扫描轮数；
 *  note = 未取全时的原因（complete 为 true 时为空）。
 *  入参 opts（批次参数，不改变业务语义）：fields（必填）= 本页要读的领域属性清单；
 *  pageLimit（可选，默认交给 scanAllDocs 的 1000）；maxRounds（可选，默认 8）。
 *  索引名 / 存活页过滤 / 排序 / 请求形状都收在本文件。
 *  未来对应 GET /api/v1/pages/scan。 */
export async function scanPages(opts = {}) {
  const client = await loadClient();
  const params = {
    indexUid: "rpc",
    fields: opts.fields,
    filter: withPageStatus([], false),   // 默认只统计存活页面（page_status = 1）
    maxRounds: opts.maxRounds ?? 8,
  };
  if (opts.pageLimit != null) params.pageLimit = opts.pageLimit;
  return scanAllDocs(client, params);
}

/** 单场 / 多场竞赛的作品清单（+ 可选「竞赛页自身 id」）。
 *  返回状态：missing（缺失索引 → 该场 state = "missing"，页面按「未收录」降级）。
 *  入参 contests：竞赛领域对象，或竞赛领域对象数组（一次调用 = 一次 multiSearch）。
 *    每项 = shared/contests.js 的 CONTESTS 条目（含 workTag；可选 sort 配置预设排序名）。
 *  入参 opts（批次参数，不改变业务语义）：
 *    fields（必填）：每场要读的领域属性清单（页面声明 → attributesToRetrieve）；
 *    limit（可选，默认 200）：每场取回的作品上限（竞赛明细页单场 200；征文总览工具页传 5）；
 *    sort（可选）：批次默认排序名（"rating" / "date"）；缺省逐场取 contest.sort，再缺省 "rating"
 *      （竞赛明细页显式传 "rating"；征文总览工具页不传 → 跟随每场竞赛配置）；
 *    hub（可选，默认 false）：仅单场；额外带 1 条「竞赛页自身 id」子查询（竞赛明细页用）；
 *    preflight（可选，默认 false）：16k 预检 + 贪心装箱成一批（征文总览工具页用）。
 *  出参 { results, batch }：
 *    results：与入参等长、同序；每项 { contest, state, works, total, contestPageId }。
 *      state ∈ "ok" | "missing" | "oversize" | "skipped"；
 *      ok → works = res.hits || []；total = estimatedTotalHits ?? totalHits ?? hits.length；
 *      missing / oversize / skipped → works = []，total = null；
 *      contestPageId = hub 子查询命中 → String(hits[0].id)，否则 ""。
 *    batch：{ analyzed, oversized, skipped, missing }（数量汇总，供状态行复原）。
 *  索引名 / 存活页过滤 / 排序映射 / 16k 阈值都收在本文件。
 *  未来对应 GET /api/v1/contest/{id}/works（多场为批量语义；端点草案未列，0.2 再定）。 */
export async function getContestWorks(contests, opts = {}) {
  const client = await loadClient();
  const list = Array.isArray(contests) ? contests : (contests ? [contests] : []);
  const fields = opts.fields;
  const limit = opts.limit ?? 200;
  const queryOf = (contest) => {
    const sortKey = opts.sort != null ? opts.sort : (contest.sort || "rating");
    return {
      indexUid: "rpc",
      q: "",
      limit,
      filter: withPageStatus(contestWorkFilter(contest), false),
      sort: SORTS[sortKey] || SORTS.rating,
      attributesToRetrieve: fields,
    };
  };
  const results = list.map((contest) => ({
    contest, state: "skipped", works: [], total: null, contestPageId: "",
  }));
  const batch = [];
  let oversized = 0;
  for (let i = 0; i < list.length; i++) {
    const q = queryOf(list[i]);
    if (opts.preflight) {
      // 16k 预检：贪心装箱成一批（= 1 个请求）。装不下的按入参顺序截断（前缀语义），
      // 单条自身就超 16k 的（标签异常长）单独剔除——两者都由结果的 state 如实回报。
      if (bodyBytes({ queries: [q] }) > MAX_BODY_BYTES) { results[i].state = "oversize"; oversized++; continue; }
      if (batch.length && bodyBytes({ queries: batch.concat([{ q }]).map((x) => x.q) }) > MAX_BODY_BYTES) break;
    }
    batch.push({ index: i, q });
  }
  const queries = batch.map((x) => x.q);
  let hubIndex = -1;
  if (opts.hub) {
    if (list.length !== 1) throw new Error("getContestWorks：hub只支持单场竞赛");
    const c = list[0];
    const hubMarks = HUB_MARKS.map((mk) => 'tags = "' + mk + '"').join(" OR ");
    queries.push({
      indexUid: "rpc",
      q: "",
      limit: 1,
      filter: withPageStatus(['tags = "' + quoteFilter(c.workTag) + '"',
                              "(" + hubMarks + ")"], false),
      attributesToRetrieve: ["id"],
    });
    hubIndex = queries.length - 1;
  }
  // 一条都没装下（极端：所有标签都超长）时**不发空请求**（空 queries 也会真的 POST 一次）
  const raw = queries.length ? await multiSearch(client, queries) : [];
  let missing = 0;
  batch.forEach((x, i) => {
    const res = raw[i];
    const out = results[x.index];
    if (!res) {   // multiSearch 对缺失索引返回 null（优雅降级）
      out.state = "missing";
      missing++;
      return;
    }
    const hits = res.hits || [];
    out.state = "ok";
    out.works = hits;
    out.total = res.estimatedTotalHits != null ? res.estimatedTotalHits
      : (res.totalHits != null ? res.totalHits : hits.length);
  });
  if (hubIndex >= 0) {
    const hub = raw[hubIndex];
    results[0].contestPageId = (hub && hub.hits && hub.hits[0] && hub.hits[0].id != null)
      ? String(hub.hits[0].id) : "";
  }
  const skipped = list.length - batch.length - oversized;
  return { results, batch: { analyzed: batch.length, oversized, skipped, missing } };
}

/** 各标签的最近新增日期（当前页批量；一次调用 = 一次 multiSearch）。
 *  返回状态：complete（一次 multiSearch 覆盖该意图所需数据；未命中静默空值）。
 *  入参 tags：当前页待查标签名数组（顺序即结果顺序；一次调用 = 一次 multiSearch）。
 *  出参 { analyzed, dates }：analyzed = 本轮实际查询的标签数（截断后的前缀长度；
 *  0 = 连 1 条都装不下、未发请求）；dates = [{ tag, date }]，与 tags 前缀同序，
 *  date = "YYYY-MM-DD"（该标签最新页面的创建日期）或 ""（已查无记录）。
 *  16k 预检：从尾部 pop 到装下；连 1 条都装不下 → 不发请求（绝不静默算窄）。
 *  索引名 / 存活页过滤 / 查询字段 / 排序 / 16k 阈值都收在本文件。
 *  未来对应 GET /api/v1/tag-recent-dates。 */
export async function getTagRecentDates(tags) {
  const client = await loadClient();
  const list = tags || [];
  let queries = list.map((tag) => ({
    indexUid: "rpc",
    q: "",
    limit: 1,
    // 存活页口径与面元（withPageStatus）一致，避免「最近新增」来自已归档 / 已删除页
    filter: ['tags = "' + quoteFilter(tag) + '"', "page_status = 1"],
    sort: ["created_at:desc"],
    attributesToRetrieve: ["created_at"],
  }));
  if (bodyBytes({ queries }) > MAX_BODY_BYTES) {
    // 16k 预检：只查装得下的前 N 个标签（绝不静默算窄——页面把截断写进状态行）
    while (queries.length > 1 && bodyBytes({ queries }) > MAX_BODY_BYTES) queries.pop();
    if (bodyBytes({ queries }) > MAX_BODY_BYTES) queries = [];
  }
  const analyzed = queries.length;
  if (!analyzed) return { analyzed: 0, dates: [] };
  const results = await multiSearch(client, queries);
  return {
    analyzed,
    dates: results.map((res, i) => {
      const hit = (res && res.hits && res.hits[0]) || null;
      return { tag: list[i], date: hit && hit.created_at ? fmtDate(hit.created_at) : "" };
    }),
  };
}

/** 活跃用户分桶（修订 ∪ 发帖 ∪ 投票三源；一次调用 = 1–2 次 multiSearch）。
 *  返回状态：missing（结果含缺失索引 null → 调用方显示「暂无数据」；降级仍如实回报）。
 *  入参 buckets：时间桶数组，每项 { start, end, label }（"YYYY-MM-DD"，北京日界；
 *  label 只用于展示、不参与查询）。
 *  出参 { data, missing, shrunk, fallback }：
 *    data = 逐桶去重后的活跃人数（各源用户键并集；顺序 = 生效桶顺序）；
 *    missing = 结果里出现缺失索引（multiSearch 返回 null）；
 *    shrunk = 请求体过大缩窗后保留的桶数（0 = 未缩窗；生效桶 = 入参桶的后缀）；
 *    fallback = 首次请求失败、已降级为两源（修订 + 发帖）重试。
 *  16k 缩窗（每次缩到一半、至少留 ACTIVE_DAYS_SHRUNK=30 桶）、三源 → 两源降级、
 *  null → missing、逐桶并集计数、异常透传都在本函数内。
 *  索引名 / 时间字段 / 面元 / 16k 阈值都收在本文件。
 *  未来对应 GET /api/v1/active-users。 */
export async function getActiveUsers(buckets) {
  const client = await loadClient();
  let list = buckets || [];
  if (!list.length) return { data: [], missing: false, shrunk: 0, fallback: false };
  const ACTIVE_DAYS_SHRUNK = 30;   // 16k 预检的缩窗下限：按日口径 60 桶 × 3 源会超，缩到这里为止
  let sources = [
    { indexUid: "rpc_revisions", field: "date_time" },
    { indexUid: "rpc_posts", field: "created_at" },
    { indexUid: "rpc_votes", field: "changed_at" },
  ];
  const build = (arr) => {
    const out = [];
    arr.forEach((b) => {
      // 桶边界是**北京日**，索引里的时间戳是 UTC → 换算成 UTC 比较串再下发；
      // 否则北京 00:00–08:00 的修订 / 发帖 / 投票会被算进前一个桶。
      const lo = beijingDayBounds(b.start), hi = beijingDayBounds(b.end);
      sources.forEach((s) => out.push({
        indexUid: s.indexUid, q: "", limit: 0, facets: ["user_id"],
        filter: [s.field + ' >= "' + quoteFilter(lo ? lo.start : b.start) + '"',
                 s.field + ' < "' + quoteFilter(hi ? hi.start : b.end) + '"'],
      }));
    });
    return out;
  };
  let queries = build(list);
  let shrunk = 0;
  while (bodyBytes({ queries }) > MAX_BODY_BYTES && list.length > ACTIVE_DAYS_SHRUNK) {
    // 16k 预检：按日口径（60 桶 × 3 源）会超，缩窗到 ACTIVE_DAYS_SHRUNK 为止
    list = list.slice(list.length - Math.max(ACTIVE_DAYS_SHRUNK, Math.ceil(list.length / 2)));
    queries = build(list);
    shrunk = list.length;
  }
  let results;
  let fallback = false;
  try {
    results = await multiSearch(client, queries);
  } catch (err) {
    // 投票索引还没放宽 changed_at 过滤（后端设置未更新）时整批会失败 → 退回两源并写明
    sources = sources.slice(0, 2);
    results = await multiSearch(client, build(list));
    fallback = true;
  }
  const missing = results.some((res) => res === null);
  // 每桶把各来源的用户键并起来去重（面元键即用户 id 字符串，三源口径一致）
  const data = list.map((b, i) => {
    const seen = new Set();
    for (let k = 0; k < sources.length; k++) {
      const res = results[i * sources.length + k];
      const dist = (res && res.facetDistribution && res.facetDistribution.user_id) || {};
      Object.keys(dist).forEach((u) => seen.add(u));
    }
    return seen.size;
  });
  return { data, missing, shrunk, fallback };
}

/** 主题详情首屏（主题元信息 + 首批帖文；一次调用 = 一次 multiSearch）。
 *  返回状态：missing（缺失索引 → multiSearch 在对应位置返回 null；页面按「未收录」降级）。
 *  入参 threadId：主题 id（字符串）；过滤串里的引号转义与页面逐字一致。
 *  出参 { thread, posts, total }：thread = 第 1 条子查询 hits[0] || null；
 *  posts = 第 2 条子查询 hits || []；total = 第 2 条 estimatedTotalHits ?? 0（第 2 条为 null 时 0）。
 *  索引名 / 存活页过滤 / 排序 / limit / offset 都收在本文件。
 *  未来对应 GET /api/v1/thread/{id}。 */
export async function getThreadDetail(threadId) {
  const client = await loadClient();
  const [threadRes, firstPosts] = await multiSearch(client, [
    { indexUid: "rpc_threads", q: "", limit: 1, filter: ['id = "' + quoteFilter(threadId) + '"', "page_status = 1"] },
    { indexUid: "rpc_posts", q: "", limit: 1000, offset: 0, filter: ['thread_id = "' + quoteFilter(threadId) + '"', "page_status = 1"], sort: ["created_at:asc"] },
  ]);
  return {
    thread: (threadRes && threadRes.hits && threadRes.hits[0]) || null,
    posts: (firstPosts && firstPosts.hits) || [],
    total: firstPosts ? (firstPosts.estimatedTotalHits ?? 0) : 0,
  };
}

/** 帖文分批续拉（长主题楼；一次调用 = 一次 multiSearch）。
 *  返回状态：partial（一次调用只覆盖该业务意图的一部分——offset 续拉）。
 *  入参 threadId：主题 id；offset：续拉起点（原样下发）。
 *  出参 { posts }：posts = 第 1 条子查询 hits || []（缺失索引 → null → []）。
 *  索引名 / 存活页过滤 / 排序 / limit / offset 都收在本文件。
 *  未来对应 GET /api/v1/thread/{id}/posts。 */
export async function getThreadPosts(threadId, offset) {
  const client = await loadClient();
  const [res] = await multiSearch(client, [{
    indexUid: "rpc_posts", q: "", limit: 1000, offset,
    filter: ['thread_id = "' + quoteFilter(threadId) + '"', "page_status = 1"], sort: ["created_at:asc"],
  }]);
  return { posts: (res && res.hits) || [] };
}

/** 相关页面全名 → pageId（一次调用 = 一次 multiSearch）。
 *  返回状态：missing（未命中即回退到替代路径——页面拿 null 走外链）。
 *  入参 fullname：页面全名（related_page 存的值）；引号转义与页面逐字一致。
 *  出参 hit 或 null：hit = 子查询 hits[0] || null；异常原样抛（页面 catch 后回退外链）。
 *  索引名 / 过滤 / limit 都收在本文件。
 *  未来对应 GET /api/v1/page。 */
export async function getPageByFullname(fullname) {
  const client = await loadClient();
  const [res] = await multiSearch(client, [{
    indexUid: "rpc", q: "", limit: 1,
    filter: ['fullname = "' + quoteFilter(fullname) + '"'],
  }]);
  return (res && res.hits && res.hits[0]) || null;
}

/** 论坛首页统计（主题 / 帖文总数 + 各分类主题计数；一次调用 = 一次 multiSearch）。
 *  返回状态：complete（一次 multiSearch 覆盖该意图；调用方无「未收录」分支）。
 *  入参 categories：分类清单（与 shared/search.js 的 FORUM_CATEGORIES 同构、同序；
 *  页面原样传入，counts 与它同序；参数全 JSON 可表达）。
 *  出参 { threads, posts, counts }：threads / posts = 对应子查询 estimatedTotalHits ?? 0，
 *  子查询为 null 时 null；counts = 与 categories 同序，每项同 null 语义。
 *  索引名 / 存活页过滤 / limit 都收在本文件。
 *  未来对应 GET /api/v1/forum/stats。 */
export async function getForumStats(categories) {
  const client = await loadClient();
  const countQueries = categories.map((c) => ({
    indexUid: "rpc_threads", q: "", limit: 0,
    filter: ["page_status = 1", 'category_id = "' + quoteFilter(c.id) + '"'],
  }));
  const all = await multiSearch(client, [
    { indexUid: "rpc_threads", q: "", limit: 0, filter: ["page_status = 1"] },
    { indexUid: "rpc_posts", q: "", limit: 0, filter: ["page_status = 1"] },
    ...countQueries,
  ]);
  const [threadsStat, postsStat, ...counts] = all;
  return {
    threads: threadsStat ? (threadsStat.estimatedTotalHits ?? 0) : null,
    posts: postsStat ? (postsStat.estimatedTotalHits ?? 0) : null,
    counts: categories.map((c, i) => (counts[i] ? (counts[i].estimatedTotalHits ?? 0) : null)),
  };
}

/** 论坛回帖流首屏（帖文流 + 活跃用户面元；一次调用 = 一次 multiSearch）。
 *  返回状态：partial（一次调用只覆盖该业务意图的一部分——offset 分页）。
 *  入参 offset：分页起点（原样下发；页面按 (page - 1) * FEED_SIZE 计算）。
 *  出参 { hits, total, userFacets }：hits = 第 1 条子查询 hits || []；
 *  total = 第 1 条 estimatedTotalHits ?? null（第 1 条为 null 时 null）；
 *  userFacets = 第 2 条 facetDistribution.user_id 原对象 || {}。
 *  索引名 / 存活页过滤 / 排序 / limit / 高亮 / 裁剪都收在本文件；limit 固定 20（= 页面 FEED_SIZE）。
 *  未来对应 GET /api/v1/forum/feed。 */
export async function getForumFeed(offset) {
  const client = await loadClient();
  const [feedRes, facetRes] = await multiSearch(client, [
    {
      indexUid: "rpc_posts", q: "", limit: 20, offset,
      filter: ["page_status = 1"], sort: ["created_at:desc"],
      attributesToHighlight: ["title", "content"],
      attributesToCrop: ["content"], cropLength: 120,
    },
    { indexUid: "rpc_posts", q: "", limit: 0, facets: ["user_id"], filter: ["page_status = 1"] },
  ]);
  return {
    hits: (feedRes && feedRes.hits) || [],
    total: feedRes ? (feedRes.estimatedTotalHits ?? null) : null,
    userFacets: (facetRes && facetRes.facetDistribution && facetRes.facetDistribution.user_id) || {},
  };
}

/** 回帖流回填（主题标题 / 分类 + 活跃用户显示名；一次调用 = 0–2 条子查询、同一次 multiSearch）。
 *  返回状态：complete（一次 multiSearch 覆盖该意图；0 个 id 时直接返回空、不发请求）。
 *  入参 threadIds / userIds：要回填的 id 数组（顺序即查询顺序：先主题、后用户；
 *  参数全 JSON 可表达，页面原样传 tids / top 的 user_id）。
 *  出参 { threads, users }：各为对应子查询 hits || []（缺失索引 → null → []）；
 *  无任何 id 时 { threads: [], users: [] } 且不发请求。
 *  索引名 / 过滤 / limit / 投影都收在本文件。
 *  未来对应 GET /api/v1/forum/feed/backfill。 */
export async function getForumFeedBackfill(threadIds, userIds) {
  const tids = threadIds || [];
  const uids = userIds || [];
  const backfills = [];
  if (tids.length) {
    const quoted = tids.map((t) => '"' + quoteFilter(t) + '"');
    backfills.push({
      indexUid: "rpc_threads", q: "", limit: tids.length,
      filter: ["id IN [" + quoted.join(", ") + "]"],
      attributesToRetrieve: ["id", "title", "category_id"],
    });
  }
  if (uids.length) {
    const quoted = uids.map((id) => '"' + quoteFilter(id) + '"');
    backfills.push({
      indexUid: "rpc_users", q: "", limit: uids.length,
      filter: ["user_id IN [" + quoted.join(", ") + "]"],
      attributesToRetrieve: ["user_id", "wikidot_name"],
    });
  }
  if (!backfills.length) return { threads: [], users: [] };
  const back = await multiSearch(await loadClient(), backfills);
  const threadRes = tids.length ? back[0] : null;
  const userRes = tids.length ? back[1] : back[0];
  return {
    threads: (threadRes && threadRes.hits) || [],
    users: (userRes && userRes.hits) || [],
  };
}

/** 分类主题列表分页（一次调用 = 一次 multiSearch）。
 *  返回状态：partial（一次调用只覆盖该业务意图的一部分——offset 分页）。
 *  入参 categoryId：分类 id；offset：分页起点（原样下发）；sortKey：页面 catSort
 *  （"created_at" → 最新主题优先；其它 → 帖数优先，再按最新）。
 *  出参 { hits, total }：hits = 子查询 hits || []；total = estimatedTotalHits ?? null
 *  （子查询为 null 时 null）。
 *  索引名 / 存活页过滤 / 排序 / limit / offset 都收在本文件；limit 固定 20（= search.js 的 PAGE_SIZE）。
 *  未来对应 GET /api/v1/forum/category/{id}/threads。 */
export async function getCategoryThreads(categoryId, offset, sortKey) {
  const client = await loadClient();
  const sort = sortKey === "created_at" ? ["created_at:desc"] : ["post_count:desc", "created_at:desc"];
  const [res] = await multiSearch(client, [{
    indexUid: "rpc_threads", q: "", limit: 20, offset,
    filter: ["page_status = 1", 'category_id = "' + quoteFilter(categoryId) + '"'],
    sort,
  }]);
  return {
    hits: (res && res.hits) || [],
    total: res ? (res.estimatedTotalHits ?? null) : null,
  };
}

/* ---------- 全站搜索（index.html）：查询构造（索引名 / 字段 / 排序 / 过滤 / 分页）都收在本文件 ---------- */

/* 页面组排序 = 字段 × 方向（界面与 URL 均按这两维表达）：
   字段 relevance / rating / votes / date，方向 desc（倒序，默认）/ asc（正序）。
   次级键固定「更合理的那个方向」：评分 → 同分时人数多者优先；人数 → 同人数时评分高者优先。 */
function pageSortArray(field, order) {
  const dir = order === "asc" ? "asc" : "desc";
  if (field === "rating") return ["rating:" + dir, "rating_votes:desc"];
  if (field === "votes") return ["rating_votes:" + dir, "rating:desc"];
  if (field === "date") return ["created_at:" + dir];
  return null;   // 相关性：不传 sort（"最小相关性"没有意义，方向对它无效）
}
/* 讨论组排序预设（与页面 threadSort / postSort 的取值一一对应；relevance = 不传 sort）。
   页面组不用本表——页面组排序由 pageSortArray 按「字段 × 方向」现算。 */
const SEARCH_SORTS = {
  thread: {
    relevance: null,
    posts_desc: ["post_count:desc"],
    date_desc: ["created_at:desc"],
  },
  post: {
    relevance: null,
    date_desc: ["created_at:desc"],
    edited_desc: ["edited_at:desc"],
  },
};
/* 过滤值规范：字符串字面量一律 quoteFilter（唯一实现在 shared/search.js）；数值 / 日期须先过下面的正则才进表达式。 */
const NUM_ID = /^\d+$/; const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
/* 卡片只渲染这些字段（attributesToRetrieve 白名单）：rpc 的 content（完整源码原文）
   体量最大、卡片从不显示，用字段白名单避免纯筛选浏览回传完整源码。 */
const PAGE_FIELDS = ["id", "title", "rating", "rating_votes", "created_at", "created_by_id",
                     "author", "category", "tags", "page_status"];   // page_status 用于卡片上的「已删除」标记
const THREAD_FIELDS = ["id", "title", "description", "post_count", "category_id",
                       "created_by_id", "author", "created_at", "url", "related_page"];
const POST_FIELDS = ["id", "thread_id", "user_id", "author", "created_at", "edited_at",
                     "related_page", "content"];
const SEARCH_PAGE_SIZE = 20;   // = shared/search.js 的 PAGE_SIZE（分页口径不变；本文件不改导入行）

/** 全站搜索（初始页 + 分组续页；一次调用 = 一次 multiSearch）。
 *  返回状态：partial（一次调用只覆盖该业务意图的一部分——offset 续拉）。
 *  入参 params（全 JSON 可表达；页面状态原样传入，查询构造全在本文件）：
 *    q / archived / sections（必填 { page, disc }，按启用组裁剪）/ preflight（可选，默认 false：
 *      true = 发请求前先做 16k 预检，首屏用；续页不预检——与迁移前一致）；
 *    page 组：tags / tagmode / minrating / author / dateFrom / dateTo / sort / sortOrder / pageOffset；
 *    disc 组：threadSort / threadCategory / threadAuthor / threadAuthorUid / threadRelated /
 *      threadFrom / threadTo / threadOffset；postSort / postAuthor / postAuthorUid / postUserId /
 *      postThreadId / postRelated / postFrom / postTo / postOffset。
 *  出参 { page?, thread?, post?, tags?, user?, bytes, overLimit }：
 *    只出现**本次请求过**的组（未请求的键不出现）；每组 = 对应子查询的原始响应对象
 *    （hits / estimatedTotalHits / facetDistribution 原样，供页面按原逻辑消费）；缺失索引 → null；
 *    bytes = 预检算出的请求体字节数（preflight 为 false 时 null，此时**不调** bodyBytes）；
 *    overLimit = true 表示超 16k：**不发请求**、任何组都不出现，页面据此走 overLimitMessage(bytes)。
 *  子查询顺序固定：page → thread → post → tags → user（user 仅在 q 非空时出现）。
 *  索引名 / 存活页过滤 / 排序 / 投影 / 高亮 / 裁剪 / 面元 / 每页条数都收在本文件。
 *  未来对应 GET /api/v1/search。 */
export async function searchAll(params = {}) {
  const p = params || {};
  const sections = p.sections || {};
  const q = p.q || "";
  const queries = [];
  const idx = {};
  if (sections.page) {
    const filtersPage = withPageStatus([], p.archived);
    if (p.tags && p.tags.length) {
      const quoted = p.tags.map((t) => '"' + quoteFilter(t) + '"');
      if (p.tagmode === "any") filtersPage.push("tags IN [" + quoted.join(", ") + "]");
      else if (p.tagmode === "exclude") filtersPage.push("tags NOT IN [" + quoted.join(", ") + "]");
      else p.tags.forEach((t) => filtersPage.push('tags = "' + quoteFilter(t) + '"'));
    }
    if (/^[1-5]$/.test(p.minrating)) filtersPage.push("rating >= " + p.minrating);
    if (p.author) filtersPage.push('author = "' + quoteFilter(p.author) + '"');
    if (DATE_ONLY.test(String(p.dateFrom ?? ""))) filtersPage.push('created_at >= "' + quoteFilter(beijingDayBounds(p.dateFrom).start) + '"');
    if (DATE_ONLY.test(String(p.dateTo ?? ""))) filtersPage.push('created_at < "' + quoteFilter(beijingDayBounds(p.dateTo).end) + '"');
    const pq = { indexUid: "rpc", q, limit: SEARCH_PAGE_SIZE, offset: p.pageOffset };
    const pageSort = pageSortArray(p.sort, p.sortOrder);   // 相关性为 null（不传 sort）
    if (pageSort) pq.sort = pageSort;
    pq.attributesToRetrieve = q ? PAGE_FIELDS.concat(["body_text"]) : PAGE_FIELDS;
    pq.attributesToHighlight = q ? ["title", "author", "body_text"] : ["title", "author"];
    if (q) { pq.attributesToCrop = ["body_text"]; pq.cropLength = 120; }
    if (filtersPage.length) pq.filter = filtersPage;
    idx.page = queries.length; queries.push(pq);
  }
  if (sections.disc) {
    const filtersThread = withPageStatus([], p.archived);
    if (p.threadCategory && NUM_ID.test(String(p.threadCategory))) filtersThread.push('category_id = "' + quoteFilter(p.threadCategory) + '"');
    if (p.threadAuthorUid != null) filtersThread.push("created_by_id = " + (NUM_ID.test(String(p.threadAuthorUid)) ? String(p.threadAuthorUid) : "-1"));
    else if (p.threadAuthor && p.threadAuthorUid === null) filtersThread.push("created_by_id = -1"); // 解析未完成/失败：空结果
    if (p.threadRelated) filtersThread.push('related_page = "' + quoteFilter(p.threadRelated) + '"');
    if (DATE_ONLY.test(String(p.threadFrom ?? ""))) filtersThread.push('created_at >= "' + quoteFilter(beijingDayBounds(p.threadFrom).start) + '"');
    if (DATE_ONLY.test(String(p.threadTo ?? ""))) filtersThread.push('created_at < "' + quoteFilter(beijingDayBounds(p.threadTo).end) + '"');
    const tq = { indexUid: "rpc_threads", q, limit: SEARCH_PAGE_SIZE, offset: p.threadOffset };
    if (SEARCH_SORTS.thread[p.threadSort]) tq.sort = SEARCH_SORTS.thread[p.threadSort];
    tq.attributesToRetrieve = THREAD_FIELDS;
    tq.attributesToHighlight = q ? ["title", "description"] : ["title"];
    if (q) { tq.attributesToCrop = ["description"]; tq.cropLength = 120; }
    if (filtersThread.length) tq.filter = filtersThread;
    idx.thread = queries.length; queries.push(tq);
    const filtersPost = withPageStatus([], p.archived);
    if (p.postThreadId) filtersPost.push('thread_id = "' + quoteFilter(p.postThreadId) + '"');
    if (p.postRelated) filtersPost.push('related_page = "' + quoteFilter(p.postRelated) + '"');
    // 优先级：用户显式输入的作者名 > URL 带来的 user_id
    if (p.postAuthor) {
      if (p.postAuthorUid != null) filtersPost.push("user_id = " + (NUM_ID.test(String(p.postAuthorUid)) ? String(p.postAuthorUid) : "-1"));
      else filtersPost.push("user_id = -1");   // 解析未完成/失败：空结果
    } else if (p.postUserId && NUM_ID.test(String(p.postUserId))) {
      filtersPost.push("user_id = " + String(p.postUserId));
    }
    if (DATE_ONLY.test(String(p.postFrom ?? ""))) filtersPost.push('created_at >= "' + quoteFilter(beijingDayBounds(p.postFrom).start) + '"');
    if (DATE_ONLY.test(String(p.postTo ?? ""))) filtersPost.push('created_at < "' + quoteFilter(beijingDayBounds(p.postTo).end) + '"');
    const poq = { indexUid: "rpc_posts", q, limit: SEARCH_PAGE_SIZE, offset: p.postOffset };
    if (SEARCH_SORTS.post[p.postSort]) poq.sort = SEARCH_SORTS.post[p.postSort];
    poq.attributesToRetrieve = POST_FIELDS;
    poq.attributesToHighlight = q ? ["title", "content"] : ["title"];
    if (q) { poq.attributesToCrop = ["content"]; poq.cropLength = 120; }
    if (filtersPost.length) poq.filter = filtersPost;
    idx.post = queries.length; queries.push(poq);
  }
  if (sections.page) {
    // 标签 facet（页面筛选的选项面板；恒带 page_status=1，与归档开关联动刷新）
    idx.tags = queries.length;
    queries.push({
      indexUid: "rpc", q: "", limit: 0, facets: ["tags"],
      filter: withPageStatus([], p.archived),
    });
  }
  // 用户名精确匹配（并进同一次 multiSearch，0 额外请求）：供「同名用户」提示与自动跳转
  if (q) {
    idx.user = queries.length;
    queries.push({
      indexUid: "rpc_users", q, limit: 20,
      attributesToRetrieve: ["user_id", "wikidot_name"],
    });
  }
  const bytes = p.preflight ? bodyBytes({ queries }) : null;
  if (p.preflight && bytes > MAX_BODY_BYTES) return { bytes, overLimit: true };
  const client = await loadClient();
  const results = await multiSearch(client, queries);
  const take = (i) => (i == null ? undefined : (results[i] ?? null));
  const out = {};
  if (sections.page) out.page = take(idx.page);
  if (sections.disc) { out.thread = take(idx.thread); out.post = take(idx.post); }
  if (sections.page) out.tags = take(idx.tags);
  if (idx.user != null) out.user = take(idx.user);
  out.bytes = bytes;
  out.overLimit = false;
  return out;
}

/** 首页筛选标签面元（跟随归档开关；一次调用 = 一次 multiSearch）。
 *  返回状态：complete（一次 multiSearch 覆盖该意图；调用方不区分未收录——静默空值）。
 *  入参 archived：归档开关（页面 this.archived 原样传入；true = 不过滤 page_status）。
 *  出参 = 面元分布对象（facetDistribution.tags || {}）；子查询为 null / 无面元 → {}。
 *  索引名 / 存活页过滤 / limit / 面元字段都收在本文件。
 *  未来对应 GET /api/v1/tag-facets/options。 */
export async function getTagFacetOptions(archived) {
  const client = await loadClient();
  const [res] = await multiSearch(client, [{
    indexUid: "rpc", q: "", limit: 0, facets: ["tags"],
    filter: withPageStatus([], archived),
  }]);
  return (res && res.facetDistribution && res.facetDistribution.tags) || {};
}

/* ---------- 页面明细（page.html）：查询构造（索引名 / 字段 / 排序 / 过滤 / 分页）都收在本文件 ---------- */

/** 页面明细首屏聚合（页面记录 / 修订首页 / 逐票 / 每日评分快照 / 版本选择器 / 逐票快照 / 全站最新快照档；
 *  一次调用 = 一次 multiSearch）。
 *  返回状态：missing（页面主索引缺失 → 该子查询在对应位置返回 null；页面按「页面内容尚未收录」降级）。
 *  入参 pageId：页面 id（字符串；页面已校验为数字串后才调用）；
 *    pageSize（可选，默认 10）：修订列表每页条数 = 批次参数，不改变业务语义（页面原样传 revPageSize）。
 *  出参 { page, revs, votes, snapshots, selector, voteSnapshots, archive }：七项与七条子查询同序，
 *    各 = 对应子查询的原始响应对象（hits / estimatedTotalHits / totalHits 原样，供页面按原逻辑消费）；
 *    缺失索引 → 该项为 null。
 *  索引名 / 过滤 / 排序 / limit / offset / 投影都收在本文件。
 *  未来对应 GET /api/v1/page/{id}。 */
export async function getPageDetail(pageId, pageSize) {
  const client = await loadClient();
  const pid = String(pageId);
  const revLimit = pageSize ?? 10;
  const [page, revs, votes, snapshots, selector, voteSnapshots, archive] = await multiSearch(client, [
    // ① 页面记录（不加 page_status=1：摘除页照常显示 + 徽章）
    { indexUid: "rpc", q: "", limit: 1, filter: ['id = "' + quoteFilter(pid) + '"'] },
    // ② 修订首页（唯一可排序字段 date_time）
    { indexUid: "rpc_revisions", q: "", limit: revLimit, offset: 0, filter: ['page_id = "' + quoteFilter(pid) + '"'], sort: ["date_time:desc"] },
    // ③ 逐票（无时间字段，不承诺排序）
    { indexUid: "rpc_votes", q: "", limit: 100, filter: ['page_id = "' + quoteFilter(pid) + '"'] },
    // ④ 每日评分快照（asc：趋势按时间正序画）
    { indexUid: "rpc_score_snapshots", q: "", limit: 5000, filter: ['page_id = "' + quoteFilter(pid) + '"'], sort: ["snapshot_date:asc"] },
    // ⑤ 版本选择器（limit 1000 + 瘦身投影，只要 revision_id / date_time）
    { indexUid: "rpc_revisions", q: "", limit: 1000, offset: 0, sort: ["date_time:desc"], filter: ['page_id = "' + quoteFilter(pid) + '"'], attributesToRetrieve: ["revision_id", "date_time"] },
    // ⑥ 逐票快照（desc）：最近投票按「最近变化日」倒序的排序映射来源
    { indexUid: "rpc_vote_snapshots", q: "", limit: 5000, sort: ["snapshot_date:desc"], filter: ['page_id = "' + quoteFilter(pid) + '"'] },
    // ⑦ 全站最新一档快照日期：无快照行的票（当日新投/改票）据此显示「今天」
    { indexUid: "rpc_vote_snapshots", q: "", limit: 1, sort: ["snapshot_date:desc"] },
  ]);
  return { page, revs, votes, snapshots, selector, voteSnapshots, archive };
}

/** 修订列表分页（一次调用 = 一次 multiSearch）。
 *  返回状态：partial（一次调用只覆盖该业务意图的一部分——offset 分页）。
 *  入参 pageId：页面 id；offset：分页起点（页面按翻页按钮算出，原样下发）；
 *    pageSize（可选，默认 10）：每页条数 = 批次参数（页面原样传 revPageSize）。
 *  出参 { revs }：revs = 子查询原始响应对象或 null（页面据 estimatedTotalHits / totalHits / hits
 *    复原表头与翻页按钮，缺失索引 → null → 页面显示「尚未收录」）。
 *  索引名 / 过滤 / 排序 / limit / offset 都收在本文件。
 *  未来对应 GET /api/v1/page/{id}/revisions。 */
export async function getPageRevisions(pageId, offset, pageSize) {
  const client = await loadClient();
  const [revs] = await multiSearch(client, [{
    indexUid: "rpc_revisions",
    q: "",
    limit: pageSize ?? 10,
    offset: offset,
    filter: ['page_id = "' + quoteFilter(pageId) + '"'],
    sort: ["date_time:desc"],
  }]);
  return { revs };
}

/** 指定修订的源码（源码对比基线 / 当前查看修订共用；一次调用 = 一次 multiSearch）。
 *  返回状态：missing（源码索引缺失 → status = "missing-index"；未命中 → status = "missing"）。
 *  入参 pageId：页面 id；revisionId：修订号（数值过滤、不加引号；页面已校验为数字串）。
 *  出参 { status, hit }：status ∈ "ok" | "missing" | "missing-index"；
 *    ok → hit = 子查询 hits[0]（content / content_full 原样，供页面取用）；
 *    missing / missing-index → hit = null（两处调用点据此写各自的既有文案，文案在页面里）。
 *  索引名 / 过滤 / limit 都收在本文件。
 *  未来对应 GET /api/v1/page/{id}/revision/{rev}/source。 */
export async function getRevisionSource(pageId, revisionId) {
  const client = await loadClient();
  const [res] = await multiSearch(client, [{
    indexUid: "rpc_revision_sources", q: "", limit: 1,
    filter: ['page_id = "' + quoteFilter(pageId) + '"', "revision_id = " + (NUM_ID.test(String(revisionId)) ? String(revisionId) : "-1")],
  }]);
  if (res === null) return { status: "missing-index", hit: null };
  const hit = (res.hits && res.hits[0]) || null;
  return { status: hit ? "ok" : "missing", hit };
}

/** 用户显示名回填（一次调用 = 一次 multiSearch）。
 *  返回状态：complete（一次 multiSearch 覆盖该意图；调用方不区分未收录——静默沿用旧值）。
 *  入参 ids：用户 id 数组（顺序即过滤串顺序；参数全 JSON 可表达；调用方保证非空——
 *    页面已有「无 id 早退」，故本函数不发空 IN 请求）。
 *  出参 = 子查询原始响应对象或 null（页面据 hits 建 user_id → wikidot_name 映射；
 *    响应为 null / 无 hits 时静默跳过，保留旧映射）。
 *  索引名 / 过滤 / limit 都收在本文件；limit 固定 200（一次回填的上限）。
 *  引用值统一走 quoteFilter（反斜杠、双引号转义；不再删引号，也不手写转义）。
 *  未来对应 GET /api/v1/users?ids=…。 */
export async function getUsersByIds(ids) {
  const client = await loadClient();
  const [userRes] = await multiSearch(client, [{
    indexUid: "rpc_users",
    q: "",
    limit: 200,
    filter: ["user_id IN [" + (ids || []).map((x) => '"' + quoteFilter(x) + '"').join(",") + "]"],
  }]);
  return userRes;
}

/* ---------- 用户页（user.html）：查询构造（索引名 / 字段 / 排序 / 过滤 / 分页）都收在本文件 ---------- */

/** 按显示名解析用户 ID（用户页 ?name= 入口；一次调用 = 一次 multiSearch）。
 *  返回状态：missing（用户索引缺失 → 子查询 null；页面置 userIndexMissing）。
 *  入参 name：显示名（字符串；页面保证非空才调用）。
 *  出参 = 子查询原始响应对象或 null（页面据 hits 做大小写不敏感精确匹配、再回退 hits[0]）。
 *  索引名 / q / limit / 投影都收在本文件；limit 固定 5。
 *  未来对应 GET /api/v1/users/by-name?name=…。 */
export async function getUserByName(name) {
  const client = await loadClient();
  const [res] = await multiSearch(client, [{
    indexUid: "rpc_users", q: String(name), limit: 5,
    attributesToRetrieve: ["user_id", "wikidot_name"],
  }]);
  return res;
}

/** 用户主页首屏聚合（资料 / 修订首页 / 作品首页 / 活跃度数据源 / 体裁面元 / 首次活动 /
 *  首次与最近帖文 / 站点体裁均值 / 发帖首页 / 全站最新一档投票快照日期；一次调用 = 一次 multiSearch）。
 *  返回状态：missing（用户主索引缺失 → 该子查询在对应位置返回 null；页面按「用户内容尚未收录」降级）。
 *  入参 userId：用户 id（字符串化后使用）；opts（批次参数，不改变业务语义）：
 *    revSize / pageSize / postSize（可选，各默认 10）= 三个首屏列表的每页条数（页面原样传 this.revSize 等）。
 *  出参 { user, revs, pages, heatEdits, heatVotes, tags, firstRev, firstPost, lastPost, sitePages, posts, archive }：
 *    十二项与十二条子查询同序，各 = 对应子查询的原始响应对象（hits / estimatedTotalHits / facetDistribution 原样）；
 *    缺失索引 → 该项为 null。索引名 / 过滤 / 排序 / limit / offset / 投影 / 面元都收在本文件。
 *  未来对应 GET /api/v1/users/{id}。 */
export async function getUserOverview(userId, opts = {}) {
  const client = await loadClient();
  const uid = String(userId);
  const revSize = opts.revSize ?? 10;
  const pageSize = opts.pageSize ?? 10;
  const postSize = opts.postSize ?? 10;
  const [user, revs, pages, heatEdits, heatVotes, tags, firstRev, firstPost, lastPost, sitePages, posts, archive] = await multiSearch(client, [
    { indexUid: "rpc_users", q: "", limit: 1, filter: ['user_id = "' + quoteFilter(uid) + '"'] },
    // 修订首页（唯一可排序字段 date_time；totalHits = 编辑数）
    { indexUid: "rpc_revisions", q: "", limit: revSize, offset: 0, sort: ["date_time:desc"], filter: ['user_id = "' + quoteFilter(uid) + '"'] },
    // 作品首页（totalHits = 创建页数）
    { indexUid: "rpc", q: "", limit: pageSize, offset: 0, sort: ["created_at:desc"], filter: ["created_by_id = " + (NUM_ID.test(uid) ? uid : "-1")] },
    // 活跃度数据源：编辑（单次最多 1000 条，拉不满由 getUserEditActivity 补扫）
    { indexUid: "rpc_revisions", q: "", limit: 1000, filter: ['user_id = "' + quoteFilter(uid) + '"'], attributesToRetrieve: ["revision_id", "date_time"] },
    // 活跃度数据源：投票（desc 兼作最近变化日排序映射；拉不满由 getUserVoteActivity 补扫）
    { indexUid: "rpc_vote_snapshots", q: "", limit: 1000, sort: ["snapshot_date:desc"], filter: ['user_id = "' + quoteFilter(uid) + '"'] },
    // 六类体裁面元（facets：tags 分布）
    { indexUid: "rpc", q: "", limit: 0, facets: ["tags"], filter: ["created_by_id = " + (NUM_ID.test(uid) ? uid : "-1")] },
    // 首次活动：最早一条修订
    { indexUid: "rpc_revisions", q: "", limit: 1, sort: ["date_time:asc"], filter: ['user_id = "' + quoteFilter(uid) + '"'], attributesToRetrieve: ["page_id", "date_time", "comments", "actions", "index"] },
    // 讨论串发言也是活动：最早 / 最新帖文
    { indexUid: "rpc_posts", q: "", limit: 1, sort: ["created_at:asc"], filter: ['user_id = "' + quoteFilter(uid) + '"'], attributesToRetrieve: ["id", "thread_id", "created_at", "content"] },
    { indexUid: "rpc_posts", q: "", limit: 1, sort: ["created_at:desc"], filter: ['user_id = "' + quoteFilter(uid) + '"'], attributesToRetrieve: ["id", "thread_id", "created_at", "content"] },
    // 雷达图第二层「站点均值」：全站页面 rating / votes / tags
    { indexUid: "rpc", q: "", limit: 1000, filter: ["page_status = 1"], attributesToRetrieve: ["rating", "rating_votes", "tags"] },
    // 最近发帖首页（totalHits = 发帖数）
    { indexUid: "rpc_posts", q: "", limit: postSize, offset: 0, sort: ["created_at:desc"], filter: ['user_id = "' + quoteFilter(uid) + '"'], attributesToRetrieve: ["id", "thread_id", "created_at", "content"] },
    // 全站最新一档快照日期：无快照行的票据此显示「今天」
    { indexUid: "rpc_vote_snapshots", q: "", limit: 1, sort: ["snapshot_date:desc"] },
  ]);
  return { user, revs, pages, heatEdits, heatVotes, tags, firstRev, firstPost, lastPost, sitePages, posts, archive };
}

/** 逐票分页（一次调用 = 一次 multiSearch；循环补拉由页面按 votesTotal 驱动）。
 *  返回状态：partial（一次调用只覆盖该业务意图的一部分——offset 分页/续拉）。
 *  入参 userId：用户 id；offset：下一起点（页面按已取条数推进，循环与 100000 防御上限留在页面）。
 *  出参 = 子查询原始响应对象或 null（hits / estimatedTotalHits 原样）。
 *  索引名 / 过滤 / limit 都收在本文件；limit 固定 1000（单次上限）。
 *  未来对应 GET /api/v1/users/{id}/votes?offset=…。 */
export async function getUserVotes(userId, offset) {
  const client = await loadClient();
  const [res] = await multiSearch(client, [{
    indexUid: "rpc_votes", q: "", limit: 1000, offset: offset,
    filter: ['user_id = "' + quoteFilter(userId) + '"'],
  }]);
  return res;
}

/** 主题标题 id→title 回填（两处调用点共用；一次调用 = 一次 multiSearch）。
 *  返回状态：complete（一次 multiSearch 覆盖该意图；两处调用点均静默取 hits，不区分未收录）。
 *  入参 ids：主题 id 数组（顺序即过滤串顺序）；limit（可选）：取回上限 = 批次参数 ——
 *    缺省按 ids.length + 5（最近发言回填的两条 id 即此值），作品/发帖列表回填由页面显式传 10。
 *  出参 = 子查询原始响应对象或 null（页面据 hits 建 id → title 映射；响应 null / 无 hits 静默跳过）。
 *  索引名 / 过滤 / 投影都收在本文件。引用值加引号（与页面原实现逐字一致）。
 *  未来对应 GET /api/v1/threads?ids=…。 */
export async function getThreadsByIds(ids, limit) {
  const client = await loadClient();
  const list = (ids || []).map((x) => String(x));
  const lim = limit ?? (list.length + 5);
  const [res] = await multiSearch(client, [{
    indexUid: "rpc_threads", q: "", limit: lim,
    filter: ["id IN [" + list.map((x) => '"' + quoteFilter(x) + '"').join(",") + "]"],
    attributesToRetrieve: ["id", "title"],
  }]);
  return res;
}

/** 页面摘要（body_text）回填（一次调用 = 一次 multiSearch）。
 *  返回状态：complete（一次 multiSearch 覆盖该意图；调用点静默取 hits）。
 *  入参 ids：页面 id 数组（顺序即过滤串顺序）；limit 固定 10；
 *    引用值**不加引号**（页面原实现逐字保留：数值 id 直接逗号连接）。
 *  出参 = 子查询原始响应对象或 null（页面据 hits 取 body_text 摘要）。
 *  索引名 / 过滤 / 投影都收在本文件。
 *  未来对应 GET /api/v1/pages/excerpts?ids=…。 */
export async function getPageExcerpts(ids) {
  const client = await loadClient();
  const list = (ids || []).map((x) => String(x));
  const [res] = await multiSearch(client, [{
    indexUid: "rpc", q: "", limit: 10,
    filter: ["id IN [" + list.map((x) => NUM_ID.test(x) ? x : "-1").join(",") + "]"],
    attributesToRetrieve: ["id", "body_text"],
  }]);
  return res;
}

/** 活跃度热力图（修订口径）全量扫描（一次调用 = 一次 scanAllDocs）。
 *  返回状态：partial（一次调用只覆盖该业务意图的一部分——全库分页扫描，可能取不全）。
 *  入参 userId：用户 id。
 *  出参 = { docs, complete, rounds, note }（scanAllDocs 原样透传；页面用 docs，
 *    并在 !complete 时把 note 记进热力图状态行）。
 *  索引名 / 过滤 / 排序字段都收在本文件。
 *  未来对应 GET /api/v1/users/{id}/activity/edits。 */
export async function getUserEditActivity(userId) {
  const client = await loadClient();
  return scanAllDocs(client, {
    indexUid: "rpc_revisions", fields: ["revision_id", "date_time"],
    filter: ['user_id = "' + quoteFilter(userId) + '"'], sortField: "date_time",
  });
}

/** 活跃度热力图（投票口径）全量扫描（一次调用 = 一次 scanAllDocs）。
 *  返回状态：partial（同 getUserEditActivity：全库分页扫描，可能取不全）。
 *  入参 userId：用户 id。
 *  出参 = { docs, complete, rounds, note }（原样透传；页面用 docs 与 note）。
 *  索引名 / 过滤 / 排序字段都收在本文件。
 *  未来对应 GET /api/v1/users/{id}/activity/votes。 */
export async function getUserVoteActivity(userId) {
  const client = await loadClient();
  return scanAllDocs(client, {
    indexUid: "rpc_vote_snapshots", fields: ["id", "page_id", "user_id", "snapshot_date", "value"],
    filter: ['user_id = "' + quoteFilter(userId) + '"'], sortField: "snapshot_date",
  });
}

/** 评分趋势输入（该用户全部页面的 id / rating / rating_votes / tags；一次调用 = 一次 multiSearch）。
 *  返回状态：missing（页面索引缺失 → 子查询 null；页面置 trendOk = false）。
 *  入参 userId：用户 id。
 *  出参 = 子查询原始响应对象或 null（页面据 hits 实时聚合统计卡与分类均值）。
 *  索引名 / 过滤 / limit / 投影都收在本文件；limit 固定 2000、无 sort / offset。
 *  未来对应 GET /api/v1/users/{id}/trend-pages。 */
export async function getUserTrendPages(userId) {
  const client = await loadClient();
  const [res] = await multiSearch(client, [{
    indexUid: "rpc", q: "", limit: 2000, filter: ["created_by_id = " + (NUM_ID.test(String(userId)) ? String(userId) : "-1")],
    attributesToRetrieve: ["id", "rating", "rating_votes", "tags"],
  }]);
  return res;
}

/** 作品评分趋势快照（按 id ≤200/批分批取全并合并；一次调用 = 0..N 次 multiSearch）。
 *  返回状态：complete（一次调用覆盖该意图所需数据；静默跳过 null 响应）。
 *  入参 pageIds：页面 id 数组（顺序即批次顺序）。
 *  出参 rows：合并后的命中行数组（hits 原样拼接；某批响应 null 时跳过该批）。
 *  索引名 / 过滤 / 排序 / limit / 投影 / 批次大小都收在本文件；ids 为空 → 0 请求。
 *  未来对应 GET /api/v1/pages/score-trend?ids=…。 */
export async function getPageScoreTrend(pageIds) {
  const client = await loadClient();
  const ids = (pageIds || []).map((x) => String(x));
  const rows = [];
  for (let i = 0; i < ids.length; i += 200) {
    const chunk = ids.slice(i, i + 200);
    const [res] = await multiSearch(client, [{
      indexUid: "rpc_score_snapshots", q: "", limit: 5000,
      sort: ["snapshot_date:asc"],
      filter: ["page_id IN [" + chunk.map((x) => '"' + quoteFilter(x) + '"').join(",") + "]"],
      attributesToRetrieve: ["page_id", "snapshot_date", "rating", "rating_votes"],
    }]);
    if (res) rows.push(...(res.hits || []));
  }
  return rows;
}

/** 作品列表分页（四页签标签过滤 + 两种排序；一次调用 = 一次 multiSearch）。
 *  返回状态：partial（一次调用只覆盖该业务意图的一部分——offset 分页）。
 *  入参 userId：用户 id；offset：分页起点；opts（批次参数，不改变业务语义）：
 *    tab（"all" / "original" / "translation" / "other"）、sort（"time" / "score"）、
 *    order（"desc" / "asc"）、pageSize（默认 10）——页面各自传 this.pageTab / pageSort / pageOrder / pageSize。
 *  出参 = 子查询原始响应对象或 null（hits / estimatedTotalHits 原样）。
 *  索引名 / 四页签过滤 / 排序映射 / limit / offset 都收在本文件。
 *  未来对应 GET /api/v1/users/{id}/pages?offset=…。 */
export async function getUserPages(userId, offset, opts = {}) {
  const client = await loadClient();
  const parts = ["created_by_id = " + (NUM_ID.test(String(userId)) ? String(userId) : "-1")];
  if (opts.tab === "original") parts.push('tags = 原创');
  else if (opts.tab === "translation") parts.push('tags = 翻译');
  else if (opts.tab === "other") parts.push('tags NOT IN ["原创", "翻译"]');
  const dir = opts.order === "asc" ? "asc" : "desc";
  const sort = opts.sort === "score"
    ? ["rating:" + dir, "rating_votes:" + dir, "created_at:desc"]
    : ["created_at:" + dir];
  const [res] = await multiSearch(client, [{
    indexUid: "rpc", q: "", limit: opts.pageSize ?? 10, offset: offset,
    sort, filter: parts,
  }]);
  return res;
}

/** 修订列表分页（一次调用 = 一次 multiSearch）。
 *  返回状态：partial（一次调用只覆盖该业务意图的一部分——offset 分页）。
 *  入参 userId：用户 id；offset：分页起点；opts.pageSize（可选，默认 10）——页面原样传 this.revSize。
 *  出参 = 子查询原始响应对象或 null（页面据 estimatedTotalHits / hits 复原表头与翻页按钮）。
 *  索引名 / 过滤 / 排序 / limit / offset 都收在本文件。
 *  未来对应 GET /api/v1/users/{id}/revisions?offset=…。 */
export async function getUserRevisions(userId, offset, opts = {}) {
  const client = await loadClient();
  const [res] = await multiSearch(client, [{
    indexUid: "rpc_revisions", q: "", limit: opts.pageSize ?? 10, offset: offset,
    sort: ["date_time:desc"], filter: ['user_id = "' + quoteFilter(userId) + '"'],
  }]);
  return res;
}

/** 帖文列表分页（一次调用 = 一次 multiSearch）。
 *  返回状态：partial（一次调用只覆盖该业务意图的一部分——offset 分页）。
 *  入参 userId：用户 id；offset：分页起点；opts.pageSize（可选，默认 10）——页面原样传 this.postSize。
 *  出参 = 子查询原始响应对象或 null（页面显式判 null 置「未收录」）。
 *  索引名 / 过滤 / 排序 / limit / offset / 投影都收在本文件。
 *  未来对应 GET /api/v1/users/{id}/posts?offset=…。 */
export async function getUserPosts(userId, offset, opts = {}) {
  const client = await loadClient();
  const [res] = await multiSearch(client, [{
    indexUid: "rpc_posts", q: "", limit: opts.pageSize ?? 10, offset: offset,
    sort: ["created_at:desc"], filter: ['user_id = "' + quoteFilter(userId) + '"'],
    attributesToRetrieve: ["id", "thread_id", "created_at", "content"],
  }]);
  return res;
}

/** 页面名回填（id → 标题 / 全名；按 id ≤200/批分批；一次调用 = 0..N 次 multiSearch）。
 *  返回状态：complete（一次调用覆盖该意图所需数据；静默跳过 null 响应）。
 *  入参 ids：页面 id 数组（顺序即批次顺序）。
 *  出参 hits：合并后的命中行数组（页面据 title / fullname 建映射；未命中的兜底由页面填自身 id）。
 *  索引名 / 过滤 / limit / 投影 / 批次大小都收在本文件；ids 为空 → 0 请求。
 *  未来对应 GET /api/v1/pages/names?ids=…。 */
export async function getPageNames(ids) {
  const client = await loadClient();
  const missing = (ids || []).map((x) => String(x)).filter(Boolean);
  const hits = [];
  for (let i = 0; i < missing.length; i += 200) {
    const chunk = missing.slice(i, i + 200);
    const [res] = await multiSearch(client, [{
      indexUid: "rpc", q: "", limit: 200,
      filter: ["id IN [" + chunk.map((x) => '"' + quoteFilter(x) + '"').join(",") + "]"],
      attributesToRetrieve: ["id", "fullname", "title"],
    }]);
    for (const h of (res && res.hits) || []) hits.push(h);
  }
  return hits;
}

/* ---------- 站头快捷搜索（shared/shell.js）：查询构造（索引名 / 分组顺序 / limit / page_status 过滤 / 高亮字段）都收在本文件 ---------- */
/** 站头搜索框下拉（页面 / 主题 / 帖文三组；一次调用 = 1–2 次 multiSearch）。
 *  返回状态：missing（论坛索引未收录 → 显式降级：只查页面组；两次都失败 → 原样抛给调用方）。
 *  入参 q：站头输入框的查询串（shell 原样传入；空串由调用方先拦下，本函数不判）。
 *  出参 = 子查询原始响应对象 { results: [...] }（正常 3 项 / 降级 1 项，与子查询顺序一致；
 *    调用方按 results[i] 缺省为空，null 语义与多子查询一致）。
 *  **有意偏离**：本函数不走 shared/search.js 的 multiSearch 帮助函数，而是直接调用
 *  client.multiSearch 请求——保留「缺失索引 → 抛错 → 只查页面组」的既有降级语义；
 *  帮助函数会内部剔除缺失索引并重试、按位返回 null，请求次数与降级路径都会变（唯一例外）。
 *  索引名 / 分组顺序 / limit / page_status 过滤 / 高亮字段都收在本文件。
 *  未来对应 GET /api/v1/search/quick?q=…。 */
export async function searchQuick(q) {
  const client = await loadClient();
  const queryOf = (indexUid) => ({
    indexUid: indexUid, q: q, limit: 5,
    filter: ["page_status = 1"],
    attributesToHighlight: ["title"],
  });
  try {
    return await client.multiSearch({ queries: [queryOf("rpc"), queryOf("rpc_threads"), queryOf("rpc_posts")] });
  } catch (err) {
    // 优雅降级：论坛索引未收录时仅查页面组（第二次再抛 → 原样抛给调用方清空下拉）
    return client.multiSearch({ queries: [queryOf("rpc")] });
  }
}

/* ---------- 编号状态（tools/series.html）：16k 请求体预检（查询构造与降级梯度都在本文件） ---------- */
/* 16k 预检降级梯度：缩页 → 轮数变多（降级写进状态行）；第一个装得下的 pageLimit 即用。 */
const PAGE_LIMITS = [1000, 500, 200];
/** 编号状态（tools/series.html）的 16k 请求体预检：纯计算、0 请求。
 *  与真实扫描同口径构造一条子查询（indexUid / q / limit / offset /
 *  attributesToRetrieve / sort / filter），按 PAGE_LIMITS 梯度取第一个装得下的 pageLimit。
 *  入参 fields：本页要读的领域属性清单（必须与真实扫描同一份，预检才量得准）。
 *  出参 { pageLimit, bytes, degraded, over }：bytes = 选中那一档的请求体字节数；
 *  degraded = 用了比梯度首项更小的 pageLimit；over = true 表示最小页仍超 16k
 *  （调用方据此报错放弃：预检本身 0 请求，此时也不发扫描请求）。
 *  未来对应 GET /api/v1/pages/scan/plan。 */
export function planScanPageLimit(fields) {
  let bytes = 0;
  for (const limit of PAGE_LIMITS) {
    bytes = bodyBytes({ queries: [{
      indexUid: "rpc", q: "", limit, offset: 0,
      attributesToRetrieve: fields, sort: ["created_at:desc"],
      filter: withPageStatus([], false),   // 与真实扫描同口径（16k 预检要量准）
    }] });
    if (bytes <= MAX_BODY_BYTES) {
      return { pageLimit: limit, bytes, degraded: limit !== PAGE_LIMITS[0], over: false };
    }
  }
  return { pageLimit: PAGE_LIMITS[PAGE_LIMITS.length - 1], bytes, degraded: true, over: true };
}
