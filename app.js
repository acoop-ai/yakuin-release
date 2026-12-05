// 役員資料（販売実績表）の画面（0.4.2）: GS の 06-2 の書き出しを何本でもまとめて入れる →
//   画面が中身で置き場（新旧・部門別か惣菜か・エリア・4〜8月の累計か1か月分か）を見分けて確かめ、窓口に置き場ごとの数を覚える →
//   作る月までがそろうと、4つの本（①新分類・②旧分類 × 部門別・惣菜。どれも 6 エリアのシート）を作る。
//   上の帯の「①新分類／②旧分類」で、② の表と ③ の Excel と同じ見た目の表が切り替わる。
//   信頼境界: 入れたファイル・窓口の返事は、どれも確かめる前の値。画面に出す字は textContent だけで出す（HTML として使わない）。
//   利用ガイドの本文（窓口が返す HTML）は、決まったタグと属性だけを残してから出す（sanitizeGuide）。
//   消す・戻す・ひな形・記録は管理者だけ（窓口が毎回確かめる。画面で隠すのは見た目だけ）。
(function () {
  'use strict';
  var C = window.APP_CONFIG || {};
  var R = window.YakuinReports, B = window.YakuinBuild, K = window.YakuinKinds, T = window.YakuinTemplate, L = window.YakuinLogin, Cmp = window.YakuinCompare, G = window.YakuinGate, S = window.YakuinSlots, ST = window.YakuinStars, X = window.YakuinXlsx, V = window.YakuinView;
  var APP_BUILD = 'yakuin-web-0.4.2'; // 画面の版（ver.js と同じ字。公開のたびに上げる）
  var SESSION_KEY = 'yakuin-sales-session-v1';
  var PUT_MAX = 80; // 1回で窓口に送る置き場の数（窓口の SLOT_MAX_PUT と同じ）
  var $ = function (id) { return document.getElementById(id); };
  var GEN_KEY = 'yakuin-sales-gen-v1';
  var GENS = ['new', 'old'], GEN_NAME = { 'new': '①新分類', old: '②旧分類' };
  function loadGen() { try { return localStorage.getItem(GEN_KEY) === 'old' ? 'old' : 'new'; } catch (_) { return 'new'; } }
  var state = { session: '', principal: null, templates: new Map(), targets: null, slots: { list: [], data: {} }, files: [], seq: 0, month: '', gen: loadGen(), view: { book: 'bumon', sheet: 0 }, perf: null, guideLoaded: false, navStack: [], outputs: null, buildKey: '', building: false, openCell: '', monthPicked: false, undoPick: new Set() };

  // ---------- 小さな部品 ----------
  function el(tag, attrs) {
    var e = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'text') e.textContent = attrs[k];
      else if (k === 'class') e.className = attrs[k];
      else if (k === 'on') Object.keys(attrs.on).forEach(function (ev) { e.addEventListener(ev, attrs.on[ev]); });
      else if (attrs[k] !== undefined && attrs[k] !== null && attrs[k] !== false) e.setAttribute(k, attrs[k] === true ? '' : attrs[k]);
    });
    for (var i = 2; i < arguments.length; i++) { var kid = arguments[i]; if (kid === null || kid === undefined || kid === false) continue; e.appendChild(typeof kid === 'string' ? document.createTextNode(kid) : kid); }
    return e;
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
  function tag(kind, text) { return el('span', { class: 'tag ' + kind, text: text }); }
  var toastTimer = 0;
  function toast(msg) { var t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.hidden = true; }, 3200); }
  var busyTimer = 0;
  function busy(on, text) { clearTimeout(busyTimer); if (on) { busyTimer = setTimeout(function () { $('busyText').textContent = text || '読み込み中…'; $('busy').hidden = false; }, 300); } else $('busy').hidden = true; }
  function rid() { var a = new Uint8Array(8); crypto.getRandomValues(a); return 'req-' + Date.now().toString(36) + '-' + Array.prototype.map.call(a, function (b) { return (b < 16 ? '0' : '') + b.toString(16); }).join(''); }
  function fmtNum(v) { if (typeof v !== 'number' || !isFinite(v)) return '—'; var s = Math.round(Math.abs(v)).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ','); return (v < 0 ? '−' : '') + s; }
  function fmtVal(v) { if (typeof v !== 'number') return v === null || v === undefined ? '空' : String(v); return Number.isInteger(v) ? fmtNum(v) : String(v); }
  function fmtPct(v) { return typeof v === 'number' && isFinite(v) ? Math.abs(v).toFixed(1) + '%' : '—'; }
  function b64ToBytes(b64) { var bin = atob(b64); var u = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
  function bytesToB64(u8) { var s = ''; for (var i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
  function isPO() { return state.principal && state.principal.role === 'PO'; }
  function pad2(n) { return K.pad2(n); }
  function ymAdd(ym, n) { var y = Number(ym.slice(0, 4)), m = Number(ym.slice(4, 6)) + n; while (m > 12) { m -= 12; y++; } while (m < 1) { m += 12; y--; } return y + pad2(m); }
  function mLabel(ym) { return Number(String(ym).slice(4, 6)) + '月'; }
  function periodOfYm(ym) { return K.periodOf({ y: Number(ym.slice(0, 4)), m: Number(ym.slice(4, 6)) }); }
  function labelOfKey(k) { var p = k.split('|'); return G.slotLabel({ gen: p[0], kind: p[1], area: p[2], from: p[3], to: p[4] }); }
  function shortDate(s) { var m = /^(\d{4})\/(\d{1,2})\/(\d{1,2})/.exec(String(s || '')); return m ? Number(m[2]) + '/' + Number(m[3]) : ''; }

  // ---------- 窓口 ----------
  async function callGAS(action, data, requestId) {
    if (!C.gasUrl) throw new Error('窓口のアドレスが設定されていません（公開の準備の前）。');
    var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var slow = setTimeout(function () { $('busyText').textContent = '時間がかかっています（通信を確かめています）…'; }, 8000);
    var stop = setTimeout(function () { if (ctl) ctl.abort(); }, 30000);
    try {
      var res = await fetch(C.gasUrl, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action: action, data: data || {}, session: state.session, requestId: requestId || '' }), signal: ctl ? ctl.signal : undefined, credentials: 'omit', cache: 'no-store' });
      var j = await res.json();
      if (!j.ok) { var e = new Error(j.message || '処理を完了できませんでした。'); e.code = j.code; throw e; }
      return j.data;
    } catch (err) {
      if (err && err.name === 'AbortError') { var e2 = new Error('窓口の返事が30秒ありませんでした。少し待ってから、もう一度お試しください。'); e2.code = 'TIMEOUT'; throw e2; }
      if (err && err.code === 'SESSION') { forgetSession(); showLogin('ログインの期限が切れました。もう一度ログインしてください。（入れたファイルの一覧は、この画面に残っています）'); }
      throw err;
    } finally { clearTimeout(slow); clearTimeout(stop); }
  }

  // ---------- ログイン ----------
  function saveSession(s) { try { localStorage.setItem(SESSION_KEY, JSON.stringify(s)); } catch (_) { /* 覚えられない端末では、開いている間だけ */ } }
  function loadSession() { try { var s = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); return s && s.token && s.exp > Date.now() + 60000 ? s : null; } catch (_) { return null; } }
  function forgetSession() { state.session = ''; try { localStorage.removeItem(SESSION_KEY); } catch (_) { /* 無くてよい */ } }
  function showLogin(msg) {
    $('loginBox').hidden = false;
    $('loginErr').textContent = msg || '';
    var box = $('accounts'); clear(box);
    if (C.dev && Array.isArray(C.devAccounts)) {
      box.appendChild(el('p', { text: '確かめ用（作り物のアカウント）:' }));
      C.devAccounts.forEach(function (a) { box.appendChild(el('button', { type: 'button', class: 'btn', 'data-token': a.token, text: a.label, on: { click: function () { startSession(a.token); } } })); });
    } else box.appendChild(el('button', { type: 'button', class: 'btn main', id: 'googleLogin', text: 'Google でログイン', on: { click: googleLogin } }));
  }
  async function startSession(accessToken) {
    $('loginErr').textContent = '';
    busy(true, 'ログインしています…');
    try {
      var d = await callGAS('startSession', { accessToken: accessToken, withWorkspace: true });
      state.session = d.session;
      saveSession({ token: d.session, exp: d.expiresAt, principal: d.principal });
      await afterLogin(d.principal, d.workspace);
    } catch (e) { $('loginErr').textContent = e.message; }
    finally { busy(false); }
  }
  var clientId = '';
  async function googleLogin() {
    try {
      if (!clientId) { var b = await callGAS('bootstrap', {}); clientId = b.clientId; }
      if (!clientId) throw new Error('ログインの設定（Client ID）が窓口にありません。');
      var mode = L.chooseMode({ ua: navigator.userAgent, standalone: matchMedia('(display-mode: standalone)').matches || navigator.standalone === true, redirectUri: C.oauthRedirectUri, origin: location.origin, hasUnsaved: state.files.length > 0 });
      if (mode.mode === 'redirect') { var st = L.randomState(crypto); L.rememberState(localStorage, st, Date.now()); location.assign(L.buildRedirectUrl(clientId, C.oauthRedirectUri, st)); return; }
      await loadGis();
      var tc = google.accounts.oauth2.initTokenClient({ client_id: clientId, scope: 'openid email profile', prompt: 'select_account', callback: function (r) { if (r && r.access_token) startSession(r.access_token); else $('loginErr').textContent = 'ログインできませんでした。'; }, error_callback: function (er) { $('loginErr').textContent = er && er.type === 'popup_failed_to_open' ? 'ログインの窓が開けませんでした。ブラウザの「ポップアップを止める」を外してから、もう一度押してください。' : 'ログインを止めました。'; } });
      tc.requestAccessToken();
    } catch (e) { $('loginErr').textContent = e.message; }
  }
  function loadGis() { return new Promise(function (ok, ng) { if (window.google && google.accounts && google.accounts.oauth2) return ok(); var s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.onload = function () { ok(); }; s.onerror = function () { ng(new Error('Google のログインの部品を読めませんでした。通信を確かめてください。')); }; document.head.appendChild(s); }); }
  async function afterLogin(principal, ws) {
    state.principal = principal;
    $('loginBox').hidden = true;
    $('who').textContent = principal.email + '（' + principal.roleLabel + '）';
    $('who2').textContent = $('who').textContent;
    $('logout').hidden = false;
    document.querySelectorAll('.po-only').forEach(function (n) { n.hidden = !isPO(); });
    $('templates').hidden = !isPO(); $('log').hidden = !isPO(); $('undo').hidden = !isPO();
    if (ws) setWorkspace(ws);
    await refresh();
    if (isPO()) loadLog();
    // 確かめ用（手元の確認用サーバーだけ）: ?demo=48 / ?demo=all / ?demo=stop で作り物を自動で入れる
    var dm = C.dev && /[?&]demo=(48|all|stop)\b/.exec(location.search);
    if (dm && !state.files.length) { if (dm[1] === 'stop') { await devAdd('first'); await devAdd('months'); await devAdd('stop'); } else { await devAdd('first'); if (dm[1] === 'all') await devAdd('months'); } }
  }
  function setWorkspace(ws) {
    state.templates = new Map();
    (ws.templates || []).forEach(function (t) { if (K.PRODUCTS[t.product] && typeof t.b64 === 'string') state.templates.set(t.product, { bytes: b64ToBytes(t.b64), meta: t.meta || {} }); });
    state.targets = ws.targets && Array.isArray(ws.targets.areas) && ws.targets.first ? ws.targets : null;
    if (ws.slots) setSlots(ws.slots);
  }
  function setSlots(s) {
    state.slots = { list: Array.isArray(s.list) ? s.list : [], data: s.data && typeof s.data === 'object' ? s.data : {} };
    var opts = monthOptions();
    if (!state.monthPicked || opts.indexOf(state.month) < 0) state.month = defaultMonth(opts); // 自分で選んでいなければ、そろっている新しい月へ
  }
  async function resume() {
    if (C.dev === false && location.hash && /access_token|error/.test(location.hash)) {
      var got = L.consumeRedirect(location.hash, localStorage, Date.now());
      history.replaceState(null, '', location.pathname + location.search);
      if (got && got.accessToken) return startSession(got.accessToken);
      if (got && got.error) return showLogin('ログインできませんでした（' + got.error + '）。もう一度お試しください。');
    }
    var s = loadSession();
    if (!s) return showLogin();
    state.session = s.token;
    busy(true, '読み込み中…');
    try { var ws = await callGAS('getWorkspace', {}); await afterLogin(s.principal, ws); }
    catch (e) { if (e.code !== 'SESSION') showLogin(e.message); }
    finally { busy(false); }
  }
  async function logout() { try { await callGAS('endSession', {}); } catch (_) { /* 札を捨てるだけでよい */ } forgetSession(); location.reload(); }
  $('logout').addEventListener('click', logout);
  $('logout2').addEventListener('click', logout);

  // ---------- 年度・月・要る置き場 ----------
  /** 年度（4月の年）: 入っている置き場から。無ければ、きょうの年度 */
  function fyOf() {
    var l = state.slots.list.filter(function (x) { return /^\d{6}$/.test(x.from); });
    if (l.length) return Number(l.map(function (x) { return x.from; }).sort()[0].slice(0, 4));
    var d = new Date(); return K.fiscalYear(d.getFullYear(), d.getMonth() + 1);
  }
  function firstToYm() { return String(fyOf()) + state.targets.first.to; }
  /** きょうまでに終わった月（YYYYMM） */
  function lastClosedYm() { var d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return d.getFullYear() + pad2(d.getMonth() + 1); }
  /** ①（新分類）の置き場で、いちばん新しい月 */
  function lastStoredYm() {
    var m = ''; state.slots.list.forEach(function (x) { if (x.gen === 'new' && x.to > m) m = x.to; });
    return m;
  }
  /** 作る月・新旧の★（2つの本）に要る置き場の鍵（gen を省くと、上の帯で選んでいる方） */
  function neededFor(ym, gen) { return ym && state.targets ? ST.neededSlots(state.targets, periodOfYm(ym), gen || state.gen) : []; }
  function readyFor(ym, gen) { var n = neededFor(ym, gen); return n.length > 0 && n.every(function (k) { return state.slots.data[k]; }); }
  /** 作る月に選べる月（はじめの累計の終わりの月から、入っている新しい月まで） */
  function monthOptions() {
    if (!state.targets) return [];
    var from = firstToYm(), to = lastStoredYm(); if (!to || to < from) to = from;
    var out = []; for (var ym = from; ym <= to; ym = ymAdd(ym, 1)) out.push(ym);
    return out;
  }
  function defaultMonth(opts) { for (var i = opts.length - 1; i >= 0; i--) if (readyFor(opts[i])) return opts[i]; return opts[opts.length - 1] || ''; }

  // ---------- 入れる ----------
  $('pick').addEventListener('click', function (e) { e.stopPropagation(); $('file').click(); });
  $('file').addEventListener('change', function () { addFiles(Array.prototype.slice.call(this.files)); this.value = ''; });
  var drop = $('drop');
  drop.addEventListener('click', function (e) { if (e.target === drop) $('file').click(); });
  drop.addEventListener('keydown', function (e) { if ((e.key === 'Enter' || e.key === ' ') && e.target === drop) { e.preventDefault(); $('file').click(); } });
  ['dragenter', 'dragover'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('over'); }); });
  ['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('over'); }); });
  drop.addEventListener('drop', function (e) { var fl = e.dataTransfer && e.dataTransfer.files; if (fl && fl.length) addFiles(Array.prototype.slice.call(fl)); });
  document.addEventListener('dragover', function (e) { e.preventDefault(); });
  document.addEventListener('drop', function (e) { e.preventDefault(); });
  $('clear').addEventListener('click', function () { state.files = []; renderFiles(); });

  async function addFiles(list) {
    if (!state.principal) return showLogin('先にログインしてください。');
    if (!state.targets) { toast('窓口から作る物の条件が届いていません。読み込み直してください。'); return; }
    var t0 = performance.now(); var same = 0; var entries = [];
    list.forEach(function (f) {
      if (!/\.xlsx$/i.test(f.name || '')) { state.files.unshift({ id: ++state.seq, name: f.name, kind: 'ng', result: '✕ 使えない', text: 'Excel（.xlsx）ではありません。' }); return; }
      if ((f.size || 0) > 20 * 1024 * 1024) { state.files.unshift({ id: ++state.seq, name: f.name, kind: 'ng', result: '✕ 使えない', text: '大きすぎます（20MB まで）。書き出しは数十KB ほどです。' }); return; }
      var key = f.name + '|' + (f.size || (f.u8 instanceof Uint8Array ? f.u8.length : 0) || 0); // 作り物（確かめ用）は u8 に中身。File の bytes は関数（Blob.prototype.bytes）なので中身と取り違えない
      if (state.files.some(function (x) { return x.key === key && x.kind !== 'ng'; })) { same++; return; }
      var e = { id: ++state.seq, key: key, name: f.name, kind: 'reading', file: f };
      state.files.unshift(e); entries.push(e);
    });
    if (same) toast('同じファイルが ' + same + ' つ、すでに一覧にあります（入れ直さない）');
    renderFiles();
    var a = performance.now();
    for (var i = 0; i < entries.length; i++) {
      var e = entries[i];
      $('intakeMsg').textContent = '読んで確かめています… ' + (i + 1) + ' / ' + entries.length;
      try {
        var bytes = null; try { bytes = e.file.u8 instanceof Uint8Array ? e.file.u8 : new Uint8Array(await e.file.arrayBuffer()); } catch (_) { bytes = null; }
        var miss = R.receivedWhole(bytes, e.file.size); // 0 バイト・大きさと違う・xlsx の終わりの印が無い＝受け取れていない（壊れているとは言い切らない）
        if (miss) { e.kind = 'ng'; e.result = '✕ 受け取れない'; e.text = miss; e.file = null; continue; }
        var exp = await R.readExport(bytes, e.name);
        var g = G.inspectSlot(exp, state.targets);
        e.g = g; e.label = g.label; e.slot = g.slot; e.outputAt = exp.outputAt || '';
        if (g.ok) { e.kind = 'slot'; e.exp = exp; }
        else { e.kind = 'ng'; e.result = '✕ 入れない'; e.ngChecks = g.checks.filter(function (c) { return c.state === 'ng'; }); }
      } catch (err) { e.kind = 'ng'; e.result = '✕ 使えない'; e.text = err.userMessage || '読めませんでした（' + String(err && err.message || err).slice(0, 80) + '）'; }
      e.file = null;
    }
    var readMs = performance.now() - a;
    var b = performance.now();
    await sendSlots(entries.filter(function (x) { return x.kind === 'slot'; }), false);
    var sendMs = performance.now() - b;
    await refresh();
    var nIn = entries.filter(function (x) { return x.kind === 'done' && (x.result === '入れた' || x.result === '入れ替えた'); }).length;
    if (nIn || !state.perf) state.perf = { files: entries.length, slots: nIn, readMs: readMs, sendMs: sendMs, buildMs: state.outputs && state.outputs.ms || 0, totalMs: performance.now() - t0 };
    renderSpeed();
    $('intakeMsg').textContent = entries.length ? entries.length + ' ファイル（読む・確かめ ' + (readMs / 1000).toFixed(2) + ' 秒・窓口へ ' + (sendMs / 1000).toFixed(2) + ' 秒・本を作る ' + ((state.perf.buildMs || 0) / 1000).toFixed(2) + ' 秒）' : '';
    window.__yakuinPerf = state.perf; // 速さを測る道具が読む
  }
  function sameRows(a, b) { return JSON.stringify(a.rows) === JSON.stringify(b.rows); }
  /** 入っている数と、入れ替えた数の違い（行ごと・列ごと） */
  function diffSlot(a, b) {
    var fields = b.fields || ST.FIELDS, ka = {}, kb = {};
    a.rows.forEach(function (r) { ka[r.g2 + ' ' + r.g3] = r.v; });
    b.rows.forEach(function (r) { kb[r.g2 + ' ' + r.g3] = r.v; });
    var cells = [], added = [], removed = [];
    Object.keys(kb).forEach(function (k) {
      if (!ka[k]) { added.push(k.trim()); return; }
      fields.forEach(function (f, i) { var x = ka[k][i], y = kb[k][i]; var same = (x === null || x === undefined) ? (y === null || y === undefined) : (typeof y === 'number' && Math.abs(x - y) < 1e-9); if (!same) cells.push({ label: k.trim(), field: f, old: x, now: y }); });
    });
    Object.keys(ka).forEach(function (k) { if (!kb[k]) removed.push(k.trim()); });
    return { cells: cells, added: added, removed: removed };
  }
  /** 確かめに通った書き出しを窓口へ（80本ずつ・1回の往復でまとめて）。同じ中身は送らない・古い物は聞く（force＝聞いて「入れ替える」と言われた物） */
  async function sendSlots(list, force) {
    var byKey = {};
    list.forEach(function (e) { var b = byKey[e.slot.key]; if (!b || G.outputDate(e.outputAt) > G.outputDate(b.outputAt)) byKey[e.slot.key] = e; });
    list.forEach(function (e) { if (byKey[e.slot.key] !== e) { e.kind = 'skip'; e.result = '使わない'; e.text = '同じ置き場の別の書き出し（出力日時の新しい「' + byKey[e.slot.key].name + '」を使う）'; } });
    var send = [];
    Object.keys(byKey).forEach(function (k) {
      var e = byKey[k]; var payload = ST.toSlot(e.exp, e.slot); var cur = state.slots.data[k];
      e.before = cur || null; e.payload = payload;
      if (cur && cur.outputAt === payload.outputAt && sameRows(cur, payload)) { e.kind = 'done'; e.result = '同じ'; e.text = '同じ中身が入っています（入れ直さない）。'; return; }
      if (cur && !force && G.outputDate(payload.outputAt) < G.outputDate(cur.outputAt)) { e.kind = 'older'; e.result = '古い'; e.text = '入っている物（出力日時 ' + cur.outputAt + '）より古い書き出しです（この書き出し ' + payload.outputAt + '）。入れ替えますか？'; return; }
      e.kind = 'sending'; e.result = '入れています…'; send.push(e);
    });
    renderFiles();
    for (var i = 0; i < send.length; i += PUT_MAX) {
      var part = send.slice(i, i + PUT_MAX);
      try {
        var d = await callGAS('putSlots', { items: part.map(function (e) { return Object.assign({}, e.payload, { force: force === true }); }) }, rid());
        if (d.slots) setSlots(d.slots);
        var byRes = {}; (d.results || []).forEach(function (r) { byRes[r.key] = r; });
        part.forEach(function (e) {
          var r = byRes[e.slot.key];
          if (!r && d.duplicate) { e.kind = 'done'; e.result = '入れた'; e.text = '入れました（同じ操作が先に届いていました）。'; return; }
          if (!r) { e.kind = 'ng'; e.result = '✕ 窓口で止まった'; e.text = '窓口から返事がありませんでした。もう一度入れてください。'; return; }
          if (r.status === 'added') { e.kind = 'done'; e.result = '入れた'; e.text = '入れました（出力日時 ' + e.payload.outputAt + '）。'; }
          else if (r.status === 'replaced') {
            var df = e.before ? diffSlot(e.before, e.payload) : { cells: [], added: [], removed: [] }; e.diff = df; e.kind = 'done'; e.result = '入れ替えた';
            e.text = '入れ替えました（出力日時 ' + r.oldOutputAt + ' → ' + e.payload.outputAt + '）。変わった所: ' + (df.cells.length + df.added.length + df.removed.length ? df.cells.length + ' セル' + (df.added.length ? '・増えた行 ' + df.added.join('・') : '') + (df.removed.length ? '・無くなった行 ' + df.removed.join('・') : '') : 'なし（数は同じ）') + '。';
          }
          else if (r.status === 'same') { e.kind = 'done'; e.result = '同じ'; e.text = r.message || '同じ中身が入っています。'; }
          else if (r.status === 'older') { e.kind = 'older'; e.result = '古い'; e.text = '入っている物（出力日時 ' + r.oldOutputAt + '）より古い書き出しです。入れ替えますか？'; }
          else { e.kind = 'ng'; e.result = '✕ 窓口で止まった'; e.text = r.message || '入れられませんでした。'; }
        });
      } catch (err) { part.forEach(function (e) { e.kind = 'ng'; e.result = '✕ 送れなかった'; e.text = err.message; }); }
    }
    if (send.length && isPO()) loadLog(); // 記録は裏で読み直す（待たない）
  }

  // ---------- 作る ----------
  //   作る月が決まると、上の帯で選んでいる分類の2つの本を先に作って描き、もう一方の分類は描いたあとに裏で作る（切り替えを待たせない）。
  var built = new Map(); // 作った本（作る月×新旧・直近8つ・この画面の中だけ）
  var making = new Map(); // いま作っている途中の物（同じ物を2回作らない）
  function buildKeyOf(ym, gen) {
    if (!ym || !state.targets) return '';
    return ym + '|' + gen + '|' + neededFor(ym, gen).map(function (k) { var d = state.slots.data[k]; return k + '@' + (d ? d.outputAt : ''); }).join(',') + '|' + K.PRODUCT_ORDER.map(function (p) { var t = state.templates.get(p); return t ? p + t.meta.at : ''; }).join(',');
  }
  /** 作る月・新旧の2つの本（前に作った物は作り直さない。鍵に出力日時とひな形の日時が入る） */
  function buildGen(ym, gen) {
    var key = buildKeyOf(ym, gen);
    if (!key) return Promise.resolve(null);
    if (built.has(key)) return Promise.resolve(built.get(key));
    if (making.has(key)) return making.get(key);
    if (!K.PRODUCT_ORDER.every(function (p) { return state.templates.has(p); })) return Promise.resolve({ ok: false, gen: gen, stop: 'ひな形がありません（管理者に ④ で入れてもらってください）。' });
    var p = (async function () {
      var t0 = performance.now(), out;
      try {
        var tpls = {}; K.PRODUCT_ORDER.forEach(function (p2) { tpls[p2] = state.templates.get(p2).bytes; });
        out = await ST.makeBooks({ targets: state.targets, stored: state.slots.data, period: periodOfYm(ym), gen: gen, templates: tpls, compress: false, keepViews: true }); // 縮めるのは保存のときだけ・表に描く中身も残す
        out.ms = performance.now() - t0;
      } catch (err) { out = { ok: false, gen: gen, stop: err.userMessage || '作れませんでした（' + String(err && err.message || err).slice(0, 100) + '）' }; }
      if (out.ok) { built.set(key, out); if (built.size > 8) built.delete(built.keys().next().value); }
      making.delete(key);
      return out;
    })();
    making.set(key, p);
    return p;
  }
  /** いまの作る月・新旧の本（作ってあれば、すぐ返す） */
  function outputsOf(gen) { var k = buildKeyOf(state.month, gen); return k && built.has(k) ? built.get(k) : null; }
  async function refresh() {
    var key = buildKeyOf(state.month, state.gen);
    if (key !== state.buildKey) {
      state.buildKey = key; state.outputs = null;
      if (built.has(key)) state.outputs = built.get(key);
      else if (key) {
        state.building = true; renderAll();
        var out = await buildGen(state.month, state.gen);
        if (state.buildKey !== key) return; // 待っている間に、月か分類を選び直した（新しい方の refresh が描く）
        state.outputs = out; state.building = false;
      }
    }
    renderAll();
    buildOther();
  }
  var otherTimer = 0;
  /** もう一方の分類の本を、描いたあとに裏で作る（③ の保存の札と、新旧の切り替えを待たせない） */
  function buildOther() {
    clearTimeout(otherTimer);
    var ym = state.month, gen = state.gen === 'new' ? 'old' : 'new';
    if (!ym || outputsOf(gen)) return;
    otherTimer = setTimeout(function () { buildGen(ym, gen).then(function () { if (state.month === ym) { renderSaves(); updateCounts(); } }); }, 120);
  }
  function setGen(gen) {
    gen = gen === 'old' ? 'old' : 'new';
    if (gen === state.gen) return;
    state.gen = gen; state.openCell = '';
    try { localStorage.setItem(GEN_KEY, gen); } catch (_) { /* 覚えられない端末では、開いている間だけ */ }
    syncGen();
    refresh();
  }
  function syncGen() { ['genNew', 'genOld'].forEach(function (id) { var b = $(id); b.setAttribute('aria-pressed', b.getAttribute('data-gen') === state.gen ? 'true' : 'false'); }); }
  $('genNew').addEventListener('click', function () { setGen('new'); });
  $('genOld').addEventListener('click', function () { setGen('old'); });

  // ---------- 描く ----------
  function renderAll() { syncGen(); renderMonth(); renderFiles(); renderSlots(); renderOutputs(); renderTemplates(); renderUndo(); renderSum(); updateCounts(); requestAnimationFrame(floatHeaders.refresh); }
  /** 最初の画面の結論（作る月・選んでいる分類・要る書き出しがそろっているか・2つの本ができたか）と、その先へ行く札 */
  function renderSum() {
    var bar = $('sumBar'); clear(bar);
    if (!state.targets || !state.principal) { bar.hidden = true; return; }
    if (!state.month) { bar.appendChild(el('span', { text: 'まだ書き出しが入っていません。まず 4〜' + Number(state.targets.first.to) + '月の累計を ① に入れます。' })); bar.hidden = false; return; }
    var need = neededFor(state.month), have = need.filter(function (k) { return state.slots.data[k]; }).length, ok = state.outputs && state.outputs.ok;
    bar.appendChild(el('span', { class: 'mon' }, el('span', { class: 'sk', text: '作る月' }), el('strong', { text: periodOfYm(state.month).range + '月の累計' }), el('strong', { class: 'gn', text: GEN_NAME[state.gen] })));
    bar.appendChild(el('span', { class: 'sep', 'aria-hidden': 'true', text: '→' }));
    bar.appendChild(tag(have === need.length ? 'ok' : 'ng', (have === need.length ? '✓ ' : '✕ ') + '要る書き出し ' + have + '/' + need.length));
    bar.appendChild(el('span', { class: 'sep', 'aria-hidden': 'true', text: '→' }));
    bar.appendChild(tag(ok ? 'ok' : (state.building ? 'gray' : 'ng'), state.building ? '作っています…' : ok ? '✓ 2つの本ができた' : '✕ まだ作れない'));
    bar.appendChild(el('button', { type: 'button', class: 'btn sm' + (ok ? ' main' : ''), text: ok ? '③ 保存へ' : '② 足りない物を見る', on: { click: function () { jumpTo(ok ? 'outputs' : 'slots'); } } }));
    bar.hidden = false;
  }
  function renderMonth() {
    var sel = $('month'); clear(sel);
    var opts = monthOptions();
    if (!opts.length) sel.appendChild(el('option', { value: '', text: '（書き出しを入れると出ます）' }));
    opts.slice().reverse().forEach(function (ym) { sel.appendChild(el('option', { value: ym, text: mLabel(ym) + '（4-' + Number(ym.slice(4)) + '月）' + (readyFor(ym) ? '' : '・足りない'), selected: ym === state.month })); }); // 「足りない」は、選んでいる分類で
    sel.disabled = opts.length < 2;
    var p = state.month ? periodOfYm(state.month) : null;
    $('outMonth').textContent = p ? p.range + '月の累計（' + mLabel(state.month) + 'まで）' : '';
  }
  $('month').addEventListener('change', function () { state.month = this.value; state.monthPicked = true; state.openCell = ''; refresh(); });
  function checkList(checks) {
    var ul = el('ul', { class: 'checks' });
    checks.forEach(function (c) {
      var mark = c.state === 'ok' ? '✓' : (c.state === 'ng' ? '✕' : '－');
      ul.appendChild(el('li', { class: c.state }, el('span', { class: 'mk', 'aria-hidden': 'true', text: mark }), el('span', { class: 'nm', text: c.name }), el('span', { class: 'tx', text: c.text })));
    });
    return ul;
  }
  var RESULT_TAG = { '入れた': 'ok', '入れ替えた': 'ok', '同じ': 'gray', '古い': 'warn', '使わない': 'gray', '入れています…': 'gray', 'やめた': 'gray' };
  function renderFiles() {
    var tb = $('tFiles').tBodies[0]; clear(tb);
    state.files.forEach(function (e) {
      var body = el('td', { class: 'wrap' });
      if (e.kind === 'reading') body.appendChild(el('span', null, el('span', { class: 'spin', 'aria-hidden': 'true' }), '読んでいます…'));
      if (e.kind === 'sending') body.appendChild(el('span', null, el('span', { class: 'spin', 'aria-hidden': 'true' }), '窓口に入れています…'));
      if (e.text) body.appendChild(el('div', { text: e.text }));
      if (e.g && e.g.use === 'later' && e.kind === 'done') body.appendChild(el('div', { class: 'sub', text: 'いまの★（①新分類）には使いません。あとで作る②のために入れておきます。' }));
      if (e.ngChecks) { var box = el('div', { class: 'ngbox' }, el('div', { class: 'k', text: '違う所' })); e.ngChecks.forEach(function (c) { box.appendChild(el('p', null, el('strong', { text: c.name + ': ' }), c.text)); }); body.appendChild(box); }
      if (e.g) body.appendChild(el('details', null, el('summary', { text: '確かめ（' + e.g.checks.filter(function (c) { return c.state === 'ok'; }).length + '/' + e.g.checks.length + ' ✓）' }), checkList(e.g.checks)));
      if (e.diff && e.diff.cells.length) { var dl = el('ul', { class: 'difflist' }); e.diff.cells.slice(0, 12).forEach(function (c) { dl.appendChild(el('li', { text: c.label + '・' + c.field + ': ' + fmtVal(c.old) + ' → ' + fmtVal(c.now) })); }); if (e.diff.cells.length > 12) dl.appendChild(el('li', { text: 'ほか ' + (e.diff.cells.length - 12) + ' セル' })); body.appendChild(el('details', { open: true }, el('summary', { text: '変わった所（' + e.diff.cells.length + ' セル）' }), dl)); }
      if (e.kind === 'older') body.appendChild(el('div', { class: 'act' },
        el('button', { type: 'button', class: 'btn sm main', text: '入れ替える', 'aria-label': e.name + ' で入れ替える', on: { click: async function () { this.disabled = true; e.kind = 'slot'; await sendSlots([e], true); await refresh(); } } }),
        el('button', { type: 'button', class: 'btn sm', text: 'やめる', on: { click: function () { e.kind = 'done'; e.result = 'やめた'; e.text = '入れ替えませんでした（入っている物のまま）。'; renderFiles(); } } })));
      var t = e.result || '';
      var where = e.label ? el('td', { text: e.label }) : el('td', { class: 'dim', text: e.kind === 'reading' ? '' : '見分けられない' });
      tb.appendChild(el('tr', { class: e.kind === 'ng' ? 'ng' : (e.kind === 'older' ? 'warnrow' : '') }, el('td', { class: 'fname', text: e.name }), where, el('td', null, t ? tag(e.kind === 'ng' ? 'ng' : (RESULT_TAG[t] || 'gray'), t) : ''), body));
    });
    if (!state.files.length) tb.appendChild(el('tr', null, el('td', { class: 'empty', colspan: '4', text: 'まだ入れていません。上の「ファイルを選ぶ」か、ここへドラッグしてください。' })));
    $('clear').disabled = !state.files.length;
    updateCounts();
  }

  /**
   * ②の表の行（上の帯で選んでいる分類に要る物）:
   *   ①新分類: エリアごとに 部門別（と、惣菜の書き出しを使うエリアは惣菜）＝どの月も新GS
   *   ②旧分類: エリアごとに 部門別・ＳＭ外・惣菜＝はじめの累計は旧GS・9月からは新GS
   *   どちらも最後に足す店（旧GS・閉じた店）
   */
  function matrixRows(gen) {
    var t = state.targets, rows = [];
    t.areas.forEach(function (a) {
      rows.push({ kind: 'bumon', area: a.area, sub: '部門別', firstGen: gen, monthGen: 'new' });
      if (gen === 'old') rows.push({ kind: 'smgai', area: a.area, sub: 'ＳＭ外（9月から）', firstGen: '', monthGen: 'new' });
      if (a.souzaiStores) rows.push({ kind: 'souzai', area: a.area, sub: '惣菜', firstGen: gen, monthGen: 'new' });
    });
    (t.extra || []).forEach(function (e) { rows.push({ kind: 'bumon', area: e.area, sub: '部門別（' + S.GEN_LABEL[e.gen] + '・はじめは4〜' + Number(e.firstTo) + '月・' + (e.closed || '') + '）', firstGen: e.gen, monthGen: e.gen, extra: e }); });
    return rows;
  }
  /** ②の表の列: はじめの累計・9月から（作る月・入っている月・次に入れる月まで） */
  function matrixCols() {
    var first = firstToYm(), end = [state.month, lastStoredYm(), first].sort().pop();
    var next = ymAdd(end, 1); if (next <= lastClosedYm()) end = next;
    var cols = [{ first: true }]; for (var ym = ymAdd(first, 1); ym <= end; ym = ymAdd(ym, 1)) cols.push({ ym: ym });
    return cols;
  }
  /** 升の置き場の鍵（無い升＝''） */
  function cellKey(r, c) {
    var fy = String(fyOf());
    if (c.first) return r.firstGen ? [r.firstGen, r.kind, r.area, fy + '04', fy + (r.extra ? r.extra.firstTo : state.targets.first.to)].join('|') : '';
    if (r.extra && c.ym > fy + r.extra.firstTo) return '';
    return [r.monthGen, r.kind, r.area, c.ym, c.ym].join('|');
  }
  function renderSlots() {
    var th = $('tSlots').tHead, tb = $('tSlots').tBodies[0]; clear(th); clear(tb);
    var line = $('needLine'); clear(line);
    if (!state.targets) { tb.appendChild(el('tr', null, el('td', { class: 'empty', text: 'ログインすると出ます。' }))); return; }
    var fy = fyOf(), gen = state.gen;
    $('fyLabel').textContent = '令和' + K.reiwa(fy) + '年度（' + fy + '年4月〜' + (fy + 1) + '年3月）';
    var rows = matrixRows(gen), cols = matrixCols();
    var data = state.slots.data;
    // 頭の結論1行: 作る月・選んでいる分類に要る n 本がそろっているか
    var all = neededFor(state.month), need = {}; all.forEach(function (k) { need[k] = true; });
    if (state.month) {
      var miss = all.filter(function (k) { return !data[k]; });
      line.appendChild(tag(miss.length ? 'ng' : 'ok', (miss.length ? '✕ ' : '✓ ') + mLabel(state.month) + '・' + GEN_NAME[gen] + 'に要る ' + all.length + ' 本' + (miss.length ? 'のうち ' + miss.length + ' 本が足りない' : 'がそろっている')));
      if (miss.length) line.appendChild(el('span', { class: 'missnames', text: miss.slice(0, 6).map(labelOfKey).join('・') + (miss.length > 6 ? ' ほか ' + (miss.length - 6) + ' 本' : '') }));
    } else line.appendChild(el('span', { class: 'dim', text: '4〜' + Number(state.targets.first.to) + '月の累計から入れてください。' }));
    var hr = el('tr', null, el('th', { text: 'エリア・書き出し' }));
    cols.forEach(function (c) {
      var src = c.first ? S.GEN_LABEL[gen] : S.GEN_LABEL['new'];
      hr.appendChild(el('th', { class: 'c' + (c.ym === state.month ? ' cur' : '') }, el('span', { class: 'cm', text: c.first ? '4〜' + Number(state.targets.first.to) + '月の累計' : mLabel(c.ym) + (c.ym === state.month ? '（作る月）' : '') }), el('span', { class: 'cs', text: src })));
    });
    th.appendChild(hr);
    rows.forEach(function (r) {
      var tr = el('tr', null, el('td', { class: 'area' }, el('strong', { text: r.area }), el('span', { class: 'sub', text: r.sub })));
      var openKey = '';
      cols.forEach(function (c) {
        var k = cellKey(r, c), td = el('td', { class: 'c' + (c.ym === state.month ? ' cur' : '') }), d = k ? data[k] : null;
        if (d) {
          var open = state.openCell === k; if (open) openKey = k;
          td.appendChild(el('button', { type: 'button', class: 'cell have' + (open ? ' open' : ''), 'aria-expanded': open ? 'true' : 'false', 'aria-label': labelOfKey(k) + '（出力 ' + d.outputAt + '）', title: '押すと、出力日時と入れた人', on: { click: function () { state.openCell = state.openCell === k ? '' : k; renderSlots(); } } }, el('span', { class: 'mk', text: (open ? '▼ ' : '') + '✓' })));
        } else if (k && need[k]) td.appendChild(el('span', { class: 'cell miss', 'aria-label': labelOfKey(k) + '（足りない）', text: '✕' }));
        // 空の升: まだ要らない（作る月より先・選んでいる分類では使わない）
        tr.appendChild(td);
      });
      tb.appendChild(tr);
      if (openKey) tb.appendChild(detailRow(openKey, cols.length + 1));
    });
    $('copyReq').textContent = mLabel(nextMonthToAdd()) + 'の頼む文を写す';
    updateCounts();
  }
  /** ✓ を押した行のすぐ下に出す中身（出力日時・入れた人・行の数・管理者は消す） */
  function detailRow(k, span) {
    var x = state.slots.list.filter(function (y) { return y.key === k; })[0] || {};
    var box = el('div', { class: 'detail' },
      el('strong', { text: labelOfKey(k) }),
      el('span', { text: '出力日時 ' + (x.outputAt || '') }),
      el('span', { text: '入れた人 ' + (x.by || '') + '・' + (x.at || '') }),
      el('span', { text: '行 ' + (x.rows || '') }));
    if (isPO()) box.appendChild(el('button', { type: 'button', class: 'btn sm del', text: 'この書き出しを消す', on: { click: function () { deleteSlot(k, this); } } }));
    return el('tr', { class: 'detailrow' }, el('td', { colspan: String(span) }, box));
  }
  async function deleteSlot(key, btn) {
    if (!btn.dataset.sure) { var was = btn.textContent; btn.dataset.sure = '1'; btn.textContent = 'もう一度押すと消す'; setTimeout(function () { if (btn.isConnected) { delete btn.dataset.sure; btn.textContent = was; } }, 4000); return; }
    btn.disabled = true;
    try { var d = await callGAS('deleteSlot', { key: key }, rid()); setSlots(d.slots); state.openCell = ''; $('slotsMsg').textContent = labelOfKey(key) + 'を消しました（窓口には「消した」として残っています）。'; await refresh(); loadLog(); }
    catch (e) { $('slotsMsg').textContent = e.message; btn.disabled = false; }
  }
  /** 次に入れる月: ①の入っている新しい月の次（無ければ、はじめの累計の次の月） */
  function nextMonthToAdd() { var m = lastStoredYm(); var f = state.targets ? firstToYm() : ''; return ymAdd(m && m >= f ? m : f, 1); }
  $('copyReq').addEventListener('click', async function () {
    var nm = nextMonthToAdd();
    // ①新分類と②旧分類の両方に要る、その月の1か月分（新GS の部門別・惣菜・ＳＭ外と、足す店）
    var seen = {}, keys = [];
    GENS.forEach(function (g) { neededFor(nm, g).forEach(function (k) { var p = k.split('|'); if (p[3] === nm && p[4] === nm && !state.slots.data[k] && !seen[k]) { seen[k] = true; keys.push(k); } }); });
    if (!keys.length) { toast(mLabel(nm) + 'に要る書き出しは、もう入っています'); return; }
    var lines = G.requestLines(state.targets, keys);
    var text = ['役員資料（販売実績表）の' + mLabel(nm) + '分を作るため、GS の帳票の書き出しを ' + lines.length + ' 本お願いします。', '帳票: ' + state.targets.report + '（年月は ' + nm + ' の1か月分）。Excel に書き出してください。ファイルの名前は何でもかまいません。月が終わってから書き出してください。', ''];
    lines.forEach(function (l, i) { text.push((i + 1) + '. ' + l.label); text.push('   抽出条件: ' + l.cond); });
    try { await navigator.clipboard.writeText(text.join('\n')); toast(mLabel(nm) + 'の頼む文（' + lines.length + ' 本）を写しました'); }
    catch (_) { toast('写せませんでした（このブラウザでは写す仕組みが使えません）'); }
  });

  /** 手作業との比べ（1行）: 秒はこの画面で測った数 */
  function renderSpeed() {
    var sp = $('speedLine'); clear(sp);
    var outs = state.outputs;
    if (!outs || !outs.ok || state.building) { sp.hidden = true; return; }
    var fromDrop = state.perf && state.perf.slots > 0;
    var sec = ((fromDrop ? state.perf.totalMs : outs.ms) / 1000).toFixed(1);
    sec = sec === '0.0' ? '0.1 秒未満' : sec + ' 秒';
    sp.appendChild(el('span', { class: 'sl-k', text: '手作業' }));
    sp.appendChild(el('span', { text: 'のべ約3日（作っている方の目安・ほかの仕事と並行）' }));
    sp.appendChild(el('span', { class: 'sl-ar', 'aria-hidden': 'true', text: '→' }));
    sp.appendChild(el('span', { class: 'sl-k now', text: 'この画面' }));
    sp.appendChild(el('strong', { text: sec }));
    sp.appendChild(el('span', { class: 'sl-s', text: fromDrop ? '（入れてから2つの本ができるまで・いま測った数）' : '（覚えている書き出しから2つの本ができるまで・いま測った数）' }));
    sp.hidden = false;
  }
  var BOOK = { bumon: { product: 'bumon_c', label: '部門別' }, souzai: { product: 'souzai_c', label: '惣菜' } };
  var BOOKS = ['bumon', 'souzai'];
  function renderOutputs() { renderSpeed(); renderSaves(); renderNotes(); renderViewer(); }
  /** 保存の札: ①新分類・②旧分類 × 部門別・惣菜 の4つ（作ってある物だけ押せる・選んでいる分類の行に色） */
  function renderSaves() {
    var box = $('saveGrid'); clear(box);
    var ready = 0;
    if (!state.month || !state.targets) { box.hidden = true; $('saveAll').disabled = true; return; }
    box.hidden = false;
    box.appendChild(el('span', { class: 'sg-h' }));
    BOOKS.forEach(function (b) { box.appendChild(el('span', { class: 'sg-h', text: BOOK[b].label })); });
    GENS.forEach(function (g) {
      var cur = g === state.gen, outs = cur ? state.outputs : outputsOf(g);
      var making_ = cur ? state.building : (!outs && (making.has(buildKeyOf(state.month, g)) || readyFor(state.month, g)));
      box.appendChild(el('span', { class: 'sg-r' + (cur ? ' cur' : ''), text: GEN_NAME[g] }));
      BOOKS.forEach(function (b) {
        var cell = el('div', { class: 'sg-c' + (cur ? ' cur' : '') }), o = outs && outs.ok && outs.books[b];
        if (o) {
          ready++;
          cell.appendChild(el('button', { type: 'button', class: 'btn sm main', text: '保存', 'aria-label': o.fileName + ' を保存', on: { click: function () { saveBooks([{ gen: g, book: b }]); } } }));
          cell.appendChild(el('span', { class: 'fname', text: o.fileName }));
        } else if (making_) cell.appendChild(el('span', { class: 'dim' }, el('span', { class: 'spin', 'aria-hidden': 'true' }), '作っています…'));
        else {
          var miss = neededFor(state.month, g).filter(function (k) { return !state.slots.data[k]; }).length;
          cell.appendChild(el('span', { class: 'why', text: miss ? '✕ 書き出しが ' + miss + ' 本 足りない' : '✕ 作れない' + (cur ? '（下の理由）' : '') }));
          if (!cur) cell.appendChild(el('button', { type: 'button', class: 'btn sm', text: GEN_NAME[g] + 'の ② を見る', on: { click: function () { setGen(g); jumpTo('slots'); } } }));
        }
        box.appendChild(cell);
      });
    });
    $('saveAll').disabled = ready < 4;
    $('saveAll').title = ready < 4 ? '4つがそろうと押せます（1つずつは上の「保存」で）' : '';
  }
  /** 作れない理由（選んでいる分類）と、気を付ける所 */
  function renderNotes() {
    var box = $('outNotes'); clear(box);
    var outs = state.outputs;
    if (outs && outs.ok === false) {
      var sb = el('div', { class: 'stopbox' }, el('strong', { text: GEN_NAME[state.gen] + 'は作れません: ' }));
      if (outs.missing && outs.missing.length) {
        sb.appendChild(document.createTextNode(mLabel(state.month) + 'に要る書き出しが ' + outs.missing.length + ' 本 足りません。'));
        var ul = el('ul'); outs.missing.slice(0, 8).forEach(function (m) { ul.appendChild(el('li', { text: m })); }); if (outs.missing.length > 8) ul.appendChild(el('li', { text: 'ほか ' + (outs.missing.length - 8) + ' 本' })); sb.appendChild(ul);
      } else sb.appendChild(document.createTextNode(outs.stop || ''));
      sb.appendChild(el('div', null, el('button', { type: 'button', class: 'btn sm', text: '① へ（書き出しを入れる）', on: { click: function () { jumpTo('intake'); } } }), ' ', el('button', { type: 'button', class: 'btn sm', text: '② へ（入っている書き出し）', on: { click: function () { jumpTo('slots'); } } })));
      box.appendChild(sb);
    }
    if (outs && outs.ok) {
      var notes = (outs.notes || []).concat(outs.wide && outs.wide.length ? ['客数の候補が何人分もある行があります（' + outs.wide.slice(0, 3).join('・') + '）。買上点数の小数6けた目が GS と違うことがあります（表示は同じ）。'] : []);
      if (notes.length) { var ul2 = el('ul', { class: 'warnlist' }); notes.forEach(function (w) { ul2.appendChild(el('li', { text: '⚠ ' + w })); }); box.appendChild(notes.length > 3 ? el('details', { class: 'notes' }, el('summary', { text: '⚠ 気を付ける所 ' + notes.length + ' 件' }), ul2) : ul2); }
    }
  }
  // ---------- ③ の表: 作った本の中身を Excel と同じ見た目で（値・表示形式・字・塗り・罫線・結合・列の幅・行の高さ） ----------
  //   本は 部門別／惣菜 の切り替え、6 エリアはシートのタブ。見出しの行は写しで上に残り、分類２名・分類３名の列は横に送っても残る。
  var xlStyle = null, shownKey = '';
  function modelOf(o, i) { if (!o._models) o._models = {}; if (!o._models[i]) o._models[i] = V.sheetModel(o.views, i); return o._models[i]; }
  function renderViewer() {
    var outs = state.outputs, wrap = $('xlWrap'), bar = $('xlBar');
    var left = wrap.scrollLeft; // 横の位置（シートを替えても同じ列を見比べる）は、画面を書き換える前に読む（後で読むと、前の表の形を数え直す）
    if (!outs || !outs.ok || !outs.books || state.building) {
      bar.hidden = true; clear(wrap); shownKey = '';
      wrap.hidden = !state.building;
      if (state.building) wrap.appendChild(el('p', { class: 'empty' }, el('span', { class: 'spin', 'aria-hidden': 'true' }), GEN_NAME[state.gen] + 'の本を作っています…'));
      return;
    }
    var b = outs.books[state.view.book] ? state.view.book : 'bumon', o = outs.books[b];
    var i = Math.max(0, Math.min(state.view.sheet, o.sheets.length - 1));
    var bt = $('bookTabs'), st = $('sheetTabs'); clear(bt); clear(st);
    BOOKS.forEach(function (bk) { bt.appendChild(el('button', { type: 'button', class: 'tb', 'aria-pressed': bk === b ? 'true' : 'false', text: BOOK[bk].label, on: { click: function () { showSheet(bk, state.view.sheet); } } })); });
    o.sheets.forEach(function (s, j) { st.appendChild(el('button', { type: 'button', class: 'tb', 'aria-pressed': j === i ? 'true' : 'false', text: s.name, on: { click: function () { showSheet(b, j); } } })); });
    bar.hidden = false;
    var key = state.buildKey + '#' + b + '#' + i;
    if (key === shownKey && wrap.firstChild) return; // 同じ表を描き直さない
    shownKey = key;
    if (!o.views) { clear(wrap); wrap.hidden = false; wrap.appendChild(el('p', { class: 'empty', text: '表の中身がありません（作り直してください）。' })); return; }
    var model = modelOf(o, i);
    if (!xlStyle) { xlStyle = document.createElement('style'); document.head.appendChild(xlStyle); }
    var css = V.cssOf(model, 'xv');
    if (xlStyle.textContent !== css) xlStyle.textContent = css; // 同じ書式なら入れ直さない（入れ直すと画面ぜんたいの見た目を数え直す）
    clear(wrap); wrap.appendChild(V.toDom(model, 'xv')); wrap.hidden = false;
    if (left) wrap.scrollLeft = left;
    fitNums(wrap);
    window.__yakuinShown = { key: key, at: performance.now() }; // 速さを測る道具が読む
  }
  /** 列に入りきらない数は、Excel と同じく ### にする（切れた数を見せない・押さえると数が出る） */
  function fitNums(root) {
    var tds = root.querySelectorAll('td.n'), over = [];
    for (var k = 0; k < tds.length; k++) if (tds[k].scrollWidth > tds[k].clientWidth + 1) over.push(tds[k]);
    over.forEach(function (td) { td.title = td.textContent; td.textContent = new Array(Math.max(2, Math.floor(td.clientWidth / 8))).join('#'); });
  }
  function showSheet(b, i) { state.view = { book: b, sheet: i }; renderViewer(); floatHeaders.refresh(); }
  $('saveAll').addEventListener('click', function () { saveBooks(GENS.reduce(function (a, g) { return a.concat(BOOKS.map(function (b) { return { gen: g, book: b }; })); }, [])); });
  function download(bytes, name) {
    var url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    var a = el('a', { href: url, download: name }); document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }
  async function packed_(o) { if (!o.packed) o.packed = await X.recompress(o.bytes); return o.packed; }
  /** 保存（list＝[{ gen, book }]）: 縮めて1つずつ渡し、窓口に「作って保存した」を1回で記録する */
  async function saveBooks(list) {
    var ym = state.month, period = periodOfYm(ym), saved = [], items = [];
    for (var i = 0; i < list.length; i++) {
      var outs = await buildGen(ym, list[i].gen), o = outs && outs.ok && outs.books[list[i].book];
      if (!o) continue;
      var bytes = await packed_(o);
      (function (oo, bb, k) { setTimeout(function () { download(bb, oo.fileName); }, k * 450); })(o, bytes, saved.length);
      saved.push(o.fileName);
      items.push({ month: period.key, product: BOOK[list[i].book].product, area: o.sheets.map(function (s) { return s.name; }).join('・'), file: o.fileName, cells: o.sheets.reduce(function (a, s) { return a + (s.valueCells || 0); }, 0), check: '確かめ✓（' + GEN_NAME[list[i].gen] + '・' + o.sheets.length + ' シート・書き出し ' + neededFor(ym, list[i].gen).length + ' 本を足した）' });
    }
    if (!items.length) { $('outMsg').textContent = '保存できる本がありません。'; return; }
    callGAS('logBuild', { items: items }, rid()).then(function () { if (isPO()) loadLog(); }).catch(function (e) { toast('保存はできました。記録だけ残せませんでした（' + e.message + '）'); });
    $('outMsg').textContent = saved.join('・') + ' を保存しました。';
  }

  // ---------- ひな形・記録（管理者） ----------
  var pendingTpl = null;
  function renderTemplates() {
    var tb = $('tTpl').tBodies[0]; clear(tb);
    K.PRODUCT_ORDER.forEach(function (p) {
      var t = state.templates.get(p); var m = t ? t.meta : {};
      tb.appendChild(el('tr', { class: t ? '' : 'ng' }, el('td', { text: K.PRODUCTS[p].short }), el('td', { text: t ? (m.sampleName || '') : 'ひな形がありません' }), el('td', { text: m.sampleMonth || '' }), el('td', { class: 'num', text: m.valueCells ? String(m.valueCells) : '' }), el('td', { text: (m.by || '') + (m.at ? '・' + m.at : '') })));
    });
    $('cnt-templates').textContent = String(state.templates.size);
  }
  $('pickSample').addEventListener('click', function () { $('sampleFile').click(); });
  $('sampleFile').addEventListener('change', async function () { var f = this.files[0]; this.value = ''; if (f) checkSample(new Uint8Array(await f.arrayBuffer()), f.name); });
  async function checkSample(bytes, name) {
    var box = $('tplCheck'); clear(box); pendingTpl = null;
    $('tplMsg').textContent = '見本から作り直して比べています…';
    try {
      var t = await T.makeTemplate(bytes, name);
      var out = await B.buildOutput(t.bytes, await T.sampleTable(bytes));
      var r = await Cmp.compareBooks(bytes, out.bytes, { fixes: true });
      var diffs = r.valueDiffs + r.styleDiffs + r.sheetDiffs;
      var ok = diffs === 0;
      box.appendChild(el('div', { class: 'card ' + (ok ? 'ok' : 'ng') }, el('div', { class: 'k', text: K.PRODUCTS[t.meta.product].short + '・' + t.meta.area + '・' + t.meta.sampleMonth }), el('div', { class: 'v', text: ok ? '全セル一致' : '違い ' + diffs }), el('div', { class: 's', text: 'セル ' + r.cells + '（値・式・式の答え・書式・シートの設定）' })));
      var fx = Object.keys(r.fixedBy || {}).map(function (k) { return k + ' ' + r.fixedBy[k] + ' セル'; });
      if (fx.length) box.appendChild(el('p', { class: 'fixnote', text: '見本から直した所（違いに数えない）: ' + fx.join('・') }));
      if (t.meta.titleNote) box.appendChild(el('p', { class: 'warnlist', text: '⚠ ' + t.meta.titleNote }));
      if (ok) { pendingTpl = { product: t.meta.product, bytes: t.bytes, meta: t.meta }; box.appendChild(el('button', { type: 'button', class: 'btn main', id: 'replaceTpl', text: 'この見本でひな形を入れ替える', on: { click: replaceTemplate } })); }
      $('tplMsg').textContent = ok ? '見本と全部のセルが同じでした。入れ替えられます。' : '見本と同じに作り直せないので、入れ替えません。';
    } catch (e) { $('tplMsg').textContent = '見本として読めませんでした: ' + (e.userMessage || e.message); }
  }
  async function replaceTemplate() {
    if (!pendingTpl) return;
    var b = $('replaceTpl'); b.disabled = true;
    busy(true, 'ひな形を入れ替えています…');
    try {
      var d = await callGAS('replaceTemplate', { product: pendingTpl.product, b64: bytesToB64(pendingTpl.bytes), meta: pendingTpl.meta }, rid());
      state.templates.set(pendingTpl.product, { bytes: pendingTpl.bytes, meta: d.meta });
      pendingTpl = null; clear($('tplCheck')); state.buildKey = '';
      await refresh(); loadLog();
      $('tplMsg').textContent = 'ひな形を入れ替えました（前の版は窓口に残っています）。';
    } catch (e) { $('tplMsg').textContent = e.message; b.disabled = false; }
    finally { busy(false); }
  }
  async function loadLog() {
    if (!isPO()) return;
    $('logMsg').textContent = '読み込み中…';
    try {
      var d = await callGAS('getLog', {});
      var tb = $('tLog').tBodies[0]; clear(tb);
      d.rows.forEach(function (r) { tb.appendChild(el('tr', null, el('td', { text: r[0] }), el('td', { text: r[1] }), el('td', { text: r[2] }), el('td', { text: r[3] }), el('td', { text: r[4] }), el('td', { class: 'wrap', text: r[5] }), el('td', { class: 'wrap', text: r[6] }), el('td', { class: 'num', text: r[7] }), el('td', { text: r[8] }))); });
      if (!d.rows.length) tb.appendChild(el('tr', null, el('td', { class: 'empty', colspan: '9', text: 'まだ記録がありません。' })));
      $('logMsg').textContent = d.rows.length + ' 行（新しい順）';
      requestAnimationFrame(floatHeaders.refresh);
    } catch (e) { $('logMsg').textContent = e.message; }
  }
  $('loadLog').addEventListener('click', loadLog);
  function updateCounts() {
    $('cnt-intake').textContent = String(state.files.filter(function (e) { return e.kind === 'done' && (e.result === '入れた' || e.result === '入れ替えた'); }).length);
    var need = neededFor(state.month), have = need.filter(function (k) { return state.slots.data[k]; }).length;
    $('cnt-slots').textContent = need.length ? have + '/' + need.length : String(state.slots.list.length);
    $('cnt-outputs').textContent = String(GENS.reduce(function (a, g) { var o = g === state.gen ? state.outputs : outputsOf(g); return a + (o && o.ok ? Object.keys(o.books || {}).length : 0); }, 0)); // 4つの本のうち、できた数
    $('cnt-undo').textContent = String(isPO() ? state.slots.list.filter(function (x) { return x.ver; }).length : 0);
  }

  // ---------- ⑥ 入れた書き出しを戻す（管理者） ----------
  //   選んだ書き出しを「入れなかったこと」にする。窓口は、いまの版（ver）が同じときだけ戻す（二度押し・入れ替わった物は何もしない）。
  //   選び方はパソコンの一覧と同じ: 押す＝その1つだけ／Ctrl＋押す＝足す・外す／Shift＋押す＝範囲（スマホは押すたびに足す・外す）。
  /** ⑥ の並び: エリアは作る物の条件の順（足す店は最後）→ 部門別・ＳＭ外・惣菜 → 新GS・旧GS → はじめの累計・月 */
  function undoList() {
    if (!state.targets || !isPO()) return [];
    var areas = state.targets.areas.map(function (a) { return a.area; }), KIND = ['bumon', 'smgai', 'souzai'];
    function rank(x) { // エリア（作る物の条件の順・足す店は最後）→ 部門別・ＳＭ外・惣菜 → 新GS・旧GS
      var ai = areas.indexOf(x.area);
      return (ai < 0 ? 90 : ai) * 10 + Math.max(0, KIND.indexOf(x.kind)) * 2 + Math.max(0, GENS.indexOf(x.gen));
    }
    return state.slots.list.filter(function (x) { return x.ver; })
      .map(function (x) { return { x: x, r: rank(x), p: x.from + x.to }; })
      .sort(function (a, b) { return a.r - b.r || (a.p < b.p ? -1 : a.p > b.p ? 1 : 0); })
      .map(function (o) { return o.x; });
  }
  function periodName(x) { return x.from === x.to ? mLabel(x.to) : mLabel(x.from) + '〜' + mLabel(x.to) + 'の累計'; }
  var undoBusy = false, undoTimer = 0, undoChips = [], undoKeys = [], undoAnchor = '', lastPointer = 'mouse';
  document.addEventListener('pointerdown', function (e) { lastPointer = e.pointerType || 'mouse'; }, { capture: true, passive: true });
  function renderUndo() {
    var tb = $('tUndo').tBodies[0]; clear(tb);
    var box = $('undoPicks'); clear(box); undoChips = [];
    var list = undoList(), have = {};
    undoKeys = list.map(function (x) { have[x.key] = true; return x.key; });
    state.undoPick.forEach(function (k) { if (!have[k]) state.undoPick.delete(k); });
    // まとめて選ぶ（入っている期間だけ・押すと全部を選ぶ／もう一度で外す）
    var groups = {};
    list.forEach(function (x) { var p = x.from + '-' + x.to; (groups[p] = groups[p] || { name: periodName(x), keys: [] }).keys.push(x.key); });
    Object.keys(groups).sort().forEach(function (p) {
      var g = groups[p];
      g.btn = el('button', { type: 'button', class: 'chip', text: g.name + 'を全部（' + g.keys.length + '）', on: { click: function () { var all = g.keys.every(function (k) { return state.undoPick.has(k); }); g.keys.forEach(function (k) { if (all) state.undoPick.delete(k); else state.undoPick.add(k); }); syncUndo(); } } });
      undoChips.push(g); box.appendChild(g.btn);
    });
    if (list.length) {
      box.appendChild(el('button', { type: 'button', class: 'chip clear', id: 'undoClear', text: '選んだ物を外す', on: { click: function () { state.undoPick.clear(); syncUndo(); } } }));
      box.appendChild(el('span', { class: 'hint', text: '行を押して選ぶ（Ctrl＋押すで足す・外す／Shift＋押すで範囲）' }));
    }
    // 空になると作れなくなる月（その書き出しを要る月・旧GS の店の9月は、4〜9月−9月で作る 8月にも要る）
    var uses = {}; monthOptions().forEach(function (ym) { neededFor(ym).forEach(function (k) { (uses[k] = uses[k] || []).push(mLabel(ym)); }); });
    list.forEach(function (x) {
      tb.appendChild(el('tr', { class: 'pickrow', 'data-key': x.key, on: { click: function (ev) { pickUndo(x.key, ev); } } },
        el('td', null, el('button', { type: 'button', class: 'pick', 'aria-pressed': 'false' }, el('span', { class: 'pk', 'aria-hidden': 'true' }), el('span', { text: labelOfKey(x.key) }))),
        el('td', { text: x.outputAt }),
        el('td', null, x.back ? el('span', { text: '前の版に戻る（出力日時 ' + x.back + '）' }) : el('span', null, tag('warn', '空になる'), uses[x.key] ? el('span', { class: 'sub', text: uses[x.key].join('・') + 'の★が作れなくなる' }) : null)),
        el('td', { text: x.by }),
        el('td', { text: x.at })));
    });
    if (!list.length) tb.appendChild(el('tr', null, el('td', { class: 'empty', colspan: '5', text: state.targets ? '入っている書き出しはありません。' : 'ログインすると出ます。' })));
    syncUndo();
  }
  function pickUndo(key, ev) {
    if (undoBusy) return;
    if (ev.shiftKey && undoAnchor && undoKeys.indexOf(undoAnchor) >= 0) {
      var a = undoKeys.indexOf(undoAnchor), b = undoKeys.indexOf(key), lo = Math.min(a, b), hi = Math.max(a, b);
      if (!(ev.ctrlKey || ev.metaKey)) state.undoPick.clear();
      for (var i = lo; i <= hi; i++) state.undoPick.add(undoKeys[i]);
    } else if (ev.ctrlKey || ev.metaKey || lastPointer === 'touch' || lastPointer === 'pen') {
      if (state.undoPick.has(key)) state.undoPick.delete(key); else state.undoPick.add(key);
      undoAnchor = key;
    } else { state.undoPick.clear(); state.undoPick.add(key); undoAnchor = key; }
    if (ev.shiftKey && window.getSelection) { try { window.getSelection().removeAllRanges(); } catch (_) { /* 選んだ字が無ければよい */ } }
    syncUndo();
  }
  /** 選んだ物に合わせて、行の色・まとめての札・押す所の字を直す（表は描き直さない＝押した所が動かない） */
  function syncUndo() {
    var n = state.undoPick.size, go = $('undoGo');
    $('tUndo').querySelectorAll('tr.pickrow').forEach(function (tr) { var on = state.undoPick.has(tr.getAttribute('data-key')); tr.classList.toggle('picked', on); var b = tr.querySelector('button.pick'); b.setAttribute('aria-pressed', on ? 'true' : 'false'); b.firstChild.textContent = on ? '✓' : ''; });
    undoChips.forEach(function (g) { g.btn.setAttribute('aria-pressed', g.keys.every(function (k) { return state.undoPick.has(k); }) ? 'true' : 'false'); });
    if ($('undoClear')) $('undoClear').disabled = !n;
    clearTimeout(undoTimer); delete go.dataset.sure; // 選び直したら、確かめはやり直し
    go.textContent = '選んだ ' + n + ' 本を、入れなかったことにする';
    go.disabled = !n || undoBusy;
  }
  $('undoGo').addEventListener('click', function () {
    var go = this, n = state.undoPick.size;
    if (!n || undoBusy) return;
    if (!go.dataset.sure) { go.dataset.sure = '1'; go.textContent = 'もう一度押すと戻す（' + n + ' 本）'; clearTimeout(undoTimer); undoTimer = setTimeout(function () { if (go.dataset.sure) syncUndo(); }, 4000); return; }
    clearTimeout(undoTimer); delete go.dataset.sure;
    undoSlots();
  });
  var UNDO_TAG = { back: ['ok', '戻した'], empty: ['ok', '空にした'], already: ['gray', 'もう戻っていた'], moved: ['warn', '入れ替わっていた'], ng: ['ng', '✕ 戻せない'] };
  async function undoSlots() {
    var items = undoList().filter(function (x) { return state.undoPick.has(x.key); }).map(function (x) { return { key: x.key, ver: x.ver }; });
    if (!items.length) return;
    undoBusy = true; syncUndo();
    var msg = $('undoMsg'), res = $('undoRes'); clear(msg); clear(res); res.hidden = true;
    msg.appendChild(el('span', { class: 'spin', 'aria-hidden': 'true' })); msg.appendChild(document.createTextNode('戻しています… ' + items.length + ' 本'));
    var t0 = performance.now();
    try {
      var d = await callGAS('undoSlots', { items: items }, rid());
      if (d.slots) setSlots(d.slots);
      state.undoPick.clear(); state.openCell = ''; undoAnchor = '';
      var out = d.results || [], cnt = { back: 0, empty: 0, other: 0 };
      out.forEach(function (r) {
        if (r.status === 'back' || r.status === 'empty') cnt[r.status]++; else cnt.other++;
        var t = UNDO_TAG[r.status] || UNDO_TAG.ng;
        var text = r.status === 'back' ? '前の版（出力日時 ' + r.backTo + '）に戻しました。' : r.status === 'empty' ? '空にしました（出力日時 ' + r.outputAt + ' の物を入れなかったことに）。' : (r.message || '');
        res.appendChild(el('li', null, tag(t[0], t[1]), el('strong', { text: (r.label || String(r.key || '')) + ' ' }), el('span', { text: text })));
      });
      res.hidden = !out.length;
      undoBusy = false;
      await refresh(); // ②③ をその場で描き直す（窓口へは行かない）
      clear(msg);
      msg.textContent = d.duplicate ? '同じ操作が先に届いていました（もう戻っています）。' : '前の版に戻した ' + cnt.back + ' 本・空にした ' + cnt.empty + ' 本' + (cnt.other ? '・何もしなかった ' + cnt.other + ' 本' : '') + '。② と ③ も描き直しました。';
      window.__yakuinUndoMs = performance.now() - t0; // 速さを測る道具が読む
      loadLog(); // 記録は裏で読み直す（待たない）
    } catch (e) { clear(msg); msg.textContent = e.message; }
    finally { undoBusy = false; syncUndo(); }
  }

  // ---------- 確かめ用（作り物・手元の確認用サーバーだけ） ----------
  async function devFiles(dir) {
    var names = await (await fetch('/__dev/' + dir)).json(); var files = [];
    for (var i = 0; i < names.length; i++) { var b = new Uint8Array(await (await fetch('/__dev/' + dir + '/' + encodeURIComponent(names[i]))).arrayBuffer()); files.push({ name: names[i], size: b.length, u8: b }); }
    return files;
  }
  /** 作り物を段に分けて入れる: first＝4〜8月の累計（と足す店）／months＝9月から／stop＝止まる場面 */
  async function devAdd(stage) {
    var files = await devFiles(stage === 'stop' ? 'stop' : 'fake');
    if (stage !== 'stop') {
      var pick = [];
      for (var i = 0; i < files.length; i++) {
        var exp = await R.readExport(files[i].u8, files[i].name); var id = S.identify(exp, state.targets);
        var isFirst = id.slot.span === 'first' || (state.targets.extra || []).some(function (e) { return e.area === id.slot.area; });
        if ((stage === 'first') === isFirst) pick.push(files[i]);
      }
      files = pick;
    }
    await addFiles(files);
  }
  if (C.dev) {
    $('devBox').hidden = false;
    $('devFirst').addEventListener('click', function (e) { e.stopPropagation(); devAdd('first'); });
    $('devMonths').addEventListener('click', function (e) { e.stopPropagation(); devAdd('months'); });
    $('devStop').addEventListener('click', function (e) { e.stopPropagation(); devAdd('stop'); });
  }

  // ---------- 動く: 目次と連動・戻る・TOP ----------
  function scrollToY(y) {
    var start = window.scrollY, d = y - start, t0 = performance.now(), dur = Math.min(450, 160 + Math.abs(d) / 6);
    if (document.visibilityState === 'hidden' || Math.abs(d) < 4) { window.scrollTo(0, y); return; }
    function step(t) { var p = Math.min(1, (t - t0) / dur); var e = p < .5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2; window.scrollTo(0, start + d * e); if (p < 1) requestAnimationFrame(step); }
    requestAnimationFrame(step);
    setTimeout(function () { if (Math.abs(window.scrollY - y) > 4) window.scrollTo(0, y); spy(); }, dur + 90);
  }
  function jumpTo(id) {
    var sec = $(id); if (!sec || sec.hidden) return;
    state.navStack.push(window.scrollY); $('back').disabled = false;
    var bar = document.querySelector('header.top').getBoundingClientRect().bottom;
    scrollToY(window.scrollY + sec.getBoundingClientRect().top - bar - 12);
    sec.classList.remove('lit'); void sec.offsetWidth; sec.classList.add('lit');
    closeSide();
  }
  document.querySelectorAll('#tree a').forEach(function (a) { a.addEventListener('click', function (e) { e.preventDefault(); jumpTo(a.getAttribute('data-sec')); }); });
  $('back').addEventListener('click', function () { if (!state.navStack.length) return; scrollToY(state.navStack.pop()); $('back').disabled = !state.navStack.length; });
  $('totop').addEventListener('click', function () { if (window.scrollY > 4) { state.navStack.push(window.scrollY); $('back').disabled = false; } scrollToY(0); });
  function spy() {
    var bar = document.querySelector('header.top').getBoundingClientRect().bottom + 40;
    var cur = 'intake';
    document.querySelectorAll('main section.screen').forEach(function (s) { if (!s.hidden && s.getBoundingClientRect().top <= bar) cur = s.id; });
    if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2) { var vis = Array.prototype.filter.call(document.querySelectorAll('main section.screen'), function (s) { return !s.hidden && s.getBoundingClientRect().top < window.innerHeight; }); if (vis.length) cur = vis[vis.length - 1].id; }
    document.querySelectorAll('#tree a').forEach(function (a) { a.setAttribute('aria-current', a.getAttribute('data-sec') === cur ? 'true' : 'false'); });
  }
  var spyRaf = 0;
  window.addEventListener('scroll', function () { if (document.visibilityState === 'hidden') { spy(); return; } if (!spyRaf) spyRaf = requestAnimationFrame(function () { spyRaf = 0; spy(); }); }, { passive: true });
  function closeSide() { $('side').classList.remove('open'); $('menu').setAttribute('aria-expanded', 'false'); }
  $('menu').addEventListener('click', function () { var o = $('side').classList.toggle('open'); this.setAttribute('aria-expanded', o ? 'true' : 'false'); });

  // ---------- 表の見出しの写し（ページを送っても見出しが上に残る・横に送ると写しも動く） ----------
  var floatHeaders = (function () {
    var items = [];
    function refresh() {
      items.forEach(function (it) { it.fh.remove(); });
      items = [];
      document.querySelectorAll('.tbl').forEach(function (w) {
        var t = w.querySelector('table'); if (!t) return;
        // ③ の Excel と同じ見た目の表（table.xl）は、見出しの行（tr.hd）だけを写す。列の幅は colgroup をそのまま写す
        var xl = t.classList.contains('xl'), head = xl ? t.querySelector('tr.hd') : (t.tHead && t.tHead.rows.length ? t.tHead : null);
        if (!head) return;
        var fh = el('div', { class: 'fh' + (xl ? ' fhx' : ''), 'aria-hidden': 'true' });
        var ct = el('table', { class: t.className });
        if (xl) { ct.style.width = t.style.width; var cg = t.querySelector('colgroup'); if (cg) ct.appendChild(cg.cloneNode(true)); ct.appendChild(el('tbody', null, head.cloneNode(true))); }
        else ct.appendChild(t.tHead.cloneNode(true));
        fh.appendChild(ct); fh.hidden = true; document.body.appendChild(fh);
        var it = { w: w, t: t, fh: fh, ct: ct, xl: xl, head: head };
        // 枠を送ったときの合図は、枠ごとに1回だけ付ける（描き直すたびに足すと、外した写しの分まで毎回測る）
        if (!w.__fhOn) { w.__fhOn = true; w.addEventListener('scroll', function () { items.forEach(function (x) { if (x.w === w) place(x); }); }, { passive: true }); }
        items.push(it);
      });
      placeAll();
    }
    function place(it) {
      var bar = document.querySelector('header.top').getBoundingClientRect().bottom;
      var head = it.head.getBoundingClientRect(), tb = it.t.getBoundingClientRect(), wr = it.w.getBoundingClientRect();
      var show = !it.w.closest('[hidden]') && !it.w.closest('details:not([open])') && it.w.isConnected && head.top < bar && tb.bottom > bar + head.height + 8;
      it.fh.hidden = !show;
      if (!show) return;
      it.fh.style.top = bar + 'px'; it.fh.style.left = (wr.left + it.w.clientLeft) + 'px'; it.fh.style.width = it.w.clientWidth + 'px';
      if (it.xl) { it.fh.scrollLeft = it.w.scrollLeft; return; } // 写しの枠も同じだけ送る（貼り付く左の列は写しの中でも残る）
      var src = it.t.tHead.rows[0].cells, dst = it.ct.tHead.rows[0].cells;
      it.ct.style.width = it.t.getBoundingClientRect().width + 'px';
      for (var i = 0; i < src.length; i++) { var wpx = src[i].getBoundingClientRect().width + 'px'; dst[i].style.width = wpx; dst[i].style.minWidth = wpx; dst[i].style.maxWidth = wpx; dst[i].style.boxSizing = 'border-box'; }
      it.ct.style.transform = 'translateX(' + (-it.w.scrollLeft) + 'px)';
      if (dst[0]) { dst[0].style.position = 'relative'; dst[0].style.left = it.w.scrollLeft + 'px'; dst[0].style.zIndex = '3'; }
    }
    var raf = 0;
    function placeAll() { items.forEach(place); }
    window.addEventListener('scroll', function () { if (!raf) raf = requestAnimationFrame(function () { raf = 0; placeAll(); }); }, { passive: true });
    window.addEventListener('resize', function () { if (!raf) raf = requestAnimationFrame(function () { raf = 0; placeAll(); }); });
    return { refresh: refresh, placeAll: placeAll };
  })();

  // ---------- 利用ガイド（本文は窓口から・決まったタグだけ残して出す・目次と本文が連動） ----------
  var ALLOW = { SECTION: ['id', 'data-role'], H3: ['id'], P: ['class'], UL: [], OL: [], LI: [], DL: ['class'], DT: [], DD: [], STRONG: [], BR: [], FIGURE: ['class'], BUTTON: ['type', 'data-go'], SPAN: ['class'], DETAILS: [], SUMMARY: [],
    svg: ['viewBox', 'role', 'aria-label'], rect: ['x', 'y', 'width', 'height', 'rx', 'class'], text: ['x', 'y', 'class'], path: ['d', 'class'], circle: ['cx', 'cy', 'r', 'class'] };
  function sanitizeGuide(html) {
    var doc = new DOMParser().parseFromString('<div>' + String(html || '') + '</div>', 'text/html');
    function clean(node, out) {
      Array.prototype.forEach.call(node.childNodes, function (n) {
        if (n.nodeType === 3) { out.appendChild(document.createTextNode(n.nodeValue)); return; }
        if (n.nodeType !== 1) return;
        var name = n.namespaceURI === 'http://www.w3.org/2000/svg' ? n.localName : n.tagName;
        var allow = ALLOW[name];
        if (!allow) { clean(n, out); return; } // 知らないタグは中の字だけ残す
        var e = n.namespaceURI === 'http://www.w3.org/2000/svg' ? document.createElementNS('http://www.w3.org/2000/svg', name) : document.createElement(name);
        allow.forEach(function (a) { if (n.hasAttribute(a)) { var v = n.getAttribute(a); if (a === 'data-go' && !/^(intake|slots|outputs|templates|log|undo)$/.test(v)) return; if (a === 'type' && v !== 'button') return; e.setAttribute(a, v); } });
        clean(n, e); out.appendChild(e);
      });
    }
    var frag = document.createDocumentFragment();
    clean(doc.body.firstChild, frag);
    return frag;
  }
  var lastFocus = null;
  async function openGuide() {
    lastFocus = document.activeElement;
    $('guideBox').hidden = false; $('guideClose').focus();
    if (state.guideLoaded) return;
    try {
      var d = await callGAS('getGuide', {});
      var body = $('guideBody'); clear(body); body.appendChild(sanitizeGuide(d.html));
      $('guideTitle').textContent = d.title || '利用ガイド';
      var nav = $('guideNav'); clear(nav);
      body.querySelectorAll('section').forEach(function (s, i) { var h = s.querySelector('h3'); if (!h) return; if (!s.id) s.id = 'g-' + i; nav.appendChild(el('a', { href: '#' + s.id, 'data-g': s.id, text: h.textContent, on: { click: function (e) { e.preventDefault(); guideScroll(s); } } })); });
      body.querySelectorAll('button[data-go]').forEach(function (b) { b.addEventListener('click', function () { closeGuide(); jumpTo(b.getAttribute('data-go')); }); });
      body.addEventListener('scroll', guideSpy, { passive: true });
      state.guideLoaded = true; guideSpy();
    } catch (e) { var body2 = $('guideBody'); clear(body2); body2.appendChild(el('p', { class: 'why', text: e.message })); }
  }
  function guideScroll(sec) { var body = $('guideBody'); body.scrollTop = body.scrollTop + sec.getBoundingClientRect().top - body.getBoundingClientRect().top - 8; guideSpy(sec.id); }
  function guideSpy(force) {
    var body = $('guideBody'); var top = body.getBoundingClientRect().top + 30; var cur = typeof force === 'string' ? force : '';
    if (!cur) body.querySelectorAll('section').forEach(function (s) { if (s.getBoundingClientRect().top <= top) cur = s.id; });
    if (!cur) { var f = body.querySelector('section'); cur = f ? f.id : ''; }
    $('guideNav').querySelectorAll('a').forEach(function (a) { a.setAttribute('aria-current', a.getAttribute('data-g') === cur ? 'true' : 'false'); });
  }
  function closeGuide() { $('guideBox').hidden = true; if (lastFocus && lastFocus.focus) lastFocus.focus(); }
  $('guideBtn').addEventListener('click', openGuide);
  $('guideClose').addEventListener('click', closeGuide);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('guideBox').hidden) closeGuide(); });

  // ---------- 新しい版の知らせ（公開の置き場は index.html を最大10分覚える＝ver.js を毎回ちがうアドレスで読んで比べる） ----------
  //   開いた直後でまだ何も押していない → 1回だけ読み直す／使っている途中・ログインの戻りの直後 → 上に知らせだけ
  var touched = false, fromRedirect = /access_token|error=/.test(location.hash);
  ['pointerdown', 'keydown', 'drop'].forEach(function (ev) { document.addEventListener(ev, function () { touched = true; }, { capture: true, passive: true }); });
  function verCheck(atOpen) {
    var s = document.createElement('script');
    s.src = 'ver.js?t=' + Date.now();
    s.onload = s.onerror = function () { s.remove(); };
    window.__yakuinVer = function (v) {
      v = String(v || '');
      if (!v || v === APP_BUILD) return;
      var tried = ''; try { tried = sessionStorage.getItem('yakuin-ver-tried') || ''; } catch (_) { tried = v; }
      if (atOpen && !touched && !fromRedirect && tried !== v && !state.files.length) { try { sessionStorage.setItem('yakuin-ver-tried', v); } catch (_) { /* 覚えられなければ読み直さない */ return showVer(v); } location.reload(); return; }
      showVer(v);
    };
    document.head.appendChild(s);
  }
  function showVer(v) {
    var bar = $('verBar'); clear(bar);
    bar.appendChild(el('span', { text: '新しい版があります（いま ' + APP_BUILD + ' → 新 ' + v + '）' }));
    bar.appendChild(el('button', { type: 'button', class: 'btn sm', text: '読み直す', on: { click: function () { location.reload(); } } }));
    bar.hidden = false;
  }
  if (!C.dev) {
    verCheck(true);
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') verCheck(false); });
    setInterval(function () { if (document.visibilityState === 'visible') verCheck(false); }, 20 * 60 * 1000);
  }

  // ---------- はじめ ----------
  $('build').textContent = '版 ' + APP_BUILD;
  renderAll(); spy();
  if (!C.gasUrl) showLogin('窓口のアドレスがまだ設定されていません（公開の準備の前の画面です）。');
  else resume();
  window.__yakuin = { state: state, jumpTo: jumpTo, addFiles: addFiles, devAdd: devAdd, floatHeaders: floatHeaders };
})();
