// ============================================================
//  爱记单词闯关 - 微信小游戏（单机版）完整版
//  纯 Canvas 2D 渲染，无 DOM 依赖。
//  用微信开发者工具打开本目录即可运行；浏览器测试见 test/。
//  玩法移植自空间版单词游戏：字母盘拼词 + 干扰字母 + 金币 +
//  提示 + 例句卡（例句中文谐音行）。
//  四套词库（日常生活/四六级/雅思/托福），每套 500 词、50 关，
//  每关 10 词；词库数据在 banks.js（构建脚本生成）。
//  单机：无服务器，词库/音频全部本地，进度存本地存储。
//  音频分包：主包只放各库第 1 关音频，其余按 10 关一分包，
//  共 20 个普通分包，进入某关时 wx.loadSubpackage 按需加载。
// ============================================================

// ---------- 词库数据 ----------
// 浏览器 harness 里 banks.js 以 <script> 引入，BANKS 是全局变量；
// 微信真机里 game.js 用 require 引入同目录 banks.js。
var BANK_DATA = null;
if (typeof BANKS !== "undefined" && BANKS) {
  BANK_DATA = BANKS;
} else if (typeof require === "function") {
  try { BANK_DATA = require("./banks.js"); } catch (e) { BANK_DATA = null; }
}

var BANK_ORDER = ["daily", "cet46", "ielts", "toefl"];
var WORDS_PER_LEVEL = 10;
var LEVELS_PER_BANK = 50;
var BLOCK_LEVELS = 10;  // 每 10 关一个分包

// 取某库某关的 10 个词（顺序即内容文件顺序）
function levelWords(bankId, levelNo) {
  var all = BANK_DATA[bankId].words;
  var start = (levelNo - 1) * WORDS_PER_LEVEL;
  return all.slice(start, start + WORDS_PER_LEVEL);
}

// 某关所属分包名；第 1 关音频在主包，返回 null
function subpackageName(bankId, levelNo) {
  if (levelNo <= 1) return null;
  var block = Math.floor((levelNo - 1) / BLOCK_LEVELS) + 1;
  return bankId + "-" + block;
}

// 音频路径：第 1 关走主包 audio/<库>/<类型>/<词>.mp3，
// 其余关走分包 sub/<库>-<块>/<类型>/<词>.mp3
function audioPath(bankId, levelNo, type, slug) {
  if (levelNo <= 1) return "audio/" + bankId + "/" + type + "/" + slug + ".mp3";
  return "sub/" + subpackageName(bankId, levelNo) + "/" + type + "/" + slug + ".mp3";
}

// ---------- 常量（与空间版一致） ----------
var START_COINS = 100;   // 初始金币
var BASE_REWARD = 10;    // 拼对基础奖励
var HINT_COST = 20;      // 提示花费
var STORE_KEY = "ajdc_progress_v2";
var LW = 750;            // 逻辑宽（逻辑坐标系，750 宽，高等比）

var COLORS = {
  bg: "#14532d",        // 深绿底
  surface: "#fffbeb",   // 米白卡片
  surfaceDim: "#fef3c7",// 浅米
  text: "#1c1917",
  dim: "#78716c",
  border: "#e7e0c8",
  accent: "#16a34a",    // 拼对绿
  coin: "#f59e0b",       // 金币橙
  danger: "#dc2626",
  white: "#ffffff"
};

// ---------- 工具 ----------
function shuffled(arr) {
  var a = arr.slice();
  for (var i = a.length - 1; i > 0; i--) {
    var j = Math.floor(Math.random() * (i + 1));
    var t = a[i]; a[i] = a[j]; a[j] = t;
  }
  return a;
}

function isLetter(ch) { return /[a-zA-Z]/.test(ch); }

// 藏字母规则（与空间版 hiddenPositions 完全一致的移植）：
// 只有 a-z 位置可藏；藏几个按词长定；用单词本身做种子抽取，
// 同一单词每次藏的位置相同。
function hiddenPositions(word) {
  var letterIdx = [];
  for (var i = 0; i < word.length; i++) {
    if (isLetter(word.charAt(i))) letterIdx.push(i);
  }
  var n = letterIdx.length;
  if (n === 0) return [];
  var hideCount = Math.min(
    n - 1,
    n <= 3 ? 1 : n === 4 ? 2 : n === 5 ? 2 : n === 6 ? 3 : n === 7 ? 3 : n === 8 ? 4 : 5
  );
  if (hideCount <= 0) return [];
  var seed = 0;
  for (var k = 0; k < word.length; k++) seed = (seed * 31 + word.charCodeAt(k)) >>> 0;
  var s = seed || 1;
  function rand() {
    s = (s * 1103515245 + 12345) % 2147483648;
    return s / 2147483648;
  }
  var pool = letterIdx.slice();
  for (var i2 = pool.length - 1; i2 > 0; i2--) {
    var j = Math.floor(rand() * (i2 + 1));
    var a = pool[i2]; pool[i2] = pool[j]; pool[j] = a;
  }
  return pool.slice(0, hideCount).sort(function (a, b) { return a - b; });
}

function easeOutBack(t) {
  var c = 1.70158;
  return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
}

// 文本换行：按词/汉字切分，量宽后折行
function wrapLines(ctx, text, maxWidth) {
  var tokens = [];
  var buf = "";
  for (var i = 0; i < text.length; i++) {
    var ch = text.charAt(i);
    if (ch === " ") {
      if (buf) { tokens.push(buf + " "); buf = ""; }
      else tokens.push(" "); // 汉字之间的空格也要保留（谐音按音节断开）
    } else if (ch.charCodeAt(0) > 127) {
      if (buf) { tokens.push(buf); buf = ""; }
      tokens.push(ch);
    } else {
      buf += ch;
    }
  }
  if (buf) tokens.push(buf);
  var lines = [];
  var line = "";
  for (var j = 0; j < tokens.length; j++) {
    if (!line && tokens[j] === " ") continue; // 行首空格跳过
    var test = line + tokens[j];
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line.replace(/ $/, ""));
      line = tokens[j];
    } else {
      line = test;
    }
  }
  if (line) lines.push(line.replace(/ $/, ""));
  return lines.length ? lines : [""];
}

// ---------- 本地存储（单机进度） ----------
// Pi 登录后按 uid 分键存储（window.__storeKey 由外壳在登录时设置）；
// 游客用默认键。wx 分支与 localStorage 分支都走同一个键。
var store = {
  key: function () {
    return (typeof window !== "undefined" && window.__storeKey) || STORE_KEY;
  },
  load: function () {
    var raw = null;
    try {
      if (typeof wx !== "undefined" && wx.getStorageSync) {
        raw = wx.getStorageSync(this.key());
      } else if (typeof localStorage !== "undefined") {
        raw = localStorage.getItem(this.key());
      }
    } catch (e) { raw = null; }
    if (!raw) return null;
    try { return JSON.parse(raw); } catch (e) { return null; }
  },
  save: function (data) {
    var raw = JSON.stringify(data);
    try {
      if (typeof wx !== "undefined" && wx.setStorageSync) {
        wx.setStorageSync(this.key(), raw);
      } else if (typeof localStorage !== "undefined") {
        localStorage.setItem(this.key(), raw);
      }
    } catch (e) { /* 存储失败不阻断游戏 */ }
  }
};

