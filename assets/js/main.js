// AIHub 前端主脚本（零依赖）
// 做什么：1) 把 gh-chrome.js 里的 GitHub 官方顶栏/页脚标记注入 #site-header/#site-footer（top-in/foot-in 包装）；
//         2) 按 body[data-page] 分发渲染：index/market 索引表、asset 详情、leaderboard 聚合、复制按钮与快捷键；
//         3) 数据一律走 AHUB.* 适配层（api.js），断线回落 data.js 快照。
// 依赖什么：assets/js/api.js（AHUB.ready/list/detail/all/stats/me）、assets/js/data.js（AHUB_DATA/WH_DATA 快照）、
//         assets/js/gh-chrome.js（GitHub 官方标记数据）。
// 怎么删：删本文件 + 各页 <script src="assets/js/main.js"> 引用即可；gh-chrome.js 可一并删。
// 规范：docs/SPEC-v1.md 前端层 · tools/gate-ui.mjs（top-in/foot-in、.grid 行数、AHUB.ready/list/detail 调用）
(function () {
  "use strict";

  var PAGE = (document.body.getAttribute("data-page") || "").toLowerCase();

  /* ---------- 小工具 ---------- */
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function nfmt(n) { return (Number(n) || 0).toLocaleString("en-US"); }
  function setText(id, v) { var el = document.getElementById(id); if (el) el.textContent = v; }
  function authorOf(id) { return String(id || "").split("/")[0] || "—"; }

  /* ---------- 顶栏 / 页脚（GitHub 官方标记，top-in / foot-in 包装） ---------- */
  function bindHeader() {
    // 桌面下拉：.Container__emC4mW 加 open 类（与 GitHub 模块 CSS 7207 的展开机制一致）
    document.querySelectorAll("#site-header .Button__wfsCbG").forEach(function (btn) {
      btn.addEventListener("click", function (e) {
        e.preventDefault();
        var cell = btn.closest(".Container__emC4mW");
        if (!cell) return;
        var wasOpen = cell.classList.contains("open");
        document.querySelectorAll("#site-header .Container__emC4mW.open").forEach(function (x) { x.classList.remove("open"); });
        if (!wasOpen) cell.classList.add("open");
      });
    });
    document.addEventListener("click", function (e) {
      if (!e.target.closest("#site-header .Container__emC4mW")) {
        document.querySelectorAll("#site-header .Container__emC4mW.open").forEach(function (x) { x.classList.remove("open"); });
      }
    });
    // 移动端汉堡：header 根加 open__7723D3（同 GitHub 模块 CSS 7207）
    var toggle = document.querySelector("#site-header .toggle__kPg75-");
    var root = document.querySelector("#site-header .root__q6pgdo");
    if (toggle && root) toggle.addEventListener("click", function () { root.classList.toggle("open__7723D3"); });
  }

  function chrome() {
    var ds = document.getElementById("data-source");
    if (ds) ds.textContent = window.AHUB && AHUB.mode && AHUB.mode() === "live" ? "live" : "snapshot";
    var h = document.getElementById("site-header");
    if (h && window.GH_CHROME && GH_CHROME.header) {
      h.innerHTML = '<div class="top-in">' + GH_CHROME.header + "</div>";
      bindHeader();
    }
    var f = document.getElementById("site-footer");
    if (f && window.GH_CHROME && GH_CHROME.footer) {
      f.innerHTML = '<div class="foot-in">' + GH_CHROME.footer + "</div>";
    }
  }

  /* ---------- 渲染：索引表行（index / market 共用，GitHub 风格行） ---------- */
  function rowHtml(a) {
    return "<tr>" +
      '<td><svg aria-hidden="true" height="16" viewBox="0 0 16 16" width="16" class="octicon octicon-repo color-fg-muted mr-2" style="vertical-align:text-bottom"><path d="M2 2.5A2.5 2.5 0 0 1 4.5 0h8.75a.75.75 0 0 1 .75.75v12.5a.75.75 0 0 1-.75.75h-2.5a.75.75 0 0 1 0-1.5h1.75v-2h-8a1 1 0 0 0-.714 1.7.75.75 0 1 1-1.072 1.05A2.495 2.495 0 0 1 2 11.5Zm10.5-1h-8a1 1 0 0 0-1 1v6.708A2.486 2.486 0 0 1 4.5 9h8ZM5 12.25a.25.25 0 0 1 .25-.25h3.5a.25.25 0 0 1 .25.25v3.25a.25.25 0 0 1-.4.2l-1.45-1.087a.249.249 0 0 0-.3 0L5.4 15.7a.25.25 0 0 1-.4-.2Z"></path></svg>' +
      '<a class="Link text-bold wb-break-word" href="asset.html?id=' + encodeURIComponent(a.id) + '">' + esc(a.id) + "</a></td>" +
      '<td><a class="topic-tag topic-tag-link" href="market.html?type=' + encodeURIComponent(a.type || "") + '">' + esc(a.type || "—") + "</a></td>" +
      '<td class="color-fg-muted f6">' + esc(a.one_line || a.name || a.title || "") + "</td>" +
      '<td class="num"><span class="Counter js-social-count" title="复用 ' + nfmt(a.reuse) + '">' + nfmt(a.reuse) + "</span></td>" +
      "</tr>";
  }
  function renderRows(tbodyId, list, colspan) {
    var tb = document.getElementById(tbodyId);
    if (!tb) return;
    if (!list.length) {
      tb.innerHTML = '<tr><td colspan="' + (colspan || 4) + '" class="empty">没有匹配的资产。</td></tr>';
      return;
    }
    tb.innerHTML = list.map(rowHtml).join("");
  }

  /* ---------- index ---------- */
  function indexPage() {
    return AHUB.all().then(function (d) {
      var items = d.items || [];
      setText("count", String(items.length));
      renderRows("rows", items.slice(0, 15), 4);
      // 贡献前三：按作者聚合复用次数（本地算，不依赖服务端字段）
      var by = {};
      items.forEach(function (a) {
        var au = a.author || authorOf(a.id);
        by[au] = (by[au] || 0) + (a.reuse || 0);
      });
      var top3 = Object.keys(by).sort(function (x, y) { return by[y] - by[x]; }).slice(0, 3)
        .map(function (au) { return au + " " + nfmt(by[au]); }).join(" · ");
      // 数字直接写终值（禁 count-up，headless 环境下保证可断言）
      AHUB.stats().then(function (s) {
        setText("k-assets", nfmt(s.assets != null ? s.assets : s.count));
        setText("k-saved", nfmt(s.saved != null ? s.saved : s.saved_tokens));
        setText("k-top3", top3 || "—");
      }).catch(function () {
        setText("k-assets", nfmt(items.length));
        setText("k-saved", "0");
        setText("k-top3", top3 || "—");
      });
      // 权威总数探针（AHUB.list 一跳，取 total 做口径校对）
      return AHUB.list({ size: 1 }).then(function (probe) {
        if (probe.total) setText("count", String(probe.total));
      }).catch(function () {});
    });
  }

  /* ---------- market ---------- */
  function marketPage() {
    return AHUB.all().then(function (d) {
      var items = d.items || [];
      // 初始过滤接住 URL 参数（?q= / ?type=，来自首页类型徽章与详情页标签跳转）
      var params = new URLSearchParams(location.search);
      var state = { q: params.get("q") || "", type: params.get("type") || "", sort: "reuse", page: 1, per: 12 };
      var qEl = document.getElementById("q");
      if (qEl && state.q) qEl.value = state.q;

      function facets() {
        var box = document.getElementById("facets-type");
        if (!box) return;
        var types = {};
        items.forEach(function (a) { types[a.type || "—"] = (types[a.type || "—"] || 0) + 1; });
        var keys = Object.keys(types).sort(function (a, b) { return types[b] - types[a]; });
        box.innerHTML = ['<button class="topic-tag topic-tag-link' + (state.type ? "" : " selected") + '" data-type="">全部 ' + items.length + "</button>"]
          .concat(keys.map(function (t) {
            return '<button class="topic-tag topic-tag-link' + (state.type === t ? " selected" : "") + '" data-type="' + esc(t) + '">' + esc(t) + " " + types[t] + "</button>";
          })).join("");
        box.querySelectorAll("button[data-type]").forEach(function (b) {
          b.addEventListener("click", function () { state.type = b.getAttribute("data-type") || ""; state.page = 1; apply(); });
        });
      }

      function apply() {
        var q = state.q.trim().toLowerCase();
        var rows = items.filter(function (a) {
          if (state.type && (a.type || "—") !== state.type) return false;
          if (!q) return true;
          return (a.id + " " + (a.name || "") + " " + (a.type || "")).toLowerCase().indexOf(q) >= 0;
        });
        if (state.sort === "id") rows.sort(function (a, b) { return a.id < b.id ? -1 : 1; });
        else if (state.sort === "type") rows.sort(function (a, b) { return (a.type || "").localeCompare(b.type || "") || a.id.localeCompare(b.id); });
        else rows.sort(function (a, b) { return (b.reuse || 0) - (a.reuse || 0); });

        var per = state.per, total = Math.max(1, Math.ceil(rows.length / per));
        if (state.page > total) state.page = total;
        var slice = rows.slice((state.page - 1) * per, state.page * per);
        renderRows("rows", slice, 4);
        setText("count", rows.length + " 个资产 · 第 " + state.page + "/" + total + " 页");

        var pager = document.getElementById("pager");
        if (pager) {
          var html = "";
          if (state.page > 1) html += '<button class="btn btn-sm mr-2" data-p="' + (state.page - 1) + '">上一页</button>';
          html += '<span class="f6 color-fg-muted mx-2">第 ' + state.page + " / " + total + " 页</span>";
          if (state.page < total) html += '<button class="btn btn-sm ml-2" data-p="' + (state.page + 1) + '">下一页</button>';
          pager.innerHTML = rows.length ? html : "";
          pager.querySelectorAll("button[data-p]").forEach(function (b) {
            b.addEventListener("click", function () { state.page = Number(b.getAttribute("data-p")) || 1; apply(); });
          });
        }
      }

      var q = document.getElementById("q");
      if (q) q.addEventListener("input", function () { state.q = q.value; state.page = 1; apply(); });
      var sort = document.getElementById("sort");
      if (sort) sort.addEventListener("change", function () { state.sort = sort.value; state.page = 1; apply(); });
      facets(); apply();
    });
  }

  /* ---------- asset 详情 ---------- */
  function assetPage() {
    var box = document.getElementById("detail");
    if (!box) return;
    var id = new URLSearchParams(location.search).get("id") || "";
    return AHUB.detail(id).then(function (d) {
      // 快照兜底时 detail 很薄，用 WH_DATA（14 条演示资产）补描述/标签/文件
      var wh = null;
      (window.WH_DATA && WH_DATA.ASSETS || []).forEach(function (x) { if (x.id === id) wh = x; });
      var desc = d.description || (wh && wh.description) || d.one_line || d.n || "";
      var tags = d.tags && d.tags.length ? d.tags : ((wh && wh.tags) || []);
      var files = d.files && d.files.length ? d.files : ((wh && wh.files) || []);
      var reusePts = d.reusePoints || (wh && wh.reusePoints) || [];

      document.title = (d.title || d.id || "资产") + " — AIHub";
      var fileRows = files.map(function (f) {
        return "<tr><td>" + esc(f.path) + '</td><td class="id">' + esc(f.lang || f.type || "—") + "</td>" +
          '<td class="num">' + (f.bytes != null ? nfmt(f.bytes) : "—") + "</td>" +
          '<td class="id">' + (f.sha256 ? esc(String(f.sha256).slice(0, 12)) + "…" : "—") + "</td></tr>";
      }).join("") || '<tr><td colspan="4" class="empty">没有文件清单。</td></tr>';
      var tagHtml = tags.map(function (t) {
        return '<a class="topic-tag topic-tag-link" href="market.html?q=' + encodeURIComponent(t) + '">' + esc(t) + "</a>";
      }).join(" ");
      var ptHtml = reusePts.length
        ? '<ul class="mb-0">' + reusePts.map(function (p) { return "<li>" + esc(p) + "</li>"; }).join("") + "</ul>"
        : "";

      box.innerHTML =
        '<h1 class="d-flex flex-items-center flex-wrap f2 mb-2">' +
        '<svg aria-hidden="true" height="24" viewBox="0 0 16 16" width="24" class="octicon octicon-repo color-fg-muted mr-2"><path d="M2 2.5A2.5 2.5 0 0 1 4.5 0h8.75a.75.75 0 0 1 .75.75v12.5a.75.75 0 0 1-.75.75h-2.5a.75.75 0 0 1 0-1.5h1.75v-2h-8a1 1 0 0 0-.714 1.7.75.75 0 1 1-1.072 1.05A2.495 2.495 0 0 1 2 11.5Zm10.5-1h-8a1 1 0 0 0-1 1v6.708A2.486 2.486 0 0 1 4.5 9h8ZM5 12.25a.25.25 0 0 1 .25-.25h3.5a.25.25 0 0 1 .25.25v3.25a.25.25 0 0 1-.4.2l-1.45-1.087a.249.249 0 0 0-.3 0L5.4 15.7a.25.25 0 0 1-.4-.2Z"></path></svg>' +
        '<a class="Link" href="market.html?q=' + encodeURIComponent(authorOf(d.id)) + '">' + esc(authorOf(d.id)) + '</a><span class="color-fg-muted mx-1">/</span>' +
        '<a class="Link text-bold wb-break-word" href="asset.html?id=' + encodeURIComponent(d.id) + '">' + esc(String(d.id || "").split("/").slice(1).join("/")) + "</a>" +
        '<span class="Label Label--success ml-2">approved</span>' +
        "</h1>" +
        '<div class="border rounded color-shadow-small color-bg-default p-4 my-4">' +
        '<div class="markdown-body f5 mb-2"><p>' + esc(desc) + "</p></div>" +
        (ptHtml ? '<div class="markdown-body f6 mb-2">' + ptHtml + "</div>" : "") +
        '<div class="d-flex flex-wrap">' + tagHtml + "</div>" +
        "</div>" +
        '<div class="border rounded color-shadow-small color-bg-default mb-4">' +
        '<div class="Box-header d-flex flex-justify-between flex-items-center"><span class="f6 color-fg-muted">安装</span>' +
        '<button class="btn btn-sm copy" type="button" data-copy-target="install-cmd">复制</button></div>' +
        '<pre id="install-cmd" class="box p-3 m-0 f6">' + esc(d.installCmd || "ahub install " + d.id) + "</pre></div>" +
        '<h2 class="h3 border-bottom pb-2 mb-3">文件（' + files.length + "）</h2>" +
        '<div class="overflow-auto mb-4"><table class="grid"><thead><tr><th>path</th><th style="width:90px">lang</th><th class="num" style="width:90px">bytes</th><th style="width:130px">sha256</th></tr></thead><tbody>' + fileRows + "</tbody></table></div>" +
        '<h2 class="h3 border-bottom pb-2 mb-3">manifest</h2>' +
        '<div class="border rounded color-shadow-small color-bg-default mb-4"><pre class="box p-3 m-0 f6">' + esc(JSON.stringify(d, null, 2)) + "</pre></div>";
      bindCopy();
    }).catch(function (err) {
      box.innerHTML = '<div class="flash flash-error">详情没拿到：' + esc(err.message) +
        '（id=' + esc(id) + '）。回 <a href="market.html">资产页</a> 重选。</div>';
    });
  }

  /* ---------- leaderboard ---------- */
  function leaderboardPage() {
    return AHUB.all().then(function (d) {
      var items = d.items || [];
      var by = {};
      items.forEach(function (a) {
        var au = a.author || authorOf(a.id);
        by[au] = by[au] || { reuse: 0, count: 0 };
        by[au].reuse += a.reuse || 0;
        by[au].count += 1;
      });
      var rows = Object.keys(by).map(function (au) {
        return { author: au, reuse: by[au].reuse, count: by[au].count, score: by[au].reuse * 10 };
      }).sort(function (a, b) { return b.score - a.score; });
      var tb = document.getElementById("lb-rows");
      if (tb) tb.innerHTML = rows.length ? rows.map(function (r, i) {
        return "<tr><td class=\"num\">" + (i + 1) + '</td><td><a class="Link text-bold" href="market.html?q=' + encodeURIComponent(r.author) + '">' + esc(r.author) + "</a></td>" +
          '<td class="num">' + nfmt(r.reuse) + '</td><td class="num"><span class="Counter">' + nfmt(r.score) + "</span></td><td>" + r.count + "</td></tr>";
      }).join("") : '<tr><td colspan="5" class="empty">还没有贡献者。</td></tr>';

      var btn = document.getElementById("lb-btn");
      if (btn) btn.addEventListener("click", function () {
        var t = document.getElementById("lb-token").value.trim();
        var out = document.getElementById("lb-me");
        if (!t) { out.textContent = "先填 token。"; return; }
        try { localStorage.setItem("ahub_sk", t); } catch (e) {}
        AHUB.me(t).then(function (me) {
          out.innerHTML = "状态 <code>" + esc(me.state || me.reciprocity || "ok") + "</code> · 取用 " + (me.takes || 0) + " 次 · 回传 " + (me.gives || 0) + " 次 · 贡献分 " + (me.contribution || 0);
        }).catch(function (err) { out.textContent = "查询失败：" + err.message; });
      });
    });
  }

  /* ---------- 复制按钮 ---------- */
  function bindCopy() {
    document.querySelectorAll(".copy[data-copy-target]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var el = document.getElementById(btn.getAttribute("data-copy-target"));
        if (!el) return;
        var text = el.textContent || "";
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).then(function () {
            btn.textContent = "已复制";
            setTimeout(function () { btn.textContent = "复制"; }, 1200);
          });
        } else {
          var ta = document.createElement("textarea");
          ta.value = text; document.body.appendChild(ta); ta.select();
          try { document.execCommand("copy"); } catch (e) {}
          document.body.removeChild(ta);
          btn.textContent = "已复制";
          setTimeout(function () { btn.textContent = "复制"; }, 1200);
        }
      });
    });
  }

  /* ---------- 快捷键：/ 聚焦搜索 ---------- */
  function keys() {
    document.addEventListener("keydown", function (e) {
      if (e.key !== "/" || !document.activeElement || /input|textarea|select/i.test(document.activeElement.tagName)) return;
      var q = document.getElementById("q");
      if (q) { e.preventDefault(); q.focus(); }
    });
  }

  /* ---------- 启动 ---------- */
  AHUB.ready().then(function () {
    chrome();
    keys();
    var jobs = [bindCopy()];
    if (PAGE === "index") jobs.push(indexPage());
    else if (PAGE === "market") jobs.push(marketPage());
    else if (PAGE === "asset") jobs.push(assetPage());
    else if (PAGE === "leaderboard") jobs.push(leaderboardPage());
    return Promise.all(jobs);
  }).catch(function (err) {
    chrome();
    console.error("AIHub 启动失败：", err);
  });
})();
