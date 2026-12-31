/* ================================================================
 * shell.js — 全站共享外壳（辞渊计划，无构建 Vue 化；普通脚本）
 *
 * 职责（唯一允许用模板字符串的共享组件）：
 *   1. 头带（站名「辞渊计划」/标语「上穷碧落下黄泉」/主题开关/右上快捷搜索/
 *      导航条）与页脚——以后只改这一个文件；
 *   2. 导航：首页 /、主站（外链）、讨论、统计、**工具（下拉 4 个工具页；「标签偏好」已隐藏）**、
 *      关于。「工具」父项 href="#"、点击时 preventDefault，
 *      靠 .dd-menu 的 :hover / :focus-within 展开（触屏点击父项获焦即展开）；
 *   3. 右上快捷搜索：三类型分组下拉（页面/主题/帖文三组，查询由 shared/api.js 的 searchQuick(q) 合并成 1 次请求，
 *      组标题「页面/主题/帖文」），回车/提交跳 /?type=<组>&q=；
 *   4. 主题切换：记忆键 rpc-search.theme + 反转跟随系统。
 *
 * 使用：<body data-page="..."> 后先引 vue.global.prod.js 再引本文件；
 *      页面拿到 SDK client 后调用 window.RPCShell.setClient(client)
 *      启用快捷搜索下拉（index 页同样调用）。
 * ================================================================ */
