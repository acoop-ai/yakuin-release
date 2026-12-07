// 2つの Excel を、全セル（値・式・式の答え・書式）とシートの設定で比べる部品（画面の「ひな形の入れ替え」の前の確かめ用）。
//   手元の道具 tools/compare_xlsx.py（openpyxl）と同じことを、画面の中で数える。書式は、表示形式の字と、字・塗り・罫線・配置の中身で比べる（番号では比べない）。
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var X = isNode ? require('./xlsx.js') : root.YakuinXlsx;
  var B = isNode ? require('./build.js') : root.YakuinBuild;

  function parts(xml, tag) { var m = new RegExp('<' + tag + 's\\b[^>]*>([\\s\\S]*?)</' + tag + 's>').exec(xml || ''); if (!m) return []; var out = []; var re = new RegExp('<' + tag + '\\b[^>]*?/>|<' + tag + '\\b[^>]*>[\\s\\S]*?</' + tag + '>', 'g'); var x; while ((x = re.exec(m[1]))) out.push(x[0]); return out; }
  function styleSig(book) {
    var xml = book.styles.xml;
    var fonts = parts(xml, 'font'), fills = parts(xml, 'fill'), borders = parts(xml, 'border');
    var memo = {};
    return function (s) {
      s = Number(s || 0);
      if (memo[s]) return memo[s];
      var xf = book.styles.xfs[s] || '';
      var a = X.attrsOf((/^<xf\b([^>]*)/.exec(xf) || [])[1] || '');
      var al = (/<alignment\b[^>]*\/>/.exec(xf) || [''])[0];
      return (memo[s] = [book.styles.codeOf(s), fonts[Number(a.fontId || 0)] || '', fills[Number(a.fillId || 0)] || '', borders[Number(a.borderId || 0)] || '', al].join('|'));
    };
  }
  function sameVal(a, b) {
    if ((a === null || a === '') && (b === null || b === '')) return true;
    if (typeof a === 'number' && typeof b === 'number') return a === b || Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
    if (a && b && typeof a === 'object' && typeof b === 'object') return a.error === b.error;
    return a === b;
  }
  function sheetBits(book) {
    var xml = book.files.get(book.sheetPath) ? new TextDecoder().decode(book.files.get(book.sheetPath)) : '';
    xml = book.sheet.toXml();
    var cols = (/<cols>[\s\S]*?<\/cols>/.exec(xml) || [''])[0];
    var merges = book.merges.map(function (m) { return X.colName(m.c1) + m.r1 + ':' + X.colName(m.c2) + m.r2; }).sort().join(',');
    var page = (/<pageSetup\b[^>]*\/>/.exec(xml) || [''])[0].replace(/\sr:id="[^"]*"/, '');
    var margins = (/<pageMargins\b[^>]*\/>/.exec(xml) || [''])[0];
    var rows = book.sheet.rows.map(function (r) { var ht = (/\bht="([^"]+)"/.exec(r.attrs) || [])[1] || ''; var hid = /\bhidden="1"/.test(r.attrs) ? 'h' : ''; return r.r + ':' + ht + hid; }).join(',');
    return { cols: cols, merges: merges, page: page, margins: margins, rows: rows, name: book.sheetName };
  }

  /** a・b（bytes）→ { cells, valueDiffs, styleDiffs, sheetDiffs, diffs: [ { kind, cell, a, b } … ], fixedDiffs, fixedBy: { '１点前年': 数, '米除く': 数, '比の色': 数 }, fixed: [...] }
   *  opts.fixes: 見本（a）から直した所（build.fixedPlaces）の違いは、合わない所に数えず fixedDiffs に別に数える。
   *    １点前年と単価差の列は「値・式の答え」の違いだけ（式の字・書式の違いは合わない所のまま）／米除くの行は全部（決めた答え 2026-12-02）
   *    ／比の列は、表示形式だけが違い作った側が色の決まり（0.4.9）の書式だけ */
  async function compareBooks(aBytes, bBytes, opts) {
    opts = opts || {};
    var A = await X.openBook(aBytes), Bk = await X.openBook(bBytes);
    var ga = X.gridOf(A), gb = X.gridOf(Bk);
    var fa = B.sharedFormulaMap(A), fb = B.sharedFormulaMap(Bk);
    var sa = styleSig(A), sb = styleSig(Bk);
    var placeOf = opts.fixes ? B.fixedPlaces(A) : function () { return ''; };
    var diffs = []; var cells = 0; var nv = 0, ns = 0, nsh = 0;
    var fixed = [], fixedBy = {};
    // 比の色（0.4.9）: 表示形式だけが違い、作った側が色の決まり（build.FMT_GAIN／FMT_COST）のときだけ直した所に数える
    function ratioLookOnly(a, b) { var i = a.indexOf('|'), j = b.indexOf('|'); return a.slice(i) === b.slice(j) && (b.slice(0, j) === B.FMT_GAIN || b.slice(0, j) === B.FMT_COST); }
    function put(kind, r, c, ref, a, b) {
      var pl = placeOf(r, c);
      if (pl === '比の色' && !(kind === '書式' && ratioLookOnly(a, b))) pl = '';
      if (pl && (pl === '米除く' || pl === '比の色' || kind === '値' || kind === '式の答え')) { fixedBy[pl] = (fixedBy[pl] || 0) + 1; fixed.push({ kind: kind, cell: ref, place: pl, a: String(a).slice(0, 120), b: String(b).slice(0, 120) }); return; }
      if (kind === '書式') { a = String(a).slice(0, 120); b = String(b).slice(0, 120); }
      if (kind === '書式') ns++; else nv++;
      diffs.push({ kind: kind, cell: ref, a: a, b: b });
    }
    var maxR = Math.max(ga.maxRow, gb.maxRow), maxC = Math.max(ga.maxCol, gb.maxCol);
    for (var r = 1; r <= maxR; r++) for (var c = 1; c <= maxC; c++) {
      cells++;
      var k = r * 1000 + c, ref = X.colName(c) + r;
      var fA = fa.get(k) || null, fB = fb.get(k) || null;
      if (fA !== fB) put('式', r, c, ref, fA, fB);
      var vA = ga.value(r, c), vB = gb.value(r, c);
      if (!sameVal(vA, vB)) put(fA || fB ? '式の答え' : '値', r, c, ref, vA, vB);
      var ca = ga.raw(r, c), cb = gb.raw(r, c);
      var stA = ca ? sa(ca.s) : sa(0), stB = cb ? sb(cb.s) : sb(0);
      if (stA !== stB) put('書式', r, c, ref, stA, stB);
    }
    var ba = sheetBits(A), bb = sheetBits(Bk);
    Object.keys(ba).forEach(function (key) { if (ba[key] !== bb[key]) { nsh++; diffs.push({ kind: 'シートの設定', cell: key, a: String(ba[key]).slice(0, 160), b: String(bb[key]).slice(0, 160) }); } });
    return { cells: cells, valueDiffs: nv, styleDiffs: ns, sheetDiffs: nsh, diffs: diffs.slice(0, opts.max || 200), fixedDiffs: fixed.length, fixedBy: fixedBy, fixed: fixed.slice(0, opts.max || 200) };
  }

  var api = { compareBooks: compareBooks };
  if (isNode) module.exports = api; else root.YakuinCompare = api;
})(typeof window !== 'undefined' ? window : globalThis);