// ---------- 音频：本地预录 MP3（音频精灵版） ----------
// 网页版不用微信分包：每库每 10 关一块、每类（word/example）拼成一个精灵文件
// audio-sprites/<库>-<块>-<类型>.mp3，index.json 给出每词起止时间；
// 播放时 seek 到片段开头（前后各留 0.08s 余量），到片段尾自动停。
// 例句录音本身就是 0.7 倍慢速合成的，播放时不用再变速。
var audio = {
  player: null,
  playingId: null,
  onStateChange: null,
  _sprites: null,      // index.json 的 Promise
  _spriteFile: null,   // 当前已加载的精灵文件
  _stopTimer: null,
  ensure: function () {
    if (this.player) return this.player;
    if (typeof Audio !== "undefined") {
      var el = new Audio();
      el.preload = "auto";
      var self2 = this;
      el.addEventListener("ended", function () { self2.playingId = null; if (self2.onStateChange) self2.onStateChange(); });
      el.addEventListener("error", function () { self2.playingId = null; if (self2.onStateChange) self2.onStateChange(); });
      this.player = el;
    }
    return this.player;
  },
  _blobUrls: {},       // key -> blob: URL（内嵌音频解码后缓存，同一精灵只解一次）
  _chunkTried: {},      // key -> 已尝试加载 audio-data/<key>.js（无论成败只试一次）
  // 取音频源，优先级：已解码 blob > 内嵌 base64（解码）> 按需加载分块脚本 >
  // 直接取 mp3 文件（本机开发 / Vercel 等可托管二进制的部署）。
  _resolveSrc: function (key, file) {
    var self = this;
    if (this._blobUrls[key]) return Promise.resolve(this._blobUrls[key]);
    if (typeof window !== "undefined" && window.__SPRITE_DATA && window.__SPRITE_DATA[key]) {
      try {
        var bin = atob(window.__SPRITE_DATA[key]);
        var bytes = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        var url = URL.createObjectURL(new Blob([bytes], { type: "audio/mpeg" }));
        this._blobUrls[key] = url;
        return Promise.resolve(url);
      } catch (e) { /* 掉到文件兜底 */ }
    }
    if (typeof document !== "undefined" && !this._chunkTried[key]) {
      this._chunkTried[key] = true;
      return new Promise(function (resolve) {
        var s = document.createElement("script");
        s.src = "audio-data/" + key + ".js";
        s.onload = function () { resolve(self._resolveSrc(key, file)); };
        s.onerror = function () { resolve(file); };
        document.head.appendChild(s);
      });
    }
    return Promise.resolve(file);
  },
  _loadIndex: function () {
    if (!this._sprites) {
      this._sprites = fetch("audio-sprites/index.json")
        .then(function (r) { return r.json(); })
        .catch(function () { return null; });
    }
    return this._sprites;
  },
  _stop: function () {
    if (this._stopTimer) { clearInterval(this._stopTimer); this._stopTimer = null; }
    try { this.player && this.player.pause(); } catch (e) {}
    this.playingId = null;
    if (this.onStateChange) this.onStateChange();
  },
  playClip: function (id, bankId, levelNo, type, slug) {
    var self = this;
    var block = levelNo <= 1 ? 1 : Math.floor((levelNo - 1) / BLOCK_LEVELS) + 1;
    var key = bankId + "-" + block + "-" + type;
    this._loadIndex().then(function (idx) {
      if (!idx || !idx[key] || !idx[key].clips[slug]) {
        self.playingId = null;
        if (self.onStateChange) self.onStateChange();
        return;
      }
      var clip = idx[key].clips[slug];
      var start = Math.max(0, clip[0] - 0.08);
      var end = clip[0] + clip[1] + 0.08;
      var p = self.ensure();
      if (!p) return;
      if (self._stopTimer) { clearInterval(self._stopTimer); self._stopTimer = null; }
      try { p.pause(); } catch (e) {}
      self.playingId = id;
      var begin = function () {
        try { p.currentTime = start; } catch (e) {}
        var pr = p.play();
        if (pr && pr.catch) pr.catch(function () {});
        if (self.onStateChange) self.onStateChange();
      };
      var beginWhenReady = function () {
        if (p.readyState >= 1) begin();
        else p.addEventListener("loadedmetadata", begin, { once: true });
      };
      var file = idx[key].file;
      self._resolveSrc(key, file).then(function (src) {
        if (!src) {
          self.playingId = null;
          if (self.onStateChange) self.onStateChange();
          return;
        }
        if (self._spriteFile !== src) {
          self._spriteFile = src;
          p.src = src;
          p.load();
          beginWhenReady();
        } else {
          beginWhenReady();
        }
      });
      self._stopTimer = setInterval(function () {
        try {
          if (p.currentTime >= end || p.ended) self._stop();
        } catch (e) { self._stop(); }
      }, 60);
    });
  },
  playWord: function (bankId, levelNo, slug) {
    this.playClip("word:" + slug, bankId, levelNo, "word", slug);
  },
  playExample: function (bankId, levelNo, slug) {
    this.playClip("ex:" + slug, bankId, levelNo, "example", slug);
  }
};

// ---------- 广告位（预留，未激活） ----------
// 流量主开通（累计 500 访问用户）后，把 enabled 改 true 并填入
// 真实的广告单元 ID 即可启用；激励视频预留给“看广告免费提示”。
var ads = {
  enabled: false,
  unitIds: { banner: "", interstitial: "", rewarded: "" },
  showBanner: function () { if (!this.enabled) return; },
  hideBanner: function () { if (!this.enabled) return; },
  showInterstitial: function () { if (!this.enabled) return; },
  // 看激励视频得一次免费提示；未启用时直接回调失败
  showRewardedForHint: function (cb) { if (cb) cb(false); }
};

// ---------- 游戏 ----------
function Game() {
  this.screen = "home";      // home | levels | loading | play
  this.phase = "playing";    // playing | wrong | solved
  this.levelDone = false;
  this.bankId = null;        // 当前题库 daily|cet46|ielts|toefl
  this.levelNo = 1;          // 当前关 1..50
  this.lesson = null;        // 当前关数据 { bank, bankId, no, title, words }
  this.loading = null;       // 分包加载中 { bankId, levelNo }
  this.loadedSubs = {};      // 已加载的分包名 -> true
  this.wordOrder = [];       // 本关单词顺序（每次进关洗牌）
  this.wordPos = 0;
  this.fills = {};           // slotIndex -> wheelPos
  this.wheelOrder = [];      // 字母盘：>=0 为词内位置，<0 为干扰字母
  this.distractors = [];
  this.mistakes = 0;
  this.usedHint = false;
  this.lastReward = null;    // { reward, streak }
  this.checkAt = 0;          // 自动检查时间戳
  this.wrongAt = 0;
  this.solvedAt = 0;
  this.popups = [];          // { x, y, text, born }
  this.toast = null;         // 提示条 { text, born }
  this.hits = [];            // 本帧可点元素
  this.LH = 1334;            // 逻辑高（入口处按真机算）
  // 进度：金币全游戏共用；已完成/提示按“库:词”记（同词可能出现在多个库）；
  // unlocked 记每库已解锁到的关号（初始 1，通关才开下一关）。
  this.progress = {
    coins: START_COINS, streak: 0, bestStreak: 0, completed: {}, hints: {},
    unlocked: { daily: 1, cet46: 1, ielts: 1, toefl: 1 },
    purchased: {}, allUnlock: false   // Pi 支付解锁：purchased[库]=true；allUnlock=四套全开
  };
  var saved = store.load();
  if (saved) {
    if (typeof saved.coins === "number") this.progress.coins = saved.coins;
    if (typeof saved.streak === "number") this.progress.streak = saved.streak;
    if (typeof saved.bestStreak === "number") this.progress.bestStreak = saved.bestStreak;
    if (saved.completed) this.progress.completed = saved.completed;
    if (saved.hints) this.progress.hints = saved.hints;
    if (saved.purchased) this.progress.purchased = saved.purchased;
    if (saved.allUnlock) this.progress.allUnlock = true;
    if (saved.unlocked) {
      for (var i = 0; i < BANK_ORDER.length; i++) {
        var b = BANK_ORDER[i];
        if (typeof saved.unlocked[b] === "number") {
          this.progress.unlocked[b] = Math.max(1, Math.min(LEVELS_PER_BANK, saved.unlocked[b]));
        }
      }
    }
  }
  var self = this;
  audio.onStateChange = function () { self.dirty = true; };
  this.dirty = true;
}

Game.prototype.saveProgress = function () { store.save(this.progress); };