(function () {
  "use strict";
  // 防重复加载/重复挂载：既查全局标记，也查外壳根节点（防异常加载顺序下的双渲染）
  if (window.RPCShell || document.getElementById("shell-root")) return;

  var THEME_KEY = "rpc-search.theme";

  /* ---------- 主题：先于渲染同步应用（反转跟随系统） ---------- */
  var theme = "dark";
  try { theme = localStorage.getItem(THEME_KEY) || ""; } catch (err) {}
  if (theme !== "light" && theme !== "dark") {
    theme = "light";
    try {
      if (window.matchMedia && window.matchMedia("(prefers-color-scheme: light)").matches) {
        theme = "dark";
      }
    } catch (err) {}
  }
  document.documentElement.setAttribute("data-theme", theme);

  /* 北京日历日：与shared/tools.js的beijingDay同源（外壳是普通脚本，不能 import）。
     索引时间戳是 UTC，直接 slice(0,10) 会把北京 00:00–08:00 记到前一天。 */
  function bjDay(stamp) {
    var s = String(stamp == null ? "" : stamp).trim();
    var m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
    if (!m) return s.slice(0, 10);
    if (m[4] == null) return m[1] + "-" + m[2] + "-" + m[3];
    var t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] || 0));
    return new Date(t + 8 * 3600 * 1000).toISOString().slice(0, 10);
  }

  var body = document.body;
  var page = body.getAttribute("data-page") || "template";
  var sharedClient = null;   // 页面经 RPCShell.setClient 注入的 SDK client
  // 普通脚本不能静态 import ESM：快捷搜索按需动态加载业务层（首次搜索一次、之后模块表缓存命中）
  var apiP = null;
  function api() { return apiP || (apiP = import("/shared/api.js")); }

  var NAV = [
    { key: "index",   label: "首页", href: "/" },
    { key: "main",    label: "主站", href: "https://rpc-wiki-cn.wikidot.com/", external: true },
    { key: "thread",  label: "讨论", href: "/forum.html" },
    { key: "stats",   label: "统计", href: "/stats.html" },
    // 「工具」下拉（4个工具页，顺序固定）：父项无实际地址，展开方式见文件头注释；
    // 增删工具页时同步这里 + data-page 前缀映射（下方 activeKey）
    // 注意：「标签偏好」（/tools/tag-analytics.html）按需求**已从导航隐藏**，仅直链可达
    { key: "tools", label: "工具", dropdown: [
      { label: "数据分析", href: "/tools/analytics.html" },
      { label: "标签检查", href: "/tools/tag-check.html" },
      { label: "编号状态", href: "/tools/series.html" },
      { label: "征文总览", href: "/tools/contests.html" },
    ]},
    { key: "about", label: "关于", href: "/about.html" },
  ];
  // tools-* 页的 data-page 统一为 "tools"；thread 页 data-page="thread"
  var activeKey = page.indexOf("tools") === 0 ? "tools" : page;

  var headerTemplate =
    '<div id="container-wrap">' +
    '  <div id="site-header">' +
    '    <h1><a href="/"><span>辞渊计划</span></a></h1>' +
    '    <h2><span>上穷碧落下黄泉</span></h2>' +
    '    <button type="button" id="theme-toggle" :aria-pressed="isLight" :title="isLight ? \'切换至深色模式\' : \'切换至白色模式\'" aria-label="切换白色/深色模式" @click="toggleTheme"></button>' +
    '    <div id="search-top-box">' +
    '      <form id="search-top-form" autocomplete="off" @submit.prevent="submitSearch">' +
    '        <input id="search-top-input" type="search" placeholder="搜索网站…" aria-label="顶部搜索" v-model.trim="q" @input="onInput" @focus="onInput">' +
    '        <button type="submit" class="search-top-btn">搜索</button>' +
    '      </form>' +
    '      <div id="search-top-dropdown" v-show="open">' +
    '        <div v-for="g in groups" :key="g.type" class="dd-group">' +
    '          <div class="dd-group-title" @mousedown.prevent="jumpGroup(g.type)">{{ g.label }} ›</div>' +
    '          <a v-for="h in g.hits" :key="g.type + h.id" class="dd-item" :href="hitHref(g.type, h)" target="_self" @mousedown.prevent="goHit(g.type, h)">' +
    '            <span v-html="hitTitle(h)"></span>' +
    '            <span class="dd-meta">{{ hitMeta(g.type, h) }}</span>' +
    '          </a>' +
    '          <div v-if="!g.hits.length" class="dd-empty">无结果</div>' +
    '        </div>' +
    '      </div>' +
    '    </div>' +
    '    <nav id="top-bar" aria-label="站内导航">' +
    '      <ul>' +
    '        <li v-for="item in nav" :key="item.key" :class="{ \'has-dd\': item.dropdown }">' +
    '          <a :href="item.href || \'#\'" @click="item.dropdown && $event.preventDefault()" :class="{ active: item.key === activeKey }" :target="item.external ? \'_blank\' : \'_self\'" :rel="item.external ? \'noopener noreferrer\' : \'\'">{{ item.label }}</a>' +
    '          <div v-if="item.dropdown" class="dd-menu">' +
    '            <a v-for="d in item.dropdown" :key="d.href" :href="d.href">{{ d.label }}</a>' +
    '          </div>' +
    '        </li>' +
    '      </ul>' +
    '    </nav>' +
    '  </div>' +
    '</div>';

  var app = Vue.createApp({
    data: function () {
      return {
        nav: NAV,
        activeKey: activeKey,
        isLight: theme === "light",
        q: "",
        open: false,
        groups: [
          { type: "page", label: "页面", hits: [] },
          { type: "thread", label: "主题", hits: [] },
          { type: "post", label: "帖文", hits: [] },
        ],
        seq: 0,
      };
    },
    mounted: function () {
      // 点击下拉区域外 → 关闭
      var self = this;
      document.addEventListener("click", function (ev) {
        if (!ev.target.closest("#search-top-box")) self.open = false;
      });
    },
    methods: {
      toggleTheme: function () {
        var next = this.isLight ? "dark" : "light";
        this.isLight = !this.isLight;
        document.documentElement.setAttribute("data-theme", next);
        try { localStorage.setItem(THEME_KEY, next); } catch (err) {}
        // 通知各页图表按新主题重渲染（趋势/热力图配色跟随，无需刷新）
        try { window.dispatchEvent(new CustomEvent("rpc:themechange")); } catch (err2) {}
      },
      onInput: function () {
        var self = this;
        clearTimeout(this._timer);
        this._timer = setTimeout(function () { self.quickSearch(); }, 300);
      },
      quickSearch: function () {
        var self = this;
        var q = this.q;
        var mySeq = ++this.seq;
        if (!q) { this.open = false; this.clearGroups(); return; }
        if (!sharedClient) return;
        this.open = true;
        // 三类型分组由 shared/api.js 的 searchQuick(q) 合并成 1 次请求（论坛索引未收录时只查页面组的降级也在那边）
        api().then(function (m) { return m.searchQuick(q); }).then(function (res) {
          if (mySeq !== self.seq) return;
          var results = (res && res.results) || [];
          self.groups.forEach(function (g, i) {
            g.hits = (results[i] && results[i].hits) || [];
          });
        }).catch(function () {
          if (mySeq !== self.seq) return;
          self.clearGroups();
        });
      },
      clearGroups: function () {
        this.groups.forEach(function (g) { g.hits = []; });
      },
      submitSearch: function () {
        // 回车：跳到第一个有结果的组；都空则默认页面组
        var target = "page";
        for (var i = 0; i < this.groups.length; i++) {
          if (this.groups[i].hits.length) { target = this.groups[i].type; break; }
        }
        this.jumpGroup(target);
      },
      jumpGroup: function (type) {
        var q = this.q.trim();
        if (!q) return;
        this.open = false;
        window.location.href = "/?type=" + type + "&q=" + encodeURIComponent(q);
      },
      goHit: function (type, h) {
        this.open = false;
        if (type === "page") {
          // 页面命中 → 本站页面分析（与首页结果卡一致）；原站入口在分析页「源页面 ↗」
          window.location.href = "/page.html?id=" + encodeURIComponent(h.id);
        } else if (type === "thread") {
          window.location.href = "/forum-thread.html?tid=" + encodeURIComponent(h.id);
        } else {
          window.location.href = "/forum-thread.html?tid=" + encodeURIComponent(h.thread_id);
        }
      },
      hitHref: function (type, h) {
        if (type === "page") return "/page.html?id=" + encodeURIComponent(h.id);
        if (type === "thread") return "/forum-thread.html?tid=" + encodeURIComponent(h.id);
        return "/forum-thread.html?tid=" + encodeURIComponent(h.thread_id);
      },
      hitTitle: function (h) {
        var t = (h._formatted && h._formatted.title) || h.title || "(无标题)";
        return this.escapeHtml(t).replaceAll("&lt;em&gt;", "<em>").replaceAll("&lt;/em&gt;", "</em>"); },
      hitMeta: function (type, h) {
        if (type === "page") return h.rating != null ? "★ " + h.rating : "";
        if (type === "thread") return h.post_count != null ? h.post_count + " 帖" : "";
        return h.created_at ? bjDay(h.created_at) : "";
      },
      escapeHtml: function (text) {
        return String(text == null ? "" : text)
          .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
          .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
      },
    },
    template: headerTemplate,
  });

  // 外壳根节点插入 body 开头（同步执行、首帧前渲染，无闪烁）
  var root = document.createElement("div");
  root.id = "shell-root";
  body.insertBefore(root, body.firstChild);
  app.mount(root);

  // 页脚（静态）：DOMContentLoaded 追加
  document.addEventListener("DOMContentLoaded", function () {
    var footer = document.createElement("footer");
    footer.innerHTML =
      '数据来源<a href="https://rpc-wiki-cn.wikidot.com" target="_blank" rel="noopener noreferrer">RPC管理局中文分部</a>' +
      ' · 内容采用<a href="https://creativecommons.org/licenses/by-sa/3.0/deed.zh" target="_blank" rel="noopener noreferrer">CC BY-SA 3.0</a>许可';
    body.appendChild(footer);
  });

  // 页面接口：setClient 后快捷搜索可用
  window.RPCShell = {
    page: page,
    setClient: function (client) {
      sharedClient = client;
    },
  };
})();
