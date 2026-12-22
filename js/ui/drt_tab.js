/*  DRT tab: distribution of relaxation times of the first selected dataset (as in Yappari 5.1), recomputed when
 *  the dataset, the method, the data used or the regularisation changes. Search λ scans the regularisation; Save DRT
 *  computes every selected dataset and writes them to a text file.
 *  A summary line under the toolbar, in every view, gives the misfit, R∞, Rpol and number of peaks of the first
 *  selected dataset and says which views show it alone. Residuals are signed, Z − Z drt, absolute or relative to
 *  |Z| as the Residuals setting says, on a linear axis.
 *  Auto (setting drtAuto, on by default): λ, or the Gold iterations, is the value Search λ would suggest for the first
 *  selected dataset, found again when that dataset, its data, the method or the data used change (a scan of the
 *  misfit alone, in slices, kept per dataset) and used for every distribution drawn. Moving the slider, typing a
 *  value or choosing one in Search λ turns Auto off.
 *  The peaks of the table are marked on the g plot of the first selected dataset: a dot on g at the τ of the peak,
 *  a dashed line down to the axis, and the number of the peak in the table with its frequency or τ.
 */
Y.drtTab = (function () {
  'use strict';
  var S = Y.state.S, P = {}, timer = 0, lastId = null, current = null;
  function $(s) { return document.querySelector(s); }
  function esc(s) { return Y.ui.esc(s); }
  function fmt(v) {
    if (typeof v !== 'number' || !isFinite(v)) return '—';
    var a = Math.abs(v);
    return a !== 0 && (a >= 1e5 || a < 1e-2) ? v.toExponential(3).replace('e', 'E') : String(+v.toPrecision(4));
  }
  function gold() { return S.settings.drtMethod === 'gold'; }
  function opts() {
    var st = S.settings;
    return { method: st.drtMethod, source: st.drtSource, lambda: Math.pow(10, st.drtLambda), iterations: Math.round(Math.pow(10, st.drtIter)) };
  }
  // DRT of a dataset, on the points analyses use (without the masked ones when the setting says so)
  function calc(ds, o) { var r = Y.drt.compute(Y.state.analysisData(ds), o); r.skipMasked = !!S.settings.analysisMasked; return r; }
  // what inductive points mean for the DRT ('' when there are none)
  function inductiveNote(r) {
    var q = r.inductive;
    if (!q) return '';
    return q.n + ' points are inductive (Zi > 0' + (q.low ? ', at the low-frequency end: an inductive loop' : '') + (q.high ? (q.low ? ' and' : ',') + ' at the high-frequency end: lead inductance' : '') +
      '). The DRT has no inductive term, so it cannot describe them and they distort g and R∞: ' +
      (q.low ? 'do not read the distribution in that range' + (q.high ? ', and ' : '.') : '') + (q.high ? 'delete those points, or mask them with “Analyses leave out masked points” on (Settings tab).' : '');
  }
  function parText() { return gold() ? String(Math.round(Math.pow(10, S.settings.drtIter))) : fmt(Math.pow(10, S.settings.drtLambda)); }

  // Slider ranges, log10 of λ (1e-6 to 1) and of the Gold iterations (100 to 100 000). A value outside them, typed or
  // from a settings or project file, widens the range of its slider to whole decades around it (within
  // Y.state.LIMITS) for the rest of the session, so the slider always shows the value in use.
  var RANGE = { lambda: [-6, 0], gold: [2, 5] };
  function widen(r, v, lim) {
    if (!isFinite(v)) return r;
    return [v < r[0] ? Math.max(lim[0], Math.floor(v)) : r[0], v > r[1] ? Math.min(lim[1], Math.ceil(v)) : r[1]];
  }
  function syncControls() {
    var st = S.settings, sl = $('#drt-slider'), L = Y.state.LIMITS, k = gold() ? 'gold' : 'lambda', v = gold() ? st.drtIter : st.drtLambda;
    $('#drt-method').value = st.drtMethod; $('#drt-source').value = st.drtSource; $('#drt-x').value = st.drtX;
    RANGE[k] = widen(RANGE[k], v, gold() ? [0, Math.log10(L.goldIter)] : L.lambdaLog);
    sl.min = RANGE[k][0]; sl.max = RANGE[k][1]; sl.step = 0.05; sl.value = v;
    $('#drt-par-name').textContent = gold() ? 'Iterations' : 'λ';
    sl.setAttribute('aria-label', gold() ? 'Gold iterations, power of ten' : 'Regularisation λ, power of ten');
    sl.setAttribute('aria-valuetext', parText());          // the value itself, not its logarithm
    $('#drt-par').setAttribute('aria-label', gold() ? 'Gold iterations' : 'Regularisation λ');
    if (document.activeElement !== $('#drt-par')) $('#drt-par').value = parText();
    $('#drt-search').textContent = gold() ? 'Search iterations…' : 'Search λ…';
    $('#drt-auto').checked = !!st.drtAuto;
    $('#drt-auto-l').title = 'Chooses ' + (gold() ? 'the number of iterations' : 'λ') + ' for the first selected dataset: the value Search ' +
      (gold() ? 'iterations' : 'λ') + ' would suggest, the strongest regularisation whose misfit stays within 10 % of the best. ' +
      'It is used for every distribution drawn and for Save DRT. Moving the slider or typing a value turns Auto off.';
  }

  function tipG(s, i) {
    var r = s.r;
    return r ? '<b>' + esc(s.name) + '</b><br>τ = ' + fmt(r.tau[i]) + ' s, 1/(2πτ) = ' + Y.plots.fmtF(1 / (2 * Math.PI * r.tau[i]), 4) + '<br>g = ' + fmt(r.g[i]) : '';
  }
  function tipZ(s, i) {
    var f = s.fq ? s.fq[i] : s.x[i];
    return esc(s.name || '') + '<br>f = ' + Y.plots.fmtF(f, 4) + ', τ = 1/(2πf) = ' + fmt(1 / (2 * Math.PI * f)) + ' s<br>' + fmt(s.y[i]) + ' ' + (s.unit || (current ? Y.state.zUnit(current.ds) : 'Ω'));
  }
  // the three plots share one axis: frequency (g placed at f = 1/(2πτ)) or time constant (spectra at τ = 1/(2πf))
  function xLabel() { return S.settings.drtX === 'tau' ? 'τ /s' : 'f /Hz'; }

  function init() {
    P.res = new Y.Plot2D($('#drt-res'), { xlog: true, xlabel: 'f /Hz', ylabel: residLabel('Ω'), legendMax: 3, tooltip: tipZ });
    // g is normalised to an area of 1 over ln τ (Y.drt); Rpol, in the summary line, gives its scale
    P.g = new Y.Plot2D($('#drt-g'), { xlog: true, xlabel: 'f /Hz', ylabel: 'g, area 1', legend: false, legendMax: 12, tooltip: tipG, empty: 'Select a dataset' });
    P.z = new Y.Plot2D($('#drt-z'), { xlog: true, xlabel: 'f /Hz', ylabel: 'Zr, −Zi /Ω', legendMax: 4, tooltip: tipZ });
    var trio = [P.res, P.g, P.z];
    trio.forEach(function (a) { a.o.onSeriesKey = function () { Y.plots.seriesDialog('drt'); }; });   // L: show or hide series
    trio.forEach(function (a) {
      a.o.onView = function (v) {
        trio.forEach(function (b) {
          if (b === a) return;
          b.setXView(v.x0, v.x1);
        });
      };
    });
    function set(key, val) { Y.state.setSetting(key, val); syncControls(); schedule(); }
    function manual(key, val) { Y.state.setSetting('drtAuto', false); set(key, val); }   // a value of one's own: Auto off
    $('#drt-method').addEventListener('change', function (e) { set('drtMethod', e.target.value); });
    $('#drt-source').addEventListener('change', function (e) { set('drtSource', e.target.value); });
    $('#drt-x').addEventListener('change', function (e) { Y.state.setSetting('drtX', e.target.value); [P.res, P.g, P.z].forEach(function (p) { p.setOptions({ xlabel: xLabel() }); }); render(true); });
    $('#drt-slider').addEventListener('input', function (e) { manual(gold() ? 'drtIter' : 'drtLambda', +e.target.value); });
    $('#drt-auto').addEventListener('change', function (e) { set('drtAuto', e.target.checked); });
    // typed value: Gold iterations from 1 to LIMITS.goldIter, λ from 1e-12 to 1000 (Y.state.LIMITS); outside the
    // slider's range, the slider is widened to it (syncControls)
    $('#drt-par').addEventListener('change', function (e) {
      var v = Y.ui.parseNum(e.target.value), L = Y.state.LIMITS, lg = Math.log10(v);
      var ok = gold() ? v >= 1 && v <= L.goldIter : lg >= L.lambdaLog[0] && lg <= L.lambdaLog[1];
      if (!ok) {
        Y.ui.toast(gold() ? 'Gold iterations: enter a number from 1 to ' + L.goldIter + '.' :
          'λ: enter a number from 1E' + L.lambdaLog[0] + ' to 1E' + L.lambdaLog[1] + '.', 'warn');
        syncControls(); return;
      }
      manual(gold() ? 'drtIter' : 'drtLambda', lg);
    });
    $('#drt-search').addEventListener('click', searchDialog);
    $('#drt-all').addEventListener('click', saveSelected);
    ['selection', 'data', 'datasets'].forEach(function (ev) { Y.bus.on(ev, function () { if (visible()) schedule(); }); });
    Y.bus.on('settings', function (k) {
      if (k === '*' || k === 'analysisMasked' || k === 'drtAuto') { syncControls(); if (visible()) schedule(); }
      else if (k === 'resid' && current) render(true);
    });
    Y.bus.on('theme', function () { if (current) render(false); });
    [P.res, P.g, P.z].forEach(function (p) { p.setOptions({ xlabel: xLabel() }); });
    syncControls();
  }

  // the residual axis: absolute in the unit of Z, or % of |Z| (Settings, Residuals)
  function rel() { return S.settings.resid === 'rel'; }
  function residLabel(u) { return 'Z − Z drt /' + (rel() ? '%|Z|' : u); }
  function residual(exp, drt, zr, zi) {
    return Float64Array.from(exp, function (v, k) { var d = v - drt[k]; return rel() ? 100 * d / Math.hypot(zr[k], zi[k]) : d; });
  }
  // the line under the toolbar, seen in every view
  function summary(text, warn) {
    var el = $('#drt-sum');
    el.innerHTML = text ? '<p>' + esc(text) + '</p>' + (warn ? '<p class="warn" role="alert">' + esc(warn) + '</p>' : '') : '';
  }
  function emptyText() { return S.datasets.length ? 'Select one or more datasets' : 'No data yet. Use File, drop files on this window, or type demo in the command line below.'; }

  function visible() { var p = $('#pane-drt'); return !!p && p.classList.contains('on'); }
  function show() { syncControls(); schedule(true); }
  function schedule(now) { clearTimeout(timer); timer = setTimeout(update, now ? 0 : (gold() ? 300 : 60)); }

  // The distributions of the selected datasets (as plotted, at most 12; Gold, being slow, only the first) are
  // drawn in the dataset colours; spectra, residuals and peaks are those of the first selected dataset.
  // The first dataset is computed and drawn at once; the others are computed afterwards in short slices, so a large
  // selection does not block the window. A newer update (selection, method, λ ...) cancels the slices still to run.
  var MAX_OVERLAY = 12, gen = 0;
  function update() {
    var my = ++gen, sel = Y.plots.plotted(), ds = Y.state.first() || sel[0];
    if (!ds) { current = null; lastId = null; clear('Select one or more datasets to see their distribution of relaxation times.'); return; }
    if (S.settings.drtAuto && !autoReady(ds, my)) return;     // λ is being chosen; update() runs again when it is
    var o = opts(), rest = sel.filter(function (d) { return d !== ds; });
    var list = gold() ? [ds] : [ds].concat(rest).slice(0, MAX_OVERLAY), all = [], t0 = performance.now(), i = 1;
    try { ds.drt = calc(ds, o); all.push({ ds: ds, r: ds.drt }); }
    catch (e) { current = null; lastId = null; clear(ds.name + ': ' + e.message); return; }
    var key = list.map(function (d) { return d.id; }).join(','), fresh = key !== lastId;   // same datasets: keep the zoom
    lastId = key;
    function show(final) {
      current = { ds: ds, r: ds.drt, all: all.slice(), left: S.sel.size - (final ? all.length : list.length), ms: performance.now() - t0 };
      render(fresh);
    }
    if (list.length > 1) show(false);
    (function more() {
      if (my !== gen) return;
      var t = performance.now();
      while (i < list.length && performance.now() - t < 30) {
        var d = list[i++];
        try { d.drt = calc(d, o); all.push({ ds: d, r: d.drt }); } catch (e) { /* shown for the first one only */ }
      }
      if (i < list.length) setTimeout(more, 0); else show(true);
    })();
  }
  // Auto: the value Search λ would suggest for ds (Y.drt.bestIndex on a scan of the misfit), kept in ds.drtAuto with
  // the method, data used and a fingerprint of the points; true when it is known (and set), false while it is scanned
  function fingerprint(ad) {
    var h = 0;
    for (var k = 0; k < ad.f.length; k++) h += Math.log(ad.f[k]) + (k + 1) * ad.zr[k] + (k + 2) * ad.zi[k];
    return ad.f.length + ':' + h;
  }
  function useAuto(v) {
    if (v == null) return;
    var key = gold() ? 'drtIter' : 'drtLambda', lv = Math.log10(v);
    if (S.settings[key] !== lv) { Y.state.setSetting(key, lv); syncControls(); }
  }
  function autoReady(ds, my) {
    var st = S.settings, ad = Y.state.analysisData(ds), key = [st.drtMethod, st.drtSource, !!st.analysisMasked, fingerprint(ad)].join('|');
    if (ds.drtAuto && ds.drtAuto.key === key) { useAuto(ds.drtAuto.value); return true; }
    var values = Y.drt.scanValues(st.drtMethod, gold() ? 25 : 31), sc, k = 0, what = gold() ? 'the number of Gold iterations' : 'λ';
    try { sc = Y.drt.scanner(ad, { method: st.drtMethod, source: st.drtSource }, values, true); }
    catch (e) { ds.drtAuto = { key: key, value: null }; return true; }      // the DRT itself says what is wrong
    (function step() {
      if (my !== gen) return;                                                // a newer update took over
      var t = performance.now();
      while (k < sc.total && performance.now() - t < 30) sc.step(k++);
      if (k < sc.total) { summary('Choosing ' + what + ' for ' + ds.name + '… ' + Math.round(100 * k / sc.total) + ' %'); setTimeout(step, 0); return; }
      var b = Y.drt.bestIndex(sc.result, st.drtMethod);
      ds.drtAuto = { key: key, value: b >= 0 ? values[b] : null };
      update();
    })();
    return false;
  }

  function clear(msg) {
    [P.res, P.g, P.z].forEach(function (p) { p.o.empty = emptyText(); p.setSeries([]); });
    $('#drt-peaks').innerHTML = '<p class="hint">' + esc(msg) + '</p>';
    summary(S.datasets.length ? msg : '');
  }
  function neg(a) { return Float64Array.from(a, function (v) { return -v; }); }

  function render(auto) {
    if (!current) return;
    var r = current.r, xf = S.settings.drtX !== 'tau', multi = current.all.length > 1, name = current.ds.name, C = Y.theme.get().drt;
    var xs = xf ? r.f : Float64Array.from(r.f, function (f) { return 1 / (2 * Math.PI * f); });
    var u = Y.state.zUnit(current.ds);
    P.res.o.ylabel = residLabel(u); P.z.o.ylabel = 'Zr, −Zi /' + u;
    // Also update after project/settings loads, not just dropdown changes.
    [P.res, P.g, P.z].forEach(function (p) {
      if (p.o.xlabel !== xLabel()) auto = true;  // a saved zoom uses the old units too
      p.o.xlabel = xLabel();
    });
    if (auto) [P.res, P.g, P.z].forEach(function (p) { p.auto = true; });
    P.g.o.legend = multi;
    P.g.notes = peakNotes(r, xf, multi ? Y.plots.color(current.ds) : C.g, 'g' + current.ds.id);
    P.g.setSeries(current.all.map(function (it) {
      return { name: it.ds.name, group: 'g' + it.ds.id, x: Float64Array.from(it.r.tau, function (t) { return xf ? 1 / (2 * Math.PI * t) : t; }), y: it.r.g,
               color: multi ? Y.plots.color(it.ds) : C.g, mode: multi ? 'lines' : 'area', width: multi ? 1.6 : 1.4, hover: true, legend: true, r: it.r };
    }), !auto);
    P.z.setSeries([
      { name: 'Zr, ' + name, group: 'zr', x: xs, fq: r.f, y: r.zrExp, color: C.zr, mode: 'markers', hover: true, legend: true },
      { group: 'zr', x: xs, fq: r.f, y: r.zr, color: C.zr, mode: 'lines' },
      { name: '−Zi, ' + name, group: 'zi', x: xs, fq: r.f, y: neg(r.ziExp), color: C.zi, mode: 'markers', hover: true, legend: true },
      { group: 'zi', x: xs, fq: r.f, y: neg(r.zi), color: C.zi, mode: 'lines' }], !auto);
    var ru = rel() ? '%' : u;
    P.res.setSeries([
      { name: 'Zr − Zr drt', group: 'r', x: xs, fq: r.f, y: residual(r.zrExp, r.zr, r.zrExp, r.ziExp), color: C.zr, mode: 'markers', hover: true, legend: true, size: 3, unit: ru },
      { name: 'Zi − Zi drt', group: 'i', x: xs, fq: r.f, y: residual(r.ziExp, r.zi, r.zrExp, r.ziExp), color: C.zi, mode: 'markers', hover: true, legend: true, size: 3, unit: ru }], !auto);
    var rows = r.peaks.map(function (p, k) {
      return '<tr><td>' + (k + 1) + '</td><td>' + fmt(p.f) + '</td><td>' + fmt(p.tau) + '</td><td>' + fmt(p.R) + '</td><td>' + fmt(p.C) + '</td><td>' + (100 * p.share).toFixed(1) + ' %</td></tr>';
    }).join('');
    var n = S.sel.size, np = r.peaks.length;
    var others = multi ? ' The spectrum, residuals and peaks are those of ' + name + ', the first of ' + n + ' selected datasets; g shows ' +
      (current.left > 0 ? current.all.length + ' of them (the most drawn at once).' : 'all ' + current.all.length + '.') :
      (gold() && S.sel.size > 1 ? ' Gold is slow: only ' + name + ', the first selected dataset, is computed.' : '');
    var auto = S.settings.drtAuto ? (gold() ? parText() + ' iterations' : 'λ = ' + parText()) + ' (Auto), ' : '';
    summary(name + ': ' + auto + 'misfit ' + (100 * r.err).toFixed(2) + ' % rms, R∞ = ' + fmt(r.rinf) + ' ' + u + ', Rpol = ' + fmt(r.rpol) + ' ' + u + ', ' +
      (np ? np + (np === 1 ? ' peak.' : ' peaks.') : 'no peak.') + others, r.inductive ? name + ': ' + inductiveNote(r) : '');
    $('#drt-peaks').innerHTML = '<table class="grid compact"><thead><tr><th>Peaks of ' + esc(name) + '</th><th>1/(2πτ) /Hz</th><th>τ /s</th><th>R /' + u + '</th><th>C = τ/R /' + Y.state.unitFor('F', current.ds) + '</th><th>of Rpol</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="6">No peak</td></tr>') + '</tbody></table><p class="hint">R∞ ' +
      (r.source === 'im' ? 'is the mean of what remains of Zr' : 'is fitted with g') + ', Rpol is the area of g. ' + r.f.length + ' points, ' + r.tau.length + ' τ values, ' +
      Math.round(current.ms) + ' ms. R and C of each peak are estimates, useful as start values.</p>';
  }

  // g at time constant tau, interpolated in ln τ (the τ grid is in either order)
  function gAt(r, tau) {
    var t = r.tau, g = r.g, n = t.length, lt = Math.log(tau);
    for (var j = 0; j + 1 < n; j++) {
      var a = Math.log(t[j]), b = Math.log(t[j + 1]);
      if ((lt - a) * (lt - b) <= 0) return a === b ? g[j] : g[j] + (g[j + 1] - g[j]) * (lt - a) / (b - a);
    }
    return NaN;
  }
  // the peak markers of the g plot, numbered as in the peaks table
  function peakNotes(r, xf, color, group) {
    return r.peaks.map(function (p, k) {
      return { x: xf ? p.f : p.tau, y: gAt(r, p.tau), color: color, ink: Y.theme.get().ink, group: group, drop: true,
               text: (k + 1) + ': ' + (xf ? Y.plots.fmtF(p.f, 3) : fmt(p.tau) + ' s') };
    }).filter(function (nt) { return isFinite(nt.y); });
  }

  function describe(o) {
    return (o.method === 'gold' ? 'Gold, ' + o.iterations + ' iterations' : (o.method === 'fisk' ? 'Fisk' : 'Tikhonov') + ', λ = ' + fmt(o.lambda)) +
      ', data ' + { both: 'Zr and Zi', im: 'Zi', re: 'Zr' }[o.source];
  }

  // DRT of every selected dataset with the current settings, saved to a text file. The work runs in slices with the
  // busy state set; finish() always clears it, also when something unexpected throws, so the program cannot stay busy.
  function saveSelected() {
    var list = Y.state.selected();
    if (!list.length) { Y.ui.toast('Select one or more datasets first.', 'warn'); return; }
    if (S.busy) { Y.ui.toast('A fit is running. Wait for it to finish or press Stop.', 'warn'); return; }
    var o = opts(), i = 0, items = [], bad = 0;
    function finish(err) {
      Y.state.setBusy(false); Y.ui.progress(0, 0);
      try {
        if (err) throw err;
        if (!items.length) { Y.ui.toast('The DRT could not be saved: none could be computed, see Log.', 'err'); return; }
        Y.writers.download('yappari_drt_' + Y.writers.fileStamp() + '.txt', Y.writers.drtText(items, S.settings.sep, describe(o), Y.writers.decimalMark(S.settings.decimal, S.settings.sep)));
      } catch (e) { Y.ui.toast('The DRT could not be saved: ' + ((e && e.message) || e), 'err'); return; }
      Y.ui.toast('Saved the DRT of ' + items.length + ' dataset' + (items.length === 1 ? '' : 's') + ' (' + describe(o) + ')' +
        (bad ? '; ' + bad + ' not possible, see Log' : '') + '.', bad ? 'warn' : 'ok');
    }
    Y.ui.progress(0, list.length); Y.state.setBusy(true);
    (function chunk() {
      try {
        var t = performance.now();
        while (i < list.length && performance.now() - t < 40) {
          try {
            list[i].drt = calc(list[i], o); items.push({ name: list[i].name, r: list[i].drt, norm: list[i].norm });
            if (list[i].drt.inductive) Y.ui.log(list[i].name + ' (DRT): ' + inductiveNote(list[i].drt), 'warn');
          }
          catch (e) { bad++; Y.ui.log(list[i].name + ': ' + e.message, 'warn'); }
          i++;
        }
        Y.ui.progress(i, list.length);
      } catch (e) { finish(e); return; }
      if (i < list.length) setTimeout(chunk, 0); else finish(null);
    })();
  }

  function nearestIndex(values, x) {
    var b = 0;
    values.forEach(function (v, k) { if (Math.abs(Math.log(v / x)) < Math.abs(Math.log(values[b] / x))) b = k; });
    return b;
  }

  function searchDialog() {
    var ds = Y.state.first();
    if (!ds) { Y.ui.toast('Select a dataset first.', 'warn'); return; }
    var o = opts(), isGold = gold(), values = Y.drt.scanValues(o.method, isGold ? 25 : 31), sc;
    try { sc = Y.drt.scanner(Y.state.analysisData(ds), o, values); } catch (e) { Y.ui.toast(ds.name + ': ' + e.message, 'err'); return; }
    var body = document.createElement('div'), closed = false, chosen = -1, plot = null, what = isGold ? 'number of iterations' : 'λ';
    body.innerHTML = '<p class="intro">' + esc(ds.name) + ': misfit of the DRT and re–im cross-validation (Zr predicted by a DRT of Zi alone), both rms and relative to |Z|, for each ' +
      what + '. The suggestion is the strongest regularisation whose misfit stays within 10 % of the best one. Click the plot to choose another value.</p>' +
      '<div class="dlg-plot" id="scan-plot"></div><p class="scan-msg" id="scan-msg">Computing…</p>';
    function draw() {
      var C = Y.theme.get().drt, res = sc.result, err = Array.from(res.err, function (v) { return 100 * v; }), cv = Array.from(res.cv, function (v) { return 100 * v; });
      var all = err.concat(cv).filter(function (v) { return v > 0 && isFinite(v); });
      var lo = Math.min.apply(null, all), hi = Math.max.apply(null, all), series = [
        { name: 'misfit', group: 'e', x: values, y: err, color: C.misfit, mode: 'lines', legend: true },
        { name: 'misfit', group: 'e', x: values, y: err, color: C.misfit, mode: 'markers', hover: true },
        { name: 're–im cross-validation', group: 'c', x: values, y: cv, color: C.cv, mode: 'lines', legend: true },
        { name: 're–im cross-validation', group: 'c', x: values, y: cv, color: C.cv, mode: 'markers', hover: true }];
      if (chosen >= 0) series.push({ name: 'chosen', group: 'x', x: [values[chosen], values[chosen]], y: [lo, hi], color: C.chosen, mode: 'lines', width: 1.5, legend: true });
      plot.setSeries(series, true);
      $('#scan-msg').textContent = chosen >= 0 ? 'Chosen: ' + (isGold ? values[chosen] + ' iterations' : 'λ = ' + fmt(values[chosen])) + ', misfit ' + err[chosen].toFixed(2) + ' %.' : '';
    }
    Y.ui.modal({
      title: isGold ? 'Search the number of Gold iterations' : 'Search the regularisation parameter λ', size: 'xl', body: body,
      buttons: [{ label: 'Cancel', value: null }, { label: 'Use this value', primary: true, value: function () { return chosen >= 0 ? values[chosen] : null; } }],
      onOpen: function () {
        plot = new Y.Plot2D($('#scan-plot'), { xlog: true, ylog: true, xlabel: isGold ? 'iterations' : 'λ', ylabel: 'rms /%', legendMax: 4,
          tooltip: function (s, i) { return esc(s.name) + ': ' + fmt(s.y[i]) + ' % at ' + fmt(s.x[i]); },
          onClick: function (x) { if (x > 0 && sc.result.err.every(function (v) { return v === v; })) { chosen = nearestIndex(values, x); draw(); } } });
        var k = 0;
        (function step() {
          if (closed) return;
          var t = performance.now();
          while (k < sc.total && performance.now() - t < 60) { sc.step(k); k++; }
          $('#scan-msg').textContent = 'Computing… ' + Math.round(100 * k / sc.total) + ' %';
          if (k < sc.total) { setTimeout(step, 0); return; }
          chosen = Y.drt.bestIndex(sc.result, o.method);
          draw();
        })();
      }
    }).then(function (v) {
      closed = true;
      if (plot) plot.destroy();
      if (v == null) return;
      Y.state.setSetting('drtAuto', false);                // a chosen value: Auto would replace it
      Y.state.setSetting(isGold ? 'drtIter' : 'drtLambda', Math.log10(v));
      syncControls(); schedule(true);
      Y.ui.toast('DRT ' + (isGold ? 'iterations set to ' + v : 'λ set to ' + fmt(v)) + '. Auto is off.', 'ok');
    });
  }

  function matches(r, o) {
    return !!r && r.method === o.method && r.source === o.source && !!r.skipMasked === !!S.settings.analysisMasked &&
      (o.method === 'gold' ? r.iterations === o.iterations : Math.abs(r.lambda - o.lambda) <= 1e-12 * o.lambda);
  }
  function ensure(ds) {
    var o = opts();
    if (!matches(ds.drt, o)) ds.drt = calc(ds, o);
    return ds.drt;
  }

  return { init: init, show: show, plots: function () { return P.res ? [P.res, P.g, P.z] : []; },
           ensure: ensure, saveSelected: saveSelected, searchDialog: searchDialog };
})();