// 进度键：同词可能出现在多个库，按“库:词”区分
Game.prototype.wordKey = function (w) { return this.bankId + ":" + w.w; };

Game.prototype.curWord = function () {
  if (!this.lesson || !this.wordOrder.length) return null;
  var idx = this.wordOrder[this.wordPos];
  return this.lesson.words[idx];
};

Game.prototype.hiddenSet = function () {
  var w = this.curWord();
  return w ? hiddenPositions(w.w) : [];
};

Game.prototype.hintedSet = function () {
  var w = this.curWord();
  if (!w) return [];
  return this.progress.hints[this.wordKey(w)] || [];
};

Game.prototype.playableHidden = function () {
  var hidden = this.hiddenSet();
  var hinted = this.hintedSet();
  return hidden.filter(function (p) { return hinted.indexOf(p) === -1; });
};

Game.prototype.letterOf = function (wheelPos) {
  var w = this.curWord();
  if (!w) return "";
  if (wheelPos >= 0) return w.w.charAt(wheelPos);
  return this.distractors[-wheelPos - 1] || "";
};

Game.prototype.assembled = function () {
  var w = this.curWord();
  if (!w) return "";
  var hidden = this.hiddenSet();
  var hinted = this.hintedSet();
  var out = "";
  for (var i = 0; i < w.w.length; i++) {
    var ch = w.w.charAt(i);
    if (hidden.indexOf(i) === -1 || hinted.indexOf(i) !== -1) {
      out += ch;
    } else {
      var f = this.fills[i];
      out += (f === undefined) ? "" : this.letterOf(f);
    }
  }
  return out;
};

Game.prototype.isFull = function () {
  var self = this;
  return this.playableHidden().every(function (p) { return self.fills[p] !== undefined; });
};

Game.prototype.rebuildWheel = function () {
  var w = this.curWord();
  if (!w) { this.distractors = []; this.wheelOrder = []; return; }
  var inWord = {};
  for (var i = 0; i < w.w.length; i++) {
    var c = w.w.charAt(i).toLowerCase();
    if (/[a-z]/.test(c)) inWord[c] = true;
  }
  var pool = "abcdefghijklmnopqrstuvwxyz".split("").filter(function (c) { return !inWord[c]; });
  var count = this.playableHidden().length <= 2 ? 2 : 3;
  this.distractors = shuffled(pool).slice(0, count);
  var ids = this.distractors.map(function (_, i) { return -1 - i; });
  this.wheelOrder = shuffled(this.playableHidden().concat(ids));
  this.fills = {};
};

// ---------- 题库 / 关卡进度 ----------
// 某库已完成词数
Game.prototype.bankDoneCount = function (bankId) {
  var n = 0;
  var c = this.progress.completed;
  var prefix = bankId + ":";
  for (var k in c) { if (c.hasOwnProperty(k) && k.indexOf(prefix) === 0) n++; }
  return n;
};

// 某关已完成词数
Game.prototype.levelDoneCount = function (bankId, levelNo) {
  var words = levelWords(bankId, levelNo);
  var c = this.progress.completed;
  var n = 0;
  for (var i = 0; i < words.length; i++) {
    if (c[bankId + ":" + words[i].w]) n++;
  }
  return n;
};

Game.prototype.isLevelComplete = function (bankId, levelNo) {
  return this.levelDoneCount(bankId, levelNo) >= WORDS_PER_LEVEL;
};

// 当前关：该库第一关未完成的已解锁关；全通则为第 50 关
Game.prototype.currentLevel = function (bankId) {
  var unlocked = this.progress.unlocked[bankId] || 1;
  for (var lv = 1; lv <= unlocked; lv++) {
    if (!this.isLevelComplete(bankId, lv)) return lv;
  }
  return Math.min(unlocked, LEVELS_PER_BANK);
};

// 通关后解锁下一关
Game.prototype.unlockNext = function (bankId, levelNo) {
  if (levelNo < LEVELS_PER_BANK && this.isLevelComplete(bankId, levelNo)) {
    var u = this.progress.unlocked[bankId] || 1;
    if (u < levelNo + 1) {
      this.progress.unlocked[bankId] = levelNo + 1;
      this.saveProgress();
    }
  }
};

// Pi 付费解锁规则：日常生活前 10 关免费，其余每库第 1 关免费试玩；
// 超出部分须购买对应词库包（1 Pi/套）或全解锁包（3 Pi）。
Game.prototype.requiresPurchase = function (bankId, levelNo) {
  var p = this.progress;
  if (p.allUnlock) return false;
  if (p.purchased && p.purchased[bankId]) return false;
  if (bankId === "daily") return levelNo > 10;
  return levelNo > 1;
};

// 进入某关：先按需加载分包（第 1 关在主包，不用加载）
Game.prototype.enterLevel = function (bankId, levelNo) {
  if (!BANK_DATA) return;
  if (levelNo > (this.progress.unlocked[bankId] || 1)) {
    this.toast = { text: "先通关第 " + (levelNo - 1) + " 关才能解锁", born: Date.now() };
    return;
  }
  if (this.requiresPurchase(bankId, levelNo)) {
    this.toast = { text: "需解锁词库包", born: Date.now() };
    if (typeof window !== "undefined" && window.__onPaywall) window.__onPaywall(bankId, levelNo);
    return;
  }
  var sub = subpackageName(bankId, levelNo);
  if (!sub || this.loadedSubs[sub] || typeof wx === "undefined" || !wx.loadSubpackage) {
    this.startLesson(bankId, levelNo);
    return;
  }
  var self = this;
  this.loading = { bankId: bankId, levelNo: levelNo };
  this.screen = "loading";
  wx.loadSubpackage({
    name: sub,
    success: function () {
      self.loadedSubs[sub] = true;
      self.loading = null;
      self.startLesson(bankId, levelNo);
    },
    fail: function () {
      self.loading = null;
      self.bankId = bankId;
      self.screen = "levels";
      self.toast = { text: "分包加载失败，请重试", born: Date.now() };
    }
  });
};

Game.prototype.startLesson = function (bankId, levelNo) {
  var words = levelWords(bankId, levelNo);
  this.bankId = bankId;
  this.levelNo = levelNo;
  this.lesson = {
    bank: BANK_DATA[bankId].name,
    bankId: bankId,
    no: levelNo,
    title: BANK_DATA[bankId].name + "高频词",
    words: words
  };
  this.wordOrder = shuffled(words.map(function (_, i) { return i; }));
  var firstOpen = 0;
  for (var i = 0; i < this.wordOrder.length; i++) {
    var wd = words[this.wordOrder[i]];
    if (!this.progress.completed[bankId + ":" + wd.w]) { firstOpen = i; break; }
  }
  this.wordPos = firstOpen;
  this.screen = "play";
  this.toast = null;  // 进关时清掉上一屏残留的提示条
  this.levelDone = false;
  this.resetWordState();
};

Game.prototype.resetWordState = function () {
  var w = this.curWord();
  this.mistakes = 0;
  this.usedHint = w ? (this.hintedSet().length > 0) : false;
  this.phase = "playing";
  this.lastReward = null;
  this.checkAt = 0;
  this.rebuildWheel();
};

Game.prototype.goToWord = function (pos) {
  this.wordPos = Math.max(0, Math.min(this.lesson.words.length - 1, pos));
  this.levelDone = false;
  this.resetWordState();
};

Game.prototype.nextWord = function () {
  if (this.wordPos + 1 < this.lesson.words.length) {
    this.goToWord(this.wordPos + 1);
  } else {
    this.phase = "playing";
    this.levelDone = true;
    this.unlockNext(this.bankId, this.levelNo);
  }
};

