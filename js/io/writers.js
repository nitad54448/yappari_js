/*  Writers: text builders are DOM-free; download() uses the browser.
 *  Data export layout (read back by "Read data > Table with column headers"):
 *    #dataset <name>
 *    freq/Hz <sep> Zr <sep> Zi [<sep> sigma_Zr <sep> sigma_Zi] [<sep> Zr_calc <sep> Zi_calc] [<sep> masked]
 *    rows ...   (every point; masked ones have 1 in the masked column, which reading restores)
 *  The numbers of the columns are written with a decimal point or comma (decimalMark); "#" lines keep the point.
 */
Y.writers = (function () {
  'use strict';
  var SEP = { tab: '\t', comma: ',', semicolon: ';', space: ' ', auto: '\t' };

  // unit of Z in ASCII for text files, from the dataset normalization
  var NU = { area: 'Ohm.cm2', resist: 'Ohm.cm' }, NC = { area: 'F.cm-2', resist: 'F.cm-1' };
  function zu(norm) { return (norm && NU[norm.type]) || 'Ohm'; }
  function cu(norm) { return (norm && NC[norm.type]) || 'F'; }
  function normLine(norm) {
    return '#normalization ' + norm.type + ' k=' + e(norm.k) + (norm.A != null ? ' A=' + e(norm.A) : '') + (norm.L != null ? ' L=' + e(norm.L) : '') + ' unit=' + zu(norm);
  }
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
  // opts: {sep, exp, calc, drt, dec (decimal mark, '.' or ',')}; standard deviations are written when a dataset has them
  // opts.contrib with partsFor(ds): after the other columns, partK_Zr, partK_Zi (at the freq/Hz of the row) for each part of the
  // series chain (#contributions line names them). Values below 1e-9 of the part's largest |Z| are written as 0.
  // The part columns match no heading the readers look for, so the file reads back as before.
  function cleanPart(p) {
    var m = 0, k;
    for (k = 0; k < p.re.length; k++) m = Math.max(m, Math.hypot(p.re[k], p.im[k]));
    var tiny = function (v) { return Math.abs(v) <= 1e-9 * m ? 0 : v; };
    return { label: p.label, re: Array.from(p.re, tiny), im: Array.from(p.im, tiny) };
  }
  function dataText(list, opts, calcFor, partsFor) {
    var s = SEP[opts.sep] || '\t', out = [], exp = opts.exp !== false, num = numberText(opts.dec);
    var anySig = exp && list.some(function (d) { return d.sr && d.si; });
    var anyMask = list.some(function (d) { return d.mask && d.mask.some(function (m) { return m; }); });
    list.forEach(function (ds) {
      var calc = opts.calc ? calcFor(ds) : null, sig = anySig && ds.sr && ds.si;
      out.push('#dataset ' + ds.name);
      if (ds.norm) out.push(normLine(ds.norm));
      var head = ['freq/Hz'];
      if (exp) head.push('Zr', 'Zi');
      // one token per column name, so a space-separated file reads back with the same columns
      if (anySig) head.push('sigma_Zr', 'sigma_Zi');
      if (calc) head.push('Zr_calc', 'Zi_calc');
      if (anyMask) head.push('masked');
      var parts = opts.contrib && partsFor ? partsFor(ds).map(cleanPart) : [];
      if (parts.length) out.push('#contributions ' + parts.map(function (p, j) { return 'part' + (j + 1) + '=' + p.label.replace(/\s+/g, ''); }).join(' '));
      parts.forEach(function (p, j) { head.push('part' + (j + 1) + '_Zr', 'part' + (j + 1) + '_Zi'); });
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
      if (opts.drt && ds.drt) {
        var r = ds.drt, u = zu(ds.norm);
        out.push('#drt ' + ds.name + ': ' + r.method + (r.method === 'gold' ? ', ' + r.iterations + (r.iterations === 1 ? ' iteration' : ' iterations') : ', lambda ' + e(r.lambda)) +
                 ', data ' + r.source + ', Rinf ' + e(r.rinf) + ' ' + u + ', Rpol ' + e(r.rpol) + ' ' + u);
        out.push(['tau/s', 'f_tau/Hz', 'g(tau)', 'freq/Hz', 'drt_Zr', 'drt_Zi'].join(s));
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

  // one line per dataset: name, R^2 (coefficient of determination; not "R2", which can be a parameter), chi2_w, chi2_red,
  // then value and SE% of every parameter
  function paramsText(list, names, info) {
    var num = numberText(info.dec);
    var out = ['Yappari JS - parameters saved : ' + stamp(),
               '# circuit: ' + info.cdc + '   method: ' + info.method + '   weight: ' + info.weight +
               (info.iter ? '   iterations, tolerance: ' + info.iter : '') + '   SE in % of the value'];
    var units = list.some(function (d) { return d.norm && NU[d.norm.type]; });
    var head = ['Dataset'].concat(units ? ['Z unit'] : [], ['R^2', 'chi2_w', 'chi2_red']);
    names.forEach(function (n) { head.push(n, 'SE%_' + n); });
    out.push(head.join('\t'));
    list.forEach(function (ds) {
      var st = ds.stats, row = [ds.name].concat(units ? [zu(ds.norm)] : [], [st ? num(st.r2) : '', st ? num(st.chi2w) : '', st ? num(st.chi2red) : '']);
      names.forEach(function (n) {
        row.push(num(ds.p[n]));
        var se = st && st.se ? st.se[n] : undefined;
        row.push(st ? (st.bound && st.bound[n] ? 'at limit' : (se != null && isFinite(se) ? num(se) : (ds.fit[n] ? 'NaN' : 'fixed'))) : '');
      });
      out.push(row.join('\t'));
    });
    return out.join('\n') + '\n';
  }

  function arr(a) { return Array.prototype.slice.call(a); }

  // log: the lines of the Log kept for the project ({ t, kind, msg }, Y.ui.logEntries), without Restore buttons
  function projectJSON(state, log) {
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
    var doc = {
      format: 'yappari-js-project', version: 1, saved: stamp(),
      settings: state.settings,
      elements: Y.elementOverrides || {},
      model: { cdc: m.prog ? m.prog.cdc : '', limits: m.limits, shared: m.shared },
      datasets: state.datasets.map(function (ds) {
        return { name: ds.name, f: arr(ds.f), zr: arr(ds.zr), zi: arr(ds.zi), mask: arr(ds.mask),
                 sr: ds.sr ? arr(ds.sr) : null, si: ds.si ? arr(ds.si) : null, notes: ds.notes || [],
                 p: ds.p, fit: ds.fit, stats: statsOf(ds), norm: ds.norm || null };
      }),
      globalFits: fits.map(function (ids) { return ids.filter(function (id) { return at.has(id); }).map(function (id) { return at.get(id); }); }),
      log: log || []
    };
    return JSON.stringify(doc);
  }

  // DRT of several datasets: a summary line per dataset (peaks side by side), then for each dataset the
  // distribution g(tau), the spectrum rebuilt from it and its peaks. items: [{name, r}]
  function drtText(items, sep, how, dec) {
    var num = numberText(dec);
    var s = SEP[sep] || '\t', out = ['Yappari JS - DRT saved : ' + stamp(), '# ' + how + '; Rinf fitted with g (with Zi alone: mean of what remains of Zr), Rpol = area of g; peak R = Rpol x area of the peak, C = tau/R'], most = 0;
    items.forEach(function (it) { most = Math.max(most, it.r.peaks.length); });
    var U = zu(items[0] && items[0].norm), same = items.every(function (it) { return zu(it.norm) === U; }), ru = same ? '/' + U : '', fu = same ? '/' + cu(items[0] && items[0].norm) : '';
    var head = ['Dataset'].concat(same ? [] : ['Z unit'], ['Rinf' + ru, 'Rpol' + ru, 'misfit_rms', 'peaks']);
    for (var q = 1; q <= most; q++) head.push('f' + q + '/Hz', 'R' + q + ru, 'C' + q + fu);
    out.push('', '#summary', head.join(s));
    items.forEach(function (it) {
      var r = it.r, row = [it.name].concat(same ? [] : [zu(it.norm)], [num(r.rinf), num(r.rpol), num(r.err), String(r.peaks.length)]);
      r.peaks.forEach(function (p) { row.push(num(p.f), num(p.R), num(p.C)); });
      out.push(row.join(s));
    });
    items.forEach(function (it) {
      var r = it.r, j;
      out.push('', '#drt ' + it.name, ['tau/s', 'f_tau/Hz', 'g(tau)'].join(s));
      for (j = 0; j < r.tau.length; j++) out.push([num(r.tau[j]), num(1 / (2 * Math.PI * r.tau[j])), num(r.g[j])].join(s));
      out.push('', '#drt spectrum ' + it.name, ['freq/Hz', 'Zr', 'Zi', 'drt_Zr', 'drt_Zi'].join(s));
      for (j = 0; j < r.f.length; j++) out.push([num(r.f[j]), num(r.zrExp[j]), num(r.ziExp[j]), num(r.zr[j]), num(r.zi[j])].join(s));
      out.push('', '#drt peaks ' + it.name, ['f/Hz', 'tau/s', 'R/' + zu(it.norm), 'C/' + cu(it.norm), 'share_of_Rpol'].join(s));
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

  return { dataText: dataText, paramsText: paramsText, projectJSON: projectJSON, definitionXML: definitionXML, drtText: drtText, download: download,
           stamp: stamp, fileStamp: fileStamp, decimalMark: decimalMark, e: e };
})();
