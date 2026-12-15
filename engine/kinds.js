// 作る物の決まり（1か所）: 役員の2つ（4月からの累計の 部門別・惣菜）の、表題・ファイル名・シート名と、月の字・年度（4月〜3月）の決まり。
//   見本（手作りの出来上がり）から読み取った決まり。根拠は 設計\決まりの表.md。
//   ★＝年度の4月から作る月までの単月を足す（4月は4月だけ・1か月ずつ。はじめの累計の1本は、その月の1か月分が欠けたときだけ＝engine\stars.js の sourcesFor）。月の字は作る月から決める。
//   🔶 見立て（見本が無い所）: 4月（累計が1か月だけ）と、1〜3月（年をまたぐ）の書き方。その月に初めて作るときは目で確かめる。
(function (root) {
  'use strict';
  // 書き出しの列（基幹の帳票 06-2 の見出しのまま・B列から U列の順）。A列は空。U列より右は無い
  var FIELDS_062 = ['分類２名', '分類３名', '売上）金額', '売上）予算', '売上）予算比', '売上）前年', '売上）前年比', '部門客単価', '部門客単価前年', '売上）点数', '前年同月売上数量', '売上）１点単価', '売上）１点単価前年', '買上点数', '買上点数前年', '粗利）金額', '粗利）予算', '粗利）予算比', '粗利）前年', '粗利）前年比'];
  // 2026-12 の書き出し（新GS）は、売上）前年比 の後ろに 部門客数・前年同月部門客数 の2列がある（B列から W列の22列）。客数は、この列をそのまま使う
  var FIELDS_062C = FIELDS_062.slice(0, 7).concat(['部門客数', '前年同月部門客数'], FIELDS_062.slice(7));
  var LAYOUTS_062 = [FIELDS_062C, FIELDS_062]; // 読める見出しの並び（どちらかに1字も違わず合うこと）
  var CUST_FIELDS = ['部門客数', '前年同月部門客数'];
  var FIRST_COL = 2; // B列から
  var LAST_COL = FIRST_COL + FIELDS_062.length - 1; // U列（21列目）まで（20列の形）
  var REPORT_062 = '06-2_販売実績表（部門別）';
  // 合計を足し算で確かめる列（金額・数量。率・単価は足せない）
  var SUMMABLE = ['売上）金額', '売上）予算', '売上）前年', '売上）点数', '前年同月売上数量', '粗利）金額', '粗利）予算', '粗利）前年'];
  // 出来上がりの見出しの字（空白を除いた形）→ 書き出しの列。名前が違うのは1つだけ
  var HEADER_ALIAS = { '売上）１点前年': '売上）１点単価前年' };

  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  function reiwa(y) { return y - 2018; }
  function fiscalYear(y, m) { return m >= 4 ? y : y - 1; }

  /** 月の字の決まり: 書き出しの年月の終わり（to＝{y, m}）→ 年度・4月からの範囲の字。ここだけで決める */
  function periodOf(to) {
    var fy = fiscalYear(to.y, to.m);
    return {
      y: to.y, m: to.m, fy: fy, reiwaFy: reiwa(fy),
      from: String(fy) + '04', to: String(to.y) + pad2(to.m), key: to.y + '-' + pad2(to.m),
      range: to.m === 4 ? '4' : '4-' + to.m,          // 「4-9」月（4月だけは「4」月 🔶）
      draft: to.m === 4 || to.m <= 3                    // 見本の無い書き方の月 🔶
    };
  }

  /** 作る物（2つだけ）。a＝エリアの名前（窓口が返す条件の area・いまは 首都圏） */
  var PRODUCTS = {
    bumon_c: {
      family: 'bumon', label: '販売実績表（部門別）4月からの累計', short: '部門別',
      title: function (p, a) { return '令和' + p.reiwaFy + '年度' + p.range + '月　販売実績表（部門別）' + a + '店舗'; },
      file: function (p, a) { return 'R' + pad2(p.reiwaFy) + '.' + p.range + '月販売実績表（' + a + '部門別）.xlsx'; }
    },
    souzai_c: {
      family: 'souzai', label: '惣菜販売実績表 4月からの累計', short: '惣菜',
      title: function (p, a) { return '令和' + p.reiwaFy + '年' + (p.m === 4 ? '4月累計' : '4月-' + p.m + '月累計') + '　惣菜販売実績表（' + a + '）'; },
      file: function (p, a) { return '令和' + p.reiwaFy + '年度' + p.range + '月惣菜販売実績表（' + a + '）.xlsx'; }
    }
  };
  var PRODUCT_ORDER = ['bumon_c', 'souzai_c'];
  /** 単月のシートの表題（0.5.0・本は単月と累計のシートが交互）。部門別は見本の単月の書き方（令和8年度8月　販売実績表）・惣菜は年度と「単月」を書く */
  function monthTitle(product, p, a) {
    return product === 'bumon_c'
      ? '令和' + p.reiwaFy + '年度' + p.m + '月　販売実績表（部門別）' + a + '店舗'
      : '令和' + p.reiwaFy + '年度' + p.m + '月単月　惣菜販売実績表（' + a + '）';
  }
  // シート名の元＝エリアの名前（見本のシート名「首都圏」）。本では「首都圏 単月」「首都圏 累計」（stars.sheetNameOf）
  function sheetName(area) { return area; }
  // エリアの名前・抽出条件は、ここに置かない（公開の画面に入るため）。窓口が返す「作る物の条件」（gas/Targets.gs）にある。

  /** ★の表題 → { product, area, period }（読めなければ null）。この道具が作った物も、手作りの見本も同じ書き方 */
  function readStarTitle(text) {
    var t = String(text || '').replace(/[\s　]+/g, '');
    var m, fyR, mm, area, product;
    if ((m = /^令和(\d+)年度(?:4-)?(\d+)月販売実績表（部門別）(.+?)店舗$/.exec(t))) { product = 'bumon_c'; fyR = Number(m[1]); mm = Number(m[2]); area = m[3]; }
    else if ((m = /^令和(\d+)年4月(?:-(\d+)月)?累計惣菜販売実績表（(.+?)）$/.exec(t))) { product = 'souzai_c'; fyR = Number(m[1]); mm = m[2] ? Number(m[2]) : 4; area = m[3]; }
    else return null;
    if (/^令和\d+年度\d+月販売/.test(t) && mm !== 4) return null; // 「令和8年度8月　販売実績表」＝単月の表（累計ではない）
    var fy = fyR + 2018;
    return { product: product, area: area, period: periodOf({ y: mm >= 4 ? fy : fy + 1, m: mm }) };
  }

  var api = { FIELDS_062: FIELDS_062, FIELDS_062C: FIELDS_062C, LAYOUTS_062: LAYOUTS_062, CUST_FIELDS: CUST_FIELDS, FIRST_COL: FIRST_COL, LAST_COL: LAST_COL, REPORT_062: REPORT_062, SUMMABLE: SUMMABLE, HEADER_ALIAS: HEADER_ALIAS, PRODUCTS: PRODUCTS, PRODUCT_ORDER: PRODUCT_ORDER, monthTitle: monthTitle, periodOf: periodOf, sheetName: sheetName, fiscalYear: fiscalYear, reiwa: reiwa, pad2: pad2, readStarTitle: readStarTitle };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.YakuinKinds = api;
})(typeof window !== 'undefined' ? window : globalThis);
