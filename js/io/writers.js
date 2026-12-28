/*  Writers: text builders are DOM-free; download() uses the browser.
 *  Every file names the units of what it holds, in ASCII (Y.units.ascii); Z is always in Ohm. Data export layout
 *  (read back by File, Auto and "Yappari JS Save data", units included):
 *    #dataset <name>
 *    #normalization factor k=<k>      (only when Z was multiplied by a correction factor)
 *    freq/Hz <sep> Zr/Ohm <sep> Zi/Ohm [<sep> sigma_Zr/Ohm <sep> sigma_Zi/Ohm] [<sep> Zr_calc/Ohm <sep> Zi_calc/Ohm] [<sep> masked]
 *    rows ...   (every point; masked ones have 1 in the masked column, which reading restores)
 *  The numbers of the columns are written with a decimal point or comma (decimalMark); "#" lines keep the point.
 */
Y.writers = (function () {
  'use strict';
  var SEP = { tab: '\t', comma: ',', semicolon: ';', space: ' ', auto: '\t' };

  // numbers of the text files: 9 significant digits, so data and parameters read back almost unchanged
  function e(v) { return (typeof v === 'number' && isFinite(v)) ? v.toExponential(8).toUpperCase() : 'NaN'; }
  // choice: the decimal setting ('local', 'point' or 'comma'). 'local' is what the browser's language writes.
  // A comma separator leaves no room for decimal commas, so it always gets points.
  function localDecimal() { return (1.5).toLocaleString().indexOf(',') >= 0 ? ',' : '.'; }
  function decimalMark(choice, sep) {
    if (sep === 'comma') return '.';
    return choice === 'comma' ? ',' : choice === 'point' ? '.' : localDecimal();
  }
  function numberText(mark) { return mark === ',' ? function (v) { return e(v).replace('.', ','); } : e; }
  function stamp(d) {
    d = d || new Date();
    function two(n) { return (n < 10 ? '0' : '') + n; }
    return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()) + ' ' + two(d.getHours()) + ':' + two(d.getMinutes()) + ':' + two(d.getSeconds());
  }
  function fileStamp() { return stamp().replace(/[-: ]/g, '').slice(0, 12); }

  // list: datasets; calcFor(ds) -> {re, im} at the data frequencies or null
  // opts: {sep, exp, calc, drt (with drtOf(ds): the results to write, else those kept with the datasets), dec (decimal mark, '.' or ',')}; standard deviations are written when a dataset has them
  // opts.contrib with partsFor(ds): after the other columns, partK_Zr, partK_Zi (at the freq/Hz of the row) for each part of the
  // series chain (#contributions line names them). Values below 1e-9 of the part's largest |Z| are written as 0.
  // The part columns match no heading the readers look for, so the file reads back as before.
  function cleanPart(p) {
    var m = 0, k;
    for (k = 0; k < p.re.length; k++) m = Math.max(m, Math.hypot(p.re[k], p.im[k]));
    var tiny = function (v) { return Math.abs(v) <= 1e-9 * m ? 0 : v; };
    return { label: p.label, re: Array.from(p.re, tiny), im: Array.from(p.im, tiny) };
  }
  // A line that ends with a name. A spreadsheet that saves the file as CSV adds empty fields behind such a line, which the reader takes off
  // (plain in readers.js); a name that itself ends with two or more separators goes in quotes, as a spreadsheet writes it, and stays whole.
  function nameLine(t) { return /(\t{2,}|,{2,}|;{2,})$/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; }
  function dataText(list, opts, calcFor, partsFor) {
    var s = SEP[opts.sep] || '\t', out = [], exp = opts.exp !== false, num = numberText(opts.dec);
    var anySig = exp && list.some(function (d) { return d.sr && d.si; });
    var anyMask = list.some(function (d) { return d.mask && d.mask.some(function (m) { return m; }); });
    list.forEach(function (ds) {
      var calc = opts.calc ? calcFor(ds) : null, sig = anySig && ds.sr && ds.si;
      out.push(nameLine('#dataset ' + ds.name));
      if (ds.read && ds.read.factor) out.push('#normalization factor k=' + e(ds.read.factor));
      var head = ['freq/Hz'];
      if (exp) head.push('Zr/Ohm', 'Zi/Ohm');
      // one token per column name, so a space-separated file reads back with the same columns
      if (anySig) head.push('sigma_Zr/Ohm', 'sigma_Zi/Ohm');
      if (calc) head.push('Zr_calc/Ohm', 'Zi_calc/Ohm');
      if (anyMask) head.push('masked');
      var parts = opts.contrib && partsFor ? partsFor(ds).map(cleanPart) : [];
      if (parts.length) out.push('#contributions ' + parts.map(function (p, j) { return 'part' + (j + 1) + '=' + p.label.replace(/\s+/g, ''); }).join(' '));
      parts.forEach(function (p, j) { head.push('part' + (j + 1) + '_Zr/Ohm', 'part' + (j + 1) + '_Zi/Ohm'); });
      out.push(head.join(s));
      for (var k = 0; k < ds.f.length; k++) {
        var row = [num(ds.f[k])];
        if (exp) row.push(num(ds.zr[k]), num(ds.zi[k]));
        if (anySig) row.push(sig ? num(ds.sr[k]) : 'NaN', sig ? num(ds.si[k]) : 'NaN');
        if (calc) row.push(num(calc.re[k]), num(calc.im[k]));
        if (anyMask) row.push(ds.mask && ds.mask[k] ? '1' : '0');
        parts.forEach(function (p) { row.push(num(p.re[k]), num(p.im[k])); });
        out.push(row.join(s));
      }
      out.push('');
      var r = !opts.drt ? null : opts.drtOf ? opts.drtOf(ds) : ds.drt;
      if (r) {
        out.push('#drt ' + ds.name + ': ' + r.method + (r.method === 'gold' ? ', ' + r.iterations + (r.iterations === 1 ? ' iteration' : ' iterations') : ', lambda ' + e(r.lambda)) +
                 ', data ' + r.source + ', Rinf ' + e(r.rinf) + ' Ohm, Rpol ' + e(r.rpol) + ' Ohm');
        out.push(['tau/s', 'f_tau/Hz', 'g(tau)', 'freq/Hz', 'drt_Zr/Ohm', 'drt_Zi/Ohm'].join(s));
        var nt = r.tau.length, nf = r.f.length;
        for (var j = 0; j < Math.max(nt, nf); j++) {
          out.push([j < nt ? num(r.tau[j]) : '', j < nt ? num(1 / (2 * Math.PI * r.tau[j])) : '', j < nt ? num(r.g[j]) : '',
                    j < nf ? num(r.f[j]) : '', j < nf ? num(r.zr[j]) : '', j < nf ? num(r.zi[j]) : ''].join(s));
        }
        out.push('');
      }
    });
    return out.join('\n');
  }

  // The name of a dataset as one field of a table: in quotes when it holds the separator or begins with a quote, as spreadsheets write it.
  // With spaces between the columns it becomes one word. A name that a spreadsheet would take for a formula (=, +, - or @ first, and no number) gets an
  // apostrophe before it: the program never reads these tables back. The blocks of Save data keep every name as it is.
  function nameField(name, s) {
    if (/^\s*[=+\-@]/.test(name) && !isFinite(Number(name))) name = "'" + name;
    return s === ' ' ? name.replace(/\s+/g, '_') : name.indexOf(s) >= 0 || name.charAt(0) === '"' ? '"' + name.replace(/"/g, '""') + '"' : name;
  }

  // the unit of χ² of these datasets, which depends on the weight of their fits
  function chiUnits(list) {
    var u = list.filter(Y.state.fitted).map(function (d) { return Y.state.chiUnit(d); }).filter(function (x, i, a) { return a.indexOf(x) === i; });
    function text(x) { return x ? 'in ' + (x === ' Ω' ? 'Ohm' : 'Ohm^2') : 'without a unit'; }
    return !u.length ? 'No dataset has a fit result.' : u.length === 1 ? 'With this weight they are ' + text(u[0]) + '.' :
      'They are ' + u.map(function (x) { return text(x) + ' for the fits with the weight ' + { ' Ω': '1/|Z|', ' Ω²': '1', '': '1/|Z|^2 or 1/sigma^2' }[x]; }).join(', ') + '.';
  }
  // how to convert the data, the parameters and their errors to Ohm.cm^2 or Ohm.cm (Y.state.conversions), in ASCII
  function conversionLines(names, list) {
    var c = Y.state.conversions(names, list);
    function plain(t) { return Y.units.ascii(t.replace('χ²', 'chi2_w, chi2_red').replace('σ', 'sigma').replace('R²', 'R^2').replace('misfit', 'misfit_rms').replace(/×/g, '*')); }
    return ['# To convert the data and the parameters from Ohm to Ohm.cm^2 (per area) or Ohm.cm (resistivity), with A = electrode area in cm^2 and L = thickness of the sample in cm:']
      .concat(c.rows.map(function (r) {
        return '#   ' + plain(r.names.join(', ')) + (r.weight ? ' of the fits with the weight ' + r.weight : '') + ':  ' + plain(r.area.how) + '  in ' + plain(r.area.unit) + ',  or  ' + plain(r.bulk.how) + '  in ' + plain(r.bulk.unit);
      }), '#   no change:  ' + c.same.map(plain).join(', '),
      '# Errors: SE% does not change when A and L are exact. When they have the relative errors uA% and uL%, SE% of a converted parameter is sqrt(SE%^2 + uA%^2) for Ohm.cm^2, and sqrt(SE%^2 + uA%^2 + uL%^2) for Ohm.cm.',
      '#   absolute error = value * SE% / 100, with the converted value');
  }

  // One line per dataset: name, misfit (rms of |Z - Z model| / |Z|), R^2 (coefficient of determination; not "R2", which can be a parameter),
  // chi2_w, chi2_red, then value and SE% of every parameter, and what the result must be read with (a curve far from the points, a fit that did not converge). When Z of a dataset was multiplied by a correction factor, the factors follow the names, as R, C ... include them.
  // info.units: the unit of each parameter, for the headings (R1/Ohm)
  // Above the table, lines that begin with # say what its columns are and how to convert them to Ohm.cm^2 or Ohm.cm.
  function paramsText(list, names, info) {
    var num = numberText(info.dec), units = info.units || {};
    var out = ['Yappari JS - parameters saved : ' + stamp(),
               '# circuit: ' + info.cdc,
               '# method: ' + info.method + '   weight: ' + info.weight + (info.iter ? '   iterations, tolerance: ' + info.iter : ''),
               '# misfit_rms: distance of the curve from the points, rms of |Z - Z model|/|Z|; 0.01 is 1 %',
               '# chi2_w: weighted sum of squares that the fit makes smallest; chi2_red: the same per degree of freedom. ' + chiUnits(list),
               '# SE%_x: standard error of the parameter x, in % of its value'].concat(conversionLines(names, list));
    function factor(ds) { return (ds.read && ds.read.factor) || 1; }
    var some = list.some(function (ds) { return factor(ds) !== 1; }), head = ['Dataset'].concat(some ? ['correction_factor'] : [], ['misfit_rms', 'R^2', 'chi2_w', 'chi2_red']);
    names.forEach(function (n) { var u = Y.units.ascii(units[n]); head.push(n + (u ? '/' + u : ''), 'SE%_' + n); });
    out.push(head.concat('note').join('\t'));
    list.forEach(function (ds) {
      var st = ds.stats, row = [nameField(ds.name, '\t')].concat(some ? [num(factor(ds))] : [], [st ? num(Y.state.misfit(ds)) : '', st ? num(st.r2) : '', st ? num(st.chi2w) : '', st ? num(st.chi2red) : '']);
      names.forEach(function (n) {
        row.push(num(ds.p[n]));
        var se = st && st.se ? st.se[n] : undefined;
        row.push(st ? (st.bound && st.bound[n] ? 'at limit' : (se != null && isFinite(se) ? num(se) : (ds.fit[n] ? 'NaN' : 'fixed'))) : '');
      });
      out.push(row.concat(Y.state.fitRemarks(ds).join('; ').replace(/\s+/g, ' ')).join('\t'));
    });
    return out.join('\n') + '\n';
  }

  function arr(a) { return Array.prototype.slice.call(a); }

  // units of the start values and limits of new elements, in the files of settings and projects: { R: 'Ohm', Q: 'F.s^(n-1)', Q_n: '', ... }
  function elementUnits() {
    var o = {};
    Y.elementKinds.forEach(function (kind) { Y.elements[kind].params.forEach(function (p) { o[kind + p.suffix] = Y.units.ascii(p.unit); }); });
    return o;
  }
  // the file of settings. format comes first: the readers recognise the file by it
  function settingsJSON(settings, elements) {
    return JSON.stringify({ format: 'yappari-js-settings', version: 3, units: { f: 'Hz', elements: elementUnits() }, settings: settings, elements: elements }, null, 2);
  }

  // The project: everything needed to go on in another browser. units names, also for other programs that read the file, those of f and Z (Hz and
  // Ohm, always) and of each parameter; read of a dataset tells how the values of its file became Ohm. more.log: the lines of the Log kept for the project ({ t, kind, msg }, Y.ui.logEntries), without
  // Restore buttons; more.fitMode: 'single', 'series' or 'global'
  function projectJSON(state, more) {
    more = more || {};
    var m = state.model;
    // JSON silently turns non-finite numbers into null, which cannot be reopened as data.
    state.datasets.forEach(function (ds) {
      ['f', 'zr', 'zi'].forEach(function (key) {
        if (!ds[key] || ds[key].length !== ds.f.length) throw new Error(ds.name + ': inconsistent ' + key + ' length');
        for (var k = 0; k < ds[key].length; k++) {
          var v = ds[key][k];
          if (!Number.isFinite(v) || (key === 'f' && !(v > 0)))
            throw new Error(ds.name + ': invalid ' + key + ' at point ' + (k + 1));
        }
      });
      Object.keys(ds.p).forEach(function (n) {
        if (!Number.isFinite(ds.p[n])) throw new Error(ds.name + ': non-finite parameter ' + n);
      });
    });
    // results of a global fit name their datasets by position in the file (globalFits), as ids are only valid in this session
    var at = new Map(state.datasets.map(function (ds, i) { return [ds.id, i]; })), fits = [];
    function statsOf(ds) {
      var st = ds.stats, out;
      if (!st || !st.globalIds) return st || null;
      out = Object.assign({}, st, { globalFit: fits.indexOf(st.globalIds) });
      if (out.globalFit < 0) out.globalFit = fits.push(st.globalIds) - 1;
      delete out.globalIds;
      return out;
    }
    var params = {};
    function addUnit(n) { params[n] = Y.units.ascii(Y.state.baseUnit(n)); }
    (m.prog ? m.prog.names : []).forEach(addUnit);
    state.datasets.forEach(function (ds) { Object.keys(ds.mem || {}).forEach(addUnit); });      // values of removed elements that a dataset keeps
    // positions of the datasets with these ids
    function places(ids) { return ids.filter(function (id) { return at.has(id); }).map(function (id) { return at.get(id); }); }
    var doc = {
      format: 'yappari-js-project', version: 4, program: Y.version, saved: stamp(),
      units: { f: 'Hz', Z: 'Ohm', parameters: params, elements: elementUnits() },
      settings: state.settings,
      elements: Y.elementOverrides || {},
      model: { cdc: m.prog ? m.prog.cdc : '', limits: m.limits, shared: m.shared },
      fitMode: more.fitMode === 'global' || more.fitMode === 'series' ? more.fitMode : 'single',
      datasets: state.datasets.map(function (ds) {
        // values of parameters that left the circuit: those of the circuit are in p
        var mem = {};
        Object.keys(ds.mem || {}).forEach(function (n) { if (!(n in ds.p) && ds.mem[n] && isFinite(ds.mem[n][0])) mem[n] = [ds.mem[n][0], !!ds.mem[n][1]]; });
        return { name: ds.name, read: ds.read ? Object.assign({}, ds.read, { unit: ds.read.unit == null ? null : Y.units.ascii(ds.read.unit) }) : null,
                 f: arr(ds.f), zr: arr(ds.zr), zi: arr(ds.zi), mask: arr(ds.mask),
                 sr: ds.sr ? arr(ds.sr) : null, si: ds.si ? arr(ds.si) : null, notes: ds.notes || [],
                 p: ds.p, fit: ds.fit, mem: mem, stats: statsOf(ds), look: ds.look };
      }),
      selected: places(Array.from(state.sel || [])), shown: places([state.focus])[0], simulated: state.simCount || 0,
      globalFits: fits.map(places),
      log: more.log || []
    };
    try { return JSON.stringify(doc); }
    catch (err) {                                          // a RangeError: longer than the longest text of the browser
      throw err instanceof RangeError ? new Error('it is larger than 512 MB, the longest text that Chrome and Edge can hold. Delete datasets that are not needed, or save them in several projects') : err;
    }
  }

  // DRT of several datasets: a summary line per dataset (peaks side by side; one token per heading and value, so the columns also agree with
  // the separator Space), then for each dataset the
  // distribution g(tau), the spectrum rebuilt from it and its peaks. items: [{ name, r }]
  function drtText(items, sep, how, dec) {
    var num = numberText(dec);
    var s = SEP[sep] || '\t', out = ['Yappari JS - DRT saved : ' + stamp(), '# ' + how + '; each point counts by its error relative to |Z|; Rinf fitted with g (with Zi alone: mean of what remains of Zr, weighted by 1/|Z|^2); g(tau) has no unit, its area over ln tau is 1, and Rpol x g is the distribution in Ohm; peak R = Rpol x area of the peak, C = tau/R; misfit_rms is relative to |Z| (0.01 = 1 %)'], most = 0;
    items.forEach(function (it) { most = Math.max(most, it.r.peaks.length); });
    var head = ['Dataset', items.length && items[0].r.method === 'gold' ? 'iterations' : 'lambda', 'Rinf/Ohm', 'Rpol/Ohm', 'misfit_rms', 'peaks'];
    for (var q = 1; q <= most; q++) head.push('f' + q + '/Hz', 'R' + q + '/Ohm', 'C' + q + '/F');
    out.push('', '#summary', head.join(s));
    items.forEach(function (it) {
      var r = it.r, row = [nameField(it.name, s), r.method === 'gold' ? String(r.iterations) : num(r.lambda), num(r.rinf), num(r.rpol), num(r.err), String(r.peaks.length)];
      r.peaks.forEach(function (p) { row.push(num(p.f), num(p.R), num(p.C)); });
      out.push(row.join(s));
    });
    items.forEach(function (it) {
      var r = it.r, j;
      out.push('', nameLine('#drt ' + it.name), ['tau/s', 'f_tau/Hz', 'g(tau)'].join(s));
      for (j = 0; j < r.tau.length; j++) out.push([num(r.tau[j]), num(1 / (2 * Math.PI * r.tau[j])), num(r.g[j])].join(s));
      out.push('', nameLine('#drt spectrum ' + it.name), ['freq/Hz', 'Zr/Ohm', 'Zi/Ohm', 'drt_Zr/Ohm', 'drt_Zi/Ohm'].join(s));
      for (j = 0; j < r.f.length; j++) out.push([num(r.f[j]), num(r.zrExp[j]), num(r.ziExp[j]), num(r.zr[j]), num(r.zi[j])].join(s));
      out.push('', nameLine('#drt peaks ' + it.name), ['f/Hz', 'tau/s', 'R/Ohm', 'C/F', 'share_of_Rpol'].join(s));
      r.peaks.forEach(function (p) { out.push([num(p.f), num(p.tau), num(p.R), num(p.C), num(p.share)].join(s)); });
    });
    return out.join('\n') + '\n';
  }

  function xmlEsc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;'); }

  // Native XML version 3. Every setting is written, so a definition round-trips through parseDefinition.
  function definitionXML(def) {
    var d = Y.readers.normalizeModern(def), x = xmlEsc, polar = d.representation === 'polar', t = d.detect, det = [];
    if (t) {
      det.push('  <detect priority="' + t.priority + '">');
      [['fileName', t.file_names], ['contains', t.contains], ['matches', t.matches], ['excludes', t.excludes]].forEach(function (r) {
        r[1].forEach(function (v) { det.push('    <' + r[0] + '>' + x(v) + '</' + r[0] + '>'); });
      });
      det.push('  </detect>');
    }
    var head = ['<?xml version="1.0" encoding="UTF-8"?>',
      '<impedanceFormat version="3"' + (d.reader !== 'table' ? ' reader="' + d.reader + '"' : '') + (d.reader === 'yappariJS' ? ' source="' + d.data_source + '"' : '') + '>',
      '  <description>' + x(d.description) + '</description>'].concat(det);
    if (d.reader === 'columnHeaders' && d.group_column) {
      head.push('  <groupBy heading="' + x(d.group_column) + '"' + (d.group_label ? ' labelHeading="' + x(d.group_label) + '"' : '') +
                (d.group_suffix ? ' labelSuffix="' + x(d.group_suffix) + '"' : '') + '/>');
    }
    if (d.reader !== 'table') return head.concat(['</impedanceFormat>', '']).join('\n');
    return head.concat([
      '  <table delimiter="' + x(d.separator) + '" decimalSeparator="' + x(d.decimal_separator) + '" commentPrefix="' + x(d.comment_prefix) + '" missingValues="' + x(d.missing_values) + '"/>',
      '  <datasets mode="' + d.mode + '">',
      '    <header match="' + d.header_match + '">' + x(d.header) + '</header>',
      '    <label source="' + d.label_source + '" length="' + d.label_length + '"/>',
      '    <endMarker>' + x(d.end_marker) + '</endMarker>',
      '    <skipLines afterHeader="' + d.ignore_first + '" beforeEnd="' + d.ignore_last + '" footerPolicy="' + d.footer_policy + '"/>',
      '  </datasets>',
      '  <columns numbering="1" representation="' + d.representation + '">',
      '    <frequency column="' + d.column_freq + '" unit="' + d.frequency_unit + '"/>',
      '    <' + (polar ? 'magnitude' : 'real') + ' column="' + d.column_zr + '" unit="' + d.impedance_unit + '"/>',
      '    <' + (polar ? 'phase' : 'imaginary') + ' column="' + d.column_zi + '" unit="' + (polar ? d.phase_unit : d.impedance_unit) + '"' + (polar ? '' : ' sign="' + (d.negate_zi ? '-Zi' : 'Zi') + '"') + '/>',
      '  </columns>', '  <invalidRows action="' + d.invalid_rows + '"/>', '</impedanceFormat>', '']).join('\n');
  }

  function download(name, text, mime) {
    var blob = new Blob([text], { type: mime || 'text/plain;charset=utf-8' });
    var url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
  }

  // The bytes of a PNG image with its resolution in dots per inch, so that programs give it the right size: the chunk pHYs (pixels per metre)
  // after the first one, IHDR, which always takes 25 bytes
  function pngDensity(png, dpi) {
    var chunk = new Uint8Array(21), v = new DataView(chunk.buffer), n = Math.round(dpi / 0.0254), crc = -1, k, j, out;
    v.setUint32(0, 9); [112, 72, 89, 115].forEach(function (c, i) { chunk[4 + i] = c; });      // 'pHYs'
    v.setUint32(8, n); v.setUint32(12, n); chunk[16] = 1;
    for (k = 4; k < 17; k++) { crc ^= chunk[k]; for (j = 0; j < 8; j++) crc = crc & 1 ? crc >>> 1 ^ 0xEDB88320 : crc >>> 1; }
    v.setUint32(17, ~crc >>> 0);
    out = new Uint8Array(png.length + 21);
    out.set(png.subarray(0, 33)); out.set(chunk, 33); out.set(png.subarray(33), 54);
    return out;
  }

  return { dataText: dataText, paramsText: paramsText, projectJSON: projectJSON, settingsJSON: settingsJSON, definitionXML: definitionXML, drtText: drtText, download: download, pngDensity: pngDensity,
           stamp: stamp, fileStamp: fileStamp, decimalMark: decimalMark };
})();
