/*  File readers. Each returns an array of { name, f, zr, zi } (Float64Arrays; f in Hz, Zi as measured, i.e. negative for
 *  capacitive behaviour) with
 *    unit     the unit of zr and zi, one of Y.units.Z; given: the units named in the file, { f, z, phase }, '' for none; scale: the factors
 *             by which the numbers of the file were multiplied to give zr and zi (none: as in the file); from: what fixed the units when the file
 *             does not name them, "format" or "definition"; degrees, radians: a phase without a unit was read so (radians: LabOne)
 *    sr, si   the standard deviations of zr and zi, and mask (Uint8Array), when the file has them
 *    factor   the correction factor by which Z was multiplied before, in files written by Save data
 *  Z in Ω·cm² or Ω·cm is given as such: Y.state.toOhm converts it to Ω with the area and the thickness, which the program asks for.
 *  The array also carries skipped (the number of rows left out), warnings (sentences about what is unclear in the file, its
 *  units above all) and format (automatic reading).
 *  Every reader takes the units from Y.units, so all follow one set of rules (help.html, "Units"). Decimal commas are
 *  accepted whenever the field separator is not a comma.
 *  Definitions are native XML (<impedanceFormat>, version 3 only) parsed with the browser DOMParser; numerical readers
 *  are DOM-free. writers.definitionXML writes them. autoRead picks a format from <detect> rules and built-ins.
 */
