/*  Units: reads the units named in data files (column headings, a line of units, definitions) and writes a unit in plain ASCII for
 *  the files of Yappari JS. Every reader asks this module, so all of them follow the rules below (help.html, "Units").
 *
 *  In the program f is in Hz, the phase in radians and Z in Ω. A file can give Z in one of three units, Y.units.Z:
 *    'Ω'       an impedance                                         in files: Ohm
 *    'Ω·cm²'   an impedance times an area (normalized to 1 cm²)     in files: Ohm.cm2
 *    'Ω·cm'    a resistivity                                        in files: Ohm.cm
 *  The last two become Ω before a dataset is made of them, with the area and the thickness that the user gives (Y.state.toOhm).
 *
 *  A unit is a base unit with an SI prefix or none:
 *    - Z: ohm, ohms, Ω or the word Omega, alone or times an area (cm², m², mm² ...) or a length (cm, m, mm ...) in any usual spelling:
 *      kOhm cm2, kΩ·cm², kOhm*cm^2, cm2 kΩ, Ohm qcm, Ohm.m; also V/A, V A-1, V cm2/A. Metres are converted to centimetres.
 *    - f: Hz or hertz; cps, cycles per second, 1/s, 1/ms; rad/s for an angular frequency, which is divided by 2π.
 *    - phase: deg, ° or rad.
 *    The words also in French, German, Italian, Spanish and Portuguese (ohmios, hercios, degrés, gradi, radianes), and Ом, Гц, рад/с.
 *  The case of a prefix counts: m is milli, M is mega (K is kilo too). A unit that is missing, or that cannot be read
 *  with certainty, is never guessed: the values count as Ω, Hz or degrees, and a text in `doubts` tells it.
 */
