// wx 垫片：让微信小游戏 game.js 在普通浏览器里直接跑。
// 只实现 game.js 实际用到的几个接口；音频与存储在 game.js 内已有浏览器兜底。
// 必须在 game.js 之前加载。
(function () {
  var canvas = document.getElementById('game-canvas');

  function sysInfo() {
    var w = canvas.clientWidth || window.innerWidth;
    var h = canvas.clientHeight || window.innerHeight;
    return { windowWidth: w, windowHeight: h, pixelRatio: window.devicePixelRatio || 1 };
  }

  var touchStartFns = [];
  var touchEndFns = [];

  function normTouch(e) {
    var t = e.touches && e.touches[0];
    if (t) return { clientX: t.clientX, clientY: t.clientY };
    return { clientX: e.clientX, clientY: e.clientY };
  }

  canvas.addEventListener('touchstart', function (e) {
    e.preventDefault();
    var t = normTouch(e);
    touchStartFns.forEach(function (fn) { fn({ touches: [t] }); });
  }, { passive: false });
  canvas.addEventListener('touchend', function (e) {
    e.preventDefault();
    var t = normTouch(e);
    touchEndFns.forEach(function (fn) { fn({ changedTouches: [t] }); });
  }, { passive: false });
  // 桌面端用鼠标点按同样能玩
  canvas.addEventListener('mousedown', function (e) {
    var t = { clientX: e.clientX, clientY: e.clientY };
    touchStartFns.forEach(function (fn) { fn({ touches: [t] }); });
  });
  canvas.addEventListener('mouseup', function (e) {
    var t = { clientX: e.clientX, clientY: e.clientY };
    touchEndFns.forEach(function (fn) { fn({ changedTouches: [t] }); });
  });

  window.wx = {
    createCanvas: function () { return canvas; },
    getSystemInfoSync: sysInfo,
    onTouchStart: function (fn) { touchStartFns.push(fn); },
    onTouchEnd: function (fn) { touchEndFns.push(fn); },
    // 网页版没有分包：音频精灵文件直接按 URL 取，立即成功即可
    loadSubpackage: function (o) { if (o && o.success) o.success(); },
    getStorageSync: function (k) {
      try { return window.localStorage.getItem(k); } catch (e) { return null; }
    },
    setStorageSync: function (k, v) {
      try { window.localStorage.setItem(k, v); } catch (e) {}
    }
  };
})();
