// 本の組み立て（0.5.1・部門別・惣菜の2つの本）: 窓口に覚えた置き場（slot）の数から、どの表を足すかを決めて本を作る。
//   1つの本＝6エリア × 2枚（エリアの順に「単月」「累計」が交互・2026-12-14 PO）。0.5.0 で②旧分類の本はやめた（PO「旧分類はもう不要」）。
//   置き場の数の形（窓口とやり取りする形）: { key, gen, kind, area, from, to, span, outputAt, cond, fields: [数の列の名前…], rows: [{ g2, g3, v: [数…] }] }
//   - 部門別: エリアの新GS の部門別。行は、そのエリアに数がある行だけ（書き出しの並び）・部門の計は2行以上の部門に付ける。単月と累計は同じ行（見比べやすい）
//     足す店（途中の月で閉じた店・新GS に無い）は、旧GS の店の書き出しをその店の1行で足し、総合計にも入れる（どのエリアに足すかは窓口の条件）
//   - 惣菜: 見本の3行（惣菜＝温惣菜＋冷惣菜・米飯・惣菜資材）。北東北・宮城・山形は惣菜の書き出し（店を絞る）、首都圏・北関東は部門別の書き出しの惣菜の行、
//     東日本は5エリアの惣菜の和（見本の東日本の店の並びと同じ）。足す店のあるエリアには、その店の惣菜の行（旧GS の 惣菜・米飯・惣菜資材）を足す
//   累計（4月から作る月まで）:
//   - はじめの年度（令和8年度）: 4月から1か月ずつ（0.5.1: GS が前の月の前年を直しても、単月の和と累計が合う・PO 2026-12-14）。
//     4〜8月の1か月分が1つでも欠けたエリアだけ、8月からあとは「4〜8月の累計の1本＋9月から1か月ずつ」
//     足す店も同じ（閉店の月まで1か月ずつ）。欠けたときだけ、9月からあとは「4〜9月の累計」、8月は「4〜9月 − 9月」
//   - 次の年度からは、4月から新GS の1か月ずつを足す（はじめの累計も足す店も無い・0.4.7）
//   単月（作る月の1か月分）: エリアの新GS のその月の1本（＋足す店の、閉店の月までの その月の1本）。はじめの年度の4〜8月も、その月の1本で作る（0.5.0）
//   0.4.9: 部門別で、はじめの年度の4〜8月（新GS で取り直した月）に GS が旧の行の数を按分した行には、名前に「(推定)」と、表の上に注記1行（estimatedKeys）
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var K = isNode ? require('./kinds.js') : root.YakuinKinds;
  var A = isNode ? require('./addup.js') : root.YakuinAddup;
  var R = isNode ? require('./reports.js') : root.YakuinReports;
  var S = isNode ? require('./slots.js') : root.YakuinSlots;
  var BK = isNode ? require('./books.js') : root.YakuinBooks;
  var norm = R.norm;

  var FIELDS = K.FIELDS_062C.slice(2); // 置き場に覚える数の列（20）
  var SOUZAI_ROWS = [['惣菜', '惣菜'], ['惣菜', '米飯'], ['惣菜', '惣菜資材']];
  var KEY = function (g, i) { return norm(g) + '|' + norm(i); };
  var SOUZAI_MAP = {}; SOUZAI_MAP[KEY('惣菜', '惣菜')] = [KEY('惣菜', '温惣菜'), KEY('惣菜', '冷惣菜')];
  var MODES = ['month', 'cum']; // シートの並び＝エリアごとに 単月 → 累計（PO 2026-12-14）
  var MODE_NAME = { month: '単月', cum: '累計' };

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
  function spanLabel(from, to) { return from === to ? monthLabel(to) : monthLabel(from) + '〜' + monthLabel(to); }
  function monthsOf(from, to) { var out = []; for (var ym = from; ym <= to; ym = ymAdd(ym, 1)) out.push(ym); return out; }

  /**
   * 作る月（period）の累計の組み → { ok, from, firstTo, first: { from, to }|null（はじめの1本）, months: [そのあとの1か月ずつ], start, extra }
   *   はじめの年度で作る月が はじめの累計の終わりより前なら、first は無く、4月から1か月ずつ（0.5.0）
   *   ほかの年度は firstTo＝4月（4月の1か月分の置き場が、はじめの1本）
   */
  function spanOf(targets, period) {
    var fy = String(period.fy), yr = S.yearOf(targets, period.fy), from = fy + '04', firstTo = fy + yr.firstTo, to = period.to;
    var out = { ok: true, from: from, firstTo: firstTo, start: yr.start, extra: yr.extra };
    if (to < firstTo) { out.first = null; out.months = monthsOf(from, to); }
    else { out.first = { from: from, to: firstTo }; out.months = to > firstTo ? monthsOf(ymAdd(firstTo, 1), to) : []; }
    return out;
  }

  /**
   * あるエリア・作る物・単月か累計かの、足す表の並び → { tables: [...], missing: [字…], needed: [要る置き場の鍵…（ある物も）] }
   *   product: 'bumon' | 'souzai'。mode: 'month'（単月）| 'cum'（累計・既定）。stored: { key: 置き場の数 }。keysOnly: 要る物を数えるだけ（tables は空・中身を読まない）
   */
  function sourcesFor(targets, stored, product, area, period, mode, keysOnly) {
    mode = mode === 'month' ? 'month' : 'cum';
    var sp = spanOf(targets, period);
    var a = S.areaSpec(targets, area);
    var out = { tables: [], missing: [], needed: [] };
    function need(gen, kind, ar, from, to) {
      var k = slotKey(gen, kind, ar, from, to), rec = stored[k];
      out.needed.push(k);
      if (!rec) { out.missing.push(ar + '・' + S.KIND_LABEL[kind] + '・' + spanLabel(from, to) + '（' + S.GEN_LABEL[gen] + '）'); return null; }
      if (keysOnly) return null; // 要る物を数えるだけ（中身は読まない）
      return { label: ar + ' ' + spanLabel(from, to), rows: rowsOfSlot(rec), src: gen };
    }
    function put(t, total, map, est) { if (!t) return; t.total = total; if (map) t.map = map; t.estFirst = est; out.tables.push(t); }
    // はじめの年度の4〜8月（新分類へ切り替える前の月を新GS で取り直した物）か（estimatedKeys の印）
    function estOf(to) { return !!sp.start && to <= sp.firstTo; }
    // 0.5.1: 1か月分が from〜to の全部の月にあるか（あれば累計も1か月ずつを足す＝単月の和と累計がいつも合う。欠けたときだけ累計の1本）
    function allMonths(gen, kind, ar, from, to) { return monthsOf(from, to).every(function (m) { return !!stored[slotKey(gen, kind, ar, m, m)]; }); }
    function areaTables(ar, kind, total, map) {
      if (mode === 'month') { put(need('new', kind, ar, period.to, period.to), total, map, estOf(period.to)); return; }
      var ms = sp.months;
      if (sp.first) {
        if (allMonths('new', kind, ar, sp.first.from, sp.first.to)) ms = monthsOf(sp.first.from, sp.first.to).concat(ms);
        else put(need('new', kind, ar, sp.first.from, sp.first.to), total, map, !!sp.start);
      }
      ms.forEach(function (m) { put(need('new', kind, ar, m, m), total, map, estOf(m)); });
    }
    function extraTables(prodKind) {
      sp.extra.forEach(function (e) { // その年度に足す店だけ
        if ((e.sheets || []).indexOf(area) < 0) return;
        var eFirstTo = String(period.fy) + e.firstTo;
        var mk = function (from, to, sign) {
          var k = slotKey(e.gen, 'bumon', e.area, from, to), rec = stored[k], label = spanLabel(from, to) + (sign < 0 ? '（引く）' : '');
          out.needed.push(k);
          if (!rec) { out.missing.push(e.area + '・部門別・' + spanLabel(from, to) + '（' + S.GEN_LABEL[e.gen] + '）'); return; }
          if (keysOnly) return;
          var t = { label: e.area + ' ' + label, rows: rowsOfSlot(rec), total: prodKind === 'souzai' ? 'sum' : 'row', sign: sign, src: e.gen };
          if (prodKind === 'bumon') { t.map = {}; t.map[extraKey(e)] = ['total']; t.keepMapped = true; }
          out.tables.push(t);
        };
        if (mode === 'month') { if (period.to <= eFirstTo) mk(period.to, period.to, 1); return; } // 閉店の月まで
        if (!sp.first) { sp.months.forEach(function (m) { mk(m, m, 1); }); return; } // 8月より前: 4月から1か月ずつ
        var eTo = period.to < eFirstTo ? period.to : eFirstTo;
        if (allMonths(e.gen, 'bumon', e.area, sp.from, eTo)) { monthsOf(sp.from, eTo).forEach(function (m) { mk(m, m, 1); }); return; } // 0.5.1: 閉店の月まで1か月ずつ
        mk(sp.from, eFirstTo, 1);
        if (period.to < eFirstTo) mk(eFirstTo, eFirstTo, -1); // 8月の累計: 4月〜9月の累計 − 9月
      });
    }
    if (product === 'bumon') {
      areaTables(area, 'bumon', 'row', null);
      extraTables('bumon');
    } else {
      if (a.souzaiFrom === 'areas') {
        targets.areas.forEach(function (o) { if (o.area === area) return; var sub = sourcesFor(targets, stored, 'souzai', o.area, period, mode, keysOnly); out.tables = out.tables.concat(sub.tables); out.missing = out.missing.concat(sub.missing); out.needed = out.needed.concat(sub.needed); });
        return out;
      }
      areaTables(area, a.souzaiFrom === 'bumon' ? 'bumon' : 'souzai', 'sum', SOUZAI_MAP);
      extraTables('souzai');
    }
    return out;
  }
  /**
   * 作る月（period）の2つの本（6エリアの単月と累計）に要る置き場の鍵の並び（重なりなし・足す順）
   *   stored（入っている置き場）を渡すと、はじめの累計の月の1か月分がそろったエリアは、累計の1本の代わりに1か月ずつ（0.5.1）
   */
  function neededSlots(targets, period, stored) {
    var seen = {}, out = [];
    targets.areas.forEach(function (a) {
      ['bumon', 'souzai'].forEach(function (p) {
        MODES.forEach(function (md) {
          sourcesFor(targets, stored || {}, p, a.area, period, md, true).needed.forEach(function (k) { if (!seen[k]) { seen[k] = true; out.push(k); } });
        });
      });
    });
    return out;
  }
  function extraKey(e) { return KEY(e.area, extraItem(e)); }
  function extraItem(e) { return '旧分類' + (e.closed ? '・' + e.closed : ''); }

  // 0.4.9: 按分の行の見分け方（principles_gs_export_addup）: 同じ部門の行どうしで、粗利率が 0.5 ポイント以内・1点単価が 3% 以内（売上 100万円以上の行）。
  //   按分は金額と粗利を同じ割合で分けるので粗利率がそろう（点数は店ごとの丸めで少しずれる）。本物の令和8年度4〜8月: 5エリアで 46 行・ほかの部門の行は当たらない（2026-12-07）
  var EST = { minSales: 1e6, unit: 0.03, margin: 0.5 };
  /**
   * 足す表（estFirst の表＝はじめの年度の4〜8月）から、按分した推定の行の鍵 → { 鍵: true }
   *   0.5.1: estFirst の表を行ごとに足してから見る（4〜8月の1か月分を足した累計でも、累計の1本で見たときと同じ行に当たる）
   */
  function estimatedKeys(tables) {
    var out = {}, sum = {}, order = [];
    tables.forEach(function (t) {
      if (!t.estFirst) return;
      t.rows.forEach(function (x) {
        if (x.key === 'total') return;
        var s = sum[x.key];
        if (!s) { s = sum[x.key] = { key: x.key, group: x.group, sales: null, pts: null, gross: null }; order.push(s); }
        var v = x.values;
        if (isNum(v['売上）金額'])) s.sales += v['売上）金額']; // 空の月は足さない（null + 数 ＝ 数）
        if (isNum(v['売上）点数'])) s.pts += v['売上）点数'];
        if (isNum(v['粗利）金額'])) s.gross += v['粗利）金額'];
      });
    });
    var by = {};
    order.forEach(function (s) {
      if (!isNum(s.sales) || !isNum(s.pts) || !isNum(s.gross) || s.sales < EST.minSales || s.pts <= 0) return; // どの月も空の列がある行は見ない（前と同じ）
      (by[norm(s.group)] = by[norm(s.group)] || []).push({ key: s.key, unit: s.sales / s.pts, margin: s.gross / s.sales * 100 });
    });
    Object.keys(by).forEach(function (g) {
      var c = by[g];
      c.forEach(function (x) { if (c.some(function (y) { return y !== x && Math.abs(x.unit / y.unit - 1) <= EST.unit && Math.abs(x.margin - y.margin) <= EST.margin; })) out[x.key] = true; });
    });
    return out;
  }
  /** 表の上の注記（印のある行があるときだけ）。推定の月＝そのシートの月のうち、はじめの累計の終わり（8月）までの月 */
  function estimateNote(targets, period, mode) {
    var sp = spanOf(targets, period), end = period.to < sp.firstTo ? period.to : sp.firstTo;
    var span = mode === 'month' ? monthLabel(period.to) : spanLabel(sp.from, end);
    return '(推定)の行: ' + span + 'の数は GS が旧分類から按分した推定です。行の前年比・単価・粗利率は比べず、部門の計で比べてください。';
  }

  /** 部門別のシートの行の組み（rowTables＝行を決める表・そのエリアに数がある行・書き出しの並び）→ layout の spec（est: 按分した推定の行の鍵・note: 表の上の注記） */
  function bumonLayoutSpec(targets, rowTables, area, period, est, mode) {
    var groups = [], gi = {};
    function itemAt(g, name) { for (var i = 0; i < g.items.length; i++) if (norm(g.items[i]) === norm(name)) return i; return -1; }
    rowTables.forEach(function (t) {
      if (t.keepMapped) return; // 足す店は別の1行
      var rows = t.rows.filter(function (x) { return x.key !== 'total' && K.SUMMABLE.some(function (f) { return isNum(x.values[f]) && x.values[f] !== 0; }); });
      var prevG = null, prevItem = null;
      // 0.5.1: あとの表に初めて出た部門・行は、その表で前にある物のすぐ後ろへ（無ければ、後ろにある物のすぐ前へ）＝どの表も書き出しの並び（GS の分類の順）のまま
      rows.forEach(function (x, ix) {
        var g = gi[norm(x.group)];
        if (!g) {
          g = gi[norm(x.group)] = { name: x.group, items: [], seen: {} };
          var at = groups.length;
          if (prevG) at = groups.indexOf(prevG) + 1;
          else for (var j = ix + 1; j < rows.length; j++) { var h = gi[norm(rows[j].group)]; if (h && h !== g) { at = groups.indexOf(h); break; } }
          groups.splice(at, 0, g);
        }
        if (g !== prevG) { prevG = g; prevItem = null; }
        if (!g.seen[norm(x.item)]) {
          g.seen[norm(x.item)] = true;
          var pos = g.items.length;
          if (prevItem !== null) pos = itemAt(g, prevItem) + 1;
          else for (var k = ix + 1; k < rows.length && norm(rows[k].group) === norm(x.group); k++) { var q = itemAt(g, rows[k].item); if (q >= 0) { pos = q; break; } }
          g.items.splice(pos, 0, x.item);
        }
        prevItem = x.item;
      });
    });
    var extra = (period ? S.yearOf(targets, period.fy).extra : (targets.extra || [])).filter(function (e) { return (e.sheets || []).indexOf(area) >= 0; }).map(function (e) { return { group: e.area, item: extraItem(e) }; });
    var spec = { groups: groups.map(function (g) { return { name: g.name, items: g.items }; }), extra: extra };
    if (est && period) {
      var marked = {};
      groups.forEach(function (g) { g.items.forEach(function (i) { var k = KEY(g.name, i); if (est[k]) marked[k] = true; }); });
      if (Object.keys(marked).length) { spec.est = marked; spec.note = estimateNote(targets, period, mode); }
    }
    return spec;
  }

  /** 作る本のファイル名（中は、エリアごとに単月と累計のシート） */
  function fileName(product, period) {
    return product === 'bumon'
      ? 'R' + K.pad2(period.reiwaFy) + '.' + period.range + '月販売実績表（部門別）.xlsx'
      : '令和' + period.reiwaFy + '年度' + period.range + '月惣菜販売実績表.xlsx';
  }
  /** シートの名前（例: 首都圏 単月・首都圏 累計） */
  function sheetNameOf(area, mode) { return K.sheetName(area) + ' ' + MODE_NAME[mode]; }

  /**
   * 作る: opts { targets, stored: { key: 置き場の数 }, period（kinds.periodOf）, templates: { bumon_c, souzai_c }（bytes）, compress, when, keepViews }
   *   → { ok, stop: 字, missing: [足りない書き出し…], books: { bumon: { bytes, fileName, sheets, views }, souzai: {...} }, notes, wide }
   *   本のシート＝エリアの順に 単月・累計（sheets[i].area・sheets[i].mode）。keepViews: シートの中身（books.js の view）も返す（画面で Excel と同じ見た目に描く）
   */
  async function makeBooks(opts) {
    var t = opts.targets, period = opts.period;
    var plan = { bumon: [], souzai: [] }, missing = [];
    t.areas.forEach(function (a) {
      ['bumon', 'souzai'].forEach(function (p) {
        var x = { area: a.area };
        MODES.forEach(function (md) { var src = sourcesFor(t, opts.stored, p, a.area, period, md); missing = missing.concat(src.missing); x[md] = src.tables; });
        plan[p].push(x);
      });
    });
    missing = missing.filter(function (x, i) { return missing.indexOf(x) === i; });
    if (missing.length) return { ok: false, missing: missing, stop: '足りない書き出しがあります: ' + missing.join('、') + '。' };
    var out = { ok: true, books: {}, notes: [], wide: [] };
    var souzaiKeys = SOUZAI_ROWS.map(function (r) { return KEY(r[0], r[1]); }).concat(['total']);
    // 按分した推定の行（エリア・単月／累計ごと）。ほかのエリアの和のエリア（souzaiFrom 'areas'）は、自分の分と、ほかのエリアの分を合わせる（按分の数を含むので）
    var est = { month: {}, cum: {} };
    MODES.forEach(function (md) {
      plan.bumon.forEach(function (x) { est[md][x.area] = estimatedKeys(x[md]); });
      plan.bumon.forEach(function (x) {
        if (S.areaSpec(t, x.area).souzaiFrom !== 'areas') return;
        var u = Object.assign({}, est[md][x.area]);
        plan.bumon.forEach(function (o) { if (o.area !== x.area) Object.keys(est[md][o.area]).forEach(function (k) { u[k] = true; }); });
        est[md][x.area] = u;
      });
    });
    var sheetsB = [], sheetsS = [];
    plan.bumon.forEach(function (x) {
      var rowTables = x.cum.concat(x.month); // 単月と累計で同じ行（累計の並び・単月にだけ数がある行も落とさない）
      MODES.forEach(function (md) {
        var spec = bumonLayoutSpec(t, rowTables, x.area, period, est[md][x.area], md);
        sheetsB.push({ name: sheetNameOf(x.area, md), area: x.area, mode: md, layout: spec, title: md === 'month' ? K.monthTitle('bumon_c', period, x.area) : undefined, table: function (keys) {
          var res = A.sumTables(x[md], keys, { unitPrev: 'prevPoints' });
          out.notes = out.notes.concat(res.notes.map(function (n) { return x.area + '（部門別・' + MODE_NAME[md] + '）: ' + n; })); out.wide = out.wide.concat(res.wide);
          return { product: 'bumon_c', area: x.area, period: period, rows: res.rows, lead: spec.note || null };
        } });
      });
    });
    plan.souzai.forEach(function (x) {
      MODES.forEach(function (md) {
        var res = A.sumTables(x[md], souzaiKeys, { unitPrev: 'prevPoints' });
        out.notes = out.notes.concat(res.notes.map(function (n) { return x.area + '（惣菜・' + MODE_NAME[md] + '）: ' + n; }));
        sheetsS.push({ name: sheetNameOf(x.area, md), area: x.area, mode: md, title: md === 'month' ? K.monthTitle('souzai_c', period, x.area) : undefined, table: { product: 'souzai_c', area: x.area, period: period, rows: res.rows } });
      });
    });
    var mark = function (b, list) { b.sheets.forEach(function (s, i) { s.area = list[i].area; s.mode = list[i].mode; }); return b; };
    var b = mark(await BK.buildBook(opts.templates.bumon_c, sheetsB, { compress: opts.compress, when: opts.when, keepViews: opts.keepViews }), sheetsB);
    out.books.bumon = { bytes: b.bytes, fileName: fileName('bumon', period), sheets: b.sheets, views: b.views };
    var s = mark(await BK.buildBook(opts.templates.souzai_c, sheetsS, { compress: opts.compress, when: opts.when, keepViews: opts.keepViews }), sheetsS);
    out.books.souzai = { bytes: s.bytes, fileName: fileName('souzai', period), sheets: s.sheets, views: s.views };
    return out;
  }

  var api = { FIELDS: FIELDS, MODES: MODES, MODE_NAME: MODE_NAME, toSlot: toSlot, rowsOfSlot: rowsOfSlot, slotKey: slotKey, spanOf: spanOf, sourcesFor: sourcesFor, neededSlots: neededSlots, bumonLayoutSpec: bumonLayoutSpec, estimatedKeys: estimatedKeys, estimateNote: estimateNote, EST: EST, fileName: fileName, sheetNameOf: sheetNameOf, makeBooks: makeBooks, extraKey: extraKey };
  if (isNode) module.exports = api; else root.YakuinStars = api;
})(typeof window !== 'undefined' ? window : globalThis);
