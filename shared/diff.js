/* ================================================================
 * diff.js — 源码对比（行级，零依赖；辞渊计划，无构建方案）
 *
 * 原理参照 SCPPER-CN 的「对比版本」：把两个版本的源码按**行**比对，给出
 * 逐行的「新增 / 删除 / 未变」，配行号、折叠未变化的整段、可切换合并 / 并排。
 * 差别只在于实现：本方案不引第三方 diff 库——先裁掉公共前后缀（廉价快路径），
 * 再对中间段做 LCS（有规模上限），超限时退化为「整段变化」并在 stats.coarse 标记，
 * 页面据此写明原因（降级必须可见）。
 * ================================================================ */

const DP_CELL_CAP = 1000000;   // LCS 动态规划格子上限（Uint32 矩阵 ≤ 4MB）
const MAX_LINES = 20000;       // 任一侧行数超过它直接走整段变化（防呆）

/** 文本 → 行数组：CRLF 归一；末尾单个换行不算一行（避免"末行换行差异"被当成改动）。 */
function splitLines(text) {
  const s = String(text == null ? "" : text).replace(/\r\n?/g, "\n").replace(/\n$/, "");
  return s === "" ? [] : s.split("\n");
}

/** 比较键：勾选「忽略行尾空白」时去掉行尾空白再比（行内空白照旧参与比较）。 */
function keyOf(line, ignoreWhitespace) {
  return ignoreWhitespace ? line.replace(/[ \t]+$/, "") : line;
}

function pushOp(ops, type, line) {
  const last = ops[ops.length - 1];
  if (last && last.type === type) last.lines.push(line);
  else ops.push({ type: type, lines: [line] });
}

/** 中间段 LCS（返回 ops 片段）；规模超限返回 null 交给调用方退化。 */
function lcsOps(x, y, kx, ky) {
  const n = x.length, m = y.length;
  const width = m + 1;
  const dp = new Uint32Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i * width + j] = kx[i] === ky[j]
        ? dp[(i + 1) * width + j + 1] + 1
        : Math.max(dp[(i + 1) * width + j], dp[i * width + j + 1]);
    }
  }
  const ops = [];
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (kx[i] === ky[j]) { pushOp(ops, "equal", x[i]); i++; j++; }
    else if (dp[(i + 1) * width + j] >= dp[i * width + j + 1]) { pushOp(ops, "del", x[i]); i++; }
    else { pushOp(ops, "add", y[j]); j++; }
  }
  while (i < n) { pushOp(ops, "del", x[i]); i++; }
  while (j < m) { pushOp(ops, "add", y[j]); j++; }
  return ops;
}

/** 统计：新增 / 删除行数与「变化块」数（相邻的删+增算一块）。 */
function summarize(ops) {
  let added = 0, removed = 0, blocks = 0, inBlock = false;
  for (const op of ops) {
    if (op.type === "equal") { inBlock = false; continue; }
    if (!inBlock) { blocks++; inBlock = true; }
    if (op.type === "add") added += op.lines.length;
    else removed += op.lines.length;
  }
  return { added: added, removed: removed, blocks: blocks };
}

/**
 * 行级对比。baseText / compareText 为旧、新两个版本的源码。
 * 返回 { ops, stats }：ops = [{type: "equal"|"add"|"del", lines: [...]}]（按原文顺序）
 * stats = { added, removed, blocks, coarse }（coarse = 规模超限、按整段变化处理）。
 */
