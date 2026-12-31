/* ================================================================
 * tools.js — 工具页共享模块（辞渊计划，无构建方案）
 * 内容：ECharts 懒加载与图表渲染、编辑距离（疑似拼错判定）、
 *       连续数字区间合并、直方图分桶、趋势周聚合与北京日界换算。
 * 约定：图表容器 <div class="chart-canvas"> 由本模块接管；
 *       ECharts 只在首次渲染图表时动态 import（/vendor/echarts.min.js）。
 * ================================================================ */

const ECHARTS_URL = "/vendor/echarts.min.js";

let echartsLib = null;      // 懒加载后的 window.echarts
let echartsLoading = null;  // 加载中的 Promise（并发去重）

/** 懒加载 ECharts（首次调用才 import；UMD 构建执行后挂 window.echarts）。 */
async function loadEcharts() {
  if (echartsLib) return echartsLib;
  if (!echartsLoading) {
    echartsLoading = import(ECHARTS_URL).then(() => {
      echartsLib = window.echarts;
      if (!echartsLib) throw new Error("ECharts加载失败（window.echarts未挂载）");
      return echartsLib;
    }).catch((err) => {
      echartsLoading = null;   // 失败后允许重试
      throw err;
    });
  }
  return echartsLoading;
}

/** 渲染图表：el 为 <div class="chart-canvas">；返回 echarts 实例。 */
export async function renderChart(el, option) {
  const echarts = await loadEcharts();
  let inst = echarts.getInstanceByDom(el);
  if (!inst) inst = echarts.init(el, null, { renderer: "canvas" });
  inst.setOption(option, true);
  return inst;
}

/** 窗口缩放时自适应（页面统一调用一次：resizeAllCharts()）。 */
export function resizeAllCharts() {
  if (!echartsLib) return;
  document.querySelectorAll(".chart-canvas").forEach((el) => {
    const inst = echartsLib.getInstanceByDom(el);
    if (inst) inst.resize();
  });
}

/* ---------- 编辑距离（Levenshtein） ---------- */
export function editDistance(a, b) {
  const s = String(a ?? "");
  const t = String(b ?? "");
  if (s === t) return 0;
  if (!s.length) return t.length;
  if (!t.length) return s.length;
  let prev = new Array(t.length + 1);
  let curr = new Array(t.length + 1);
  for (let j = 0; j <= t.length; j++) prev[j] = j;
  for (let i = 1; i <= s.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= t.length; j++) {
      curr[j] = Math.min(
        prev[j] + 1,
        curr[j - 1] + 1,
        prev[j - 1] + (s[i - 1] === t[j - 1] ? 0 : 1)
      );
    }
    [prev, curr] = [curr, prev];
  }
  return prev[t.length];
}

/* ---------- 连续数字区间合并（编号状态工具） ---------- */
/** nums: 已占用的整数集合/数组 → ["4174 - 4177", "4200", ...]（连续段合并）。 */
export function mergeRanges(nums) {
  const sorted = [...new Set(nums)].map(Number).filter((n) => Number.isInteger(n)).sort((a, b) => a - b);
  const out = [];
  let start = null, prev = null;
  for (const n of sorted) {
    if (start === null) { start = prev = n; continue; }
    if (n === prev + 1) { prev = n; continue; }
    out.push(start === prev ? String(start) : start + " - " + prev);
    start = prev = n;
  }
  if (start !== null) out.push(start === prev ? String(start) : start + " - " + prev);
  return out;
}

/* ---------- 直方图分桶（标签偏好：纯客户端） ---------- */
/** values: 数值数组 → buckets 个桶：[{from, to, label, count}]（首尾含、线性等宽）。 */
export function binHistogram(values, buckets = 100) {
  const nums = values.map(Number).filter((n) => Number.isFinite(n));
  const out = [];
  if (!nums.length) return out;
  const min = Math.min(...nums);
  const max = Math.max(...nums);
  if (min === max) return [{ from: min, to: max, label: String(min), count: nums.length }];
  const width = (max - min) / buckets;
  for (let i = 0; i < buckets; i++) {
    const from = min + i * width;
    const to = min + (i + 1) * width;
    const count = nums.filter((n) => n >= from && (i === buckets - 1 ? n <= to : n < to)).length;
    if (count > 0) out.push({ from, to, label: String(Math.round(from)), count });
  }
  return out;
}