Y.readers = (function () {
  'use strict';
  var U = Y.units, quote = U.quote;
  var SEP_LABEL = { auto: 'auto', tab: 'TAB', space: 'space', comma: ',', semicolon: ';' };

  // Text of a file from its bytes. UTF-16 ("Unicode text" of Excel or Notepad) when the file starts with its byte-order
  // mark FF FE or FE FF, or, without one, when every other byte of the start is 0 (plain text in UTF-16); UTF-8
  // otherwise (a UTF-8 byte-order mark is dropped). Bytes that are not UTF-8 are in the older one-byte code of Windows
  // (EC-Lab and other instrument programs), where the signs of units such as cm², ° and µ have one byte.
  function decode(bytes) {
    var b = bytes, n = b.length, enc = 'utf-8';
    if (n >= 2 && b[0] === 0xff && b[1] === 0xfe) enc = 'utf-16le';
    else if (n >= 2 && b[0] === 0xfe && b[1] === 0xff) enc = 'utf-16be';
    else if (n >= 4) {
      var m = Math.min(n >> 1, 1000), z0 = 0, z1 = 0;
      for (var i = 0; i < m; i++) { if (!b[2 * i]) z0++; if (!b[2 * i + 1]) z1++; }
      if (z1 > 0.4 * m && !z0) enc = 'utf-16le'; else if (z0 > 0.4 * m && !z1) enc = 'utf-16be';
    }
    if (enc === 'utf-8') { try { return new TextDecoder(enc, { fatal: true }).decode(b); } catch (e) { enc = 'windows-1252'; } }
    return new TextDecoder(enc).decode(b);
  }

  // \r\n, \r\r\n (MFLI ZView exports) and a lone \r all end a line. Inside a quoted heading of two to four lines, as spreadsheets write them, a line
  // break is a space (short lines only, so that a lone quote cannot join rows of numbers, and no line that begins with #: two names of datasets
  // may hold a quote each).
  var BROKEN_HEADING = /(^|[\t,;\n])"([^"\n]{0,60}(?:\n[^"\n]{0,60}){1,3})"(?=[\t,;\n]|$)/g;
  function lines(text) {
    var s = String(text).replace(/\r+\n/g, '\n').replace(/\r/g, '\n');
    if (s.indexOf('"') >= 0) s = s.replace(BROKEN_HEADING, function (all, a, b) { return /\n#/.test(b) ? all : a + '"' + b.replace(/\n/g, ' ') + '"'; });
    return s.split('\n');
  }
  function baseName(name) { return String(name || 'data').replace(/^.*[\\/]/, '').replace(/\.[^.]*$/, ''); }

  // A number written with commas, when the comma is not the field separator. One comma and no point: a decimal comma
  // (1,5 and also 1,000, which is 1). Commas and a point: the last of the two is the decimal sign, the other groups
  // the thousands (1,234.5 and 1.234,5 are both 1234.5). Several commas alone group thousands (1,234,567). Anything
  // else is not a number (NaN), never a guess.
  function deComma(s) {
    var c = s.indexOf(','), p = s.lastIndexOf('.');
    if (c < 0) return s;
    if (p < 0) {
      if (c === s.lastIndexOf(',')) return s.replace(',', '.');
      return /^[-+]?\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : 'NaN';
    }
    if (s.lastIndexOf(',') > p) return /^[-+]?\d{1,3}(\.\d{3})+,\d*([eE][-+]?\d+)?$/.test(s) ? s.replace(/\./g, '').replace(',', '.') : 'NaN';
    return /^[-+]?\d{1,3}(,\d{3})+\.\d*([eE][-+]?\d+)?$/.test(s) ? s.replace(/,/g, '') : 'NaN';
  }
  // dec: the decimal sign of the table (decimalSign), '' when its numbers do not tell it. Then decComma counts: a lone comma is a decimal
  // comma, except in a comma-separated line, where it can only stand within quotes ("1,000.5") and groups thousands.
  // Also read: the minus signs of printed text, and thousands grouped by spaces or apostrophes (100 000, 100'000).
  var GROUPED = /^[-+]?\d{1,3}(,\d{3})+(\.\d*)?([eE][-+]?\d+)?$/, COMMA = /^[-+]?(\d{1,3}(\.\d{3})+|\d*)(,\d*)?([eE][-+]?\d+)?$/;
  function num(s, decComma, dec) {
    if (s == null) return NaN;
    var v = dec === ',' ? NaN : Number(s);
    if (v === v) return String(s).trim() ? v : NaN;
    s = String(s).trim().replace(/^"|"$/g, '').replace(/[\u2212\u2013]/g, '-').replace(/(\d)[ \u00a0\u202f'\u2019](?=\d{3}(?!\d))/g, '$1');
    if (!s) return NaN;
    if (dec === ',') return COMMA.test(s) ? Number(s.replace(/\./g, '').replace(',', '.')) : NaN;
    if (s.indexOf(',') >= 0) s = decComma && dec !== '.' ? deComma(s) : GROUPED.test(s) ? s.replace(/,/g, '') : 'NaN';
    return Number(s);
  }

  // Fields between double quotes may hold the separator ("1,000" in a comma-separated file); "" is a quote.
  function splitQuoted(l, ch) {
    var out = [], cur = '', q = false, blank = true;         // blank: nothing but spaces in this field so far
    for (var i = 0; i < l.length; i++) {
      var c = l.charAt(i);
      // as in CSV, a quote opens a quoted field only at the start of a field; elsewhere it is a character of the
      // field (-Z" (Ohm), a double prime written as a quote)
      if (c === '"') {
        if (q && l.charAt(i + 1) === '"') { cur += '"'; i++; }
        else if (q) q = false;
        else if (blank) { q = true; cur = ''; blank = false; }
        else cur += c;
      }
      else if (c === ch && !q) { out.push(cur); cur = ''; blank = true; }
      else { cur += c; if (blank && c.trim()) blank = false; }
    }
    out.push(cur);
    return out;
  }
  function splitChar(ch) { return function (l) { return l.indexOf('"') >= 0 ? splitQuoted(l, ch) : l.split(ch); }; }
  function splitter(sep) {
    if (sep === 'tab') return splitChar('\t');
    if (sep === 'comma') return splitChar(',');
    if (sep === 'semicolon') return splitChar(';');
    return function (l) { return l.trim().split(/\s+/); };
  }
  var NUMBER_LIKE = /^\s*"?[-+\u2212\u2013]?[.,]?\d[\d.,' \u00a0\u202f\u2019]*(e[-+]?\d+)?"?\s*$/i;
  // The decimal sign of a table separated by sep, told by all its numbers: { dec, doubt }. 0,125  1,5  1234,567  1,5e3 and 1.234,5 have a decimal
  // comma, 1.5  1,234,567 and 1,234.5 a point. dec is '' when no number tells it (10,000 can be both), or when they contradict each other: num then
  // takes each number for itself, and doubt is a sentence about the numbers that could be read in both ways. A line that is no row of a table (0,5 V bias,
  // 1. Messung) has no say: a row holds three numbers or more, as many as the one before or after it (any three when no two lines are alike). It may
  // begin with a text or an empty field. Without a comma in the file only a number with two groups of points, 1.000.000, tells something.
  function decimalSign(L, sep) {
    var comma = false, point = false, both = '', split = splitter(sep), sign = sep === 'comma' ? '"' : ',';
    function look(x) {
      var s = x.trim().replace(/^"|"$/g, ''), m = /^[-+\u2212\u2013]?(\d*)([.,])(\d*)([eE][-+]?\d+)?$/.exec(s);
      if (m && m[3].length === 3 && m[1].length < 4 && !/^0*$/.test(m[1]) && !m[4]) { if (m[2] === ',') both = both || s; }
      else if (m) { if (m[2] === ',') comma = true; else point = true; }
      else if (/^[-+]?\d{1,3}(,\d{3})+(\.\d*)?$/.test(s)) point = true;
      else if (/^[-+]?\d{1,3}(\.\d{3})+(,\d*)?$/.test(s)) comma = true;
    }
    if (L.some(function (l) { return l.indexOf(sign) >= 0 || /\d\.\d{3}\.\d{3}/.test(l); })) {
      var last = null, alone = [], alike = false;
      for (var i = 0; i < L.length && !(comma && point); i++) {
        if (!L[i].trim()) continue;
        var row = split(L[i]).filter(function (x) { return NUMBER_LIKE.test(x); });
        if (row.length > 2 && last && last.length === row.length) {
          if (!last.seen) last.forEach(look);
          row.forEach(look); row.seen = alike = true;
        } else if (row.length > 2 && !alike) alone.push(row);
        last = row;
      }
      if (!alike) alone.forEach(function (r) { r.forEach(look); });
    }
    var dec = comma === point ? '' : comma ? ',' : '.';
    return { dec: dec, doubt: dec || !both ? '' : 'Numbers such as ' + quote(both) + ' can be read in two ways. The comma was read as ' + (sep === 'comma' ? 'a sign that groups thousands: ' : 'a decimal comma: ') +
      num(both, sep !== 'comma', '') + '. If this is wrong, write the numbers ' + (sep === 'comma' ? 'with a decimal point (' + both.replace(',', '.') : 'without it (' + both.replace(',', '')) + ') and read the file again.' };
  }
  // Column headings: as splitter, but with spaces as the separator a unit stays with its heading: "Freq (kHz) Z' / kOhm cm2 T K" and
  // "Freq kHz Z' kOhm" name three columns and two; "(Hz) (Ohm) (Ohm)" are three units. apart: Ohm and cm2 are the units of two columns.
  // sep 'spaces': two spaces or more separate them, so that a heading may have several words (Z real (Ohm)   Z imag (Ohm)).
  function headings(line, sep, apart) {
    if (sep === 'spaces') return line.trim().split(/\s{2,}/);
    if (sep !== 'space') return splitter(sep)(line);
    var out = [], depth = 0;
    function unitOf(t, last) {
      var u = U.parse(t);
      return u ? ['z', 'f', 'w', 'phase'].indexOf(u.q) >= 0 && /[a-z|'θφ]/i.test(last) && !U.parse(last) : !apart && /^c?m(\^?2|²)?$/i.test(t) && /(ohms?|Ω|\u2126)$/i.test(last);
    }
    (line.match(/[^\s<]*<[^<>]*>\S*|\S+/g) || []).forEach(function (t) {                    // <Ohm cm2> stays together, as (Ohm cm2) by its depth
      var last = out[out.length - 1];
      if (out.length && (depth > 0 || (/^(?:[(\[\/]|<[^<>]*>)/.test(t) && !/^(?:[(\[][^()\[\]]*[)\]]|<[^<>]*>)$/.test(last)) || /\/$/.test(last) || unitOf(t, last))) out[out.length - 1] += ' ' + t;
      else out.push(t);
      depth = Math.max(0, depth + (t.match(/[(\[]/g) || []).length - (t.match(/[)\]]/g) || []).length);
    });
    return out;
  }

  // Empty fields are kept (as NaN) for tab, comma and semicolon, so a missing value cannot shift the
  // columns after it; only trailing empty fields are dropped. Runs of spaces are one separator.
  function numericFields(line, sep, dec) {
    var fl = splitter(sep)(line);
    while (fl.length && !fl[fl.length - 1].trim()) fl.pop();
    return fl.map(function (x) { return num(x, sep !== 'comma', dec); });
  }
  // a line that looks like a data row (starts with a number, >= 3 fields) but lacks a usable f, Zr or Zi
  // (fields counted before trailing empty ones are dropped, so "2,20," counts)
  // but not a line of names of which the first one begins with a digit (1000/T  ln σ  error)
  function incomplete(line, sep) {
    var v = splitter(sep)(line);
    return DIGIT.test(line.trim()) && v.length >= 3 && !v.every(function (x) { return !x.trim() || (/[a-z]/i.test(x) && !isFinite(num(x, sep !== 'comma', '')) && !startsWithNumber(x)); });
  }
  // The same for a row that begins with a text (the name of a sample), with nothing or with a mark of a missing value. k: the columns of f, Zr and Zi.
  // One of them holds a number, and the others a number, nothing or such a mark; behind a number for f any text (error) in a file with separators.
  // With spaces between the columns a remark (Sweep 2 of 3) looks much the same, so the row must be complete.
  var MISSING = /^\s*"?(?:nan|#?n\/?a|[-\u2212\u2013]*|[-+]?inf(?:inity)?|ovl?|ol|overload|over|error)?"?\s*$/i;
  function lostRow(line, sep, k) {
    if (DIGIT.test(line.trim())) return false;
    var v = splitter(sep)(line), x = k.map(function (j) { return v[j] == null ? '' : v[j]; });
    if (v.length < 3 || (sep === 'space' && v.length <= Math.max.apply(null, k)) || !x.some(function (y) { return NUMBER_LIKE.test(y); })) return false;
    return x.every(function (y) { return NUMBER_LIKE.test(y) || MISSING.test(y); }) || (sep !== 'space' && NUMBER_LIKE.test(x[0]));
  }
  // a row that ends before the last column needed (100  20 under f  Zr  Zi): two numbers or more, fewer than n, and nothing else
  function endsEarly(line, sep, dec, n) {
    var v = DIGIT.test(line.trim()) ? numericFields(line, sep, dec) : [];
    return v.length > 1 && v.length < n && v.every(isFinite);
  }
  var DECIMAL_COMMA = /^[-+\u2212\u2013]?\d*,\d+(?:e[-+]?\d+)?$/i;
  var DIGIT = /^"?[-+.\u2212\u2013]?\d/;                       // the start of a row of numbers, which may stand in quotes
  function goodRow(v) { return v.length >= 3 && v[0] > 0 && isFinite(v[0]) && isFinite(v[1]) && isFinite(v[2]); }

  // the separator that gives >= 3 numeric fields on most data-like lines. In columns between spaces with decimal commas, the commas can
  // give three fields as well (1000,5 283,8 449,8: 1000, 5283, 8449,8), the space taken for a separator of thousands. So when both fit
  // the same number of lines, a comma between two digits in every column that has one is the decimal mark.
  function detectSeparator(L) {
    var cands = ['tab', 'semicolon', 'comma', 'space'], score = [0, 0, 0, 0], seen = 0, start = L.slice(0, 400);
    var dec = cands.map(function (c) { return decimalSign(start, c).dec; });
    for (var i = 0; i < L.length && seen < 40; i++) {
      if (!DIGIT.test(L[i].trim())) continue;
      seen++;
      var hasTab = L[i].indexOf('\t') >= 0;
      cands.forEach(function (c, j) {
        if (c === 'space' && hasTab) return;                // whitespace splitting would merge empty tab fields
        var v = numericFields(L[i], c, dec[j]);
        if (v.length >= 3 && isFinite(v[0]) && isFinite(v[1]) && isFinite(v[2])) score[j]++;
      });
    }
    var best = 0;
    for (var j = 1; j < 4; j++) if (score[j] > score[best]) best = j;
    if (best === 2 && score[3] === score[2] && L.filter(function (l) { return DIGIT.test(l.trim()); }).slice(0, 40).every(function (l) {
      return l.trim().split(/\s+/).every(function (x) { return x.indexOf(',') < 0 || DECIMAL_COMMA.test(x); });
    })) best = 3;
    return cands[best];
  }

  // sr, si: standard deviations of Zr and Zi (NaN where unknown), kept when at least one is given
  function pack(name, f, zr, zi, sr, si) {
    var o = { name: name, f: Float64Array.from(f), zr: Float64Array.from(zr), zi: Float64Array.from(zi) };
    if (sr && si && (sr.some(function (v) { return v > 0; }) || si.some(function (v) { return v > 0; }))) { o.sr = Float64Array.from(sr); o.si = Float64Array.from(si); }
    return o;
  }

  // [σ of Zr, σ of Zi] from the standard deviations of |Z|, a, and of the phase, p in radians: a acts along Z, |Z|·p across it. Without
  // that of the phase, a counts for both parts
  function fromPolar(zr, zi, a, p) {
    var m = Math.hypot(zr, zi);
    return a > 0 && p > 0 && m > 0 ? [Math.hypot(zr / m * a, zi * p), Math.hypot(zi / m * a, zr * p)] : [a, a];
  }

  // the same with the units of the columns of the file: a and b are the columns of Zr and Zi (or of |Z| and the phase, t.polar) as
  // written, t their factors (Y.units.table) and neg (the column holds -Zi, or the phase with its sign reversed)
  function convert(name, f, a, b, t, sr, si) {
    var g = t.neg ? -t.kb : t.kb, zr = a.map(function (v) { return v * t.ka; }), zi = b.map(function (v) { return v * g; });
    return mark(t.polar ? pack(name, f.map(function (v) { return v * t.kf; }), zr.map(function (v, k) { return v * Math.cos(zi[k]); }), zr.map(function (v, k) { return v * Math.sin(zi[k]); }))
                        : pack(name, f.map(function (v) { return v * t.kf; }), zr, zi, sr, si), t);
  }
  // The units of a dataset: unit (of Z in memory), given (those of the file, '' when it names none), scale (the factors of Zr and Zi), from (missing: the file;
  // 'format': its format fixes the unit of Z; 'definition': the custom definition gives it) and degrees or radians (how a phase without a unit was read)
  function mark(o, t, from) {
    o.unit = t.unit; o.given = { f: t.f, z: t.z, phase: t.phase };
    if (t.ka) o.scale = [t.ka, t.polar ? t.ka : t.kb];
    if (from) o.from = from;
    if (t.polar && !t.phase) o.degrees = true;
    if (t.polar && t.labOne) o.radians = true;
    return o;
  }
  // the units that a format fixes, for a file that names none: f in Hz, Z in Ω
  function fixed(o) { if (!o.given.z) { o.given.z = 'Ω'; o.from = 'format'; } o.given.f = o.given.f || 'Hz'; return o; }
  // adds sentences to a list, each once
  function tell(list, more) { [].concat(more).forEach(function (s) { if (list.indexOf(s) < 0) list.push(s); }); return list; }
  function listOf(a) { return a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }
  function quotes(a) { return listOf(a.map(function (x) { return quote(x); })); }

  // Files that hold no spectrum, or no text: said so, instead of taking their numbers for one.
  function refuse(text, fileName) {
    var t = String(text).slice(0, 300), why = '';
    if (/^\s*Yappari JS - parameters saved/.test(t)) why = 'this file was written by Save parameters. It holds parameter values, not a spectrum.';
    else if (/^\s*\{/.test(t) && String(text).indexOf('"yappari-js-project"') > 0) why = 'this file is a project. Open it with File, Open project.';
    else if (/^\s*\{\s*"format"\s*:\s*"yappari-js-settings"/.test(t)) why = 'this file holds settings. Load it with Load settings, in the Settings tab.';
    else if (/^(?:PK\u0003\u0004|\u00d0\u00cf\u0011\u00e0)/.test(t)) why = 'this is an Excel workbook or another packed file, not a text file. In Excel, save the sheet as CSV UTF-8 or as Unicode text, and read that file.';
    else if (/^BIO-LOGIC MODULAR FILE/.test(t)) why = 'this is a binary .mpr file of EC-Lab. In EC-Lab, export it as text (.mpt) and read that file.';
    else if (t.indexOf('\u0000') >= 0) why = 'this is a binary file, not a text file. In the program that wrote it, export the data as text (CSV, for example) and read that file.';
    if (why) throw new Error(baseName(fileName) + ': ' + why);
  }

  // the ZPLOT header line ("ZPLOT2 ASCII", "ZPLOTW Data File: ...", "Z60W Data File: ...") or the end of the comments, each on a line of its
  // own, in quotes or not (a spreadsheet may add empty fields after it): the word zplot elsewhere (a comment, a folder
  // name) does not make a table a ZView file. The same pattern is in config/definitions/MFLI_ZView.xml.
  var ZVIEW_RX = /^[ \t]*"?[ \t]*Z(?:PLOT\d*[ \t]+ASCII|(?:PLOT|60)W[ \t]+Data[ \t]+File)\b|^[ \t]*"?[ \t]*End Comments[ \t]*"?[ \t,;]*$/im;
  function looksZView(text) { return ZVIEW_RX.test(String(text).slice(0, SCAN)); }

  // ---------------------------------------------------------------- text above columns read by their position
  var COMMENT = /^\s*(?:#+|%+|\/\/|!)\s*/;
  // the fields of a line of text above numbers. The sign of a comment before the first one (# f Zr Zi, as numpy writes)
  // is not part of it, nor are quotes around the whole line ("Freq(Hz)  Ampl  Bias ...", as ZPlot writes).
  function textFields(line, sep, apart) {
    if (/^space/.test(sep)) line = line.replace(/^\s*"([^"]*)"\s*$/, '$1').replace(COMMENT, '');      // before the words are joined: #Hz kOhm kOhm
    var c = headings(sep === 'space' ? line.replace(/^\s*"([^"]*)"\s*$/, '$1') : line, sep, apart), m = COMMENT.exec(c[0]);
    if (m) { c[0] = c[0].slice(m[0].length).replace(/^\s*"([^"]*)"\s*$/, '$1'); if (!c[0] && sep === 'space') c.shift(); }
    return c;
  }
  // "# units: Hz, Ohm, Ohm" is read without this word. Only spaces go with it: behind a tab the units stand in the columns of the headings
  // (Pt  f  Zr  Zi over Units:  Hz  Ohm  Ohm), or begin with the first one, and then one empty field is too many.
  var UNITS_WORD = /^(\s*(?:#+|%+|\/\/|!)?\s*)units?\s*[:=] */i;
  // The n fields of a line of units with spaces between them: two spaces or more separate them, or else the words that make one unit together are
  // joined (rad s-1, V cm2/A, Ohm mm2). K Hz is kelvin and hertz when that gives n fields, kHz otherwise. null: not n fields
  var WORDS = /[(\[][^()\[\]]*[)\]]|<[^<>]*>|\S+/g;
  function unitWords(line, n) {
    var w = line.trim().split(/\s{2,}/), out, i, k, u;
    if (w.length === n) return w;
    w = line.trim().match(WORDS) || [];
    if (w.length === n) return w;
    for (var way = 0; way < 4; way++) {                      // 0, 1: K, m and T alone are units, not the prefix of the next word; 1, 3: three words, too
      for (out = [], i = 0; i < w.length; i += k) {
        for (k = way < 2 && /^[KmT]$/.test(w[i]) ? 1 : Math.min(2 + way % 2, w.length - i); k > 1; k--) { u = U.parse(w.slice(i, i + k).join(' ')); if (u && ['z', 'f', 'w', 'phase'].indexOf(u.q) >= 0) break; }
        out.push(w.slice(i, i + k).join(' '));
      }
      if (out.length === n) return out;
    }
    return null;
  }
  // whether the headings at the places of Zr and Zi name them, also by a pair of short names (Re and Im, R and X), or |Z| and the phase
  function inPlace(c, at) {
    var a = colName(c[at[1]] || ''), b = colName(c[at[2]] || '');
    return (isReal(a) && isImag(b)) || (isMod(a) && isPhase(b)) || (a === 're' && /^-?im$/.test(b)) || (/^(rs?|resistance)$/.test(a) && /^-?(xs?|reactance)$/.test(b));
  }
  function ofZ(c) { return c.filter(function (x) { var s = colName(x); return isKnown(s) && !isFreq(s); }).length; }      // how many of them name Zr, Zi, |Z| or the phase
  // The same for a line above n columns of numbers separated by sep; null when no separator gives n fields, nor three
  // headings that name f, Zr and Zi. In a heading line of Yappari 5.1 (Freq /Hz, Zr , Zi ; Name: sim_) a semicolon ends the last one.
  // most: the number of fields of the longest row, with its empty last ones (a column of remarks may be empty in the first row). at: as in above.
  function fieldsAbove(line, n, sep, most, at) {
    var seps = [sep, 'tab', 'semicolon', 'comma', 'space'], c, k, word = UNITS_WORD.test(line), d;
    if (word) line = line.replace(UNITS_WORD, '$1');
    // commas between units of two words above numbers with spaces between them: Hz, Ohm cm2, Ohm cm2
    if (sep === 'space') for (k = 1; k < 4; k++) { c = textFields(line, seps[k]); if (c.length === n && U.isLine(c)) return c; }
    if (sep === 'space' && (c = unitWords(line.replace(COMMENT, ''), n)) && U.isLine(c, false, at)) return c;
    for (k = 0; k < seps.length; k++) {
      c = textFields(line, seps[k]);
      if (word && c.length === n + 1 && !c[0].trim()) c.shift();
      if (seps[k] === 'space' && c.length < n && (d = textFields(line, 'space', true)).length === n) c = d;      // Hz  kOhm  kOhm  cm2
      while (c.length > n && !c[c.length - 1].trim()) c.pop();
      if (seps[k] === 'comma') c[c.length - 1] = c[c.length - 1].replace(/\s*;.*$/, '');
      if (seps[k] !== 'space') {
        // a line of units may stop after the last column that has one; headings may be padded with empty ones
        if (c.length >= 3 && c.length < n && U.isLine(c, false, at)) while (c.length < n) c.push('');
        if (c.length > most && (d = c.filter(function (x) { return x.trim() !== ''; })).length === n) c = d;
      }
      if (c.length >= 3 && (c.length === n || (seps[k] === sep && sep !== 'space' && (inPlace(c, at) || (c.length > n && c.length <= most))) || (isFreq(colName(c[0])) && isReal(colName(c[1])) && isImag(colName(c[2]))))) return c;
    }
    if (sep === 'space' && (c = textFields(line, 'spaces')).length === n && c.some(function (x) { return isKnown(colName(x)); })) return c;
    return null;
  }
  // Whether these texts are column headings and not the parts of a comment (cell 4, lead resistance in mOhm, 650 C): they name f, or two of Zr, Zi, |Z|
  // and phase, or the first one gives a unit of f behind a name (A (kHz), not MHz sweep data), or two of them give different units or a unit of f
  // or Z. None starts with a number.
  function areHeadings(c) {
    if (c.length > 2 && isFreq(colName(c[0])) && isReal(colName(c[1])) && isImag(colName(c[2]))) return true;      // whatever follows them (cell 4)
    if (c.some(startsWithNumber)) return false;
    var h = c.map(function (x) { return U.split(x); }), units = h.map(function (x) { return x.unit && !/\d$/.test(x.name) ? x.unit : null; });      // not "at 10 Hz"
    function ofFZ(u) { return !!u && (u.q === 'f' || u.q === 'w' || u.q === 'z'); }
    var given = units.filter(Boolean);
    return c.some(function (x, k) { return namesF(x) && h[k].name !== ''; }) || ofZ(c) > 1 ||
      (ofFZ(units[0]) && units[0].q !== 'z' && h[0].name !== '') || given.filter(ofFZ).length > 1 || given.some(function (u) { return u.name !== given[0].name; });
  }
  // whether a text names f, but not a range of it (Frequency 1 MHz to 0.1 Hz)
  function namesF(x) { return isFreq(colName(x)) && !/\s\d/.test(U.split(x).name); }
  function startsWithNumber(x) { return /^\s*"?[-+]?\d+([.,]\d+)?(?![\d.,]|\s*\/)(\s|"|$)/.test(x); }
  // a line of units (Hz  Ohm  Ohm), but not the headings Hz  Z' (Ohm)  Z'' (Ohm). more, at: as in Y.units.isLine
  function isUnits(c, more, at) { return U.isLine(c, more, at) && !c.some(function (x) { var s = U.unitOf({ line: x }) ? '' : colName(x); return isKnown(s) || /^-?(re|im|rs?|xs?)$/.test(s); }); }
  // the rows of numbers from line i on, max at most, up to a line of text; widest: the number of fields of the longest one, with its empty last ones
  function rowsFrom(L, i, max) {
    for (var out = []; i < L.length && out.length < max; i++) {
      var t = L[i].trim();
      if (DIGIT.test(t)) out.push(L[i]); else if (/[a-z]/i.test(t)) break;
    }
    return out;
  }
  function widest(rows, sep) { var split = splitter(sep); return rows.reduce(function (a, l) { return Math.max(a, split(l).length); }, 0); }
  // The headings and the line of units above the numbers that start at line i, for columns read by their position:
  // { heads, units }, one text per column (null: there is no such line), and text, the other lines above the numbers; misfit, headings
  // that name f but not as many columns as the numbers have; line, the line of the headings. The line of units stands under the headings or just
  // above them. Without known names, the line just above the numbers holds the headings when it has a text for each column (with spaces
  // between the columns, where the words of a sentence would do, only when most of them name a quantity: Rs  Rct  Cdl).
  // at: the places of f, Zr and Zi, the first three when it is missing.
  function above(L, i, n, sep, dec, at) {
    var o = { heads: null, units: null, text: [], misfit: '', line: '', n: n }, seen = 0, just = false, near = true;      // just: the line above was that of the headings
    var weak = false, good;                                  // weak: these headings name nothing known, so better ones above them count (Origin: names, units, comments)
    var most = sep === 'space' ? n : Math.max(n, widest(rowsFrom(L, i, 50), sep));
    at = at || [0, 1, 2];
    for (var k = i - 1; k >= 0 && seen < 100; k--) {
      var t = L[k].trim(), c = null;
      if (!t || /^[\s\-_=~*#+|.,;]+$/.test(t)) continue;                // an empty line, or a ruler
      if (goodRow(numericFields(L[k], sep, dec))) break;                // the numbers of another dataset
      // a row that cannot be used (f = 0, an empty field), or a date
      if (DIGIT.test(t) && !/[a-z]/i.test(t.replace(/nan|n\/a|inf(inity)?|\de/gi, ''))) continue;
      if (seen++ < 8 && (!o.heads || just || weak)) c = fieldsAbove(L[k], n, sep, most, at);
      if (c && (!o.units || (!o.heads && !U.isLine(o.units, true))) && isUnits(c, !!o.units, at)) { o.units = c; just = false; }
      else if (c && (!o.heads || weak) && ((good = areHeadings(c) || inPlace(c, at)) || (near && (sep !== 'space' || 2 * quantities(c) > c.length) && allNames(L[k], n, sep, most)))) {
        if (o.heads) o.text.push(o.line);
        weak = !good; o.heads = c; o.line = L[k]; just = !o.units; near = false;
      }
      else {
        if (!o.heads && !o.misfit && seen <= 8 && (parseHeader(L[k]) || startsWithF(L[k], sep === 'space' ? n : 0))) o.misfit = t;
        else o.text.push(L[k]);
        just = near = false;
      }
    }
    // C  C under headings that have units are the names of samples, not coulombs
    if (o.heads && o.units && !U.isLine(o.units, true) && o.heads.some(function (x) { return !!U.split(x).unit; })) o.units = null;
    return o;
  }
  // whether the line has n fields (up to most, those of the longest row) that each hold a letter and do not start with a number
  function allNames(line, n, sep, most) {
    var c = textFields(line, sep);
    while (c.length > n && !c[c.length - 1].trim()) c.pop();
    return c.length >= n && c.length <= most && c.every(function (x) { return /[a-z\u00aa-\uffff]/i.test(x) && !startsWithNumber(x); });
  }
  // whether the first of three or more short fields of the line names f: Frequency /Hz  Data Rate /Hz  Stacks (at least two spaces between them)
  // n: the number of columns under it, when spaces separate them. Then one name fewer or more counts too, when most of the words name a quantity
  function startsWithF(line, n) {
    var w = n ? line.trim().split(/\s+/) : [];
    return (w.length > 2 && Math.abs(w.length - n) === 1 && namesF(w[0]) && 2 * quantities(w) > w.length) || ['tab', 'semicolon', 'comma', 'space'].some(function (s) {
      var c = s === 'space' ? line.trim().split(/\s{2,}/) : textFields(line, s);
      return c.length > 2 && c.every(function (x) { return x.trim().length < 30; }) && namesF(c[0]);
    });
  }
  // The quantity of a short name used by LCR meters and others: C (C, Cp, Cs), L, G, R, B, Q, D (D, tan δ), Z (|Z|), S (σ', σ''), V (E, U, V) or I; '' for any other name
  function kind(x) {
    var m = /^-?(?:([clgr])[ps]?|([bdqi])|(tan ?\(?(?:δ|d|delta)\)?)|(\|z\|)|(σ'+)|[euv])$/.exec(reduced(U.split(x).name));
    return !m ? '' : m[1] ? m[1].toUpperCase() : m[2] ? m[2].toUpperCase() : m[3] ? 'D' : m[4] ? 'Z' : m[5] ? 'S' : 'V';
  }
  var PAIRS = /^(C[DQGR]|[DQGR]C|L[DQGR]|[DQGR]L|GB|BG|R[DQ]|Z[DQ]|SS|VI|IV)$/;       // Cp and D, Ls and Q, G and B, E and I ...: not Zr and Zi
  // f in another form, or another column with this word: 1/f, √f, f^0.5, 2πf, Freq. nr
  function formOfF(s) { return !isFreq(s) && (/freq|frecu|pulsa(tion|zion|cion)/.test(s) || /(^|[\/(√·π])(f|omega|ω|ν)($|[)^\/(\[_=,])/.test(s)) && !/^\(/.test(s); }
  // What a heading, one of the list H, says that its column holds: f, real, imag, mod, phase, the letter of kind or other; '' when it names nothing known
  function says(x, j, H) {
    var s = colName(x);
    return isOther(s, j, H) || formOfF(s) ? 'other' : isFreq(s) ? 'f' : isImag(s) ? 'imag' : isReal(s) ? 'real' : isMod(s) ? 'mod' : isPhase(s) ? 'phase' : kind(x);
  }
  // The factors of the columns c (without it the first three), read as f, Zr and Zi, from the headings and the line of units above them (ab, from
  // above), with neg (the last one is -Zi) and doubts. Headings that name other quantities are a doubt; refuse: what they name, when the automatic
  // reading must not take the numbers for an impedance.
  function position(ab, c) {
    c = c || [0, 1, 2];
    var H = ab.heads && c.map(function (k) { return ab.heads[k] || ''; }), col = c.map(function (k, j) { return { head: H ? H[j] : null, line: ab.units ? ab.units[k] : null }; });
    var t = U.table({ f: col[0], a: col[1], b: col[2] }), n = H && H.map(colName), un = col.map(U.unitOf), columns = listOf(c.map(function (k) { return k + 1; }));
    var h = n ? parseHeader(ab.line) : null;                 // found by their names
    if (h && h.n !== ab.heads.length) h = parseHeader(ab.line, true);      // headings padded with extra tabs
    if (h && h.n !== ab.heads.length && h.sep === 'space') h = headerOf(ab.line, 'spaces');      // headings of several words
    t.neg = !!n && /^-[^\d\s.,;:=\-]/.test(n[2]);            // -Zi, but also -Z2 or -Reactance
    // Real and Imag over S and S on a line of units are not those of Z
    function foreign(j) { return !!un[j] && un[j].q !== 'z' && !OF_Z.test(n[j]); }
    if (h && h.cr === c[1] && foreign(1)) h = null;
    if (n && !(h ? !h.polar && h.cf === c[0] && h.cr === c[1] && h.ci === c[2] : isFreq(n[0]) && isReal(n[1]) && isImag(n[2]) && !n.some(function (s, j) { return isOther(s) || isError(s) || (j > 0 && foreign(j)); }))) {
      var inOhm = [1, 2].some(function (j) { return un[j] && un[j].q === 'z'; });
      if (isLog(n[0])) t.refuse = 'The heading ' + quote(H[0]) + ' names a logarithm, and Yappari JS reads frequencies. Write the frequencies themselves and read the file again.';
      else if (formOfF(n[0])) t.refuse = 'The heading ' + quote(H[0]) + ' does not name the frequency itself, and Yappari JS reads frequencies. Write the frequencies in this column, with the heading f, and read the file again.';
      else if ([1, 2].every(function (j) { return (un[j] && un[j].q === 'y') || (j === 2 && un[1] && un[1].q === 'y' && isPhase(n[2])) || /^-?(y'|y_?(re|im|[ri]($|[\/(\[_=,]))|(re|im)y)|admit/.test(n[j]) || partOf(U.split(H[j]).name) === 'y'; }))
        t.refuse = 'The headings ' + quote(H[1]) + ' and ' + quote(H[2]) + ' name an admittance, and Yappari JS reads impedances. Convert the values (Z = 1/Y) and read the file again.';
      else if (h && (h.cf !== c[0] || h.cr !== c[1] || h.ci !== c[2]))
        t.refuse = 'The columns ' + quotes([h.cf, h.cr, h.ci].map(function (k) { return h.raw[k]; })) + ' hold no usable rows: f must be above 0, and Z must be a number.';
      // f stands in another column, or one of the three is of another quantity: read by position, the numbers would be wrong
      else if ((!isFreq(n[0]) && ab.heads.some(function (x) { return isFreq(colName(x)); })) || (isKnown(n[0]) && !isFreq(n[0])) || isOther(n[0], 0, H) || (un[0] && un[0].q !== 'f' && un[0].q !== 'w') ||
               isImag(n[1]) || isReal(n[2]) || (!inOhm && PAIRS.test(kind(H[1]) + kind(H[2]))) ||
               [1, 2].some(function (j) { return isOther(n[j], j, H) || isPhase(n[j]) || (un[j] && un[j].q !== 'z'); }))
        t.refuse = 'The columns are headed ' + quotes(H) + (ab.heads.length > 3 ? ' ...' : '') + ', and no f, Zr and Zi (or |Z| and phase) were found among them. If the first three are f, Zr and Zi, read the file with File, 3 columns; if not, write these names in the headings of their columns.';
      t.doubts.unshift('Columns ' + columns + ' were read as f, Zr and Zi, but their headings are ' + quotes(H) + '. Check the plots; ' + (h ? 'Table with column headers, in the File menu, finds Zr and Zi, or |Z| and phase, by name.' :
        'if they are wrong, choose the columns by their number with File, Custom format, xml, or write f, Zr and Zi in the headings.'));
    }
    if (H) tell(t.doubts, mangled(H[2]));
    if (H && !t.refuse && H[1] && H[2]) tell(t.doubts, besideDoubt(ab.heads, c[1], c[2], beside(ab.heads, c[1], c[2])));
    if (n && ab.n > ab.heads.length) t.doubts.push(uneven(ab.heads.length, ab.n));
    if (!n && ab.misfit) {
      var z = ab.units ? null : unitIn([ab.misfit], OHM_RX, function (u) { return u.q === 'z' && !(u.unit === 'Ω' && u.k === 1); }), f = ab.units ? null : unitIn([ab.misfit], HZ_RX, function (u) { return u.q === 'w' || u.k !== 1; });
      t.doubts.push('The headings ' + quote(ab.misfit) + ' do not fit the columns below, so columns ' + columns + ' were read as f, Zr and Zi' +
        (ab.units ? '' : ', without the units of these headings') + '. Check the plots.' + (z ? ' If Z is in ' + z.name + ', set this unit in Data, Correct unit of Z.' : '') +
        (f ? ' If f is in ' + f.name + ', write one heading for each column and read the file again.' : ''));
    }
    tell(t.doubts, mention(ab.text, t));
    t.signed = !!n && ((!!h && h.ci === c[2]) || isImag(n[2]));             // a heading says whether the last column is Zi or -Zi
    return t;
  }
  // Zi above 0 at most points of a column that no heading names: nearly always −Zi, as many programs write it. named: a heading gives the sign
  function signDoubt(list, named) {
    var of = 0, n = 0, up = list.filter(function (d) {
      var c = 0, k;
      for (k = 0; k < d.zi.length; k++) if (d.zi[k] > 0) c++;
      if (d.zi.length < 5 || c <= 0.7 * d.zi.length) return false;
      of += c; n += d.zi.length;
      return true;
    });
    if (named || !up.length) return [];
    return ['Zi is above 0 at ' + of + ' of ' + n + ' points' + (list.length > 1 ? ' of ' + listOf(up.slice(0, 3).map(function (d) { return d.name; })) + (up.length > 3 ? ' ...' : '') : '') +
      ', and no heading says whether the third column holds Zi or −Zi. If it holds −Zi (the spectrum then lies below the axis of the Nyquist plot), change the sign with Data, Negate Zi.'];
  }

  // A unit of Z other than Ω, or of f other than Hz, in the text above the columns ("Impedance multiplied by the electrode area, Ohm cm2") while
  // headings and line of units (t) give none, or a Z of another kind (Ω): doubts, in a list. A unit after a number (R = 50 kOhm, 0.1 Hz to 100 kHz)
  // belongs to that number.
  // def: { f, z }, the units used because a definition says so.
  var OHM_RX = /(?:tera|giga|mega|meg|kilo|kil|milli|micro|micr|[TGMkKmμun])?(?:ohms?|Ω)(?:[ ·._x-]{0,3}c?m(?:\^?2)?)?(?![a-z0-9^\/Ω])/gi;
  var HZ_RX = /(?:(?:kilo|mega|giga|milli|[kKMGm])(?:hertz|hz)|[kM]?rad ?\/ ?s(?:ec)?)(?![a-z0-9^])/gi;
  var AFTER_NUMBER = /(?:(?:^|[^a-z\d^\-])[-+]?\d[\d.,]*(?:e[-+]?\d+)?|\d\^[-+]?\d+)[\s|;,]{0,3}$/i;      // a number, but not that of cm2 or s-1
  // the first unit in these texts that wanted accepts: its name, and the words around it (null: none)
  function unitIn(texts, rx, wanted) {
    for (var k = 0; k < texts.length; k++) {
      var s = U.clean(texts[k].slice(0, 5000)), m;
      rx.lastIndex = 0;
      while ((m = rx.exec(s))) {
        var before = s.slice(Math.max(0, m.index - 60), m.index), u = U.parse(m[0]);
        if (/[a-z]$/i.test(before) || AFTER_NUMBER.test(before) || !u || !wanted(u)) continue;
        var from = Math.max(0, m.index - 40), part = s.slice(from, m.index + 30);
        return { name: u.name, part: ((from ? '... ' + part.replace(/^\S* /, '') : part.replace(/^[#%\s]+/, '')) + (s.length > m.index + 30 ? '...' : '')).trim() };
      }
    }
    return null;
  }
  function mention(texts, t, def) {
    function find(rx, wanted) {
      var u = unitIn(texts, rx, wanted);
      return u && { name: u.name, said: 'The text above the numbers names the unit ' + u.name + ' ("' + u.part + '"), but ' + (def ? 'the definition says ' : 'the column headings give ') };
    }
    var z = find(OHM_RX, function (u) { return u.q === 'z' && u.unit !== (t.z ? t.unit : '') && !(u.unit === 'Ω' && (t.z || u.k === 1)); }), out = [];
    var f = t.f ? null : find(HZ_RX, function (u) { return u.q === 'w' || (u.q === 'f' && u.k !== 1); });
    if (def) {
      if (z && z.name !== def.z) out.push(z.said + def.z + ', which was used.');
      if (f && f.name !== def.f) out.push(f.said + def.f + ', which was used.');
      return out;
    }
    if (z) out.push(z.said + (t.z ? 'Z in ' + t.z + ', which was used.' : 'Z no unit, so Z was read as Ω.') + ' If the values are in ' + z.name + ', set the unit in Data, Correct unit of Z.');
    if (f) out.push(f.said + 'f no unit, so f was read as Hz. If the values are in ' + f.name + ', write this unit in the heading of f and read the file again.');
    return out;
  }

  // ---------------------------------------------------------------- 3 columns: f, Zr, Zi (one dataset per file)
  function threeColumns(text, fileName, sep) {
    refuse(text, fileName);
    if (looksZView(text)) return zview(text, fileName);   // ZView layout: f, then Z' and Z'' in columns 5 and 6
    if (isSaveData(text) || isSaveDrt(text) || isMfliCsv(text)) return auto(text, fileName);      // these say what their columns are
    var L = lines(text), s = (!sep || sep === 'auto') ? detectSeparator(L) : sep, sign = decimalSign(L, s), f = [], zr = [], zi = [], skipped = 0;
    // t: the units of the first table, now: those of the table being read (a second one may have headings of its own); text: a line of text was met
    var t = null, now = null, text = true;
    L.forEach(function (line, i) {
      if (!line.trim()) return;
      var v = numericFields(line, s, sign.dec);
      if (goodRow(v)) {
        var ab = text ? above(L, i, v.length, s, sign.dec) : null;
        if (ab && (!t || ab.heads || ab.units)) {
          var p = position(ab);
          if (!t) t = now = p;
          else if (remark(ab)) { if (interrupted(f, v[0] * (now.kf / t.kf))) tell(t.doubts, p.doubts); }
          else {
            now = p; tell(t.doubts, now.doubts);
            // the choice of another unit in Correct unit of Z refers to the numbers of the first table
            if (now.unit !== t.unit || now.ka !== t.ka || now.kb !== t.kb)
              tell(t.doubts, 'The tables of the file give Z in ' + (t.z || t.unit) + ' and in ' + (now.z || now.unit) + ', but File, 3 columns reads one dataset: Z was read as ' + t.unit + '. Read the file with File, Auto.');
          }
        }
        text = false;
        if (ab && ab.heads && numbering(L, i, splitter(s))) { tell(t.doubts, numbered(line)); return; }
        f.push(v[0] * (now.kf / t.kf)); zr.push(v[1] * (now.ka / t.ka)); zi.push(v[2] * (now.kb / t.kb) * (now.neg === t.neg ? 1 : -1));
      }
      else if (incomplete(line, s) || lostRow(line, s, [0, 1, 2]) || (f.length && endsEarly(line, s, sign.dec, 3))) skipped++;
      else if (/[a-z]/i.test(line)) text = true;
    });
    if (!f.length) throw new Error(baseName(fileName) + ': no rows with three numbers (separator ' + SEP_LABEL[s] + ')');
    if (sign.doubt) t.doubts.push(sign.doubt);
    var out = [convert(baseName(fileName), f, zr, zi, t)];
    tell(t.doubts, signDoubt(out, t.signed));
    out.skipped = skipped; out.warnings = t.doubts;
    return out;
  }

  // ---------------------------------------------------------------- tables with a column header
  // a column heading reduced for matching: one spelling of minus signs and primes (Y.units.clean), lower case, no quotes or
  // spaces, so "−Z″" and "-Z''" are the same heading
  // Z" with an ASCII double quote as the double prime is Z'' too (mapped before quotes around a heading are removed).
  // "Minus Im(Z)", "Neg. Z''", "Zim_neg", "negZim", "Zim (neg)" and "Z''*(-1)" are -Im(Z), -Z'' and -Zim; "Data: Z'" (RelaxIS) and
  // "Trace 1: Z'" (Bode 100) are Z'; accents do not count (Fréquence)
  // A heading whose unit follows without a bracket or a slash ("Zr in kOhm", "Zr: kOhm", "f kHz") counts by its name alone, also when
  // the unit cannot be read ("Zr m-ohm").
  function colName(c) {
    var s = reduced(c), x, t;
    if (isKnown(s)) return s;
    x = U.split(c);
    if (x.unit ? ['z', 'f', 'w', 'phase'].indexOf(x.unit.q) < 0 : !x.odd || isLog(s)) return s;
    t = reduced(x.unit ? x.name : U.clean(c).replace(x.odd, ''));
    return isKnown(t) || /^-?(re|im|rs?|xs?|resistance|reactance)$/.test(t) ? t : s;
  }
  // the names of f, Zr, Zi, |Z| and the phase, in English and as words in French, German, Spanish and Italian (Partie réelle, Betrag, Ángulo ...)
  function isKnown(s) { return isFreq(s) || isReal(s) || isImag(s) || isMod(s) || isPhase(s); }
  // -Zimag or -Im(Z), changed to a name that R (X.Zimag) or MATLAB (x_Zimag, xZimag) accepts: without the sign, which is told (mangled)
  var MANGLED = /^\W*(?:X\.|x_?)(?=Z|Im)/;
  function mangled(head) {
    return MANGLED.test(U.clean(head)) ? ['The heading ' + quote(head) + ' may have begun with a minus sign, which R writes as X. and MATLAB as x_. Check the sign of Zi: Data, Negate Zi changes it.'] : [];
  }
  function reduced(c) {
    var s = U.clean(c).replace(MANGLED, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/^"?(data|trace ?\d+): ?/, '').replace(/^(-?\s*zs?)"/, "$1''").replace(/^"|"$/g, '');
    if (/^(minus|neg(ative|\.)?)[ _]|[_ .]neg(ative|\.)?($|[ (\[\/])/.test(s)) s = '-' + s.replace(/^(minus|neg(ative|\.)?)[ _]*/, '').replace(/[_ .]neg(ative|\.)?(?=$|[ (\[\/])/, '');
    // Imaginary part -Z'', Sample A -Zimag, Z (-imag): the sign stands directly before the name, but not in Imaginary part - Z''
    if (/[ (\[]-(?=z''|z_?im|z_?i($|[ (\[\/,])|im|z($|[ )\]\/,(]))/.test(s)) s = '-' + s.replace(/([ (\[])-(?=z|im)/, '$1');
    s = s.replace(/\s+/g, '');
    var m = /^(?:\(-1\)|-1)[·x]?(?=[a-z(|])|^(?:neg(?:ative)?|minus)[_.\-]?(?=z|im|x(?![a-z])|react)|[·x](?:\(-1(?:\.0*)?\)|-1)(?![\d.])|\((?:neg(?:ative|\.)?|minus)\)/.exec(s);
    return m ? '-' + s.replace(m[0], '') : s;
  }
  function isFreq(s) { return (/freq|frecu|pulsa(tion|zion|cion)/.test(s) || /^((f|omega|ω|ν)($|[\/(\[_=,])|[tgmkμun]?(hz|hertz)$)/.test(s)) && !isLog(s) && !/index|number|count|step|n[ro]\.?$|^1\/|freq[a-z.]*\)?\^|^(f|omega|ω|ν)\^|sqrt|√|(^|[^\/(\d])2·?(π|pi)/.test(s); }
  function isImag(s) { return /imm?ag(?!e(?!xp))/.test(s) || /^-?im[_.(\[]?z/.test(s) || /^-?z_?(double|d|prime)_?prime/.test(s) || /^-?zs?''/.test(s) || /^-?z_?i($|[\/(\[_=,])/.test(s) || /^-?(z|impedance)[_\-(\[]?im(g?$|g?[^a-z]|[kmgμ]?ohm)/.test(s); }
  function isReal(s) { return /(^|[^a])real|(^|[^f])reel/.test(s) || /^re[_.(\[]?z/.test(s) || /^z_?prime/.test(s) || /^zs?'($|[^'])/.test(s) || /^z_?r($|[\/(\[_=,])/.test(s) || /^(z|impedance)[_\-(\[]?re($|[^a-z]|[kmgμ]?ohm)/.test(s); }
  // modulus and phase of Z (|Z|, Zmod, mod(Z), absz, magnitude ...; phase, Zphz, θ ...), used when there are no Zr and Zi columns
  // "impedance" (Zahner, also Impedanz, impedancia) and "Z" (NOVA, CHI) alone are |Z| as well. Behind z_ or z- only a unit of Z or a word for
  // the modulus may follow: z_ohm and Z_mod are |Z|, z_ref and z_err are not. Words may join the two: Magnitude of Z, Betrag der Impedanz, Modulo di Z.
  function isMod(s) {
    var m = /^(?:impedance|z)[_\-](.*)$/.exec(s), u = m && U.parse(m[1].replace(/_/g, ' '));
    return (/^\|z\|($|[\/(\[_=,\-])|^(imped(ance|anz|ancia|enza)|betrag|z)($|[\/(\[=,])/.test(s) || (!!u && u.q === 'z') ||
      /^(impedance[_\-:]?|z[_\-]?)?(mod(ul(us|e|o))?|mag(n|nitude)?)($|[\/(\[_=,\-])/.test(s) || /^(mod(ul(us|e|o))?|mag(nitude)?|betrag|abs(olute)?(value)?)[_(\[]?(of|del?|di|der|des|von)?_?(the|l'|la)?(imped|z($|[^a-z]))|^z_?abs|^impedanz_?betrag/.test(s)) && !ofOther(s);
  }
  function isPhase(s) { return /^-?(impedance[_\-:]?|z[_\-]?)?(phase|phz|ph($|[^a-z])|fase|winkel(?!freq|gesch)|angle|ang[uo]lo|theta|θ|φ|phi|arg)/.test(s) && !ofOther(s) && !/admit/.test(s); }
  // the modulus or the phase of E, I, Y ...: phase(Y), Phase E (deg)
  function ofOther(s) { return /(phase|phz|theta|θ|φ|phi|arg|mod(ulus)?|mag(nitude)?)[_.\-]*[(\[]?(of)?(e|i|v|u|y|m|c|ε)($|[)\/(\[_])/.test(s); }
  var OF_Z = /z|impedance|resist|react/;                    // a name that says that the column is of Z
  // logarithms (log f, log(|Z|), freq_log10), the real and imaginary parts of something else than Z ("E Real", "Im(Y)", "Real (S)"), Magnitude (S) and Real time: never read as f, Zr or Zi
  function isLog(s) { return /^-?(log|lg|ln)(10)?([^a-z]|f|z|ω|omega|$)|([_(\[,]|freq(uency)?)(log|lg|ln)(10)?($|[)\]_,(]|f|hz)/.test(s); }
  // The symbol of the quantity whose real or imaginary part a heading names: y for Y (real), Re(Y), Real_Y, Realteil Y and Partie réelle de Y, '' for Real, Real 1 or Re A
  function partOf(name) {
    var s = reduced(name), left = s.replace(/imm?agin(ary|aire|ari[ao]|ar)|imm?ag|reelle|reel|reale|real|^-?(re|im)(?=[_.(\[])/, '');
    var m = left === s ? null : /^(?:of|de|di|von)?(e|i|v|u|y|m|c|ε|eps(?:ilon)?r?)$/.exec(left.replace(/teil|part(ie|e)?|[_.,()\[\]'*|-]/g, ''));
    return m ? m[1] : '';
  }
  function isOther(s, k, raw) {
    if (isLog(s)) return true;
    if (OF_Z.test(s)) return false;
    if (partOf(Array.isArray(raw) ? U.split(raw[k]).name : s)) return true;
    if (/^-?(e|i|v|u|y|m|c|ε|eps\w*)[_.\-]*(re|im|')|^-?[eivuymcε]_?[ri]($|[\/(\[_=,])/.test(s) || /(re|im)\w*\((e|i|v|u|y|m|c|ε|eps\w*)\)/.test(s) || /^-?(real|imag)y/.test(s) ||
        /admittance|permittivity|epsilon|dielectric|voltage|potential|current|capacitance|conductivity|time|temps|tempo|tiempo/.test(s)) return true;
    var u = Array.isArray(raw) && /real|reel|imm?ag|mod|mag|betrag/.test(s) ? U.split(raw[k]).unit : null;
    return !!u && ['z', 'f', 'w', 'phase'].indexOf(u.q) < 0;
  }

  function isError(s) { return /err(or)?($|[^a-z])|resid|uncert/.test(s); }      // Z' error, Residual real: not Zr

  // Reads a line as column headings: the separator, the positions of f, Zr and Zi (cf, cr, ci; |Z| and phase with polar), of |Z| beside Zr and Zi (cz),
  // of the standard deviations, of the mask and of the column that splits sweeps, and the factors of their units (setUnits). null: not such a line.
  // The first separator that gives these headings counts: in "Freq /Hz, Zr , Zi ; Name: a" it is the comma, not the semicolon.
  // A line without a name of f, or a very long one, is not looked at (a file may have many of them: numbers with an exponent, text).
  var MAY_NAME_F = /fr[eé]|omega|pulsa|hz|hertz|(^|[^a-z])f([^a-z]|$)|\\g\(w|[^\x00-\x7f]/i;
  function parseHeader(line, compact) {
    if (line.length > 200000 || !MAY_NAME_F.test(line)) return null;
    var seps = [['\t', 'tab'], [';', 'semicolon'], [',', 'comma']].filter(function (s) { return line.indexOf(s[0]) >= 0; }), h = null;
    if (!seps.length) seps = [[' ', 'space']];
    for (var k = 0; k < seps.length && !h; k++) h = headerOf(line, seps[k][1], compact);
    return h;
  }
  function headerOf(line, sep, compact) {
    var rawCols = textFields(line, sep);
    var nRaw = rawCols.length, keep = null;                  // compact: the fields kept, for the line of units
    if (compact) {
      keep = rawCols.map(function (_, k) { return k; }).filter(function (k) { return colName(rawCols[k]) !== ''; });
      rawCols = keep.map(function (k) { return rawCols[k]; });
    }
    var cols = rawCols.map(colName), calc = [], noPart = [], noCover = [], at = { f: [], r: [], i: [], m: [], p: [] };
    var h = { sep: sep, n: cols.length, nRaw: nRaw, keep: keep, raw: rawCols, cf: -1, cr: -1, ci: -1, cz: -1, cc: -1, cm: -1, sr: -1, si: -1, sp: -1, sig: [], sph: null, neg: false, polar: false, model: false };
    cols.forEach(function (s, k) {
      if (s && MODEL.test(s) && !isError(s)) calc.push(k);
      if (!s || MODEL.test(s) || /pwr/.test(s) || isOther(s, k, rawCols)) return;
      // standard deviation columns: stddev, sigma, σ, std, "Std. Dev.", sd_re_ohm (SP2M), Zr_sd, u(Zr); u_z_re_ohm_k2 or u_Zr_k2/Ohm is an
      // expanded uncertainty with coverage factor 2 (also k=2), so σ is half of it, as with 2σ (by: the factor); that of |Z| (abszstddev) serves both
      // parts, with that of the phase (sph) when the table has one (fromPolar). A "deviation" that is not said to be a standard deviation is left out, and Sigma in S/cm, or Re(sigma), is a conductivity
      if (/deviation/.test(s) && !/std|standard|st\.?deviation/.test(s)) return;
      var u = U.split(rawCols[k]), clear = U.clean(rawCols[k]), cover = COVER.exec(clear) || COVER.exec(u.name), of = /^\W*([uU])(?:9\d)?[_.(]?(?=(?:re|im|r|i)?[_.(]?[zZ]|(?:re|im)[^a-z])/i.exec(clear);
      if (of && !cover && (of[1] === 'U' || !(/z/.test(s) || (u.unit && u.unit.q === 'z')))) { if (/z/.test(s)) noCover.push(rawCols[k].trim()); return; }
      if (/std|standard(dev|err)|st\.?dev|sigma|σ|^sd(z|re|im)/.test(s) || of || /(^|[^a-z])sd([^a-z]|$)/i.test(rawCols[k])) {
        var part = /real|zr|z'(?!')|(^|[_.\-])re($|[_.\-(\[\/])|z_?re/.test(s) ? 'r' : /imag|zi|z''|(^|[_.\-])im($|[_.\-(\[\/])|z_?im/.test(s) ? 'i' : /abs|mod|\|z\|/.test(s) ? 'a' : '';
        var by = Number((cover || TIMES.exec(clear) || TIMES_END.exec(clear) || TIMES_END.exec(u.name) || [0, 1])[1]) || 1;
        if (!/std|dev/.test(s) && ((u.unit && u.unit.q === 'y') || CONDUCTIVITY.test(clear) || /^-?(re|im)\w*[(\[](sigma|σ)/.test(s))) return;
        // the name without the word for the deviation: Re(Z) of Standard deviation of Re(Z)
        var rest = reduced(u.name.replace(COVER, '').replace(TIMES_END, '')).replace(/^[±(]?\d+(\.\d+)?/, '').replace(/st(an)?d?(ard)?\.?(dev(iation)?|err(or)?)\.?|std\.?|sigma|σ|sd|^u(?=[_.(]?[zri])/, '').replace(/^[_.\-·]*(of|de|di)?[_.\-]*|[_.\-·]+$/g, '').replace(/^[(\[](.*)[)\]]$/, '$1');
        if (!part) part = isReal(rest) || /^re($|[^a-z])/.test(rest) ? 'r' : isImag(rest) || /^im($|[^a-z])/.test(rest) ? 'i' : '';
        var sigma = { part: part, k: k, by: by, relative: /%|percent|(^|[^a-z])(pct|r(el|sd))/.test(U.clean(rawCols[k]).toLowerCase()) };
        if (part) h.sig.push(sigma);
        else if (isPhase(rest)) h.sph = h.sph || sigma;
        else if (/^[\d_.]*$|z|^re|^im/.test(rest) && !(u.unit && u.unit.q !== 'z')) noPart.push(rawCols[k].trim());      // not of the phase or of E
        return;
      }
      if (isError(s)) return;
      if (h.cc < 0 && s === 'chunk') { h.cc = k; return; }
      // 1 = masked point (masked, written by Save data); true = left out (left_out, SP2M Z-MFLI-HT4 points CSV)
      if (h.cm < 0 && /^(mask(ed)?|left_?out)$/.test(s)) { h.cm = k; return; }
      if (isFreq(s)) at.f.push(k); else if (isImag(s)) at.i.push(k); else if (isReal(s)) at.r.push(k); else if (isMod(s)) at.m.push(k); else if (isPhase(s) && !/^\W*pH(?![a-z])/.test(rawCols[k])) at.p.push(k);
    });
    // of several columns, the first one whose name or unit says that it is of Z: Z real before Real, Real (Ohm) before Z' error. Of columns with the
    // same name (Real, Real (ohm cm2)) the first one, and the others are told
    function best(list) {
      var good = list.filter(function (k) { var u = U.split(rawCols[k]).unit; return OF_Z.test(cols[k]) || (!!u && u.q === 'z'); });
      return good.length ? list.filter(function (k) { return sameName(rawCols[k], rawCols[good[0]]); })[0] : list.length ? list[0] : -1;
    }
    // |Z| and the phase: the clear names first (|Z| before Z, Phase before Angle), a column in the unit of another quantity (Magnitude in dB, z in mm) last
    function clear(list, q, rx) {
      var a = list.filter(function (k) { var u = U.split(rawCols[k]); return !(u.unit && u.unit.q !== q) && !/[cmμn]m$/.test(u.odd); }), b;
      if (!a.length) a = list;
      b = a.filter(function (k) { return rx.test(cols[k]); });
      return b.length ? b : a;
    }
    var cmod = best(clear(at.m, 'z', /\|z\||(mod|mag|abs|betrag).*z|z.*(mod|mag|abs|betrag)|imped/)), cph = best(clear(at.p, 'phase', /pha|phz|fase|theta|θ|φ|phi/));
    // f: the first column with just this name and no other unit (Frequency (Hz) behind Sampling frequency (kHz), Rotation frequency (rpm)), or else the
    // first one that is no setting (ActFreq behind StartFreq, EndFreq and SetFreq)
    h.cf = at.f.filter(function (k) { var x = U.split(rawCols[k]); return NAME_OF_F.test(reduced(x.name)) && !x.odd && (!x.unit || x.unit.q === 'f' || x.unit.q === 'w'); })[0];
    h.twoF = h.cf === undefined && at.f.length > 1 ? at.f.map(function (k) { return rawCols[k]; }) : [];      // none has just this name: told
    if (h.cf === undefined) h.cf = at.f.filter(function (k) { return !/start|stop|begin|end|min|max|set|soll|limit|sampl|rotat/.test(cols[k]); }).concat(at.f, -1)[0];
    h.cr = best(at.r); h.ci = best(at.i);
    // the short names, only as a pair: Re and Im, R and X or Rs and Xs (LCR meters; Rp is a parallel resistance, not Zr)
    if (h.cf >= 0 && h.cr < 0 && h.ci < 0) [[/^re(-data)?$/, /^-?im(-data)?$/], [/^(rs?|resistance)(-data)?$/, /^-?(xs?|reactance)(-data)?$/]].forEach(function (p) {
      function named(rx) {
        for (var k = 0; k < cols.length; k++) if (/^-?(re|im|rs?|xs?|resistance|reactance)($|[^a-z])/.test(cols[k])) {
          var x = U.split(rawCols[k]);
          if (rx.test(colName(x.name)) && (!x.unit || x.unit.q === 'z')) return k;
        }
        return -1;
      }
      var a = named(p[0]), b = named(p[1]);
      if (h.cr < 0 && a >= 0 && b >= 0) { h.cr = a; h.ci = b; }
    });
    // Zr and Zi of one quantity, when the first ones are not and the table has such a pair: ZRe/Ohm, then Zre (kOhm.cm2) and Zim (kOhm.cm2)
    function unitAt(k) { var u = U.split(rawCols[k]).unit; return u && u.q === 'z' ? u.unit : ''; }
    if (h.cr >= 0 && h.ci >= 0 && unitAt(h.cr) && unitAt(h.ci) && unitAt(h.cr) !== unitAt(h.ci)) at.r.some(function (a) {
      return at.i.some(function (b) { var ok = unitAt(a) !== '' && unitAt(a) === unitAt(b); if (ok) { h.cr = a; h.ci = b; } return ok; });
    });
    if (!h.sig.length) { h.noPart = noPart; h.noCover = noCover; }      // columns of σ that do not say of which part, and of U without its factor
    // Zr (or |Z|) again, perhaps in another unit
    function again(list) { return list.filter(function (k) { return k !== h.cr && sameName(rawCols[k], rawCols[h.cr]); }).map(function (k) { return rawCols[k].trim(); }); }
    h.others = again(at.r);
    if (h.ci >= 0) h.neg = cols[h.ci].charAt(0) === '-';
    if (h.cr >= 0 && h.ci >= 0) h.cz = cmod;
    // no measured real and imaginary columns, but a modulus and a phase: Zr = |Z| cos θ, Zi = |Z| sin θ
    if (h.cf >= 0 && (h.cr < 0 || h.ci < 0) && cmod >= 0 && cph >= 0) { h.cr = cmod; h.ci = cph; h.polar = true; h.neg = cols[cph].charAt(0) === '-'; h.others = again(at.m); }
    // no measured real and imaginary columns: model columns (Save data with "Model Zr, Zi" only) are read instead
    else if (h.cf >= 0 && (h.cr < 0 || h.ci < 0) && calc.length) {
      var mr = -1, mi = -1;
      calc.forEach(function (k) {
        var s = reduced(U.clean(rawCols[k]).replace(CALCULATED, ' ').trim());      // Zr_calc -> zr, Z'' model -> z'', Fit Z' -> z'
        if (mi < 0 && isImag(s)) mi = k; else if (mr < 0 && isReal(s)) mr = k;
      });
      if (mr >= 0 && mi >= 0) { h.cr = mr; h.ci = mi; h.neg = cols[mi].charAt(0) === '-'; h.model = true; }
    }
    if (h.cf < 0 || h.cr < 0 || h.ci < 0) return null;
    h.ofZ = at.r.concat(at.i);
    setUnits(h, null);
    h.maxCol = Math.max(h.cf, h.cr, h.ci, h.cc);
    return h;
  }

  var COVER = /[ _.\-(\[,]k ?=? ?([1-9](?:\.\d+)?) ?[)\]]?"?$/i;      // the coverage factor of an expanded uncertainty: _k2, (k=2)
  // the number before σ or behind it: 2σ, 2*sigma, 2 SD, Zr_2sd, 3-sigma, σ Zr ×2, but not the 2 of Zr2 SD
  var TIMES = /(?:^|[ (\[_.,±])(\d(?:\.\d+)?) ?[·x\-]? ?(?:σ|sigma|s\.?d(?![a-z])|std|st\.? ?dev|stand)/i, TIMES_END = /(?:σ|sigma|sd|std|dev).*?[ (\[]?[·x] ?(\d(?:\.\d+)?) ?[)\]]?$/i;
  var CONDUCTIVITY = /[_.][mkμun]?S[_.\/]?(?:per_?)?c?m(?:[_.^\-]*1)?\W*$/;      // sigma_re_S_m, sigma_mS_cm
  var MODEL = /calc|model|theo|kramers|kk($|[^a-z])|(^|[^a-z])kk|fit|sim/;      // columns of calculated values, also of a Kramers-Kronig test
  var CALCULATED = /[_.\-( ]*(?:calc(?:ulated)?|model(?:l?ed)?|theo(?:r(?:etical|ie)?)?|fit(?:ted|ting)?|sim(?:ul(?:ated|ation)?)?)\.?\)?(?=$|[^a-z]|z|re|im)[_.\- ]*/i;
  // Whether two headings name the same column but for the unit, Z' and Z' (ohm.cm2), or for the way Zr is written, Re(Z)/kOhm and Zr/Ohm.cm2, or
  // for a label of the sample behind it, Z' A and Z' B, Zr_1 and Zr_2
  var ZR = /^(z_?r|z_?re(al)?|re(al)?[(_.]?z[.)]?|zs?')$/;
  function sameName(a, b) {
    var x = colName(U.split(a).name), y = colName(U.split(b).name);
    return x === y || (ZR.test(x) && ZR.test(y)) || (labelled(x) !== '' && labelled(x) === labelled(y));
  }
  // the name of Zr in front of a label; '' for another column, and for an error of Zr
  function labelled(s) { var m = /^(zs?'(?!')|re\(z\)|(?:z_?re(?:al)?|z_?r)(?![a-z]))(.*)$/.exec(s); return !m || /err|unc|dev|resid/.test(m[2]) ? '' : m[1].replace(/_/g, '').replace(/^zre(al)?$/, 'zr'); }

  // The factors of the columns of h to Hz, Ω (Ω·cm², Ω·cm) and radians: h.t, from Y.units.table, of the headings and of u, the fields of a line of
  // units (null: none). Also the standard deviation columns to read, h.sr and h.si (-1: none), with their factors h.ssr and h.ssi: the first ones of
  // the two parts that can be used (those in % cannot); without any, that of |Z| for both parts, with |Z| and a phase also that of the phase, h.sp and
  // h.ssp (as mfliCsv). h.uz: the unit of the column of |Z|.
  function setUnits(h, u) {
    function col(k) { return { head: h.raw[k], line: u ? u[k] : null }; }
    // a σ: the unit stands before the ending that says so (z_re_kohm_sd, u_z_re_kohm_k2)
    function sig(s) { return { head: h.raw[s.k].replace(/[_.](k2|sd|std|stddev)("?\s*)$/i, '$2'), label: h.raw[s.k], line: u ? u[s.k] : null, relative: s.relative }; }
    function of(part) { return h.sig.filter(function (c) { return c.part === part; }); }
    var r = of('r'), i = of('i'), q = 0, t, first;
    if (!r.length && !i.length) r = i = of('a');
    do {
      t = U.table({ f: col(h.cf), a: col(h.cr), b: col(h.ci), polar: h.polar, rad: h.polar && /^\s*"?phasez"?\s*$/.test(h.raw[h.ci]),   // LabOne: radians
                    sa: r[q] ? sig(r[q]) : null, sb: i[q] && i[q] !== r[q] ? sig(i[q]) : null, sp: h.polar && h.sph && r[q] && r[q].part === 'a' ? sig(h.sph) : null });
      if (i[q] && i[q] === r[q]) t.ksb = t.ksa;                // one σ, that of |Z|, for both parts
      first = first || t;
    } while (t.ksa == null && t.ksb == null && ++q < Math.max(r.length, i.length));
    if (t.ksa == null && t.ksb == null) t = first;
    // Real and Imag, or a magnitude, over S, V ... on the line of units: the columns of another quantity
    h.foreign = !!u && [h.cr, h.polar ? h.cr : h.ci].every(function (k) { var x = U.unitOf(col(k)); return !!x && x.q !== 'z' && !OF_Z.test(colName(h.raw[k])); });
    t.neg = h.neg; t.polar = h.polar;
    h.t = t; h.uz = h.cz >= 0 ? U.column(col(h.cz), 'z') : null;
    h.sr = t.ksa == null ? -1 : r[q].k; h.ssr = t.ksa == null ? 1 : t.ksa / r[q].by;
    h.si = t.ksb == null ? -1 : i[q].k; h.ssi = t.ksb == null ? 1 : t.ksb / i[q].by;
    h.sp = h.sr < 0 || t.ksp == null ? -1 : h.sph.k; h.ssp = h.sp < 0 ? 1 : t.ksp / h.sph.by;
    // sigma_real and sigma_imag, with no unit and no word of Z, could be a conductivity; sigma(Re) could not
    h.bare = [h.sr, h.si].filter(function (k) { return k >= 0 && /(sigma|σ)(?!\()/i.test(U.clean(h.raw[k])) && !/z|std|dev|ohm|Ω/i.test(U.clean(h.raw[k])) && !U.unitOf(col(k)); });
  }

  // A line of units ("Hz  kOhm  kOhm", "[Hz] [Ohm] [deg]", "#  s  Hz  ohm" of Gamry): one field per heading, none of them a number, and at least one
  // unit of f, Z or phase. Its units count before those of the headings. false when it is not such a line. more: another such line was found
  // before; then, or when f, Zr or Zi have a text there but also a unit in their heading, C  C are the names of samples, not coulombs.
  function unitsLine(line, h, more) {
    if (!line.trim() || sectionLine(line.trim())) return false;
    var seps = [h.sep, 'tab', 'semicolon', 'comma', 'space'];
    for (var k = 0; k < seps.length; k++) if (k === 0 || seps[k] !== h.sep) {
      var u = unitFields(line, h, seps[k], more);
      if (u) { setUnits(h, u); return true; }
    }
    return false;
  }
  function unitFields(line, h, sep, more) {
    if (sep === 'space' && line.indexOf('\t') >= 0) return null;      // spaces would merge empty fields
    var word = UNITS_WORD.test(line), u;
    if (word) line = line.replace(UNITS_WORD, '$1');
    // spaces separate the columns. The first sign is that of a comment, or belongs to the first column: #  Hz  Ohm  Ohm under Pt, %  kHz  Ohm  Ohm
    u = sep !== 'space' ? textFields(line, sep) : h.raw[0].trim() === '#' ? unitWords(line, h.n) : unitWords(line.replace(COMMENT, ''), h.n) || unitWords(line, h.n);
    if (!u) return null;
    if (word && u.length === h.n + 1 && !u[0].trim()) u.shift();
    // compact headings: a unit for every heading is read in order, since the line may be padded differently from the
    // headings even with as many fields; when some are missing, the units at the places of the headings
    if (h.keep) {
      var given = u.filter(function (x) { return x.trim() !== ''; });
      u = given.length !== h.n && u.length === h.nRaw ? h.keep.map(function (k) { return u[k]; }) : given;
    }
    // empty fields at the end count for nothing; the line may stop after the last column that has a unit
    while (u.length > h.n && !u[u.length - 1].trim()) u.pop();
    if (sep !== 'space' && u.length > Math.max(h.cf, h.cr, h.ci)) while (u.length < h.n) u.push('');
    if (u.length !== h.n) return null;
    more = more || [h.cf, h.cr, h.ci].some(function (k) { return u[k].trim() !== '' && !!U.split(h.raw[k]).unit; });
    return isUnits(u, more, [h.cf, h.cr, h.ci]) ? u : null;
  }

  // the separator that splits a data line into as many fields as the header has columns
  // (some programs write a comma-separated title above tab-separated numbers). A split that leaves a tab or a
  // semicolon inside a number column is not the right one: "1000\t10,5\t5,25" under "Freq, Z', -Z''" also gives three
  // fields at its decimal commas. Only the number columns are looked at (a quoted text column may hold a semicolon).
  function dataSep(line, h) {
    var c = [h.sep, 'tab', 'semicolon', 'comma', 'space'], used = [h.cf, h.cr, h.ci, h.sr, h.si, h.sp];
    for (var k = 0; k < c.length; k++) {
      if (c[k] === 'space' && line.indexOf('\t') >= 0) continue; // preserve missing tab fields
      var parts = splitter(c[k])(line);
      if (parts.length < h.n || trimmed(line, c[k]) > h.n) continue;       // a separator at the end of the row may add an empty field
      if (used.some(function (q) { return q >= 0 && /[\t;]/.test(String(parts[q]).trim()); })) continue;
      return c[k];
    }
    return h.sep;
  }

  // The headings of line i, read as h with a heading for each word (null: they name no f, Zr and Zi): those with two spaces or more between them
  // (Z real (Ohm)   Z imag (Ohm)) when the first row below has as many values as there are of these, and not of the words.
  function byWideSpaces(h, L, i) {
    var c = (h ? h.sep === 'space' : L[i].length < 5000 && L[i].indexOf('\t') < 0 && MAY_NAME_F.test(L[i])) && /\S {2,}\S/.test(L[i]) ? headerOf(L[i], 'spaces') : null, j, n;
    if (!c || (h && c.n === h.n)) return h;
    c.sep = 'space';
    for (j = i + 1; j < L.length && j < i + 20; j++) {
      n = trimmed(L[j], 'space');
      if (holdsRow(L[j], c, 'space')) return n === c.n ? c : h;
      if (DIGIT.test(L[j].trim())) return h;
    }
    return h;
  }
  // The headings h (of the line head, with the line of units under) against the rows of numbers from line j on: { h, sep, doubt }.
  // Some files pad only their headings with extra tabs: the empty headings go when the row has a value for each of the others and no row is as long as
  // the headings (never the empty fields of a row: a missing value must stay missing), but not when one of them stands above a column that counts
  // 0, 1, 2, as pandas writes it. Rows with one value more that count 1, 2, 3 have row numbers without a heading, as R writes them, unless the first heading
  // is that of the numbers. Any other difference is a doubt, unless values at the end of the row are missing.
  var NUMBERS_ROWS = /^\W*(?:(?:data|row|line|point|punkt|zeilen?)?[ _.\-]*(?:n[ro]?|num(?:ber|mer|ero)?|nummer|pts?|points?|punkte?|ind(?:ex)?|idx|rows?|id|count)?)\W*$/i;
  function fitRow(h, head, under, L, j) {
    var row = L[j], sep = dataSep(row, h), n = trimmed(row, sep), full = h.raw.length, rows, c;
    while (full && !h.raw[full - 1].trim()) full--;
    if (n === h.n || n === full) return { h: h, sep: sep, doubt: '' };
    rows = DIGIT.test(row.trim()) ? rowsFrom(L, j, 300) : L.slice(j, j + 300).filter(function (l) { return holdsRow(l, h, sep, ''); });
    // whether the column k counts the first rows, from the number a on; whether the columns of h, moved by d places, hold numbers in any row
    function counts(k, a) { return rows.slice(0, 3).every(function (l, i) { return String(splitter(sep)(l)[k]).replace(/"/g, '').trim() === String(a + i); }); }
    function holds(d) { return rows.some(function (l) { return holdsRow(l, h, sep, '', d); }); }
    c = h.sep === 'tab' ? headerOf(head, h.sep, true) : null;
    if (c && c.n < h.n) {
      var s = dataSep(row, c), v = splitter(s)(row).slice(0, c.n), both = holds(0);
      if (trimmed(row, s) === c.n && v.every(function (x) { return x.trim() !== ''; }) && !(both && (widest(rows, s) >= full || h.raw.some(function (x, k) { return k < full && !x.trim() && (counts(k, 0) || counts(k, 1)); })))) {
        unitsLine(under, c);
        return { h: c, sep: s, doubt: both ? 'The line of the headings has empty fields, ' + (full - c.n) + ' in all, and the rows have a value for each of the other ' + c.n + ' headings, so the empty fields were left out. Check the plots.' : '' };
      }
    }
    if (n === full + 1 && counts(0, 1) && holds(1) && !(NUMBERS_ROWS.test(h.raw[0]) && holds(0) && !counts(1, 1))) {
      ['cf', 'cr', 'ci', 'cz', 'cc', 'cm', 'sr', 'si', 'sp'].forEach(function (k) { if (h[k] >= 0) h[k]++; });
      h.maxCol++; h.n++; h.raw.unshift('');
      return { h: h, sep: sep, doubt: 'The rows have one value more than the headings, so their first value was taken for the number of the row.' };
    }
    if (n < full && h.sep !== 'space') return { h: h, sep: sep, doubt: '' };
    return { h: h, sep: sep, doubt: uneven(full, n) };
  }
  function uneven(heads, values) { return 'There are ' + heads + ' headings but ' + values + (values === 1 ? ' value' : ' values') + ' in a row. The columns were counted from the left: check the plots.'; }
  // whether the headings found by above are but a remark of as many words as there are columns (Overload  range changed  autorange on): the units before it stay
  function remark(ab) { return !!ab.heads && !ab.units && !quantities(ab.heads); }
  // f: the frequencies before a remark, x: the next one. A sweep that does not go on may be another table: told
  function interrupted(f, x) { var m = f.length; return m < 2 || !goesOn(f[m - 2], f[m - 1], x); }
  // the number of fields of a line, without empty ones at its end
  function trimmed(line, sep) { var v = splitter(sep)(line), n = v.length; while (n && !v[n - 1].trim()) n--; return n; }

  // "#dataset name" (Save data), "#drt spectrum name" (Save DRT): the name of the dataset below; "# Dataset: name" in other files too
  function nameLine(t) {
    var m = /^#(?:dataset|drt spectrum) (.+)$/.exec(t) || /^#\s*(?:dataset|drt spectrum)\s*[:=]?\s*(.+)$/i.exec(t);
    return m ? m[1].trim() : null;
  }
  // Such a line as Yappari JS wrote it: a spreadsheet that saves the file as CSV puts it in quotes when it holds a comma (a name such as
  // 25 °C, dry) and adds empty fields behind it, at least two, as a table has three columns or more. Any other line stays as it is.
  var OWN_LINE = /^#(dataset|normali[sz]ation|contributions|drt|summary)\b/;
  function plain(line) {
    if (!/^\s*"?#/.test(line)) return line;
    var m = /^\s*"((?:[^"]|"")*)"[\t,;]*\s*$/.exec(line), s = m ? m[1].replace(/""/g, '"') : line.replace(/(\t{2,}|,{2,}|;{2,})\s*$/, '');
    return OWN_LINE.test(s) ? s : line;
  }
  // a line that opens another section of a file written by Yappari JS ends the dataset above it
  function sectionLine(t) { return /^#\s*(dataset|normali[sz]ation|drt|summary)\b/i.test(t); }

  // "#normalization factor k=1.5", written by Save data under "#dataset name": the correction factor by which the values were multiplied
  // ({ line, factor }; no factor when the line cannot be read). null: not such a line.
  function normLine(t) {
    if (!/^#\s*normali[sz]ation\b/i.test(t)) return null;
    var m = /^#\s*normali[sz]ation\s+factor\s+k\s*=\s*([-+0-9.eE]+)\s*$/i.exec(t), k = m ? Number(m[1]) : NaN;
    return k > 0 && k < Infinity ? { line: t, factor: k } : { line: t };
  }
  function headerTable(text, fileName) { refuse(text, fileName); return isMfliCsv(text) ? mfliCsv(text, fileName) : tableRows(text, fileName); }
  // whether a line under the headings h has numbers in the columns of f, Zr and Zi, or d places behind them
  function holdsRow(line, h, sep, dec, d) { var v = splitter(sep)(line); return [h.cf, h.cr, h.ci].every(function (k) { return isFinite(num(v[k + (d || 0)], sep !== 'comma', dec)); }); }
  // Whether a sweep that ended with the frequencies a and b goes on with x: in the same ratio or in the same steps, within 20 %
  function goesOn(a, b, x) {
    var r = Math.log(b / a), d = b - a;
    return Math.abs(Math.log(x / b) - r) < 0.2 * Math.abs(r) || Math.abs(x - b - d) < 0.2 * Math.abs(d);
  }
  // The headings of another table in line j, below the rows of a spectrum (tau  gamma  peak, R1  R2  C1, f  Y'  Y''): its numbers are not of the
  // spectrum. null: any other line, such as a remark between two sweeps (Sweep 2, frequency down, 25 C) or in the middle of one (Overload, range
  // changed, autorange on). Each field is a name, two or more are those of a quantity or have a unit, or one is exactly a name of f, and numbers
  // follow; or the first number that follows is no frequency of the spectrum, and does not go on with its sweep.
  var QUANTITY = /^-?([a-z]{1,3}\d+|r(s|p|ct)|cdl|cpe.*|[qneivu]|tau|τ|gamma|γ|g|drt|peaks?|chi.*|χ.*|sigma|mean|std|t|time|temp(erature)?|bias|parameters?|elements?|values?|errors?)$/;
  var NAME_OF_F = /^(f|freq\.?|frequency|frequen(ce|z|za|tie)|frecuencia|(kreis|winkel)frequenz|pulsa(tion|zione|cion)|omega|ω|ν)$/;
  // how many of these texts name a quantity or have a unit
  function quantities(c) { return c.filter(function (x, k) { var s = colName(x), u = U.split(x); return isKnown(s) || isOther(s, k, c) || (!!u.unit && !/\d$/.test(u.name)) || QUANTITY.test(reduced(u.name)); }).length; }
  function otherTable(L, j, sep, dec, h, rows) {
    var c = textFields(L[j], sep), comment = /^\s*([#%!]|\/\/)/.test(L[j]);
    while (c.length && !c[c.length - 1].trim()) c.pop();
    if (c.length < 3 || isFinite(num(c[0], sep !== 'comma', dec)) || U.isLine(c) || !c.every(function (x) { return /[a-z\u0370-\u03ff]/i.test(x) && !startsWithNumber(x) && !/^\W*(nan|na|n\/a|inf(inity)?|null|none|nil|missing)\W*$/i.test(x); })) return null;
    // its first row of numbers, perhaps under a line of units and one of comments, but not under the headings of the next spectrum
    var below = L.slice(j + 1, j + 12), end = below.findIndex(function (l) { return sectionLine(l.trim()) || !!parseHeader(l); });
    var next = (end < 0 ? below : below.slice(0, end)).filter(function (l) { return l.trim(); }).slice(0, 3).map(function (l) { return numericFields(l, sep, dec); }).filter(function (v) { return v.filter(isFinite).length > 1; })[0];
    if (!next) return null;
    var n = quantities(c);
    var f = c.map(function (x) { return NAME_OF_F.test(reduced(U.split(x).name)); }), symbols = c.every(function (x, k) { return f[k] || /^[^a-z]*[a-z][^a-z]*[a-z]?['"]*$/i.test(x); });
    // with spaces, or behind a #, these may be the words of a sentence: f and symbols (f Yr Yi, freq Cp D) are not
    if (sep === 'space' || comment) return 2 * n > c.length || (f[0] && symbols) ? c : null;
    if (f.some(Boolean) || n > 1) return c;
    var x = next[h.cf] * h.t.kf, m = rows.length;
    if (c.some(function (y) { return /\s\d/.test(y); }) || rows.some(function (r) { return r[0] === x; })) return null;
    return !n && m > 1 && next.length === numericFields(L[rows.at], sep, dec).length && goesOn(rows[m - 2][0], rows[m - 1][0], x) ? null : c;
  }
  var SAVED_LINE = /^[ \t]*"?#dataset\s[^\r\n]*[\r\n]+(?:"?#[^\r\n]*[\r\n]+)*"?freq\/Hz"?[\s,;]/m;      // a dataset of Save data, from its name to its headings
  var SAVED_HEAD = /^"?freq\/Hz"?[\s,;]/;                   // the line of headings of Save data
  function emptyNote(names) {
    return 'Left out ' + names.length + ' dataset' + (names.length === 1 ? '' : 's') + ' saved with no points (' + names.slice(0, 5).join(', ') + (names.length > 5 ? ', …' : '') + ').';
  }
  // A label value for a dataset name: a number is shortened to 6 significant digits (1.5000000000000002 -> 1.5).
  function labelText(s) {
    var t = String(s == null ? '' : s).trim().replace(/^"|"$/g, '').trim(), v = t && Number(t);
    return t && isFinite(v) ? String(Number(v.toPrecision(6))) : t;
  }
  // Every header line (frequency + real + imaginary columns) starts a dataset that runs to the next header;
  // text lines in between are skipped. A "chunk" column (Zurich Instruments LabOne) splits sweeps into datasets.
  // A line "#dataset name" just above a header names the dataset (format written by Save data).
  // groupHeading: rows with the same value in that column form one dataset (an empty value is a value too).
  // opts (definitions with <groupBy>): label, the heading whose value (first row of a dataset) names it
  // base_<value><suffix>, or base_<number> when that value is empty; strict, a missing group or label column is an
  // error instead of one dataset per table, and a single unlabelled dataset is named base; plain, the lines went through plain already
  // (a second time would take the end off a name such as a,,).
  var TRUE = /^\s*"?(?:true|vrai|wahr|vero|verdadero)"?\s*$/i;      // as spreadsheets write it in several languages
  function tableRows(text, fileName, groupHeading, opts) {
    opts = opts || {};
    var L = opts.plain ? lines(text) : lines(text).map(plain), out = [], base = baseName(fileName), i = 0, pendingName = null, pendingSaved = false, pendingNorm = null, count = 0, skipped = 0, used = Object.create(null),
      doubts = [], empty = [], signs = {}, sign, split, dc,  // signs: the decimal sign for each separator; sign, split, dc: those of the table being read
      loose = [], first = null;                              // loose: the lines of text since the last dataset; first: headings without numbers
    function value(v, k) { return num(v[k], dc, sign.dec); }
    while (i < L.length) {
      var nm = nameLine(L[i].trim());
      if (nm) { pendingName = nm; pendingSaved = /^#(dataset|drt spectrum)\s/.test(L[i]); pendingNorm = null; i++; continue; }
      var nz = normLine(L[i].trim());
      if (nz && (nz.factor || pendingSaved)) { pendingNorm = nz; i++; continue; }
      var h = byWideSpaces(parseHeader(L[i]), L, i);
      if (!h) { if (loose.length < 200 && /[A-Za-z]/.test(L[i])) loose.push(L[i]); i++; continue; }
      var labelColumn = -1;
      if (groupHeading) {
        var groupCols = h.raw.map(colName), groupColumn = groupCols.indexOf(groupHeading);
        if (groupColumn >= 0) { h.cc = groupColumn; h.maxCol = Math.max(h.maxCol, groupColumn); }
        else if (opts.strict) throw new Error(base + ': no column headed ' + groupHeading + ' to group the rows by.');
        if (opts.label) {
          labelColumn = groupCols.indexOf(opts.label);
          if (labelColumn < 0) throw new Error(base + ': no column headed ' + opts.label + ' to name the datasets by.');
        } else if (opts.strict) labelColumn = groupColumn;
        if (labelColumn >= 0) h.maxCol = Math.max(h.maxCol, labelColumn);
      }
      // the line of units: just above the headings, or between them and the numbers (this one counts when both are there). A second line of
      // headings without units (f  Z'  Z'') has those of the first one, when both name the same columns.
      var j, sep = h.sep, under = '', odd = '', misfit = '', head = L[i];
      if (i > 0 && unitsLine(L[i - 1], h)) under = L[i - 1];
      if (first && !h.t.f && !h.t.z && first.h.n === h.n && ['cf', 'cr', 'ci'].every(function (k) { return first.h[k] === h[k]; })) { h = first.h; head = first.head; under = first.under; }
      first = null;
      for (j = i + 1; j < L.length; j++) {
        var t0 = L[j].trim(), row = DIGIT.test(t0);
        if (!t0) continue;
        if (!row && holdsRow(L[j], h, sep)) row = true;      // it begins with a text, such as the name of a sample
        else if (unitsLine(L[j], h, !!under)) { under = L[j]; continue; }
        if (row) {
          var fit = fitRow(h, head, under, L, j);
          h = fit.h; sep = fit.sep; misfit = fit.doubt; break;
        }
        if (sectionLine(t0) || parseHeader(L[j])) break;
        if (seemsUnits(t0)) odd = t0;
      }
      if (h.foreign) { i = j; continue; }                    // no table of Z: as with the unit in the headings, Real (S)
      // Without a column that groups the rows, a frequency already met in the current sweep (not just repeated
      // on the next row) starts another sweep: several sweeps written one after the other under one header. Not in a
      // block of Save data ("#dataset name" above a "freq/Hz" heading): that block is one dataset, which may repeat a
      // frequency (up and down). A similar line in another file ("# Dataset: sample A") only names the sweeps.
      var saved = pendingSaved && SAVED_HEAD.test(L[i]), rows = [], bad = 0, sweep = 0, from = 0, seenF = Object.create(null), prevF = NaN, most = 0, ratios = [], other = null, kz = h.uz ? h.uz.k : h.t.ka;
      split = splitter(sep); dc = sep !== 'comma'; sign = signs[sep] = signs[sep] || decimalSign(L, sep);
      for (j = i + 1; j < L.length; j++) {
        var t = L[j].trim();
        if (!t) continue;
        var fields = split(L[j]), ok = fields.length > h.maxCol, fv, rv, iv;
        if (!rows.length && ok && numbering(L, j, split) && L.slice(j + 1, j + 3).some(function (l) { return holdsRow(l, h, sep, sign.dec); })) { h.t.doubts.push(numbered(t)); continue; }
        if (ok) {
          fv = value(fields, h.cf) * h.t.kf; rv = value(fields, h.cr) * h.t.ka; iv = value(fields, h.ci) * h.t.kb;
          ok = fv > 0 && isFinite(fv) && isFinite(rv) && isFinite(iv);
          if (ok && h.neg) iv = -iv;
          if (ok && h.polar) { most = Math.max(most, Math.abs(iv)); var th = iv; iv = rv * Math.sin(th); rv = rv * Math.cos(th); }
          if (ok && h.cz >= 0) ratios.push(value(fields, h.cz) * kz / Math.sqrt(rv * rv + iv * iv));
        }
        if (!ok && (incomplete(L[j], sep) || lostRow(L[j], sep, [h.cf, h.cr, h.ci]) || endsEarly(L[j], sep, sign.dec, h.maxCol + 1))) bad++;
        if (ok) {
          if (h.cc < 0 && !saved) {
            if (seenF[fv] && fv !== prevF) {                 // from: the first row of the sweep that ends here
              var early = begun(rows.slice(from).map(function (r) { return r[0]; }), fv);
              sweep++; seenF = Object.create(null); from = rows.length - early;
              rows.slice(from).forEach(function (r) { r[3] = '\u0001' + sweep; seenF[r[0]] = true; });
            }
            seenF[fv] = true; prevF = fv;
          }
          rows.at = j;                                       // the line of the last row
          var sg = [[h.sr, h.ssr], [h.si, h.ssi], [h.sp, h.ssp]].map(function (c) { return c[0] >= 0 && fields.length > c[0] ? value(fields, c[0]) * c[1] : NaN; });
          if (h.sp >= 0) sg = fromPolar(rv, iv, sg[0], sg[2]);
          rows.push([fv, rv, iv, h.cc >= 0 ? String(fields[h.cc]).trim() : (sweep ? '\u0001' + sweep : ''), sg[0], sg[1],
                     h.cm >= 0 && fields.length > h.cm && (value(fields, h.cm) > 0 || TRUE.test(fields[h.cm])) ? 1 : 0,
                     labelColumn >= 0 ? labelText(fields[labelColumn]) : '']);
          continue;
        }
        if (sectionLine(t) || parseHeader(L[j])) break;
        if (rows.length && (other = otherTable(L, j, sep, sign.dec, h, rows))) break;
      }
      skipped += bad;
      if (saved && pendingName && !rows.length && !bad) empty.push(pendingName);
      if (!rows.length) first = { h: h, head: head, under: under };
      else {
        if (h.polar) phaseDoubt(most, h.t);
        if (misfit) h.t.doubts.push(misfit);
        if (sign.doubt) h.t.doubts.push(sign.doubt);
        columnDoubts(h, under ? '' : odd);
        if (other) h.t.doubts.push(leftOut(other));
        modulusDoubt(h, ratios);
        if (!pendingSaved || !h.t.z) tell(h.t.doubts, mention(loose, h.t));      // the text of Save DRT explains the units of its own tables
        // the factor holds only with the unit of Z that the headings name
        var factor = pendingNorm && h.t.z && pendingNorm.factor;
        if (pendingNorm && !factor) h.t.doubts.push('The line ' + quote(pendingNorm.line, 120) + (pendingName ? ' of the dataset ' + pendingName : '') + ' was not used: ' + (pendingNorm.factor ? 'the headings name no unit of Z' : 'it cannot be read') + '.' +
          (h.t.z ? '' : ' Z was read as Ω. If it is in another unit, set the unit in Data, Correct unit of Z.'));
        tell(doubts, h.t.doubts);
        var groups = [], byKey = Object.create(null);
        rows.forEach(function (r) {
          if (!(r[3] in byKey)) { byKey[r[3]] = groups.length; groups.push([]); }
          groups[byKey[r[3]]].push(r);
        });
        groups.forEach(function (g) {
          var name = pendingName ? (groups.length === 1 ? pendingName : pendingName + '_' + (groups.indexOf(g) + 1)) :
                     g[0][7] ? base + '_' + g[0][7] + (opts.suffix || '') : base + '_' + count;
          if (g[0][7] && used[name]) name += '_' + count;     // the same label twice (a bias repeated in a later sweep)
          used[name] = true;
          var o = pack(name, g.map(function (r) { return r[0]; }), g.map(function (r) { return r[1]; }), g.map(function (r) { return r[2]; }),
                        g.map(function (r) { return r[4]; }), g.map(function (r) { return r[5]; }));
          mark(o, h.t);
          if (factor) o.factor = factor;                       // for each dataset of the block
          if (g.some(function (r) { return r[6]; })) o.mask = Uint8Array.from(g, function (r) { return r[6]; });
          out.push(o);
          count++;
        });
      }
      pendingName = null; pendingSaved = false; pendingNorm = null; loose = [];
      i = j;
    }
    if (!out.length) throw new Error(base + (empty.length ? ': every dataset in the file is empty (no points).' : ': no column header with frequency, real and imaginary impedance found'));
    if (empty.length) doubts.push(emptyNote(empty));
    // <groupBy> with an empty group and label column (a run without a sweep or bias): one dataset named after the file
    if (opts.strict && out.length === 1 && out[0].name === base + '_0') out[0].name = base;
    out.skipped = skipped; out.warnings = doubts;
    return out;
  }
  // a line of text with ohm or Hz in it, but not after a number (at 10 Hz)
  function seemsUnits(line) {
    var t = line.replace(/(?:^|[^a-z\d^\-])[-+]?\d[\d.,]* ?([kmgtunμµ]|kilo|mega)?(ohms?|hz|hertz|[Ω\u2126])/gi, ' ');      // but s-1 Ohm, cm2 Ohm
    return /(^|[^a-z])([kmgtun]|kilo|mega)?(ohms?|hz|hertz)([^a-z]|$)/i.test(t) || /[Ω\u2126]/.test(t);
  }
  // What the headings h leave in doubt, besides the units. odd: a line under them that seems to give units and could not be used
  function columnDoubts(h, odd) {
    if (odd && !h.t.z) tell(h.t.doubts, 'The line ' + quote(odd) + ' under the headings seems to give units, but Yappari JS cannot read one for each column, so it was not used.');
    if (!h.polar) tell(h.t.doubts, mangled(h.raw[h.ci]));
    if (h.bare.length) tell(h.t.doubts, 'The column' + (h.bare.length > 1 ? 's ' : ' ') + quotes(h.bare.map(function (k) { return h.raw[k].trim(); })) + (h.bare.length > 1 ? ' were read as the standard deviations of Zr and Zi. If they hold' : ' was read as a standard deviation. If it holds') +
      ' a conductivity, rename ' + (h.bare.length > 1 ? 'them' : 'it') + ' and read the file again.');
    var b = h.noCover || [];
    if (b.length) tell(h.t.doubts, 'The column' + (b.length > 1 ? 's ' : ' ') + quotes(b.slice(0, 3)) + (b.length > 1 ? ' were not used: they seem to hold expanded uncertainties, and their headings do' : ' was not used: it seems to hold an expanded uncertainty, and its heading does') +
      ' not give the coverage factor. Write it there, as in U(Zr) (k=2), and read the file again.');
    var a = h.noPart || [];
    if (a.length) tell(h.t.doubts, 'The column' + (a.length > 1 ? 's ' : ' ') + quotes(a.slice(0, 3)) + (a.length > 1 ? ' were not used: their headings do not say whether they belong' : ' was not used: its heading does not say whether it belongs') + ' to Zr or to Zi.');
    if (h.twoF.length) tell(h.t.doubts, 'The frequency is in the columns ' + quotes(h.twoF.slice(0, 4)) + (h.twoF.length > 4 ? ' ...' : '') + ': ' + quote(h.raw[h.cf]) + ' was read.');
    var pairs = h.polar || h.model ? [] : beside(h.raw, h.cr, h.ci, h.ofZ).filter(function (p) { return h.others.indexOf(p[0]) < 0; });
    tell(h.t.doubts, besideDoubt(h.raw, h.cr, h.ci, pairs));
    if (h.others.length) {
      var more = h.others.filter(function (x, k, b) { return x !== h.raw[h.cr].trim() && b.indexOf(x) === k; }).slice(0, 3);
      tell(h.t.doubts, more.length ? (h.polar ? 'The modulus' : 'Zr') + ' is in the columns ' + quotes([h.raw[h.cr]].concat(more)) + ': ' + quote(h.raw[h.cr]) + ' was read.' : 'The heading ' + quote(h.raw[h.cr]) + ' occurs ' + (h.others.length + 1) + ' times: the first of these columns was read.');
    }
    if (h.model) tell(h.t.doubts, 'The file holds no measured values of Zr and Zi, so the values of the model were read as data.');
  }
  // What a heading of Zr or Zi names: its part (r or i, '' for another column) and its label, what it says besides: sample1 real is { r, sample1 }, -Im(Z2) is
  // { i, 2 }, Z' is { r, '' }
  var PART = /(imm?agin(?:ary|aire|aria|ario|ar|arteil)?|imm?ag|''|(?:^|[^a-z])z?_?im?(?![a-z]))|(realteil|reelle?|reale?|'|(?:^|[^a-z])z?_?re?(?![a-z]))/;
  function partAndLabel(x) {
    var s = reduced(U.split(x).name).replace(/^-/, ''), m = PART.exec(s);
    return { part: !m ? '' : m[1] ? 'i' : 'r', label: !m ? '' : (s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length)).replace(/teil|part(?:ie|e)?|impedan(?:ce|z)|[^a-z\d.,+]/g, '').replace(/^z(?=\d|$)/, '') };
  }
  // The other spectra beside the one in the columns a (Zr) and b (Zi) of a table: pairs of columns that differ from these only by a number or a label
  // (25C real, 25C imag, 35C real, 35C imag). Not the counter electrode of the same measurement, Re(Zce). [[heading of Zr, heading of Zi], ...]
  // of: the columns that hold a Zr or Zi (missing: found by their headings)
  function beside(raw, a, b, of) {
    var P = raw.map(function (x, k) {
      if (of) return of.indexOf(k) < 0 ? { part: '' } : partAndLabel(x);
      var s = colName(x), u = U.split(x).unit;
      return MODEL.test(s) || isError(s) || isOther(s, k, raw) || /std|dev|sigma|σ|pwr|(^|[^a-z])(sd|u)[^a-z]/.test(s) || (u && u.q !== 'z') ? { part: '' } : partAndLabel(x);
    }), out = [];
    if (P[a].part === 'r' && P[b].part === 'i') P.forEach(function (p, k) {
      if (p.part !== 'r' || p.label === P[a].label || /^z?(we|ce|wece)$/.test(p.label)) return;
      var i = P.findIndex(function (q, j) { return j !== b && q.part === 'i' && q.label === p.label; });
      if (i >= 0) out.push([raw[k].trim(), raw[i].trim()]);
    });
    return out;
  }
  function besideDoubt(raw, a, b, pairs) {
    return pairs.length ? ['The table holds more spectra side by side: only ' + quotes([raw[a], raw[b]]) + ' were read, not ' + pairs.slice(0, 2).map(quotes).join(', ') + (pairs.length > 2 ? ' ...' : '') +
      '. To read another one, choose its columns by their number in File, Custom format, xml.'] : [];
  }
  function leftOut(heads) { return 'The numbers under the headings ' + quotes(heads.slice(0, 4)) + (heads.length > 4 ? ' ...' : '') + ' were left out: these headings do not name f, Zr and Zi.'; }
  // whether the row in line j only numbers the columns: 1  2  3, but not with 4  5  6 under it, as somebody types who tries the program
  function numbering(L, j, split) {
    var v = split(L[j]), next = L.slice(j + 1, j + 3).filter(function (l) { return l.trim(); })[0];
    return v.length > 2 && v.every(function (x, k) { return x.trim() === String(k + 1); }) && !!next && split(next)[0].trim() !== String(v.length + 1);
  }
  function numbered(row) { return 'The row ' + quote(row) + ' under the headings numbers the columns, so it was not read.'; }
  // The column of |Z| beside Zr and Zi tells whether their unit is right: ratios, |Z| over the modulus of Zr and Zi in each row.
  function modulusDoubt(h, ratios) {
    if (h.cz < 0) return;
    var name = quote(h.raw[h.cz]), u = h.uz;
    if (u && !h.t.z && (u.unit !== 'Ω' || u.k !== 1)) {
      h.t.doubts.push('The column ' + name + ' is in ' + u.name + ', but the columns of Zr and Zi name no unit, so Z was read as Ω. If it is in ' + u.name + ' too, set the unit in Data, Correct unit of Z.');
      return;
    }
    if (u && u.unit !== h.t.unit) return;                    // Z in Ω·cm² beside |Z| in Ω
    var v = ratios.filter(function (x) { return x > 0 && isFinite(x); }).sort(function (a, b) { return a - b; }), m = v[v.length >> 1];
    if (v.length < 3 || Math.abs(m - 1) < 0.02 || v[Math.floor(0.1 * v.length)] < 0.98 * m || v[Math.floor(0.9 * v.length)] > 1.02 * m) return;
    h.t.doubts.push('The column ' + name + ' is ' + Number(m.toPrecision(4)) + ' times the modulus of Zr and Zi in every row, so a unit in the headings is wrong, or only one of them was normalized. Check the unit of Z.');
  }
  // a phase whose largest value (most, in radians as read) does not fit its unit
  function phaseDoubt(most, t) {
    var v = t.kb ? most / t.kb : 0;                          // as written in the file
    if (!t.phase && v > 0 && v < 1.7) t.doubts.push('The phase has no unit and never exceeds ' + v.toPrecision(3) + ': it was read in degrees but may be in radians. If so, write rad in its heading and read the file again.');
    if (/rad/.test(t.phase) && most > 6.5) t.doubts.push('The phase was read in radians but reaches ' + v.toPrecision(3) + ', so it may be in degrees. If so, write deg in its heading and read the file again.');
  }

  // Explicit vendor entries use heading-based text parsing, never positional fallback.
  function gamryDTA(text, fileName) {
    var src = String(text).replace(/^\uFEFF/, '');
    if (!/^\s*ZCURVE\d*\s+TABLE\b/im.test(src)) throw new Error(baseName(fileName) + ': no Gamry ZCURVE TABLE impedance section found.');
    var L = lines(src), out = [], none = [], skipped = 0, doubts = [];
    for (var i = 0; i < L.length; i++) {
      if (!/^\s*ZCURVE\d*\s+TABLE\b/i.test(L[i])) continue;
      var start = i + 1, end = start;
      while (end < L.length && !/^\s*\S+\s+TABLE\b/i.test(L[end])) end++;
      var spectra = [], curve = L[i].trim().split(/\s/)[0];
      try { spectra = tableRows(L.slice(start, end).join('\n'), fileName); }      // a measurement that was stopped leaves a curve without points
      catch (e) { none.push(curve); }
      skipped += spectra.skipped || 0; tell(doubts, spectra.warnings || []); out = out.concat(spectra); i = end - 1;
    }
    if (!out.length) throw new Error(baseName(fileName) + ': no usable Gamry impedance data.');
    if (none.length) doubts.push('Without points of f, Zr and Zi, and left out: ' + listOf(none.slice(0, 4)) + (none.length > 4 ? ' ...' : '') + '.');
    out.forEach(function (ds, k) { ds.name = baseName(fileName) + (out.length > 1 ? '_' + k : ''); });
    out.skipped = skipped; out.warnings = doubts; return out;
  }
  function biologicMPT(text, fileName) {
    var src = String(text).replace(/^\uFEFF/, ''), L = lines(src);
    if (!/^EC-Lab ASCII FILE\s*$/i.test((L[0] || '').trim())) throw new Error(baseName(fileName) + ': expected an EC-Lab ASCII .mpt export; binary .mpr files are not supported.');
    var count = /^Nb header lines\s*:\s*(\d+)\s*$/im.exec(src);
    if (count) {
      var n = Number(count[1]);
      if (n < 2 || n > L.length) throw new Error(baseName(fileName) + ': the number of header lines in the file, ' + n + ', is wrong.');
      if (!parseHeader(L[n - 1])) throw new Error(baseName(fileName) + ': this EC-Lab file has no columns of frequency, Re(Z) and Im(Z) under its header, so it holds no impedance.');
      src = L.slice(n - 1).join('\n');
    }
    return tableRows(src, fileName, 'cyclenumber');
  }

  // ---------------------------------------------------------------- Zurich Instruments MFLI / MFIA csv (LabOne)
  // Sweeper export with one line per field and sweep:  chunk;timestamp;size;fieldname;v1;v2;...  (';', ',' or a TAB)
  // Each chunk is a dataset (name_0, name_1 ...); f from "frequency" (or "grid"), Z from "realz" and "imagz"
  // (or "absz" and "phasez", the phase in radians); σ from their lines "...stddev": those of Zr and Zi, or else those of |Z| and the phase. In files joined into one, a chunk number can come again: the second line of a field in
  // a chunk belongs to a second sweep, a dataset of its own (name_0_2). Points still nan (sweep not finished) are skipped. A layout with one column
  // per field is read by the table reader instead. Only the "chunk" line itself decides: a "fieldname" written
  // anywhere else (a comment) does not make a one-column-per-field table an MFLI sweeper export.
  function isMfliCsv(text) {
    var L = lines(String(text).slice(0, 3000));
    for (var i = 0; i < L.length && i < 50; i++) if (/^\s*"?chunk"?\s*[;,\t]/i.test(L[i])) return /fieldname/i.test(L[i]);
    return false;
  }

  function mfliCsv(text, fileName) {
    var L = lines(text), base = baseName(fileName), h = -1, m = null;
    for (var i = 0; i < L.length && i < 50; i++) { m = /^\s*"?chunk"?\s*([;,\t])/i.exec(L[i]); if (m) { h = i; break; } }
    if (h < 0) throw new Error(base + ': not an MFLI csv file, the "chunk;timestamp;size;fieldname" line is missing');
    var sep = m[1], dc = sep !== ',';
    var head = L[h].split(sep).map(function (s) { return s.trim().replace(/^"|"$/g, '').toLowerCase(); });
    var iC = head.indexOf('chunk'), iS = head.indexOf('size'), iF = head.indexOf('fieldname');
    if (iF < 0) return tableRows(text, fileName);              // one column per field: an ordinary table
    // chunks: the fields of each sweep, by its key; times: how often a field came in a chunk; units: that of the phase of a sweep, when it names one,
    // and own, that of the standard deviation of the phase
    var chunks = Object.create(null), order = [], units = Object.create(null), own = Object.create(null), times = Object.create(null), again = [], short = '';
    for (var j = h + 1; j < L.length; j++) {
      var p = L[j].split(sep);
      if (p.length <= iF + 1) continue;
      var ch = p[iC].trim().replace(/^"|"$/g, ''), field = p[iF].trim().replace(/^"|"$/g, '').toLowerCase(), chunk = ch;
      if (field === 'fieldname') continue;                   // the line of headings again, above every chunk
      // LabOne names no unit, but somebody may have written it: phasez (deg), phasezstddev (deg)
      var x = /^phasez./.test(field) ? U.split(field) : null;
      if (x && x.unit && x.unit.q === 'phase') field = /^phasezstddev/.test(field) ? 'phasezstddev' : 'phasez'; else x = null;
      var nth = times[ch + '\n' + field] = (times[ch + '\n' + field] || 0) + 1;
      if (nth > 1) ch += '_' + nth;
      if (!(ch in chunks)) { chunks[ch] = Object.create(null); order.push(ch); if (nth > 1) again.push([ch, chunk]); }
      if (x) (field === 'phasez' ? units : own)[ch] = x.unit;
      var vals = p.slice(iF + 1), size = iS >= 0 ? parseInt(p[iS], 10) : NaN;
      // the file is cut off in its last line: the last number may be only the start of the one measured
      if (j === L.length - 1 && size > vals.length) { vals.pop(); short = 'its last line, ' + field + ' of the chunk ' + chunk + ', holds only ' + vals.length + ' of ' + size + ' values'; }
      if (size > 0) vals = vals.slice(0, size);
      chunks[ch][field] = vals.map(function (x) { return num(x, dc); });
    }
    // LabOne names no units: f in Hz, Z in ohms, the phase in radians
    var out = [], doubts = [], most = 0, skipped = 0, partly = [];
    order.forEach(function (ch) {
      var c = chunks[ch], f = c.frequency || c.grid, zr = c.realz, zi = c.imagz, polar = false;
      if (!f || ((!zr || !zi) && (!c.absz || !c.phasez))) {
        if (Object.keys(c).length > 1 || !again.some(function (a) { return a[0] === ch; })) partly.push(ch + ' (without ' + listOf((f ? [] : ['frequency']).concat(((zr || zi || !c.absz) ? ['realz', 'imagz'] : ['absz', 'phasez']).filter(function (x) { return !c[x]; }))) + ')'); return;
      }
      if (!c.frequency) tell(doubts, 'The file has no line "frequency", so its line "grid" was read as the frequency in Hz.');
      if (!zr || !zi) {
        var u = units[ch], ph = u ? c.phasez.map(function (v) { return v * u.k; }) : c.phasez;
        polar = true;
        if (!u) ph.forEach(function (v) { if (Math.abs(v) > most) most = Math.abs(v); });
        zr = c.absz.map(function (a, k) { return a * Math.cos(ph[k]); });
        zi = c.absz.map(function (a, k) { return a * Math.sin(ph[k]); });
      }
      var sR = c.realzstddev, sI = c.imagzstddev, sA = c.abszstddev, sP = c.phasezstddev, kP = (own[ch] || units[ch] || { k: 1 }).k, F = [], R = [], I = [], SR = [], SI = [];
      for (var k = 0; k < f.length; k++) if (f[k] > 0 && isFinite(f[k]) && isFinite(zr[k]) && isFinite(zi[k])) {
        var both = fromPolar(zr[k], zi[k], sA ? sA[k] : NaN, sP ? sP[k] * kP : NaN);
        F.push(f[k]); R.push(zr[k]); I.push(zi[k]); SR.push(sR ? sR[k] : both[0]); SI.push(sI ? sI[k] : both[1]);
      } else skipped++;
      if (F.length) out.push(mark(pack(base + '_' + ch, F, R, I, SR, SI), { unit: 'Ω', f: 'Hz', z: 'Ω', polar: polar, phase: !polar ? '' : units[ch] ? units[ch].name : 'rad', labOne: polar && !units[ch] }, 'format'));
    });
    if (!out.length) {
      var fields = order.length ? Object.keys(chunks[order[0]]).join(', ') : 'none';
      throw new Error(base + ': no sweep with a frequency line and realz, imagz (or absz, phasez) lines. Lines found: ' + fields + '.');
    }
    if (short) doubts.push('The file seems to be cut off: ' + short + '. The points without a value were left out.');
    if (partly.length) doubts.push('Sweeps with lines missing were left out: chunk ' + listOf(partly.slice(0, 3)) + (partly.length > 3 ? ' ...' : '') + '. The file may be cut off.');
    phaseDoubt(most, { kb: 1, phase: 'rad', doubts: doubts });
    var twice = again.filter(function (a) { return out.some(function (d) { return d.name === base + '_' + a[0]; }); });
    if (twice.length) tell(doubts, 'The file holds more than one sweep with the same chunk number (' + listOf(twice.slice(0, 3).map(function (a) { return a[1]; }).filter(function (c, k, all) { return all.indexOf(c) === k; })) +
      (twice.length > 3 ? ' ...' : '') + '), as files joined into one do. Each sweep is a dataset of its own: ' + listOf(twice.slice(0, 3).map(function (a) { return base + '_' + a[0]; })) + (twice.length > 3 ? ' ...' : '') + '.');
    out.skipped = skipped; out.warnings = doubts;
    return out;
  }

  // ---------------------------------------------------------------- numeric blocks (automatic reading)
  // Runs of rows with f, Zr, Zi in the first three columns, separated by text lines. Blank lines and lines
  // without letters that are not numbers ("...", "-----") do not end a run, nor does a remark when f goes on behind it in the same steps; a
  // frequency already met in the run (not just repeated on the next row) starts another one, as in tableRows. A run of a single row is left out,
  // and told. A run without headings of its own has the units of the headings before it. Runs under headings of other quantities are left out.
  // A sweep ends where a frequency comes back (x). When the next sweep starts at a higher frequency than the one before (or a lower one, going
  // up), its first points stand before that: how many of the last frequencies f are behind a jump against the direction that both sweeps have.
  // 0 when there is no such jump, as in one sweep up and down.
  function begun(f, x) {
    var n = f.length, dir = Math.sign(x - f[n - 1]), k = n - 1;
    // down and up again with the lowest frequency measured twice: its second point is the first one of the way back
    if (n > 2 && dir && f[n - 1] === f[n - 2] && f[n - 3] === x) return 1;
    while (k > 0 && Math.sign(f[k] - f[k - 1]) === dir) k--;
    return dir && k > 1 && Math.sign(f[k - 1] - f[k - 2]) === dir ? n - k : 0;
  }

  // Commas between the columns and in the numbers, 100000,50, 283,80, -449,80: an even number of fields, no decimal point, and digits without a sign, always as
  // many, in every second field
  function twoCommas(L) {
    var rows = L.filter(function (l) { return DIGIT.test(l.trim()); }).slice(0, 40).map(function (l) { return l.split(',').map(function (x) { return x.trim(); }); }), n = rows[0].length;
    return rows.length > 2 && n > 5 && n % 2 === 0 && rows.every(function (r) {
      return r.length === n && r.every(function (x, k) { return x.indexOf('.') < 0 && (k % 2 === 0 || (/^\d+$/.test(x) && x.length === rows[0][k].length)); });
    }) ? ['The commas seem to separate the columns and also to be the decimal marks (' + quote(rows[0].slice(0, 4).join(',') + ' ...') + '), so columns 1, 2 and 3 are probably not f, Zr and Zi. Save the file with another separator (TAB or semicolon), or with decimal points, and read it again.'] : [];
  }

  function numericBlocks(text, fileName, sep) {
    var L = lines(text), s = (!sep || sep === 'auto') ? detectSeparator(L) : sep, blocks = [], cur = null, before = null, base = baseName(fileName), sign = decimalSign(L, s), lost = 0;
    // a row of numbers that lacks Zr or Zi before the first good row of a run (an overload at the highest frequencies); not a date or another text
    function lead(line) { var v = splitter(s)(line); return incomplete(line, s) && [1, 2].every(function (k) { return NUMBER_LIKE.test(v[k]) || MISSING.test(v[k]); }); }
    // whether the run before the text above line i goes on there with the values v
    function goesOnAt(i, v) {
      if (!before || before.seen[v[0]] || interrupted(before.f, v[0])) return false;
      var ab = above(L, i, v.length, s, sign.dec);
      return !ab.misfit && ((!ab.heads && !ab.units) || remark(ab));
    }
    L.forEach(function (line, i) {
      var t = line.trim();
      if (!t) return;
      var v = numericFields(line, s, sign.dec);
      if (goodRow(v)) {
        if (cur && cur.seen[v[0]] && v[0] !== cur.f[cur.f.length - 1]) {
          var early = begun(cur.f, v[0]), old = cur;
          cur = null;
          if (early) {                                       // the first points of the new sweep, still in the run before
            cur = { f: [], zr: [], zi: [], skipped: 0, seen: Object.create(null), at: i, n: v.length, numbers: '' }; blocks.push(cur);
            ['f', 'zr', 'zi'].forEach(function (key) { cur[key] = old[key].splice(old[key].length - early); });
            cur.f.forEach(function (x) { cur.seen[x] = true; });
          }
        } else if (!cur && goesOnAt(i, v)) cur = before;
        if (!cur) {
          cur = { f: [], zr: [], zi: [], skipped: 0, seen: Object.create(null), at: i, n: v.length, numbers: '' }; blocks.push(cur);
          if (numbering(L, i, splitter(s)) && above(L, i, v.length, s, sign.dec).heads) { cur.numbers = line; return; }
        }
        cur.f.push(v[0]); cur.zr.push(v[1]); cur.zi.push(v[2]); cur.seen[v[0]] = true;
      } else if (cur && (incomplete(line, s) || lostRow(line, s, [0, 1, 2]) || endsEarly(line, s, sign.dec, 3))) cur.skipped++;          // inside a run: the row is dropped, the run goes on
      else if (!cur && (lead(line) || lostRow(line, s, [0, 1, 2]))) lost++;
      else if (/[A-Za-z]/.test(t)) { before = cur || before; cur = null; }
    });
    var good = blocks.filter(function (b) { return b.f.length >= 2; }), alone = blocks.filter(function (b) { return b.f.length === 1; }).length;
    if (!good.length && alone) throw new Error(base + ': every row with three numbers stands alone between lines of text, and a dataset needs two points or more, one row below the other. Take out the lines between them, or put f, Zr and Zi in columns of one table');
    if (!good.length) throw new Error(base + ': no rows with three numbers');
    var last = null, doubts = [], left = [], out = [], f = null;      // f: the frequencies of the run before
    good.forEach(function (b) {
      var ab = above(L, b.at, b.n, s, sign.dec);
      if (!last || ((ab.heads || ab.units) && !remark(ab))) last = ab;
      else if (remark(ab) && interrupted(f, b.f[0])) tell(doubts, position(ab).doubts);
      f = b.f;
      b.t = position(Object.assign({}, last, { text: ab.text }));      // the text above it is that of this run
      if (b.t.refuse) { tell(left, leftOut(last.heads)); return; }
      if (b.numbers) b.t.doubts.push(numbered(b.numbers));
      if (!last.heads && b.n > 3 && b.f.length > 2 && b.f[0] === 1 && b.f.every(function (x, k) { return x === k + 1; })) b.t.doubts.push('The first column counts 1, 2, 3 ..., as row numbers do, but without headings columns 1, 2 and 3 were read as f, Zr and Zi. ' +
        'If it numbers the rows, write the headings f, Zr and Zi above their columns and read the file again.');
      tell(doubts, b.t.doubts); out.push(b);
    });
    if (!out.length) throw new Error(base + ': ' + good[0].t.refuse.charAt(0).toLowerCase() + good[0].t.refuse.slice(1));
    var signed = out.map(function (b) { return b.t.signed; });
    out = out.map(function (b, k) { return convert(out.length > 1 ? base + '_' + k : base, b.f, b.zr, b.zi, b.t); });
    tell(doubts, signDoubt(out.filter(function (d, k) { return !signed[k]; }), false));
    if (sign.doubt) doubts.push(sign.doubt);
    if (s === 'comma' && !good.some(function (b) { return b.t.refuse || (last && last.heads); })) tell(doubts, twoCommas(L));
    tell(doubts, left);
    if (alone) doubts.push((alone > 1 ? 'Rows of numbers that stand alone between lines of text were left out, ' + alone + ' in all' : 'A row of numbers that stands alone between lines of text was left out') + ': a dataset needs two points or more.');
    out.warnings = doubts;
    out.skipped = lost + blocks.reduce(function (a, b) { return a + b.skipped; }, 0);
    return out;
  }

  // ---------------------------------------------------------------- ZView (.z) and MFLI ZView (.txt)
  // Each run of numeric lines is one dataset. Its columns are found by the headings above it (Freq(Hz), Ampl, Bias, Time(Sec), Z'(a), Z''(b) ...),
  // which count until the next ones. Without headings, rows of 6 columns or more have the layout of ZView (Z' and Z'' in columns 5 and 6), shorter
  // ones hold f, Zr, Zi. ZView writes f in Hz and Z in ohms: the units of its files, unless the headings or a line of units name others. A file
  // that ZView did not write is read as a plain table: by its headings (headerTable), or without usable headings as blocks of three numbers
  // (numericBlocks), unless a row has six numbers or more, which is taken for the layout of ZView. The files of Save data and Save DRT go to
  // auto. The formats of instruments and the definitions with detection rules are not tried here: that is what File → Auto is for.
  function zview(text, fileName) {
    refuse(text, fileName);
    var L = lines(text), s = detectSeparator(L), sign = decimalSign(L, s), base = baseName(fileName), own = looksZView(text), blocks = [], cur = null, heads = null, loose = [], skipped = 0;
    function numbers(line) { var v = numericFields(line, s, sign.dec); return v.length >= 3 && v.every(function (x) { return isFinite(x); }) ? v : null; }
    if (!own) {
      if (isSaveData(text) || isSaveDrt(text)) return auto(text, fileName);
      try { return headerTable(text, fileName); }
      catch (e) { if (!L.some(function (l) { var v = numbers(l); return !!v && v.length >= 6; })) return numericBlocks(text, fileName, s); }
    }
    L.forEach(function (line, i) {
      if (!line.trim()) return;
      var v = numbers(line);
      if (v) {
        if (!cur) { cur = { rows: [], at: i, n: 0, h: heads, text: loose }; blocks.push(cur); loose = []; if (heads) heads.used = true; }
        cur.rows.push(v); cur.n = Math.max(cur.n, v.length);
        return;
      }
      if (incomplete(line, s) || lostRow(line, s, [0, 1, 2]) || (cur && endsEarly(line, s, sign.dec, 3))) { skipped++; return; }        // a bad row must not split the sweep
      cur = null;
      var h = parseHeader(line);
      if (h) { heads = h; h.odd = ''; h.under = i > 0 && unitsLine(L[i - 1], h); }
      else if (heads && !heads.used && unitsLine(line, heads, heads.under)) heads.under = true;
      else if (heads && !heads.used && seemsUnits(line)) heads.odd = line.trim();
      else loose.push(line);
    });
    var out = [], doubts = [], left = [], last = null, why = '';
    blocks.forEach(function (b) {
      var c = b.n >= 6 ? [0, 4, 5] : [0, 1, 2], ab = above(L, b.at, b.n, s, sign.dec, c), h = b.h && b.h.maxCol < b.n && !b.h.foreign ? b.h : null, t, f = [], zr = [], zi = [], sr = [], si = [];
      // headings of its own that name other quantities (tau  gamma  peak) end those of the spectrum above
      if (h && !(ab.heads && !remark(ab) && !parseHeader(ab.line))) { c = [h.cf, h.cr, h.ci]; t = h.t; columnDoubts(h, h.under ? '' : h.odd); tell(t.doubts, mention(b.text, t)); }
      else {
        h = null;
        if (!last || ((ab.heads || ab.units) && !remark(ab))) last = ab;
        t = position(Object.assign({}, last, { text: ab.text }), c);
        if (t.refuse) { why = why || t.refuse; tell(left, leftOut(last.heads)); return; }
      }
      b.rows.forEach(function (v) {
        if (!(v[c[0]] > 0 && v.length > Math.max(c[0], c[1], c[2]))) { skipped++; return; }
        f.push(v[c[0]]); zr.push(v[c[1]]); zi.push(v[c[2]]);
        sr.push(h && h.sr >= 0 && v.length > h.sr ? v[h.sr] * h.ssr : NaN); si.push(h && h.si >= 0 && v.length > h.si ? v[h.si] * h.ssi : NaN);
      });
      if (f.length < 2) { skipped += f.length; return; }
      if (t.polar) phaseDoubt(zi.reduce(function (a, v) { return Math.max(a, Math.abs(v * t.kb)); }, 0), t);
      var o = convert(blocks.length > 1 ? base + '_' + out.length : base, f, zr, zi, t, sr, si);
      out.push(own ? fixed(o) : o); tell(doubts, t.doubts);
    });
    if (!out.length) throw new Error(base + ': ' + (why ? why.charAt(0).toLowerCase() + why.slice(1) : 'no numeric data block found'));
    if (sign.doubt) doubts.push(sign.doubt);
    out.skipped = skipped; out.warnings = tell(doubts, left);
    return out;
  }
  // a file of Save the DRT: a table of peaks, and for each dataset its distribution and, when chosen, its spectrum with headings of its own
  function isSaveDrt(text) { return /^\ufeff?"?Yappari JS - DRT saved/.test(String(text).slice(0, 100)); }

  // ---------------------------------------------------------------- VersaStudio .par
  function versa(text, fileName) {
    // a segment without its end (a file that was cut off) goes to the next segment or to the end of the file
    var re = /<Segment(\d*)>([\s\S]*?)(<\/Segment\1>|(?=<Segment\d*>)|$)/gi, m, out = [], base = baseName(fileName), skipped = 0, doubts = [];
    while ((m = re.exec(text))) {
      var def = null, raw = null, rows = [];
      lines(m[2]).forEach(function (line) {
        var t = line.trim();
        if (/^Definition\s*=/i.test(t)) {
          raw = t.replace(/^Definition\s*=\s*/i, '').split(',');
          def = raw.map(function (s) { return s.trim().toLowerCase().replace(/\s+/g, ''); });
        } else if (def && /^[-+.\d]/.test(t)) rows.push(t.split(',').map(function (x) { return num(x, false); }));
      });
      // the last row of a file that was cut off can stop inside a number
      if (!m[3] && re.lastIndex === text.length && rows.length > 1 && (!/[\r\n]\s*$/.test(m[2]) || rows[rows.length - 1].length < rows[rows.length - 2].length)) { rows.pop(); skipped++; }
      if (!def || !rows.length) continue;
      var find = function (rx) { for (var k = 0; k < def.length; k++) if (rx.test(def[k])) return k; return -1; };
      var cf = find(/freq/), cr = find(/^zreal|^z'$|^zre/), ci = find(/^zimag|^z''$|^zim/);
      var er = find(/^ereal/), ei = find(/^eimag/), ir = find(/^ireal/), ii = find(/^iimag/);
      if (cf < 0 || ((cr < 0 || ci < 0) && (er < 0 || ei < 0 || ir < 0 || ii < 0))) continue;
      // the headings name units for f (Hz); Z, E and I are in Ω, V and A unless their headings say otherwise
      var f = [], zr = [], zi = [], direct = cr >= 0 && ci >= 0, col = function (k) { return { head: raw[k].trim() }; };
      var tb = U.table({ f: col(cf), a: direct ? col(cr) : null, b: direct ? col(ci) : null }), by = [];
      if (!direct) [[er, 'V'], [ei, 'V'], [ir, 'A'], [ii, 'A']].forEach(function (x) {
        var h = U.split(raw[x[0]]), u = h.unit;
        by[x[0]] = u && u.q === x[1] ? u.k : 1;
        if (u ? u.q !== x[1] : h.odd) tb.doubts.push('The unit ' + quote(u ? u.text : h.odd) + ' of the column ' + quote(raw[x[0]].trim()) + ' is not a unit of ' + (x[1] === 'V' ? 'voltage' : 'current') + ', so it was not used.');
      });
      rows.forEach(function (v) {
        if (!(v[cf] > 0 && isFinite(v[cf]))) { skipped++; return; }
        var a, b;
        if (direct) { a = v[cr]; b = v[ci]; }
        else {
          var ur = v[er] * by[er], ui = v[ei] * by[ei], jr = v[ir] * by[ir], ji = v[ii] * by[ii], d = jr * jr + ji * ji;
          a = (ur * jr + ui * ji) / d; b = (ui * jr - ur * ji) / d;
        }
        if (isFinite(a) && isFinite(b)) { f.push(v[cf]); zr.push(a); zi.push(b); } else skipped++;
      });
      if (!f.length) continue;
      out.push(fixed(convert(base + '_' + out.length, f, zr, zi, tb))); tell(doubts, tb.doubts);
      if (!m[3]) tell(doubts, 'The segment ' + (m[1] || '1') + ' has no end in the file, as if the file was cut off. Points of it may be missing: compare it with the original file.');
    }
    if (!out.length) throw new Error(base + ': no <Segment> with frequency and impedance columns found');
    if (out.length === 1) out[0].name = base;
    out.skipped = skipped; out.warnings = doubts;
    return out;
  }

  // ---------------------------------------------------------------- definitions (native XML only)
  // Reads a file with a definition: a specialized reader, or the generic table layout.
  var SPECIAL = {
    mfliCsv: function (t, n) { return mfliCsv(t, n); }, zview: function (t, n) { return zview(t, n); },
    gamryDTA: function (t, n) { return gamryDTA(t, n); }, biologicMPT: function (t, n) { return biologicMPT(t, n); },
    versaPar: function (t, n) { return versa(t, n); },
    columnHeaders: function (t, n, d) {
      if (!d.group_column) return headerTable(t, n);
      return tableRows(t, n, colName(d.group_column), { label: d.group_label ? colName(d.group_label) : '', suffix: d.group_suffix, strict: true });
    },
    yappariJS: function (t, n, d) { return yappariExport(t, n, d.data_source); }
  };
  function custom(text, fileName, def) {
    var d = normalizeModern(def);
    return d.reader === 'table' ? customModern(text, fileName, d) : SPECIAL[d.reader](text, fileName, d);
  }

  // Application-native definitions (XML version 3).
  var XML_VERSION = 3, MODERN_DEFAULTS = {
    format_version: XML_VERSION, reader: 'table', data_source: 'auto', description: '', mode: 'repeatedHeader', header: '', header_match: 'contains',
    label_source: 'afterHeader', label_length: 0, end_marker: '', ignore_first: 0, ignore_last: 0,
    footer_policy: 'keepNumeric', separator: 'tab', decimal_separator: 'auto', comment_prefix: '',
    missing_values: 'NA;NaN;N/A', representation: 'cartesian', column_freq: 1, column_zr: 2, column_zi: 3,
    frequency_unit: 'Hz', impedance_unit: 'Ohm', phase_unit: 'deg', negate_zi: false, invalid_rows: 'skipAndReport', detect: null,
    group_column: '', group_label: '', group_suffix: ''          // columnHeaders reader only (<groupBy>)
  };
  var READERS = ['table'].concat(Object.keys(SPECIAL));
  // <detect> rules: fileName globs (any may match), contains / matches (all must hold),
  // excludes (none may occur). Text rules look at the first SCAN characters. A pattern starting with (?i) ignores case.
  var SCAN = 65536;
  function compileRx(p) {
    var ci = p.indexOf('(?i)') === 0;
    try { return new RegExp(ci ? p.slice(4) : p, ci ? 'im' : 'm'); }
    catch (e) { throw new Error('Invalid detection pattern ' + p + ': ' + e.message); }
  }
  function globRx(g) { return new RegExp('^' + g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.') + '$', 'i'); }
  function normalizeDetect(x) {
    if (x == null) return null;
    var list = function (v) { return (Array.isArray(v) ? v : v == null ? [] : [v]).map(String).filter(function (t) { return t !== ''; }); };
    var o = { priority: Number(x.priority == null || x.priority === '' ? 0 : x.priority), file_names: list(x.file_names),
              contains: list(x.contains), matches: list(x.matches), excludes: list(x.excludes) };
    if (!Number.isSafeInteger(o.priority)) throw new Error('Detection priority must be an integer.');
    o.matches.forEach(compileRx);
    if (!o.file_names.length && !o.contains.length && !o.matches.length) return null;
    return o;
  }
  function detects(text, fileName, d) {
    var x = d && d.detect;
    if (!x) return false;
    var name = String(fileName || '').replace(/^.*[\\/]/, '');
    if (x.file_names.length && !x.file_names.some(function (g) { return globRx(g).test(name); })) return false;
    var head = lines(String(text).slice(0, SCAN)).join('\n');
    return x.contains.every(function (c) { return head.indexOf(c) >= 0; }) &&
      x.matches.every(function (p) { return compileRx(p).test(head); }) &&
      !x.excludes.some(function (c) { return head.indexOf(c) >= 0; });
  }
  function ruleCount(d) { var x = d.detect; return x.file_names.length + x.contains.length + x.matches.length + x.excludes.length; }

  function normalizeModern(input) {
    if (!input || input.format_version == null) throw new Error('Not a native definition (XML <impedanceFormat>).');
    var d = Object.assign({}, MODERN_DEFAULTS, input);
    d.format_version = Number(d.format_version);
    if (d.format_version !== XML_VERSION)
      throw new Error((input.format_version === '' ? 'It names no XML version' : 'It has the XML version ' + String(input.format_version).slice(0, 20)) + ', and this program reads version ' + XML_VERSION + ' only.' +
        (d.format_version > XML_VERSION ? ' Use a later version of the program.' : ' Write <impedanceFormat version="' + XML_VERSION + '" …> in it: the rest stays as it is. Then load it again.'));
    if (READERS.indexOf(d.reader) < 0) throw new Error('Unknown reader: ' + d.reader);
    if (['auto', 'measured', 'model'].indexOf(d.data_source) < 0) throw new Error('Unknown impedance source: ' + d.data_source);
    d.detect = normalizeDetect(d.detect);
    ['group_column', 'group_label', 'group_suffix'].forEach(function (k) { d[k] = String(d[k] == null ? '' : d[k]).trim(); });
    if (d.reader !== 'table') {
      var profile = { format_version: d.format_version, reader: d.reader, description: String(d.description), detect: d.detect };
      if (d.reader === 'yappariJS') profile.data_source = d.data_source;
      if (d.reader === 'columnHeaders') {
        if (!d.group_column && (d.group_label || d.group_suffix)) throw new Error('A dataset label or suffix needs a column to group the rows by.');
        profile.group_column = d.group_column; profile.group_label = d.group_label; profile.group_suffix = d.group_suffix;
      }
      return profile;
    }
    d.group_column = d.group_label = d.group_suffix = '';
    var choices = {
      mode: ['single', 'repeatedHeader', 'blankLines'], header_match: ['contains', 'startsWith', 'exact'],
      label_source: ['afterHeader', 'index'], footer_policy: ['keepNumeric', 'always'],
      separator: ['auto', 'tab', 'space', 'comma', 'semicolon'], decimal_separator: ['auto', '.', ','],
      representation: ['cartesian', 'polar'], invalid_rows: ['skipAndReport', 'error']
    };
    Object.keys(choices).forEach(function (k) {
      if (choices[k].indexOf(d[k]) < 0) throw new Error('Unsupported ' + k + ': ' + d[k]);
    });
    // units: any that Y.units reads for that quantity, kept in one spelling (Hz, rad/s, kOhm.cm2, deg)
    [['frequency_unit', ['f', 'w']], ['impedance_unit', ['z']], ['phase_unit', ['phase']]].forEach(function (e) {
      var u = U.parse(d[e[0]]);
      if (!u || e[1].indexOf(u.q) < 0) throw new Error('Unsupported ' + e[0] + ': ' + d[e[0]]);
      d[e[0]] = U.ascii(u.name);
    });
    ['ignore_first', 'ignore_last', 'label_length', 'column_freq', 'column_zr', 'column_zi'].forEach(function (k) {
      var n = Number(d[k]), min = k.indexOf('column_') === 0 ? 1 : 0;
      if (!Number.isSafeInteger(n) || n < min) throw new Error(k + ' must be an integer of at least ' + min);
      d[k] = n;
    });
    ['description', 'header', 'end_marker', 'comment_prefix', 'missing_values'].forEach(function (k) { d[k] = String(d[k]); });
    if (d.mode === 'repeatedHeader' && !d.header.trim()) throw new Error('Repeated-header mode needs a header.');
    if (new Set([d.column_freq, d.column_zr, d.column_zi]).size !== 3) throw new Error('Choose three different data columns.');
    if (typeof d.negate_zi !== 'boolean') throw new Error('negate_zi must be true or false.');
    if (d.representation === 'polar' && d.negate_zi) throw new Error('Imaginary sign reversal applies only to Cartesian data.');
    return d;
  }
  function customModern(text, fileName, d) {
    var base = baseName(fileName), blocks = [], cur = null, ended = false, skipped = 0, examples = [], L = lines(text), doubts = [];      // ended: behind the end marker
    var start = function (label) { cur = { label: label || '', rows: [] }; blocks.push(cur); };
    if (d.mode === 'single') start('');
    L.forEach(function (line, n) {
      var at = -1;
      if (d.mode === 'repeatedHeader') {
        if (d.header_match === 'contains') at = line.indexOf(d.header);
        else if (d.header_match === 'startsWith' && line.indexOf(d.header) === 0) at = 0;
        else if (d.header_match === 'exact' && line === d.header) at = 0;
        if (at >= 0) {
          var label = d.label_source === 'afterHeader' ? line.slice(at + d.header.length).replace(/^\s+/, '') : '';
          if (d.label_length > 0) label = label.slice(0, d.label_length);
          start(label.trim()); return;
        }
      }
      if (d.end_marker && line.indexOf(d.end_marker) >= 0) { cur = null; ended = true; return; }
      if (d.mode === 'blankLines') {
        if (!line.trim()) { cur = null; ended = false; return; }
        if (!cur && !ended) start('');
      }
      if (cur) cur.rows.push({ text: line, line: n + 1 });
    });
    if (!blocks.length) throw new Error(base + ': no dataset start found; check the header and matching rule.');
    var out = [], most = 0, uf = U.parse(d.frequency_unit), uz = U.parse(d.impedance_unit), up = U.parse(d.phase_unit), polar = d.representation === 'polar';
    var frequencyScale = uf.q === 'w' ? uf.k / (2 * Math.PI) : uf.k, zScale = uz.k;
    var missing = d.missing_values.split(';').map(function (x) { return x.trim().toLowerCase(); }).filter(Boolean);
    // The definition decides on the units and the sign, but headings and a text above the numbers (which start at line i) that say otherwise are
    // reported, and so is a unit in the headings that cannot be read.
    function contradictions(i, n, sep, dec) {
      var k = [d.column_freq - 1, d.column_zr - 1, d.column_zi - 1], ab = above(L, i, n, sep, dec, k);
      var c = k.map(function (j) { return { head: ab.heads ? ab.heads[j] || '' : null, line: ab.units ? ab.units[j] : null }; }), t = U.table({ f: c[0], a: c[1], b: c[2], polar: polar });
      tell(doubts, t.unread); tell(doubts, mention(ab.text, t, { f: uf.name, z: uz.name }));
      if (!ab.heads && !ab.units) return;
      if (ab.heads) otherNames(k.map(function (j) { return ab.heads[j] || ''; }), listOf(k.map(function (j) { return j + 1; })));
      // the same unit may have two names: 1/s and Hz, V/A and Ω
      function alike(a, b) { return Math.abs(a - b) <= 1e-9 * Math.abs(b); }
      function differs(what, file, used, same) { if (file && !same) tell(doubts, 'The file gives ' + what + ' in ' + file + ', but the definition says ' + used + ', which was used.'); }
      differs('f', t.f, uf.name, alike(t.kf, frequencyScale));
      differs('Z', t.z, uz.name, t.unit === uz.unit && alike(t.ka, zScale) && (polar || alike(t.kb, zScale)));
      if (polar) differs('the phase', t.phase, up.name, alike(t.kb, up.k));
      if (polar && ab.heads && isPhase(colName(c[2].head)) && colName(c[2].head).charAt(0) === '-')
        tell(doubts, 'The column of the phase is headed ' + quote(c[2].head) + ', but a definition cannot reverse a phase, so the sign of Zi is wrong. Read the file with File, Table with column headers.');
      if (!polar && ab.heads && isImag(colName(c[2].head)) && (colName(c[2].head).charAt(0) === '-') !== d.negate_zi)
        tell(doubts, 'The column of Zi is headed ' + quote(c[2].head) + ', but the definition reads it as ' + (d.negate_zi ? '-Zi' : 'Zi') + '. Check the sign.');
    }
    // headings that name another known quantity than the definition does (not those that name nothing known, such as Z1 or Re)
    function otherNames(H, columns) {
      var want = polar ? ['f', 'mod', 'phase'] : ['f', 'real', 'imag'];
      if (/^(a,b,c|x,y,z)$/i.test(H.map(function (x) { return U.split(x).name; }).join())) return;      // only letters: they say nothing
      if (H.some(function (x, j) { var s = says(x, j, H); return s !== '' && s !== want[j] && !(j === 1 && !polar && s === 'R'); }))
        tell(doubts, 'Columns ' + columns + ' were read as ' + (polar ? 'f, |Z| and the phase' : 'f, Zr and Zi') + ', as the definition says, but their headings are ' + quotes(H) + '. Check the numbers of the columns in the definition.');
    }
    blocks.forEach(function (block, idx) {
      var body = block.rows.slice(d.ignore_first);
      while (body.length && !body[body.length - 1].text.trim()) body.pop();
      var texts = body.map(function (r) { return r.text; }), sep = d.separator === 'auto' ? detectSeparator(texts) : d.separator;
      // auto and "," find the sign from the numbers; "," on a file with decimal points reads them, too
      var sign = d.decimal_separator === 'auto' ? decimalSign(texts, sep) : { dec: d.decimal_separator === '.' ? '.' : decimalSign(texts, sep).dec === ',' ? ',' : '', doubt: '' };
      // Quotes at the start of a field protect delimiters (splitQuoted); multiline quoted fields are intentionally unsupported.
      function fields(line) {
        if (sep === 'space') return line.trim().split(/\s+/);
        return splitter(sep)(line);
      }
      function value(s) {
        if (s == null || missing.indexOf(s.trim().toLowerCase()) >= 0) return NaN;
        return num(s, d.decimal_separator === ',' || sep !== 'comma', sign.dec);
      }
      function row(line) {
        var v = fields(line), f = value(v[d.column_freq - 1]) * frequencyScale,
          a = value(v[d.column_zr - 1]), b = value(v[d.column_zi - 1]), zr, zi;
        if (polar) {
          if (a < 0) return null;
          var phase = b * up.k;
          if (Math.abs(b) > most) most = Math.abs(b);
          zr = a * zScale * Math.cos(phase); zi = a * zScale * Math.sin(phase);
        } else { zr = a * zScale; zi = b * zScale * (d.negate_zi ? -1 : 1); }
        return f > 0 && isFinite(f) && isFinite(zr) && isFinite(zi) ? [f, zr, zi] : null;
      }
      var nl = d.ignore_last;
      if (nl > 0 && !(d.footer_policy === 'keepNumeric' && body.length >= nl && body.slice(-nl).every(function (r) { return row(r.text); }))) {
        body = body.slice(0, Math.max(0, body.length - nl));
      }
      var f = [], zr = [], zi = [];
      body.forEach(function (r) {
        if (!r.text.trim() || (d.comment_prefix && r.text.trim().indexOf(d.comment_prefix) === 0)) return;
        var values = row(r.text);
        if (values) {
          if (!f.length) { contradictions(r.line - 1, fields(r.text).length, sep, sign.dec); if (sign.doubt) tell(doubts, sign.doubt); }
          f.push(values[0]); zr.push(values[1]); zi.push(values[2]);
        } else {
          if (d.invalid_rows === 'error') throw new Error(base + ': invalid data at line ' + r.line + '.');
          skipped++; if (examples.length < 5) examples.push(r.line);
        }
      });
      if (f.length) out.push(mark(pack(d.mode === 'single' ? base : base + '_' + (block.label || idx), f, zr, zi), { unit: uz.unit, f: uf.name, z: uz.name, phase: polar ? up.name : '', ka: zScale, kb: zScale }, 'definition'));
    });
    if (!out.length) throw new Error(base + ': no valid data rows; check columns, separator, units and skipped lines.');
    out.skipped = skipped;
    var inDegrees = Math.abs(up.k * 180 / Math.PI - 1) < 1e-9;      // the phase of all rows does not fit the unit that the definition gives
    if (polar && inDegrees ? most > 0 && most < 1.7 : polar && up.k === 1 && most > 6.5) tell(doubts, 'The phase was read in ' + (inDegrees ? 'degrees, as the definition says, but never exceeds ' : 'radians, as the definition says, but reaches ') + most.toPrecision(3) +
      ', so it may be in ' + (inDegrees ? 'radians' : 'degrees') + '. If so, change the unit of the phase in the definition and read the file again.');
    if (skipped) doubts.unshift('Skipped ' + skipped + ' invalid row(s); first line numbers: ' + examples.join(', ') + '.');
    out.warnings = doubts;
    return out;
  }

  // Files written by Save data: "#dataset name" lines, and headings with Z in Ohm (Zr/Ohm) in every dataset.
  // Columns of sigma, of the model and of the mask are optional: found by heading, for each dataset.
  // A table above the first #dataset line (which was deleted, or stands above a table added by hand) is read as an ordinary one.
  function isSaveData(text) { var h = lines(String(text).slice(0, SCAN)).map(plain).join('\n'); return /^#dataset\s/m.test(h) && /^"?freq\/Hz"?[\t,; ].*\bZr(_calc)?\/Ohm/m.test(h); }
  function yappariExport(text, fileName, source) {
    var blocks = [], first = [], cur = first, out = [], skipped = 0, empty = [], doubts = [], base = baseName(fileName);      // first: the lines above the first #dataset line
    function add(got) { skipped += got.skipped || 0; tell(doubts, got.warnings); got.forEach(function (o) { out.push(o); }); }
    lines(text).map(plain).forEach(function (line) {
      if (/^#dataset\s+/.test(line)) { cur = [line]; blocks.push(cur); }
      else if (/^#drt\b/.test(line)) cur = null;
      else if (cur) cur.push(line);
    });
    if (!blocks.length) throw new Error(base + ': not a Save data file of Yappari JS, the #dataset lines are missing.');
    if (first.some(function (l) { return SAVED_HEAD.test(l); })) blocks.unshift(['#dataset ' + base + '_0'].concat(first));
    else if (first.filter(function (l) { return DIGIT.test(l.trim()) && numericFields(l, detectSeparator([l])).filter(isFinite).length > 2; }).length > 1) {
      try { add(tableRows(first.join('\n'), fileName, null, { plain: true })); }
      catch (e) { doubts.push('The numbers above the first line "#dataset" were left out: no headings above them name f, Zr and Zi.'); }
    }
    blocks.forEach(function (block) {
      var name = block[0].replace(/^#dataset\s+/, ''), h = block.findIndex(function (line) { return SAVED_HEAD.test(line); });
      if (h < 0) throw new Error(base + ': the line of column headings (freq/Hz ...) of the dataset ' + name + ' is missing.');
      var line = block[h], sep = line.indexOf('\t') >= 0 ? 'tab' : line.indexOf(';') >= 0 ? 'semicolon' : line.indexOf(',') >= 0 ? 'comma' : 'space';
      // a heading is its column and, for an impedance, the unit: Zr/Ohm is { column: 'Zr', unit: '/Ohm' }
      var heads = splitter(sep)(line).map(function (x) { var m = /^((?:sigma_)?Z[ri](?:_calc)?)(\/.*)?$/.exec(x.trim()); return m ? { column: m[1], unit: m[2] || '' } : { column: x, unit: '' }; });
      function has(a, b) { return [a, b].every(function (c) { return heads.some(function (x) { return x.column === c; }); }); }
      var measured = has('Zr', 'Zi'), model = has('Zr_calc', 'Zi_calc');
      var selected = source === 'auto' ? (measured ? 'measured' : 'model') : source;
      if (!(selected === 'measured' ? measured : model)) throw new Error(base + ': the dataset ' + name + ' has no ' + (selected === 'measured' ? 'measured values (columns Zr and Zi)' : 'values of the model (columns Zr_calc and Zi_calc)') + '.');
      if (!heads.every(function (x) { return !/^Z[ri]/.test(x.column) || x.unit === '/Ohm'; }))
        throw new Error(base + ': the headings of the dataset ' + name + ' do not give Z in Ohm (Zr/Ohm). Read the file with Table with column headers.');
      if (source === 'auto' && !measured) tell(doubts, 'The file holds no measured values of Zr and Zi, so the values of the model were read as data.');
      // Save data writes 9 digits; a spreadsheet that saves the file again writes those it shows: 1.23E+02
      var shown = block.slice(h + 1).filter(function (l) { return DIGIT.test(l.trim()); }).map(function (l) { return splitter(sep)(l).filter(function (x) { return /\de[-+]?\d/i.test(x); }); });
      if (shown.length > 2 && shown.every(function (r) { return r.length > 1 && r.every(function (x) { return /^\s*"?-?\d(?:[.,]\d{0,2})?e/i.test(x); }); }))
        tell(doubts, 'The numbers have only 3 digits: a spreadsheet seems to have saved this Save data file with the digits that it shows. Read the file as Yappari JS saved it, or show more decimals in the spreadsheet before you save it there.');
      block[h] = heads.map(function (x) {
        if (selected === 'model' && /^(sigma_)?Z[ri]$/.test(x.column)) return 'unused';
        if (/_calc$/.test(x.column)) return selected === 'model' ? x.column.replace('_calc', '') + x.unit : 'unused';
        return x.column + x.unit;
      }).join({ tab: '\t', comma: ',', semicolon: ';', space: ' ' }[sep]);
      // a dataset saved with no points (Delete points can empty one): a header without rows, left out with a note
      if (!block.slice(h + 1).some(function (l) { return DIGIT.test(l.trim()); })) { empty.push(name); return; }
      add(tableRows(block.join('\n'), fileName, null, { plain: true }));
    });
    if (!out.length) throw new Error(base + ': every dataset in the file is empty (no points).');
    if (empty.length) doubts.push(emptyNote(empty));
    out.skipped = skipped; out.warnings = doubts;
    return out;
  }

  function fromModernXML(t) {
    if (typeof DOMParser === 'undefined') throw new Error('Reading the new XML format requires a browser DOMParser.');
    var doc = new DOMParser().parseFromString(t, 'application/xml');
    if (doc.querySelector('parsererror') || doc.doctype) throw new Error('Invalid XML, or unsupported DOCTYPE.');
    var root = doc.documentElement;
    if (root.tagName !== 'impedanceFormat') throw new Error('Expected <impedanceFormat>.');
    function check(el, attrs, children) {
      Array.from(el.attributes).forEach(function (a) { if (attrs.indexOf(a.name) < 0) throw new Error('Unknown attribute ' + a.name + ' on ' + el.tagName); });
      Array.from(el.children).forEach(function (c) { if (children.indexOf(c.tagName) < 0) throw new Error('Unknown element <' + c.tagName + '>.'); });
    }
    function child(el, tag, attrs, children, required) {
      var found = Array.from(el.children).filter(function (c) { return c.tagName === tag; });
      if (found.length > 1 || (required && !found.length)) throw new Error('Expected one <' + tag + '>.');
      var node = found[0]; if (node) check(node, attrs, children || []); return node;
    }
    function attr(el, name, fallback) { return el && el.hasAttribute(name) ? el.getAttribute(name) : fallback; }
    check(root, ['version', 'reader', 'source'], ['description', 'detect', 'groupBy', 'table', 'datasets', 'columns', 'invalidRows']);
    var d = { format_version: attr(root, 'version', ''), reader: attr(root, 'reader', 'table'), data_source: attr(root, 'source', 'auto') };
    var desc = child(root, 'description', [], []); d.description = desc ? desc.textContent : '';
    var det = child(root, 'detect', ['priority'], ['fileName', 'contains', 'matches', 'excludes']);
    if (det) {
      var all = function (tag) { return Array.from(det.children).filter(function (c) { check(c, [], []); return c.tagName === tag; }).map(function (c) { return c.textContent; }); };
      d.detect = { priority: attr(det, 'priority', 0), file_names: all('fileName'), contains: all('contains'), matches: all('matches'), excludes: all('excludes') };
      if (!d.detect.file_names.length && !d.detect.contains.length && !d.detect.matches.length) throw new Error('<detect> needs a fileName, contains or matches rule.');
    }
    if (d.reader === 'columnHeaders') {
      var g = child(root, 'groupBy', ['heading', 'labelHeading', 'labelSuffix'], []);
      if (g) {
        if (!attr(g, 'heading', '').trim()) throw new Error('<groupBy> needs a heading.');
        d.group_column = attr(g, 'heading', ''); d.group_label = attr(g, 'labelHeading', ''); d.group_suffix = attr(g, 'labelSuffix', '');
      }
    }
    if (d.reader !== 'table') {
      if (Array.from(root.children).some(function (c) { return c.tagName !== 'description' && c.tagName !== 'detect' && !(c.tagName === 'groupBy' && d.reader === 'columnHeaders'); })) {
        throw new Error('Specialized definitions accept description and detect only (and groupBy for columnHeaders); their layout is fixed.');
      }
      if (d.reader !== 'yappariJS' && root.hasAttribute('source')) throw new Error('Source applies only to the Yappari JS reader.');
      return normalizeModern(d);
    }
    if (root.hasAttribute('source')) throw new Error('Source applies only to the Yappari JS reader.');
    if (root.querySelector('groupBy')) throw new Error('groupBy applies only to the columnHeaders reader.');
    var table = child(root, 'table', ['delimiter', 'decimalSeparator', 'commentPrefix', 'missingValues'], []);
    d.separator = attr(table, 'delimiter', 'tab'); d.decimal_separator = attr(table, 'decimalSeparator', 'auto');
    d.comment_prefix = attr(table, 'commentPrefix', ''); d.missing_values = attr(table, 'missingValues', MODERN_DEFAULTS.missing_values);
    var sets = child(root, 'datasets', ['mode'], ['header', 'label', 'endMarker', 'skipLines']);
    d.mode = attr(sets, 'mode', 'single');
    if (sets) {
      var h = child(sets, 'header', ['match'], []), label = child(sets, 'label', ['source', 'length'], []), end = child(sets, 'endMarker', [], []);
      var skip = child(sets, 'skipLines', ['afterHeader', 'beforeEnd', 'footerPolicy'], []);
      d.header = h ? h.textContent : ''; d.header_match = attr(h, 'match', 'contains');
      d.label_source = attr(label, 'source', 'afterHeader'); d.label_length = attr(label, 'length', 0);
      d.end_marker = end ? end.textContent : ''; d.ignore_first = attr(skip, 'afterHeader', 0);
      d.ignore_last = attr(skip, 'beforeEnd', 0); d.footer_policy = attr(skip, 'footerPolicy', 'keepNumeric');
    }
    var cols = child(root, 'columns', ['numbering', 'representation'], ['frequency', 'real', 'imaginary', 'magnitude', 'phase'], true);
    if (attr(cols, 'numbering', '1') !== '1') throw new Error('Columns must use numbering="1".');
    d.representation = attr(cols, 'representation', cols.querySelector('magnitude') ? 'polar' : 'cartesian');
    var polar = d.representation === 'polar';
    if (cols.querySelector(polar ? 'real, imaginary' : 'magnitude, phase')) throw new Error('Mixed Cartesian and polar columns.');
    var f = child(cols, 'frequency', ['column', 'unit'], [], true), a = child(cols, polar ? 'magnitude' : 'real', ['column', 'unit'], [], true);
    var b = child(cols, polar ? 'phase' : 'imaginary', polar ? ['column', 'unit'] : ['column', 'unit', 'sign'], [], true);
    d.column_freq = attr(f, 'column', ''); d.column_zr = attr(a, 'column', ''); d.column_zi = attr(b, 'column', '');
    d.frequency_unit = attr(f, 'unit', 'Hz'); d.impedance_unit = attr(a, 'unit', 'ohm');
    d.phase_unit = polar ? attr(b, 'unit', 'deg') : 'deg';
    if (!polar) {
      var ua = U.parse(d.impedance_unit), ub = U.parse(attr(b, 'unit', d.impedance_unit));             // Ohm and ohm are the same
      if (!ub || (ua && U.ascii(ua.name) !== U.ascii(ub.name))) throw new Error('Real and imaginary units must match.');
      var sign = attr(b, 'sign', 'Zi'); if (['Zi', '-Zi'].indexOf(sign) < 0) throw new Error('Imaginary sign must be Zi or -Zi.');
      d.negate_zi = sign === '-Zi';
    }
    var invalid = child(root, 'invalidRows', ['action'], []); d.invalid_rows = attr(invalid, 'action', 'skipAndReport');
    return normalizeModern(d);
  }

  function parseDefinition(text) {
    var t = String(text).replace(/^\uFEFF/, '').trim();
    if (!/<impedanceFormat[\s>]/.test(t)) throw new Error('Not a definition: expected XML with an <impedanceFormat> root.');
    return fromModernXML(t);
  }

  // ---------------------------------------------------------------- automatic choice (files dropped on the window)
  // Built-in recognisers, tried in order. A recognised file that cannot be read is an error: its columns are never guessed.
  // Save data stands first, as the name of a dataset may hold the mark of another format (<Segment1>).
  var BUILTIN = [
    { name: 'Yappari JS Save data', test: isSaveData, read: function (t, n) { return yappariExport(t, n, 'auto'); } },
    { name: 'VersaStudio .par', test: function (h) { return /<Segment\d*>/i.test(h); }, read: versa },
    { name: 'Gamry DTA', test: function (h) { return /^\s*ZCURVE\d*\s+TABLE\b/im.test(h); }, read: gamryDTA },
    { name: 'BioLogic MPT', test: function (h) { return /^\s*EC-Lab ASCII FILE\s*$/im.test(h.slice(0, 200)); }, read: biologicMPT },
    { name: 'ZView', test: looksZView, read: zview },
    { name: 'MFLI CSV (LabOne)', test: isMfliCsv, read: mfliCsv }
  ];
  function auto(text, fileName, sep) {
    refuse(text, fileName);
    var head = lines(String(text).slice(0, SCAN)).join('\n'), out;
    for (var i = 0; i < BUILTIN.length; i++) if (BUILTIN[i].test(head)) { out = BUILTIN[i].read(text, fileName); out.format = BUILTIN[i].name; return out; }
    try { out = headerTable(text, fileName); out.format = 'table with column headers'; }
    catch (e) {                                            // no usable column headings
      try { out = numericBlocks(text, fileName, sep); }
      catch (e2) {                                         // perhaps the separator chosen in the Settings is not that of this file
        if (!sep || sep === 'auto') throw e2;
        out = numericBlocks(text, fileName);
        tell(out.warnings, 'The column separator chosen in the Settings, ' + SEP_LABEL[sep] + ', does not fit this file, so ' + SEP_LABEL[detectSeparator(lines(text))] + ' was used.');
      }
      out.format = 'numeric columns f, Zr, Zi';
    }
    return out;
  }

  // File, Auto and dropped files. defs: [{ label, def }] (definitions with <detect> rules, e.g. the presets).
  // Matching definitions are tried by priority, then by number of rules; the built-in recognisers come last.
  // The result carries .format, the name of the layout used.
  function autoRead(text, fileName, defs, sep) {
    var cands = (defs || []).filter(function (c) { return detects(text, fileName, c.def); }).sort(function (a, b) {
      return b.def.detect.priority - a.def.detect.priority || ruleCount(b.def) - ruleCount(a.def);
    }), failed = [], out;
    refuse(text, fileName);
    for (var i = 0; i < cands.length; i++) {
      try {
        out = custom(text, fileName, cands[i].def);
        if (out.length) { out.format = cands[i].label; return out; }
      } catch (e) { failed.push(cands[i].label + ' (' + e.message + ')'); }
    }
    var base = baseName(fileName) + ': ';
    try { out = auto(text, fileName, sep); }
    catch (e) {
      var why = e.message.indexOf(base) === 0 ? e.message.slice(base.length) : e.message;
      if (failed.length === 1 && failed[0].indexOf(why) >= 0) failed = [];         // the definition and the built-in reader say the same
      throw new Error(base + 'the format was not recognised. ' + (failed.length ? 'Matching definitions failed: ' + failed.join('; ') + '. ' : '') + why.charAt(0).toUpperCase() + why.slice(1).replace(/([^.])$/, '$1.'));
    }
    if (failed.length) tell(out.warnings, 'Matching definitions failed: ' + failed.join('; ') + '. The file was read as ' + out.format + '.');
    return out;
  }

  // What the values themselves put in doubt, told after any reader: Zi that is 0 in every row is not the imaginary part of an impedance, and f that
  // is the same in every row is not the frequency of a spectrum. Several sweeps read as one dataset (one group of rows in the file, or a reader
  // that makes one dataset per file) are told as well, but not for a file of Save data, whose datasets are as they were in the program.
  function severalSweeps(f) {
    var n = f.length, seen = Object.create(null), distinct = 0, lo = Infinity, hi = 0, up = 0, k, s;
    for (k = 0; k < n; k++) {
      if (!seen[f[k]]) { seen[f[k]] = true; distinct++; }
      lo = Math.min(lo, f[k]); hi = Math.max(hi, f[k]);
      if (k) up += Math.sign(f[k] - f[k - 1]);
    }
    if (n < 5 || !(hi > lo)) return false;
    if (distinct <= 0.6 * n) return true;                    // most frequencies are there twice or more
    for (k = 2; k < n - 1; k++) {                            // f jumps back over half of its range and goes on in the same direction
      s = Math.log(f[k] / f[k - 1]);
      if (s * up < 0 && Math.abs(s) > 0.5 * Math.log(hi / lo) && (f[k - 1] - f[k - 2]) * up > 0 && (f[k + 1] - f[k]) * up > 0) return true;
    }
    return false;
  }
  // A file cut off in its last row (a copy that was stopped, a full disk): nothing ends this row, and it has fewer values than the one before, or its last number
  // stops before those above it (1.2 under 4.56E+02; decimals count only when zeros at the end are written). This number may be only the start of the
  // one measured, so it is taken out. { text, note }, null for a complete file. Not for LabOne, whose lines have any length (see mfliCsv).
  // Rows may begin with a text (the name of a sample): then the last line is one of them when its fields are of the same kind, number or text.
  function cutOff(text) {
    var s = String(text), tail = s.slice(-20000), L = tail.split(/[\r\n]+/), last = L.pop(), above = [], CH = { tab: '\t', semicolon: ';', comma: ',' }, sep, split;
    if (!last.trim() || isMfliCsv(s)) return null;
    if (tail.length < s.length) L.shift();                   // it may be a part of a line
    var prev = L.length ? L[L.length - 1] : '', digits = DIGIT.test(last.trim()) && DIGIT.test(prev.trim());
    function count(l) { return split(l).filter(function (x) { return NUMBER_LIKE.test(x); }).length; }
    function fits(name) {                                    // the lines above that are rows, when this separator splits them
      var out = [];
      sep = name; split = splitter(sep);
      for (var k = L.length - 1, m = split(prev).length; k >= 0 && (digits ? DIGIT.test(L[k].trim()) : count(L[k]) > 2 && split(L[k]).length === m); k--) out.push(L[k]);
      return out;
    }
    function alike(v, a) {                                   // all fields but the last one, which may have been cut
      return v.length > 1 && v.slice(0, -1).every(function (x, k) { return MISSING.test(x) || MISSING.test(a[k] || '') || NUMBER_LIKE.test(x) === NUMBER_LIKE.test(a[k]); });
    }
    if (digits) {
      above = fits('space'); sep = detectSeparator(above);
      if (sep !== 'space' && above[0].indexOf(CH[sep]) < 0) sep = ['tab', 'semicolon', 'comma'].filter(function (c) { return above[0].indexOf(CH[c]) >= 0; })[0] || 'space';
      split = splitter(sep);
      digits = isFinite(num(split(last).filter(function (x) { return x.trim(); })[0], sep !== 'comma', ''));
    }
    if (!digits) {                                           // the separator that finds the most numbers in the row above
      sep = ['tab', 'semicolon', 'comma', 'space'].reduce(function (a, b) { split = splitter(a); var n1 = count(prev); split = splitter(b); return count(prev) > n1 ? b : a; });
      above = fits(sep);
      if (!above.length || !alike(split(last), split(prev))) return null;
    }
    var ch = CH[sep], v = split(last), a0 = split(above[0]), n = a0.length, end = v[v.length - 1].trim();
    if (!/^[-+]?\d*[.,]?\d*(?:e[-+]?\d*)?$/i.test(end)) return null;
    function form(x) { var m = /[.,][^.,]*$/.exec(x.trim()); return m ? m[0].replace(/\d/g, '0').replace(/e[-+]?/i, 'E+') : ''; }
    var ends = above.map(function (l) { return split(l)[n - 1] || ''; }), one = form(ends[0]), short = v.length < n || (!end && v.length === n && ends.every(function (x) { return x.trim(); }));
    // three rows above show the form of the last column; one is enough when every number of both rows has an exponent and as many decimals, as in Save data
    var strict = v.length === n && v.slice(0, -1).every(function (x, k) { return /\de/i.test(x) && form(x) === form(a0[k]); });
    if (!short && !(v.length === n && end && (ends.length > 2 || strict) && form(end) !== one && one.indexOf(form(end).replace(/E\+$/, 'E')) === 0 && ends.every(function (x) { return form(x) === one; }) &&
        (/E/.test(one) || ends.some(function (x) { return /0\s*$/.test(x); })))) return null;
    return { text: s.slice(0, s.length - (ch ? last.length - last.lastIndexOf(ch) - 1 : /\S*\s*$/.exec(last)[0].length)),
             note: 'The file seems to be cut off: nothing ends its last row, ' + quote(last) + ', and ' + (short ? 'it has fewer values than the row before' : 'its last number is shorter than those above it') +
               '.' + (end ? ' Its last number may not be complete, so it was not used.' : '') + ' Points may be missing.' };
  }
  function checked(read) {
    return function (text) {
      var cut = cutOff(text), args = Array.prototype.slice.call(arguments);
      if (cut) args[0] = cut.text;
      var out = read.apply(null, args);
      if (cut) tell(out.warnings, cut.note);
      function doubt(what, test, then) {
        var flat = out.filter(function (d) { return d.f.length > 2 && test(d); });
        if (flat.length) tell(out.warnings, what + ' in every row' + (out.length > 1 ? ' of ' + (flat.length === out.length ? 'every dataset' : listOf(flat.slice(0, 3).map(function (d) { return d.name; })) + (flat.length > 3 ? ' ...' : '')) : '') + ': ' + then);
      }
      doubt('Zi is 0', function (d) { return d.zi.every(function (v) { return v === 0; }); }, 'the columns may not hold an impedance. Check them in the file.');
      doubt('Zr is negative', function (d) { return d.zr.every(function (v) { return v < 0; }); }, 'the columns may stand in another order, such as Zr, Zi, f. Check them in the file.');
      doubt('The frequency is the same', function (d) { return d.f.every(function (v) { return v === d.f[0]; }); }, 'the column may not hold the frequency of each point. Check it in the file.');
      var many = out.filter(function (d) { return severalSweeps(d.f); });
      if (many.length && !SAVED_LINE.test(text)) tell(out.warnings, (many.length === 1 ? 'The dataset ' : 'The datasets ') + listOf(many.slice(0, 3).map(function (d) { return d.name; })) + (many.length > 3 ? ' ...' : '') +
        (many.length === 1 ? ' seems' : ' seem') + ' to hold several sweeps: the frequencies start again or come back. They were read as one dataset. If they are separate measurements, put each sweep in a file of its own and read those.');
      return out;
    };
  }

  return { gamryDTA: checked(gamryDTA), biologicMPT: checked(biologicMPT), threeColumns: checked(threeColumns), headerTable: checked(headerTable), mfliCsv: checked(mfliCsv), zview: checked(zview), versa: checked(versa),
           custom: checked(custom), numericBlocks: checked(numericBlocks), auto: checked(auto), autoRead: checked(autoRead), detects: detects, parseDefinition: parseDefinition,
           parseHeader: parseHeader, modernDefaults: MODERN_DEFAULTS, normalizeModern: normalizeModern,
           baseName: baseName, lines: lines, decode: decode };
})();
