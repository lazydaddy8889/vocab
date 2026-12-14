/* 英文單字打卡 — 畫面與操作 */
(function () {
  'use strict';
  var STORE_KEY = 'vocab1200.state.v1';
  var WORDS = [], BY_ID = {}, IDS = [], META = {};
  var state = null;
  var current = null;      // 目前卡片的 id
  var revealed = false;
  var calMonth = null;     // 日曆顯示的月份（該月 1 日的日期字串）

  function $(id) { return document.getElementById(id); }
  function today() { return SRS.todayKey(); }

  // ---- 儲存 ----
  function load() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        var s = JSON.parse(raw);
        s.settings = Object.assign(SRS.defaultState().settings, s.settings || {});
        return s;
      }
    } catch (e) { console.warn(e); }
    return SRS.defaultState();
  }
  function save() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); }
    catch (e) { alert('無法儲存進度：' + e.message); }
  }

  // ---- 發音（裝置內建語音）----
  var voice = null;
  function pickVoice() {
    if (!('speechSynthesis' in window)) return;
    var vs = speechSynthesis.getVoices().filter(function (v) { return /^en[-_]/i.test(v.lang); });
    voice = vs.filter(function (v) { return /en[-_]US/i.test(v.lang) && v.localService; })[0] ||
            vs.filter(function (v) { return /en[-_]US/i.test(v.lang); })[0] || vs[0] || null;
  }
  if ('speechSynthesis' in window) {
    pickVoice();
    speechSynthesis.onvoiceschanged = pickVoice;
  }
  function speak(text) {
    if (!('speechSynthesis' in window) || !text) return;
    speechSynthesis.cancel();
    var u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-US';
    if (voice) u.voice = voice;
    u.rate = state.settings.rate || 0.85;
    speechSynthesis.speak(u);
  }

  // ---- 畫面切換 ----
  function show(view) {
    ['home', 'study', 'finished', 'settings'].forEach(function (v) {
      $(v).classList.toggle('hidden', v !== view);
    });
    if (view === 'home') renderHome();
    if (view === 'settings') renderSettings();
    window.scrollTo(0, 0);
  }

  // ---- 首頁 ----
  function renderHome() {
    var d = today();
    SRS.ensureToday(state, IDS, d);
    save();
    var r = SRS.remaining(state);
    $('cntReview').textContent = r.review;
    $('cntNew').textContent = r.fresh;
    $('cntKnown').textContent = Object.keys(state.cards).filter(function (id) { return BY_ID[id]; }).length;
    $('cntAll').textContent = IDS.length;
    $('streakNum').textContent = SRS.streak(state, d);
    $('title').textContent = state.settings.name ? state.settings.name + '的單字打卡' : '單字打卡';
    var log = state.log[d];
    var done = log && log.done && r.total === 0;
    $('doneMsg').classList.toggle('hidden', !done);
    $('startBtn').textContent = r.total === 0 ? '今天沒有要練的字' : (r.again > 0 || (log && (log.reviewed || log.learned)) ? '繼續' : '開始');
    $('startBtn').disabled = r.total === 0;
    renderCal();
  }

  function renderCal() {
    var d = today();
    if (!calMonth) calMonth = d.slice(0, 8) + '01';
    var y = Number(calMonth.slice(0, 4)), m = Number(calMonth.slice(5, 7));
    $('calTitle').textContent = y + ' 年 ' + m + ' 月';
    var g = $('calGrid');
    g.innerHTML = '';
    ['日', '一', '二', '三', '四', '五', '六'].forEach(function (w) {
      var e = document.createElement('div'); e.className = 'dow'; e.textContent = w; g.appendChild(e);
    });
    var first = new Date(y, m - 1, 1);
    for (var i = 0; i < first.getDay(); i++) g.appendChild(document.createElement('div'));
    var days = new Date(y, m, 0).getDate();
    for (var dd = 1; dd <= days; dd++) {
      var key = SRS.dateKey(new Date(y, m - 1, dd));
      var e = document.createElement('div');
      e.className = 'day';
      var l = state.log[key];
      if (l && l.done) e.classList.add('done');
      else if (l && (l.reviewed || l.learned)) e.classList.add('part');
      if (key === d) e.classList.add('today');
      e.textContent = dd;
      g.appendChild(e);
    }
  }
  function moveMonth(n) {
    var y = Number(calMonth.slice(0, 4)), m = Number(calMonth.slice(5, 7)) - 1 + n;
    calMonth = SRS.dateKey(new Date(y, m, 1));
    renderCal();
  }

  // ---- 練習 ----
  function startStudy() {
    SRS.ensureToday(state, IDS, today());
    save();
    show('study');
    nextCard();
  }

  function nextCard() {
    var t = state.today;
    // 跨過午夜：重新建立今天的佇列
    if (t.date !== today()) { SRS.ensureToday(state, IDS, today()); save(); t = state.today; }
    // 略過字表裡已不存在的字
    while (t.queue.length && !BY_ID[t.queue[0]]) t.queue.shift();
    if (!t.queue.length) { finish(); return; }
    current = t.queue[0];
    var w = BY_ID[current];
    var fresh = SRS.isNew(state, current);
    var again = !!t.graded[current];
    var r = SRS.remaining(state);
    $('leftTxt').textContent = '還有 ' + r.total + ' 張';
    var tag = $('cardTag');
    tag.className = 'tag' + (fresh ? ' new' : '');
    tag.textContent = fresh ? '新字' : (again ? '再練一次' : '複習');
    $('cardEmoji').textContent = w.emoji || '';
    $('cardWord').textContent = w.word;
    fillBack(w);
    // 新字直接看到全部內容；複習先只看英文，想好再看答案
    setRevealed(fresh);
    if (state.settings.autoSpeak) speak(w.say || w.word);
  }

  function fillBack(w) {
    $('cardZh').textContent = w.zh || '';
    $('cardZhNote').textContent = w.zh_src === '自編' ? '中文解釋：自編' : (w.zh_src ? '中文解釋：' + w.zh_src : '');
    var ex = w.ex;
    var exBox = document.querySelector('.ex');
    if (!ex) { exBox.classList.add('hidden'); return; }
    exBox.classList.remove('hidden');
    $('exEn').innerHTML = highlight(ex.en, ex.hl || w.say || w.word);
    $('exZh').textContent = ex.zh || '';
    var src = $('exSrc');
    src.innerHTML = '';
    if (ex.src === 'tatoeba') {
      src.appendChild(document.createTextNode('例句：Tatoeba '));
      var a = document.createElement('a');
      a.href = 'https://tatoeba.org/sentences/show/' + ex.en_id;
      a.target = '_blank'; a.rel = 'noopener';
      a.textContent = '#' + ex.en_id;
      src.appendChild(a);
      src.appendChild(document.createTextNode('，CC BY 2.0 FR'));
      if (ex.zh_rewritten) src.appendChild(document.createTextNode('・中文為改寫'));
    } else {
      src.appendChild(document.createTextNode('例句：自編'));
    }
  }

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function highlight(sentence, target) {
    var safe = esc(sentence);
    if (!target) return safe;
    var t = esc(target).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    try {
      return safe.replace(new RegExp('(^|[^A-Za-z])(' + t + ')(?![A-Za-z])', 'i'), '$1<mark>$2</mark>');
    } catch (e) { return safe; }
  }

  function setRevealed(v) {
    revealed = v;
    $('cardBack').classList.toggle('hidden', !v);
    $('revealBtn').classList.toggle('hidden', v);
    $('grades').classList.toggle('hidden', !v);
  }

  function onGrade(key) {
    if (!current || !revealed) return;
    SRS.grade(state, current, SRS.GRADE[key], today());
    save();
    nextCard();
  }

  function finish() {
    current = null;
    var l = state.log[today()] || { reviewed: 0, learned: 0 };
    $('finishTxt').textContent = '今天複習了 ' + l.reviewed + ' 個字，學了 ' + l.learned + ' 個新字。連續 ' + SRS.streak(state, today()) + ' 天！';
    show('finished');
  }

  // ---- 設定 ----
  function renderSettings() {
    $('setName').value = state.settings.name || '';
    $('newPerDay').textContent = state.settings.newPerDay;
    $('setAuto').checked = !!state.settings.autoSpeak;
    $('rateVal').textContent = Number(state.settings.rate).toFixed(2);
    $('aboutTxt').textContent = META.summary || '';
  }
  function changeNew(delta) {
    state.settings.newPerDay = SRS.clampNew(state.settings.newPerDay + delta);
    if (state.today && state.today.date === today()) SRS.syncNew(state, IDS);
    save(); renderSettings();
  }
  function changeRate(delta) {
    var r = Math.round((Number(state.settings.rate) + delta) * 100) / 100;
    state.settings.rate = Math.min(1.2, Math.max(0.5, r));
    save(); renderSettings(); speak('Hello');
  }

  // ---- 備份 ----
  function exportProgress() {
    var text = SRS.exportState(state);
    var name = '單字打卡備份-' + (state.settings.name ? state.settings.name + '-' : '') + today() + '.json';
    var blob = new Blob([text], { type: 'application/json' });
    var file = null;
    try { file = new File([blob], name, { type: 'application/json' }); } catch (e) { file = null; }
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file], title: name }).then(function () {
        $('backupMsg').textContent = '已匯出：' + name;
      }).catch(function () { /* 使用者取消 */ });
      return;
    }
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
    $('backupMsg').textContent = '已匯出：' + name;
  }
  function importProgress(file) {
    var reader = new FileReader();
    reader.onload = function () {
      var next;
      try { next = SRS.importState(String(reader.result)); }
      catch (e) { $('backupMsg').textContent = '匯入失敗：' + e.message; return; }
      var n = Object.keys(next.cards).length;
      if (!confirm('要用這個備份取代這台裝置上的進度嗎？備份裡有 ' + n + ' 個學過的字。')) return;
      state = next; save();
      $('backupMsg').textContent = '匯入完成，共 ' + n + ' 個學過的字。';
      renderSettings();
    };
    reader.readAsText(file);
  }

  // ---- 綁定 ----
  function bind() {
    document.querySelectorAll('[data-go]').forEach(function (b) {
      b.addEventListener('click', function () {
        if (b.dataset.go === 'home' && !$('study').classList.contains('hidden')) window.speechSynthesis && window.speechSynthesis.cancel();
        show(b.dataset.go);
      });
    });
    $('startBtn').addEventListener('click', startStudy);
    $('revealBtn').addEventListener('click', function () {
      setRevealed(true);
    });
    $('speakWord').addEventListener('click', function () { var w = BY_ID[current]; if (w) speak(w.say || w.word); });
    $('speakEx').addEventListener('click', function () { var w = BY_ID[current]; if (w && w.ex) speak(w.ex.en); });
    document.querySelectorAll('#grades button').forEach(function (b) {
      b.addEventListener('click', function () { onGrade(b.dataset.q); });
    });
    $('calPrev').addEventListener('click', function () { moveMonth(-1); });
    $('calNext').addEventListener('click', function () { moveMonth(1); });
    $('newMinus').addEventListener('click', function () { changeNew(-1); });
    $('newPlus').addEventListener('click', function () { changeNew(1); });
    $('rateMinus').addEventListener('click', function () { changeRate(-0.05); });
    $('ratePlus').addEventListener('click', function () { changeRate(0.05); });
    $('setAuto').addEventListener('change', function (e) { state.settings.autoSpeak = e.target.checked; save(); });
    $('setName').addEventListener('change', function (e) { state.settings.name = e.target.value.trim(); save(); });
    $('exportBtn').addEventListener('click', exportProgress);
    $('importFile').addEventListener('change', function (e) {
      if (e.target.files[0]) importProgress(e.target.files[0]);
      e.target.value = '';
    });
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && !$('home').classList.contains('hidden')) renderHome();
    });
  }

  // ---- 啟動 ----
  function init() {
    state = load();
    bind();
    fetch('words.json', { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (data) {
      META = data.meta || {};
      WORDS = data.words || [];
      WORDS.forEach(function (w) { BY_ID[w.id] = w; IDS.push(w.id); });
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
      show('home');
    }).catch(function (e) {
      document.querySelector('main').innerHTML = '<p style="padding:24px;font-size:1.2rem">讀不到字表（' + esc(e.message) + '），請連上網路後重新開啟。</p>';
    });
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(function () {});
  }
  init();
})();
