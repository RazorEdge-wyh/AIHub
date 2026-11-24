// AIHub 前端适配层（重建版 v8）
// 做什么：把 /api/v1 封装成 window.AHUB，页面只跟它打交道；接口不可用时回落到 data.js 的静态快照
// 依赖什么：无（原生 fetch）；被 7 个页面在 data.js 之前加载
// 怎么删：删本文件后页面顶部会显示「离线快照」，数据不更新
(function () {
  "use strict";

  var BASE = "";
  var state = { mode: "unknown", fallback: null };

  function fb() {
    if (state.fallback == null) {
      state.fallback = (window.AHUB_DATA && Array.isArray(window.AHUB_DATA.assets)) ? window.AHUB_DATA : { assets: [] };
    }
    return state.fallback;
  }

  function qs(obj) {
    var out = [];
    for (var k in obj) {
      if (Object.prototype.hasOwnProperty.call(obj, k) && obj[k] !== undefined && obj[k] !== null && obj[k] !== "") {
        out.push(encodeURIComponent(k) + "=" + encodeURIComponent(obj[k]));
      }
    }
    return out.length ? "?" + out.join("&") : "";
  }

  function getJSON(path) {
    return fetch(BASE + path, { headers: { accept: "application/json" } }).then(function (r) {
      if (!r.ok) {
        var err = new Error("HTTP " + r.status);
        err.status = r.status;
        return r.text().then(function (t) {
          try { err.body = JSON.parse(t); } catch (e) { err.body = t; }
          throw err;
        });
      }
      return r.json();
    });
  }

  function withFallback(promise, projector) {
    return promise.then(function (d) { state.mode = "live"; return d; }).catch(function (e) {
      state.mode = "fallback";
      if (projector) return projector(e);
      throw e;
    });
  }

  var AHUB = {
    /** 探活：一次 stats 调用，成功即 live，失败即 fallback */
    ready: function () {
      return withFallback(getJSON("/api/v1/stats"), function () {
        return { assets: fb().assets.length, byStatus: { approved: fb().assets.length }, saved: 0, _fallback: true };
      });
    },

    /** 索引：返回 {total, items:[{id,type,name,one_line,reuse,cost,ver}]} */
    list: function (opts) {
      opts = opts || {};
      var path = "/api/v1/assets" + qs({ size: opts.size || 60, page: opts.page || 1, q: opts.q, type: opts.type, sort: opts.sort });
      return withFallback(getJSON(path), function () {
        var items = fb().assets.map(function (a) {
          return { id: a.id, type: a.type, name: a.title, one_line: "", reuse: a.reuse || 0, cost: 0, ver: "1.0.0" };
        });
        return { total: items.length, items: items };
      }).then(function (d) {
        // 统一形状：接口用 t/name/one_line，兜底已同形
        d.items = (d.items || []).map(function (r) {
          return { id: r.id, type: r.type || r.t, name: r.name || r.title || r.id, one_line: r.one_line || r.desc || "", reuse: Number(r.reuse || 0), cost: Number(r.cost || 0), ver: r.ver || r.version || "1.0.0" };
        });
        d.total = Number(d.total || d.items.length);
        return d;
      });
    },

    /** 菜单层：一行一条的极简索引（游标翻页用） */
    menu: function (limit, after) {
      return withFallback(getJSON("/api/v1/menu" + qs({ limit: limit || 40, after: after })), function () {
        return { total: fb().assets.length, items: fb().assets.map(function (a) { return { id: a.id, n: a.n }; }), next: null };
      });
    },

    /** 全量：列表响应受 W-01 字节预算约束（一页只回 8 条左右），这里按 page 翻完
     *  最多 12 页（≈100 条）防止失控；任何一页失败就返回已取到的部分 */
    all: function (opts) {
      opts = opts || {};
      var self = this;
      var acc = [];
      var page = 1;
      var total = Infinity;
      function step() {
        return self.list({ size: opts.size || 20, page: page, q: opts.q, type: opts.type, sort: opts.sort }).then(function (d) {
          total = Number(d.total || 0) || total;
          var items = d.items || [];
          acc = acc.concat(items);
          page += 1;
          if (!items.length || acc.length >= total || page > 12) return { total: total, items: acc };
          return step();
        });
      }
      return step().catch(function () { return { total: total === Infinity ? acc.length : total, items: acc }; });
    },

    /** 详情：manifest 全字段 */
    detail: function (id) {
      return withFallback(getJSON("/api/v1/assets/" + encodeURIComponent(id)), function () {
        var hit = null;
        fb().assets.forEach(function (a) { if (a.id === id) hit = a; });
        if (!hit) throw new Error("not found");
        return hit;
      });
    },

    /** 单文件正文 */
    file: function (id, path) {
      return getJSON("/api/v1/assets/" + encodeURIComponent(id) + "/file" + qs({ path: path }));
    },

    /** 上传（需 token） */
    upload: function (manifest, token) {
      return fetch(BASE + "/api/v1/assets", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer " + (token || "") },
        body: JSON.stringify(manifest),
      }).then(function (r) {
        return r.text().then(function (t) {
          var body = null;
          try { body = t ? JSON.parse(t) : null; } catch (e) { body = t; }
          if (!r.ok) {
            var err = new Error("HTTP " + r.status);
            err.status = r.status;
            err.body = body;
            throw err;
          }
          return body;
        });
      });
    },

    /** 记一次复用（需 token） */
    reuse: function (id, token) {
      return fetch(BASE + "/api/v1/assets/" + encodeURIComponent(id) + "/reuse", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer " + (token || "") },
        body: "{}",
      }).then(function (r) { return r.json(); });
    },

    stats: function () { return withFallback(getJSON("/api/v1/stats"), function () { return { assets: fb().assets.length, saved: 0, _fallback: true }; }); },

    me: function (token) {
      return fetch(BASE + "/api/v1/me", { headers: { accept: "application/json", authorization: "Bearer " + (token || "") } })
        .then(function (r) { return r.json(); });
    },

    /** 当前模式：live | fallback | unknown */
    mode: function () { return state.mode; },
  };

  window.AHUB = AHUB;
})();
