// ①新分類の表の形を組み立てる部品（0.4.0）: 手作りの見本（部門別・旧分類）の見た目のまま、行だけ新分類に組み直したシートの XML を作る。
//   見た目の決まり（見本から読んだ）:
//   - 分類の行は、表の上から1行おきに 灰（F2F2F2）・白。部門の計の行は数えない。米の行だけは見本の色（米除くの元の行）
//   - 部門の1行目は上が太線（前が部門の計の行なら、計の行の下の太線）。部門の計（黄）は下が太線。総合計（青）は上下が太線
//   - 部門（分類２名）は縦に結合。2行以上の部門には「〇〇計」の行を付ける（SUM）。1行だけの部門（菓子）は付けない
//   - 式: 分類の行＝見本の分類の行と同じ式（差・粗利益率）。資材の行は粗利益率（AA〜AE）を置かない（見本と同じ）。
//     部門の計＝見本の計の行と同じ式で、SUM の範囲をその部門の行に。総合計・米除く＝見本と同じ（米除くは build.fixKomeJogai が決まりの式に直す）
//   見本の行の場所（MODEL）が前提。見本（ひな形）の形が変わったら、ここで止める（黙って崩れた表を作らない）。
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var X = isNode ? require('./xlsx.js') : root.YakuinXlsx;
  var F = isNode ? require('./formula.js') : root.YakuinFormula;
  var B = isNode ? require('./build.js') : root.YakuinBuild;
  var R = isNode ? require('./reports.js') : root.YakuinReports;
  var norm = R.norm;

  function fail(msg) { var e = new Error(msg); e.userMessage = msg; return e; }
  // 見本（部門別・首都圏・旧分類）の行の場所: 部門の1行目（灰・上が太線／白・上が太線）・計の行の次の1行目（白／灰）・中の行（白／灰）・米・部門の計・総合計
  var MODEL = { firstG: 4, firstW: 17, afterSubW: 10, afterSubG: 37, midW: 5, midG: 6, kome: 38, sub: 9, total: 48 };
  var NO_MARGIN = /資材/; // 粗利益率（AA〜AE）を置かない行（見本: 農産資材・畜産資材・水産資材・惣菜資材）
  var MARGIN_COLS = ['AA', 'AB', 'AC', 'AD', 'AE'];

  /** 見本が前提の形か（違えば止める） */
  function checkModel(tpl) {
    var byR = {}; tpl.rows.forEach(function (x) { byR[x.r] = x; });
    var ok = tpl.headerRow === MODEL.firstG - 1 && tpl.totalRow === MODEL.total && byR[MODEL.sub] && byR[MODEL.sub].role === 'subtotal' && byR[MODEL.kome] && byR[MODEL.kome].key === norm('一食') + '|' + norm('米');
    ['firstG', 'firstW', 'afterSubW', 'afterSubG', 'midW', 'midG'].forEach(function (k) { if (!byR[MODEL[k]] || byR[MODEL[k]].role !== 'detail') ok = false; });
    if (!ok) throw fail('部門別のひな形（見本）の行の並びが、新分類の表を組み立てる前提（見本 R08.4-8月 首都圏 の形）と違います。新分類の表の組み立てを、新しい見本に合わせて直す必要があります。');
  }

  /**
   * book（部門別のひな形を開いた物・旧分類の見本の形）と、行の組み（spec）→ { xml, merges, rows }
   *   spec: { groups: [{ name: '青果', items: ['生産者１', '野菜', …] }], extra: [{ group: '足す店', item: '…' }], est?: { 行の鍵: true }（名前に「(推定)」を付ける行） }
   *   rows: [{ r, role: 'detail'|'subtotal'|'total', key, label }]
   */
  function makeLayout(book, spec) {
    var tpl = B.analyzeTemplate(book);
    checkModel(tpl);
    var fmap = B.sharedFormulaMap(book);
    var sh = book.sheet;
    var rowOf = function (r) { var x = sh.byRow.get(r); if (!x) throw fail('ひな形の ' + r + ' 行目がありません。'); return x; };
    var out = [], merges = [], rows = [];
    var esc = function (s) { return X.esc(s).replace(/&quot;/g, '"'); };
    function attrsFor(model, r) { return model.attrs.replace(/\br="\d+"/, 'r="' + r + '"'); }
    function cellXml(model, cl, r, label, opts) {
      var ref = X.colName(cl.c) + r;
      var s = cl.s !== undefined && cl.s !== null ? ' s="' + cl.s + '"' : '';
      if (label !== undefined) return label === null ? '<c r="' + ref + '"' + s + '/>' : '<c r="' + ref + '"' + s + ' t="s"><v>' + X.addSst(book, label) + '</v></c>';
      var f = fmap.get(model.r * 1000 + cl.c);
      if (f === undefined || (opts.noMargin && MARGIN_COLS.indexOf(X.colName(cl.c)) >= 0)) return '<c r="' + ref + '"' + s + '/>';
      f = F.translate(f, r - model.r, 0);
      if (opts.sum) f = f.replace(/SUM\(([A-Z]+)\d+:([A-Z]+)\d+\)/g, function (m, a, b) { return 'SUM(' + a + opts.sum[0] + ':' + b + opts.sum[1] + ')'; });
      return '<c r="' + ref + '"' + s + '><f>' + esc(f) + '</f></c>';
    }
    function emit(modelR, r, labels, opts) {
      var model = rowOf(modelR);
      var cells = model.cells.map(function (cl) {
        var L = X.colName(cl.c);
        if (L === 'B') return cellXml(model, cl, r, labels.group);
        if (L === 'C') return cellXml(model, cl, r, labels.item);
        return cellXml(model, cl, r, undefined, opts || {});
      });
      out.push('<row ' + attrsFor(model, r) + '>' + cells.join('') + '</row>');
    }
    // 見出しまで（表題・見出し）はそのまま
    for (var r0 = 1; r0 <= tpl.headerRow; r0++) { var x0 = sh.byRow.get(r0); if (x0) out.push(x0.raw || ''); }
    var r = tpl.headerRow + 1, idx = 0, prev = 'header';
    function detail(group, item, first) {
      var gray = idx % 2 === 0;
      var isKome = norm(group) === norm('一般食品') && norm(item) === norm('米');
      var model = isKome ? MODEL.kome : first ? (prev === 'sub' ? (gray ? MODEL.afterSubG : MODEL.afterSubW) : (gray ? MODEL.firstG : MODEL.firstW)) : (gray ? MODEL.midG : MODEL.midW);
      var key = norm(group) + '|' + norm(item), shown = spec.est && spec.est[key] ? item + B.EST_MARK : item; // 0.4.9: 按分した推定の行は「(推定)」（鍵には入れない）
      emit(model, r, { group: first ? group : null, item: shown }, { noMargin: NO_MARGIN.test(item) });
      rows.push({ r: r, role: 'detail', key: key, label: group + ' ' + shown });
      idx++; r++; prev = 'detail';
    }
    spec.groups.forEach(function (g) {
      var start = r;
      g.items.forEach(function (it, j) { detail(g.name, it, j === 0); });
      if (g.items.length >= 2) {
        emit(MODEL.sub, r, { group: null, item: g.name + '計' }, { sum: [start, r - 1] });
        rows.push({ r: r, role: 'subtotal', label: g.name + '計' });
        r++; prev = 'sub';
      }
      if (r - 1 > start) merges.push('B' + start + ':B' + (r - 1));
    });
    (spec.extra || []).forEach(function (e) { detail(e.group, e.item, true); });
    // 総合計と、その下（米除く・空の行）は、見本の行を下へずらして写す
    var shift = r - tpl.totalRow;
    var last = 0;
    sh.rows.forEach(function (row) {
      if (row.r < tpl.totalRow) return;
      var nr = row.r + shift;
      var cells = row.cells.map(function (cl) {
        var ref = X.colName(cl.c) + nr;
        var s = cl.s !== undefined && cl.s !== null ? ' s="' + cl.s + '"' : '';
        var f = fmap.get(row.r * 1000 + cl.c);
        if (f !== undefined) return '<c r="' + ref + '"' + s + '><f>' + esc(F.translate(f, shift, 0)) + '</f></c>';
        if (cl.t === 's' && cl.v !== null) return '<c r="' + ref + '"' + s + ' t="s"><v>' + cl.v + '</v></c>';
        if (cl.v !== null && cl.v !== undefined && cl.t !== 'e') return '<c r="' + ref + '"' + s + (cl.t ? ' t="' + cl.t + '"' : '') + '><v>' + esc(cl.v) + '</v></c>';
        return '<c r="' + ref + '"' + s + '/>';
      });
      out.push('<row ' + attrsFor(row, nr) + '>' + cells.join('') + '</row>');
      last = nr;
    });
    rows.push({ r: r, role: 'total', key: 'total', label: '総合計' });
    merges.push('B' + r + ':C' + r);
    // 米除く の式は、米の行の場所に合わせて build.fixKomeJogai が直す
    var head = sh.head.replace(/<dimension ref="[^"]*"\/>/, '<dimension ref="A1:AE' + last + '"/>');
    var tail = sh.tail.replace(/<mergeCells\b[^>]*>[\s\S]*?<\/mergeCells>/, '<mergeCells count="' + merges.length + '">' + merges.map(function (m) { return '<mergeCell ref="' + m + '"/>'; }).join('') + '</mergeCells>');
    return { xml: head + out.join('') + tail, merges: merges.map(X.rangeOf), rows: rows, totalRow: r, lastRow: last };
  }

  /** 行の並び（[{ group, item }] 書き出しの並び）→ spec の groups（同じ分類２名が続く所を1つの部門に） */
  function groupsOf(list) {
    var groups = [];
    list.forEach(function (x) {
      var g = groups[groups.length - 1];
      if (!g || norm(g.name) !== norm(x.group)) { g = { name: x.group, items: [] }; groups.push(g); }
      g.items.push(x.item);
    });
    return groups;
  }

  var api = { makeLayout: makeLayout, groupsOf: groupsOf, MODEL: MODEL };
  if (isNode) module.exports = api; else root.YakuinLayout = api;
})(typeof window !== 'undefined' ? window : globalThis);
