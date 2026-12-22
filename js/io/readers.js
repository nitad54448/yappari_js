/*  File readers. Each returns an array of { name, f, zr, zi } (Float64Arrays; Zi as measured, i.e.
 *  negative for capacitive behaviour), with mask (Uint8Array) when a table marks masked points. Decimal commas are accepted whenever the field separator is not a comma.
 *  Definitions are native XML (<impedanceFormat>, versions 1-3) parsed with the browser DOMParser; numerical readers
 *  are DOM-free. writers.definitionXML writes XML version 3. autoRead picks a format from <detect> rules and built-ins.
 */
Y.readers = (function () {
  'use strict';
  var SEP_LABEL = { auto: 'auto', tab: 'TAB', space: 'space', comma: ',', semicolon: ';' };
  var SEPARATORS = ['space', 'comma', 'semicolon', 'tab'];            // order of the Yappari 5.1 enum

  // Text of a file from its bytes. UTF-16 ("Unicode text" of Excel or Notepad) when the file starts with its byte-order
  // mark FF FE or FE FF, or, without one, when every other byte of the start is 0 (plain text in UTF-16); UTF-8
  // otherwise (a UTF-8 byte-order mark is dropped).
  function decode(bytes) {
    var b = bytes, n = b.length, enc = 'utf-8';
    if (n >= 2 && b[0] === 0xff && b[1] === 0xfe) enc = 'utf-16le';
    else if (n >= 2 && b[0] === 0xfe && b[1] === 0xff) enc = 'utf-16be';
    else if (n >= 4) {
      var m = Math.min(n >> 1, 1000), z0 = 0, z1 = 0;
      for (var i = 0; i < m; i++) { if (!b[2 * i]) z0++; if (!b[2 * i + 1]) z1++; }
      if (z1 > 0.4 * m && !z0) enc = 'utf-16le'; else if (z0 > 0.4 * m && !z1) enc = 'utf-16be';
    }
    return new TextDecoder(enc).decode(b);
  }

  // \r\n, \r\r\n (MFLI ZView exports) and a lone \r all end a line
  function lines(text) { return String(text).replace(/\r+\n/g, '\n').replace(/\r/g, '\n').split('\n'); }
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
  function num(s, decComma) {
    if (s == null) return NaN;
    s = String(s).trim().replace(/^"|"$/g, '');
    if (!s) return NaN;
    if (decComma) s = deComma(s);
    // a comma inside a field of a comma-separated line (only possible within quotes, "1,000.5") groups thousands
    else if (s.indexOf(',') >= 0) s = /^[-+]?\d{1,3}(,\d{3})+(\.\d*)?([eE][-+]?\d+)?$/.test(s) ? s.replace(/,/g, '') : 'NaN';
    return Number(s);
  }

  // Fields between double quotes may hold the separator ("1,000" in a comma-separated file); "" is a quote.
  function splitQuoted(l, ch) {
    var out = [], cur = '', q = false;
    for (var i = 0; i < l.length; i++) {
      var c = l.charAt(i);
      // as in CSV, a quote opens a quoted field only at the start of a field; elsewhere it is a character of the
      // field (-Z" (Ohm), a double prime written as a quote)
      if (c === '"') {
        if (q && l.charAt(i + 1) === '"') { cur += '"'; i++; }
        else if (q) q = false;
        else if (!cur.trim()) { q = true; cur = ''; }
        else cur += c;
      }
      else if (c === ch && !q) { out.push(cur); cur = ''; }
      else cur += c;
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
  // Column headings: as splitter, but with spaces as the separator a unit in brackets stays with its heading
  // ("Freq (kHz) Z' (kOhm)" is two headings, not four), as does a unit after a slash ("Z' / Ohm").
  function headings(line, sep) {
    if (sep !== 'space') return splitter(sep)(line);
    var out = [], depth = 0;
    line.trim().split(/\s+/).forEach(function (t) {
      if (out.length && (depth > 0 || /^[(\[\/]/.test(t) || /\/$/.test(out[out.length - 1]))) out[out.length - 1] += ' ' + t;
      else out.push(t);
      depth = Math.max(0, depth + (t.match(/[(\[]/g) || []).length - (t.match(/[)\]]/g) || []).length);
    });
    return out;
  }

  // Empty fields are kept (as NaN) for tab, comma and semicolon, so a missing value cannot shift the
  // columns after it; only trailing empty fields are dropped. Runs of spaces are one separator.
  function numericFields(line, sep) {
    var fl = splitter(sep)(line);
    while (fl.length && !fl[fl.length - 1].trim()) fl.pop();
    return fl.map(function (x) { return num(x, sep !== 'comma'); });
  }
  // a line that looks like a data row (starts with a number, >= 3 fields) but lacks a usable f, Zr or Zi
  // (fields counted before trailing empty ones are dropped, so "2,20," counts)
  function incomplete(line, sep) { return /^[-+.]?\d/.test(line.trim()) && splitter(sep)(line).length >= 3; }
  function goodRow(v) { return v.length >= 3 && v[0] > 0 && isFinite(v[0]) && isFinite(v[1]) && isFinite(v[2]); }

  // the separator that gives >= 3 numeric fields on most data-like lines
  function detectSeparator(L) {
    var cands = ['tab', 'semicolon', 'comma', 'space'], score = [0, 0, 0, 0], seen = 0;
    for (var i = 0; i < L.length && seen < 40; i++) {
      var t = L[i].trim();
      if (!/^[-+.]?\d/.test(t)) continue;
      seen++;
      var hasTab = L[i].indexOf('\t') >= 0;
      cands.forEach(function (c, j) {
        if (c === 'space' && hasTab) return;                // whitespace splitting would merge empty tab fields
        var v = numericFields(L[i], c);
        if (v.length >= 3 && isFinite(v[0]) && isFinite(v[1]) && isFinite(v[2])) score[j]++;
      });
    }
    var best = 0;
    for (var j = 1; j < 4; j++) if (score[j] > score[best]) best = j;
    return cands[best];
  }

  // sr, si: standard deviations of Zr and Zi (NaN where unknown), kept when at least one is given
  function pack(name, f, zr, zi, sr, si) {
    var o = { name: name, f: Float64Array.from(f), zr: Float64Array.from(zr), zi: Float64Array.from(zi) };
    if (sr && si && (sr.some(function (v) { return v > 0; }) || si.some(function (v) { return v > 0; }))) { o.sr = Float64Array.from(sr); o.si = Float64Array.from(si); }
    return o;
  }

  // the ZPLOT header line ("ZPLOT2 ASCII", "ZPLOTW Data File: ...") or the end of the comments, each on a line of its
  // own, in quotes or not (a spreadsheet may add empty fields after it): the word zplot elsewhere (a comment, a folder
  // name) does not make a table a ZView file. The same pattern is in config/definitions/MFLI_ZView.xml.
  var ZVIEW_RX = /^[ \t]*"?[ \t]*ZPLOT(?:\d*[ \t]+ASCII|W[ \t]+Data[ \t]+File)\b|^[ \t]*"?[ \t]*End Comments[ \t]*"?[ \t,;]*$/im;
  function looksZView(text) { return ZVIEW_RX.test(String(text).slice(0, SCAN)); }

  // ---------------------------------------------------------------- 3 columns: f, Zr, Zi (one dataset per file)
  function threeColumns(text, fileName, sep) {
    if (looksZView(text)) return zview(text, fileName);   // ZView layout: f, then Z' and Z'' in columns 5 and 6
    var L = lines(text), s = (!sep || sep === 'auto') ? detectSeparator(L) : sep, f = [], zr = [], zi = [], skipped = 0;
    L.forEach(function (line) {
      if (!line.trim()) return;
      var v = numericFields(line, s);
      if (goodRow(v)) { f.push(v[0]); zr.push(v[1]); zi.push(v[2]); }
      else if (incomplete(line, s)) skipped++;
    });
    if (!f.length) throw new Error(baseName(fileName) + ': no rows with three numbers (separator ' + SEP_LABEL[s] + ')');
    var out = [pack(baseName(fileName), f, zr, zi)];
    out.skipped = skipped;
    return out;
  }

  // ---------------------------------------------------------------- tables with a column header
  // a column heading reduced for matching: lower case, no quotes or spaces; typographic minus signs and dashes
  // (−, –) become -, primes (′, ″, ’) become ' and '', so "−Z″" and "-Z''" are the same heading
  // Z" with an ASCII double quote as the double prime is Z'' too (mapped before quotes around a heading are removed)
  function colName(c) {
    return String(c).trim().toLowerCase().replace(/^(-?\s*z)"/, "$1''").replace(/^"|"$/g, '').replace(/\s+/g, '')
      .replace(/[\u2010-\u2014\u2212\ufe63\uff0d]/g, '-').replace(/\u2033/g, "''").replace(/[\u2032\u2019]/g, "'");
  }
  function isFreq(s) { return /freq/.test(s) || /^(f|omega|ω)($|[\/(\[_])/.test(s); }
  // an angular frequency (ω in rad/s), read as f = ω / 2π
  function isAngular(s) { return /angular|^(omega|ω)($|[\/(\[_])|rad\/s|rad\*?s\^?-1/.test(s); }
  function isImag(s) { return /imag/.test(s) || /^-?im\(?z/.test(s) || /^-?z''/.test(s) || /^-?z_?i($|[\/(\[_])/.test(s) || /^-?z_?im/.test(s); }
  function isReal(s) { return /real/.test(s) || /^re\(?z/.test(s) || /^z'($|[^'])/.test(s) || /^z_?r($|[\/(\[_])/.test(s) || /^z_?re/.test(s); }
  // modulus and phase of Z (|Z|, Zmod, mod(Z), absz ...; phase, Zphz, θ ...), used when there are no Zr and Zi columns
  function isMod(s) { return /^\|z\|/.test(s) || /^(z_?)?mod(ulus)?($|[\/(\[_])/.test(s) || /^(abs\(?z|z_?abs)/.test(s); }
  function isPhase(s) { return /^-?(phase|phz|z_?ph|theta|θ|φ|phi|arg)/.test(s) && !/\(y\)|admit/.test(s); }

  // Read units from the original heading: case folding would confuse M (mega) with m (milli).
  // K/k and spelling variants are accepted. null: the heading names no unit that is recognised.
  function headerUnit(heading, frequency) {
    var s = String(heading || '').trim().replace(/^"|"$/g, '').replace(/[µμ]/g, 'u').replace(/[ΩΩω]/g, 'ohm');
    // an impedance unit may carry an area or a length (kOhm cm2, kΩ·cm², kOhm*cm^2, Ω·cm): the prefix still counts
    var unit = frequency ? '(?:hertz|hz)' : '(?:ohms?(?:\\s*[·.*\\u22c5]?\\s*c?m(?:\\^?2|²)?)?)';
    var rx = new RegExp('(?:^|[/\\[(\\s_])((?:tera|giga|mega|kilo|milli|micro|nano|pico|[TGMKkmunp])?)\\s*' + unit + '\\s*[\\])]?$','i');
    var m = rx.exec(s);
    if (!m) return null;
    var p = m[1], words = { tera: 1e12, giga: 1e9, mega: 1e6, kilo: 1e3, milli: 1e-3, micro: 1e-6, nano: 1e-9, pico: 1e-12 };
    if (p.length > 1) return words[p.toLowerCase()] || 1;
    return ({ T: 1e12, t: 1e12, G: 1e9, g: 1e9, M: 1e6, K: 1e3, k: 1e3,
              m: 1e-3, u: 1e-6, U: 1e-6, n: 1e-9, N: 1e-9, p: 1e-12, P: 1e-12 })[p] || 1;
  }
  // Missing/unrecognised units deliberately mean Hz or ohms.
  function headerScale(heading, frequency) { return headerUnit(heading, frequency) || 1; }

  function isPercent(s) { return /%|percent|(^|[^a-z])pct([^a-z]|$)/i.test(s); }

  // the first standard deviation column of a part ('r', 'i', or 'a' for |Z|) among those found (h.sig)
  function sigmaCol(h, part) { return h.sig.filter(function (c) { return c.part === part; })[0]; }
  // The standard deviation columns to read: the first of each part; without any, that of |Z| for both parts
  // (as mfliCsv). Sets the columns (h.sr, h.si; -1: none) and their scales to ohms (h.ssr, h.ssi).
  function pickSigma(h) {
    var r = sigmaCol(h, 'r'), i = sigmaCol(h, 'i');
    if (!r && !i) r = i = sigmaCol(h, 'a');
    function scale(c) { return c ? c.scale * (c.half ? 0.5 : 1) : 1; }
    h.sr = r ? r.k : -1; h.ssr = scale(r); h.si = i ? i.k : -1; h.ssi = scale(i);
  }

  function parseHeader(line, compact) {
    if (!/[A-Za-z]/.test(line)) return null;
    var sep = line.indexOf('\t') >= 0 ? 'tab' : line.indexOf(';') >= 0 ? 'semicolon' : line.indexOf(',') >= 0 ? 'comma' : 'space';
    var rawCols = headings(line, sep);
    var nRaw = rawCols.length, keep = null;                  // compact: the fields kept, for the line of units
    if (compact) {
      keep = rawCols.map(function (_, k) { return k; }).filter(function (k) { return colName(rawCols[k]) !== ''; });
      rawCols = keep.map(function (k) { return rawCols[k]; });
    }
    var cols = rawCols.map(colName);
    var h = { sep: sep, n: cols.length, nRaw: nRaw, keep: keep, cf: -1, cr: -1, ci: -1, cc: -1, cm: -1, sr: -1, si: -1, sig: [], neg: false, cmod: -1, cph: -1 }, calc = [];
    cols.forEach(function (s, k) {
      if (s && /calc/.test(s)) calc.push(k);
      if (!s || /calc|fit|sim|pwr/.test(s)) return;
      // standard deviation columns: stddev, sigma, σ, std, "Std. Dev.", sd_re_ohm (SP2M), Zr_sd; u_z_re_ohm_k2 is an
      // expanded uncertainty with coverage factor 2, so σ is half of it; |Z| alone (abszstddev) serves both parts.
      // Not σ in ohms, so left out: a column in % and a "deviation" that is not said to be a standard deviation
      if (/deviation/.test(s) && !/std|standard|st\.?deviation/.test(s)) return;
      if (/std|standarddev|st\.?dev|sigma|^σ|^sd[_.\-]|[_.\-]sd($|[_.\-(\[\/])|^u_.*_k2$/.test(s)) {
        if (isPercent(s)) return;
        var half = /^u_.*_k2$/.test(s);
        if (/real|zr|z'(?!')|(^|[_.\-])re($|[_.\-(\[\/])|z_?re/.test(s)) h.sig.push({ part: 'r', k: k, half: half });
        else if (/imag|zi|z''|(^|[_.\-])im($|[_.\-(\[\/])|z_?im/.test(s)) h.sig.push({ part: 'i', k: k, half: half });
        else if (/abs|mod|\|z\|/.test(s)) h.sig.push({ part: 'a', k: k, half: false });
        return;
      }
      if (h.cc < 0 && s === 'chunk') { h.cc = k; return; }
      // 1 = masked point (masked, written by Save data); true = left out (left_out, SP2M Z-MFLI-HT4 points CSV)
      if (h.cm < 0 && /^(mask(ed)?|left_?out)$/.test(s)) { h.cm = k; return; }
      if (h.cf < 0 && isFreq(s)) { h.cf = k; return; }
      if (h.ci < 0 && isImag(s)) { h.ci = k; h.neg = s.charAt(0) === '-'; return; }
      if (h.cr < 0 && isReal(s)) { h.cr = k; return; }
      if (h.cmod < 0 && isMod(s)) { h.cmod = k; return; }
      if (h.cph < 0 && isPhase(s)) { h.cph = k; h.phNeg = s.charAt(0) === '-'; h.phRad = (/rad/.test(s) && !/deg|°/.test(s)) || s === 'phasez'; }   // LabOne phasez: radians
    });
    // no measured real and imaginary columns, but a modulus and a phase: Zr = |Z| cos θ, Zi = |Z| sin θ, θ in degrees
    // unless the heading says rad or is LabOne's phasez (tableRows converts them)
    if (h.cf >= 0 && (h.cr < 0 || h.ci < 0) && h.cmod >= 0 && h.cph >= 0) { h.cr = h.cmod; h.ci = h.cph; h.polar = true; h.neg = false; }
    // no measured real and imaginary columns: model columns (Save data with "Model Zr, Zi" only) are read instead
    else if (h.cf >= 0 && (h.cr < 0 || h.ci < 0) && calc.length) {
      var mr = -1, mi = -1;
      calc.forEach(function (k) {
        var s = cols[k].replace(/[_.\-]*calc\w*/, '');            // Zr_calc -> zr, Z''calc -> z''
        if (mi < 0 && isImag(s)) mi = k; else if (mr < 0 && isReal(s)) mr = k;
      });
      if (mr >= 0 && mi >= 0) { h.cr = mr; h.ci = mi; h.neg = cols[mi].charAt(0) === '-'; }
    }
    if (h.cf < 0 || h.cr < 0 || h.ci < 0) return null;
    h.sig.forEach(function (c) { c.unit = headerUnit(rawCols[c.k], false); c.scale = c.unit || 1; });
    pickSigma(h);
    h.sf = headerScale(rawCols[h.cf], true) / (isAngular(cols[h.cf]) ? 2 * Math.PI : 1);
    h.ur = headerUnit(rawCols[h.cr], false); h.ui = headerUnit(rawCols[h.ci], false);     // null: no unit in the heading
    h.sz = h.ur || 1;
    h.szi = h.polar ? 1 : h.ui || 1;
    h.maxCol = Math.max(h.cf, h.cr, h.ci, h.cc);
    return h;
  }

  // A line of units just under the headings ("Hz  kOhm  kOhm", "[Hz] [Ohm] [deg]"): one field per heading, none of
  // them a number. A unit replaces that of its heading; a field without one (empty, or a dash) leaves the heading's own
  // unit, except that a unit given for only one of Zr and Zi, or of their two σ columns, holds for both (see pair).
  // false when it is not such a line.
  function unitsLine(line, h) {
    var t = line.trim();
    if (!t || /^[-+.]?\d/.test(t) || /^#/.test(t)) return false;
    var u = splitter(h.sep)(line);
    // compact headings: a unit for every heading is read in order, since the line may be padded differently from the
    // headings even with as many fields; when some are missing, the units at the places of the headings
    if (h.keep) {
      var given = u.filter(function (x) { return x.trim() !== ''; });
      u = given.length !== h.n && u.length === h.nRaw ? h.keep.map(function (k) { return u[k]; }) : given;
    }
    if (u.length !== h.n || !u.every(function (x) { return x.trim().length <= 16 && !/^[-+.]?\d/.test(x.trim()); })) return false;
    var any = false;
    // field k names a unit: it is not empty, nor a placeholder such as -
    function named(k) { return /[a-zΩ\u2126]/i.test(u[k]); }
    // the scale of the unit in field k; own, the scale from the heading, when the field gives none
    function unit(k, freq, own) { if (!named(k)) return own; var x = u[k].trim(), sc = headerScale(x, freq); if (sc !== 1 || /^[\[(]?\s*(hz|hertz|ohms?|Ω|\u2126|rad\/s)/i.test(x)) any = true; return sc; }
    // The scales of the columns ka and kb, the two parts of one quantity, whose headings have the units a and b (null:
    // none). When the line gives a unit for only one of them, both take it: one part in kΩ and the other in Ω would
    // distort the spectrum with no message. Only headings that name two different units keep the parts apart.
    function pair(ka, a, kb, b) {
      var s = [unit(ka, false, a || 1), unit(kb, false, b || 1)], two = a !== null && b !== null && a !== b;
      if (!two && named(ka) !== named(kb)) s[0] = s[1] = named(ka) ? s[0] : s[1];
      return s;
    }
    var sf = unit(h.cf, true, h.sf) / (/rad\/s|rad\*?s\^?-1/i.test(u[h.cf]) ? 2 * Math.PI : 1);
    var z = h.polar ? [unit(h.cr, false, h.sz), 1] : pair(h.cr, h.ur, h.ci, h.ui);
    if (h.polar && /rad/i.test(u[h.ci])) { h.phRad = true; any = true; }
    if (h.polar && /deg|°/i.test(u[h.ci])) { h.phRad = false; any = true; }
    // units of the σ columns: % (not in ohms) or a unit of impedance; other, the σ of the other part next to a column
    function pct(c) { return !!c && isPercent(u[c.k]); }
    function other(c) {
      function of(part) { return h.sig.filter(function (q) { return q.part === part; }); }
      return c.part === 'a' ? null : of(c.part === 'r' ? 'i' : 'r')[of(c.part).indexOf(c)];
    }
    h.sig.forEach(function (c) { if (pct(c)) any = true; else unit(c.k, false, 1); });
    if (!any) return false;
    h.sf = sf; h.sz = z[0]; h.szi = z[1];
    // σ in % is left out, as in parseHeader, and so is the σ of the other part when nothing gives it a unit of its own
    h.sig = h.sig.filter(function (c) { return !pct(c) && !(pct(other(c)) && !named(c.k) && c.unit === null); });
    h.sig.forEach(function (c) { c.scale = unit(c.k, false, c.scale); });
    var r = sigmaCol(h, 'r'), i = sigmaCol(h, 'i'), s = r && i ? pair(r.k, r.unit, i.k, i.unit) : null;
    if (s) { r.scale = s[0]; i.scale = s[1]; }
    pickSigma(h);
    return true;
  }

  // the separator that splits a data line into as many fields as the header has columns
  // (some programs write a comma-separated title above tab-separated numbers). A split that leaves a tab or a
  // semicolon inside a number column is not the right one: "1000\t10,5\t5,25" under "Freq, Z', -Z''" also gives three
  // fields at its decimal commas. Only the number columns are looked at (a quoted text column may hold a semicolon).
  function dataSep(line, h) {
    var c = [h.sep, 'tab', 'semicolon', 'comma', 'space'], used = [h.cf, h.cr, h.ci, h.sr, h.si];
    for (var k = 0; k < c.length; k++) {
      if (c[k] === 'space' && line.indexOf('\t') >= 0) continue; // preserve missing tab fields
      var parts = splitter(c[k])(line);
      if (parts.length !== h.n) continue;
      if (used.some(function (q) { return q >= 0 && /[\t;]/.test(String(parts[q]).trim()); })) continue;
      return c[k];
    }
    return h.sep;
  }

  function nameLine(t) { var m = /^#\s*dataset\s*[:=]?\s*(.+)$/i.exec(t); return m ? m[1].trim() : null; }
  // a line that opens another section of a file written by Yappari JS ends the dataset above it
  function sectionLine(t) { return /^#\s*(dataset|normali[sz]ation|drt|summary)\b/i.test(t); }

  // Every header line (frequency + real + imaginary columns) starts a dataset that runs to the next header;
  // text lines in between are skipped. A "chunk" column (Zurich Instruments LabOne) splits sweeps into datasets.
  // A line "#dataset name" just above a header names the dataset (format written by Save data).
  // "#normalization area k=... A=... unit=..." written by Save data under "#dataset name"
  function normLine(t) {
    var m = /^#\s*normali[sz]ation\s+(factor|area|resist)\b(.*)$/i.exec(t);
    if (!m) return null;
    var o = { type: m[1].toLowerCase() };
    m[2].replace(/\b(k|A|L)\s*=\s*([-+0-9.eE]+)/g, function (_, key, v) { o[key] = parseFloat(v); });
    var pos = function (v) { return v > 0 && v < Infinity; };
    // an area needs A, a resistivity A and L (as Save data writes them); otherwise the line is not used
    return pos(o.k) && (o.type === 'factor' || pos(o.A)) && (o.type !== 'resist' || pos(o.L)) ? o : null;
  }
  function headerTable(text, fileName) { return isMfliCsv(text) ? mfliCsv(text, fileName) : tableRows(text, fileName); }
  // A label value for a dataset name: a number is shortened to 6 significant digits (1.5000000000000002 -> 1.5).
  function labelText(s) {
    var t = String(s == null ? '' : s).trim().replace(/^"|"$/g, '').trim(), v = t && Number(t);
    return t && isFinite(v) ? String(Number(v.toPrecision(6))) : t;
  }
  // groupHeading: rows with the same value in that column form one dataset (an empty value is a value too).
  // opts (definitions with <groupBy>): label, the heading whose value (first row of a dataset) names it
  // base_<value><suffix>, or base_<number> when that value is empty; strict, a missing group or label column is an
  // error instead of one dataset per table, and a single unlabelled dataset is named base.
  function tableRows(text, fileName, groupHeading, opts) {
    opts = opts || {};
    var L = lines(text), out = [], base = baseName(fileName), i = 0, pendingName = null, pendingSaved = false, pendingNorm = null, count = 0, skipped = 0, used = Object.create(null);
    while (i < L.length) {
      var nm = nameLine(L[i].trim());
      if (nm) { pendingName = nm; pendingSaved = /^#dataset\s/.test(L[i]); pendingNorm = null; i++; continue; }
      var nz = normLine(L[i].trim());
      if (nz) { pendingNorm = nz; i++; continue; }
      var h = parseHeader(L[i]);
      if (!h) { i++; continue; }
      var labelColumn = -1;
      if (groupHeading) {
        var groupCols = headings(L[i], h.sep).map(colName), groupColumn = groupCols.indexOf(groupHeading);
        if (groupColumn >= 0) { h.cc = groupColumn; h.maxCol = Math.max(h.maxCol, groupColumn); }
        else if (opts.strict) throw new Error(base + ': no column headed ' + groupHeading + ' to group the rows by.');
        if (opts.label) {
          labelColumn = groupCols.indexOf(opts.label);
          if (labelColumn < 0) throw new Error(base + ': no column headed ' + opts.label + ' to name the datasets by.');
        } else if (opts.strict) labelColumn = groupColumn;
        if (labelColumn >= 0) h.maxCol = Math.max(h.maxCol, labelColumn);
      }
      var j, sep = h.sep, first = true, under = '';           // under: the line just below the headings, perhaps units
      for (j = i + 1; j < L.length; j++) {
        var t0 = L[j].trim();
        if (first && t0) { first = false; under = L[j]; if (unitsLine(L[j], h)) continue; }
        if (/^[-+.]?\d/.test(t0)) {
          // Some three-column files pad only their headings with extra tabs.
          // Compact the HEADER only when the data row has exactly three fields;
          // never collapse empty numeric fields (a missing value must stay missing).
          var compact = parseHeader(L[i], true);
          if (h.sep === 'tab' && compact && compact.n === 3 && h.n > compact.n) {
            var candidate = dataSep(L[j], compact);
            if (splitter(candidate)(L[j]).length === compact.n) { h = compact; unitsLine(under, h); }
          }
          sep = dataSep(L[j], h); break;
        }
        if (sectionLine(t0) || parseHeader(L[j])) break;
      }
      // Without a column that groups the rows, a frequency already met in the current sweep (not just repeated
      // on the next row) starts another sweep: several sweeps written one after the other under one header. Not in a
      // block of Save data ("#dataset name" above a "freq/Hz" heading): that block is one dataset, which may repeat a
      // frequency (up and down). A similar line in another file ("# Dataset: sample A") only names the sweeps.
      var saved = pendingSaved && /^freq\/Hz(\s|,|;)/.test(L[i]);
      var split = splitter(sep), dc = sep !== 'comma', rows = [], sweep = 0, seenF = Object.create(null), prevF = NaN;
      for (j = i + 1; j < L.length; j++) {
        var t = L[j].trim();
        if (!t) continue;
        var fields = split(L[j]), ok = fields.length > h.maxCol, fv, rv, iv;
        if (ok) {
          fv = num(fields[h.cf], dc) * h.sf; rv = num(fields[h.cr], dc) * h.sz; iv = num(fields[h.ci], dc) * h.szi;
          if (h.polar) { var th = (h.phNeg ? -iv : iv) * (h.phRad ? 1 : Math.PI / 180); iv = rv * Math.sin(th); rv = rv * Math.cos(th); }
          ok = fv > 0 && isFinite(fv) && isFinite(rv) && isFinite(iv);
        }
        if (!ok && /^[-+.]?\d/.test(t) && fields.length >= 3) skipped++;
        if (ok) {
          if (h.cc < 0 && !saved) {
            if (seenF[fv] && fv !== prevF) { sweep++; seenF = Object.create(null); }
            seenF[fv] = true; prevF = fv;
          }
          rows.push([fv, rv, h.neg ? -iv : iv, h.cc >= 0 ? String(fields[h.cc]).trim() : (sweep ? '\u0001' + sweep : ''),
                     h.sr >= 0 && fields.length > h.sr ? num(fields[h.sr], dc) * h.ssr : NaN, h.si >= 0 && fields.length > h.si ? num(fields[h.si], dc) * h.ssi : NaN,
                     h.cm >= 0 && fields.length > h.cm && (num(fields[h.cm], dc) > 0 || /^\s*"?true"?\s*$/i.test(fields[h.cm])) ? 1 : 0,
                     labelColumn >= 0 ? labelText(fields[labelColumn]) : '']);
          continue;
        }
        if (sectionLine(t) || parseHeader(L[j])) break;
      }
      if (rows.length) {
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
          if (pendingNorm) o.norm = Object.assign({}, pendingNorm);          // the block's normalization, for each of its datasets
          if (g.some(function (r) { return r[6]; })) o.mask = Uint8Array.from(g, function (r) { return r[6]; });
          out.push(o);
          count++;
        });
      }
      pendingName = null; pendingSaved = false; pendingNorm = null;
      i = j;
    }
    if (!out.length) throw new Error(base + ': no column header with frequency, real and imaginary impedance found');
    // <groupBy> with an empty group and label column (a run without a sweep or bias): one dataset named after the file
    if (opts.strict && out.length === 1 && out[0].name === base + '_0') out[0].name = base;
    out.skipped = skipped;
    return out;
  }

  // Explicit vendor entries use heading-based text parsing, never positional fallback.
  function gamryDTA(text, fileName) {
    var src = String(text).replace(/^\uFEFF/, '');
    if (!/^\s*ZCURVE\d*\s+TABLE\b/im.test(src)) throw new Error(baseName(fileName) + ': no Gamry ZCURVE TABLE impedance section found.');
    var L = lines(src), out = [], skipped = 0;
    for (var i = 0; i < L.length; i++) {
      if (!/^\s*ZCURVE\d*\s+TABLE\b/i.test(L[i])) continue;
      var start = i + 1, end = start;
      while (end < L.length && !/^\s*\S+\s+TABLE\b/i.test(L[end])) end++;
      var spectra = tableRows(L.slice(start, end).join('\n'), fileName);
      skipped += spectra.skipped || 0; out = out.concat(spectra); i = end - 1;
    }
    if (!out.length) throw new Error(baseName(fileName) + ': no usable Gamry impedance data.');
    out.forEach(function (ds, k) { ds.name = baseName(fileName) + (out.length > 1 ? '_' + k : ''); });
    out.skipped = skipped; return out;
  }
  function biologicMPT(text, fileName) {
    var src = String(text).replace(/^\uFEFF/, ''), L = lines(src);
    if (!/^EC-Lab ASCII FILE\s*$/i.test((L[0] || '').trim())) throw new Error(baseName(fileName) + ': expected an EC-Lab ASCII .mpt export; binary .mpr files are not supported.');
    var count = /^Nb header lines\s*:\s*(\d+)\s*$/im.exec(src);
    if (count) {
      var n = Number(count[1]);
      if (n < 2 || n > L.length || !parseHeader(L[n - 1])) throw new Error(baseName(fileName) + ': invalid header-line count or missing impedance column headings.');
      src = L.slice(n - 1).join('\n');
    }
    return tableRows(src, fileName, 'cyclenumber');
  }

  // ---------------------------------------------------------------- Zurich Instruments MFLI / MFIA csv (LabOne)
  // Sweeper export with one line per field and sweep:  chunk;timestamp;size;fieldname;v1;v2;...  (';' or ',')
  // Each chunk is a dataset (name_0, name_1 ...); f from "frequency" (or "grid"), Z from "realz" and "imagz"
  // (or "absz" and "phasez", the phase in radians). Points still nan (sweep not finished) are skipped. A layout with one column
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
    var chunks = Object.create(null), order = [];
    for (var j = h + 1; j < L.length; j++) {
      var p = L[j].split(sep);
      if (p.length <= iF + 1) continue;
      var ch = p[iC].trim(), field = p[iF].trim().replace(/^"|"$/g, '').toLowerCase();
      if (!(ch in chunks)) { chunks[ch] = Object.create(null); order.push(ch); }
      var vals = p.slice(iF + 1), size = iS >= 0 ? parseInt(p[iS], 10) : NaN;
      if (size > 0) vals = vals.slice(0, size);
      chunks[ch][field] = vals.map(function (x) { return num(x, dc); });
    }
    var out = [];
    order.forEach(function (ch) {
      var c = chunks[ch], f = c.frequency || c.grid, zr = c.realz, zi = c.imagz;
      if (!f) return;
      if (!zr || !zi) {
        if (!c.absz || !c.phasez) return;
        var ph = c.phasez;                                      // LabOne writes the phase in radians
        zr = c.absz.map(function (a, k) { return a * Math.cos(ph[k]); });
        zi = c.absz.map(function (a, k) { return a * Math.sin(ph[k]); });
      }
      var sR = c.realzstddev || c.abszstddev, sI = c.imagzstddev || c.abszstddev, F = [], R = [], I = [], SR = [], SI = [];
      for (var k = 0; k < f.length; k++) if (f[k] > 0 && isFinite(f[k]) && isFinite(zr[k]) && isFinite(zi[k])) {
        F.push(f[k]); R.push(zr[k]); I.push(zi[k]); SR.push(sR ? sR[k] : NaN); SI.push(sI ? sI[k] : NaN);
      }
      if (F.length) out.push(pack(base + '_' + ch, F, R, I, SR, SI));
    });
    if (!out.length) {
      var fields = order.length ? Object.keys(chunks[order[0]]).join(', ') : 'none';
      throw new Error(base + ': no sweep with a frequency line and realz, imagz (or absz, phasez) lines. Lines found: ' + fields + '.');
    }
    return out;
  }

  // ---------------------------------------------------------------- numeric blocks (automatic reading)
  // Runs of rows with f, Zr, Zi in the first three columns, separated by text lines. Blank lines and lines
  // without letters that are not numbers ("...", "-----") do not end a run; a frequency already met in the run (not
  // just repeated on the next row) starts another one, as in tableRows. A run of a single row is dropped and counted
  // as skipped.
  function numericBlocks(text, fileName, sep) {
    var L = lines(text), s = (!sep || sep === 'auto') ? detectSeparator(L) : sep, blocks = [], cur = null, base = baseName(fileName);
    L.forEach(function (line) {
      var t = line.trim();
      if (!t) return;
      var v = numericFields(line, s);
      if (goodRow(v)) {
        if (cur && cur.seen[v[0]] && v[0] !== cur.f[cur.f.length - 1]) cur = null;
        if (!cur) { cur = { f: [], zr: [], zi: [], skipped: 0, seen: Object.create(null) }; blocks.push(cur); }
        cur.f.push(v[0]); cur.zr.push(v[1]); cur.zi.push(v[2]); cur.seen[v[0]] = true;
      } else if (cur && incomplete(line, s)) cur.skipped++;          // inside a run: the row is dropped, the run goes on
      else if (/[A-Za-z]/.test(t)) cur = null;
    });
    var good = blocks.filter(function (b) { return b.f.length >= 2; });
    if (!good.length) throw new Error(base + ': no rows with three numbers');
    var out = good.map(function (b, k) { return pack(good.length > 1 ? base + '_' + k : base, b.f, b.zr, b.zi); });
    out.skipped = blocks.reduce(function (a, b) { return a + b.skipped + (b.f.length < 2 ? b.f.length : 0); }, 0);
    return out;
  }

  // ---------------------------------------------------------------- ZView (.z) and MFLI ZView (.txt)
  // Each run of numeric lines is one dataset; with >= 6 columns the ZView layout is used
  // (Freq, Ampl, Bias, Time, Z', Z'' ...), otherwise f, Zr, Zi.
  function zview(text, fileName) {
    var blocks = [], cur = null, base = baseName(fileName), skipped = 0;
    lines(text).forEach(function (line) {
      var t = line.trim();
      if (!t) return;
      // Explicit delimiters preserve missing columns; only spaces may be collapsed.
      var sep = line.indexOf('\t') >= 0 ? 'tab' : line.indexOf(';') >= 0 ? 'semicolon' : line.indexOf(',') >= 0 ? 'comma' : 'space';
      var vals = numericFields(line, sep);
      var numeric = vals.length >= 3 && vals.every(function (v) { return isFinite(v); });
      if (!numeric && sep === 'comma' && /\s/.test(t)) {
        var sp = numericFields(line, 'space');
        if (sp.length >= 3 && sp.every(function (v) { return isFinite(v); })) { sep = 'space'; vals = sp; numeric = true; }
      }
      if (numeric) { if (!cur) { cur = []; blocks.push(cur); } cur.push(vals); }
      else if (incomplete(line, sep)) skipped++;     // a bad row must not split the sweep
      else cur = null;
    });
    var out = [];
    blocks.forEach(function (b) {
      var c = b.some(function (v) { return v.length >= 6; }) ? [0, 4, 5] : [0, 1, 2], f = [], zr = [], zi = [];
      b.forEach(function (v) {
        if (v[c[0]] > 0 && v.length > c[2]) { f.push(v[c[0]]); zr.push(v[c[1]]); zi.push(v[c[2]]); }
        else skipped++;
      });
      if (f.length >= 2) out.push(pack(blocks.length > 1 ? base + '_' + out.length : base, f, zr, zi));
    });
    if (!out.length) throw new Error(base + ': no numeric data block found');
    out.skipped = skipped;
    return out;
  }

  // ---------------------------------------------------------------- VersaStudio .par
  function versa(text, fileName) {
    var re = /<Segment(\d*)>([\s\S]*?)<\/Segment\1>/gi, m, out = [], base = baseName(fileName);
    while ((m = re.exec(text))) {
      var def = null, rows = [];
      lines(m[2]).forEach(function (line) {
        var t = line.trim();
        if (/^Definition\s*=/i.test(t)) {
          def = t.replace(/^Definition\s*=\s*/i, '').split(',').map(function (s) { return s.trim().toLowerCase().replace(/\s+/g, ''); });
        } else if (def && /^[-+.\d]/.test(t)) rows.push(t.split(',').map(function (x) { return num(x, false); }));
      });
      if (!def || !rows.length) continue;
      var find = function (rx) { for (var k = 0; k < def.length; k++) if (rx.test(def[k])) return k; return -1; };
      var cf = find(/freq/), cr = find(/^zreal|^z'$|^zre/), ci = find(/^zimag|^z''$|^zim/);
      var er = find(/^ereal/), ei = find(/^eimag/), ir = find(/^ireal/), ii = find(/^iimag/);
      if (cf < 0 || ((cr < 0 || ci < 0) && (er < 0 || ei < 0 || ir < 0 || ii < 0))) continue;
      var f = [], zr = [], zi = [];
      rows.forEach(function (v) {
        if (!(v[cf] > 0 && isFinite(v[cf]))) return;
        var a, b;
        if (cr >= 0 && ci >= 0) { a = v[cr]; b = v[ci]; }
        else {
          var d = v[ir] * v[ir] + v[ii] * v[ii];
          a = (v[er] * v[ir] + v[ei] * v[ii]) / d; b = (v[ei] * v[ir] - v[er] * v[ii]) / d;
        }
        if (isFinite(a) && isFinite(b)) { f.push(v[cf]); zr.push(a); zi.push(b); }
      });
      if (f.length) out.push(pack(base + '_' + out.length, f, zr, zi));
    }
    if (!out.length) throw new Error(base + ': no <Segment> with frequency and impedance columns found');
    if (out.length === 1) out[0].name = base;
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

  // Versioned, application-native definitions (XML versions 1 to 3; version 3 adds <detect> and more readers).
  var MODERN_DEFAULTS = {
    format_version: 3, reader: 'table', data_source: 'auto', description: '', mode: 'repeatedHeader', header: '', header_match: 'contains',
    label_source: 'afterHeader', label_length: 0, end_marker: '', ignore_first: 0, ignore_last: 0,
    footer_policy: 'keepNumeric', separator: 'tab', decimal_separator: 'auto', comment_prefix: '',
    missing_values: 'NA;NaN;N/A', representation: 'cartesian', column_freq: 1, column_zr: 2, column_zi: 3,
    frequency_unit: 'Hz', impedance_unit: 'ohm', phase_unit: 'deg', negate_zi: false, invalid_rows: 'skipAndReport', detect: null,
    group_column: '', group_label: '', group_suffix: ''          // columnHeaders reader only (<groupBy>)
  };
  var READERS = ['table'].concat(Object.keys(SPECIAL)), V3_READERS = ['gamryDTA', 'biologicMPT', 'versaPar', 'columnHeaders'];
  // <detect> rules (XML version 3): fileName globs (any may match), contains / matches (all must hold),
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
    if ([1, 2, 3].indexOf(Number(d.format_version)) < 0) throw new Error('Unsupported XML definition version: ' + d.format_version);
    d.format_version = Number(d.format_version);
    if (READERS.indexOf(d.reader) < 0) throw new Error('Unknown reader: ' + d.reader);
    if (['auto', 'measured', 'model'].indexOf(d.data_source) < 0) throw new Error('Unknown impedance source: ' + d.data_source);
    if (V3_READERS.indexOf(d.reader) >= 0 && d.format_version < 3) throw new Error('Reader ' + d.reader + ' requires XML version 3.');
    d.detect = normalizeDetect(d.detect);
    if (d.detect && d.format_version < 3) throw new Error('<detect> requires XML version 3.');
    ['group_column', 'group_label', 'group_suffix'].forEach(function (k) { d[k] = String(d[k] == null ? '' : d[k]).trim(); });
    if (d.reader !== 'table') {
      if (d.format_version < 2) throw new Error('Specialized readers require XML version 2 or later.');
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
      representation: ['cartesian', 'polar'], frequency_unit: ['Hz', 'kHz', 'MHz', 'rad/s'],
      impedance_unit: ['ohm', 'kohm', 'Mohm', 'mohm'], phase_unit: ['deg', 'rad'], invalid_rows: ['skipAndReport', 'error']
    };
    Object.keys(choices).forEach(function (k) {
      if (choices[k].indexOf(d[k]) < 0) throw new Error('Unsupported ' + k + ': ' + d[k]);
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
    var base = baseName(fileName), blocks = [], cur = null, skipped = 0, examples = [];
    var start = function (label) { cur = { label: label || '', rows: [] }; blocks.push(cur); };
    if (d.mode === 'single') start('');
    lines(text).forEach(function (line, n) {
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
      if (d.end_marker && line.indexOf(d.end_marker) >= 0) { cur = null; return; }
      if (d.mode === 'blankLines') {
        if (!line.trim()) { cur = null; return; }
        if (!cur) start('');
      }
      if (cur) cur.rows.push({ text: line, line: n + 1 });
    });
    if (!blocks.length) throw new Error(base + ': no dataset start found; check the header and matching rule.');
    var out = [], frequencyScale = { Hz: 1, kHz: 1e3, MHz: 1e6, 'rad/s': 1 / (2 * Math.PI) }[d.frequency_unit];
    var zScale = { ohm: 1, kohm: 1e3, Mohm: 1e6, mohm: 1e-3 }[d.impedance_unit];
    var missing = d.missing_values.split(';').map(function (x) { return x.trim().toLowerCase(); }).filter(Boolean);
    blocks.forEach(function (block, idx) {
      var body = block.rows.slice(d.ignore_first);
      while (body.length && !body[body.length - 1].text.trim()) body.pop();
      var sep = d.separator === 'auto' ? detectSeparator(body.map(function (r) { return r.text; })) : d.separator;
      // Quotes protect delimiters; multiline quoted fields are intentionally unsupported.
      function fields(line) {
        if (sep === 'space') return line.trim().split(/\s+/);
        var delimiter = { tab: '\t', comma: ',', semicolon: ';' }[sep], values = [], v = '', quoted = false;
        for (var i = 0; i < line.length; i++) {
          var c = line[i];
          if (c === '"') {
            if (quoted && line[i + 1] === '"') { v += '"'; i++; } else quoted = !quoted;
          } else if (c === delimiter && !quoted) { values.push(v); v = ''; } else v += c;
        }
        if (quoted) return [];
        values.push(v); return values;
      }
      function value(s) {
        if (s == null || !s.trim() || missing.indexOf(s.trim().toLowerCase()) >= 0) return NaN;
        s = s.trim();
        if (d.decimal_separator === ',' || (d.decimal_separator === 'auto' && sep !== 'comma')) s = deComma(s);
        return Number(s);
      }
      function row(line) {
        var v = fields(line), f = value(v[d.column_freq - 1]) * frequencyScale,
          a = value(v[d.column_zr - 1]), b = value(v[d.column_zi - 1]), zr, zi;
        if (d.representation === 'polar') {
          if (a < 0) return null;
          var phase = b * (d.phase_unit === 'deg' ? Math.PI / 180 : 1);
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
        if (values) { f.push(values[0]); zr.push(values[1]); zi.push(values[2]); }
        else {
          if (d.invalid_rows === 'error') throw new Error(base + ': invalid data at line ' + r.line + '.');
          skipped++; if (examples.length < 5) examples.push(r.line);
        }
      });
      if (f.length) out.push(pack(d.mode === 'single' ? base : base + '_' + (block.label || idx), f, zr, zi));
    });
    if (!out.length) throw new Error(base + ': no valid data rows; check columns, separator, units and skipped lines.');
    out.skipped = skipped;
    if (skipped) out.warning = base + ': skipped ' + skipped + ' invalid row(s); first line numbers: ' + examples.join(', ') + '.';
    return out;
  }

  // Save data has optional sigma, calculated and mask columns. Resolve by heading per dataset.
  function yappariExport(text, fileName, source) {
    var blocks = [], cur = null, out = [], skipped = 0, empty = [];
    lines(text).forEach(function (line) {
      if (/^#dataset\s+/.test(line)) { cur = [line]; blocks.push(cur); }
      else if (/^#drt\b/.test(line)) cur = null;
      else if (cur) cur.push(line);
    });
    if (!blocks.length) throw new Error('Not a Yappari JS Save data file: #dataset markers are missing.');
    blocks.forEach(function (block) {
      var h = block.findIndex(function (line) { return /^freq\/Hz(?:\s|,|;)/.test(line); });
      if (h < 0) throw new Error(block[0] + ': frequency/impedance column header is missing.');
      var line = block[h], sep = line.indexOf('\t') >= 0 ? 'tab' : line.indexOf(';') >= 0 ? 'semicolon' : line.indexOf(',') >= 0 ? 'comma' : 'space';
      var names = splitter(sep)(line), measured = names.indexOf('Zr') >= 0 && names.indexOf('Zi') >= 0,
        model = names.indexOf('Zr_calc') >= 0 && names.indexOf('Zi_calc') >= 0;
      var selected = source === 'auto' ? (measured ? 'measured' : 'model') : source;
      if (!(selected === 'measured' ? measured : model)) throw new Error(block[0] + ': requested ' + selected + ' Zr/Zi columns are missing.');
      names = names.map(function (name) {
        if (selected === 'model') {
          if (name === 'Zr_calc') return 'Zr'; if (name === 'Zi_calc') return 'Zi';
          if (['Zr', 'Zi', 'sigma_Zr', 'sigma_Zi'].indexOf(name) >= 0) return 'unused';
        } else if (name === 'Zr_calc' || name === 'Zi_calc') return 'unused';
        return name;
      });
      block[h] = names.join({ tab: '\t', comma: ',', semicolon: ';', space: ' ' }[sep]);
      // a dataset saved with no points (Delete points can empty one): a header without rows, left out with a note
      if (!block.slice(h + 1).some(function (l) { return /^[-+.]?\d/.test(l.trim()); })) { empty.push(block[0].replace(/^#dataset\s+/, '')); return; }
      var got = tableRows(block.join('\n'), fileName);
      skipped += got.skipped || 0;
      out = out.concat(got);
    });
    if (!out.length) throw new Error(baseName(fileName) + ': every dataset in the file is empty (no points).');
    out.skipped = skipped;
    if (empty.length) out.warning = baseName(fileName) + ': left out ' + empty.length + ' dataset' + (empty.length === 1 ? '' : 's') +
      ' saved with no points (' + empty.slice(0, 5).join(', ') + (empty.length > 5 ? ', …' : '') + ').';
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
      if (attr(b, 'unit', d.impedance_unit) !== d.impedance_unit) throw new Error('Real and imaginary units must match.');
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
  // The line just above the first data row, when it looks like the column headings of the table: it names a
  // frequency and has as many columns as the data rows, or it names f, Zr and Zi (or |Z| and phase) but the table
  // reader could not use it. null otherwise.
  function headingsAbove(text) {
    var L = lines(String(text).slice(0, 20000)), prev = null;
    for (var i = 0; i < L.length; i++) {
      var t = L[i].trim();
      if (!t) continue;
      if (!/^[-+.]?\d/.test(t)) { if (/[A-Za-z]/.test(t)) prev = t; continue; }
      if (!prev) return null;
      var hs = prev.indexOf('\t') >= 0 ? 'tab' : prev.indexOf(';') >= 0 ? 'semicolon' : prev.indexOf(',') >= 0 ? 'comma' : 'space';
      var cols = headings(prev, hs).map(colName).filter(Boolean), nData = numericFields(L[i], detectSeparator([L[i]])).length;
      return cols.length >= 3 && cols.some(isFreq) && (cols.length === nData || parseHeader(prev)) ? prev : null;
    }
    return null;
  }

  // Built-in recognisers, tried in order. strict: a recognised file that fails to read is an error (no guessing).
  var BUILTIN = [
    { name: 'VersaStudio .par', strict: true, test: function (h) { return /<Segment\d*>/i.test(h); }, read: versa },
    { name: 'Gamry DTA', test: function (h) { return /^\s*ZCURVE\d*\s+TABLE\b/im.test(h); }, read: gamryDTA },
    { name: 'BioLogic MPT', test: function (h) { return /^\s*EC-Lab ASCII FILE\s*$/im.test(h.slice(0, 200)); }, read: biologicMPT },
    { name: 'ZView', strict: true, test: looksZView, read: zview },
    { name: 'MFLI CSV (LabOne)', strict: true, test: isMfliCsv, read: mfliCsv },
    { name: 'Yappari JS Save data', test: function (h) { return /^#dataset\s/m.test(h) && /^freq\/Hz(\s|,|;)/m.test(h); },
      read: function (t, n) { return yappariExport(t, n, 'auto'); } }
  ];
  function auto(text, fileName, sep) {
    var head = lines(String(text).slice(0, SCAN)).join('\n'), out;
    for (var i = 0; i < BUILTIN.length; i++) {
      var b = BUILTIN[i];
      if (!b.test(head)) continue;
      if (b.strict) { out = b.read(text, fileName); out.format = b.name; return out; }
      try { out = b.read(text, fileName); out.format = b.name; return out; } catch (e) { /* fall through to the generic readers */ }
    }
    try { out = headerTable(text, fileName); out.format = 'table with column headers'; return out; } catch (e) { /* no usable column header */ }
    out = numericBlocks(text, fileName, sep); out.format = 'numeric columns f, Zr, Zi';
    var hl = headingsAbove(text);
    // columns read by position under headings that name other quantities (admittance, |Z| and phase in an unknown
    // form ...) would be wrong without a word: the caller shows this warning
    if (hl) out.warning = baseName(fileName) + ': the column headings "' + hl.slice(0, 60) + '" were not recognised, so columns 1, 2 and 3 ' +
      'were read as f, Zr and Zi. Check the plots; File, Table with column headers reads Zr and Zi, or |Z| and phase, by name.';
    return out;
  }

  // File, Auto and dropped files. defs: [{ label, def }] (definitions with <detect> rules, e.g. the presets).
  // Matching definitions are tried by priority, then by number of rules; the built-in recognisers come last.
  // The result carries .format, the name of the layout used.
  function autoRead(text, fileName, defs, sep) {
    var cands = (defs || []).filter(function (c) { return detects(text, fileName, c.def); }).sort(function (a, b) {
      return b.def.detect.priority - a.def.detect.priority || ruleCount(b.def) - ruleCount(a.def);
    }), failed = [], out;
    for (var i = 0; i < cands.length; i++) {
      try {
        out = custom(text, fileName, cands[i].def);
        if (out.length) { out.format = cands[i].label; return out; }
      } catch (e) { failed.push(cands[i].label + ' (' + e.message + ')'); }
    }
    try { out = auto(text, fileName, sep); }
    catch (e) { throw new Error(baseName(fileName) + ': format not recognised. ' + (failed.length ? 'Matching definitions failed: ' + failed.join('; ') + '. ' : '') + e.message); }
    if (failed.length) out.warning = (out.warning ? out.warning + ' ' : '') + baseName(fileName) + ': matching definition(s) failed, ' + failed.join('; ') + '; read as ' + out.format + '.';
    return out;
  }

  return { gamryDTA: gamryDTA, biologicMPT: biologicMPT, threeColumns: threeColumns, headerTable: headerTable, mfliCsv: mfliCsv, zview: zview, versa: versa, custom: custom,
           numericBlocks: numericBlocks, auto: auto, autoRead: autoRead, detects: detects, parseDefinition: parseDefinition, readerNames: READERS,
           detectSeparator: detectSeparator, parseHeader: parseHeader, colName: colName, modernDefaults: MODERN_DEFAULTS, normalizeModern: normalizeModern, separators: SEPARATORS,
           baseName: baseName, lines: lines, decode: decode };
})();
