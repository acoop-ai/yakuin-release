// 手作りの見本（役員の2つ・4月からの累計の Excel）から、ひな形を作る部品。
//   ひな形＝見本の形をそのまま残し、値のセルと式の答えを空にした物（見本の数字を持ち越さない・残さない）。
//   見本の表題から、どちらの作る物か（部門別・惣菜）・エリア・月を読み取る（kinds.readStarTitle）。読めなければ止める。
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var X = isNode ? require('./xlsx.js') : root.YakuinXlsx;
  var B = isNode ? require('./build.js') : root.YakuinBuild;
  var K = isNode ? require('./kinds.js') : root.YakuinKinds;

  function fail(msg) { var e = new Error(msg); e.userMessage = msg; return e; }

  /** 見本の表題 → { product, area, period } */
  function readTitle(text) {
    var info = K.readStarTitle(text);
    if (!info) throw fail('見本の表題「' + text + '」が、役員の2つ（販売実績表（部門別）・惣菜販売実績表 の4月からの累計）の書き方ではありません。');
    return info;
  }

  /** 見本の bytes → { bytes（ひな形）, meta } */
  async function makeTemplate(sampleBytes, sampleName, opts) {
    opts = opts || {};
    var book = await X.openBook(sampleBytes);
    var tpl = B.analyzeTemplate(book);
    var info = readTitle(tpl.titleCell.text);
    var expect = K.PRODUCTS[info.product].title(info.period, info.area);
    var titleNote = expect === tpl.titleCell.text ? '' : '表題の書き方が決まりと違います（見本「' + tpl.titleCell.text + '」・決まり「' + expect + '」）。作る物は決まりの書き方で出します。';
    tpl.valueCells.forEach(function (vc) { var cur = book.sheet.cell(X.colName(vc.c) + vc.r); book.sheet.set(X.colName(vc.c) + vc.r, { kind: 'blank', s: cur ? cur.s : undefined }); });
    var kome = B.fixKomeJogai(book, tpl); // 米除く は決まりの式に直す（決めた答え 2026-12-02）
    tpl.formulas.forEach(function (f) { book.sheet.set(f.ref, { kind: 'cache', value: null }); });
    var bytes = await X.saveBook(book, { compress: opts.compress !== false, when: opts.when });
    return {
      bytes: bytes,
      meta: { product: info.product, rowKeys: B.valueRowsOf(tpl).map(function (x) { return x.key; }), area: info.area, sampleMonth: info.period.key, sampleName: sampleName || '', sampleTitle: tpl.titleCell.text, titleNote: titleNote, sheetName: book.sheetName, rows: tpl.rows.length, valueCells: tpl.valueCells.length, formulas: tpl.formulas.length, headerRow: tpl.headerRow, komeJogai: kome ? { row: kome.row, changed: kome.changed.length } : null }
    };
  }

  /** 見本の値のセルを、値の表（buildOutput に渡す形・表示形式は見本のまま）にする（見本を作り直して比べる確かめ用） */
  async function sampleTable(sampleBytes) {
    var book = await X.openBook(sampleBytes);
    var tpl = B.analyzeTemplate(book);
    var info = readTitle(tpl.titleCell.text);
    var g = X.gridOf(book);
    var rows = {}; var list = [];
    tpl.rows.forEach(function (row) { if (row.role === 'subtotal') return; rows[row.key] = { key: row.key, label: row.label, values: {}, fmts: {} }; list.push(rows[row.key]); });
    tpl.valueCells.forEach(function (vc) { var x = rows[vc.rowKey]; x.values[vc.field] = g.value(vc.r, vc.c); x.fmts[vc.field] = g.fmt(vc.r, vc.c); });
    return { product: info.product, area: info.area, period: info.period, rows: list };
  }

  var api = { makeTemplate: makeTemplate, readTitle: readTitle, sampleTable: sampleTable };
  if (isNode) module.exports = api; else root.YakuinTemplate = api;
})(typeof window !== 'undefined' ? window : globalThis);
