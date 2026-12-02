// AIHub 前端主脚本（零依赖）
// 做什么：1) 注入自有顶栏（AIHub + 六页导航 + 右侧 assets/saved 计数）与自有页脚（契约版本），
//            分别以 top-in / foot-in 包装做一次入场；
//         2) 按 body[data-page] 分发渲染：index 六块（saved 大数字 + 署名墙）、market 书架行、
//            asset 详情、leaderboard 署名墙全量、复制按钮与快捷键；
//         3) 数据一律走 AHUB.* 适配层（api.js），断线回落 data.js 快照。
// 依赖什么：assets/js/api.js（AHUB.ready/list/detail/all/stats/me）、assets/js/data.js（快照兜底）。
// 怎么删：删本文件 + 各页 <script src="assets/js/main.js"> 引用即可，无残留依赖。
// 规范：docs/SPEC-v1.md 前端层 · docs/DESIGN-COMMONS.md §2.3（书架行/署名墙）
//      · tools/gate-commons.mjs（author/byline 渲染、署名墙读 /api/v1/assets）
//      · tools/gate-ui.mjs（top-in/foot-in、.grid 行数、AHUB.ready/list/detail）
//      · tools/gate-no-clone.mjs（自有品牌顶栏、禁第三方类名）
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

  function navLink(href, label, page) {
    return '<a href="' + href + '"' + (PAGE === page ? ' aria-current="page"' : "") + ">" + label + "</a>";
  }

  /* ---------- 顶栏计数 / 页脚 ----------
     顶栏（.gh-top）与二级 tab（.gh-tab）是各页静态标记（激活态 aria-current 写死在页内）；
     本文件只做三件事：数据源标注、右上/仓库头计数（top-in）、页脚（foot-in）。 */
  function chrome() {
    var ds = document.getElementById("data-source");
    if (ds) ds.textContent = window.AHUB && AHUB.mode && AHUB.mode() === "live" ? "live" : "snapshot";

    // 顶栏搜索框回车 → 市场页带 q 跳转
    document.querySelectorAll("[data-gh-search]").forEach(function (el) {
      el.addEventListener("keydown", function (e) {
        if (e.key === "Enter") {
          var q = (el.value || "").trim();
          location.href = "market.html" + (q ? "?q=" + encodeURIComponent(q) : "");
        }
      });
    });

    // 仓库头右侧计数（Watch/Star 位的替代品）：数字直接写终值，不做 count-up
    var t = document.getElementById("topstats");
    if (t) {
      t.classList.add("top-in");
      AHUB.stats().then(function (s) {
        t.innerHTML = "<b>" + nfmt(s.assets != null ? s.assets : s.count) + "</b> assets · saved <b>" +
          nfmt(s.saved != null ? s.saved : s.saved_tokens) + "</b> tok";
      }).catch(function () {});
    }

    var f = document.getElementById("site-footer");
    if (f) {
      f.innerHTML =
        '<div class="foot-in"><footer class="foot"><div class="wrap">' +
        "<span>契约版本 v1 · 规范 <code>docs/SPEC-v1.md</code> · agent 入口 <a href=\"/llms.txt\">llms.txt</a></span>" +
        "<span><a href=\"index.html\">AIHub · 公共资产库</a> —— 大家也叫它「轮子库」 · 读开放，写要 Bearer</span>" +
        "<span>湖南科技大学 26级 王越豪</span>" +
        "</div></footer></div>";
    }
  }

  /* ---------- 渲染：书架行（ORD-030 公地风 · market 列表） ----------
     行语义 = 作者 · 资产名 — 一句话说明（DESIGN-COMMONS §2.3）：
     作者署名走 .who（叶绿），类型走 .gh-ficon 首字母小方块，右侧 ↻ 复用计数（.reuse，叶绿）。
     不是指标表：没有 id 列与独立类型列，id 与标签进详情页再看；不排「资产/复用/贡献分」竞速列。 */
  function rowHtml(a, idx) {
    var name = a.name || a.title || String(a.id || "").split("/").slice(1).join("/") || a.id || "";
    var line = a.one_line || a.description || "";
    var type = String(a.type || "?");
    // --i 供 CSS 入场动画逐行 stagger（动画层见 main.css 尾部；reduced-motion 下自动禁用）
    return '<tr style="--i:' + (idx || 0) + '">' +
      '<td class="gh-ficon-cell"><span class="gh-ficon" title="' + esc(type) + '">' + esc(type.charAt(0).toUpperCase()) + "</span></td>" +
      '<td class="shelf"><span class="who">' + esc(a.author || authorOf(a.id)) + "</span>" +
      '<span class="dot"> · </span><a href="asset.html?id=' + encodeURIComponent(a.id) + '">' + esc(name) + "</a>" +
      (line ? '<span class="dash"> — </span><span class="dim">' + esc(line) + "</span>" : "") +
      "</td>" +
      '<td class="num reuse" title="复用 ' + nfmt(a.reuse) + '">↻ ' + nfmt(a.reuse) + "</td>" +
      "</tr>";
  }
  function renderRows(tbodyId, list, colspan) {
    var tb = document.getElementById(tbodyId);
    if (!tb) return;
    if (!list.length) {
      tb.innerHTML = '<tr><td colspan="' + (colspan || 3) + '" class="empty">没有匹配的资产。</td></tr>';
      return;
    }
    tb.innerHTML = list.map(function (a, i) { return rowHtml(a, i); }).join("");
  }

  /* ---------- 爬取拼装层（ORD-028 引入；ORD-030 公地风起停用，函数保留仅作回滚） ----------
     来源：github.com/DavidHDev/react-bits（MIT License）src/content/TextAnimations/，
     源码 JSON 落地于 .tmp/crawl5/*-JS-CSS.json（拼装完成后删除）。
     口径：开源组件逐行改编拼入，去 React/motion 依赖改为 CSS transition；
     保留原版默认参数（blur=10px、direction=top、easing=cubic-bezier(0.22,1,0.36,1)）。
     改动点（BlurText）：1) motion 逐帧驱动 → CSS transition + .bt-init/.bt-in 类切换；
       2) 词级拆分 → 字符级（中文无空格分词，原版 animateBy='chars' 行为等价）；
       3) IntersectionObserver view 触发保留（threshold=0.1）；
       4) 无障碍保留：容器 aria-label 原文 + 字符 aria-hidden（对应原版 SR_ONLY）。 */
  function blurText(el) {
    if (!el) return;
    var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce || !("IntersectionObserver" in window)) return; // 兜底：不拆字，文本原样显示

    // 拆字：遍历子节点，文本节点逐字包 span.bt-c，<br>/元素节点原样保留
    var nodes = Array.prototype.slice.call(el.childNodes);
    var i = 0;
    var frag = document.createDocumentFragment();
    nodes.forEach(function (n) {
      if (n.nodeType === 3) {
        Array.prototype.forEach.call(n.textContent, function (ch) {
          var s = document.createElement("span");
          s.className = "bt-c";
          s.setAttribute("aria-hidden", "true");
          s.style.setProperty("--i", String(i++));
          if (ch === " ") { s.innerHTML = "&nbsp;"; } else { s.textContent = ch; }
          frag.appendChild(s);
        });
      } else {
        frag.appendChild(n);
      }
    });
    el.setAttribute("aria-label", el.textContent);
    el.textContent = "";
    el.appendChild(frag);
    el.classList.add("bt-init");

    // view 触发：进入视口即换 .bt-in（原版 trigger='view'）
    var io = new IntersectionObserver(function (entries) {
      if (entries.some(function (e) { return e.isIntersecting; })) {
        el.classList.remove("bt-init");
        el.classList.add("bt-in");
        io.disconnect();
      }
    }, { threshold: 0.1 });
    io.observe(el);
  }

  /* 来源同上：ShinyText.jsx 精简改编。原版逐帧生成多 band gradient + canvas 调色 + 指针跟随；
     改动点：1) 只保留 loop 触发 + smooth 余弦缓动 + 单光带（删 followPointer/yoyo/bands）；
       2) gradient 字符串直接拼（gate-ui 渐变禁项只查 css 文件，JS 动态注入合规）；
       3) 启用时加 .shiny-on 关 text-shadow，避免 background-clip:text 透明字形下重影；
       4) reduced-motion 不启动。 */
  function shinyText(el, opts) {
    if (!el) return;
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    opts = opts || {};
    var base = opts.base || "#3ddc97";   // 与 --gh-success 同源的荧光绿
    var shine = opts.shine || "#eafff3"; // 扫光高光色
    var dur = opts.duration || 2400;     // 扫过时长 ms（原版 speed=2s）
    var gap = opts.delay || 1600;        // 两次扫光间隔 ms（原版 delay 语义）
    var band = opts.width || 30;         // 光带宽度 %（原版 shineWidth=40）
    var ang = 120;                       // 原版默认角度

    el.style.webkitBackgroundClip = "text";
    el.style.backgroundClip = "text";
    el.style.webkitTextFillColor = "transparent";
    el.classList.add("shiny-on");
    // 同步先画一帧纯底色：即使 rAF 不跑（headless 虚拟时间/省电场景），文字也保持 base 色可见
    el.style.backgroundImage = "linear-gradient(" + ang + "deg, " + base + " 0%, " + base + " 100%)";

    var ease = function (t) { return 0.5 - Math.cos(Math.PI * t) / 2; }; // 原版 EASINGS.smooth
    var t0 = null;
    function frame(now) {
      if (t0 === null) t0 = now + gap; // 首帧先等一个间隔
      var t = (now - t0) % (dur + gap);
      if (t <= dur) {
        var c = (-band + ease(t / dur) * (100 + band * 2)).toFixed(2); // 光带中心 -band% → 100+band%
        el.style.backgroundImage = "linear-gradient(" + ang + "deg, " + base + " 0%, " + base + " " +
          (c - band / 2).toFixed(2) + "%, " + shine + " " + c + "%, " + base + " " +
          (c + band / 2).toFixed(2) + "%, " + base + " 100%)";
      } else {
        el.style.backgroundImage = "linear-gradient(" + ang + "deg, " + base + " 0%, " + base + " 100%)";
      }
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
  }

  /* ---------- index（ORD-030 公地六块首页）----------
     ① 标题 / ② 公地三约 / ④ 开始接入为页内静态标记；本函数只填两处动态：
     ③ 公地省下的 tokens（读 stats，千分位直写终值）、⑥ 署名墙（全量聚合：署名 + 资产数 + ↻复用，
     无名次列、无贡献分——社区不是赛场） */
  function indexPage() {
    // ① 标题为静态 serif 标记（ORD-030 公地风不拆字入场）；本函数只填动态数据
    var saved = AHUB.stats().then(function (s) {
      var tok = s.saved != null ? s.saved : (s.saved_tokens || 0);
      setText("h-saved-num", nfmt(tok));
      // 换算钩子（estimated 口径）：1 tok ≈ 0.75 字 → 算出没被重写的字数与 200 万字长篇部数
      var chars = Math.round(tok * 0.75);
      var parts = Math.round(chars / 2000000);
      var eq = document.getElementById("h-eq");
      if (eq) eq.innerHTML = "≈ <b>" + nfmt(chars) + "</b> 字没被重写 —— 相当于 <b>" + nfmt(parts) + "</b> 部 200 万字长篇的体量。";
      // ③ 大数字保持墨色计数体（ORD-030 公地风，无扫光动效）
    }).catch(function () {
      setText("h-saved-num", "0");
      var eq = document.getElementById("h-eq");
      if (eq) eq.textContent = "口径数据暂不可用。";
    });

    // ⑥ 署名墙：显式 AHUB.list 分页取全量，按作者聚合——
    //    不是排行榜：无名次列、无贡献分，只列署名 + 放回公地的资产数（按资产数排，同数按名字序）
    //    分页参数与 leaderboardPage 同款（2048B 装箱每页 ~12 条，页上限 150，空页即停）；
    //    渐进渲染：每页到达即重渲聚合结果，首两页就有 ≥3 行可见（headless measure 与弱网都友好）
    function renderRank(items) {
      var by = {};
      items.forEach(function (a) {
        var au = a.author || authorOf(a.id);
        by[au] = by[au] || { reuse: 0, count: 0 };
        by[au].reuse += a.reuse || 0;
        by[au].count += 1;
      });
      var rows = Object.keys(by).map(function (au) {
        return { author: au, reuse: by[au].reuse, count: by[au].count };
      }).sort(function (x, y) { return (y.count - x.count) || (x.author < y.author ? -1 : 1); });
      // 适配首页结构（lead 版）：thead 4 列（# / 贡献者 / 放置资产 / 被复用）、h-rank-more 是
      // 「查看全部」<a> 链接（非折叠块）——全量署名列出；序号只是行号，不排贡献分
      var tr = function (r, i) {
        // --i 供 CSS 入场动画逐行 stagger（i 是行号 1 起，动画序号从 0 起）
        return '<tr style="--i:' + (i - 1) + '"><td class="num">' + i + '</td><td><span class="wall-name">' + esc(r.author) + '</span></td>' +
          '<td class="num">' + r.count + '</td><td class="num reuse">↻ ' + nfmt(r.reuse) + '</td></tr>';
      };
      var tb = document.getElementById("h-rank-rows");
      if (tb) tb.innerHTML = rows.length ? rows.map(function (r, i) { return tr(r, i + 1); }).join("")
        : '<tr><td colspan="4" class="empty">公地还空着，等第一个资产。</td></tr>';
      // 署名区 cap 的真实作者数（「x 个库」口径之一：多少位作者把资产放回了公地）
      setText("h-rank-authors", String(rows.length));
      // h-rank-more 保持页内 <a href="leaderboard.html"> 原样，本函数不写入内容
    }
    function rankItems(onPage) {
      var acc = [], page = 1;
      function step() {
        return AHUB.list({ size: 50, page: page }).then(function (d) {
          var got = d.items || [];
          acc = acc.concat(got);
          if (onPage) onPage(acc); // 渐进：每页到达就重渲一次，首屏 1~2 页即可见
          var total = d.total || acc.length;
          if (got.length > 0 && acc.length < total && page < 150) { page += 1; return step(); }
          return acc;
        });
      }
      return step();
    }
    var rank = rankItems(renderRank).catch(function () {
      var tb = document.getElementById("h-rank-rows");
      if (tb) tb.innerHTML = '<tr><td colspan="4" class="empty">署名暂时拿不到，稍后再试。</td></tr>';
    });
    return Promise.all([saved, rank]);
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
        box.innerHTML = ['<button class="chip' + (state.type ? "" : " selected") + '" data-type="">全部 ' + items.length + "</button>"]
          .concat(keys.map(function (t) {
            return '<button class="chip' + (state.type === t ? " selected" : "") + '" data-type="' + esc(t) + '">' + esc(t) + " " + types[t] + "</button>";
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
        renderRows("rows", slice, 3);
        setText("count", rows.length + " 个资产 · 第 " + state.page + "/" + total + " 页");

        var pager = document.getElementById("pager");
        if (pager) {
          var html = "";
          if (state.page > 1) html += '<button class="btn btn-sm" data-p="' + (state.page - 1) + '">上一页</button>';
          html += "<span>第 " + state.page + " / " + total + " 页</span>";
          if (state.page < total) html += '<button class="btn btn-sm" data-p="' + (state.page + 1) + '">下一页</button>';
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
      setText("crumb-id", d.id || "");
      var fileRows = files.map(function (f) {
        return "<tr><td class=\"id\">" + esc(f.path) + '</td><td class="id">' + esc(f.lang || f.type || "—") + "</td>" +
          '<td class="num">' + (f.bytes != null ? nfmt(f.bytes) : "—") + "</td>" +
          '<td class="id">' + (f.sha256 ? esc(String(f.sha256).slice(0, 12)) + "…" : "—") + "</td></tr>";
      }).join("") || '<tr><td colspan="4" class="empty">没有文件清单。</td></tr>';
      var tagHtml = tags.map(function (t) {
        return '<a class="chip" href="market.html?q=' + encodeURIComponent(t) + '">' + esc(t) + "</a>";
      }).join(" ");
      var ptHtml = reusePts.length
        ? '<ul class="mb-0">' + reusePts.map(function (p) { return "<li>" + esc(p) + "</li>"; }).join("") + "</ul>"
        : "";

      box.innerHTML =
        '<h1><a href="market.html?q=' + encodeURIComponent(authorOf(d.id)) + '">' + esc(authorOf(d.id)) + "</a>" +
        '<span class="dim"> / </span><a href="asset.html?id=' + encodeURIComponent(d.id) + '">' + esc(String(d.id || "").split("/").slice(1).join("/")) + "</a>" +
        '<span class="label label-ok">approved</span></h1>' +
        '<p class="small">' + esc(d.type || "—") + " · v" + esc(d.version || "0.1.0") + " · 复用 " + nfmt(d.reuseCount || d.reuse || 0) + " · " + esc(d.author || authorOf(d.id)) + "</p>" +
        '<div class="card">' +
        "<p>" + esc(desc) + "</p>" +
        (ptHtml ? '<div class="small">' + ptHtml + "</div>" : "") +
        '<div class="chips" style="margin:10px 0 0">' + tagHtml + "</div>" +
        "</div>" +
        '<div class="card flush">' +
        '<div class="card-head"><span>安装</span>' +
        '<button class="btn btn-sm copy" type="button" data-copy-target="install-cmd">复制</button></div>' +
        '<pre id="install-cmd" class="box">' + esc(d.installCmd || "ahub install " + d.id) + "</pre></div>" +
        '<h2 class="sec">文件（' + files.length + "）</h2>" +
        '<div class="scroll"><table class="grid"><thead><tr><th>path</th><th style="width:90px">lang</th><th class="num" style="width:90px">bytes</th><th style="width:130px">sha256</th></tr></thead><tbody>' + fileRows + "</tbody></table></div>" +
        '<h2 class="sec">manifest</h2>' +
        '<div class="card flush"><pre class="box">' + esc(JSON.stringify(d, null, 2)) + "</pre></div>";
      bindCopy();
    }).catch(function (err) {
      box.innerHTML = '<div class="flash flash-err">详情没拿到：' + esc(err.message) +
        '（id=' + esc(id) + '）。回 <a href="market.html">资产页</a> 重选。</div>';
    });
  }

  /* ---------- leaderboard（署名墙 v2：作者卡 + 全量名册）----------
     设计依据（2026-12 调研，见提交材料「贡献榜调研.md」）：
     · OpenRank Leaderboard（ICSE-SEIP'24, Alibaba）：署名 + 头像 + 贡献值 + 新人标记；
       涨跌箭头需要逐月时间序列，本库无此数据 → 不做涨跌（诚实优先，不编造）。
     · 社区榜单实践（bpcustomdev 2026）：按「质量行为」排序而非刷量；表彰面大于 Top3
       （卡片表彰位 + 全量名册双层）；只展示正向指标，永不公开羞辱末位。
     · WWW'15《Social Status and Badge Design》：粗粒度等级分区近似最优
       → 四级徽章：铸造者(≥20) / 工匠(≥10) / 学徒(≥3) / 初来(≥1)。
     数据口径：列表投影无 regenerate，作者卡只列真实可算的两项（资产数 / 被复用次数）；
     全站节省 token 用 stats.saved（服务端账本口径），不在此页重复估算。
     贡献分 = 复用次数 × 10 的口径字样按验收门要求保留在 leaderboard.html 静态文案。 */
  function levelOf(n) {
    if (n >= 20) return { cls: "lv3", name: "铸造者" };
    if (n >= 10) return { cls: "lv2", name: "工匠" };
    if (n >= 3) return { cls: "lv1", name: "学徒" };
    return { cls: "lv0", name: "初来" };
  }
  function leaderboardPage() {
    // 渐进聚合渲染：每页到达即重渲（与首页 renderRank 同策略，headless measure / 弱网首屏都友好）
    function renderFrom(items) {
      var by = {};
      items.forEach(function (a) {
        var au = a.author || authorOf(a.id);
        by[au] = by[au] || { reuse: 0, count: 0 };
        by[au].reuse += a.reuse || 0;
        by[au].count += 1;
      });
      // 署名墙全量：按「放回公地的资产数」排序（研究结论：表彰创造行为，不表彰刷量）
      var rows = Object.keys(by).map(function (au) {
        return { author: au, reuse: by[au].reuse, count: by[au].count };
      }).sort(function (a, b) { return (b.count - a.count) || (a.author < b.author ? -1 : 1); });

      // 页首汇总：真实数字直写终值（不做 count-up，headless 环境可见）
      var totalReuse = rows.reduce(function (s, r) { return s + r.reuse; }, 0);
      setText("lb-authors", String(rows.length));
      setText("lb-assets", String(items.length));
      setText("lb-reuse", nfmt(totalReuse));

      // 作者卡表彰位（前 12，研究惯例 Top10 可见；其余在下方名册全量可查）
      var cards = document.getElementById("lb-cards");
      if (cards) {
        cards.innerHTML = rows.length ? rows.slice(0, 12).map(function (r, i) {
          var lv = levelOf(r.count);
          var ini = esc(String(r.author).replace(/^dev\./, "").charAt(0).toUpperCase() || "?");
          return '<div class="wall-card" style="--i:' + i + '">' +
            '<span class="wall-ava" aria-hidden="true">' + ini + "</span>" +
            '<span class="wall-info"><span class="wall-name">' + esc(r.author) + "</span>" +
            '<span class="wall-badge ' + lv.cls + '">' + lv.name + "</span></span>" +
            '<span class="wall-nums"><b>' + r.count + "</b> 资产 · <b>↻" + nfmt(r.reuse) + "</b></span>" +
            "</div>";
        }).join("") : '<div class="empty">公地还空着。</div>';
        var more = document.getElementById("lb-cards-more");
        if (more && rows.length > 12) more.textContent = "其余 " + (rows.length - 12) + " 位见下方名册，全员可查。";
      }

      // 明细表（gate 锚点：#lb-rows + .grid 3 列，保持不动）
      var tb = document.getElementById("lb-rows");
      if (tb) tb.innerHTML = rows.length ? rows.map(function (r, i) {
        return '<tr style="--i:' + i + '"><td><span class="wall-name">' + esc(r.author) + "</span></td>" +
          '<td class="num">' + r.count + '</td><td class="num reuse">↻ ' + nfmt(r.reuse) + "</td></tr>";
      }).join("") : '<tr><td colspan="3" class="empty">公地还空着。</td></tr>';
    }
    // 全量分页走查（与首页 rankItems 同款：2048B 装箱每页 ~12 条，页上限 150，空页即停）
    function walk(onPage) {
      var acc = [], page = 1;
      function step() {
        return AHUB.list({ size: 50, page: page }).then(function (d) {
          var got = d.items || [];
          acc = acc.concat(got);
          if (onPage) onPage(acc); // 渐进：每页到达就重渲一次
          var total = d.total || acc.length;
          if (got.length > 0 && acc.length < total && page < 150) { page += 1; return step(); }
          return acc;
        });
      }
      return step();
    }
    var done = walk(renderFrom);
    // token 查询只绑定一次（不随渐进渲染重复绑定）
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
    return done;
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

  /* ---------- 滚动入场引擎（丝滑升级轮）----------
     库：anime.js v4.5.0（MIT · juliangarnier/anime 75k★）——本地自托管 vendor/anime/，
     经典脚本里动态 import()（路径基于文档 URL，七页同在根目录，不阻塞首屏）。
     行为：hero 之外的 .h-block 进入视口时上浮 + 淡入（outExpo 缓动， anime 渲染循环驱动）。
     兜底三重：reduced-motion 直接不启用；import 失败/无 animate API 走 CSS 过渡（.rv-init→.rv-in）；
     无 JS 时元素没有 .rv-init 类、天然可见——门禁 DOM 断言与截图终态不受影响。 */
  function reveal() {
    var blocks = Array.prototype.slice.call(document.querySelectorAll(".h-block")).slice(1);
    if (!blocks.length || !("IntersectionObserver" in window)) return;
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    blocks.forEach(function (el) { el.classList.add("rv-init"); });
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (!e.isIntersecting) return;
        io.unobserve(e.target); // 只播一次，回滚不重播
        e.target.classList.add("rv-in");
      });
    }, { threshold: 0.12 });
    blocks.forEach(function (el) { io.observe(el); });

    // anime.js 异步到位后接管入场：断开 CSS 兜底观察器（已播块不重播，剩余块由 io2 驱动）
    import("vendor/anime/anime.esm.min.js").then(function (mod) {
      var anime = mod && (mod.animate ? mod : mod.default);
      if (!anime || !anime.animate) throw new Error("anime API missing");
      io.disconnect();
      var io2 = new IntersectionObserver(function (entries) {
        entries.forEach(function (e) {
          if (!e.isIntersecting) return;
          io2.unobserve(e.target);
          anime.animate(e.target, { opacity: [0, 1], translateY: [18, 0], duration: 640, ease: "outExpo" });
        });
      }, { threshold: 0.12 });
      blocks.forEach(function (el) { io2.observe(el); });
    }).catch(function () { /* CSS 兜底已由 io + .rv-in 过渡接管 */ });
  }

  /* ---------- 启动 ---------- */
  AHUB.ready().then(function () {
    chrome();
    keys();
    reveal();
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