Game.prototype.tapWheel = function (wheelPos) {
  if (this.phase !== "playing") return;
  var self = this;
  var used = Object.keys(this.fills).map(function (k) { return self.fills[k]; });
  if (used.indexOf(wheelPos) !== -1) return;
  var slot = null;
  var playable = this.playableHidden();
  for (var i = 0; i < playable.length; i++) {
    if (this.fills[playable[i]] === undefined) { slot = playable[i]; break; }
  }
  if (slot === null) return;
  this.fills[slot] = wheelPos;
  if (this.isFull()) this.checkAt = Date.now() + 280;
};

Game.prototype.tapSlot = function (slot) {
  if (this.phase !== "playing" || this.levelDone) return;
  if (this.fills[slot] === undefined) return;
  delete this.fills[slot];
  this.checkAt = 0;
};

Game.prototype.backspace = function () {
  if (this.phase !== "playing") return;
  var filled = this.playableHidden().filter(function (p) { return this.fills[p] !== undefined; }, this);
  if (!filled.length) return;
  this.tapSlot(filled[filled.length - 1]);
};

Game.prototype.useHint = function () {
  if (this.phase !== "playing") return;
  var w = this.curWord();
  if (!w) return;
  if (this.progress.coins < HINT_COST) return;
  var playable = this.playableHidden();
  if (!playable.length) return;
  var pos = playable[0];
  if (this.fills[pos] !== undefined) delete this.fills[pos];
  var key = this.wordKey(w);
  if (!this.progress.hints[key]) this.progress.hints[key] = [];
  this.progress.hints[key].push(pos);
  this.progress.coins -= HINT_COST;
  this.usedHint = true;
  this.saveProgress();
  this.rebuildWheel();
};

Game.prototype.doCheck = function () {
  this.checkAt = 0;
  var w = this.curWord();
  if (!w || this.phase !== "playing") return;
  if (this.assembled().toLowerCase() === w.w.toLowerCase()) {
    this.solve();
  } else {
    this.mistakes++;
    this.phase = "wrong";
    this.wrongAt = Date.now();
  }
};

Game.prototype.solve = function () {
  var w = this.curWord();
  var p = this.progress;
  var key = this.wordKey(w);
  var already = !!p.completed[key];
  var reward = 0;
  if (!already) {
    var perfect = this.mistakes === 0 && !this.usedHint;
    p.streak = perfect ? p.streak + 1 : 0;
    if (p.streak > p.bestStreak) p.bestStreak = p.streak;
    var bonus = perfect ? Math.min((p.streak - 1) * 2, 10) : 0;
    reward = BASE_REWARD + bonus;
    p.coins += reward;
    p.completed[key] = true;
    this.saveProgress();
  }
  this.lastReward = { reward: reward, streak: p.streak };
  this.phase = "solved";
  this.solvedAt = Date.now();
  this.popups.push({ x: LW / 2, y: 300, text: reward > 0 ? "+" + reward + " 金币" : "练得很熟了！", born: Date.now() });
  audio.playWord(this.bankId, this.levelNo, w.w);
};

// ---------- 输入 ----------
Game.prototype.onTap = function (x, y) {
  for (var i = this.hits.length - 1; i >= 0; i--) {
    var h = this.hits[i];
    var inside = false;
    if (h.kind === "circle") {
      var dx = x - h.x, dy = y - h.y;
      inside = dx * dx + dy * dy <= h.r * h.r;
    } else {
      inside = x >= h.x && x <= h.x + h.w && y >= h.y && y <= h.y + h.h;
    }
    if (inside) { h.fn(); return true; }
  }
  return false;
};

Game.prototype.update = function (now) {
  if (this.checkAt && now >= this.checkAt) this.doCheck();
  if (this.phase === "wrong" && now - this.wrongAt > 700) {
    this.fills = {};
    this.phase = "playing";
  }
  this.popups = this.popups.filter(function (p) { return now - p.born < 1200; });
};

// ---------- 绘制 ----------
Game.prototype.font = function (size, bold) {
  return (bold ? "bold " : "") + size + 'px "PingFang SC","Microsoft YaHei","Noto Sans CJK SC",sans-serif';
};

Game.prototype.roundRectPath = function (ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
};

Game.prototype.addHit = function (hit) { this.hits.push(hit); };

Game.prototype.drawPill = function (ctx, x, y, w, h, text, fg, bg) {
  this.roundRectPath(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.font = this.font(28, true);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x + w / 2, y + h / 2 + 2);
  ctx.textBaseline = "alphabetic";
};

Game.prototype.drawButton = function (ctx, x, y, w, h, text, bg, fg, fontSize) {
  this.roundRectPath(ctx, x, y, w, h, h / 2);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.fillStyle = fg;
  ctx.font = this.font(fontSize || 30, true);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x + w / 2, y + h / 2 + 2);
  ctx.textBaseline = "alphabetic";
};

Game.prototype.render = function (ctx) {
  var H = this.LH;
  this.hits = [];
  ctx.fillStyle = COLORS.bg;
  ctx.fillRect(0, 0, LW, H);
  this.drawHeader(ctx);
  if (this.screen === "home") this.drawHome(ctx);
  else if (this.screen === "levels") this.drawLevels(ctx);
  else if (this.screen === "loading") this.drawLoading(ctx);
  else this.drawPlay(ctx);
  this.drawToast(ctx);
  this.drawPopups(ctx);
};

