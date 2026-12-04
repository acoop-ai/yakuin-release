// 基幹の帳票の書き出し（06-2 販売実績表（部門別）＝GS〈Dr.Sum〉から書き出した Excel）を読む部品。ファイルの名前には頼らず、中身で見分ける。
//   信頼境界: 書き出しは人が PC に置いたファイル。どれも確かめる前の値として扱う。
//   形が読めない所（帳票の名前・抽出条件の行・見出しの列・終わりの行・数の欄）で止め、止めた所を stop に書いて返す（黙って読み進めない）。
//   どの作る物に当たるか・条件が今と同じか・行が見本と同じか・合計が合うかは、次の確かめ（gate.js）が決める。
//   読んだ字は、画面には textContent で出す（式・HTML として使わない）。
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var X = isNode ? require('./xlsx.js') : root.YakuinXlsx;
  var K = isNode ? require('./kinds.js') : root.YakuinKinds;

  function norm(s) { return String(s === null || s === undefined ? '' : s).normalize('NFKC').replace(/[\s　]+/g, '').toLowerCase(); }
  var COND_FIELDS = { 'グループ１名': 'g1', 'グループ２名': 'g2', '店舗名': 'stores', '既存店区分': 'kizon', '分類１名': 'b1', '分類２名': 'b2', '分類３名': 'b3' };

  /** 抽出条件の文を読む（年月・7つの欄・知らない欄・「=」でない比べ方） */
  function parseCondition(text) {
    var t = String(text || '').replace(/^抽出条件\s*=\s*/, '');
    var out = { raw: t, from: null, to: null, g1: [], g2: [], stores: [], kizon: [], b1: [], b2: [], b3: [], unknown: [], ops: [] };
    var m;
    var reYm = /\[年月\]\s*(>=|<=|=)\s*(\d{6})/g;
    while ((m = reYm.exec(t))) { if (m[1] === '>=') out.from = m[2]; else if (m[1] === '<=') out.to = m[2]; else { out.from = m[2]; out.to = m[2]; } }
    var reF = /\[(グループ１名|グループ２名|店舗名|既存店区分|分類１名|分類２名|分類３名)\]\s*=\s*(\([^)]*\)|[^()]+?)(?=\s*\)|\s*かつ)/g;
    while ((m = reF.exec(t))) {
      var v = m[2].trim().replace(/^\(\s*|\s*\)$/g, '');
      out[COND_FIELDS[m[1]]] = v.split(/\s*または\s*/).map(function (x) { return x.trim(); }).filter(Boolean);
    }
    var reAny = /\[([^\]]+)\]\s*(>=|<=|<>|!=|=|>|<|を含む|含む)?/g;
    while ((m = reAny.exec(t))) {
      if (m[1] !== '年月' && !COND_FIELDS[m[1]] && out.unknown.indexOf(m[1]) < 0) out.unknown.push(m[1]);
      if (m[1] !== '年月' && m[2] && m[2] !== '=') out.ops.push('[' + m[1] + '] ' + m[2]);
    }
    return out;
  }

  function stopAt(exp, check, text) { exp.stop = { check: check, text: text }; return exp; }

  /** 書き出しの xlsx（bytes）を読む → 帳票の中身（読めない所があれば stop に理由） */
  async function readExport(bytes, fileName) {
    var exp = { fileName: fileName || '', report: null, title: '', outputAt: null, condText: null, cond: null, headerRow: 0, header: [], fields: null, hasCust: false, rows: [], total: null, footer: null, dupKeys: [], stop: null };
    var book;
    try { book = await X.openBook(bytes); } catch (e) { return stopAt(exp, '帳票', 'Excel のファイルとして開けません（' + (e.userMessage || e.message || e) + '）。'); }
    var g = X.gridOf(book);
    var a1 = String(g.value(1, 1) || '');
    exp.title = a1;
    if (a1.indexOf(K.REPORT_062) !== 0) {
      if (/^06-1_販売実績表（店月別）/.test(a1)) return stopAt(exp, '帳票', '「06-1 販売実績表（店月別）」の書き出しです。使うのは「' + K.REPORT_062 + '」の書き出しです。');
      var near = '';
      for (var r0 = 1; r0 <= Math.min(3, g.maxRow) && !near; r0++) for (var c0 = 1; c0 <= Math.min(6, g.maxCol); c0++) { var v0 = g.value(r0, c0); if (typeof v0 === 'string' && /販売実績表/.test(v0)) { near = v0; break; } }
      return stopAt(exp, '帳票', near ? '手作りの出来上がり（見本）のようです（表題「' + near.slice(0, 40) + '」）。入れるのは、基幹から書き出したままの「' + K.REPORT_062 + '」です。'
        : '基幹の「' + K.REPORT_062 + '」の書き出しではありません（左上の字: 「' + a1.slice(0, 40) + '」）。');
    }
    exp.report = '06-2';
    for (var r = 1; r <= Math.min(12, g.maxRow); r++) {
      for (var c = 1; c <= Math.min(30, g.maxCol); c++) {
        var v = g.value(r, c);
        if (typeof v !== 'string') continue;
        if (/^出力日時:/.test(v)) exp.outputAt = v.replace(/^出力日時:/, '').trim();
        if (/^抽出条件/.test(v) && !exp.condText) exp.condText = v;
        if (!exp.headerRow && v === K.FIELDS_062[0] && c === K.FIRST_COL) exp.headerRow = r;
      }
    }
    if (!exp.condText) return stopAt(exp, '抽出条件', '抽出条件の行が見つかりません（帳票の4行目あたり）。基幹から書き出したままのファイルか確かめてください。');
    exp.cond = parseCondition(exp.condText);
    // 見出しの列: A列は空・B列から決まりの並び（22列＝部門客数あり／20列）のどちらかに1字も違わず合う・その右は空
    if (!exp.headerRow) return stopAt(exp, '見出しの列', 'B列に「' + K.FIELDS_062[0] + '」で始まる見出しの行が見つかりません。帳票の形が変わった見込みです。');
    var hr = exp.headerRow;
    var maxC = Math.max(g.maxCol, K.FIRST_COL + K.FIELDS_062C.length - 1);
    for (var c2 = 1; c2 <= maxC; c2++) { var h = g.value(hr, c2); exp.header.push(h === null || h === undefined ? '' : String(h)); }
    var best = null;
    K.LAYOUTS_062.forEach(function (L) {
      var diffs = [];
      exp.header.forEach(function (hs, i) {
        var c3 = i + 1, want = c3 >= K.FIRST_COL && c3 < K.FIRST_COL + L.length ? L[c3 - K.FIRST_COL] : '';
        if (hs !== want) diffs.push(X.colName(c3) + '列: ' + (want ? '「' + want + '」のはず' : '空のはず') + '・書き出しは「' + (hs || '空') + '」');
      });
      if (!best || diffs.length < best.diffs.length) best = { fields: L, diffs: diffs };
    });
    if (best.diffs.length) return stopAt(exp, '見出しの列', '見出しの列が今の帳票と違います（' + best.diffs.length + ' か所）: ' + best.diffs.slice(0, 6).join('／') + (best.diffs.length > 6 ? ' ほか' : '') + '。帳票の形が変わった見込みです。');
    exp.fields = best.fields;
    exp.hasCust = best.fields.indexOf(K.CUST_FIELDS[0]) >= 0;
    // 終わりの行（総行数）
    var footerRow = 0, footer = null;
    for (var r2 = hr + 1; r2 <= g.maxRow; r2++) {
      var b = g.value(r2, K.FIRST_COL);
      if (typeof b === 'string' && /^総行数:/.test(b)) { footerRow = r2; footer = b; break; }
    }
    if (!footerRow) return stopAt(exp, '行の数', '帳票の終わりの行（「総行数:…」）が見つかりません。書き出しが途中で切れている見込みです。');
    var fm = /総行数:([\d,]+)\s*,\s*総列数:([\d,]+)\s*,\s*取得行数:([\d,]+)\s*,\s*取得列数:([\d,]+)[\s\S]*?集計対象データ件数:([\d,]+)件/.exec(String(footer).replace(/(\d),(?=\d{3})/g, '$1'));
    if (!fm) return stopAt(exp, '行の数', '帳票の終わりの行の形が読めません: ' + footer);
    exp.footer = { rows: Number(fm[1]), cols: Number(fm[2]), gotRows: Number(fm[3]), gotCols: Number(fm[4]), records: Number(fm[5]) };
    var nRows = footerRow - hr; // 見出し＋中身＋総合計
    if (exp.footer.rows !== exp.footer.gotRows || exp.footer.cols !== exp.footer.gotCols) return stopAt(exp, '行の数', '書き出しが途中で切れています（総行数 ' + fm[1] + '・取得行数 ' + fm[3] + '）。基幹から書き出し直してください。');
    if (exp.footer.rows !== nRows) return stopAt(exp, '行の数', '帳票の行の数（' + nRows + '）が、終わりの行の総行数（' + fm[1] + '）と合いません。');
    // 中身の行（分類２名は縦に結合されているので、上の行の名前を引き継ぐ）
    var fill = new Map();
    book.merges.forEach(function (mg) { var top = g.value(mg.r1, mg.c1); for (var rr = mg.r1; rr <= mg.r2; rr++) for (var cc = mg.c1; cc <= mg.c2; cc++) if (!(rr === mg.r1 && cc === mg.c1)) fill.set(rr * 1000 + cc, top); });
    var get = function (rr, cc) { var own = g.value(rr, cc); if ((own === null || own === '') && fill.has(rr * 1000 + cc)) return fill.get(rr * 1000 + cc); return own; };
    var col = {}; exp.fields.forEach(function (f, i) { col[f] = K.FIRST_COL + i; });
    var seen = {};
    for (var r3 = hr + 1; r3 < footerRow; r3++) {
      var row = { r: r3, values: {}, fmts: {} };
      row['分類２名'] = get(r3, col['分類２名']);
      row['分類３名'] = g.value(r3, col['分類３名']);
      for (var i = 2; i < exp.fields.length; i++) {
        var f = exp.fields[i], x = g.value(r3, col[f]);
        if (x !== null && typeof x !== 'number') return stopAt(exp, '数の欄', r3 + '行目の「' + f + '」（' + X.colName(col[f]) + '列）に数でない値（「' + String(x).slice(0, 30) + '」）があります。');
        row.values[f] = x; row.fmts[f] = g.fmt(r3, col[f]);
      }
      var own2 = g.value(r3, col['分類２名']);
      row.kind = norm(own2) === norm('総合計') ? 'total' : 'detail';
      row.key = row.kind === 'total' ? 'total' : norm(row['分類２名']) + '|' + norm(row['分類３名']);
      row.label = row.kind === 'total' ? '総合計' : String(row['分類２名'] || '') + ' ' + String(row['分類３名'] || '');
      if (seen[row.key]) exp.dupKeys.push(row.label); seen[row.key] = true;
      exp.rows.push(row);
    }
    exp.total = exp.rows.filter(function (x) { return x.kind === 'total'; })[0] || null;
    return exp;
  }

  /**
   * ブラウザから受け取った中身が丸ごとか（読んだ長さが 0・ファイルの大きさと違う・xlsx〈zip〉の終わりの印が無い）。
   * 足りなければ人に見せる字を返す（'' は丸ごと）。壊れているとは言い切らない（アプリの中のブラウザが中身を渡さないことがある）。
   */
  var NOT_RECEIVED = 'ブラウザからファイルの中身を受け取れませんでした。いつもの Edge か Chrome で開いて入れ直してください（アプリの中のブラウザでは読めないことがあります）。';
  function receivedWhole(bytes, size) {
    var n = bytes && typeof bytes.length === 'number' ? bytes.length : 0;
    if (!n) return NOT_RECEIVED;
    if (typeof size === 'number' && size > 0 && n !== size) return NOT_RECEIVED;
    for (var i = n - 22; i >= Math.max(0, n - 65557); i--) if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b && bytes[i + 2] === 5 && bytes[i + 3] === 6) return '';
    return NOT_RECEIVED;
  }

  var api = { readExport: readExport, parseCondition: parseCondition, norm: norm, receivedWhole: receivedWhole, NOT_RECEIVED: NOT_RECEIVED };
  if (isNode) module.exports = api; else root.YakuinReports = api;
})(typeof window !== 'undefined' ? window : globalThis);
