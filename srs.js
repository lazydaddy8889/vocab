/*
 * 英文單字打卡 — 間隔重複（SM-2）與每日流程
 * 純邏輯，不碰畫面，可在瀏覽器與 Node 測試中共用。
 *
 * SM-2 依 P. A. Woźniak (1990) 原始演算法：
 *   - 品質 q：0–5。這裡三個按鈕對應：不會 = 1、有點會 = 3、會了 = 4。
 *   - q >= 3：重複次數 +1，間隔 I(1)=1 天、I(2)=6 天、I(n)=round(I(n-1) × EF)。
 *   - q < 3：從頭開始（重複次數歸 0、間隔 1 天），依原文「不改變 EF」。
 *   - EF' = EF + (0.1 − (5−q) × (0.08 + (5−q) × 0.02))，最低 1.3。
 *   - 依原文第 7 步：當天評分低於 4 的字（不會、有點會），當天要再出現，
 *     直到按「會了」為止；當天的重複只用來練習，不再改動排程。
 */
(function (root) {
  'use strict';

  var GRADE = { again: 1, hard: 3, good: 4 }; // 不會、有點會、會了
  var EF_START = 2.5;
  var EF_MIN = 1.3;
  var STATE_VERSION = 1;

  // ---- 日期（以裝置當地時間的「YYYY-MM-DD」字串表示）----
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function dateKey(d) {
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function parseKey(k) {
    var p = k.split('-');
    return new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]), 12, 0, 0);
  }
  function addDays(k, n) {
    var d = parseKey(k);
    d.setDate(d.getDate() + n);
    return dateKey(d);
  }
  function todayKey(now) { return dateKey(now || new Date()); }

  // ---- SM-2 ----
  function newCard() {
    return { ef: EF_START, reps: 0, interval: 0, due: null, lapses: 0, seen: 0 };
  }

  function sm2(card, q, date) {
    var c = {
      ef: card.ef, reps: card.reps, interval: card.interval,
      due: card.due, lapses: card.lapses || 0, seen: (card.seen || 0) + 1,
      first: card.first || date, last: date
    };
    if (q < 3) {
      if (c.reps > 0) c.lapses += 1;
      c.reps = 0;
      c.interval = 1;
    } else {
      if (c.reps === 0) c.interval = 1;
      else if (c.reps === 1) c.interval = 6;
      else c.interval = Math.round(c.interval * c.ef);
      c.reps += 1;
      var d = 5 - q;
      c.ef = Math.max(EF_MIN, c.ef + (0.1 - d * (0.08 + d * 0.02)));
      c.ef = Math.round(c.ef * 1000) / 1000;
    }
    c.due = addDays(date, c.interval);
    return c;
  }

  // ---- 狀態 ----
  function defaultState() {
    return {
      version: STATE_VERSION,
      settings: { newPerDay: 5, autoSpeak: true, rate: 0.85, name: '' },
      cards: {},   // 字的 id → SM-2 資料
      log: {},     // 日期 → { reviewed, learned, done }
      today: null  // 今天的佇列
    };
  }

  function clampNew(n) {
    n = Math.round(Number(n));
    if (!isFinite(n)) n = 5;
    return Math.min(50, Math.max(0, n));
  }

  // 建立或補齊今天的佇列：先到期複習（越早到期越先），再新字。
  function ensureToday(state, wordIds, date) {
    var t = state.today;
    if (!t || t.date !== date) {
      var due = [];
      Object.keys(state.cards).forEach(function (id) {
        var c = state.cards[id];
        if (c.due && c.due <= date && wordIds.indexOf(id) !== -1) due.push(id);
      });
      due.sort(function (a, b) {
        var ca = state.cards[a], cb = state.cards[b];
        if (ca.due !== cb.due) return ca.due < cb.due ? -1 : 1;
        return wordIds.indexOf(a) - wordIds.indexOf(b);
      });
      t = state.today = {
        date: date,
        queue: due.slice(),
        reviewIds: due.slice(),
        newIds: [],
        graded: {},
        history: []
      };
    }
    syncNew(state, wordIds);
    // 今天沒有到期的字、也沒有新字可學（例如字都學完了）：打開就算打卡
    if (t.queue.length === 0 && Object.keys(t.graded).length === 0) {
      var l = state.log[date] || (state.log[date] = { reviewed: 0, learned: 0, done: false });
      l.done = true;
    }
    return t;
  }

  // 依設定的每日新字數補上或拿掉「還沒評分」的新字。
  function syncNew(state, wordIds) {
    var t = state.today;
    var want = clampNew(state.settings.newPerDay);
    var introduced = t.newIds.filter(function (id) { return t.graded[id]; });
    var pending = t.newIds.filter(function (id) { return !t.graded[id]; });
    var keepPending = pending.slice(0, Math.max(0, want - introduced.length));
    var dropped = pending.slice(keepPending.length);
    t.queue = t.queue.filter(function (id) { return dropped.indexOf(id) === -1; });
    var need = want - introduced.length - keepPending.length;
    var added = [];
    for (var i = 0; i < wordIds.length && added.length < need; i++) {
      var id = wordIds[i];
      if (state.cards[id]) continue;
      if (t.newIds.indexOf(id) !== -1 && dropped.indexOf(id) === -1) continue;
      added.push(id);
    }
    t.newIds = introduced.concat(keepPending, added);
    t.queue = t.queue.concat(added);
    return t;
  }

  function isNew(state, id) {
    var t = state.today;
    return !!t && t.newIds.indexOf(id) !== -1 && !t.graded[id];
  }

  // 評分目前第一張卡。回傳更新後的卡片資料。
  function grade(state, id, q, date) {
    var t = state.today;
    if (!t || t.date !== date) throw new Error('today not built');
    var pos = t.queue.indexOf(id);
    if (pos === -1) throw new Error('card not in queue: ' + id);
    // 先記下評分前的樣子，按「上一個」時可以完全還原
    if (!t.history) t.history = [];
    t.history.push({
      id: id,
      queue: t.queue.slice(),
      card: state.cards[id] ? JSON.parse(JSON.stringify(state.cards[id])) : null,
      graded: Object.prototype.hasOwnProperty.call(t.graded, id) ? t.graded[id] : null,
      log: state.log[date] ? JSON.parse(JSON.stringify(state.log[date])) : null
    });
    if (t.history.length > 200) t.history.shift();
    t.queue.splice(pos, 1);

    var log = state.log[date] || (state.log[date] = { reviewed: 0, learned: 0, done: false });
    if (!t.graded[id]) {
      var wasNew = !state.cards[id];
      state.cards[id] = sm2(state.cards[id] || newCard(), q, date);
      t.graded[id] = q;
      if (wasNew) log.learned += 1; else log.reviewed += 1;
    }
    if (q < 4) t.queue.push(id); // 當天再出現，直到「會了」
    if (t.queue.length === 0) log.done = true;
    return state.cards[id];
  }

  // 取消上一次評分，回到評分前的樣子（排程、今天的佇列、打卡紀錄都還原）。
  // 回傳那張卡的 id；沒有可以取消的就回傳 null。
  function undo(state, date) {
    var t = state.today;
    if (!t || t.date !== date || !t.history || !t.history.length) return null;
    var h = t.history.pop();
    t.queue = h.queue.slice();
    if (h.card) state.cards[h.id] = h.card; else delete state.cards[h.id];
    if (h.graded === null) delete t.graded[h.id]; else t.graded[h.id] = h.graded;
    if (h.log) state.log[date] = h.log; else delete state.log[date];
    return h.id;
  }

  function canUndo(state, date) {
    var t = state.today;
    return !!(t && t.date === date && t.history && t.history.length);
  }

  // 今天評過分的字（照第一次評分的順序），以及第一次的評分。
  function gradedToday(state, date) {
    var t = state.today;
    if (!t || t.date !== date) return [];
    return Object.keys(t.graded).map(function (id) { return { id: id, q: t.graded[id] }; });
  }

  function remaining(state) {
    var t = state.today;
    if (!t) return { review: 0, fresh: 0, again: 0, total: 0 };
    var r = 0, f = 0, a = 0;
    t.queue.forEach(function (id) {
      if (t.graded[id]) a++;
      else if (t.newIds.indexOf(id) !== -1) f++;
      else r++;
    });
    return { review: r, fresh: f, again: a, total: t.queue.length };
  }

  // 連續天數：從今天往回數（今天還沒完成就從昨天開始數）。
  function streak(state, date) {
    var n = 0;
    var k = state.log[date] && state.log[date].done ? date : addDays(date, -1);
    while (state.log[k] && state.log[k].done) { n++; k = addDays(k, -1); }
    return n;
  }

  // ---- 匯出與匯入 ----
  var EXPORT_APP = 'vocab-1200-checkin';

  function exportState(state, now) {
    return JSON.stringify({
      app: EXPORT_APP,
      format: 1,
      exportedAt: (now || new Date()).toISOString(),
      state: state
    }, null, 1);
  }

  function importState(text) {
    var obj;
    try { obj = JSON.parse(text); } catch (e) { throw new Error('檔案不是正確的備份格式'); }
    if (!obj || obj.app !== EXPORT_APP || !obj.state) throw new Error('這不是單字打卡的備份檔');
    var s = obj.state;
    if (typeof s !== 'object' || typeof s.cards !== 'object' || typeof s.log !== 'object') {
      throw new Error('備份檔內容不完整');
    }
    var base = defaultState();
    var out = {
      version: STATE_VERSION,
      settings: Object.assign({}, base.settings, s.settings || {}),
      cards: {},
      log: {},
      today: null
    };
    Object.keys(s.cards).forEach(function (id) {
      var c = s.cards[id];
      if (!c || typeof c.ef !== 'number' || typeof c.reps !== 'number') return;
      out.cards[id] = {
        ef: Math.max(EF_MIN, c.ef), reps: c.reps, interval: Number(c.interval) || 0,
        due: typeof c.due === 'string' ? c.due : null, lapses: Number(c.lapses) || 0,
        seen: Number(c.seen) || 0, first: c.first || null, last: c.last || null
      };
    });
    Object.keys(s.log).forEach(function (k) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(k)) return;
      var l = s.log[k] || {};
      out.log[k] = { reviewed: Number(l.reviewed) || 0, learned: Number(l.learned) || 0, done: !!l.done };
    });
    if (s.today && typeof s.today.date === 'string' && Array.isArray(s.today.queue)) {
      out.today = {
        date: s.today.date, queue: s.today.queue.slice(),
        reviewIds: (s.today.reviewIds || []).slice(), newIds: (s.today.newIds || []).slice(),
        graded: Object.assign({}, s.today.graded || {}),
        history: []
      };
    }
    out.settings.newPerDay = clampNew(out.settings.newPerDay);
    return out;
  }

  var api = {
    GRADE: GRADE, EF_START: EF_START, EF_MIN: EF_MIN,
    dateKey: dateKey, addDays: addDays, todayKey: todayKey,
    newCard: newCard, sm2: sm2, defaultState: defaultState, clampNew: clampNew,
    ensureToday: ensureToday, syncNew: syncNew, isNew: isNew, grade: grade,
    undo: undo, canUndo: canUndo, gradedToday: gradedToday,
    remaining: remaining, streak: streak,
    exportState: exportState, importState: importState
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SRS = api;
})(this);
