// 0.4.0 の★の組み立て（6エリアのシート × 部門別・惣菜の2つの本）: 窓口に覚えた置き場（slot）の数から、どの表を足すかを決めて本を作る。
//   置き場の数の形（窓口とやり取りする形）: { key, gen, kind, area, from, to, span, outputAt, cond, fields: [数の列の名前…], rows: [{ g2, g3, v: [数…] }] }
//   ①新分類（gen 'new'）の★:
//   - 部門別: エリアの新GS の部門別（4月〜8月の累計＋9月から1か月ずつ）を足す。行は、そのエリアに数がある行だけ（書き出しの並び）・部門の計は2行以上の部門に付ける
//     足す店（途中の月で閉じた店・新GS に無い）は、旧GS の店の書き出しをその店の1行で足し、総合計にも入れる（どのエリアに足すかは窓口の条件）
//   - 惣菜: 見本の3行（惣菜＝温惣菜＋冷惣菜・米飯・惣菜資材）。北東北・宮城・山形は惣菜の書き出し（店を絞る）、首都圏・北関東は部門別の書き出しの惣菜の行、
//     東日本は5エリアの惣菜の和（見本の東日本の店の並びと同じ）。足す店のあるエリアには、その店の惣菜の行（旧GS の 惣菜・米飯・惣菜資材）を足す
//   - 閉店の月より前の月の★の足す店は、閉店の月までの累計から閉店の月を引いて出す（例: 9月閉店なら 8月＝4〜9月 − 9月）
//   ②旧分類（gen 'old'）の★（設計 §3・見本と同じ旧の 40 行・ひな形の行を組み直さない）:
//   - 部門別: 旧GS の4〜8月の累計（足す店を含む）＋ 9月からは新GS の月を旧の行へ置き換えて足す（OLD_FROM_NEW）＋ ＳＭ外 の2行（SMGAI_TO_OLD）＋ 足す店の閉店の月まで（旧GS・旧の行のまま）
//     新旧で中身が動いた行（MOVED の8行）は、9月から空にして、部門の計に入れる（部門の計の行は、式でなく足した値）。空にした行は薄い色と注記（0.4.7・build.writeNotes）
//   - 惣菜: ①と同じ3行。4〜8月は旧GS（惣菜の行のまま）、9月からは新GS（惣菜＝温惣菜＋冷惣菜）
//   - 置き換えの表に無い新の行に数が入ったら、作らずに止める（入れる先を決めてから作る）
//   0.4.9: ①の部門別の、はじめの年度の4〜8月（新GS で取り直した月）で GS が旧の行の数を按分した行には、名前に「(推定)」と、表の上に注記1行（estimatedKeys）
//   年度（0.4.7・slots.yearOf）: 上の「4〜8月の累計」「足す店」は、はじめの年度（令和8年度）だけ。次の年度からは、4月から新GS の1か月ずつを足す
//     （①は新GS のまま・②は4月から新GS を旧の行へ置き換え、動いた行は4月から空・足す店は無し）
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var K = isNode ? require('./kinds.js') : root.YakuinKinds;
  var A = isNode ? require('./addup.js') : root.YakuinAddup;
  var R = isNode ? require('./reports.js') : root.YakuinReports;
  var S = isNode ? require('./slots.js') : root.YakuinSlots;
  var L = isNode ? require('./layout.js') : root.YakuinLayout;
  var BK = isNode ? require('./books.js') : root.YakuinBooks;
  var norm = R.norm;

  var FIELDS = K.FIELDS_062C.slice(2); // 置き場に覚える数の列（20）
  var SOUZAI_ROWS = [['惣菜', '惣菜'], ['惣菜', '米飯'], ['惣菜', '惣菜資材']];
  var KEY = function (g, i) { return norm(g) + '|' + norm(i); };
  var SOUZAI_MAP = {}; SOUZAI_MAP[KEY('惣菜', '惣菜')] = [KEY('惣菜', '温惣菜'), KEY('惣菜', '冷惣菜')];
  var GEN_FILE = { 'new': '新分類', old: '旧分類' };
  // ②旧分類: 旧の行 ← 9月からの新GS の行（設計 §3 の置き換えの表。4〜8月の新旧を行ごとに比べて、店の集まりが同じエリアで1円まで同じ＝2026-12-05）
  var OLD_FROM_NEW = [
    ['農産', '野菜', [['青果', '野菜']]], ['農産', '果実', [['青果', '果実']]], ['農産', '生花', [['青果', '生花']]],
    ['農産', '生産者', [['青果', '生産者１'], ['青果', '生産者'], ['青果', '生産者１０％'], ['青果', 'あいち生産者'], ['青果', 'あいち生産者１０％']]],
    ['農産', '農産資材', [['青果', '青果資材'], ['青果', '青果資材８％']]],
    ['畜産', '加工肉', [['精肉', '加工品']]], ['畜産', '畜産資材', [['精肉', '精肉資材'], ['精肉', '精肉資材８％']]],
    ['水産', '水産テナント', [['水産', '水産テナント']]], ['水産', '水産資材', [['水産', '水産資材'], ['水産', '水産資材８％']]],
    ['惣菜', '惣菜', [['惣菜', '温惣菜'], ['惣菜', '冷惣菜']]], ['惣菜', '米飯', [['惣菜', '米飯']]], ['惣菜', '惣菜テナント', [['惣菜', '惣菜テナント']]],
    ['惣菜', '仕出し', [['惣菜', '仕出し']]], ['惣菜', '惣菜資材', [['惣菜', '惣菜資材']]],
    ['日配', '洋日配', [['日配', '洋日配']]], ['日配', '冷凍食品', [['日配', '冷凍食品']]], ['日配', 'アイス', [['日配', 'アイス']]], ['日配', 'パン', [['日配', 'パン']]], ['日配', 'たまご', [['日配', 'たまご']]],
    ['一食', '一食', [['一般食品', '一般食品'], ['一般食品', '酒８％']]], ['一食', '米', [['一般食品', '米']]], ['一食', '酒', [['一般食品', '酒']]],
    ['菓子', '菓子', [['菓子', '菓子']]],
    ['日雑', '日雑', [['日雑', '日雑'], ['日雑', '日雑非課税'], ['日雑', '日雑８％'], ['日雑', '均一雑貨'], ['日雑', '均一雑貨８％']]],
    ['その他１', 'その他（内税）', [['その他', 'その他（内税）']]], ['その他１', 'その他（外税）', [['その他', 'その他（外税）']]], ['その他１', 'たばこ', [['その他', 'たばこ']]],
    ['その他１', '非課税', [['その他', 'その他非課税'], ['その他', '切手・はがき']]],
    ['その他２', 'ベーカリー', [['惣菜', 'ベーカリー']]], ['その他２', '駅弁', [['惣菜', '駅弁']]]
  ];
  // ＳＭ外 から入れる行（新GS の SM に無い2つ）。GS の行の名前は「ベーカリテナントー」（直ったときのために正しい字も）
  var SMGAI_TO_OLD = [['その他２', 'ベーカリー', [['ＳＭ外', 'ベーカリテナントー'], ['ＳＭ外', 'ベーカリーテナント']]], ['惣菜', '群馬食材', [['ＳＭ外', '群馬食材']]]];
  // 新旧で中身が動いた行: 9月から空にして、部門の計に入れる（部門の計＝旧の部門の全部の行＋新の部門の全部の行）
  var MOVED = [
    { group: '畜産', blank: ['牛肉', '豚肉', '鶏肉', 'その他精肉'], from: '精肉' },
    { group: '水産', blank: ['鮮魚', '塩干'], from: '水産' },
    { group: '日配', blank: ['水物', '練物'], from: '日配' }
  ];
  function mapOf(list) { var m = {}; list.forEach(function (x) { m[KEY(x[0], x[1])] = x[2].map(function (y) { return KEY(y[0], y[1]); }); }); return m; }
  var OLD_MAP = mapOf(OLD_FROM_NEW), SMGAI_MAP = mapOf(SMGAI_TO_OLD);
  var MOVED_NOTE = '振り分け不可のため表示できません'; // 0.4.7: 空にした行に入れる注記（Excel と画面・行は薄い色）
  var BLANK = {}; MOVED.forEach(function (m) { m.blank.forEach(function (i) { BLANK[KEY(m.group, i)] = true; }); });
  var KNOWN_NEW = {}; OLD_FROM_NEW.forEach(function (x) { x[2].forEach(function (y) { KNOWN_NEW[KEY(y[0], y[1])] = true; }); });
  var POOL_FROM = {}; MOVED.forEach(function (m) { POOL_FROM[norm(m.from)] = true; });

  function fail(msg) { var e = new Error(msg); e.userMessage = msg; return e; }
  function isNum(v) { return typeof v === 'number' && isFinite(v); }

  /** 読んだ書き出し＋見分けた置き場 → 窓口に送る置き場の数 */
  function toSlot(exp, slot) {
    return { key: slot.key, gen: slot.gen, kind: slot.kind, area: slot.area, from: slot.from, to: slot.to, span: slot.span, outputAt: exp.outputAt || '', cond: exp.cond ? exp.cond.raw : '', fields: FIELDS.slice(),
      rows: exp.rows.map(function (x) { return { g2: x.kind === 'total' ? '総合計' : String(x['分類２名'] || ''), g3: x.kind === 'total' ? '' : String(x['分類３名'] || ''), v: FIELDS.map(function (f) { var v = x.values[f]; return isNum(v) ? v : null; }) }; }) };
  }
  /** 置き場の数 → 表の行 */
  function rowsOfSlot(rec) {
    var fields = rec.fields || FIELDS;
    return rec.rows.map(function (r) {
      var total = norm(r.g2) === norm('総合計');
      var values = {}; fields.forEach(function (f, i) { var v = r.v[i]; values[f] = isNum(v) ? v : null; });
      return { key: total ? 'total' : KEY(r.g2, r.g3), label: total ? '総合計' : r.g2 + ' ' + r.g3, group: r.g2, item: r.g3, values: values };
    });
  }
  function slotKey(gen, kind, area, from, to) { return [gen, kind, area, from, to].join('|'); }
  function ymAdd(ym, n) { var y = Number(ym.slice(0, 4)), m = Number(ym.slice(4, 6)) + n; while (m > 12) { m -= 12; y++; } return y + K.pad2(m); }
  function monthLabel(ym) { return Number(ym.slice(4, 6)) + '月'; }

  /** 作る月（period）の、はじめの累計の置き場と、そのあとの月の並び */
  function spanOf(targets, period) {
    var fy = String(period.fy), yr = S.yearOf(targets, period.fy), firstTo = fy + yr.firstTo;
    var to = period.to;
    if (to < firstTo) return { ok: false, why: '4月〜' + Number(yr.firstTo) + '月の累計を、はじめに入れて始めました。' + period.m + '月の★は作れません（' + Number(yr.firstTo) + '月から作れます）。' };
    var months = []; for (var ym = ymAdd(firstTo, 1); ym <= to; ym = ymAdd(ym, 1)) months.push(ym);
    // start: はじめの年度（4月〜first.to の累計）か。ほかの年度は firstTo＝4月（4月の1か月分の置き場が、はじめの1本）
    return { ok: true, from: fy + '04', firstTo: firstTo, months: months, start: yr.start, extra: yr.extra };
  }

  /**
   * あるエリア・作る物の、足す表の並び → { tables: [...], missing: [字…], needed: [要る置き場の鍵…（ある物も）] }
   *   product: 'bumon' | 'souzai'。stored: { key: 置き場の数 }
   */
  function sourcesFor(targets, stored, gen, product, area, period) {
    var sp = spanOf(targets, period);
    if (!sp.ok) return { tables: [], missing: [sp.why], needed: [] };
    var a = S.areaSpec(targets, area);
    var out = { tables: [], missing: [], needed: [] };
    // sgen: その書き出しの新旧（②旧分類でも、9月からは新GS の書き出しを使う）
    function need(sgen, kind, ar, from, to, label) {
      var k = slotKey(sgen, kind, ar, from, to), rec = stored[k];
      out.needed.push(k);
      if (!rec) { out.missing.push(ar + '・' + S.KIND_LABEL[kind] + '・' + (from === to ? monthLabel(to) : monthLabel(from) + '〜' + monthLabel(to)) + '（' + S.GEN_LABEL[sgen] + '）'); return null; }
      return { label: ar + ' ' + label, rows: rowsOfSlot(rec), src: sgen === 'old' ? 'old' : (kind === 'smgai' ? 'smgai' : 'new') };
    }
    function put(t, total, map, keep) { if (!t) return; t.total = total; if (map) t.map = map; if (keep) t.keepMapped = true; out.tables.push(t); }
    var firstLabel = sp.from === sp.firstTo ? monthLabel(sp.from) : monthLabel(sp.from) + '〜' + monthLabel(sp.firstTo);
    function areaTables(ar, kind, total, map) {
      var ft = need('new', kind, ar, sp.from, sp.firstTo, firstLabel);
      if (ft && sp.start) ft.estFirst = true; // はじめの年度の4〜8月＝新分類へ切り替える前の月を新GS で取り直した物（estimatedKeys）
      put(ft, total, map);
      sp.months.forEach(function (m) { put(need('new', kind, ar, m, m, monthLabel(m)), total, map); });
    }
    // ②旧分類: 4〜8月は旧GS（旧の行のまま）・9月からは新GS を旧の行へ（部門別は ＳＭ外 の2行も）。次の年度からは旧GS が無いので、4月から新GS を旧の行へ
    function oldTables(ar, kind, total) {
      if (sp.start) put(need('old', kind, ar, sp.from, sp.firstTo, firstLabel), total, null);
      (sp.start ? sp.months : [sp.firstTo].concat(sp.months)).forEach(function (m) {
        put(need('new', kind, ar, m, m, monthLabel(m)), total, product === 'bumon' ? OLD_MAP : SOUZAI_MAP);
        if (product === 'bumon') put(need('new', 'smgai', ar, m, m, monthLabel(m) + '（ＳＭ外）'), 'sum', SMGAI_MAP, true);
      });
    }
    function extraTables(prodKind) {
      sp.extra.forEach(function (e) { // その年度に足す店だけ
        if ((e.sheets || []).indexOf(area) < 0) return;
        var eFirstTo = String(period.fy) + e.firstTo;
        if (gen === 'old') { // 旧GS の4〜8月の累計に、閉じた店も入っている → 9月から閉店の月まで（旧の行のまま）
          sp.months.forEach(function (m) { if (m <= eFirstTo) put(need(e.gen, 'bumon', e.area, m, m, monthLabel(m)), prodKind === 'souzai' ? 'sum' : 'row', null); });
          return;
        }
        var mk = function (from, to, sign, label) {
          var k = slotKey(e.gen, 'bumon', e.area, from, to), rec = stored[k];
          out.needed.push(k);
          if (!rec) { out.missing.push(e.area + '・部門別・' + label + '（' + S.GEN_LABEL[e.gen] + '）'); return; }
          var t = { label: e.area + ' ' + label, rows: rowsOfSlot(rec), total: prodKind === 'souzai' ? 'sum' : 'row', sign: sign, src: e.gen };
          if (prodKind === 'bumon') { t.map = {}; t.map[extraKey(e)] = ['total']; t.keepMapped = true; }
          out.tables.push(t);
        };
        if (period.to >= eFirstTo) mk(sp.from, eFirstTo, 1, monthLabel(sp.from) + '〜' + monthLabel(eFirstTo));
        else { // 8月の★: 4月〜9月の累計 − 9月
          mk(sp.from, eFirstTo, 1, monthLabel(sp.from) + '〜' + monthLabel(eFirstTo));
          mk(eFirstTo, eFirstTo, -1, monthLabel(eFirstTo) + '（引く）');
        }
      });
    }
    if (product === 'bumon') {
      if (gen === 'old') oldTables(area, 'bumon', 'row'); else areaTables(area, 'bumon', 'row', null);
      extraTables('bumon');
    } else {
      if (a.souzaiFrom === 'areas') {
        targets.areas.forEach(function (o) { if (o.area === area) return; var sub = sourcesFor(targets, stored, gen, 'souzai', o.area, period); out.tables = out.tables.concat(sub.tables); out.missing = out.missing.concat(sub.missing); out.needed = out.needed.concat(sub.needed); });
        return out;
      }
      var kind = a.souzaiFrom === 'bumon' ? 'bumon' : 'souzai';
      if (gen === 'old') oldTables(area, kind, 'sum'); else areaTables(area, kind, 'sum', SOUZAI_MAP);
      extraTables('souzai');
    }
    return out;
  }
  /** 作る月（period）の★（2つの本・6エリア）に要る置き場の鍵の並び（重なりなし・足す順） */
  function neededSlots(targets, period, gen) {
    var seen = {}, out = [];
    targets.areas.forEach(function (a) {
      ['bumon', 'souzai'].forEach(function (p) {
        sourcesFor(targets, {}, gen || 'new', p, a.area, period).needed.forEach(function (k) { if (!seen[k]) { seen[k] = true; out.push(k); } });
      });
    });
    return out;
  }
  function extraKey(e) { return KEY(e.area, extraItem(e)); }
  function extraItem(e) { return '旧分類' + (e.closed ? '・' + e.closed : ''); }

  // 0.4.9: 按分の行の見分け方（principles_gs_export_addup）: 同じ部門の行どうしで、粗利率が 0.5 ポイント以内・1点単価が 3% 以内（売上 100万円以上の行）。
  //   按分は金額と粗利を同じ割合で分けるので粗利率がそろう（点数は店ごとの丸めで少しずれる）。本物の令和8年度4〜8月: 5エリアで 46 行・ほかの部門の行は当たらない（2026-12-07）
  var EST = { minSales: 1e6, unit: 0.03, margin: 0.5 };
  /** 足す表（estFirst の表＝はじめの年度の4〜8月）から、按分した推定の行の鍵 → { 鍵: true } */
  function estimatedKeys(tables) {
    var out = {};
    tables.forEach(function (t) {
      if (!t.estFirst) return;
      var by = {};
      t.rows.forEach(function (x) {
        if (x.key === 'total') return;
        var sales = x.values['売上）金額'], pts = x.values['売上）点数'], gross = x.values['粗利）金額'];
        if (!isNum(sales) || sales < EST.minSales || !isNum(pts) || pts <= 0 || !isNum(gross)) return;
        (by[norm(x.group)] = by[norm(x.group)] || []).push({ key: x.key, unit: sales / pts, margin: gross / sales * 100 });
      });
      Object.keys(by).forEach(function (g) {
        var c = by[g];
        c.forEach(function (x) { if (c.some(function (y) { return y !== x && Math.abs(x.unit / y.unit - 1) <= EST.unit && Math.abs(x.margin - y.margin) <= EST.margin; })) out[x.key] = true; });
      });
    });
    return out;
  }
  /** 表の上の注記（印のある行があるときだけ） */
  function estimateNote(targets, period) {
    var sp = spanOf(targets, period);
    return '(推定)の行: ' + monthLabel(sp.from) + '〜' + monthLabel(sp.firstTo) + 'の数は GS が旧分類から按分した推定です。行の前年比・単価・粗利率は比べず、部門の計で比べてください。';
  }

  /** 部門別のシートの行の組み（そのエリアに数がある行・書き出しの並び）→ layout の spec（est: 按分した推定の行の鍵・note: 表の上の注記） */
  function bumonLayoutSpec(targets, tables, area, period, est) {
    var groups = [], gi = {};
    tables.forEach(function (t) {
      if (t.keepMapped) return; // 足す店は別の1行
      t.rows.forEach(function (x) {
        if (x.key === 'total') return;
        var has = K.SUMMABLE.some(function (f) { return isNum(x.values[f]) && x.values[f] !== 0; });
        if (!has) return;
        var g = gi[norm(x.group)];
        if (!g) { g = gi[norm(x.group)] = { name: x.group, items: [], seen: {} }; groups.push(g); }
        if (!g.seen[norm(x.item)]) { g.seen[norm(x.item)] = true; g.items.push(x.item); }
      });
    });
    var extra = (period ? S.yearOf(targets, period.fy).extra : (targets.extra || [])).filter(function (e) { return (e.sheets || []).indexOf(area) >= 0; }).map(function (e) { return { group: e.area, item: extraItem(e) }; });
    var spec = { groups: groups.map(function (g) { return { name: g.name, items: g.items }; }), extra: extra };
    if (est && period) {
      var marked = {};
      groups.forEach(function (g) { g.items.forEach(function (i) { var k = KEY(g.name, i); if (est[k]) marked[k] = true; }); });
      if (Object.keys(marked).length) { spec.est = marked; spec.note = estimateNote(targets, period); }
    }
    return spec;
  }

  /** 作る本のファイル名 */
  function fileName(product, gen, period) {
    return product === 'bumon'
      ? 'R' + K.pad2(period.reiwaFy) + '.' + period.range + '月販売実績表（部門別・' + GEN_FILE[gen] + '）.xlsx'
      : '令和' + period.reiwaFy + '年度' + period.range + '月惣菜販売実績表（' + GEN_FILE[gen] + '）.xlsx';
  }

  /** ②旧分類: 置き換えの表に無い新の行で、数が入っている物（入れる先が決まっていない） */
  function unknownNewRows(tables) {
    var out = [];
    tables.forEach(function (t) {
      if (t.src !== 'new') return;
      t.rows.forEach(function (x) {
        if (x.key === 'total' || KNOWN_NEW[x.key] || POOL_FROM[norm(x.group)]) return;
        if (!K.SUMMABLE.some(function (f) { return isNum(x.values[f]) && x.values[f] !== 0; })) return;
        if (out.indexOf(x.label) < 0) out.push(x.label);
      });
    });
    return out;
  }
  /** ②旧分類の部門の計（動いた行の部門）: 表ごとに、その部門の行を全部まとめる（旧GS は旧の部門・新GS は新の部門・ＳＭ外 は入れない） */
  function poolTables(tables) {
    return tables.map(function (t) {
      var map = {};
      MOVED.forEach(function (m) {
        var g = norm(t.src === 'old' ? m.group : m.from);
        map['pool|' + norm(m.group)] = t.src === 'smgai' ? [] : t.rows.filter(function (x) { return x.key !== 'total' && norm(x.group) === g; }).map(function (x) { return x.key; });
      });
      return Object.assign({}, t, { map: map, keepMapped: true, total: 'sum' });
    });
  }
  /** ②旧分類の部門別の値の表（ひな形の 40 行のまま）。9月からの月があれば、動いた行を空にして、部門の計を足した値で入れる */
  function oldBumonTable(x, keys, period) {
    var res = A.sumTables(x.tables, keys, { unitPrev: 'prevPoints' });
    var table = { product: 'bumon_c', area: x.area, period: period, rows: res.rows };
    if (!x.tables.some(function (t) { return t.src !== 'old'; })) return { table: table, res: res };
    var nulls = {}; K.FIELDS_062C.slice(2).forEach(function (f) { nulls[f] = null; });
    table.rows = res.rows.map(function (r) { return BLANK[r.key] ? Object.assign({}, r, { values: Object.assign({}, nulls), fmts: {}, note: MOVED_NOTE }) : r; });
    var pk = MOVED.map(function (m) { return 'pool|' + norm(m.group); });
    var pr = A.sumTables(poolTables(x.tables), pk, { unitPrev: 'prevPoints' });
    table.subtotals = {}; MOVED.forEach(function (m, i) { table.subtotals[norm(m.group)] = pr.rows[i].values; });
    return { table: table, res: res };
  }

  /**
   * 作る: opts { targets, stored: { key: 置き場の数 }, period（kinds.periodOf）, gen: 'new'|'old', templates: { bumon_c, souzai_c }（bytes）, compress, when, keepViews }
   *   → { ok, gen, stop: 字, missing: [足りない書き出し…], books: { bumon: { bytes, fileName, sheets, views }, souzai: {...} }, notes, wide }
   *   keepViews: シートの中身（books.js の view）も返す（画面で Excel と同じ見た目に描く）
   */
  async function makeBooks(opts) {
    var gen = opts.gen === 'old' ? 'old' : 'new', t = opts.targets, period = opts.period;
    var plan = { bumon: [], souzai: [] }, missing = [];
    t.areas.forEach(function (a) {
      ['bumon', 'souzai'].forEach(function (p) {
        var src = sourcesFor(t, opts.stored, gen, p, a.area, period);
        missing = missing.concat(src.missing);
        plan[p].push({ area: a.area, tables: src.tables });
      });
    });
    missing = missing.filter(function (x, i) { return missing.indexOf(x) === i; });
    if (missing.length) return { ok: false, gen: gen, missing: missing, stop: '足りない書き出しがあります: ' + missing.join('、') + '。' };
    if (gen === 'old') {
      var unk = unknownNewRows([].concat.apply([], plan.bumon.map(function (x) { return x.tables; })));
      if (unk.length) return { ok: false, gen: gen, stop: '新GS の行「' + unk.join('」「') + '」に数があります。②旧分類で旧の行のどこへ入れるかが決まっていないので、作りません（入れる先を決めてから作ります）。' };
    }
    var out = { ok: true, gen: gen, books: {}, notes: [], wide: [] };
    var souzaiKeys = SOUZAI_ROWS.map(function (r) { return KEY(r[0], r[1]); }).concat(['total']);
    if (gen === 'old' && plan.bumon.some(function (x) { return x.tables.some(function (tb) { return tb.src !== 'old'; }); })) {
      var yrN = S.yearOf(t, period.fy);
      out.notes.push((yrN.start ? (Number(yrN.firstTo) + 1) + '月からは、' : '') + '新GS の数を旧の行へ置き換えています。新旧で中身が動いた ' + MOVED.map(function (m) { return m.blank.join('・'); }).join('・') + ' の行は振り分けられないので空にし（薄い色と「' + MOVED_NOTE + '」）、' + MOVED.map(function (m) { return m.group + '計'; }).join('・') + 'に入れています。');
    }
    // ①: 按分した推定の行（エリアごと）。ほかのエリアの和のエリア（souzaiFrom 'areas'）は、自分の分と、ほかのエリアの分を合わせる（按分の数を含むので）
    var est = {};
    if (gen === 'new') {
      plan.bumon.forEach(function (x) { est[x.area] = estimatedKeys(x.tables); });
      plan.bumon.forEach(function (x) {
        if (S.areaSpec(t, x.area).souzaiFrom !== 'areas') return;
        var u = Object.assign({}, est[x.area]);
        plan.bumon.forEach(function (o) { if (o.area !== x.area) Object.keys(est[o.area]).forEach(function (k) { u[k] = true; }); });
        est[x.area] = u;
      });
    }
    var sheetsB = plan.bumon.map(function (x) {
      if (gen === 'old') return { name: K.sheetName(x.area), table: function (keys) {
        var r = oldBumonTable(x, keys, period);
        out.notes = out.notes.concat(r.res.notes.map(function (n) { return x.area + '（部門別）: ' + n; })); out.wide = out.wide.concat(r.res.wide);
        return r.table;
      } };
      var spec = bumonLayoutSpec(t, x.tables, x.area, period, est[x.area]);
      return { name: K.sheetName(x.area), layout: spec, table: function (keys) {
        var res = A.sumTables(x.tables, keys, { unitPrev: 'prevPoints' });
        out.notes = out.notes.concat(res.notes.map(function (n) { return x.area + '（部門別）: ' + n; })); out.wide = out.wide.concat(res.wide);
        return { product: 'bumon_c', area: x.area, period: period, rows: res.rows, lead: spec.note || null };
      } };
    });
    var sheetsS = plan.souzai.map(function (x) {
      var res = A.sumTables(x.tables, souzaiKeys, { unitPrev: 'prevPoints' });
      out.notes = out.notes.concat(res.notes.map(function (n) { return x.area + '（惣菜）: ' + n; }));
      return { name: K.sheetName(x.area), table: { product: 'souzai_c', area: x.area, period: period, rows: res.rows } };
    });
    var b = await BK.buildBook(opts.templates.bumon_c, sheetsB, { compress: opts.compress, when: opts.when, keepViews: opts.keepViews });
    out.books.bumon = { bytes: b.bytes, fileName: fileName('bumon', gen, period), sheets: b.sheets, views: b.views };
    var s = await BK.buildBook(opts.templates.souzai_c, sheetsS, { compress: opts.compress, when: opts.when, keepViews: opts.keepViews });
    out.books.souzai = { bytes: s.bytes, fileName: fileName('souzai', gen, period), sheets: s.sheets, views: s.views };
    return out;
  }

  var api = { MOVED_NOTE: MOVED_NOTE, FIELDS: FIELDS, OLD_FROM_NEW: OLD_FROM_NEW, SMGAI_TO_OLD: SMGAI_TO_OLD, MOVED: MOVED, GEN_FILE: GEN_FILE, toSlot: toSlot, rowsOfSlot: rowsOfSlot, slotKey: slotKey, spanOf: spanOf, sourcesFor: sourcesFor, neededSlots: neededSlots, bumonLayoutSpec: bumonLayoutSpec, estimatedKeys: estimatedKeys, EST: EST, fileName: fileName, makeBooks: makeBooks, extraKey: extraKey };
  if (isNode) module.exports = api; else root.YakuinStars = api;
})(typeof window !== 'undefined' ? window : globalThis);