/** 深色/白色主题下 ECharts 基础配色（各工具页共用）。
 *  heatEmpty/heatLevels = 活跃度热力图分档蓝（站点钢蓝系，非线性：
 *  空档底色可见、四档蓝由暗到亮，visualMap min=1 → 单次活跃即第一档）。 */
export function chartTheme(light) {
  return {
    textColor: light ? "#333" : "#c0c0c0",
    borderColor: light ? "#999" : "#555",
    panelColor: light ? "#eee" : "#1d2022",
    accent: light ? "#2266bf" : "#548de0",
    heatEmpty: light ? "#ebedf0" : "#26292e",
    heatLevels: light
      ? ["#d3e3f8", "#a9c9f0", "#7aa8e0", "#2266bf"]
      : ["#1c3352", "#28507e", "#3a6ea8", "#548de0"],
  };
}

/** 热力图「投票日」合并（纯函数，可离线测）：
 *  - planeHits：`rpc_vote_snapshots` 行（每日变化行，value=0 为撤票行）
 *  - liveVotes：`rpc_votes` 当前票行（带 changed_at 变化日）
 *  平面已有变化日直接计数；**当天新投/改票尚未入档**（快照次日 0:00 才写昨天）→
 *  用 changed_at 补齐，并按 (page_id|user_id|date) 与平面去重，避免入档后重复计数。
 *  就地更新并返回 days（键 = 日期，值 = {date, edits, votes}）。 */
export function mergeVoteDays(days, planeHits, liveVotes) {
  const seen = new Set();
  for (const r of planeHits || []) {
    const d = String(r.snapshot_date || "");
    if (!d) continue;
    days[d] = days[d] || { date: d, edits: 0, votes: 0 };
    days[d].votes += 1;
    seen.add(String(r.page_id || "") + "|" + String(r.user_id || "") + "|" + d);
  }
  for (const v of liveVotes || []) {
    const d = String(v.changed_at || "");
    if (!d) continue;
    const key = String(v.page_id || "") + "|" + String(v.user_id || "") + "|" + d;
    if (seen.has(key)) continue;
    days[d] = days[d] || { date: d, edits: 0, votes: 0 };
    days[d].votes += 1;
  }
  return days;
}

/* ---------- 趋势图共享：日期标签 + 跨年按周聚合 ---------- */
/** dateStr "YYYY-MM-DD"：同年 → "MM-DD"（月-日补零）；跨年 → "YYYY-MM"。
 *  非法输入原样返回。 */
export function chartDateLabel(dateStr, crossYear) {
  const s = String(dateStr ?? "");
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return s;
  return crossYear ? m[1] + "-" + m[2] : m[2] + "-" + m[3];
}

/** 投票时间 cutoff：2026-08-20/08-28 有批量数据引入，2026-09-01 前快照系统
 *  不稳定——该日前的投票时间一律显示 unknown（真值必为 YYYY-MM-DD）。 */
export const VOTE_TIME_CUTOFF = "2026-09-01";

/** 北京今日（YYYY-MM-DD）：快照日期与投票时间一律按北京日历日。 */
export function beijingToday() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

/** 热力图与「活跃天数」共用的「最近一年」窗口（北京日）：{ start: 今天 − 364 天, today }。
 *  两处必须同源，保证八格活跃天数与热力图口径一致。 */
export function beijingYearWindow() {
  const today = beijingToday();
  const start = new Date(Date.parse(today + "T00:00:00Z") - 364 * 86400000).toISOString().slice(0, 10);
  return { start, today };
}

/** 时间戳 → **北京日历日**（YYYY-MM-DD）。索引里的时间戳（date_time / created_at /
 *  edited_at）一律是抓取侧写入的 UTC ISO 串，而站上一切「哪一天」都按北京日界：
 *  直接 `slice(0, 10)` 取到的是 UTC 日，会把北京 00:00–08:00 的编辑算到前一天。
 *  已是日期串（快照日 snapshot_date / 投票变化日 changed_at）原样返回；
 *  非法输入退化为前 10 个字符，绝不抛错。 */
