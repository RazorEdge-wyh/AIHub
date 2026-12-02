/* Pages 静态部署补丁（build-pages 生成）：
   1) AHUB.stats/ready 在 _fallback 结果上覆盖为真实快照统计（api.js 的 fallback 内部吞错返回 saved:0，
      永不 reject，所以必须做结果级覆盖而不是 .catch 兜底——否则首页大数字显示 0）
   2) AHUB.file 覆盖为引导文案——静态页无文件正文服务，引导本地 npm run demo */
(function () {
  var S = {"assets":623,"authors":110,"saved":424879000};
  var SNAP = { assets: S.assets, byStatus: { approved: S.assets }, saved: S.saved, _fallback: true };
  var origStats = window.AHUB.stats.bind(window.AHUB);
  window.AHUB.stats = function () {
    return origStats().then(function (s) { return (s && s._fallback) ? SNAP : s; });
  };
  var origReady = window.AHUB.ready.bind(window.AHUB);
  window.AHUB.ready = function () {
    return origReady().then(function (s) { return (s && s._fallback) ? SNAP : s; });
  };
  window.AHUB.file = function () {
    return Promise.resolve({ error: "E_PAGES_READONLY", message: "GitHub Pages 为静态快照，不含文件正文；npm run demo 本地起服务后可取正文并校验 sha256。" });
  };
})();
