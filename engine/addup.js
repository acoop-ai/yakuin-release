// 足し上げの決まり（1か所）: 前月の累計（4月〜前月）＋今月の単月 ＝ 今月の累計（4月〜今月）。
//   決まりは、GS（Dr.Sum）の書き出しの数から読み取った（tools/check_addup.js で、手元の本物 987 行・8,416 セルで確かめた）:
//   - 足せる列（金額・予算・前年・点数・前年同月売上数量・粗利の金額・予算・前年）は足す。両方とも空なら空
//   - 比（予算比・前年比・粗利の予算比・前年比）＝ 分子 ÷ 分母 × 100 を小数6けたで丸める。分母が空か0なら 0
//   - １点単価 ＝ 金額 ÷ 点数。分子が空か、点数が空か0なら空
//   - １点前年: GS の 06-2 の書き出しは「前年 ÷ 今年の点数」（unitPrev 'points'・書き出しを確かめるときだけ使う）。
//     ★は「前年 ÷ 前年の点数」で計算し直す（unitPrev 'prevPoints'・決めた答え 2026-12-02・部門の計の行の式 H÷L と同じ意味）
//   - 買上点数 ＝ 点数 ÷ 客数、買上点数前年 ＝ 前年同月売上数量 ÷ 前年の客数（小数6けた）。客数は書き出しの 部門客数・前年同月部門客数 をそのまま使う
//     （2026-12 の22列の書き出し・本物 52 本で、分類の行を足すと総合計・点数 ÷ 部門客数 ＝ 買上点数 を確かめた）。
//     20列の古い書き出し（部門客数が無い・空）だけ、買上点数から起こす（客数 ＝ 点数 ÷ 買上点数 に当たる整数）
//   - 比の表示形式（赤字か）: 分母が空か0なら「[>100]##0.0"%";[Red]##0.0"%"」、100 より大きければ「##0.0"%"」、ほかは「[Red]##0.0"%"」
//   🔶 見立て: ちょうど 100 の比の色（手元に例が無い・赤にする）／分子が0（空でない）のときの単価（0 にする）
(function (root) {
  'use strict';
  var SUMMABLE = ['売上）金額', '売上）予算', '売上）前年', '売上）点数', '前年同月売上数量', '粗利）金額', '粗利）予算', '粗利）前年'];
  var DERIVED = ['売上）予算比', '売上）前年比', '売上）１点単価', '売上）１点単価前年', '買上点数', '買上点数前年', '粗利）予算比', '粗利）前年比'];
  var RATIOS = { '売上）予算比': ['売上）金額', '売上）予算'], '売上）前年比': ['売上）金額', '売上）前年'], '粗利）予算比': ['粗利）金額', '粗利）予算'], '粗利）前年比': ['粗利）金額', '粗利）前年'] };
  var FMT_ZERO = '[>100]##0.0"%";[Red]##0.0"%"', FMT_UP = '##0.0"%"', FMT_DOWN = '[Red]##0.0"%"';

  function r6(x) { return Math.round(x * 1e6) / 1e6; }
  function isNum(v) { return typeof v === 'number' && isFinite(v); }
  function nz(v) { return isNum(v) && v !== 0; }
  function ratio(a, b) { return nz(b) ? r6((isNum(a) ? a : 0) / b * 100) : 0; }
  function per(a, b) { return nz(b) && isNum(a) ? r6(a / b) : null; }
  function ratioFmt(value, den) { return !nz(den) ? FMT_ZERO : (value > 100 ? FMT_UP : FMT_DOWN); }

  /** 買上点数（6けた）から客数に当たる整数を起こす → { n, cands: [当たる整数…] }。点数か買上点数が空・0なら 0 人
   *  check（任意）: 別の手がかり（部門客単価＝金額 ÷ 客数）で候補を絞る */
  function customers(points, buy, check) {
    if (!nz(points) || !nz(buy)) return { n: 0, cands: [0] };
    var q = points / buy;
    if (points < 0 || buy < 0) return { n: Math.round(q), cands: [Math.round(q)] }; // 返品などで負（まれ）
    var lo = Math.floor(points / (buy + 5e-7)) - 1, hi = buy > 1e-6 ? Math.ceil(points / (buy - 5e-7)) + 1 : lo + 50;
    var cands = [];
    for (var n = Math.max(1, lo); n <= hi && cands.length < 50; n++) {
      if (r6(points / n) !== buy) continue;
      if (check && nz(check.per) && isNum(check.num) && r6(check.num / n) !== check.per) continue;
      cands.push(n);
    }
    if (!cands.length) cands.push(Math.round(q)); // 丸めの決まりが合わない（まれ）: いちばん近い整数
    var best = cands.reduce(function (a, b) { return Math.abs(b - q) < Math.abs(a - q) ? b : a; });
    return { n: best, cands: cands };
  }
  /** 1つの行の客数（今年・前年）。部門客数の列に数があれば、それをそのまま使う。無ければ買上点数から起こす（部門客単価でも絞る） */
  function given(n) { return isNum(n) ? { n: n, cands: [n] } : null; }
  function rowCustomers(v) {
    var now = given(v['部門客数']) || customers(v['売上）点数'], v['買上点数'], '部門客単価' in v ? { num: v['売上）金額'], per: v['部門客単価'] } : null);
    var prev = given(v['前年同月部門客数']) || customers(v['前年同月売上数量'], v['買上点数前年'], '部門客単価前年' in v ? { num: v['売上）前年'], per: v['部門客単価前年'] } : null);
    return { n: now.n, p: prev.n, nc: now.cands, pc: prev.cands };
  }
  /** 総合計の客数: 分類の行の客数を足した数が、総合計の買上点数に当たるなら、それを使う（行は1人単位で決まる・総合計は大きくて候補が何人もある） */
  function totalCustomers(detailCusts, totalValues) {
    var own = rowCustomers(totalValues);
    // 書き出しに総合計の部門客数がある（22列の形）: GS の数をそのまま使う（★に出さない空の行・数の無い行の客数も、総合計には入っている）
    if (isNum(totalValues['部門客数']) && isNum(totalValues['前年同月部門客数'])) return { n: own.n, p: own.p, nc: [own.n], pc: [own.p], bySum: true, sumN: own.n, sumP: own.p };
    var sn = detailCusts.reduce(function (s, c) { return s + c.n; }, 0), sp = detailCusts.reduce(function (s, c) { return s + c.p; }, 0);
    var okN = own.nc.indexOf(sn) >= 0 || (!nz(totalValues['買上点数']) && sn === 0), okP = own.pc.indexOf(sp) >= 0 || (!nz(totalValues['買上点数前年']) && sp === 0);
    return { n: okN ? sn : own.n, p: okP ? sp : own.p, nc: okN ? [sn] : own.nc, pc: okP ? [sp] : own.pc, bySum: okN && okP, sumN: sn, sumP: sp };
  }

  /** 足せる列を足す（両方とも空なら空） */
  function addValues(a, b) {
    var o = {};
    SUMMABLE.forEach(function (f) { var x = a ? a[f] : null, y = b ? b[f] : null; o[f] = !isNum(x) && !isNum(y) ? null : (isNum(x) ? x : 0) + (isNum(y) ? y : 0); });
    return o;
  }
  /** 足せる列と客数から、比・単価・買上点数を計算する（unitPrev: 'points'＝前年÷今年の点数〈06-2〉／'prevPoints'＝前年÷前年の点数〈06-1〉） */
  function derive(v, cust, unitPrev) {
    var o = {};
    Object.keys(RATIOS).forEach(function (f) { o[f] = ratio(v[RATIOS[f][0]], v[RATIOS[f][1]]); });
    o['売上）１点単価'] = per(v['売上）金額'], v['売上）点数']);
    o['売上）１点単価前年'] = unitPrev === 'prevPoints' ? per(v['売上）前年'], v['前年同月売上数量']) : per(v['売上）前年'], v['売上）点数']);
    o['買上点数'] = nz(v['売上）点数']) && cust.n > 0 ? r6(v['売上）点数'] / cust.n) : null;
    o['買上点数前年'] = nz(v['前年同月売上数量']) && cust.p > 0 ? r6(v['前年同月売上数量'] / cust.p) : null;
    return o;
  }
  /** 比の列の表示形式 */
  function formats(v) { var f = {}; Object.keys(RATIOS).forEach(function (k) { f[k] = ratioFmt(v[k], v[RATIOS[k][1]]); }); return f; }

  /** 行をまとめる（map: { 作る行の鍵: [もとの行の鍵…] }・'total'＝その表の総合計）。足せる列と客数を足した行を作る（比・単価は後で計算する）。
   *  もとの行が1つも無ければ作らない（その表にもともと同じ鍵の行があれば、それを使う）。客数は GS の総合計と同じ決まり（行の部門客数の和） */
  function applyMap(tb, map, keepMapped) {
    if (!map) return tb;
    var by = {}; tb.rows.forEach(function (x) { by[x.key] = x; });
    var made = {}, out = [];
    Object.keys(map).forEach(function (k) {
      var srcKeys = map[k];
      if (srcKeys.length === 1 && srcKeys[0] === k) return;
      var src = srcKeys.map(function (s) { return by[s]; }).filter(Boolean);
      if (!src.length) return;
      var v = src.reduce(function (acc, x) { return addValues(acc, x.values); }, null);
      var cs = src.map(function (x) { return rowCustomers(x.values); });
      v['部門客数'] = cs.reduce(function (s, c) { return s + c.n; }, 0);
      v['前年同月部門客数'] = cs.reduce(function (s, c) { return s + c.p; }, 0);
      made[k] = { key: k, label: k.replace('|', ' '), values: v, synth: true };
    });
    // keepMapped: まとめた行と総合計だけ残す（ほかの表と鍵が重なる行を持ち込まない・旧分類の店を1行で足すとき）
    tb.rows.forEach(function (x) { if (!made[x.key] && (!keepMapped || x.key === 'total')) out.push(x); });
    Object.keys(made).forEach(function (k) { out.push(made[k]); });
    return Object.assign({}, tb, { rows: out });
  }

  /**
   * いくつかの表（月ごとの単月・前月の累計など）を足して、累計の表を作る
   *   tables: [{ label: '2026年4月' など, rows: [{ key, label, values, fmts? }], total: 'row'|'sum', map?: 行をまとめる（applyMap）, keepMapped?, sign?: -1＝引く（4月〜9月の累計から9月を引いて4月〜8月を出す） }]
   *     total＝'row': その表の総合計の行を使う（客数は分類の行の和の決まり）／'sum': 総合計は分類の行の和（惣菜＝部門別の書き出しの3行から）
   *   keys: 作る表の行の鍵の並び（'total'＝総合計を含む）。表に無い行は「数が無い」（空）として足す
   *   表が1つだけ（4月）は、その表の行をそのまま使う（GS の数そのもの）。足して作る総合計だけ計算する
   *     ただし unitPrev 'prevPoints' のときは、１点前年だけ「前年 ÷ 前年の点数」に計算し直す（06-2 の書き出しは ÷ 今年の点数）
   *   客数は表ごと・行ごとに起こして足す（月ごとの単月なら、部門客単価でも絞れて1人に決まる＝累計で幅が広がらない）
   *   → { rows: [{ key, kind, label, values, fmts, cust }], notes: [字…], wide: [客数の候補が何人もある行…] }
   */
  function sumTables(tables, keys, opts) {
    opts = opts || {};
    var unitPrev = opts.unitPrev || 'points';
    var notes = [], wide = [];
    var detailKeys = keys.filter(function (k) { return k !== 'total'; });
    var ZERO = { n: 0, p: 0, nc: [0], pc: [0] };
    var T = tables.map(function (tb0) {
      var tb = applyMap(tb0, tb0.map || opts.map, tb0.keepMapped);
      var by = {}; tb.rows.forEach(function (x) { by[x.key] = x; });
      var map = {}, list = [];
      detailKeys.forEach(function (k) {
        var x = by[k], c = x ? rowCustomers(x.values) : ZERO;
        if (c.nc.length > 1 || c.pc.length > 1) wide.push(tb.label + '・' + ((x && x.label) || k) + '（客数の候補 ' + c.nc.length + ' 人分・前年 ' + c.pc.length + ' 人分）');
        map[k] = c; list.push(c);
      });
      if (tb.total !== 'sum' && by.total) {
        var t = totalCustomers(list, by.total.values);
        if (!t.bySum) { notes.push(tb.label + 'の総合計の客数が、分類の行の客数の和（' + t.sumN + '・前年 ' + t.sumP + '）に当たりません。総合計の買上点数から起こした数を使いました。'); if (t.nc.length > 1 || t.pc.length > 1) wide.push(tb.label + '・総合計（客数の候補 ' + t.nc.length + ' 人分・前年 ' + t.pc.length + ' 人分）'); }
        map.total = t;
      } else map.total = { n: list.reduce(function (s, c) { return s + c.n; }, 0), p: list.reduce(function (s, c) { return s + c.p; }, 0) };
      return { tb: tb, by: by, cust: map, sign: tb0.sign === -1 ? -1 : 1 };
    });
    var rows = keys.map(function (k) {
      var kind = k === 'total' ? 'total' : 'detail';
      var label = k === 'total' ? '総合計' : k;
      T.forEach(function (x) { if (k !== 'total' && x.by[k] && x.by[k].label) label = x.by[k].label; });
      var cust = { n: 0, p: 0 }; T.forEach(function (x) { cust.n += x.sign * x.cust[k].n; cust.p += x.sign * x.cust[k].p; });
      var valsOf0 = function (x) { return k === 'total' && x.tb.total === 'sum' ? detailKeys.reduce(function (acc, dk) { return addValues(acc, x.by[dk] ? x.by[dk].values : null); }, null) : (x.by[k] ? x.by[k].values : null); };
      var valsOf = function (x) { var v = valsOf0(x); if (!v || x.sign === 1) return v; var o = {}; SUMMABLE.forEach(function (f) { o[f] = isNum(v[f]) ? -v[f] : v[f]; }); return o; };
      if (T.length === 1 && T[0].sign === 1 && !(k === 'total' && T[0].tb.total === 'sum') && T[0].by[k] && !T[0].by[k].synth) {
        var r0 = T[0].by[k], v0 = r0.values;
        if (unitPrev === 'prevPoints') { v0 = Object.assign({}, v0); v0['売上）１点単価前年'] = per(v0['売上）前年'], v0['前年同月売上数量']); }
        return { key: k, kind: kind, label: label, values: v0, fmts: r0.fmts || formats(r0.values), cust: cust, fromExport: true };
      }
      var v = T.reduce(function (acc, x) { return addValues(acc, valsOf(x)); }, null);
      var values = Object.assign({}, v, derive(v, cust, unitPrev));
      return { key: k, kind: kind, label: label, values: values, fmts: formats(values), cust: cust };
    });
    return { rows: rows, notes: notes, wide: wide };
  }
  /** 前月の累計（prev・null＝4月）＋今月の単月（cur）→ 今月の累計（sumTables の2つの形・確かめの道具が使う） */
  function addUp(prev, cur, keys, opts) {
    opts = opts || {};
    var list = prev ? [{ label: '前月の累計', rows: prev.rows, total: 'row' }] : [];
    list.push({ label: '今月の単月', rows: cur.rows, total: opts.curTotal || 'row' });
    return sumTables(list, keys, opts);
  }
  var api = { SUMMABLE: SUMMABLE, DERIVED: DERIVED, r6: r6, ratio: ratio, per: per, ratioFmt: ratioFmt, customers: customers, rowCustomers: rowCustomers, totalCustomers: totalCustomers, addValues: addValues, derive: derive, formats: formats, applyMap: applyMap, sumTables: sumTables, addUp: addUp };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.YakuinAddup = api;
})(typeof window !== 'undefined' ? window : globalThis);
