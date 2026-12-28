/*  HTML report: circuit, settings, and for each dataset the misfit, the noise of the points and the statistics, with a note when the result
 *  cannot be used as it is, the parameters with their standard errors, C and the peak frequency of each R‖Q, and six plots (Nyquist, Zr, Zi,
 *  |Z|, phase, residuals). Up to 30 datasets it opens in a new tab; larger reports are saved as an .html file.
 */
Y.report = (function () {
  'use strict';
  var S = Y.state.S, esc = Y.ui.esc, sup = Y.ui.sup;
  function fmt(v) {
    if (typeof v !== 'number' || !isFinite(v)) return '—';
    var a = Math.abs(v);
    return a >= 1e-3 && a < 1e5 ? String(+v.toPrecision(6)) : v.toExponential(4).replace('e', 'E');
  }
  function css() { return Y.theme.exportCSS('report'); }
  function iterations(n) { return esc(n) + (n === 1 ? ' iteration' : ' iterations'); }

  function head(list) {
    var fs = Y.state.fitSummary(list), names = Y.state.names();
    var lim = names.map(function (n) {
      var L = S.model.limits[n];
      return '<tr><td>' + n + ' ' + sup(Y.state.baseUnit(n)) + '</td><td>' + fmt(L.min) + '</td><td>' + fmt(L.max) + '</td><td>' + (S.model.shared[n] ? 'shared' : 'local') + '</td></tr>';
    }).join('');
    return '<h1>Yappari report</h1><p class="muted">' + Y.writers.stamp() + ', Yappari JS ' + esc(Y.version) + ', ' + list.length + ' dataset' + (list.length === 1 ? '' : 's') + '</p>' +
      '<h2>Circuit</h2><p><code>' + esc(S.model.cdc) + '</code></p>' + Y.schematic.svgString(S.model.tree) +
      '<table><tr><th>Method</th><td>' + esc(fs.method) + '</td></tr><tr><th>Weight</th><td>' + esc(fs.weight) +
      '</td></tr><tr><th>Iterations, tolerance</th><td>' + esc(fs.iter) + '</td></tr><tr><th>Standard errors</th><td>% of the value, from the larger of two variances: that of s²(JᵀJ)⁻¹ with s² = χ²red (with measured σ, the larger of 1 and χ²red; in a global fit, χ²red of all datasets together), and that of M Jᵀ diag(e²) J M, with M = (JᵀJ)⁻¹ and e = r / (1 − h) for each weighted residual r with its leverage h. A result of a fit made with a version before 1.89 holds the first alone. DOF = 2N − p (in a global fit, all points and all fitted parameters)</td></tr></table>' +
      '<table><tr><th>Parameter</th><th>Min</th><th>Max</th><th>Global fit</th></tr>' + lim + '</table>' + conversion(names, list);
  }
  // how to convert the data, the parameters and their errors to Ω·cm² or Ω·cm: the program works in Ω alone
  function conversion(names, list) {
    var c = Y.state.conversions(names, list, list.some(function (ds) { return Y.state.arcs(ds).length; }));
    function cell(x) { return '<td>' + sup(x.how) + ', in ' + sup(x.unit) + '</td>'; }
    return '<h2>Conversion to Ω·cm² or Ω·cm</h2><p>The values of this report are in Ω. A is the electrode area in cm², L the thickness of the sample in cm.</p>' +
      '<table><tr><th>Quantity</th><th>Per area (Ω·cm²)</th><th>Resistivity (Ω·cm)</th></tr>' + c.rows.map(function (r) {
        return '<tr><td>' + esc(r.names.join(', ') + (r.weight ? ' of the fits with the weight ' + r.weight : '')) + '</td>' + cell(r.area) + cell(r.bulk) + '</tr>';
      }).join('') + '<tr><td>' + esc(c.same.join(', ')) + '</td><td>no change</td><td>no change</td></tr>' +
      '<tr><td>Standard error SE, in %</td><td>no change; with a relative error u<sub>A</sub> % of A: √(SE² + u<sub>A</sub>²)</td><td>no change; with relative errors u<sub>A</sub> % of A and u<sub>L</sub> % of L: √(SE² + u<sub>A</sub>² + u<sub>L</sub>²)</td></tr></table>' +
      '<p class="muted">The errors of A and L count only for the quantities that are converted. Absolute error = value × SE / 100, with the converted value.</p>';
  }

  function section(ds) {
    var st = ds.stats, names = Y.state.names(), noise = Y.state.noiseText(ds), img = Y.plots.imagesFor(ds, 560, 360), notes = Y.state.fitted(ds) ? Y.state.fitRemarks(ds) : [];
    var rows = names.map(function (n) {
      var se = st && st.se ? st.se[n] : null, b = st && st.bound && st.bound[n];
      return '<tr><td>' + n + '</td><td>' + fmt(ds.p[n]) + ' ' + sup(Y.state.baseUnit(n)) + '</td><td>' + (ds.fit[n] ? (b ? 'at its limit' : (Number.isFinite(se) ? '± ' + (+se.toPrecision(3)) + ' %' : '')) : 'fixed') + '</td></tr>';
    }).join('') + Y.state.arcs(ds).map(function (a) {           // calculated from the values above
      function row(what, v, unit, se) { return '<tr><td>' + what + ' of ' + a.r + '‖' + a.q + '</td><td>' + fmt(v) + ' ' + unit + '</td><td>' + (se >= 0 ? '± ' + (+se.toPrecision(3)) + ' %' : '') + '</td></tr>'; }
      return row('C', a.C, 'F', a.seC) + row('Peak frequency', a.f, 'Hz', a.seF);
    }).join('');
    var stats = st && st.ok !== false && st.chi2w != null && isFinite(st.chi2w) ?
      '<table><tr><th>Misfit</th><td>' + Y.state.misfitText(ds) + ' of |Z|</td>' + (noise ? '<th>Noise of the points</th><td>' + noise + ' of |Z|</td>' : '') + '<th>χ²w</th><td>' + fmt(st.chi2w) + esc(Y.state.chiUnit(ds)) + '</td><th>χ²red</th><td>' + fmt(st.chi2red) + esc(Y.state.chiUnit(ds)) + '</td><th>R²</th><td>' +
      (Number.isFinite(st.r2) ? st.r2.toFixed(6) : '—') + '</td><th>Points</th><td>' + esc(st.n || '') + '</td></tr></table><p class="muted">' +
      (st.global ? 'Global fit. ' : '') + (st.method ? esc(Y.fit.methods[st.method] || st.method) + (st.maxIter != null ? ', at most ' + iterations(st.maxIter) + ', tolerance ' + esc(st.tol) : '') + '. ' : '') + (st.weight === 'sigma' ? 'Weights 1/σ², ' + esc(st.sigma || 'measured') + '. ' : '') + esc(st.msg || '') + (st.iter != null ? ', ' + iterations(st.iter) : '') + '.</p>' + (notes.length ? '<p class="warn"><b>Note:</b> ' + esc(notes.join('; ')) + '.</p>' : '') +
      (Y.state.correlated(ds).length ? '<p class="muted">Strongly correlated, hardly told apart by the data: ' + esc(Y.state.correlatedText(ds, 6)) + '.</p>' : '') :
      '<p class="muted">' + (st && st.ok === false ? 'Fit failed: ' + esc(st.msg || '') + '.' : 'No fit result for these values and points.') + '</p>';
    var alt = { nyq: 'Nyquist plot', zr: 'Zr against frequency', zi: 'Zi against frequency', mod: '|Z| against frequency',
                ph: 'Phase against frequency', res: 'Residuals of Zr and Zi against frequency' };
    // a square Nyquist image is h × h: the class keeps it at that size instead of stretched to the full width
    var pics = ['nyq', 'zr', 'zi', 'mod', 'ph', 'res'].filter(function (k) { return img[k]; })
      .map(function (k) {
        return '<img' + (k === 'nyq' && S.settings.nyqSquare ? ' class="sq"' : '') + ' alt="' + esc(alt[k] + ' of ' + ds.name + (k !== 'res' && Y.state.curveFor(ds) ? ', with the model curve' : '')) + '" src="' + img[k] + '">';
      }).join('');
    return '<section><h2>' + esc(ds.name) + '</h2>' + '<p class="muted">' + esc(Y.state.unitNote(ds)) + '.</p>' + stats + '<table><tr><th>Parameter</th><th>Value</th><th>Standard error</th></tr>' + rows +
      '</table><div class="imgs">' + pics + '</div></section>';
  }

  function build(list) {
    return '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Yappari report</title><style>' + css() + '</style></head><body>' +
      head(list) + list.map(section).join('') + '</body></html>';
  }

  function save(list) {
    try { Y.writers.download('yappari_report_' + Y.writers.fileStamp() + '.html', build(list), 'text/html'); }
    catch (e) {                                            // a RangeError: longer than the longest text of the browser
      Y.ui.toast('The report was not saved: ' + (e instanceof RangeError ? 'it is longer than 512 MB, the longest text that Chrome and Edge can hold. Select fewer datasets.' : Y.ui.sentence((e && e.message) || String(e))), 'err');
      return;
    }
    Y.ui.toast('Report of ' + list.length + ' dataset' + (list.length === 1 ? '' : 's') + ' saved.', 'ok');
  }

  function open(list) {
    if (list.length <= 30) {
      var w = window.open('', '_blank');
      if (w) w.document.write('<style>' + css() + '</style><p>Building the report…</p>');
      setTimeout(function () {
        if (w && !w.closed) {
          w.document.open(); w.document.write(build(list)); w.document.close();
          Y.ui.toast('Report of ' + list.length + ' dataset' + (list.length === 1 ? '' : 's') + ' opened in a new tab.', 'ok');
        } else save(list);
      }, 30);
      return;
    }
    Y.ui.confirm('The report holds ' + list.length + ' datasets with 6 images each, so it is saved as an HTML file instead of opened.', 'Save report', false, 'Large report')
      .then(function (ok) { if (ok) { Y.ui.toast('Building the report…', 'info'); setTimeout(function () { save(list); }, 30); } });
  }

  return { open: open, build: build };
})();
