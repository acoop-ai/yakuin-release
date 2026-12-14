// 書き出しの見分け（0.4.0）: 入れた書き出しが「どの置き場（slot）」の物かを、中身だけで決める（ファイルの名前には頼らない）。
//   置き場＝ 新旧（new＝新GS の新分類／old＝旧GS の旧分類）× 種類（bumon 部門別・souzai 惣菜）× エリア × 期間（月 or はじめの累計）
//   - 新旧: 行の名前で決める（新＝青果・精肉・一般食品・温惣菜…／旧＝農産・畜産・一食…）。旧GS は足す店（extra）の物だけ使う（0.5.0 で②旧分類の本をやめた）
//   - ＳＭ外・旧GS のエリアの書き出し（②旧分類に使っていた物）は、見分けたうえで「使いません」と止める
//   - 種類: 抽出条件の 分類１名・分類２名
//   - エリア: 抽出条件の グループ１名・グループ２名・店舗名 が、窓口の条件（gas/Targets.gs の areas・extra）のどれかと同じ集まり（並びは問わない）
//   - 期間: 1か月分（from＝to）か、はじめに1回だけ入れる累計（4月〜first.to・足す店は 4月〜extra.to）
//   - 年度（0.4.7）: はじめの累計と足す店は、その年度（first.fy・extra[].fy）だけ。ほかの年度は 4月から1か月ずつ（yearOf）
//   エリアの名前・店の名前は、ここに置かない（窓口がログインのあとに返す targets にある）。
(function (root) {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var R = isNode ? require('./reports.js') : root.YakuinReports;
  var norm = R.norm;

  var NEW_MARK = ['青果', '精肉', '一般食品'], OLD_MARK = ['農産', '畜産', '一食', 'その他１', 'その他２'];
  var NEW_ITEM = ['温惣菜', '冷惣菜'];
  var KIND_LABEL = { bumon: '部門別', smgai: 'ＳＭ外', souzai: '惣菜' };
  var GEN_LABEL = { 'new': '新GS', old: '旧GS' };
  var USE_NOT_SMGAI = 'ＳＭ外 の書き出しは使いません（旧分類の本をやめたため）。';
  var USE_NOT_OLD = '旧GS のエリアの書き出しは使いません（旧分類の本をやめたため）。エリアは新GS の書き出しを入れてください。';

  function sameSet(a, b) { var x = (a || []).map(norm).sort().join('|'), y = (b || []).map(norm).sort().join('|'); return x === y; }
  function list(a) { return (a && a.length) ? a.join('・') : 'なし'; }

  /** 行の名前から新旧 → 'new' | 'old' | ''（決められない） */
  function genOf(exp) {
    var g2 = {}, g3 = {};
    exp.rows.forEach(function (x) { if (x.kind === 'detail') { g2[norm(x['分類２名'])] = true; g3[norm(x['分類３名'])] = true; } });
    if (NEW_MARK.some(function (n) { return g2[norm(n)]; }) || NEW_ITEM.some(function (n) { return g3[norm(n)]; })) return 'new';
    if (OLD_MARK.some(function (n) { return g2[norm(n)]; })) return 'old';
    if (g2[norm('惣菜')] && g3[norm('惣菜')]) return 'old'; // 惣菜だけの書き出し（旧分類は「惣菜 惣菜」の行がある）
    if (g2[norm('ＳＭ外')]) return 'new';
    return '';
  }
  /** 抽出条件の分類 → 種類 */
  function kindOf(c) {
    if (sameSet(c.b1, ['ＳＭ']) && !c.b2.length && !c.b3.length) return 'bumon';
    if (sameSet(c.b1, ['ＳＭ外']) && !c.b2.length && !c.b3.length) return 'smgai';
    if (sameSet(c.b1, ['ＳＭ']) && sameSet(c.b2, ['惣菜']) && !c.b3.length) return 'souzai';
    return '';
  }
  /** エリアの絞り（{ g1, g2, stores }）→ 抽出条件の字（並びは窓口の条件のまま） */
  function whereText(w) {
    var part = function (name, v) { return !v || !v.length ? '' : '[' + name + '] = ' + (v.length === 1 ? v[0] : '( ' + v.join(' または ') + ' )'); };
    return [part('グループ１名', w.g1), part('グループ２名', w.g2), part('店舗名', w.stores)].filter(Boolean).join(' かつ ');
  }
  function kindText(kind) { return kind === 'smgai' ? '[分類１名] = ＳＭ外' : kind === 'souzai' ? '[分類１名] = ＳＭ かつ [分類２名] = 惣菜' : '[分類１名] = ＳＭ'; }
  /** エリアの条件（種類で違う所: 惣菜は店を絞るエリアがある） */
  function whereOf(a, gen, kind) {
    var w = a.where;
    if (kind === 'souzai' && a.souzaiStores) w = { g1: w.g1, g2: w.g2, stores: a.souzaiStores };
    return w || {};
  }
  /** 頼む抽出条件の文（GS の書き出しと同じ書き方） */
  function condText(targets, gen, kind, area, from, to) {
    var a = areaSpec(targets, area);
    var w = whereText(whereOf(a, gen, kind));
    return '(([年月] >= ' + from + ')かつ([年月] <= ' + to + ')' + (w ? 'かつ(' + w + ')' : '') + 'かつ([既存店区分] = ' + targets.kizon.join(' または ') + ')かつ(' + kindText(kind) + '))';
  }
  /** 年月（YYYYMM）→ 年度（4月の年） */
  function fyOfYm(ym) { ym = String(ym); var y = Number(ym.slice(0, 4)), m = Number(ym.slice(4, 6)); return m >= 4 ? y : y - 1; }
  /**
   * その年度の決まり（0.4.7）→ { start: はじめの年度か, firstTo: はじめの1本の終わりの月 'MM'（ほかの年度は '04'＝4月の1か月分）, extra: [その年度に足す店] }
   *   はじめの累計（first）と足す店（extra）は、fy の年度だけ。fy の無い古い条件は、どの年度にも当てる（前と同じ）
   */
  function yearOf(targets, fy) {
    var f = targets.first || {}, start = f.fy == null || Number(f.fy) === Number(fy);
    return { start: start, firstTo: start ? f.to : '04', extra: (targets.extra || []).filter(function (e) { return e.fy == null ? start : Number(e.fy) === Number(fy); }) };
  }
  function areaSpec(targets, area) { return targets.areas.concat(targets.extra || []).filter(function (a) { return a.area === area; })[0] || null; }

  /**
   * 書き出し（readExport の結果）→ { ok, slot: { gen, kind, area, from, to, span: 'month'|'first', key }, why: [止めた理由…] }
   *   span 'first'＝はじめに1回だけ入れる累計（4月〜targets.first.to・足す店は 4月〜その extra.to）
   */
  function identify(exp, targets) {
    var why = [];
    var c = exp.cond;
    var gen = genOf(exp), kind = kindOf(c);
    if (!kind) why.push('分類の条件（分類１名 = ' + list(c.b1) + '・分類２名 = ' + list(c.b2) + '・分類３名 = ' + list(c.b3) + '）が、部門別・ＳＭ外・惣菜のどれでもありません。');
    if (!gen) why.push('行の名前から、新GS（新分類）か旧GS（旧分類）かを決められません。');
    var hit = null, dropped = false;
    if (kind === 'smgai') { why.push(USE_NOT_SMGAI); dropped = true; }
    if (gen && kind && !dropped) {
      targets.areas.concat(targets.extra || []).forEach(function (a) {
        if (hit) return;
        if ((a.gen || 'new') !== gen) return; // 旧GS は足す店（gen 'old'）だけ
        if (a.kinds && a.kinds.indexOf(kind) < 0) return;
        if (kind === 'souzai' && !a.souzaiStores && !a.kinds) return; // 惣菜の書き出しを使わないエリア（部門別の惣菜の行から作る）
        var w = whereOf(a, gen, kind);
        if (sameSet(c.g1, w.g1) && sameSet(c.g2, w.g2) && sameSet(c.stores, w.stores)) hit = a;
      });
      if (gen === 'old' && !hit) { why.push(USE_NOT_OLD); dropped = true; }
      else if (!hit) why.push('エリアの絞り（グループ１名 = ' + list(c.g1) + '・グループ２名 = ' + list(c.g2) + '・店舗名 ' + (c.stores.length ? c.stores.length + ' 店' : 'なし') + '）が、どのエリアの条件とも合いません（' + GEN_LABEL[gen] + '・' + KIND_LABEL[kind] + '）。');
    }
    if (!sameSet(c.kizon, targets.kizon)) why.push('既存店区分が ' + list(c.kizon) + ' です（今の条件は ' + targets.kizon.join('・') + '）。');
    if (c.unknown.length) why.push('知らない欄（' + c.unknown.join('・') + '）が条件にあります。');
    if (c.ops.length) why.push('「=」でない比べ方（' + c.ops.join('・') + '）が条件にあります。');
    var span = '', from = c.from || '', to = c.to || '';
    if (dropped) { /* 使わない書き出し: 期間は見ない */ }
    else if (!/^\d{6}$/.test(from) || !/^\d{6}$/.test(to)) why.push('抽出条件に年月が見つかりません。');
    else {
      var fy = fyOfYm(to), yr = yearOf(targets, fy), isExtra = !!hit && (targets.extra || []).indexOf(hit) >= 0;
      if (isExtra && yr.extra.indexOf(hit) < 0) why.push(hit.area + 'の書き出しは、令和' + (fy - 2018) + '年度は要りません（' + (hit.closed || '足す店') + '）。');
      else if (from === to) span = 'month';
      else {
        var firstTo = hit && hit.firstTo ? hit.firstTo : yr.firstTo;
        if (yr.start && from.slice(4) === '04' && to.slice(4) === firstTo && to.slice(0, 4) === from.slice(0, 4)) span = 'first';
        else if (!yr.start) why.push(from + '〜' + to + ' は1か月分ではありません（令和' + (fy - 2018) + '年度は、4月から1か月ずつ入れます）。');
        else why.push(from + '〜' + to + ' は、1か月分でも、はじめに入れる累計（4月〜' + Number(firstTo) + '月）でもありません。');
      }
    }
    var slot = { gen: gen, kind: kind, area: hit ? hit.area : '', from: from, to: to, span: span };
    slot.key = [gen, kind, slot.area, from, to].join('|');
    return { ok: !why.length, slot: slot, why: why };
  }

  var api = { USE_NOT_SMGAI: USE_NOT_SMGAI, USE_NOT_OLD: USE_NOT_OLD, yearOf: yearOf, fyOfYm: fyOfYm, identify: identify, genOf: genOf, kindOf: kindOf, condText: condText, whereText: whereText, whereOf: whereOf, areaSpec: areaSpec, KIND_LABEL: KIND_LABEL, GEN_LABEL: GEN_LABEL };
  if (isNode) module.exports = api; else root.YakuinSlots = api;
})(typeof window !== 'undefined' ? window : globalThis);
