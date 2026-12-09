// WordQuest · Pi 集成层（外壳，不动 game.js 的玩法逻辑）
// - Pi 登录（唯一登录方式；普通浏览器进游客试玩）
// - Pi 支付解锁词库包 / 金币包（走后端 /api/payments/approve|complete）
// - 登录后进度按 Pi uid 分键存储（game.js 的 window.__storeKey）
(function () {
  'use strict';

  // 开发/演示用沙盒（Test-Pi，不花真 Pi）。应用在开发者控制台注册、拿到
  // Server API Key 并完成生产验证后，把这里改成 false 再做一次真实小额支付实测。
  var PI_SANDBOX = false;

  // 支付后端（Modal 部署；GitHub Pages 本身没有后端，相对路径会 404）。
  // 本地开发（tools/test-server.mjs）时保持空字符串，走本地 mock。
  var API_BASE = window.location.hostname.indexOf('github.io') !== -1
    ? 'https://charityboxcbox--wordquest-pi-payments-serve.us-east.modal.run'
    : '';
  var STORE_KEY = 'ajdc_progress_v2';

  var PACKS = [
    { id: 'daily',  name: '日常生活词库', desc: '500 词 · 50 关全开', amount: 1,   memo: 'WordQuest: unlock Daily Words pack' },
    { id: 'cet46',  name: '四六级词库',   desc: '500 词 · 50 关全开', amount: 1,   memo: 'WordQuest: unlock CET-4/6 Words pack' },
    { id: 'ielts',  name: '雅思词库',     desc: '500 词 · 50 关全开', amount: 1,   memo: 'WordQuest: unlock IELTS Words pack' },
    { id: 'toefl',  name: '托福词库',     desc: '500 词 · 50 关全开', amount: 1,   memo: 'WordQuest: unlock TOEFL Words pack' },
    { id: 'all',    name: '全解锁包',     desc: '四套词库全部开',     amount: 3,   memo: 'WordQuest: unlock all word packs' },
    { id: 'coins500', name: '金币包',     desc: '500 金币（买提示用）', amount: 0.5, memo: 'WordQuest: 500 coins pack' }
  ];

  var piReady = false;
  var piUser = null;
  var accessToken = null;
  var paymentsScope = false;

  var $ = function (id) { return document.getElementById(id); };
  var loginBtn = $('loginBtn'), shopBtn = $('shopBtn'), userLabel = $('userLabel');
  var shopModal = $('shopModal'), packList = $('packList'), shopStatus = $('shopStatus');
  var domToast = $('domToast'), guestHint = $('guestHint');

  var toastTimer = null;
  function toast(msg, ms) {
    domToast.textContent = msg;
    domToast.hidden = false;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { domToast.hidden = true; }, ms || 3500);
  }
  function shopMsg(msg) { shopStatus.textContent = msg; }

  function game() { return window.__game; }

  // ---------- Pi SDK ----------
  async function initPi() {
    if (typeof window.Pi === 'undefined') {
      guestMode('当前不在 Pi Browser 中：游客试玩模式。登录与支付请在手机 Pi Browser 里打开本页。');
      return;
    }
    try {
      await window.Pi.init({ version: '2.0', sandbox: PI_SANDBOX });
      piReady = true;
      userLabel.textContent = 'Pi ✓';
      loginBtn.textContent = '用 Pi 登录';
      guestHint.textContent = 'Pi 沙盒模式：登录与支付用 Test-Pi，不花真 Pi。';
    } catch (e) {
      guestMode('Pi SDK 初始化失败：' + (e && e.message ? e.message : e) + '。可继续游客试玩。');
    }
  }

  function guestMode(msg) {
    piReady = false;
    loginBtn.textContent = '用 Pi 登录';
    if (msg) guestHint.textContent = msg;
  }

  function onIncompletePaymentFound(payment) {
    // 每次登录 / 发起新支付时 SDK 都会检查未完成支付：发给后端补完
    toast('发现一笔未完成的支付，正在请后端补完…');
    api('/api/payments/complete', { paymentId: payment.identifier })
      .then(function (r) {
        if (r.ok) toast('未完成支付已补完。');
        else toast('补完失败：后端未配置或支付已失效（' + (r.data && r.data.error ? r.data.error : r.status) + '）。');
      })
      .catch(function () { toast('补完失败：网络异常。'); });
  }

  async function piLogin() {
    if (!piReady) {
      toast('无法登录：当前不在 Pi Browser 中。请在手机 Pi Browser 里打开本页再登录。');
      return;
    }
    loginBtn.disabled = true;
    toast('已点登录，正在唤起 Pi 授权…');
    var settled = false;
    var timer = setTimeout(function () {
      if (!settled) {
        loginBtn.disabled = false;
        toast('Pi 15 秒没回应：授权窗口没弹出来。沙盒模式下常见，刷新页面再点一次，或稍后主网再验证。', 6000);
      }
    }, 15000);
    try {
      // 先只请求 username：沙盒下 payments 作用域可能卡住授权；
      // 买东西时再升级要 payments 作用域。
      var auth = await window.Pi.authenticate(['username'], onIncompletePaymentFound);
      settled = true;
      clearTimeout(timer);
      piUser = auth.user;
      accessToken = auth.accessToken;
      // 进度按 uid 分键：首次登录把游客进度拷过去，之后直接读写该 uid 的存档
      var uidKey = STORE_KEY + ':' + piUser.uid;
      try {
        if (!window.localStorage.getItem(uidKey)) {
          var guest = window.localStorage.getItem(STORE_KEY);
          if (guest) window.localStorage.setItem(uidKey, guest);
        }
        window.localStorage.setItem('wq_pi_uid', piUser.uid);
        window.localStorage.setItem('wq_pi_username', piUser.username);
      } catch (e) {}
      window.__storeKey = uidKey;
      var g = game();
      if (g) {
        try {
          var raw = window.localStorage.getItem(uidKey);
          if (raw) g.progress = JSON.parse(raw);
        } catch (e) {}
        g.saveProgress();
      }
      userLabel.textContent = '@' + piUser.username;
      loginBtn.textContent = '退出登录';
      loginBtn.disabled = false;
      toast('登录成功：@' + piUser.username + '。进度已切换到你的 Pi 账号存档。');
    } catch (e) {
      settled = true;
      clearTimeout(timer);
      loginBtn.disabled = false;
      toast('登录失败：' + (e && e.message ? e.message : '用户取消或网络异常') + '。可继续游客试玩。');
    }
  }

  function piLogout() {
    try {
      window.localStorage.removeItem('wq_pi_uid');
      window.localStorage.removeItem('wq_pi_username');
    } catch (e) {}
    piUser = null;
    accessToken = null;
    paymentsScope = false;
    window.__storeKey = STORE_KEY;
    var g = game();
    if (g) {
      try {
        var raw = window.localStorage.getItem(STORE_KEY);
        if (raw) g.progress = JSON.parse(raw);
      } catch (e) {}
    }
    userLabel.textContent = '游客试玩';
    loginBtn.textContent = '用 Pi 登录';
    toast('已退出登录，回到游客进度。');
  }

  // 刷新页面后 Pi 会话不保留（须重新 authenticate），只恢复用户名展示；
  // 买东西前点“续接 Pi 登录”即可（Pi Browser 内一般直接通过）。
  function restoreLoginLabel() {
    try {
      var name = window.localStorage.getItem('wq_pi_username');
      var uid = window.localStorage.getItem('wq_pi_uid');
      if (name && uid) {
        userLabel.textContent = '@' + name + '（未续接）';
        loginBtn.textContent = '续接 Pi 登录';
      }
    } catch (e) {}
  }

  // ---------- 后端调用 ----------
  async function api(path, body) {
    try {
      var r = await fetch(API_BASE + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {})
      });
      var data = null;
      try { data = await r.json(); } catch (e) {}
      return { ok: r.ok, status: r.status, data: data };
    } catch (e) {
      return { ok: false, status: 0, data: { error: 'network: ' + (e && e.message ? e.message : e) } };
    }
  }

  // ---------- 支付 ----------
  function unlockLocally(packId) {
    var g = game();
    if (!g) return;
    if (packId === 'all') {
      g.progress.allUnlock = true;
    } else if (packId === 'coins500') {
      g.progress.coins += 500;
    } else {
      if (!g.progress.purchased) g.progress.purchased = {};
      g.progress.purchased[packId] = true;
    }
    g.saveProgress();
  }

  function packName(id) {
    var p = PACKS.find(function (x) { return x.id === id; });
    return p ? p.name : id;
  }

  async function buyPack(pack) {
    if (!piReady) {
      shopMsg('无法支付：当前不在 Pi Browser 中。请在手机 Pi Browser 里打开本页再购买。');
      return;
    }
    if (!piUser) {
      shopMsg('请先点“用 Pi 登录”，登录成功后再购买。');
      return;
    }
    if (!paymentsScope) {
      shopMsg('正在向 Pi 要支付授权…');
      try {
        var auth2 = await window.Pi.authenticate(['username', 'payments'], onIncompletePaymentFound);
        piUser = auth2.user;
        accessToken = auth2.accessToken;
        paymentsScope = true;
      } catch (e) {
        shopMsg('支付授权失败：' + (e && e.message ? e.message : '用户取消或网络异常'));
        return;
      }
    }
    shopMsg('正在发起支付（' + pack.amount + ' Pi，沙盒 Test-Pi）…');
    try {
      window.Pi.createPayment(
        { amount: pack.amount, memo: pack.memo, metadata: { pack: pack.id } },
        {
          onReadyForServerApproval: function (paymentId) {
            shopMsg('支付已创建，正在请后端确认（approve）…');
            api('/api/payments/approve', { paymentId: paymentId }).then(function (r) {
              if (!r.ok) {
                shopMsg('后端确认失败：' + (r.data && r.data.error ? r.data.error : 'HTTP ' + r.status) +
                  '。请在 Pi Browser 里取消本次支付，配置好 Server API Key 后再试。');
              }
            });
          },
          onReadyForServerCompletion: function (paymentId, txid) {
            shopMsg('链上已确认，正在请后端完成（complete）…');
            api('/api/payments/complete', { paymentId: paymentId, txid: txid }).then(function (r) {
              if (r.ok) {
                unlockLocally(pack.id);
                shopMsg('✅ 已解锁：' + pack.name + '（txid ' + String(txid).slice(0, 12) + '…）。');
                toast('已解锁：' + pack.name);
              } else {
                shopMsg('后端完成失败：' + (r.data && r.data.error ? r.data.error : 'HTTP ' + r.status) +
                  '。支付已上链，请联系客服凭 paymentId ' + paymentId + ' 补发解锁。');
              }
            });
          },
          onCancel: function (paymentId) { shopMsg('支付已取消。'); },
          onError: function (err) {
            shopMsg('支付出错：' + (err && err.message ? err.message : err));
          }
        }
      );
    } catch (e) {
      shopMsg('发起支付失败：' + (e && e.message ? e.message : e));
    }
  }

  // ---------- 商店 UI ----------
  function renderShop() {
    var g = game();
    var owned = function (id) {
      if (!g) return false;
      if (id === 'all') return !!g.progress.allUnlock;
      if (id === 'coins500') return false;
      return !!(g.progress.allUnlock || (g.progress.purchased && g.progress.purchased[id]));
    };
    packList.innerHTML = PACKS.map(function (p) {
      var has = owned(p.id);
      return '<div class="pack">' +
        '<div class="pack-info"><div class="pack-name">' + p.name + '</div>' +
        '<div class="pack-desc">' + p.desc + '</div></div>' +
        '<button class="buy-btn" type="button" data-pack="' + p.id + '" ' + (has ? 'disabled' : '') + '>' +
        (has ? '已解锁 ✓' : p.amount + ' Pi') + '</button></div>';
    }).join('');
    packList.querySelectorAll('.buy-btn').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var p = PACKS.find(function (x) { return x.id === btn.getAttribute('data-pack'); });
        if (p) buyPack(p);
      });
    });
    shopMsg(piReady ? (piUser ? '已登录 @' + piUser.username + '，点价格即用 Pi 支付。' : '请先登录 Pi 账号再购买。')
                    : '当前不在 Pi Browser 中，购买请在手机 Pi Browser 里打开本页。');
  }

  function openShop() {
    renderShop();
    shopModal.hidden = false;
  }
  function closeShop() { shopModal.hidden = true; }

  // 游戏内点到“需购买”的关时，弹出商店并定位到对应词库包
  window.__onPaywall = function (bankId) {
    openShop();
    shopMsg('第 ' + (bankId === 'daily' ? '11' : '2') + ' 关起需解锁词库包：' + packName(bankId) + ' 1 Pi，或全解锁包 3 Pi。');
  };

  // ---------- 接线 ----------
  loginBtn.addEventListener('click', function () {
    if (piUser) { piLogout(); return; }
    piLogin();
  });
  shopBtn.addEventListener('click', openShop);
  $('shopClose').addEventListener('click', closeShop);
  shopModal.addEventListener('click', function (e) { if (e.target === shopModal) closeShop(); });

  restoreLoginLabel();
  initPi();
})();
