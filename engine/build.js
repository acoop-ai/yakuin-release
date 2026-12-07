// 出来上がりを作る部品: ひな形（手作りの見本から作った xlsx）に、足し上げた値を入れる。前月の★（累計の表）を読む部品も、ここに置く。
//   決まり（見本から読んだ・設計\決まりの表.md）:
//   - 形（列の幅・字・罫線・塗り・結合・印刷・見出し・式）は、ひな形のまま。触るのは「値のセル」と表題だけ
//   - 値のセル＝表の中の行（分類・総合計）× 書き出しの列に当たる列で、ひな形に式が無いセル
//   - 比の列の色は、中身の数で決める（0.4.9 の colorRatios・全部の行）: 達成＝黒・未達成＝赤／経費（分母が負）は 100% を超えたら赤／分母が空か 0 は GS の決まり（addup.ratioFmt）
//   - 式（計画差・前年差・粗利益率・部門の計 など）はひな形のまま。式の答えも計算して入れる（開いた直後から正しい数が見える）
//   - 表の下の「米除く」の行だけは、決まりの式に直す（fixKomeJogai・決めた答え 2026-12-02）:
//     足せる列＝総合計 − 米／率＝分子 ÷ 分母 × 100（ほかの行と同じ％・色は colorRatios）／１点単価＝金額 ÷ 点数・１点前年＝前年 ÷ 前年の点数
//   - 行の対応は、名前で引く（分類２名＋分類３名）。ひな形と値の表で行が合わなければ止める
//   - 0.4.9: 分類３名の後ろの「(推定)」（按分した推定の行の印・stars.estimatedKeys）は、行の鍵に入れない。表の上の注記1行は writeLead
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var X = isNode ? require('./xlsx.js') : root.YakuinXlsx;
  var F = isNode ? require('./formula.js') : root.YakuinFormula;
  var K = isNode ? require('./kinds.js') : root.YakuinKinds;
  var R = isNode ? require('./reports.js') : root.YakuinReports;

  function fail(msg) { var e = new Error(msg); e.userMessage = msg; return e; }
  var norm = R.norm;
  function cellRef(r, c) { return X.colName(c) + r; }
  var EST_MARK = '(推定)';
  function stripEst(s) { return String(s).replace(/[（(]推定[)）]$/, ''); }

  /** ひな形（か前月の★）を読み解く（どの列がどの値か・どの行がどの分類か） */
  function analyzeTemplate(book) {
    var g = X.gridOf(book);
    var headerRow = 0;
    for (var r = 1; r <= Math.min(12, g.maxRow) && !headerRow; r++) for (var c = 1; c <= g.maxCol; c++) if (norm(g.value(r, c)) === norm('分類３名')) { headerRow = r; break; }
    if (!headerRow) throw fail('表に見出しの行（「分類３名」）が見つかりません。');
    var titleCell = null;
    for (var r1 = 1; r1 < headerRow && !titleCell; r1++) for (var c1 = 1; c1 <= g.maxCol; c1++) { var tv = g.value(r1, c1); if (typeof tv === 'string' && /販売実績表/.test(tv)) { titleCell = { r: r1, c: c1, text: tv }; break; } }
    if (!titleCell) throw fail('表の表題（「…販売実績表…」）が見つかりません。');
    var fieldByNorm = {}; K.FIELDS_062.forEach(function (f) { fieldByNorm[norm(f)] = f; });
    Object.keys(K.HEADER_ALIAS).forEach(function (a) { fieldByNorm[norm(a)] = K.HEADER_ALIAS[a]; });
    var valueCols = []; var labelCols = {}; var headers = [];
    for (var c2 = 1; c2 <= g.maxCol; c2++) {
      var h = g.value(headerRow, c2);
      headers.push(h === null || h === undefined ? '' : norm(h));
      if (h === null || h === '') continue;
      var n = norm(h);
      if (n === norm('分類２名')) { labelCols.group = c2; continue; }
      if (n === norm('分類３名')) { labelCols.item = c2; continue; }
      var f = fieldByNorm[n];
      if (f) valueCols.push({ c: c2, field: f, header: String(h), ratio: /比$/.test(f) });
    }
    if (!labelCols.group || !labelCols.item) throw fail('表の見出しに、分類２名と分類３名の列がそろっていません。');
    if (valueCols.length < 10) throw fail('表の見出しから、値の列が ' + valueCols.length + ' しか見つかりません（見出しの字が変わった見込み）。');
    var mergeTop = new Map();
    book.merges.forEach(function (mg) { for (var rr = mg.r1; rr <= mg.r2; rr++) for (var cc = mg.c1; cc <= mg.c2; cc++) mergeTop.set(rr * 1000 + cc, { r: mg.r1, c: mg.c1 }); });
    var rows = []; var totalRow = 0; var lastGroup = '';
    for (var r2 = headerRow + 1; r2 <= g.maxRow; r2++) {
      var t = mergeTop.get(r2 * 1000 + labelCols.group);
      var ownG = g.value(t ? t.r : r2, labelCols.group), item = g.value(r2, labelCols.item);
      if (ownG !== null && ownG !== '') lastGroup = String(ownG);
      var hasFormulaInValue = valueCols.some(function (vc) { return g.formula(r2, vc.c) !== null; });
      var row = { r: r2 };
      if (norm(g.value(r2, labelCols.group)) === norm('総合計')) { row.role = 'total'; row.key = 'total'; row.label = '総合計'; totalRow = r2; rows.push(row); break; }
      if (item === null || item === '') continue;
      if (hasFormulaInValue) { row.role = 'subtotal'; row.label = String(item); row.group = lastGroup; } // 部門の計の行（どの部門の計か＝左の結合の名前）
      else { row.role = 'detail'; row.key = norm(lastGroup) + '|' + norm(stripEst(item)); row.label = lastGroup + ' ' + String(item); }
      rows.push(row);
    }
    if (!totalRow) throw fail('表に「総合計」の行が見つかりません。');
    var valueCells = [];
    rows.forEach(function (row) {
      if (row.role === 'subtotal') return;
      valueCols.forEach(function (vc) { if (g.formula(row.r, vc.c) === null) valueCells.push({ r: row.r, c: vc.c, field: vc.field, ratio: vc.ratio, rowKey: row.key }); });
    });
    var formulas = [];
    book.sheet.rows.forEach(function (row) { row.cells.forEach(function (cl) { if (cl.f !== null) formulas.push({ r: row.r, c: cl.c, ref: cl.ref }); }); });
    return { headerRow: headerRow, headers: headers, titleCell: titleCell, valueCols: valueCols, labelCols: labelCols, rows: rows, totalRow: totalRow, valueCells: valueCells, formulas: formulas, sheetName: book.sheetName };
  }
  /** 値を入れる行（部門の計の行を除く・総合計を含む）の { key, label } の並び */
  function valueRowsOf(tpl) { return tpl.rows.filter(function (x) { return x.role !== 'subtotal'; }).map(function (x) { return { key: x.key, label: x.label }; }); }

  // ---- 米除く（表の下の行）を決まりの式に直す ----
  var KOME_SUM = ['売上）金額', '売上）予算', '売上）前年', '売上）点数', '前年同月売上数量', '粗利）金額', '粗利）予算', '粗利）前年'];
  var KOME_DIV = { '売上）予算比': ['売上）金額', '売上）予算', 100], '売上）前年比': ['売上）金額', '売上）前年', 100], '粗利）予算比': ['粗利）金額', '粗利）予算', 100], '粗利）前年比': ['粗利）金額', '粗利）前年', 100], '売上）１点単価': ['売上）金額', '売上）点数', 1], '売上）１点単価前年': ['売上）前年', '前年同月売上数量', 1] };
  var KOME_RATIO_FMT = '[>100]##0.0"%";[Red]##0.0"%"'; // ひな形の既定（作るときは colorRatios が中身で決め直す）

  // ---- 比の色（0.4.9・PO 2026-12-07「色はセル固定ではなく、中身の数値で変わるはず」）----
  // 達成＝黒・未達成＝赤。経費（分母が負＝資材など）は逆で、100% を超えたら赤。分母が空か 0 の行は GS の決まり（addup.ratioFmt）のまま。
  // 線は表示の 100.0% にそろえる（99.95 以上は 100.0% と出るので黒）。条件つきの表示形式なので、Excel で数を直しても色が付いてくる。
  // 3つの段で両方に条件を書く（本物の Excel で確かめた: 2つの段だと 0 に色が付かない・2つめの条件を書かないとマイナスの字が消える）
  var RATIO_OF = { '売上）予算比': '売上）予算', '売上）前年比': '売上）前年', '粗利）予算比': '粗利）予算', '粗利）前年比': '粗利）前年' };
  var FMT_GAIN = '[Red][<99.95]##0.0"%";[>=99.95]##0.0"%";##0.0"%"', FMT_COST = '[Red][>100.05]##0.0"%";[<=100.05]##0.0"%";##0.0"%"';
  function ratioLook(den) { return typeof den !== 'number' || !isFinite(den) || den === 0 ? null : (den > 0 ? FMT_GAIN : FMT_COST); }
  /** 表の全部の行（明細・部門の計・総合計・米除く）の比のセルに、分母の向きで色の決まりを付ける（式の答えを入れた後に呼ぶ・何度でも同じ）→ 付けたセルの数 */
  function colorRatios(book, tpl) {
    var g = X.gridOf(book), colOf = {}, todo = [];
    tpl.valueCols.forEach(function (vc) { colOf[vc.field] = vc.c; });
    var rows = tpl.rows.map(function (x) { return x.r; }), kr = komeJogaiRow(book, tpl);
    if (kr) rows.push(kr);
    rows.forEach(function (r) {
      tpl.valueCols.forEach(function (vc) {
        var den = RATIO_OF[vc.field];
        if (!den || !colOf[den] || typeof g.value(r, vc.c) !== 'number') return;   // 空（0 で割る式を外した・数の無い行）は触らない
        var fmt = ratioLook(g.value(r, colOf[den]));
        var cl = g.raw(r, vc.c);
        if (fmt && cl) todo.push({ ref: cellRef(r, vc.c), s: Number(cl.s || 0), fmt: fmt });
      });
    });
    var n = 0;
    todo.forEach(function (x) { var s = book.styles.withNumFmt(x.s, x.fmt); if (String(s) !== String(x.s)) { book.sheet.set(x.ref, { s: s }); n++; } });
    return n;
  }
  /** 総合計の下の「米除く」の行の番号（無ければ 0） */
  function komeJogaiRow(book, tpl) {
    var g = X.gridOf(book);
    for (var r = tpl.totalRow + 1; r <= g.maxRow; r++) if (norm(g.value(r, tpl.labelCols.item)) === norm('米除く') || norm(g.value(r, tpl.labelCols.group)) === norm('米除く')) return r;
    return 0;
  }
  /** 米除く の行を決まりの式に直す（同じ式なら何もしない・何度でも同じ）→ { row, kome, total, changed: [セル…] } か null（米除くの行が無い表） */
  function fixKomeJogai(book, tpl) {
    var r = komeJogaiRow(book, tpl);
    if (!r) return null;
    var kome = tpl.rows.filter(function (x) { return x.role === 'detail' && x.key.split('|')[1] === norm('米'); })[0];
    if (!kome) throw fail('表の下に「米除く」の行がありますが、表の中に「米」の行が見つかりません。');
    var colOf = {}; tpl.valueCols.forEach(function (vc) { colOf[vc.field] = X.colName(vc.c); });
    var changed = [];
    tpl.valueCols.forEach(function (vc) {
      var L = X.colName(vc.c), ref = L + r, cl = book.sheet.cell(ref);
      if (!cl || cl.f === null || cl.f === undefined) return; // ひな形に式が無い列（買上点数など）は触らない
      if (cl.fAttrs && /t="shared"/.test(cl.fAttrs)) throw fail('「米除く」の行の式（' + ref + '）が共有の式です。ひな形を確かめてください。');
      var f = null, s = cl.s;
      if (KOME_SUM.indexOf(vc.field) >= 0) f = L + tpl.totalRow + '-' + L + kome.r;
      else if (KOME_DIV[vc.field]) {
        var d = KOME_DIV[vc.field], cn = colOf[d[0]], cd = colOf[d[1]];
        if (!cn || !cd) return;
        f = d[2] === 100 ? '(' + cn + r + '/' + cd + r + ')*100' : cn + r + '/' + cd + r;
        if (d[2] === 100) s = book.styles.withNumFmt(s, KOME_RATIO_FMT);
      }
      if (f === null || (f === cl.f && String(s) === String(cl.s))) return;
      cl.f = f; cl.fAttrs = cl.fAttrs || '';
      book.sheet.set(ref, { kind: 'cache', value: null, s: s });
      changed.push(ref);
    });
    return { row: r, kome: kome.r, total: tpl.totalRow, changed: changed };
  }
  /** 見本から直した所の場所: １点前年と、それで変わる単価差（表の中の行）・米除くの行（全部）（決めた答え 2026-12-02）／比の列（表の中の行・0.4.9 の比の色）
   *  → function (r, c) → '１点前年' | '米除く' | '比の色' | ''（比べる部品が「直した所」として別に数える。比の色は書式の色の決まりだけ） */
  function fixedPlaces(book) {
    var tpl = analyzeTemplate(book);
    var oc = tpl.valueCols.filter(function (vc) { return vc.field === '売上）１点単価前年'; }).map(function (vc) { return vc.c; })[0] || 0;
    var pc = tpl.headers.indexOf(norm('単価差')) + 1;
    var rc = {}; tpl.valueCols.forEach(function (vc) { if (RATIO_OF[vc.field]) rc[vc.c] = true; });
    var kr = komeJogaiRow(book, tpl);
    return function (r, c) {
      if (kr && r === kr) return '米除く';
      if (r > tpl.headerRow && r <= tpl.totalRow && (c === oc || (pc > 0 && c === pc))) return '１点前年';
      if (r > tpl.headerRow && r <= tpl.totalRow && rc[c]) return '比の色';
      return '';
    };
  }

  /** 共有の式（t="shared"）の、それぞれのセルでの本当の式 */
  function sharedFormulaMap(book) {
    var masters = {}; var out = new Map();
    book.sheet.rows.forEach(function (row) { row.cells.forEach(function (cl) { if (cl.f !== null && cl.fAttrs && /t="shared"/.test(cl.fAttrs) && cl.f !== '') { var si = (/si="(\d+)"/.exec(cl.fAttrs) || [])[1]; masters[si] = { r: row.r, c: cl.c, f: cl.f }; } }); });
    book.sheet.rows.forEach(function (row) { row.cells.forEach(function (cl) {
      if (cl.f === null) return;
      if (cl.f !== '') { out.set(row.r * 1000 + cl.c, cl.f); return; }
      var si = (/si="(\d+)"/.exec(cl.fAttrs || '') || [])[1];
      var m = masters[si];
      if (!m) throw fail('ひな形の式（' + cl.ref + '）のもとの式が見つかりません。');
      out.set(row.r * 1000 + cl.c, F.translate(m.f, row.r - m.r, cl.c - m.c));
    }); });
    return out;
  }

  /** 式の答えを計算して入れる。blankDivZero: 0 で割る式（#DIV/0!）は、その月は式を外して空にする（見本も、売上や予算が空の行には率の式を置いていない＝同じ決まり） */
  function recalc(book, opts) {
    opts = opts || {};
    var fmap = sharedFormulaMap(book);
    var g = X.gridOf(book);
    var memo = new Map(); var visiting = new Set();
    var res = { computed: 0, errors: [], skipped: [], blanked: [] };
    function get(r, c) { var k = r * 1000 + c; if (fmap.has(k)) return evalCell(r, c); var v = g.value(r, c); if (v && typeof v === 'object' && v.error) return v.error; return v; }
    function evalCell(r, c) {
      var k = r * 1000 + c;
      if (memo.has(k)) return memo.get(k);
      if (visiting.has(k)) throw fail('式が自分を参照しています（' + cellRef(r, c) + '）。');
      visiting.add(k);
      var v; try { v = F.evaluate(fmap.get(k), get); } catch (e) { v = undefined; }
      visiting.delete(k); memo.set(k, v); return v;
    }
    var div0 = [];
    fmap.forEach(function (f, k) { var v = evalCell(Math.floor(k / 1000), k % 1000); if (v === '#DIV/0!') div0.push(k); });
    if (div0.length && opts.blankDivZero) {
      var sis = {};
      div0.forEach(function (k) { var cl = book.sheet.cell(cellRef(Math.floor(k / 1000), k % 1000)); var m = cl && cl.fAttrs && /t="shared"/.test(cl.fAttrs) ? /si="(\d+)"/.exec(cl.fAttrs) : null; if (m) sis[m[1]] = true; });
      if (Object.keys(sis).length) {
        book.sheet.rows.forEach(function (row) { row.cells.forEach(function (cl) {
          var m = cl.f !== null && cl.fAttrs && /t="shared"/.test(cl.fAttrs) ? /si="(\d+)"/.exec(cl.fAttrs) : null;
          if (m && sis[m[1]]) { cl.f = fmap.get(row.r * 1000 + cl.c); cl.fAttrs = ''; cl.dirty = true; row.dirty = true; }
        }); });
      }
      div0.forEach(function (k) { var ref = cellRef(Math.floor(k / 1000), k % 1000); var cl = book.sheet.cell(ref); book.sheet.set(ref, { kind: 'blank', s: cl ? cl.s : undefined }); fmap.delete(k); res.blanked.push(ref); });
      memo = new Map();
    }
    fmap.forEach(function (f, k) {
      var r = Math.floor(k / 1000), c = k % 1000;
      var v = evalCell(r, c);
      if (v === undefined) { res.skipped.push(cellRef(r, c)); book.sheet.set(cellRef(r, c), { kind: 'cache', value: null }); return; }
      if (F.isErr(v)) res.errors.push(cellRef(r, c) + ' ' + v);
      book.sheet.set(cellRef(r, c), { kind: 'cache', value: (v === null ? 0 : v) });
      res.computed++;
    });
    return res;
  }
  function normalizeFmt(code) { return String(code).replace(/\[red\]/gi, '[Red]'); }

  /** 部門の計の行のうち subtotals（{ 部門の名前（norm）: 足した値 }）にある物は、足せる列の式（SUM）を足した値に替える（②旧分類の9月から: 動いた行を空にした部門）。
   *  率・差の式は同じ行を指すので、そのまま答えが合う → [部門の名前…] */
  function writeSubtotals(book, tpl, subtotals) {
    var done = [];
    if (!subtotals) return done;
    tpl.rows.forEach(function (row) {
      if (row.role !== 'subtotal') return;
      var v = subtotals[norm(row.group || '')];
      if (!v) return;
      tpl.valueCols.forEach(function (vc) {
        if (K.SUMMABLE.indexOf(vc.field) < 0) return;
        var ref = cellRef(row.r, vc.c), cl = book.sheet.cell(ref);
        if (!cl || cl.f === null || cl.f === undefined) return;
        if (cl.fAttrs && /t="shared"/.test(cl.fAttrs)) throw fail('「' + row.label + '」の行の式（' + ref + '）が共有の式です。ひな形を確かめてください。');
        var x = v[vc.field];
        book.sheet.set(ref, typeof x === 'number' && isFinite(x) ? { kind: 'num', value: x, s: cl.s } : { kind: 'blank', s: cl.s });
      });
      done.push(row.group);
    });
    var want = Object.keys(subtotals).filter(function (g) { return !tpl.rows.some(function (r) { return r.role === 'subtotal' && norm(r.group || '') === g; }); });
    if (want.length) throw fail('ひな形に、部門の計の行（' + want.join('・') + '）がありません。');
    return done;
  }

  // 数を入れられない行の見た目（0.4.7: ②旧分類の9月からの動いた行）: 行は薄い灰色・注記の字は控えめな茶色（地との差 5:1 ほど）
  var NOTE_FILL = 'F2F2F2', NOTE_INK = '9C5700';
  /** 数を入れられない行（値の表の行の note）: 分類３名の列から右を薄い色にし、売上）金額のセルに注記の字。その行の式は外す（差の 0 を出さない・字が右の空いたセルへはみ出せる）→ 行の数。
   *  外す式が共有の式（t="shared"）の仲間なら、仲間を全部ふつうの式に直してから外す（もとの式を外すと、仲間の式が読めなくなる＝recalc の 0 で割る式と同じ）。
   *  ほかの行の式がこの行を指すのは部門の計の SUM の範囲だけ（字は SUM で数えない・Excel も同じ） */
  function writeNotes(book, tpl, table) {
    var note = {}; table.rows.forEach(function (x) { if (x.note) note[x.key] = String(x.note); });
    var rows = tpl.rows.filter(function (r) { return r.role !== 'subtotal' && note[r.key]; });
    if (!rows.length) return 0;
    var first = Math.min.apply(null, tpl.valueCols.map(function (vc) { return vc.c; })), label = first - 1, at = {};
    rows.forEach(function (r) { at[r.r] = r; });
    var fmap = sharedFormulaMap(book), sis = {};
    var siOf = function (cl) { var m = cl.f !== null && cl.fAttrs && /t="shared"/.test(cl.fAttrs) ? /si="(\d+)"/.exec(cl.fAttrs) : null; return m ? m[1] : null; };
    book.sheet.rows.forEach(function (row) { if (at[row.r]) row.cells.forEach(function (cl) { var si = cl.c >= label ? siOf(cl) : null; if (si) sis[si] = true; }); });
    if (Object.keys(sis).length) book.sheet.rows.forEach(function (row) { row.cells.forEach(function (cl) { var si = siOf(cl); if (si && sis[si]) { cl.f = fmap.get(row.r * 1000 + cl.c); cl.fAttrs = ''; cl.dirty = true; row.dirty = true; } }); });
    rows.forEach(function (r) {
      var row = book.sheet.byRow.get(r.r); if (!row) return;
      row.cells.slice().forEach(function (cl) {
        if (cl.c < label) return;
        var ref = cellRef(r.r, cl.c), s = cl.s;
        if (cl.c === label) book.sheet.set(ref, { s: book.styles.withLook(s, { fill: NOTE_FILL }) });   // 分類３名の名前は残す
        else if (cl.c === first) book.sheet.set(ref, { kind: 'str', sstIndex: X.addSst(book, note[r.key]), s: book.styles.withLook(s, { fill: NOTE_FILL, color: NOTE_INK, h: 'left' }) });
        else book.sheet.set(ref, { kind: 'blank', s: book.styles.withLook(s, { fill: NOTE_FILL }) });
      });
    });
    return rows.length;
  }

  /** 値のセルに書く（率の列は、値の決まりで決めた表示形式を使う） */
  function writeValue(book, vc, value, fmt) {
    var cur = book.sheet.cell(cellRef(vc.r, vc.c));
    var s = cur ? Number(cur.s || 0) : 0;
    if (vc.ratio && fmt && value !== null && value !== undefined) s = book.styles.withNumFmt(s, normalizeFmt(fmt));
    if (value === null || value === undefined) book.sheet.set(cellRef(vc.r, vc.c), { kind: 'blank', s: s });
    else book.sheet.set(cellRef(vc.r, vc.c), { kind: 'num', value: value, s: s });
  }
  function setTitle(book, tpl, text) {
    var idx = X.addSst(book, text);
    var cur = book.sheet.cell(cellRef(tpl.titleCell.r, tpl.titleCell.c));
    book.sheet.set(cellRef(tpl.titleCell.r, tpl.titleCell.c), { kind: 'str', sstIndex: idx, s: cur ? cur.s : undefined });
  }
  function renameSheet(book, name) {
    if (!name || name === book.sheetName) return null;
    if (/[\\\/?*\[\]:]/.test(name) || name.length > 31) throw fail('シートの名前に使えない字があります: ' + name);
    var oldQ = book.sheetName, wb = book.workbookXml;
    wb = wb.replace(new RegExp('(<sheet\\b[^>]*name=")' + oldQ.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"'), '$1' + X.esc(name) + '"');
    wb = wb.split("'" + oldQ + "'!").join("'" + name + "'!").split('>' + oldQ + '!').join('>' + name + '!');
    return wb;
  }

  /**
   * 作る（ひな形 bytes ＋ 値の表）→ { bytes, fileName, title, checks, warnings }
   *   table: { product, area, period（kinds.periodOf）, rows: [{ key, values, fmts }] }
   */
  async function buildOutput(templateBytes, table, opts) {
    opts = opts || {};
    var book = await X.openBook(templateBytes, { remember: true });
    var r = fillSheet(book, table, opts);
    var wbXml = renameSheet(book, K.sheetName(table.area));
    // 式を外したときは、計算の順の表（calcChain）も外す（外した式の場所が残ると、Excel が「問題が見つかりました」と直しに入る＝本物の Excel で確かめた）
    var bytes = await X.saveBook(book, { workbookXml: wbXml || undefined, dropCalcChain: r.blanked > 0 || r.noted > 0, compress: opts.compress !== false, when: opts.when });
    return { bytes: bytes, fileName: K.PRODUCTS[table.product].file(table.period, table.area), title: r.title, product: table.product, area: table.area, month: table.period.key, checks: r.checks, warnings: r.warnings, valueCells: r.valueCells };
  }

  /**
   * 1枚のシート（book か、books.js の view）に値の表を入れる（保存はしない）→ { title, checks, warnings, valueCells, blanked, noted }
   *   行の対応は名前で引く。ひな形の行と値の表の行が合わなければ止める。表題を入れ、式の答えを計算する
   */
  function fillSheet(book, table, opts) {
    opts = opts || {};
    var prod = K.PRODUCTS[table.product];
    if (!prod) throw fail('作る物の形「' + table.product + '」がありません。');
    var tpl = analyzeTemplate(book);
    var checks = [], warnings = [];
    var byKey = {}; table.rows.forEach(function (x) { byKey[x.key] = x; });
    var missing = [], used = {};
    tpl.rows.forEach(function (row) { if (row.role === 'subtotal') return; if (!byKey[row.key]) missing.push(row.label); else used[row.key] = true; });
    var extra = table.rows.filter(function (x) { return !used[x.key]; }).map(function (x) { return x.label || x.key; });
    if (missing.length) throw fail('値の表に、ひな形の行「' + missing.join('」「') + '」がありません。');
    if (extra.length) throw fail('値の表に、ひな形に無い行「' + extra.join('」「') + '」があります。ひな形の入れ替え（見本の更新）が要ります。');
    var n = 0;
    tpl.valueCells.forEach(function (vc) { var x = byKey[vc.rowKey]; writeValue(book, vc, x.values[vc.field] === undefined ? null : x.values[vc.field], x.fmts ? x.fmts[vc.field] : null); n++; });
    var subs = writeSubtotals(book, tpl, table.subtotals);
    var noted = writeNotes(book, tpl, table);
    var lead = table.lead ? writeLead(book, tpl, table.lead) : false;
    fixKomeJogai(book, tpl); // 前の作り方のひな形でも、米除くは決まりの式で出す（同じ式なら何もしない）
    checks.push({ name: '値の数', ok: n === tpl.valueCells.length, text: '値のセル ' + n + ' / ' + tpl.valueCells.length + '（ひな形の全部に、値か空を入れた）' });
    if (subs.length) checks.push({ name: '部門の計', ok: true, text: subs.join('・') + 'の計は、足した値で入れた（空にした行の分を含む）' });
    if (noted) checks.push({ name: '注記の行', ok: true, text: noted + ' 行は数を入れられないので、薄い色と注記（式は外した）' });
    if (lead) checks.push({ name: '表の上の注記', ok: true, text: lead });
    var title = opts.title || prod.title(table.period, table.area);
    setTitle(book, tpl, title);
    var rc = recalc(book, { blankDivZero: opts.blankDivZero !== false });
    colorRatios(book, tpl);
    checks.push({ name: '式', ok: !rc.skipped.length, text: '式 ' + rc.computed + ' の答えを入れた' + (rc.skipped.length ? '（計算できない式 ' + rc.skipped.length + ': ' + rc.skipped.slice(0, 5).join('・') + '）' : '') });
    if (rc.blanked.length) warnings.push('0 で割る率の式 ' + rc.blanked.length + ' つは、この月は空にしました（見本でも、売上や予算が空の行には率の式がありません）: ' + rc.blanked.slice(0, 10).join('・') + (rc.blanked.length > 10 ? ' ほか' : ''));
    if (rc.errors.length) warnings.push('0 で割る式があります（Excel では #DIV/0! と出ます）: ' + rc.errors.slice(0, 8).join('・'));
    return { title: title, checks: checks, warnings: warnings, valueCells: n, blanked: rc.blanked.length, noted: noted, tpl: tpl };
  }

  /**
   * 前月の★（累計の表・手作りの見本でも、この道具が作った物でも）を読む → { title, info（readStarTitle）, rows: [{ key, label, values }], bad: [{ check, text }] }
   *   ひな形と見比べて、形（見出しの行・見出しの字・行の並び）が違えば bad に書く。値のセルが数でも空でもなければ bad に書く
   */
  async function readStar(bytes, templateBytes) {
    var out = { title: '', info: null, rows: [], bad: [] };
    var book; try { book = await X.openBook(bytes); } catch (e) { out.bad.push({ check: '表の形', text: 'Excel のファイルとして開けません。' }); return out; }
    var tpl; try { tpl = analyzeTemplate(book); } catch (e) { out.bad.push({ check: '表の形', text: (e.userMessage || e.message) + '（★の累計の表ではない見込み）' }); return out; }
    out.title = tpl.titleCell.text; out.info = K.readStarTitle(tpl.titleCell.text);
    if (templateBytes) {
      var tb = await X.openBook(templateBytes, { remember: true }); var tt = analyzeTemplate(tb);
      var why = [];
      if (tt.headerRow !== tpl.headerRow) why.push('見出しの行が ' + tpl.headerRow + ' 行目（見本は ' + tt.headerRow + ' 行目）');
      var hd = []; for (var i = 0; i < Math.max(tt.headers.length, tpl.headers.length); i++) if ((tt.headers[i] || '') !== (tpl.headers[i] || '')) hd.push(X.colName(i + 1) + '列');
      if (hd.length) why.push('見出しの字が見本と違う列: ' + hd.slice(0, 6).join('・') + (hd.length > 6 ? ' ほか' : ''));
      var rk = function (t) { return t.rows.map(function (x) { return x.r + ':' + x.role + ':' + (x.key || x.label); }).join('\n'); };
      if (rk(tt) !== rk(tpl)) {
        var tk = {}; tt.rows.forEach(function (x) { tk[x.key || x.label] = true; }); var sk = {}; tpl.rows.forEach(function (x) { sk[x.key || x.label] = true; });
        var add = tpl.rows.filter(function (x) { return !tk[x.key || x.label]; }).map(function (x) { return x.label; }), lack = tt.rows.filter(function (x) { return !sk[x.key || x.label]; }).map(function (x) { return x.label; });
        why.push('行が見本と違う' + (add.length ? '・見本に無い行: ' + add.join('・') : '') + (lack.length ? '・見本の行が無い: ' + lack.join('・') : '') + (!add.length && !lack.length ? '（並び・場所が違う）' : ''));
      }
      if (why.length) out.bad.push({ check: '表の形', text: why.join('。') + '。' });
    }
    var g = X.gridOf(book); var byKey = {};
    tpl.rows.forEach(function (row) { if (row.role !== 'subtotal') { byKey[row.key] = { key: row.key, label: row.label, values: {} }; out.rows.push(byKey[row.key]); } });
    var notNum = [];
    tpl.valueCells.forEach(function (vc) { var v = g.value(vc.r, vc.c); if (v !== null && typeof v !== 'number') { notNum.push(cellRef(vc.r, vc.c)); v = null; } byKey[vc.rowKey].values[vc.field] = v; });
    if (notNum.length) out.bad.push({ check: '数の欄', text: '数でない値のセルがあります: ' + notNum.slice(0, 8).join('・') + (notNum.length > 8 ? ' ほか' : '') + '。' });
    return out;
  }

  /** 表の上（見出しの1つ上の行・分類２名の列）に注記1行（0.4.9: (推定)の行の説明）。字は注記の茶色・右の空いたセルへはみ出す。
   *  表題の行や、字のあるセルには書かない（止める）→ 書いた字 */
  function writeLead(book, tpl, text) {
    var r = tpl.headerRow - 1, c = tpl.labelCols.group;
    if (r <= tpl.titleCell.r) throw fail('表の上に注記を書く行がありません（表題のすぐ下が見出し）。ひな形を確かめてください。');
    var ref = cellRef(r, c), cur = book.sheet.cell(ref);
    if (cur && cur.v !== null && cur.v !== undefined && cur.v !== '') throw fail('表の上の注記を書くセル（' + ref + '）に、もう字があります。ひな形を確かめてください。');
    var row = book.sheet.byRow.get(r), base = cur ? cur.s : (row && row.cells[0] ? row.cells[0].s : 0);
    book.sheet.set(ref, { kind: 'str', sstIndex: X.addSst(book, String(text)), s: book.styles.withLook(base, { color: NOTE_INK }) });
    return String(text);
  }

  var api = { EST_MARK: EST_MARK, stripEst: stripEst, writeLead: writeLead, colorRatios: colorRatios, ratioLook: ratioLook, FMT_GAIN: FMT_GAIN, FMT_COST: FMT_COST, analyzeTemplate: analyzeTemplate, valueRowsOf: valueRowsOf, komeJogaiRow: komeJogaiRow, fixKomeJogai: fixKomeJogai, fixedPlaces: fixedPlaces, buildOutput: buildOutput, fillSheet: fillSheet, readStar: readStar, recalc: recalc, sharedFormulaMap: sharedFormulaMap, normalizeFmt: normalizeFmt };
  if (isNode) module.exports = api; else root.YakuinBuild = api;
})(typeof window !== 'undefined' ? window : globalThis);
