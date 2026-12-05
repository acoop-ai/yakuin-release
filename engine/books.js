// 1つの本（xlsx）にエリアのシートを並べる部品（0.4.0）: ひな形（1枚のシートの見本）を、シートの数だけ写して並べる。
//   - 書式の表（styles）と共有の文字（sharedStrings）は、本に1つ（全部のシートで同じ物を使う）
//   - シートごとに、行の組み直し（layout.js）・値・表題・式の答えを入れる（build.fillSheet）
//   - 本の形: シートは sheet1..N（ひな形のシートの XML を写す）・印刷の設定はシートごとに写す・名前の範囲（Table_1）は外す
//     計算の順の表（calcChain）は外す（シートを足し・式を組み直したので、残すと Excel が直しに入る＝principles_xlsx_template_fill）
//   - 1枚目のシートだけ選んだ状態（tabSelected）
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var X = isNode ? require('./xlsx.js') : root.YakuinXlsx;
  var Zip = isNode ? require('./zip.js') : root.YakuinZip;
  var B = isNode ? require('./build.js') : root.YakuinBuild;
  var L = isNode ? require('./layout.js') : root.YakuinLayout;

  function fail(msg) { var e = new Error(msg); e.userMessage = msg; return e; }
  var td = new TextDecoder('utf-8'), te = new TextEncoder();

  /** ひな形を開いて、シートを写す元にする */
  async function openBase(templateBytes) {
    var base = await X.openBook(templateBytes, { remember: true });
    base.sstAdded = base.sstAdded || [];
    base.tplSheetXml = td.decode(base.files.get(base.sheetPath));
    var relPath = base.sheetPath.replace(/([^/]+)$/, '_rels/$1.rels');
    base.sheetRelsPath = relPath;
    base.sheetRelsXml = base.files.has(relPath) ? td.decode(base.files.get(relPath)) : null;
    return base;
  }
  /** シート1枚分の写し（書式の表・共有の文字は base と同じ物を使う） */
  function viewOf(base) {
    return { files: base.files, sheets: base.sheets, workbookXml: base.workbookXml, sst: base.sst, sstXml: base.sstXml, sstAdded: base.sstAdded, styles: base.styles, sheet: new X.SheetModel(base.tplSheetXml), sheetPath: base.sheetPath, sheetName: base.sheetName, merges: base.merges.slice() };
  }
  /** 行を組み直す（spec＝layout.makeLayout の spec）。組み直した後のシートに入れ替える */
  function relayout(view, spec) {
    var lay = L.makeLayout(view, spec);
    view.sheet = new X.SheetModel(lay.xml);
    view.merges = lay.merges;
    return lay;
  }
  function checkName(name) { if (!name || /[\\\/?*\[\]:]/.test(name) || name.length > 31) throw fail('シートの名前に使えない字があります: ' + name); }

  /**
   * シートを並べて本にする: sheets＝[{ name, view }]（fillSheet まで済んだ view）→ xlsx の bytes
   */
  async function assemble(base, sheets, opts) {
    opts = opts || {};
    if (!sheets.length) throw fail('本に入れるシートがありません。');
    var files = new Map(base.files);
    var ct = td.decode(files.get('[Content_Types].xml'));
    var rels = td.decode(files.get('xl/_rels/workbook.xml.rels'));
    var wb = base.workbookXml;
    // ひな形のシートと、その rels・印刷の設定・calcChain を外す
    var oldSheetRel = new RegExp('<Relationship\\b[^>]*Target="(?:/xl/)?' + base.sheetPath.replace(/^xl\//, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"[^>]*/>');
    rels = rels.replace(oldSheetRel, '').replace(/<Relationship\b[^>]*Target="calcChain\.xml"[^>]*\/>/, '');
    ct = ct.replace(/<Override\b[^>]*PartName="\/xl\/worksheets\/[^"]+"[^>]*\/>/g, '').replace(/<Override\b[^>]*PartName="\/xl\/calcChain\.xml"[^>]*\/>/, '');
    files.delete(base.sheetPath); files.delete('xl/calcChain.xml');
    var printer = null;
    if (base.sheetRelsXml) {
      files.delete(base.sheetRelsPath);
      var pm = /Target="\.\.\/printerSettings\/([^"]+)"/.exec(base.sheetRelsXml);
      if (pm) { printer = files.get('xl/printerSettings/' + pm[1]); files.delete('xl/printerSettings/' + pm[1]); }
    }
    var sheetTags = [], ctAdds = [], relAdds = [];
    sheets.forEach(function (s, i) {
      checkName(s.name);
      var n = i + 1, path = 'xl/worksheets/sheet' + n + '.xml';
      var xml = s.view.sheet.toXml();
      xml = i === 0 ? xml : xml.replace(/\s+tabSelected="1"/, '');
      files.set(path, te.encode(xml));
      if (base.sheetRelsXml) {
        var r = base.sheetRelsXml;
        if (printer) { r = r.replace(/Target="\.\.\/printerSettings\/[^"]+"/, 'Target="../printerSettings/printerSettings' + n + '.bin"'); files.set('xl/printerSettings/printerSettings' + n + '.bin', printer); }
        files.set('xl/worksheets/_rels/sheet' + n + '.xml.rels', te.encode(r));
      }
      ctAdds.push('<Override PartName="/' + path + '" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>');
      relAdds.push('<Relationship Id="rIdS' + n + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + n + '.xml"/>');
      sheetTags.push('<sheet name="' + X.esc(s.name) + '" sheetId="' + n + '" r:id="rIdS' + n + '"/>');
    });
    if (printer && !/Extension="bin"/.test(ct)) ctAdds.push('<Default Extension="bin" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.printerSettings"/>');
    ct = ct.replace('</Types>', ctAdds.join('') + '</Types>');
    rels = rels.replace('</Relationships>', relAdds.join('') + '</Relationships>');
    wb = wb.replace(/<sheets>[\s\S]*?<\/sheets>/, '<sheets>' + sheetTags.join('') + '</sheets>')
      .replace(/<definedNames>[\s\S]*?<\/definedNames>/, '')
      .replace(/<mc:AlternateContent\b[\s\S]*?<\/mc:AlternateContent>/, ''); // 見本を保存した PC の置き場（absPath）を持ち越さない
    files.set('[Content_Types].xml', te.encode(ct));
    files.set('xl/_rels/workbook.xml.rels', te.encode(rels));
    files.set('xl/workbook.xml', te.encode(wb));
    files.set('xl/styles.xml', te.encode(base.styles.toXml()));
    var sstOut = X.sstXmlOut(base);
    if (sstOut) files.set('xl/sharedStrings.xml', te.encode(sstOut));
    if (files.has('docProps/app.xml')) {
      var names = sheets.map(function (s) { return '<vt:lpstr>' + X.esc(s.name) + '</vt:lpstr>'; }).join('');
      var app = td.decode(files.get('docProps/app.xml'))
        .replace(/<HeadingPairs>[\s\S]*?<\/HeadingPairs>/, '<HeadingPairs><vt:vector size="2" baseType="variant"><vt:variant><vt:lpstr>ワークシート</vt:lpstr></vt:variant><vt:variant><vt:i4>' + sheets.length + '</vt:i4></vt:variant></vt:vector></HeadingPairs>')
        .replace(/<TitlesOfParts>[\s\S]*?<\/TitlesOfParts>/, '<TitlesOfParts><vt:vector size="' + sheets.length + '" baseType="lpstr">' + names + '</vt:vector></TitlesOfParts>');
      files.set('docProps/app.xml', te.encode(app));
    }
    var order = ['[Content_Types].xml', '_rels/.rels'];
    var list = Array.from(files.keys()).sort(function (a, b) { var ia = order.indexOf(a), ib = order.indexOf(b); if (ia >= 0 || ib >= 0) return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib); return 0; });
    return Zip.writeZip(list.map(function (n) { return { name: n, bytes: files.get(n) }; }), { compress: opts.compress !== false, when: opts.when });
  }

  /**
   * 本を作る: templateBytes（ひな形）・sheets＝[{ name, table（build.fillSheet の値の表）, layout?（行の組み直し・layout.makeLayout の spec）, title? }]
   *   → { bytes, sheets: [{ name, title, checks, warnings, valueCells }], views（opts.keepViews のとき） }
   *   layout がある物は、行を組み直してから、組み直した行の鍵で値の表を引く（table が関数なら、組み直した行の鍵の並びを渡して表を作る）
   */
  async function buildBook(templateBytes, sheets, opts) {
    opts = opts || {};
    var base = await openBase(templateBytes);
    var done = [], info = [];
    sheets.forEach(function (s) {
      var view = viewOf(base);
      if (s.layout) relayout(view, s.layout);
      var table = typeof s.table === 'function' ? s.table(B.valueRowsOf(B.analyzeTemplate(view)).map(function (x) { return x.key; })) : s.table;
      var r = B.fillSheet(view, table, { title: s.title, blankDivZero: opts.blankDivZero });
      done.push({ name: s.name, view: view });
      info.push({ name: s.name, title: r.title, checks: r.checks, warnings: r.warnings, valueCells: r.valueCells, table: table });
    });
    var bytes = await assemble(base, done, opts);
    // keepViews: シートの中身（行・セル・結合）と、本に1つの書式・共有の文字を返す（画面で Excel と同じ見た目に描く＝view.js）
    return { bytes: bytes, sheets: info, views: opts.keepViews ? { styles: base.styles, sst: base.sst, files: base.files, sheets: done.map(function (d) { return { name: d.name, sheet: d.view.sheet, merges: d.view.merges }; }) } : null };
  }

  var api = { openBase: openBase, viewOf: viewOf, relayout: relayout, assemble: assemble, buildBook: buildBook };
  if (isNode) module.exports = api; else root.YakuinBooks = api;
})(typeof window !== 'undefined' ? window : globalThis);
