// 入れる前の確かめ（関所・0.4.0）: 入れた書き出しが、どの置き場の物かを中身で見分け、決まりどおりかを確かめる。
//   1つでも ✕ があれば窓口に入れない（何が違うかを字で出す）。窓口（gas/Code.gs の validSlot_）も同じ確かめをもう一度する。
//   物差し: 作る物の条件（窓口が返す targets・gas/Targets.gs）。エリアの名前・店の名前・条件は、ここに置かない。
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var K = isNode ? require('./kinds.js') : root.YakuinKinds;
  var R = isNode ? require('./reports.js') : root.YakuinReports;
  var A = isNode ? require('./addup.js') : root.YakuinAddup;
  var S = isNode ? require('./slots.js') : root.YakuinSlots;
  var norm = R.norm;

  var CHECKS = ['帳票', '見分け', '使う所', '月の締め', '行', '合計', '客数'];
  // 使う所の字: 9月からの1か月ずつは①②の両方・はじめの累計は①だけ・旧GS とＳＭ外は②だけ（足す店は、累計が①・1か月が②）
  var USE_TEXT = { new: '①新分類に使う', old: '②旧分類に使う', both: '①新分類・②旧分類に使う' };
  var MAX_ROWS = 200;

  function outputDate(s) { var m = /^(\d{4})\/(\d{1,2})\/(\d{1,2})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(String(s || '').trim()); if (!m) return null; return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4] || 0), Number(m[5] || 0), Number(m[6] || 0)); }
  function mLabel(ym) { return Number(String(ym).slice(4, 6)) + '月'; }
  /** 置き場の名前（例: 首都圏・部門別・4〜8月（新GS）） */
  function slotLabel(s) { return s.area + '・' + (S.KIND_LABEL[s.kind] || '') + '・' + (s.from === s.to ? mLabel(s.to) : mLabel(s.from) + '〜' + mLabel(s.to)) + '（' + (S.GEN_LABEL[s.gen] || '') + '）'; }
  function noCustomer(rows) { // 点数があるのに買上点数が空・0 の行（客数を起こせない・20列の形の書き出しだけ）
    var out = [];
    rows.forEach(function (x) { var v = x.values; if (A.r6(Math.abs(v['売上）点数'] || 0)) && !v['買上点数']) out.push(x.label + '（今年）'); if (A.r6(Math.abs(v['前年同月売上数量'] || 0)) && !v['買上点数前年']) out.push(x.label + '（前年）'); });
    return out;
  }
  /** 見分けられないときの、要らない書き出しの案内（首都圏・北関東・東日本の惣菜は、惣菜の書き出しを使わない） */
  function notNeeded(exp, targets) {
    var c = exp.cond; if (!c) return '';
    var gen = S.genOf(exp), kind = S.kindOf(c);
    if (kind !== 'souzai') return '';
    var same = function (x, y) { return (x || []).map(norm).sort().join('|') === (y || []).map(norm).sort().join('|'); };
    var hit = null;
    targets.areas.forEach(function (a) {
      if (hit || a.souzaiStores) return;
      var w = (gen === 'old' && a.whereOld ? a.whereOld : a.where) || {};
      if (same(c.g1, w.g1) && same(c.g2, w.g2) && same(c.stores, w.stores)) hit = a;
    });
    if (!hit) return '';
    return hit.souzaiFrom === 'areas'
      ? hit.area + 'の惣菜は、5つのエリアの惣菜を足して作ります。この書き出しは要りません。'
      : hit.area + 'の惣菜は、部門別の書き出しの惣菜の行から作ります。惣菜の書き出しは要りません。';
  }

  /**
   * 書き出し（readExport の結果）を確かめる → { ok, slot, label, use: 'now'|'later'|'', checks: [{ name, state: 'ok'|'ng'|'skip', text }] }
   *   use 'now'＝①新分類のための書き出し（足す店を含む）／'later'＝②旧分類のためだけの書き出し（字は USE_TEXT）
   */
  function inspectSlot(exp, targets) {
    var res = { ok: false, slot: null, label: '', use: '', checks: [] };
    var st = {}; CHECKS.forEach(function (n) { st[n] = { name: n, state: 'skip', text: '確かめていない（前の確かめで止まった）' }; });
    function put(n, ok, text) { st[n] = { name: n, state: ok ? 'ok' : 'ng', text: text }; }
    function done() { res.checks = CHECKS.map(function (n) { return st[n]; }); res.ok = res.checks.every(function (x) { return x.state === 'ok'; }); return res; }
    if (exp.stop) { put('帳票', false, exp.stop.text); return done(); }
    put('帳票', true, K.REPORT_062);
    var id = S.identify(exp, targets);
    res.slot = id.slot;
    if (!id.ok) { put('見分け', false, notNeeded(exp, targets) || id.why.join(' ')); return done(); }
    var s = id.slot, a = S.areaSpec(targets, s.area), extra = (targets.extra || []).indexOf(a) >= 0;
    res.label = slotLabel(s);
    put('見分け', true, res.label);
    // 使う所: 4月〜はじめの累計は1本・そのあとは1か月ずつ。閉じた店は閉じた月まで。
    //   年度は4月の年（1〜3月は前の年の年度）。はじめの累計は、はじめの年度だけ（次の年度は4月から1か月ずつ・0.4.7）
    var fy = S.fyOfYm(s.to), yr = S.yearOf(targets, fy);
    var firstTo = String(fy) + (a.firstTo || yr.firstTo);
    if (s.span === 'month' && yr.start && (extra ? s.to < firstTo : s.to <= firstTo)) put('使う所', false, '4〜' + Number(firstTo.slice(4)) + '月は、はじめの累計（4月〜' + Number(firstTo.slice(4)) + '月）の1本で入れます。1か月ずつの書き出しは使いません。');
    else if (s.span === 'month' && extra && s.to > firstTo) put('使う所', false, s.area + 'は' + (a.closed || '閉店') + 'のため、' + mLabel(s.to) + 'の書き出しは要りません。');
    else {
      var now = (s.gen === 'new' && (s.kind === 'bumon' || (s.kind === 'souzai' && a.souzaiStores))) || extra;
      res.use = now ? 'now' : 'later';
      put('使う所', true, USE_TEXT[!now ? 'old' : s.span !== 'month' ? 'new' : extra ? 'old' : 'both']);
    }
    var d = outputDate(exp.outputAt);
    var y = Number(s.to.slice(0, 4)), m = Number(s.to.slice(4, 6));
    var endNext = new Date(m === 12 ? y + 1 : y, m === 12 ? 0 : m, 1);
    if (!d) put('月の締め', false, '出力日時が読めません（「' + (exp.outputAt || 'なし') + '」）。基幹から書き出したままのファイルか確かめてください。');
    else if (d < endNext) put('月の締め', false, '出力日時 ' + exp.outputAt + ' は、' + m + '月が終わる前です。月が終わってから書き出した物が要ります。');
    else put('月の締め', true, '出力日時 ' + exp.outputAt + '（' + m + '月が終わったあと）');
    var det = exp.rows.filter(function (x) { return x.kind === 'detail'; });
    var why = [];
    if (!exp.total) why.push('総合計の行がありません');
    if (exp.dupKeys.length) why.push('同じ分類の行が2つあります: ' + exp.dupKeys.join('・'));
    if (!det.length) why.push('分類の行がありません');
    if (exp.rows.length > MAX_ROWS) why.push('行が多すぎます（' + exp.rows.length + ' 行・' + MAX_ROWS + ' 行まで）');
    put('行', !why.length, why.length ? why.join('。') + '。' : det.length + ' 分類＋総合計');
    if (exp.total) {
      var bad = [];
      K.SUMMABLE.forEach(function (f) { var sum = det.reduce(function (acc, x) { return acc + (typeof x.values[f] === 'number' ? x.values[f] : 0); }, 0), t = exp.total.values[f] || 0; if (Math.abs(sum - t) > 0.5) bad.push(f + '（足すと ' + A.r6(sum) + '・総合計 ' + t + '）'); });
      put('合計', !bad.length, bad.length ? '分類の行を足すと総合計と合わない列: ' + bad.join('、') : '分類の行を足すと総合計と合う（金額・数量の ' + K.SUMMABLE.length + ' 列）');
    }
    if (exp.hasCust) put('客数', true, '部門客数の列がある（GS の客数をそのまま使う）');
    else { var nc = noCustomer(exp.rows); put('客数', !nc.length, nc.length ? '点数があるのに買上点数が空か0で、客数を起こせない行: ' + nc.join('・') + '。' : '買上点数から客数を起こせる（' + exp.rows.length + ' 行）'); }
    return done();
  }


  // ---------- GS で選ぶ物（0.4.3）: 1本ずつの抽出条件を、GS の 06-2 の「抽出条件」の画面で選ぶ値にする ----------
  //   列の並び＝GS の画面の上から: 年月（FROM・TO）→ 地区（グループ１名・グループ２名・店舗名）→ 部門（分類１名・分類２名・分類３名）→ 既存店区分。
  //   その前に 帳票・GS（新GS／旧GS。GS はいつも行の列）。空＝「すべて（触らない）」（GS の画面では、すべてを選んだ時と何も選ばない時は同じ）。
  //   値は窓口が返す targets から組む（エリア・店の名前はここに置かない）。既存店区分は GS の画面のチェック（新店・既存店・閉店・非表示店）
  var PICK_COLS = ['帳票', 'GS', '年月', 'グループ１名', 'グループ２名', '店舗名', '分類１名', '分類２名', '分類３名', '既存店区分'];
  var PICK_ROW_ONLY = { 'GS': true };
  var PICK_ALL = 'すべて（触らない）';
  function slotOfKey(k) { var p = String(k).split('|'); return { gen: p[0], kind: p[1], area: p[2], from: p[3], to: p[4] }; }
  /** 既存店区分の条件 → GS の画面のチェック。いまの条件（0 または 1）は「新店・既存店」（0 と 1 のどちらが新店かは決めつけない）。ほかの値は止める */
  function kizonChecks(kizon) {
    var k = (kizon || []).map(String).slice().sort().join(',');
    if (k === '0,1') return ['新店', '既存店'];
    throw new Error('既存店区分の条件（' + (kizon || []).join(' または ') + '）を、GS の画面のチェック（新店・既存店・閉店・非表示店）に置き換えられません。開発側で「GS で選ぶ物」を直してから使ってください。');
  }
  function pickOf(targets, s) {
    var w = S.whereOf(S.areaSpec(targets, s.area) || {}, s.gen, s.kind);
    return { '帳票': [targets.report], 'GS': [S.GEN_LABEL[s.gen] || ''], '年月': [s.from, s.to], 'グループ１名': (w.g1 || []).slice(), 'グループ２名': (w.g2 || []).slice(), '店舗名': (w.stores || []).slice(),
      '分類１名': [s.kind === 'smgai' ? 'ＳＭ外' : 'ＳＭ'], '分類２名': s.kind === 'souzai' ? ['惣菜'] : [], '分類３名': [], '既存店区分': kizonChecks(targets.kizon) };
  }
  /** 書き出しの置き場の並び → { common: 全部の行で同じ項目 [{ name, values }], cols: 行ごとに違う項目（GS はいつも）, rows: [{ key, slot, name, label, vals }] }（1本だけなら全部を cols に） */
  function pickTable(targets, keys) {
    var rows = keys.map(function (k) { var s = slotOfKey(k); return { key: k, slot: s, name: s.area + '・' + (S.KIND_LABEL[s.kind] || ''), label: slotLabel(s), vals: pickOf(targets, s) }; });
    var same = function (c) { return !PICK_ROW_ONLY[c] && rows.length > 1 && rows.every(function (r) { return r.vals[c].join('|') === rows[0].vals[c].join('|'); }); };
    return { common: PICK_COLS.filter(same).map(function (c) { return { name: c, values: rows[0].vals[c] }; }), cols: PICK_COLS.filter(function (c) { return !same(c); }), rows: rows };
  }
  /** 年月の字（GS の画面の 年 ▾・月 ▾ と同じ: 2026年08月） */
  function ymText(ym) { return String(ym).slice(0, 4) + '年' + String(ym).slice(4, 6) + '月'; }
  /** 列の見出し（年月は FROM〜TO） */
  function pickHead(name) { return name === '年月' ? '年月 FROM〜TO' : name; }
  /** 升に出す字を、折り返してよい所で区切った塊の並び（塊の中では折り返さない: 年月は 〜 のあと・値は ・ のあと・すべて（触らない）は （ の前）。店舗名は数だけ（名前は押すと開く） */
  function pickParts(name, values) {
    if (!values.length) return ['すべて', '（触らない）'];
    if (name === '年月') return [ymText(values[0]) + '〜', ymText(values[1])];
    if (name === '既存店区分') return values.map(function (v, i) { return v + ' ✓' + (i < values.length - 1 ? '・' : ''); }).concat(['（閉店・非表示店は外す）']); // 後ろを見る正規表現は古い iPhone で読めない＝使わない
    if (name === '店舗名') return [values.length + '店'];
    return values.map(function (v, i) { return v + (i < values.length - 1 ? '・' : ''); });
  }
  /** 升に出す字 */
  function pickText(name, values) { return pickParts(name, values).join(''); }
  /** 頼む文に書く字（店舗名は名前まで） */
  function pickFull(name, values) { return name === '店舗名' && values.length ? values.length + '店（' + values.join('・') + '）' : pickText(name, values); }
  /** 頼む文の1項目（年月は FROM と TO の2行） */
  function pickLine(name, values) { return name === '年月' ? ['  年月 FROM: ' + ymText(values[0]), '  年月 TO: ' + ymText(values[1])] : ['  ' + name + ': ' + pickFull(name, values)]; }
  /** 頼む文の本文: 全部同じ値は頭に1回だけ・1本ごとに「項目: 値」を1行ずつ（GS の画面の並びと名前） */
  function pickLines(t) {
    var out = [];
    if (t.common.length) { out.push('全部同じ:'); t.common.forEach(function (c) { out = out.concat(pickLine(c.name, c.values)); }); out.push(''); }
    t.rows.forEach(function (r, i) { out.push((i + 1) + '. ' + r.name); t.cols.forEach(function (c) { out = out.concat(pickLine(c, r.vals[c])); }); });
    return out;
  }

  var api = { CHECKS: CHECKS, inspectSlot: inspectSlot, slotLabel: slotLabel, outputDate: outputDate,
    PICK_COLS: PICK_COLS, PICK_ALL: PICK_ALL, pickOf: pickOf, pickTable: pickTable, pickHead: pickHead, pickParts: pickParts, pickText: pickText, pickFull: pickFull, pickLines: pickLines };
  if (isNode) module.exports = api; else root.YakuinGate = api;
})(typeof window !== 'undefined' ? window : globalThis);