export function diffLines(baseText, compareText, options) {
  const opts = options || {};
  const ignoreWs = !!opts.ignoreWhitespace;
  const a = splitLines(baseText);
  const b = splitLines(compareText);
  const ka = a.map(function (l) { return keyOf(l, ignoreWs); });
  const kb = b.map(function (l) { return keyOf(l, ignoreWs); });

  let head = 0;
  while (head < a.length && head < b.length && ka[head] === kb[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head
         && ka[a.length - 1 - tail] === kb[b.length - 1 - tail]) tail++;

  const midA = a.slice(head, a.length - tail);
  const midB = b.slice(head, b.length - tail);
  const midKA = ka.slice(head, ka.length - tail);
  const midKB = kb.slice(head, kb.length - tail);

  let mid = [], coarse = false;   // 中间段为空 = 两侧完全一致（公共前后缀之外无内容）
  const cells = (midA.length + 1) * (midB.length + 1);
  if (midA.length && midB.length) {
    if (midA.length <= MAX_LINES && midB.length <= MAX_LINES && cells <= DP_CELL_CAP) {
      mid = lcsOps(midA, midB, midKA, midKB);
    } else {
      coarse = true;
      mid = [];
      for (const line of midA) pushOp(mid, "del", line);
      for (const line of midB) pushOp(mid, "add", line);
    }
  } else if (midA.length) {
    mid = [];
    for (const line of midA) pushOp(mid, "del", line);
  } else if (midB.length) {
    mid = [];
    for (const line of midB) pushOp(mid, "add", line);
  }

  const ops = [];
  for (let i = 0; i < head; i++) pushOp(ops, "equal", a[i]);
  for (const op of mid) for (const line of op.lines) pushOp(ops, op.type, line);
  for (let i = a.length - tail; i < a.length; i++) pushOp(ops, "equal", a[i]);

  const stats = summarize(ops);
  stats.coarse = coarse;
  return { ops: ops, stats: stats };
}

/** 是否完全一致（忽略可选口径后无变化）。 */
export function isSameDiff(stats) {
  return !stats || (!stats.blocks && !stats.added && !stats.removed);
}

/* ---------- 视图行模型 ---------- */

/** 折叠判定：未变化段超过 2×上下文 + 1 行就折（**展开态不在此判断**——折叠条要留着，
 *  由调用方在展开时把隐藏行插在折叠条之后，随时能再折回去）。 */
function foldPlan(lines, context, collapse) {
  if (!collapse || lines.length <= context * 2 + 1) return null;
  return { head: context, skipped: lines.length - context * 2, tail: context };
}

/**
 * 合并视图行：{kind:"row", type, oldLine, newLine, text, key}
 *              {kind:"fold", id, skipped, oldRange, newRange, expanded, key}
 * 行号为 1 起；折叠掉的行照样推进行号（展开后编号自然衔接）。
 */
export function buildUnifiedRows(ops, options) {
  const opts = options || {};
  const context = Math.max(0, opts.contextLines == null ? 2 : opts.contextLines);
  const collapse = opts.collapseUnchanged !== false;
  const expanded = opts.expanded || {};
  const rows = [];
  let oldNo = 1, newNo = 1, seq = 0;
  ops.forEach(function (op, opIndex) {
    if (op.type === "equal") {
      const foldId = "f" + opIndex;
      const plan = foldPlan(op.lines, context, collapse);
      const emit = function (line, index) {
        rows.push({ kind: "row", type: "equal", oldLine: oldNo + index, newLine: newNo + index, text: line, key: "r" + (seq++) });
      };
      if (!plan) {
        op.lines.forEach(emit);
      } else {
        const isExpanded = !!(expanded && expanded[foldId]);
        for (let i = 0; i < plan.head; i++) emit(op.lines[i], i);
        rows.push({
          kind: "fold", id: foldId, skipped: plan.skipped, expanded: isExpanded,
          oldRange: [oldNo + plan.head, oldNo + plan.head + plan.skipped - 1],
          newRange: [newNo + plan.head, newNo + plan.head + plan.skipped - 1],
          key: "fold-" + foldId,
        });
        // 展开态：折叠条留着（随时能再折回去），被折起来的行原样插在它后面
        if (isExpanded) {
          for (let i = plan.head; i < op.lines.length - plan.tail; i++) emit(op.lines[i], i);
        }
        for (let i = op.lines.length - plan.tail; i < op.lines.length; i++) emit(op.lines[i], i);
      }
      oldNo += op.lines.length;
      newNo += op.lines.length;
      return;
    }
    op.lines.forEach(function (line) {
      if (op.type === "del") {
        rows.push({ kind: "row", type: "del", oldLine: oldNo, newLine: null, text: line, key: "r" + (seq++) });
        oldNo++;
      } else {
        rows.push({ kind: "row", type: "add", oldLine: null, newLine: newNo, text: line, key: "r" + (seq++) });
        newNo++;
      }
    });
  });
  return rows;
}

/**
 * 并排视图行：{kind:"row", type:"equal"|"change", leftLine, leftText, rightLine, rightText, key}
 * 变化块里的删行与增行按序左右配对（少的一侧留空），与参照站同构。
 */
export function buildSplitRows(ops, options) {
  const opts = options || {};
  const context = Math.max(0, opts.contextLines == null ? 2 : opts.contextLines);
  const collapse = opts.collapseUnchanged !== false;
  const expanded = opts.expanded || {};
  const rows = [];
  let oldNo = 1, newNo = 1, seq = 0;
  let i = 0;
  while (i < ops.length) {
    const op = ops[i];
    if (op.type === "equal") {
      const foldId = "f" + i;
      const plan = foldPlan(op.lines, context, collapse);
      const emit = function (line, index) {
        rows.push({
          kind: "row", type: "equal",
          leftLine: oldNo + index, leftText: line,
          rightLine: newNo + index, rightText: line,
          key: "r" + (seq++),
        });
      };
      if (!plan) {
        op.lines.forEach(emit);
      } else {
        const isExpanded = !!(expanded && expanded[foldId]);
        for (let k = 0; k < plan.head; k++) emit(op.lines[k], k);
        rows.push({
          kind: "fold", id: foldId, skipped: plan.skipped, expanded: isExpanded,
          oldRange: [oldNo + plan.head, oldNo + plan.head + plan.skipped - 1],
          newRange: [newNo + plan.head, newNo + plan.head + plan.skipped - 1],
          key: "fold-" + foldId,
        });
        if (isExpanded) {
          for (let k = plan.head; k < op.lines.length - plan.tail; k++) emit(op.lines[k], k);
        }
        for (let k = op.lines.length - plan.tail; k < op.lines.length; k++) emit(op.lines[k], k);
      }
      oldNo += op.lines.length;
      newNo += op.lines.length;
      i++;
      continue;
    }
    // 收集连续的变化段（del / add 相邻混合 = 一个变化块）
    const dels = [], adds = [];
    while (i < ops.length && ops[i].type !== "equal") {
      const cur = ops[i];
      for (const line of cur.lines) (cur.type === "del" ? dels : adds).push(line);
      i++;
    }
    const pairCount = Math.max(dels.length, adds.length);
    for (let k = 0; k < pairCount; k++) {
      const hasLeft = k < dels.length, hasRight = k < adds.length;
      rows.push({
        kind: "row", type: "change",
        leftLine: hasLeft ? oldNo++ : null, leftText: hasLeft ? dels[k] : "",
        rightLine: hasRight ? newNo++ : null, rightText: hasRight ? adds[k] : "",
        leftType: hasLeft ? "del" : null, rightType: hasRight ? "add" : null,
        key: "r" + (seq++),
      });
    }
  }
  return rows;
}

/** 折叠行提示文案（旧 / 新行号区间，1 起、含两端）。 */
export function foldRangeText(row) {
  const fmt = function (r) { return r ? r[0] + "-" + r[1] : ""; };
  if (!row || row.kind !== "fold") return "";
  return "旧 " + fmt(row.oldRange) + " / 新 " + fmt(row.newRange);
}