Game.prototype.drawHeader = function (ctx) {
  var p = this.progress;
  // 金币
  ctx.fillStyle = "rgba(0,0,0,0.25)";
  this.roundRectPath(ctx, 24, 26, 210, 48, 24);
  ctx.fill();
  ctx.fillStyle = "#fbbf24";
  ctx.beginPath();
  ctx.arc(56, 50, 14, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#92400e";
  ctx.font = this.font(22, true);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("币", 56, 51);
  ctx.fillStyle = "#fcd34d";
  ctx.font = this.font(28, true);
  ctx.textAlign = "left";
  ctx.fillText(String(p.coins), 80, 51);
  // 连对
  ctx.fillStyle = "rgba(0,0,0,0.25)";
  this.roundRectPath(ctx, 250, 26, 170, 48, 24);
  ctx.fill();
  ctx.fillStyle = "#fdba74";
  ctx.font = this.font(28, true);
  ctx.textAlign = "center";
  ctx.fillText("连对 " + p.streak, 335, 51);
  ctx.textBaseline = "alphabetic";
  var self = this;
  // 游玩界面：关卡按钮（回本库选关）+ 首页按钮
  if (this.screen === "play") {
    this.drawPill(ctx, 446, 26, 140, 48, "关卡", "#ffffff", "rgba(255,255,255,0.18)");
    this.addHit({ kind: "rect", x: 446, y: 26, w: 140, h: 48, label: "levels",
      fn: function () { self.toast = null; self.screen = "levels"; } });
  }
  if (this.screen === "play" || this.screen === "levels") {
    this.drawPill(ctx, 600, 26, 126, 48, "首页", "#ffffff", "rgba(255,255,255,0.18)");
    this.addHit({ kind: "rect", x: 600, y: 26, w: 126, h: 48, label: "home",
      fn: function () { self.toast = null; self.screen = "home"; } });
  }
};

// 提示条（各界面通用，显示约 1.6 秒）
Game.prototype.drawToast = function (ctx) {
  if (!this.toast) return;
  var age = Date.now() - this.toast.born;
  if (age >= 1600) { this.toast = null; return; }
  ctx.save();
  if (age > 1200) ctx.globalAlpha = (1600 - age) / 400;
  ctx.font = this.font(28, true);
  var tw = ctx.measureText(this.toast.text).width + 64;
  var tx = (LW - tw) / 2, ty = this.LH * 0.62;
  ctx.fillStyle = "rgba(0,0,0,0.65)";
  this.roundRectPath(ctx, tx, ty, tw, 60, 30);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(this.toast.text, LW / 2, ty + 32);
  ctx.textBaseline = "alphabetic";
  ctx.restore();
};

Game.prototype.drawHome = function (ctx) {
  var H = this.LH;
  var self = this;
  // 标题
  ctx.fillStyle = "#fefce8";
  ctx.font = this.font(72, true);
  ctx.textAlign = "center";
  ctx.fillText("爱记单词闯关", LW / 2, H * 0.20);
  ctx.fillStyle = "rgba(255,255,255,0.75)";
  ctx.font = this.font(30, false);
  ctx.fillText("拼对单词 · 闯关学英语", LW / 2, H * 0.20 + 58);
  if (!BANK_DATA) {
    ctx.fillStyle = "#fca5a5";
    ctx.font = this.font(28, true);
    ctx.fillText("词库加载失败，请重启游戏", LW / 2, H * 0.40);
    return;
  }
  // 四题库选择（2×2 宫格），全部可点
  var gridY = H * 0.34;
  ctx.fillStyle = "rgba(255,255,255,0.85)";
  ctx.font = this.font(28, true);
  ctx.textAlign = "center";
  ctx.fillText("选择题库", LW / 2, gridY - 22);
  var bw = 295, bh = 132, gapX = 20, gapY = 24, x0 = 60;
  for (var i = 0; i < BANK_ORDER.length; i++) {
    var bankId = BANK_ORDER[i];
    var bx = x0 + (i % 2) * (bw + gapX);
    var by = gridY + Math.floor(i / 2) * (bh + gapY);
    var cur = this.currentLevel(bankId);
    var done = this.bankDoneCount(bankId);
    var sub = "第 " + cur + " 关 · " + done + "/500 词";
    this.roundRectPath(ctx, bx, by, bw, bh, 28);
    ctx.fillStyle = COLORS.surface;
    ctx.fill();
    ctx.strokeStyle = COLORS.accent;
    ctx.lineWidth = 4;
    ctx.stroke();
    ctx.fillStyle = COLORS.text;
    ctx.font = this.font(38, true);
    ctx.textAlign = "center";
    ctx.fillText(BANK_DATA[bankId].name, bx + bw / 2, by + 62);
    ctx.fillStyle = COLORS.accent;
    ctx.font = this.font(24, true);
    ctx.fillText(sub, bx + bw / 2, by + 102);
    (function (id) {
      self.addHit({
        kind: "rect", x: bx, y: by, w: bw, h: bh, label: "bank:" + id,
        fn: function () { self.toast = null; self.bankId = id; self.screen = "levels"; }
      });
    })(bankId);
  }
  // 底部说明（下方留白为 Banner 广告位）
  ctx.fillStyle = "rgba(255,255,255,0.6)";
  ctx.font = this.font(24, false);
  ctx.textAlign = "center";
  ctx.fillText("单机游戏 · 进度保存在本机", LW / 2, H - 180);
};

// 选关界面：50 关宫格（5 列 × 10 行）
Game.prototype.drawLevels = function (ctx) {
  var H = this.LH;
  var self = this;
  var bankId = this.bankId || "daily";
  var bankName = BANK_DATA ? BANK_DATA[bankId].name : bankId;
  var unlocked = this.progress.unlocked[bankId] || 1;
  var done = this.bankDoneCount(bankId);
  ctx.fillStyle = "#fefce8";
  ctx.font = this.font(44, true);
  ctx.textAlign = "center";
  ctx.fillText(bankName + " · 选择关卡", LW / 2, 160);
  ctx.fillStyle = "rgba(255,255,255,0.75)";
  ctx.font = this.font(26, false);
  ctx.fillText("已完成 " + done + "/500 词 · 已解锁至第 " + unlocked + " 关", LW / 2, 204);
  var cols = 5, bw = 124, gapX = 16, gapY = 12;
  var gridW = cols * bw + (cols - 1) * gapX;
  var x0 = (LW - gridW) / 2, y0 = 240;
  // 矮屏时行高自适应：10 行 + 底部说明行必须在 LH 内放下
  var bh = Math.min(80, Math.floor((H - y0 - 48 - 9 * gapY) / 10));
  for (var lv = 1; lv <= LEVELS_PER_BANK; lv++) {
    var col = (lv - 1) % cols, row = Math.floor((lv - 1) / cols);
    var bx = x0 + col * (bw + gapX);
    var by = y0 + row * (bh + gapY);
    var locked = lv > unlocked;
    var complete = this.isLevelComplete(bankId, lv);
    var isCurrent = lv === this.currentLevel(bankId);
    var payGated = !locked && !complete && this.requiresPurchase(bankId, lv);
    this.roundRectPath(ctx, bx, by, bw, bh, 18);
    if (locked) {
      ctx.fillStyle = "rgba(255,255,255,0.10)";
      ctx.fill();
    } else if (complete) {
      ctx.fillStyle = COLORS.accent;
      ctx.fill();
    } else {
      ctx.fillStyle = COLORS.surface;
      ctx.fill();
      if (isCurrent) {
        ctx.strokeStyle = COLORS.coin;
        ctx.lineWidth = 4;
        ctx.stroke();
      } else if (payGated) {
        ctx.setLineDash([6, 5]);
        ctx.strokeStyle = "#d97706";
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    ctx.fillStyle = locked ? "rgba(255,255,255,0.4)" : complete ? "#ffffff" : COLORS.text;
    ctx.font = this.font(30, true);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(String(lv), bx + bw / 2, by + bh / 2 + 2);
    ctx.textBaseline = "alphabetic";
    if (payGated) {
      ctx.font = this.font(22, true);
      ctx.fillText("🔒", bx + bw - 18, by + 18);
    }
    (function (level) {
      self.addHit({
        kind: "rect", x: bx, y: by, w: bw, h: bh, label: "level:" + level,
        fn: function () { self.enterLevel(bankId, level); }
      });
    })(lv);
  }
  ctx.fillStyle = "rgba(255,255,255,0.6)";
  ctx.font = this.font(22, false);
  ctx.textAlign = "center";
  ctx.fillText("绿色是已通关，金色边框是当前关；通关才开下一关", LW / 2, y0 + 10 * bh + 9 * gapY + 40);
};

// 分包加载中
Game.prototype.drawLoading = function (ctx) {
  var H = this.LH;
  var dots = ".".repeat(1 + Math.floor(Date.now() / 400) % 3);
  ctx.fillStyle = "#fefce8";
  ctx.font = this.font(36, true);
  ctx.textAlign = "center";
  var label = this.loading
    ? "正在加载第 " + this.loading.levelNo + " 关" + dots
    : "正在加载" + dots;
  ctx.fillText(label, LW / 2, H * 0.45);
  ctx.fillStyle = "rgba(255,255,255,0.75)";
  ctx.font = this.font(26, false);
  ctx.fillText("首次进入需下载本关音频，请稍候", LW / 2, H * 0.45 + 48);
};

Game.prototype.drawPlay = function (ctx) {
  var H = this.LH;
  var w = this.curWord();
  if (!w) return;
  var cardX = 24, cardY = 112, cardW = LW - 48, cardH = H - 112 - 150;
  ctx.fillStyle = COLORS.surface;
  this.roundRectPath(ctx, cardX, cardY, cardW, cardH, 32);
  ctx.fill();

  // 库名 + 关号 + 位置
  ctx.fillStyle = COLORS.dim;
  ctx.font = this.font(26, true);
  ctx.textAlign = "left";
  ctx.fillText(this.lesson.bank + " · 第 " + this.lesson.no + " 关", cardX + 30, cardY + 44);
  ctx.textAlign = "right";
  ctx.fillText((this.wordPos + 1) + " / " + this.lesson.words.length, cardX + cardW - 30, cardY + 44);

  // 单词圆点
  var self = this;
  var dotGap = 30, dotR = 9;
  var dotsW = this.lesson.words.length * dotGap - (dotGap - dotR * 2);
  var dotX0 = (LW - dotsW) / 2 + dotR;
  var dotY = cardY + 84;
  for (var d = 0; d < this.lesson.words.length; d++) {
    var wd = this.lesson.words[this.wordOrder[d]];
    var done = !!this.progress.completed[this.bankId + ":" + wd.w];
    ctx.beginPath();
    ctx.arc(dotX0 + d * dotGap, dotY, dotR, 0, Math.PI * 2);
    if (d === this.wordPos) {
      ctx.fillStyle = COLORS.coin;
      ctx.fill();
    } else if (done) {
      ctx.fillStyle = COLORS.accent;
      ctx.fill();
    } else {
      ctx.fillStyle = "transparent";
      ctx.fill();
      ctx.strokeStyle = COLORS.border;
      ctx.lineWidth = 3;
      ctx.stroke();
    }
  }
  // 圆点可点跳转
  this.addHit({
    kind: "rect", x: dotX0 - dotR - 8, y: dotY - 20, w: dotsW + 16, h: 40, label: "dots",
    fn: function () { /* 点圆点跳转在 tapDots 中处理 */ }
  });
  this.dotsHit = { x0: dotX0, y: dotY, gap: dotGap, r: dotR };

  // 中文提示
  ctx.fillStyle = COLORS.dim;
  ctx.font = this.font(24, true);
  ctx.textAlign = "center";
  ctx.fillText("中文提示", LW / 2, cardY + 140);
  ctx.fillStyle = COLORS.text;
  ctx.font = this.font(52, true);
  ctx.fillText(w.zh, LW / 2, cardY + 200);
  // 听读音
  var listenLabel = audio.playingId === "word:" + w.w ? "正在播放…" : "听读音";
  var lbX = (LW - 200) / 2, lbY = cardY + 224;
  this.drawButton(ctx, lbX, lbY, 200, 56, listenLabel, COLORS.surfaceDim, COLORS.text, 28);
  this.addHit({ kind: "rect", x: lbX, y: lbY, w: 200, h: 56, label: "listen",
    fn: function () { audio.playWord(self.bankId, self.levelNo, w.w); } });

  if (this.levelDone) { this.drawSlots(ctx, cardY); this.drawLevelDone(ctx, cardX, cardY, cardW, cardH); return; }

  // 字母格
  this.drawSlots(ctx, cardY);
  if (this.phase === "solved") {
    this.drawSolved(ctx, cardX, cardY, cardW, cardH);
  } else {
    this.drawWheel(ctx, cardX, cardY, cardW, cardH);
    this.drawActions(ctx, cardX, cardY, cardW, cardH);
  }
};

Game.prototype.slotLayout = function () {
  var w = this.curWord();
  var n = w.w.length;
  var tile = n <= 6 ? 84 : n <= 8 ? 72 : 60;
  var gap = 12;
  var total = n * tile + (n - 1) * gap;
  return { tile: tile, gap: gap, x0: (LW - total) / 2, y: 0 };
};

Game.prototype.drawSlots = function (ctx, cardY) {
  var w = this.curWord();
  var lay = this.slotLayout();
  var y = cardY + 320;
  lay.y = y;
  this.slotsLay = lay;
  var hidden = this.hiddenSet();
  var hinted = this.hintedSet();
  var now = Date.now();
  var shakeDx = 0;
  if (this.phase === "wrong") {
    var t = (now - this.wrongAt) / 700;
    shakeDx = Math.sin(t * Math.PI * 4) * 8 * (1 - t);
  }
  var self = this;
  for (var i = 0; i < w.w.length; i++) {
    var ch = w.w.charAt(i);
    var x = lay.x0 + i * (lay.tile + lay.gap);
    if (!isLetter(ch)) {
      if (ch === " ") continue;
      ctx.fillStyle = COLORS.dim;
      ctx.font = this.font(44, true);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(ch, x + lay.tile / 2, y + lay.tile / 2);
      ctx.textBaseline = "alphabetic";
      continue;
    }
    var isHidden = hidden.indexOf(i) !== -1;
    var isHinted = hinted.indexOf(i) !== -1;
    var filledFrom = this.fills[i];
    var shown = "";
    if (!isHidden || isHinted) shown = ch;
    else if (filledFrom !== undefined) shown = this.letterOf(filledFrom);
    var cx = x + shakeDx, cy = y;
    var scale = 1;
    if (this.phase === "solved") {
      var st = (now - this.solvedAt - i * 60) / 250;
      if (st > 0) scale = easeOutBack(Math.min(st, 1));
      else scale = 1;
    }
    var tw = lay.tile * scale, th = lay.tile * scale;
    var tx = cx + (lay.tile - tw) / 2, ty = cy + (lay.tile - th) / 2;
    this.roundRectPath(ctx, tx, ty, tw, th, 14);
    if (this.phase === "solved") {
      ctx.fillStyle = COLORS.accent;
      ctx.fill();
    } else if (this.phase === "wrong" && isHidden && !isHinted && filledFrom !== undefined) {
      ctx.fillStyle = COLORS.danger;
      ctx.fill();
    } else if (!isHidden) {
      ctx.fillStyle = COLORS.surfaceDim;
      ctx.fill();
    } else if (isHinted) {
      ctx.fillStyle = "#fef3c7";
      ctx.fill();
      ctx.strokeStyle = COLORS.coin;
      ctx.lineWidth = 3;
      ctx.stroke();
    } else if (shown) {
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.strokeStyle = "#d6d3d1";
      ctx.lineWidth = 2;
      ctx.stroke();
    } else {
      ctx.fillStyle = "rgba(0,0,0,0)";
      ctx.fill();
      ctx.setLineDash([6, 5]);
      ctx.strokeStyle = COLORS.border;
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.setLineDash([]);
    }
    if (shown) {
      ctx.fillStyle = (this.phase === "solved" || (this.phase === "wrong" && isHidden && !isHinted && filledFrom !== undefined)) ? "#ffffff" : COLORS.text;
      ctx.font = this.font(Math.floor(lay.tile * 0.52 * scale), true);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(shown.toLowerCase(), cx + lay.tile / 2, cy + lay.tile / 2 + 2);
      ctx.textBaseline = "alphabetic";
    } else {
      ctx.fillStyle = COLORS.border;
      ctx.font = this.font(30, true);
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("·", cx + lay.tile / 2, cy + lay.tile / 2);
      ctx.textBaseline = "alphabetic";
    }
    if (isHidden && !isHinted) {
      (function (slot) {
        self.addHit({ kind: "rect", x: x, y: y, w: lay.tile, h: lay.tile, label: "slot:" + slot,
          fn: function () { self.tapSlot(slot); } });
      })(i);
    }
  }
};

Game.prototype.wheelLayout = function (cardY, cardH) {
  var cy = cardY + cardH * 0.60;
  return { cx: LW / 2, cy: cy, R: 190, ringR: 140, tileR: 54 };
};

Game.prototype.drawWheel = function (ctx, cardX, cardY, cardW, cardH) {
  var lay = this.wheelLayout(cardY, cardH);
  this.wheelLay = lay;
  // 盘底
  ctx.fillStyle = "rgba(20,83,45,0.08)";
  ctx.beginPath();
  ctx.arc(lay.cx, lay.cy, lay.R, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(20,83,45,0.15)";
  ctx.lineWidth = 4;
  ctx.stroke();
  // 中央洗牌
  var self = this;
  ctx.fillStyle = "rgba(20,83,45,0.25)";
  ctx.beginPath();
  ctx.arc(lay.cx, lay.cy, 46, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.font = this.font(26, true);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("洗牌", lay.cx, lay.cy + 1);
  ctx.textBaseline = "alphabetic";
  this.addHit({ kind: "circle", x: lay.cx, y: lay.cy, r: 46, label: "shuffle",
    fn: function () { self.wheelOrder = shuffled(self.wheelOrder); } });
  // 字母
  var n = this.wheelOrder.length;
  var usedSet = {};
  var self2 = this;
  Object.keys(this.fills).forEach(function (k) { usedSet[self2.fills[k]] = true; });
  for (var i = 0; i < n; i++) {
    var wp = this.wheelOrder[i];
    var angle = (i / Math.max(n, 1)) * Math.PI * 2 - Math.PI / 2;
    var x = lay.cx + lay.ringR * Math.cos(angle);
    var y = lay.cy + lay.ringR * Math.sin(angle);
    var used = !!usedSet[wp];
    var letter = this.letterOf(wp);
    ctx.beginPath();
    ctx.arc(x, y, lay.tileR, 0, Math.PI * 2);
    if (used) {
      ctx.fillStyle = "rgba(255,255,255,0.35)";
      ctx.fill();
      ctx.fillStyle = "rgba(120,113,108,0.5)";
    } else {
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.shadowColor = "rgba(0,0,0,0.15)";
      ctx.shadowBlur = 6;
      ctx.shadowOffsetY = 3;
      ctx.fill();
      ctx.shadowBlur = 0;
      ctx.shadowOffsetY = 0;
      ctx.fillStyle = COLORS.text;
    }
    ctx.font = this.font(44, true);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(letter.toLowerCase(), x, y + 2);
    ctx.textBaseline = "alphabetic";
    (function (pos) {
      self.addHit({ kind: "circle", x: x, y: y, r: lay.tileR, label: "wheel:" + pos,
        fn: function () { self.tapWheel(pos); } });
    })(wp);
  }
};

Game.prototype.drawActions = function (ctx, cardX, cardY, cardW, cardH) {
  var lay = this.wheelLayout(cardY, cardH);
  var y = lay.cy + lay.R + 34;
  var self = this;
  var canHint = this.progress.coins >= HINT_COST && this.playableHidden().length > 0 && this.phase === "playing";
  // 提示
  this.drawButton(ctx, 74, y, 250, 64, "提示 · " + HINT_COST + "金币", canHint ? COLORS.coin : "#d6d3d1", "#1c1917", 28);
  this.addHit({ kind: "rect", x: 74, y: y, w: 250, h: 64, label: "hint",
    fn: function () { self.useHint(); } });
  // 清空
  this.drawButton(ctx, 340, y, 140, 64, "清空", COLORS.surfaceDim, COLORS.text, 28);
  this.addHit({ kind: "rect", x: 340, y: y, w: 140, h: 64, label: "clear",
    fn: function () { if (self.phase === "playing") { self.fills = {}; self.checkAt = 0; } } });
  // 退格
  this.drawButton(ctx, 496, y, 140, 64, "退格", COLORS.surfaceDim, COLORS.text, 28);
  this.addHit({ kind: "rect", x: 496, y: y, w: 140, h: 64, label: "backspace",
    fn: function () { self.backspace(); } });
  // 说明：夹在卡片内，矮屏也不许画到卡外（灰字落在深绿底上看不清）
  var hintY2 = Math.min(y + 134, cardY + cardH - 14);
  var hintY1 = hintY2 - 30;
  ctx.fillStyle = COLORS.dim;
  ctx.font = this.font(22, false);
  ctx.textAlign = "center";
  ctx.fillText("点字母盘把字母填进空格，拼对整个词就会变绿过关。", LW / 2, hintY1);
  ctx.fillText("盘里混了几个无关字母，小心别选错。", LW / 2, hintY2);
  if (this.mistakes > 0 && this.phase === "playing") {
    ctx.fillStyle = COLORS.danger;
    ctx.font = this.font(24, true);
    ctx.fillText("差一点！再试一次（拼错会清零连对哦）", LW / 2, y + 168);
  }
};

Game.prototype.drawSolved = function (ctx, cardX, cardY, cardW, cardH) {
  var w = this.curWord();
  var self = this;
  // 先算例句卡高度：面板总高若超卡片，整体上移，保证“下一个词”按钮留在卡内
  var exW0 = cardW - 56;
  var innerW0 = exW0 - 48;
  ctx.font = this.font(30, true);
  var enLines = wrapLines(ctx, w.ex, innerW0);
  ctx.font = this.font(26, false);
  var phLines = wrapLines(ctx, "谐音：" + w.exPh, innerW0);
  var zhLines = wrapLines(ctx, w.exZh, innerW0);
  var exH = 52 + enLines.length * 40 + phLines.length * 36 + zhLines.length * 36 + 24;
  // 高屏时把答对面板整体下移一点，上下留白更均衡
  var vOffset = Math.max(0, Math.min(150, (cardH - 1100) / 2));
  var y = cardY + 470 + vOffset;
  var panelBottom = y + 26 + 56 + 84 + exH + 44 + 28 + 44 + 66 + 84;
  var maxBottom = cardY + cardH - 16;
  if (panelBottom > maxBottom) y -= (panelBottom - maxBottom);
  y = Math.max(y, cardY + 300); // 别顶到卡片顶部的关卡信息区
  // 单词大字
  ctx.fillStyle = COLORS.accent;
  ctx.font = this.font(64, true);
  ctx.textAlign = "center";
  ctx.fillText(w.w.toLowerCase(), LW / 2, y);
  // 再听一遍
  var listenLabel = audio.playingId === "word:" + w.w ? "正在播放…" : "再听一遍";
  var lbX = (LW - 200) / 2, lbY = y + 26;
  this.drawButton(ctx, lbX, lbY, 200, 56, listenLabel, COLORS.surfaceDim, COLORS.text, 28);
  this.addHit({ kind: "rect", x: lbX, y: lbY, w: 200, h: 56, label: "listen2",
    fn: function () { audio.playWord(self.bankId, self.levelNo, w.w); } });
  // 例句卡（行数与高度已在函数开头算好）
  var exX = cardX + 28, exW = cardW - 56;
  var exY = lbY + 84;
  var innerW = exW - 48;
  ctx.fillStyle = COLORS.surfaceDim;
  this.roundRectPath(ctx, exX, exY, exW, exH, 24);
  ctx.fill();
  ctx.fillStyle = COLORS.dim;
  ctx.font = this.font(22, true);
  ctx.textAlign = "left";
  ctx.fillText("常用例句", exX + 24, exY + 34);
  var exPlaying = audio.playingId === "ex:" + w.w;
  var pbX = exX + exW - 24 - 210, pbY = exY + 12;
  this.drawButton(ctx, pbX, pbY, 210, 44, exPlaying ? "正在播放…" : "播放例句 · 慢速", COLORS.surface, COLORS.text, 22);
  this.addHit({ kind: "rect", x: pbX, y: pbY, w: 210, h: 44, label: "listenEx",
    fn: function () { audio.playExample(self.bankId, self.levelNo, w.w); } });
  var ty = exY + 52;
  ctx.fillStyle = COLORS.text;
  ctx.font = this.font(30, true);
  ctx.textAlign = "left";
  for (var i = 0; i < enLines.length; i++) { ctx.fillText(enLines[i], exX + 24, ty + 30); ty += 40; }
  ctx.fillStyle = "#b45309";
  ctx.font = this.font(26, false);
  for (var j = 0; j < phLines.length; j++) { ctx.fillText(phLines[j], exX + 24, ty + 28); ty += 36; }
  ctx.fillStyle = COLORS.dim;
  ctx.font = this.font(26, false);
  for (var k = 0; k < zhLines.length; k++) { ctx.fillText(zhLines[k], exX + 24, ty + 28); ty += 36; }
  // 谐音 + 中文 + 奖励
  var ry = exY + exH + 44;
  ctx.fillStyle = COLORS.text;
  ctx.font = this.font(28, false);
  ctx.textAlign = "center";
  ctx.fillText("谐音：" + w.ph + "  ·  " + w.zh, LW / 2, ry);
  if (this.lastReward && this.lastReward.reward > 0) {
    ctx.fillStyle = COLORS.coin;
    ctx.font = this.font(32, true);
    ctx.fillText("+" + this.lastReward.reward + " 金币" + (this.lastReward.streak > 1 ? " · 连对 x" + this.lastReward.streak + "！" : ""), LW / 2, ry + 44);
  }
  // 下一个词
  var nbY = ry + 66;
  var nextLabel = this.wordPos + 1 < this.lesson.words.length ? "下一个词 →" : "完成本关";
  this.drawButton(ctx, cardX + 28, nbY, cardW - 56, 84, nextLabel, COLORS.accent, "#ffffff", 34);
  this.addHit({ kind: "rect", x: cardX + 28, y: nbY, w: cardW - 56, h: 84, label: "next",
    fn: function () { self.nextWord(); } });
};

Game.prototype.drawLevelDone = function (ctx, cardX, cardY, cardW, cardH) {
  var self = this;
  var cy = cardY + cardH * 0.52;
  ctx.fillStyle = COLORS.coin;
  ctx.font = this.font(90, true);
  ctx.textAlign = "center";
  ctx.fillText("★", LW / 2, cy - 60);
  ctx.fillStyle = COLORS.text;
  ctx.font = this.font(44, true);
  ctx.fillText("第 " + this.lesson.no + " 关完成！", LW / 2, cy + 20);
  ctx.fillStyle = COLORS.dim;
  ctx.font = this.font(28, false);
  ctx.fillText(this.lesson.title + " 的 " + this.lesson.words.length + " 个词全部拼对。", LW / 2, cy + 68);
  ctx.fillStyle = COLORS.coin;
  ctx.font = this.font(30, true);
  ctx.fillText("金币 " + this.progress.coins + "  ·  最高连对 " + this.progress.bestStreak, LW / 2, cy + 116);
  var hasNext = this.levelNo < LEVELS_PER_BANK;
  if (hasNext) {
    this.drawButton(ctx, cardX + 28, cy + 160, cardW - 56, 84, "下一关 →", COLORS.accent, "#ffffff", 34);
    this.addHit({ kind: "rect", x: cardX + 28, y: cy + 160, w: cardW - 56, h: 84, label: "nextLevel",
      fn: function () { self.enterLevel(self.bankId, self.levelNo + 1); } });
  } else {
    this.drawButton(ctx, cardX + 28, cy + 160, cardW - 56, 84, "已通关全部 50 关！", COLORS.accent, "#ffffff", 34);
    this.addHit({ kind: "rect", x: cardX + 28, y: cy + 160, w: cardW - 56, h: 84, label: "allDone",
      fn: function () { self.toast = null; self.screen = "levels"; } });
  }
  this.drawButton(ctx, cardX + 28, cy + 260, cardW - 56, 84, "重玩本关", COLORS.surfaceDim, COLORS.text, 34);
  this.addHit({ kind: "rect", x: cardX + 28, y: cy + 260, w: cardW - 56, h: 84, label: "replay",
    fn: function () { self.startLesson(self.bankId, self.levelNo); } });
  this.drawButton(ctx, cardX + 28, cy + 360, cardW - 56, 84, "回首页", COLORS.surfaceDim, COLORS.text, 34);
  this.addHit({ kind: "rect", x: cardX + 28, y: cy + 360, w: cardW - 56, h: 84, label: "homeBtn",
    fn: function () { self.toast = null; self.screen = "home"; } });
};

Game.prototype.drawPopups = function (ctx) {
  var now = Date.now();
  for (var i = 0; i < this.popups.length; i++) {
    var p = this.popups[i];
    var t = (now - p.born) / 1200;
    ctx.save();
    ctx.globalAlpha = 1 - t;
    ctx.fillStyle = COLORS.coin;
    ctx.font = this.font(36, true);
    ctx.textAlign = "center";
    ctx.fillText(p.text, p.x, p.y - t * 60);
    ctx.restore();
  }
};

// 调试图：浏览器测试脚本用它读当前状态（微信里无 window，不生效）
Game.prototype.debugState = function () {
  var w = this.curWord();
  var lay = this.wheelLay || { cx: LW / 2, cy: 800, ringR: 140, tileR: 54 };
  var wheel = [];
  var n = this.wheelOrder.length;
  var usedSet = {};
  var self = this;
  Object.keys(this.fills).forEach(function (k) { usedSet[self.fills[k]] = true; });
  for (var i = 0; i < n; i++) {
    var wp = this.wheelOrder[i];
    var angle = (i / Math.max(n, 1)) * Math.PI * 2 - Math.PI / 2;
    wheel.push({
      pos: wp,
      letter: this.letterOf(wp),
      x: lay.cx + lay.ringR * Math.cos(angle),
      y: lay.cy + lay.ringR * Math.sin(angle),
      used: !!usedSet[wp]
    });
  }
  var bankDone = {};
  for (var i = 0; i < BANK_ORDER.length; i++) bankDone[BANK_ORDER[i]] = this.bankDoneCount(BANK_ORDER[i]);
  return {
    screen: this.screen,
    phase: this.phase,
    levelDone: this.levelDone,
    bankId: this.bankId,
    levelNo: this.levelNo,
    word: w ? w.w : null,
    wordPos: this.wordPos,
    hidden: this.hiddenSet(),
    playableHidden: this.playableHidden(),
    hinted: this.hintedSet(),
    fills: this.fills,
    wheel: wheel,
    coins: this.progress.coins,
    streak: this.progress.streak,
    bestStreak: this.progress.bestStreak,
    unlocked: this.progress.unlocked,
    bankDone: bankDone,
    loadedSubs: Object.keys(this.loadedSubs),
    LH: this.LH
  };
};

// ---------- 入口 ----------
var canvas, ctx, game;
var SCALE = 1;

function init() {
  canvas = wx.createCanvas();
  ctx = canvas.getContext("2d");
  var info = wx.getSystemInfoSync();
  var dpr = info.pixelRatio || 1;
  SCALE = info.windowWidth / LW;
  // 底部 48px 留给悬浮页脚条：LH 只算到页脚上方，所有屏的布局都不会被页脚盖住
  var LH = (info.windowHeight - 48) / SCALE;
  canvas.width = info.windowWidth * dpr;
  canvas.height = info.windowHeight * dpr;

  game = new Game();
  game.LH = LH;
  if (typeof window !== "undefined") {
    window.__game = game;
    window.__SCALE = SCALE;
    window.__audio = audio;
  }

  var touchStartX = 0, touchStartY = 0, touchStartTime = 0;
  wx.onTouchStart(function (e) {
    var t = e.touches[0];
    touchStartX = t.clientX;
    touchStartY = t.clientY;
    touchStartTime = Date.now();
  });
  wx.onTouchEnd(function (e) {
    var t = e.changedTouches[0];
    var dx = t.clientX - touchStartX;
    var dy = t.clientY - touchStartY;
    var dt = Date.now() - touchStartTime;
    if (Math.abs(dx) < 20 && Math.abs(dy) < 20 && dt < 500) {
      game.onTap(t.clientX / SCALE, t.clientY / SCALE);
    }
  });

  // 圆点跳转：点圆点区域时按 x 算第几个词
  var origOnTap = game.onTap.bind(game);
  game.onTap = function (x, y) {
    if (this.screen === "play" && this.dotsHit && !this.levelDone && this.lesson) {
      var d = this.dotsHit;
      if (Math.abs(y - d.y) <= 20 && x >= d.x0 - d.r - 8 && x <= d.x0 + (this.lesson.words.length - 1) * d.gap + d.r + 8) {
        var idx = Math.round((x - d.x0) / d.gap);
        if (idx >= 0 && idx < this.lesson.words.length && idx !== this.wordPos) {
          this.goToWord(idx);
          return true;
        }
      }
    }
    return origOnTap(x, y);
  };

  function loop() {
    game.update(Date.now());
    ctx.setTransform(dpr * SCALE, 0, 0, dpr * SCALE, 0, 0);
    game.render(ctx);
    requestAnimationFrame(loop);
  }
  loop();
  // Web 端兜底：rAF 在后台标签页 / 部分 WebView 里会被节流，拼对判定只靠
  // rAF 的话可能迟迟不触发；update() 是纯时间驱动且幂等（doCheck 会清
  // checkAt），每 120ms 再推一次即可保证判定不丢。
  setInterval(function () { if (game) game.update(Date.now()); }, 120);
}

init();