Y.units = (function () {
  'use strict';
  var Z = ['Ω', 'Ω·cm²', 'Ω·cm'];

  // ---------------------------------------------------------------- names in files
  // a unit in plain ASCII: kΩ·cm² is kOhm.cm2, Ω·s^−½ is Ohm.s^-0.5, F·s^(n−1) is F.s^(n-1)
  function ascii(u) {
    return String(u || '').replace(/Ω/g, 'Ohm').replace(/·/g, '.').replace(/½/g, '0.5').replace(/[−⁻]/g, '-').replace(/²/g, '2').replace(/¹/g, '1').replace(/μ/g, 'u');
  }

  // ---------------------------------------------------------------- reading a unit
  // One spelling for the characters that have several: superscripts, ohm and micro signs, minus signs, dots, primes;
  // also the escapes of Origin (\g(W) is Ω in the font Symbol, \+(2) a superscript), of LaTeX (\Omega, cm$^{2}$) and of HTML (&Omega;, &#937;), and the
  // units in Cyrillic letters (кОм·см², кГц, рад/с; with a capital О and Г, so that a word such as ном. is no unit).
  var SYMBOL = { W: 'Ω', w: 'ω', m: 'μ', q: 'θ', j: 'φ', f: 'φ', p: 'π' };
  var ENTITY = { Omega: 'Ω', ohm: 'Ω', omega: 'ω', micro: 'μ', mu: 'μ', deg: '°', sup2: '²', middot: '·', sdot: '·', prime: "'", Prime: "''", minus: '-', nbsp: ' ' };
  var CYRILLIC = { к: 'k', К: 'k', м: 'm', М: 'M', мк: 'μ', г: 'G', Г: 'G' }, CYR = 'а-яёА-ЯЁ';
  var CYR_UNIT = new RegExp('(^|[^' + CYR + '])(мк|[кКмМгГ])?(О[мМ]|Г[цЦ])(?![' + CYR + '])', 'g'), CYR_LENGTH = new RegExp('(Ohm[ ·.*×•∙⋅-]{0,3})([см]?)м(?![' + CYR + '])', 'g'), CYR_RADS = new RegExp('рад ?/ ?с(?![' + CYR + '])', 'g');
  function latin(s) {
    return !/[а-я]/i.test(s) ? s : s.replace(CYR_UNIT, function (_, a, p, u) { return a + (CYRILLIC[p] || '') + (u.charAt(0) === 'О' ? 'Ohm' : 'Hz'); })
      .replace(CYR_LENGTH, function (_, a, p) { return a + ({ с: 'c', м: 'm' }[p] || '') + 'm'; }).replace(CYR_RADS, 'rad/s');
  }
  // UTF-8 that was taken for the one-byte code of Windows and saved again, or read so (a file in UTF-8 with one byte of another code): â„¦ is Ω, Â² is ²
  var BYTES = '\u20ac\u0081\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u008d\u017d\u008f\u0090\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u009d\u017e\u0178';      // 80 to 9F
  var TWICE = new RegExp('[\u00c2-\u00ef][\u0080-\u00bf' + BYTES + ']+', 'g');
  function once(s) {
    return s.replace(TWICE, function (x) {
      var b = Uint8Array.from(x, function (c) { var k = BYTES.indexOf(c); return k < 0 ? c.charCodeAt(0) : 128 + k; });
      try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch (e) { return x; }
    });
  }
  function clean(s) {
    s = String(s == null ? '' : s);
    if (/^[\w.,:;()[\]\/|%'"=+ \t-]*$/.test(s)) return s.replace(/\s+/g, ' ').trim();      // it has none of the characters replaced below
    return latin(once(s)
      .replace(/&#(x[\da-f]{1,5}|\d{1,6});/gi, function (_, x) { return String.fromCodePoint((/^x/i.test(x) ? parseInt(x.slice(1), 16) : parseInt(x, 10)) || 32); })
      .replace(/&(\w+);/g, function (all, x) { return ENTITY[x] || all; })
      .replace(/\\g\(([^)]*)\)/gi, function (_, x) { return SYMBOL[x] || x; }).replace(/\\[+=\-bi]\(([^)]*)\)/gi, '$1')
      .replace(/\\(?:Omega|ohm)\b/g, 'Ω').replace(/\\mu\b/g, 'μ').replace(/\\(?:cdot|times)\b/g, '·')
      .replace(/\^\{([^{}]*)\}/g, '^$1').replace(/\$/g, '').replace(/[{}]/g, ' ')
      .replace(/[º˚]/g, '°').replace(/[´`‘’]/g, "'").replace(/[“”]/g, '"').replace(/(\d)([⁻⁺]?[⁰¹²³⁴-⁹])/g, '$1^$2')
      .normalize('NFKC'))
      .replace(/′/g, "'").replace(/[‐-―−]/g, '-').replace(/\*\*/g, '^').replace(/[⋅∙•∗×*⋆\u30fb]/g, '·')
      .replace(/\^\s*\(\s*([+-]?\d+)\s*\)/g, '^$1').replace(/\s+/g, ' ').trim();
  }

  // Prefixes. K, t, g, U and N stand for no other prefix here, so they are read as k, T, G, u and n.
  var PRE = { T: 1e12, t: 1e12, G: 1e9, g: 1e9, M: 1e6, k: 1e3, K: 1e3, m: 1e-3, 'μ': 1e-6, u: 1e-6, U: 1e-6, n: 1e-9, N: 1e-9, p: 1e-12 };
  var WORDS = { ter: 'T', gig: 'G', meg: 'M', kil: 'k', cen: 'c', mil: 'm', mic: 'μ', nan: 'n', pic: 'p' };
  // a pattern for words in any case, inside patterns where the case of the prefix counts
  function ci(w) { return w.replace(/[a-z]/g, function (c) { return '[' + c + c.toUpperCase() + ']'; }); }
  var P = '(' + ci('tera|giga|mega|meg|kilo|kil|milli|mili|micro|micr|nano|pico') + '|[TtGgMkKmμuUnNp])?\\s?';
  var OHM = '(?:' + ci('ohm(?:s|ios?)?') + '|Ω)', DOT = '[ ·._x-]*', LEN = '((?:[cC]|[mM](?=[mM])|[μund])?[mM](?: ?\\^? ?[+-]?\\d)?)', SEC = ci('s(?:ec(?:onds?)?)?');
  var VOLT = '(?:V|' + ci('volts?') + ')', AMP = '(?:A|' + ci('amp(?:ere)?s?') + ')', PER = '(?: ?/ ?| ' + ci('per') + ' )';
  var RAD = '(?:' + ci('rad(?:ian(?:ten|te|ti|t|en|es|os|o)?)?s?') + ')';
  // an area or a length between V and A, where the m of mA must not be taken for a metre: V cm2 mA^-1, but V mA^-1
  var MID = '([cmμ]?m ?\\^?2|cm|m(?=[ ·.]))';
  var RX = {
    z: new RegExp('^' + P + OHM + '(?:' + DOT + LEN + ')?$'), zr: new RegExp('^' + LEN + DOT + P + OHM + '$'),
    va: new RegExp('^' + P + VOLT + '\\s?/\\s?' + P + AMP + '$'),
    vaIn: new RegExp('\\(?' + P + VOLT + '\\s?/\\s?' + P + AMP + '(?![A-Za-z])\\)?'),
    // other ways to write V/A: V A^-1, V cm2 A^-1, V A^-1 cm2; V cm2/A; V/(A/cm2), V/(A cm^-2)
    va1: new RegExp('^(' + P + VOLT + ')' + DOT + '(?:' + MID + DOT + ')?(' + P + AMP + ') ?\\^? ?-1(?:' + DOT + LEN + ')?$'),
    va2: new RegExp('^(' + P + VOLT + ')' + DOT + MID + ' ?/ ?(' + P + AMP + ')$'),
    va3: new RegExp('^(' + P + VOLT + ') ?/ ?\\( ?(' + P + AMP + ')(?: ?/ ?([cmμ]?m ?\\^?2|[cm]?m)|' + DOT + '([cmμ]?m) ?\\^? ?-([12])) ?\\)$'),
    hz: new RegExp('^' + P + '(' + ci('hz|hert?z|hercios?') + ')$'), cps: new RegExp('^' + P + '(?:' + ci('cps|c/s|cycles?') + PER + SEC + ')$'),
    persec: new RegExp('^(?:1? ?/ ?([mμun])?' + SEC + '|([mμun])?' + SEC + ' ?\\^? ?-1)$'),
    w: new RegExp('^' + P + RAD + '(?:' + PER + SEC + '|' + DOT + SEC + ' ?\\^? ?-1)$'),
    deg: new RegExp('^([mk])?(?:' + ci('deg(?:ree?)?s?|grad(?:i|os?)?|graus?') + '|°)$'), rad: new RegExp('^([mk])?' + RAD + '$'),
    y: new RegExp('^(?:' + P + '(?:S|' + ci('siemens|mhos?') + ')(?:' + DOT + '/?' + DOT + LEN + ')?|1 ?/ ?\\(?' + P + OHM + '.*|' + P + OHM + ' ?\\^? ?-1.*)$'),
    volt: new RegExp('^' + P + '(?:(' + VOLT + ')|' + AMP + ')$'),
    other: /^(?:[TGMkKmμunpf]?(?:V|A|F|H|W|C|s|eV|Pa|T|J|Wh?)|%|percent|pct|pp[mb]|rel(?:ative|\.)?|fraction|dB\w*|min|h|hours?|K|°C|deg ?C|a\.? ?u\.?|arb\.? ?u(?:nits?|\.)?|sec(?:onds?)?|farads?|henr(?:y|ies)|watts?)(?:[ ·./]*c?m\^?-?2?)?$/
  };
  function prefix(p) { return p ? (p.length > 1 ? WORDS[p.slice(0, 3).toLowerCase()] : { K: 'k', t: 'T', g: 'G', u: 'μ', U: 'μ', N: 'n' }[p] || p) : ''; }
  function scale(p) { return p ? PRE[prefix(p)] : 1; }
  // centimetres in one unit of length: m, cm, mm, µm, nm, dm
  var CM = { '': 100, c: 1, C: 1, m: 0.1, M: 0.1, 'μ': 1e-4, u: 1e-4, n: 1e-7, d: 10 };

  // The unit written in a text, null when the text is not one that this module knows. q, the quantity: 'z' (impedance:
  // unit, one of Z; k, its factor to that unit; p, the factor of its prefix alone), 'f' (k: factor to Hz; perSecond: 1/s, which is rad/s for
  // an ω), 'w' (angular frequency, k: factor to rad/s), 'phase' (k: factor to radians), 'V' and 'A' (k: factor to volts, amperes), 'y'
  // (admittance) or 'other'.
  // name: the unit in the usual spelling; text: as written. anyCase: all its letters are capitals or small, so M and m may be meant otherwise.
  function parse(text) {
    var t = clean(text), u = t && t.length <= 40 ? unitOf(overAmperes(lengths(plain(omega(t))))) : null;
    if (u) u.text = t;
    return u;
  }
  // The word Omega for Ω: kOmega, Omega cm2. Alone it is a unit only where one stands (splitText, field), as it also names the angular frequency.
  function omega(t) {
    return t === 'Omega' || t.indexOf('Omega') < 0 ? t : t.replace(/(^|[^A-Za-z])([TGMkKmμun]|[kK]ilo|[mM]ega|[mM]ill?i|[mM]icro)?( ?)Omega(?![A-Za-z])/g, function (_, a, p, s) { return a + (p || '') + s + 'Ω'; });
  }
  // without accents: degrés is degres
  function plain(t) { return /[\u00c0-\u024f]/.test(t) ? t.normalize('NFD').replace(/[\u0300-\u036f]/g, '') : t; }
  // V A^-1, V cm2/A, V/(A/cm2) ... written as V/A and V/A cm2
  function overAmperes(t) {
    var m;
    if (!/v/i.test(t)) return t;
    if ((m = RX.va1.exec(t))) return m[3] && m[6] ? t : m[1] + '/' + m[4] + (m[3] || m[6] ? ' ' + (m[3] || m[6]) : '');
    if ((m = RX.va2.exec(t))) return m[1] + '/' + m[4] + ' ' + m[3];
    return (m = RX.va3.exec(t)) ? m[1] + '/' + m[3] + ' ' + (m[5] || m[6] + (m[7] === '2' ? '2' : '')) : t;
  }
  // lengths and areas written as words: ohm meter is ohm m, ohm square cm and ohm cm squared are ohm cm2 (but meter ohm is not m ohm, which is mΩ);
  // also cm carré, cm quadrato, cm cuadrado, and qcm and qm in German
  function lengths(t) {
    return /^met/i.test(t) || !/met(?:er|re|ro)|sq|q[cm]?m|carre|[qc]uadr/i.test(t) ? t : t.replace(/\b(centi|mill?i|micro)?met(?:er|re|ro)s?\b/gi, function (_, p) { return (p ? WORDS[p.slice(0, 3).toLowerCase()] : '') + 'm'; })
      .replace(/\bsq(?:uare|\.)? ?([cmμ]?m)\b/gi, '$12').replace(/([cmμ]?m) ?(?:squared|sq|carres?|quadrat[oi]?|[qc]uadrados?)\b/gi, '$12').replace(/\bq([cm]?m)\b/gi, '$12');
  }
  function unitOf(t) {
    var m, l, p, u;
    t = t.replace(/^([kKMGTμun]|[kK]ilo?|[mM]ega?|[gG]iga|[mM]ill?i|[mM]icro|m(?=.[hH][zZ]))[·.\-](?=[oO][hH][mM]|Ω|[hH][zZ])/, '$1');      // kilo-ohm, k·Ω, m-Hz
    if ((m = RX.z.exec(t))) { p = m[1]; l = m[2]; }
    else if ((m = RX.zr.exec(t))) { p = m[2]; l = m[1]; }
    if (m) {
      u = { q: 'z', unit: 'Ω', k: scale(p), p: scale(p), name: prefix(p) + 'Ω', anyCase: /^MOHM/.test(t) };
      if (!l) return u;
      var g = /^(.?)[mM] ?\^? ?([+-]?\d)?$/.exec(l), power = g[2] == null ? 1 : Number(g[2]), cm = CM[g[1]];
      if ((power !== 1 && power !== 2) || /^[mM][·._x\-]/.test(t)) return null;          // Ohm.cm-2 is not a unit of Z; m-ohm may be mΩ or Ω·m
      u.unit = Z[power === 2 ? 1 : 2]; u.k *= Math.pow(cm, power);
      u.name += '·' + (/[cCmM]/.test(g[1]) ? g[1].toLowerCase() : prefix(g[1])) + 'm' + (power === 2 ? '²' : '');
      return u;
    }
    if ((m = RX.va.exec(t))) return { q: 'z', unit: 'Ω', k: scale(m[1]) / scale(m[2]), p: scale(m[1]) / scale(m[2]), name: prefix(m[1]) + 'V/' + prefix(m[2]) + 'A', anyCase: false };
    // V/A times an area or a length (V/A cm2, (mV/mA).cm2, cm2 V/A): the same with Ω in the place of V/A
    if ((m = RX.vaIn.exec(t)) && (u = unitOf(t.slice(0, m.index) + 'Ohm' + t.slice(m.index + m[0].length))) && u.q === 'z') {
      var by = scale(m[1]) / scale(m[2]);
      u.k *= by; u.p *= by; u.name = u.name.replace('Ω', prefix(m[1]) + 'V/' + prefix(m[2]) + 'A'); u.anyCase = false;
      return u;
    }
    if ((m = RX.hz.exec(t))) return { q: 'f', k: scale(m[1]), name: prefix(m[1]) + 'Hz', anyCase: /^(mhz|MHZ|mhertz|MHERTZ)$/.test(t) };
    if ((m = RX.cps.exec(t))) return { q: 'f', k: scale(m[1]), name: prefix(m[1]) + 'Hz' };
    if ((m = RX.persec.exec(t))) { p = m[1] || m[2]; return { q: 'f', k: 1 / scale(p), name: '1/' + prefix(p) + 's', perSecond: true }; }
    if ((m = RX.w.exec(t))) return { q: 'w', k: scale(m[1]), name: prefix(m[1]) + 'rad/s' };
    if ((m = RX.deg.exec(t))) return { q: 'phase', k: scale(m[1]) * Math.PI / 180, name: m[1] ? m[1] + 'deg' : 'deg' };
    if ((m = RX.rad.exec(t))) return { q: 'phase', k: scale(m[1]), name: (m[1] || '') + 'rad' };
    if (RX.y.test(t)) return { q: 'y', name: t };
    if ((m = RX.volt.exec(t))) return { q: m[2] ? 'V' : 'A', k: scale(m[1]), name: t };
    if (RX.other.test(t)) return { q: 'other', name: t };
    return null;
  }

  // ---------------------------------------------------------------- the unit in a column heading
  // a unit that a text without brackets or a slash may end with: a letter such as V or s there can be part of a name
  function sure(u) { return !!u && /^(z|f|w|phase)$/.test(u.q); }
  // a power of ten beside a unit (10^3 Ohm, Ohm x 1e3, Zr/1000): which way it goes is not certain, so it is never used
  // It stands behind x, · or /, at the end, in brackets of its own (not Pt(100)), or behind a dot: Zr (Ohm) .10^3. 10-3 is 10⁻³ that lost its superscript.
  var FACTOR = '(?:10 ?\\^ ?[-+]?\\d+|10[-+](?:\\d|1[0-2])|1(?:\\.0+)?[eE][-+]?\\d+|10{2,}|0[.,]0*1)(?![\\w.])';
  var FACTOR_IN = new RegExp('(?:^|[^\\w.]|x)' + FACTOR), FACTOR_END = new RegExp(' ' + FACTOR + '$');
  var FACTOR_BY = new RegExp('[x·/] ?' + FACTOR + '|[(\\[] ?(?!100 ?[)\\]])' + FACTOR + ' ?[)\\]]|(?:^|[ )\\]])\\. ?10 ?\\^ ?[-+]?\\d+');
  // an area in brackets of its own, or behind those of the unit, by which Ω is divided, or one in inches or feet: Zr/Ohm (per cm2), Zr (Ohm) (in2)
  var PER_AREA = /^ ?(?:(?:\/|per ) ?(?:sq(?:uare|\.)? ?)?(?:[cmμ]?m|in(?:ch(?:es)?)?|f(?:oo|ee)?t)(?![a-z])|(?:sq(?:uare|\.)? ?)?(?:in|inch(?:es)?|f(?:oo|ee)?t)\^?2(?!\d)|sq(?:uare|\.)? ?(?:in|inch(?:es)?|f(?:oo|ee)?t)(?![a-z]))/i;
  var MORE = /^(?:in(?=\^?\d|$)|inch(?:es)?|f(?:oo|ee)?t|[mk]?g|mol|s(?:ec)?|K|F)(?:\^?-?\d)?(?![\w'])/;
  // the unit at the start of a text, with other words after it: "Ohm corrected", but not "Ohm per cm2", "Ohm in2", "Ohm g" or "Ohm x 10^3"
  function leading(t, test) {
    var w = t.trim().split(' '), n, u, rest;
    for (n = w.length; n > 0; n--) {
      u = parse(w.slice(0, n).join(' ').replace(/[.,;:]+$/, '')); rest = w.slice(n).join(' ');
      if (u && (!test || test(u))) return /(^|[^a-z])([cmμunk]?m|sq|square|per)(\^?\d)?($|[^a-z'])|\//i.test(rest) || MORE.test(rest) || FACTOR_IN.test(rest) ? null : u;
    }
    return null;
  }
  // A text between brackets, or after a slash, that seems to be a unit without being one that parse knows. Its words count as a whole and not after
  // a number: (degraded), (radial), (500 rpm) and (20 mm) are no units. ω is one only as a wrong Ω (kω, ω·cm²), as in a heading put in small letters.
  // Ω written by a program that has no such letter is ?, O, U+FFFD or ½ (which clean turns into 1⁄2). Written in a code of another country, it is one or two
  // letters of that code: k¦¸ (Chinese), kƒ¶ (Japanese), k¥Ø (Korean), kÙ (Greek), kê (DOS). They are told, not used: they could be another sign.
  var LOST = '(?:[?\ufffdO]|1\u20442)';
  var LIKE = new RegExp('ohm|her[tcz]|hz|(?:^|[^a-z\\d ] ?)(?:[mkμ]?(?:rad(?:ian)?s?|gradians?|gon|deg(?:ree)?s?)|cps|[rc]pm|[cm]m(?:\\^?-?\\d)?)(?![a-z\\d])|^1 ?/|[?\ufffd\u2044]|^[TGMkmμun]?W$|a\\. ?u|^- ?°', 'i');
  var ELSEWHERE = '[\\u0080-\\u00a6\\u00a8-\\u00af\\u00b1\\u00b4\\u00b6\\u00b8-\\u024f\\u0327\\u2010-\\u2122 ]{1,4}';
  var LIKE_OHM = new RegExp('Ω|[TGMkKmμun] ?ω|ω ?·? ?[cm]?m|^[TGMkKmμun] ?Omega|^Omega[ ·.^]|^[TGMkKmμun]? ?' + LOST + '(?:[ ·._x-]*c?m ?\\^? ?\\d?)?$|^[TGMkKmμun]?[^\\x00-\u024fθφωΩπ°]|^[TGMkKmμun]? ?' + ELSEWHERE + '(?:[ ·._x-]*c?m ?\\^? ?\\d?)?$');
  // a prefix alone, in brackets: Zr (k), Zr (MEG); not (m) and (M), which can stand for measured
  var PREFIX_ALONE = new RegExp('^\\s*(?:[kKμ]|' + ci('kilo|mega?|milli|micro') + ')\\s*$');
  function unitLike(t) { return LIKE.test(t) || LIKE_OHM.test(t); }
  // A heading: { name (without the unit), unit (parse, or null), odd (a text that seems to be a unit but cannot be read, or ''), factor (a power
  // of ten beside the unit, or '') }. The unit is looked for in brackets, after a slash, a comma or an equals sign, as the last words, after an
  // underscore (z_re_ohm_cm2), and written against the name (FreqHz), in this order. A unit of f, Z or a phase counts before any other text that is
  // a unit too: the A of "Z'/kOhm (A)" is the name of a sample. A long text is no heading (and would take long).
  // The readers ask for the same headings many times, so the results are remembered: they are shared, and nobody may change them.
  var known = new Map();
  function split(heading) {
    var h = String(heading), r = known.get(h);
    if (r) return r;
    if (known.size > 2000) known.clear();
    r = h.length > 200 ? { name: h, unit: null, odd: '', factor: '' } : splitText(h);
    if (r.unit) Object.freeze(r.unit);
    known.set(h, Object.freeze(r));
    return r;
  }
  function splitText(heading) {
    var t = clean(heading).replace(/^"(.*)"$/, '$1').replace(/<([^<>]*)>/g, '($1)').trim(), rx = /[(\[]([^()\[\]]*)[)\]]/g, m, groups = [], i, u, weak = null, odd = '', aside = '';      // aside: the brackets taken out of a heading
    function found(unit, name) { var x = FACTOR_BY.exec(name) || FACTOR_END.exec(name) || FACTOR_BY.exec(aside); return { name: name.replace(/[(\[\/]\s*$/, '').trim(), unit: unit, odd: '', factor: x ? x[0].trim() : '' }; }
    if (/^-? ?(z|impedance)?[ _.\-]?phz$/i.test(t)) return { name: t, unit: null, odd: '', factor: '' };      // the phase of Z, not picohertz
    if (sure(u = parse(t))) return found(u, '');              // a heading that is only a unit: Hz
    if (/Omega/.test(t) && !/freq|puls|angular|circular/i.test(t)) t = t.replace(/([(\[\/,:=] ?|\S )Omega(?=$|[)\]])/g, '$1Ω');      // Zr/Omega, but not Angular frequency (Omega)
    t = t.replace(/(ohms?|Ω) ?[(\[]([cmμ]?m ?\^?2|cm)[)\]]/i, '$1 $2');        // Zr/Ohm (cm2)
    t = t.replace(/(ohms?|Ω|hz)(?: ?[·†‡§]+|\^[a-ln-z]|[1-9])$/i, '$1');      // the sign of a footnote: Z'/kΩ*, Z'/kΩ¹
    // one pair of brackets in another: Z' (mV/(mA/cm2))
    if (/[)\]] ?[)\]]$/.test(t)) for (i = 0; i < t.length; i++) if (/[(\[]/.test(t.charAt(i)) && sure(u = parse(t.slice(i + 1, -1)))) return found(u, t.slice(0, i));
    while ((m = rx.exec(t))) groups.push(m);
    for (i = groups.length - 1; i >= 0; i--) {
      var before = t.slice(0, groups[i].index), after = t.slice(groups[i].index + groups[i][0].length);
      // the area or length may stand behind the brackets: Zr (kOhm) cm2, Zr (kOhm)(cm2)
      if ((m = /^[ ·._x\-]*[(\[]?([cmμ]?m ?\^?[-+]?\d?)[)\]]?$/.exec(after)) && (u = parse(groups[i][1] + ' ' + m[1]))) return found(u, before);
      u = parse(groups[i][1].replace(/^\s*(in |\/)\s*/i, '')) || leading(groups[i][1], sure);
      if (u && u.q === 'z' && PER_AREA.test(after.replace(/[()\[\]]/g, ' ').replace(/ +/g, ' '))) { odd = (/^ ?[\/p]/.test(after) ? groups[i][0] : groups[i][1]) + after; continue; }      // (Ohm)/cm2, (Ohm) (per cm2)
      if (sure(u)) return found(u, before + after);
      if (u) weak = weak || found(u, before + after);
      else if (unitLike(groups[i][1]) || PREFIX_ALONE.test(groups[i][1]) || (FACTOR_IN.test(groups[i][1]) && RAD_AT_END.test(groups[i][1]))) odd = odd || groups[i][1];
    }
    if (groups.some(function (g) { return PER_AREA.test(g[1]) && /[^(\[](?:ohms?|Ω) ?$/i.test(t.slice(0, g.index)); }) && (m = ODD_AT_END.exec(t))) return { name: t, unit: null, odd: m[1].trim(), factor: '' };
    var tries = [t, t.replace(rx, ' ').replace(/ +/g, ' ').trim()];
    for (var k = 0; k < tries.length; k++) {
      var s = tries[k];
      aside = k ? groups.map(function (g) { return g[0]; }).join(' ') : '';
      for (i = 1; i < s.length; i++) if (/[\/,;:=]/.test(s.charAt(i))) {
        u = leading(s.slice(i + 1).replace(/_/g, ' '));
        if (sure(u)) return found(u, s.slice(0, i));
        if (u && !weak) weak = found(u, s.slice(0, i));
      }
      for (i = 1; i < s.length; i++) if (s.charAt(i) === ' ') {
        u = parse(s.slice(i).replace(/^ (in|\/) /i, ' '));
        // a number in front of it: "Z' 1 kOhm" is the spectrum of a resistor or of sample 1, not values in kΩ; "Z'/103 Ohm" was /10³
        if (sure(u) && !FACTOR_BY.test(s.slice(0, i)) && (m = /(?:^|[ =:\/·]| x)(\d+(?:[.,]\d+)?)$/.exec(s.slice(0, i)))) return { name: s.slice(0, m.index).trim(), unit: null, odd: m[1] + s.slice(i), factor: '' };
        if (sure(u)) return found(u, s.slice(0, i));
      }
      // after an underscore, perhaps with other words behind it (z_re_kohm_avg); rad_s and rad_per_s are rad/s. Not behind a minus sign that belongs
      // to the unit (Z'' / -Ohm), nor behind a lone m: Zr/m-ohm may be mΩ or Ω·m
      for (i = 1; i < s.length; i++) if (/[_.\-]/.test(s.charAt(i)) && !/^[\/,;:= (\[]-\S/.test(s.slice(i - 1)) && !/[\/,;:= _]m$/.test(s.slice(0, i))) {
        u = leading(s.slice(i).replace(/^[_.\-]+|[_.\-]+$/g, '').replace(/_/g, ' ').replace(/^([kKmM]?rad(?:ians?)?) (?:per )?(s(?:ec)?)(?= |$)/i, '$1/$2'));
        if (sure(u)) return found(u, s.slice(0, i));
      }
      // written against the name. An m there is milli only after a name that is complete without it: Z'mOhm and freqmHz, but Zim Ohm.
      m = /^(.*?(?:['")|]|freq(?:uency)?|real|imag|z_?re|z_?im))(m(?:Hz|Ohms?|Ω).*)$/i.exec(s) || /^(.*?[A-Za-z'")|])([kKMGTuμ]?(?:Hz|Ohms?|Ω).*)$/.exec(s);
      // not after a lone letter: the k of "Z*kOhm" belongs to the unit
      if (m && !/(^|[^A-Za-z'"])[TGMkKmμunp]$/.test(m[1]) && sure(u = parse(m[2]))) return found(u, m[1]);
    }
    if (weak && !odd) return weak;
    if (!odd && ((m = LOST_AT_END.exec(t)) || (m = ODD_AT_END.exec(t)) || (m = RAD_AT_END.exec(t)))) odd = m[1];
    if (!odd && ((m = /\/([^\/]*)$/.exec(t)) || (m = /[,:= ] ?(-[^,:= ]*)$/.exec(t))) && unitLike(m[1].trim())) odd = m[1];             // f/rpm, as f (rpm); Phase, -deg
    m = odd ? null : FACTOR_BY.exec(t);                      // Zr/1000
    return { name: t, unit: null, odd: odd.trim(), factor: m ? m[0] : '' };
  }
  // a lost Ω after a slash or a comma (Z'/m?.cm2, Z'/kO), and any other text with ohm, Ω or Hz in it
  var LOST_AT_END = new RegExp('(?:[/,;:=]| in) ?((?:[TGMkKmμun] ?)?' + LOST + '(?:[ ·._x-]*[cmμ]?m ?\\^? ?\\d?)?)$');
  var ODD_AT_END = new RegExp('([^ /,;:(\\[_]*(?:' + ci('ohm') + '|Ω|[TGMkKmμun]ω|' + ci('her(?:tz|z|ci)|hz') + ').*)$');
  var RAD_AT_END = new RegExp('(?:^|[^a-zA-Z\\d])([mkμ]?' + RAD + '(?![a-zA-Z\\d]).*)$');

  // ---------------------------------------------------------------- the units of one table
  // a field of a line of units that names something: not empty, nor a placeholder such as - or #
  function named(field) { return /[a-zº\u0370-\u03ff\u0400-\u04ff°%\u2126\u3380-\u33df\ufffd?]/i.test(field == null ? '' : field); }
  function field(x) { return clean(x).replace(/^"(.*)"$/, '$1').replace(/^\s*[(\[<]\s*(.*?)\s*[)\]>]\s*$/, '$1').replace(/^(\/|in )\s*/i, '').replace(/([a-z]{2})\.$/i, '$1').replace(/^Omega$/, 'Ω'); }
  // Whether the fields of a line are units: short texts, no number among them, and at least one unit of f, Z or phase, or nothing but units (%  %).
  // more: units were found before this line, so it needs one of f, Z or phase (C  C are then the names of samples).
  // at: the places of f, Zr and Zi (or |Z| and phase), to tell the units from a title of as many words (Range: kOhm range): another word in one of
  // these places is accepted only when the two others hold units that fit (cycles per second  kOhm  kOhm).
  function isLine(fields, more, at) {
    if (!fields.every(function (x) { return x.trim().length <= 24 && !/^[-+.]?\d[\d.,]*(e[-+]?\d+)?$/i.test(x.trim()); })) return false;
    var u = fields.map(function (x) { return named(x) ? parse(field(x)) : null; }), given = u.filter(function (x, k) { return named(fields[k]); });
    if (!given.some(sure) && (more || !given.length || !given.every(Boolean))) return false;
    var fit = (at || []).filter(function (k, j) { return !!u[k] && (j ? u[k].q === 'z' || (j > 1 && u[k].q === 'phase') : u[k].q === 'f' || u[k].q === 'w'); });
    return fit.length > 1 || !(at || []).some(function (k) { return !u[k] && named(fields[k]) && !unitLike(field(fields[k])); });
  }
  // a text of the file in a message, without quotes of its own around it, cut after n characters (60)
  function quote(s, n) { var t = String(s).trim().replace(/^"([^"]*)"$/, '$1').trim(); n = n || 60; return '"' + (t.length > n ? t.slice(0, n).trim() + '...' : t) + '"'; }
  // the name of an angular frequency (omega, ω, angular or circular frequency, Kreisfrequenz, Winkelfrequenz,
  // pulsation, also in French, Spanish and Italian), but not ω/2π, which is f, nor 1/ω, √ω, ω² or log ω
  function isAngular(name) {
    var s = clean(name).toLowerCase();
    return /angular|angulaire|angolare|omega|ω|circular ?freq|kreisfreq|winkelfreq|ang\.?[ _]?freq|pulsa(?:tion|zion|ci)|^w$/.test(s) && !/\/ ?\(? ?2|^-?\(?(1 ?\/|√|sqrt|log|lg|ln)|(omega|ω|freq[a-z]*)\)?[\^²³]/.test(s);
  }
  function sameUnit(a, b) { return a.unit === b.unit && a.k === b.k; }

  // The unit that counts for one column { head, line }, without a word on doubts: that of the line of units, or else of the heading (null: none).
  // column: only a unit of the quantity q
  function unitOfColumn(col) { return (named(col.line) ? parse(field(col.line)) : null) || (col.head == null ? null : split(col.head).unit); }
  function column(col, q) {
    var u = named(col.line) ? parse(field(col.line)) : null;
    if (!u || u.q !== q) u = col.head == null ? null : split(col.head).unit;
    return u && u.q === q ? u : null;
  }
  // The factors that bring the columns of a table to the units of the program, and what was in doubt.
  //   c.f, c.a, c.b    the columns of f, Zr and Zi (or |Z| and phase, with c.polar): { head, line }, the heading and the field of the
  //                    line of units; both may be missing (columns read by their position)
  //   c.sa, c.sb       their standard deviations, if any (relative: said to be relative); c.rad: a phase without a unit is in radians (LabOne)
  //   c.sp             with c.polar, the standard deviation of the phase, if any
  // Result: kf, ka, kb (radians for a phase), ksa, ksb, ksp (null: leave this σ out), unit (of Z, one of Y.units.Z), doubts (sentences), and the units that the
  // file gives, '' when it gives none: f, z, phase (labOne: the phase names none and is in radians). unread: the doubts on units and factors that could not be used.
  // A unit in the line of units counts before the one of the heading. A unit given for only one of Zr and Zi, or of their σ, holds for
  // both, unless the headings name two different units: one part in kΩ and the other in Ω would distort the spectrum.
  function table(c) {
    var doubts = [], r = { doubts: doubts, unread: [], f: '', z: '', phase: '' };
    function unread(s) { doubts.push(s); r.unread.push(s); }
    function label(col, what) { return !col || col.head == null ? what : quote(String(col.label || col.head).replace(/\s+/g, ' ').replace(/^ ?"(.*)" ?$/, '$1')); }
    // one column: its unit in the line and in the heading, when they are of one of the quantities qs
    function read(col, qs, what) {
      var o = { label: label(col, what), name: '', head: null, line: null };
      if (!col) return o;
      var h = col.head == null ? null : split(col.head), l = named(col.line) ? field(col.line) : '', lu = l ? parse(l) : null;
      function right(u) { return !!u && qs.indexOf(u.q) >= 0; }
      function use(u, odd) {
        if (right(u)) {
          if (u.anyCase) doubts.push('The unit ' + quote(u.text) + ' of the column ' + o.label + ' was read as ' + u.name + ': m is milli and M is mega.');
          return u;
        }
        if (u || odd) unread('The unit ' + quote(u ? u.text : odd) + ' of the column ' + o.label + ' is not ' +
          (u ? 'a unit of ' + what : 'one that Yappari JS can read') + ', so it was not used.');
        return null;
      }
      o.name = h ? h.name : '';
      o.line = use(lu, unitLike(l) ? l : '');
      if (!o.line) o.head = h && use(h.unit, h.odd);
      else if (h && right(h.unit)) {
        o.head = h.unit;
        if (h.unit.k !== lu.k || h.unit.unit !== lu.unit || h.unit.q !== lu.q)
          doubts.push('The heading ' + o.label + ' gives ' + h.unit.name + ' and the line of units gives ' + lu.name + ': the line of units was used.');
      }
      if (h && h.factor) unread('The heading ' + o.label + ' seems to give a factor, ' + quote(h.factor) + ', which was not used.');
      return o;
    }
    // the units of the two parts of one quantity
    function pair(a, b) {
      var two = a.head && b.head && !sameUnit(a.head, b.head), x = a.line || a.head, y = b.line || b.head;
      // the line of units names one for only one of them, and the headings do not name two: it holds for both
      if (!two && !a.line !== !b.line) {
        var by = a.line ? a : b, other = a.line ? b : a;
        x = a.line; y = b.line;
        if (other.head) {
          if (!sameUnit(other.head, by.line)) doubts.push('The line of units gives ' + by.line.name + ' only for the column ' + by.label + ': it was used for the column ' + other.label + ' too, whose heading gives ' + other.head.name + '.');
          x = y = by.line;
        }
      }
      if (!x !== !y) {
        doubts.push('Only the column ' + (x ? a : b).label + ' names a unit, ' + (x || y).name + ': it was used for the column ' + (x ? b : a).label + ' too.');
        x = y = x || y;
      }
      return [x, y];
    }
    // frequency
    var f = read(c.f, ['f', 'w'], 'frequency'), fu = f.line || f.head, ang = isAngular(f.name);
    r.f = fu ? fu.name : '';
    r.kf = (fu ? fu.k : 1) / ((fu ? fu.q === 'w' || (fu.perSecond && ang) : ang) ? 2 * Math.PI : 1);
    if (fu && ang && fu.q === 'f' && !fu.perSecond) doubts.push('The column ' + f.label + ' is named as an angular frequency but is in ' + fu.name + ': it was read as a frequency.');
    if (!fu && ang) r.f = 'rad/s';
    // impedance
    var a = read(c.a, ['z'], 'impedance'), b = c.polar ? read(c.b, ['phase'], 'phase') : read(c.b, ['z'], 'impedance');
    var z = c.polar ? [a.line || a.head, null] : pair(a, b);
    if (c.polar) {
      var ph = b.line || b.head;
      r.phase = ph ? ph.name : c.rad ? 'rad' : ''; r.labOne = !ph && !!c.rad;
      r.kb = ph ? ph.k : c.rad ? 1 : Math.PI / 180;
      z[1] = z[0];
    }
    r.unit = z[0] ? z[0].unit : 'Ω';
    var ka = z[0] ? z[0].k : 1, kb = z[1] ? z[1].k : 1;
    r.z = z[0] ? z[0].name + (sameUnit(z[0], z[1]) ? '' : ' and ' + z[1].name) : '';
    if (z[0] && z[0].unit !== z[1].unit) {
      // the prefix of each part is used, not its area or length: kΩ·cm² beside mΩ is kΩ and mΩ
      var bare = z.map(function (u) { return u.name.split('·')[0]; });
      r.unit = 'Ω'; ka = z[0].p; kb = z[1].p; r.z = ka === 1 && kb === 1 ? '' : bare[0] === bare[1] ? bare[0] : bare.join(' and ');
      doubts.push('The columns ' + a.label + ' and ' + b.label + ' name units of two quantities, ' + z[0].name + ' and ' + z[1].name + ': Z was read as Ω.' +
        (r.z ? ' Their prefixes were used: Zr × ' + ka + ', Zi × ' + kb + '.' : ''));
    }
    r.ka = ka;
    if (!c.polar) r.kb = kb;
    // standard deviations: each in its own unit, in that of the other σ when it names none, and in the unit of Z when neither does. As for Zr
    // and Zi, one unit of Z in the line of units holds for both. Those in another unit (%, V, Ω beside Ω·cm²) are left out.
    if (c.sa || c.sb) {
      var S = [c.sa, c.sb].map(function (col) {
        var h = col && col.head != null ? split(col.head) : null, l = col && named(col.line) ? field(col.line) : '', u = l ? parse(l) : null, line = !!u || unitLike(l);
        if (!line) { u = h && h.unit; l = h ? h.odd : ''; }
        return { col: col, unit: u, line: line && !!u && u.q === 'z', head: h && h.unit, out: !!col && (!!col.relative || (u ? u.q !== 'z' || u.unit !== r.unit : !!l)) };
      });
      var one = S[0].col && S[1].col && S[0].line !== S[1].line && !(S[0].head && S[1].head && !sameUnit(S[0].head, S[1].head));
      var out = S.map(function (s, i) {
        var o = S[1 - i], x = one ? (s.line ? s : o) : s.unit || s.out || !o.col ? s : o;          // whose unit counts for this column
        if (!s.col) return null;
        if (x.out || s.col.relative) { s.left = true; return null; }
        return x.unit ? x.unit.k : i && !c.polar ? kb : ka;
      });
      var left = S.filter(function (s) { return s.left; });
      if (left.length) doubts.push('The standard deviations in the column' + (left.length > 1 ? 's ' : ' ') + left.map(function (s) { return label(s.col, 'σ'); }).join(' and ') +
        ' were left out: they are not given in the unit of Z, ' + r.unit + '.');
      r.ksa = out[0]; r.ksb = out[1];
      // only σ names a unit, or only Z does (not told for Ω, which is what a missing unit means)
      var said = S.filter(function (s) { return s.unit && s.unit.q === 'z' && !(s.unit.unit === 'Ω' && s.unit.k === 1); });
      if (!z[0] && said.length) doubts.push('The column ' + label(said[0].col, 'σ') + ' is in ' + said[0].unit.name + ', but the columns of Zr and Zi name no unit, so Z was read as Ω. If Z is in ' + said[0].unit.name +
        ' too, write this unit in the headings of Zr and Zi and read the file again.');
      if (z[0] && !left.length && !S.some(function (s) { return s.unit; }) && !(r.unit === 'Ω' && ka === 1 && kb === 1)) {
        var own = S.filter(function (s) { return s.col; }).map(function (s) { return label(s.col, 'σ'); });
        doubts.push('The standard deviations in the column' + (own.length > 1 ? 's ' : ' ') + own.join(' and ') + ' have no unit: they were read in that of Z, ' + z[0].name + (sameUnit(z[0], z[1]) ? '' : ' and ' + z[1].name) + '.');
      }
    }
    // the σ of the phase: in its own unit, or in that of the phase (not told for degrees, which is what a missing unit means)
    if (c.polar && c.sp) {
      var ps = split(c.sp.head == null ? '' : c.sp.head), pl = named(c.sp.line) ? field(c.sp.line) : '', pu = pl ? parse(pl) : null;
      if (!pu && !unitLike(pl)) { pu = ps.unit; pl = ps.odd; }
      r.ksp = c.sp.relative || (pu ? pu.q !== 'phase' : !!pl) ? null : pu ? pu.k : r.kb;
      if (r.ksp == null) doubts.push('The standard deviations in the column ' + label(c.sp, 'σ') + ' were left out: they are not given in degrees or radians.');
      else if (!pu && ph && ph.k !== Math.PI / 180) doubts.push('The standard deviations in the column ' + label(c.sp, 'σ') + ' have no unit: they were read in that of the phase, ' + ph.name + '.');
    }
    return r;
  }

  return { Z: Z, ascii: ascii, clean: clean, parse: parse, split: split, isLine: isLine, quote: quote, unitOf: unitOfColumn, column: column, table: table };
})();
