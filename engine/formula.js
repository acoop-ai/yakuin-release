// 式の部品（外の部品なし）: 式の場所ずらし（共有の式・行を足したとき）と、式の答えの計算（ひな形に入っている形だけ）。
//   計算できる形: 足す・引く・掛ける・割る・かっこ・SUM（範囲と並べた場所）。空のセルは 0。0 で割ると #DIV/0!。
//   それ以外の形が来たら、答えを入れずに（Excel が開いたときに計算する）「計算できない式」として数える。
(function (root) {
  'use strict';
  function colIndex(letters) { var n = 0; for (var i = 0; i < letters.length; i++) n = n * 26 + (letters.charCodeAt(i) - 64); return n; }
  function colName(n) { var s = ''; while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; }

  var REF_RE = /(\$?)([A-Z]{1,3})(\$?)(\d+)(?![\d(A-Za-z_])/g;
  /** 式の中のセルの場所を dr 行・dc 列ずらす（$ の付いた所はずらさない）。文字（"…"）の中は触らない */
  function translate(formula, dr, dc) {
    var parts = String(formula).split('"');
    for (var i = 0; i < parts.length; i += 2) {
      parts[i] = parts[i].replace(REF_RE, function (m, ac, col, ar, row, off, whole) {
        var prev = whole[off - 1];
        if (prev && /[A-Za-z_]/.test(prev)) return m; // 関数の名前の一部など
        var c = ac ? col : colName(colIndex(col) + dc);
        var r = ar ? row : String(Number(row) + dr);
        return ac + c + ar + r;
      });
    }
    return parts.join('"');
  }

  function tokenize(s) {
    var out = []; var i = 0;
    while (i < s.length) {
      var ch = s[i];
      if (ch === ' ') { i++; continue; }
      var m;
      var rest = s.slice(i);
      if ((m = /^(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+)/.exec(rest))) { out.push({ t: 'num', v: Number(m[1]) }); i += m[1].length; continue; }
      if ((m = /^\$?([A-Z]{1,3})\$?(\d+):\$?([A-Z]{1,3})\$?(\d+)/.exec(rest))) { out.push({ t: 'range', c1: colIndex(m[1]), r1: Number(m[2]), c2: colIndex(m[3]), r2: Number(m[4]) }); i += m[0].length; continue; }
      if ((m = /^([A-Z]+)\(/.exec(rest))) { out.push({ t: 'fn', v: m[1] }); i += m[1].length; continue; }
      if ((m = /^\$?([A-Z]{1,3})\$?(\d+)/.exec(rest))) { out.push({ t: 'ref', c: colIndex(m[1]), r: Number(m[2]) }); i += m[0].length; continue; }
      if ('+-*/(),^'.indexOf(ch) >= 0) { out.push({ t: 'op', v: ch }); i++; continue; }
      throw new Error('式の形に対応していません: ' + s);
    }
    return out;
  }

  var ERR = { div0: '#DIV/0!', value: '#VALUE!' };
  function isErr(v) { return typeof v === 'string' && v[0] === '#'; }

  /** 式を計算する。get(r, c) → 数・null・文字・エラー文字 */
  function evaluate(formula, get) {
    var toks = tokenize(String(formula).replace(/^=/, ''));
    var p = 0;
    function peek() { return toks[p]; }
    function next() { return toks[p++]; }
    function num(v) {
      if (isErr(v)) return v;
      if (v === null || v === undefined || v === '') return 0;
      if (typeof v === 'number') return v;
      if (typeof v === 'boolean') return v ? 1 : 0;
      return ERR.value;
    }
    function bin(a, op, b) {
      a = num(a); b = num(b);
      if (isErr(a)) return a; if (isErr(b)) return b;
      if (op === '+') return a + b;
      if (op === '-') return a - b;
      if (op === '*') return a * b;
      if (op === '/') return b === 0 ? ERR.div0 : a / b;
      if (op === '^') return Math.pow(a, b);
      throw new Error('式の記号に対応していません: ' + op);
    }
    function primary() {
      var t = next();
      if (!t) throw new Error('式が途中で終わっています: ' + formula);
      if (t.t === 'num') return t.v;
      if (t.t === 'ref') return get(t.r, t.c);
      if (t.t === 'op' && t.v === '(') { var v = expr(); var c = next(); if (!c || c.v !== ')') throw new Error('かっこが閉じていません: ' + formula); return v; }
      if (t.t === 'op' && t.v === '-') { var u = primary(); u = num(u); return isErr(u) ? u : -u; }
      if (t.t === 'op' && t.v === '+') return num(primary());
      if (t.t === 'fn') {
        if (t.v !== 'SUM') throw new Error('式の関数に対応していません: ' + t.v);
        var o = next(); if (!o || o.v !== '(') throw new Error('式の形に対応していません: ' + formula);
        var total = 0; var err = null;
        for (;;) {
          var a = peek();
          if (a && a.t === 'op' && a.v === ')') { next(); break; }
          if (a && a.t === 'range') {
            next();
            for (var r = a.r1; r <= a.r2; r++) for (var c2 = a.c1; c2 <= a.c2; c2++) { var x = get(r, c2); if (isErr(x)) err = err || x; else if (typeof x === 'number') total += x; }
          } else {
            var val = expr();
            if (isErr(val)) err = err || val; else if (typeof val === 'number') total += val;
          }
          var sep = next();
          if (!sep) throw new Error('式が途中で終わっています: ' + formula);
          if (sep.v === ')') break;
          if (sep.v !== ',') throw new Error('式の形に対応していません: ' + formula);
        }
        return err || total;
      }
      throw new Error('式の形に対応していません: ' + formula);
    }
    function power() { var v = primary(); while (peek() && peek().v === '^') { next(); v = bin(v, '^', primary()); } return v; }
    function term() { var v = power(); while (peek() && (peek().v === '*' || peek().v === '/')) { var op = next().v; v = bin(v, op, power()); } return v; }
    function expr() { var v = term(); while (peek() && (peek().v === '+' || peek().v === '-')) { var op = next().v; v = bin(v, op, term()); } return v; }
    var out = expr();
    if (p < toks.length) throw new Error('式の形に対応していません: ' + formula);
    return out;
  }

  var api = { translate: translate, evaluate: evaluate, isErr: isErr, colIndex: colIndex, colName: colName };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.YakuinFormula = api;
})(typeof window !== 'undefined' ? window : globalThis);
