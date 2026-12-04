// 0.4.0 の★の組み立て（6エリアのシート × 部門別・惣菜の2つの本）: 窓口に覚えた置き場（slot）の数から、どの表を足すかを決めて本を作る。
//   置き場の数の形（窓口とやり取りする形）: { key, gen, kind, area, from, to, span, outputAt, cond, fields: [数の列の名前…], rows: [{ g2, g3, v: [数…] }] }
//   ①新分類（gen 'new'）の★:
//   - 部門別: エリアの新GS の部門別（4月〜8月の累計＋9月から1か月ずつ）を足す。行は、そのエリアに数がある行だけ（書き出しの並び）・部門の計は2行以上の部門に付ける
//     足す店（途中の月で閉じた店・新GS に無い）は、旧GS の店の書き出しをその店の1行で足し、総合計にも入れる（どのエリアに足すかは窓口の条件）
//   - 惣菜: 見本の3行（惣菜＝温惣菜＋冷惣菜・米飯・惣菜資材）。北東北・宮城・山形は惣菜の書き出し（店を絞る）、首都圏・北関東は部門別の書き出しの惣菜の行、
//     東日本は5エリアの惣菜の和（見本の東日本の店の並びと同じ）。足す店のあるエリアには、その店の惣菜の行（旧GS の 惣菜・米飯・惣菜資材）を足す
//   - 閉店の月より前の月の★の足す店は、閉店の月までの累計から閉店の月を引いて出す（例: 9月閉店なら 8月＝4〜9月 − 9月）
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
    var fy = String(period.fy), firstTo = fy + targets.first.to;
    var to = period.to;
    if (to < firstTo) return { ok: false, why: '4月〜' + Number(targets.first.to) + '月の累計を、はじめに入れて始めました。' + period.m + '月の★は作れません（' + Number(targets.first.to) + '月から作れます）。' };
    var months = []; for (var ym = ymAdd(firstTo, 1); ym <= to; ym = ymAdd(ym, 1)) months.push(ym);
    return { ok: true, from: fy + '04', firstTo: firstTo, months: months };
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
    function need(kind, ar, from, to, label) {
      var k = slotKey(gen, kind, ar, from, to), rec = stored[k];
      out.needed.push(k);
      if (!rec) { out.missing.push(ar + '・' + S.KIND_LABEL[kind] + '・' + (from === to ? monthLabel(to) : monthLabel(from) + '〜' + monthLabel(to)) + '（' + S.GEN_LABEL[gen] + '）'); return null; }
      return { label: ar + ' ' + label, rows: rowsOfSlot(rec) };
    }
    function areaTables(ar, kind, total, map) {
      [[sp.from, sp.firstTo, monthLabel(sp.from) + '〜' + monthLabel(sp.firstTo)]].concat(sp.months.map(function (m) { return [m, m, monthLabel(m)]; })).forEach(function (p) {
        var t = need(kind, ar, p[0], p[1], p[2]);
        if (t) { t.total = total; if (map) t.map = map; out.tables.push(t); }
      });
    }
    function extraTables(prodKind) {
      (targets.extra || []).forEach(function (e) {
        if ((e.sheets || []).indexOf(area) < 0) return;
        var eFirstTo = String(period.fy) + e.firstTo;
        var mk = function (from, to, sign, label) {
          var k = slotKey(e.gen, 'bumon', e.area, from, to), rec = stored[k];
          out.needed.push(k);
          if (!rec) { out.missing.push(e.area + '・部門別・' + label + '（' + S.GEN_LABEL[e.gen] + '）'); return; }
          var t = { label: e.area + ' ' + label, rows: rowsOfSlot(rec), total: prodKind === 'souzai' ? 'sum' : 'row', sign: sign };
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
      areaTables(area, 'bumon', 'row', null);
      if (gen === 'new') extraTables('bumon');
    } else {
      if (a.souzaiFrom === 'areas') {
        targets.areas.forEach(function (o) { if (o.area === area) return; var sub = sourcesFor(targets, stored, gen, 'souzai', o.area, period); out.tables = out.tables.concat(sub.tables); out.missing = out.missing.concat(sub.missing); out.needed = out.needed.concat(sub.needed); });
        return out;
      }
      areaTables(area, a.souzaiFrom === 'bumon' ? 'bumon' : 'souzai', 'sum', gen === 'new' ? SOUZAI_MAP : null);
      if (gen === 'new') extraTables('souzai');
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

  /** 部門別のシートの行の組み（そのエリアに数がある行・書き出しの並び）→ layout の spec */
  function bumonLayoutSpec(targets, tables, area) {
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
    var extra = (targets.extra || []).filter(function (e) { return (e.sheets || []).indexOf(area) >= 0; }).map(function (e) { return { group: e.area, item: extraItem(e) }; });
    return { groups: groups.map(function (g) { return { name: g.name, items: g.items }; }), extra: extra };
  }

  /** 作る本のファイル名 */
  function fileName(product, gen, period) {
    return product === 'bumon'
      ? 'R' + K.pad2(period.reiwaFy) + '.' + period.range + '月販売実績表（部門別・' + GEN_FILE[gen] + '）.xlsx'
      : '令和' + period.reiwaFy + '年度' + period.range + '月惣菜販売実績表（' + GEN_FILE[gen] + '）.xlsx';
  }

  /**
   * 作る: opts { targets, stored: { key: 置き場の数 }, period（kinds.periodOf）, gen: 'new', templates: { bumon_c, souzai_c }（bytes）, compress, when }
   *   → { ok, stop: 字, missing: [足りない書き出し…], books: { bumon: { bytes, fileName, sheets }, souzai: {...} } }
   */
  async function makeBooks(opts) {
    var gen = opts.gen || 'new', t = opts.targets, period = opts.period;
    if (gen !== 'new') return { ok: false, stop: '旧分類（②）の★は、まだ作れません。' };
    var plan = { bumon: [], souzai: [] }, missing = [];
    t.areas.forEach(function (a) {
      ['bumon', 'souzai'].forEach(function (p) {
        var src = sourcesFor(t, opts.stored, gen, p, a.area, period);
        missing = missing.concat(src.missing);
        plan[p].push({ area: a.area, tables: src.tables });
      });
    });
    missing = missing.filter(function (x, i) { return missing.indexOf(x) === i; });
    if (missing.length) return { ok: false, missing: missing, stop: '足りない書き出しがあります: ' + missing.join('、') + '。' };
    var out = { ok: true, books: {}, notes: [], wide: [] };
    var souzaiKeys = SOUZAI_ROWS.map(function (r) { return KEY(r[0], r[1]); }).concat(['total']);
    var sheetsB = plan.bumon.map(function (x) {
      return { name: K.sheetName(x.area), layout: bumonLayoutSpec(t, x.tables, x.area), table: function (keys) {
        var res = A.sumTables(x.tables, keys, { unitPrev: 'prevPoints' });
        out.notes = out.notes.concat(res.notes.map(function (n) { return x.area + '（部門別）: ' + n; })); out.wide = out.wide.concat(res.wide);
        return { product: 'bumon_c', area: x.area, period: period, rows: res.rows };
      } };
    });
    var sheetsS = plan.souzai.map(function (x) {
      var res = A.sumTables(x.tables, souzaiKeys, { unitPrev: 'prevPoints' });
      out.notes = out.notes.concat(res.notes.map(function (n) { return x.area + '（惣菜）: ' + n; }));
      return { name: K.sheetName(x.area), table: { product: 'souzai_c', area: x.area, period: period, rows: res.rows } };
    });
    var b = await BK.buildBook(opts.templates.bumon_c, sheetsB, { compress: opts.compress, when: opts.when });
    out.books.bumon = { bytes: b.bytes, fileName: fileName('bumon', gen, period), sheets: b.sheets };
    var s = await BK.buildBook(opts.templates.souzai_c, sheetsS, { compress: opts.compress, when: opts.when });
    out.books.souzai = { bytes: s.bytes, fileName: fileName('souzai', gen, period), sheets: s.sheets };
    return out;
  }

  var api = { FIELDS: FIELDS, toSlot: toSlot, rowsOfSlot: rowsOfSlot, slotKey: slotKey, spanOf: spanOf, sourcesFor: sourcesFor, neededSlots: neededSlots, bumonLayoutSpec: bumonLayoutSpec, fileName: fileName, makeBooks: makeBooks, extraKey: extraKey };
  if (isNode) module.exports = api; else root.YakuinStars = api;
})(typeof window !== 'undefined' ? window : globalThis);