export function beijingDay(stamp) {
  const s = String(stamp ?? "").trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
  if (!m) return s.slice(0, 10);
  if (m[4] == null) return m[1] + "-" + m[2] + "-" + m[3];   // 日期串：无需换算
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]),
                     Number(m[4]), Number(m[5]), Number(m[6] || 0));
  return new Date(t + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

/** 北京日历日 → 该日在 UTC 时间戳字段上的**比较边界**（秒级串，供索引 filter 做字符串比较）。
 *  北京日 D 覆盖 UTC [D-1T16:00, DT16:00)：索引里的日期串 / 时间戳串都能直接和它比。
 *  非法输入返回 null（调用方回退原值）。 */
export function beijingDayBounds(day) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day ?? "").trim());
  if (!m) return null;
  const base = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return {
    start: new Date(base - 8 * 3600 * 1000).toISOString().slice(0, 19),
    end: new Date(base + 16 * 3600 * 1000).toISOString().slice(0, 19),
  };
}

function prevDay(iso) {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** 投票时间显示口径（三档；snapDate/changedAt/latestArchive 均为 YYYY-MM-DD）：
 *  ① changedAt（抓取侧观测到的「变化日」）优先——新投/改票**当天**即显示真值，
 *     不必等次日快照（快照是 0:00 档写"昨天"，当天必然还没有行）；
 *  ② 无 changedAt 但有快照行 → 快照口径（VOTE_TIME_CUTOFF 之前不稳定 → unknown）；
 *  ③ 两者皆无 = 该票出现在**最新一档快照之后** → 最新档 ≥ 昨天时它必为今天产生，
 *     直接返回今天的日期串；快照滞后（门控阻塞）而无从判断时才回退 unknown。
 *  时间列格式统一为 YYYY-MM-DD（与其它时间列一致，不做「今天」这类相对表述）；
 *  只有真正无法定日（cutoff 前 / 无任何档期可参照）才显示 unknown。
 *  latestArchive = rpc_vote_snapshots 全站最新一档日期；today = beijingToday()。 */
export function voteTimeLabel(snapDate, changedAt, latestArchive, today) {
  const c = String(changedAt ?? "");
  if (/^\d{4}-\d{2}-\d{2}$/.test(c)) return c;
  const d = String(snapDate ?? "");
  if (d) return d < VOTE_TIME_CUTOFF ? "unknown" : d;
  const a = String(latestArchive ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a)) return "unknown";
  return today && a >= prevDay(today) ? today : "unknown";
}

/** 跨度 >365 天 → 按周桶聚合：桶键 = 该日所在周的周一 ISO 日期（附在点的 `_wkey` 上）；
 *  桶值 = 桶内最后一个值（前向填充语义）。返回 { points, weekly }——weekly=false 时
 *  points 原样引用。调用方保证 points 按日期升序；「今天」末点不参与聚合，聚合后单独追加。 */
export function weeklyAggregate(points, getDate) {
  if (!Array.isArray(points) || points.length < 2) return { points, weekly: false };
  const dates = points.map((p) => String(getDate(p) ?? ""));
  const first = dates[0];
  const last = dates[dates.length - 1];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(first) || !/^\d{4}-\d{2}-\d{2}$/.test(last)) {
    return { points, weekly: false };
  }
  const spanDays = (Date.parse(last + "T00:00:00Z") - Date.parse(first + "T00:00:00Z")) / 86400000;
  if (!(spanDays > 365)) return { points, weekly: false };
  const buckets = new Map();
  const order = [];
  points.forEach((p, i) => {
    const key = mondayOf(dates[i]);
    const clone = Object.assign({}, p, { _wkey: key });
    if (!buckets.has(key)) order.push(key);
    buckets.set(key, clone);   // 同桶覆盖 = 桶内最后值
  });
  order.sort();
  return { points: order.map((key) => buckets.get(key)), weekly: true };
}

function mondayOf(iso) {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));   // 周一=0
  return d.toISOString().slice(0, 10);
}
