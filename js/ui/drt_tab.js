/*  DRT tab: distribution of relaxation times of the dataset shown in Parameters (the one browsed to with ← →, else the
 *  first selected; Y.state.first), as in Yappari 5.1, recomputed when
 *  the dataset, the method, the data used or the regularisation changes. Auto (on by default, Tikhonov only) takes for each dataset the λ that
 *  Search λ suggests for it (Y.drt.suggest); a λ set by the user, with the slider, typed or from Search λ, turns it off. Save DRT
 *  computes every selected dataset and writes them to a text file.
 *  Gold takes about a second for each dataset: the one shown is computed in the window, the other selected ones in the workers
 *  (Y.pool.drtMany), each drawn as it arrives; they wait while a fit or another task uses the workers.
 *  A summary line under the toolbar, in every view, gives the misfit, R∞, Rpol and number of peaks of that dataset,
 *  says which views show it alone, and names those of the datasets computed whose DRT is not possible, with the reason;
 *  a warning under it (role alert: a large misfit, an arc that goes on outside the measured window, −Zi that rises again at the lowest frequencies, inductive points) is rewritten only when its text changes, so it is not read out again at every redraw.
 *  Residuals are signed, Z − Z drt, absolute or relative to |Z| as the Residuals setting says, on a linear axis.
 *  The peaks of the table are marked on the g plot of that dataset: a dot on g at the τ of the peak,
 *  a dashed line down to the axis, and its frequency (its τ on the τ axis), without its number in the table; a ? after it marks those below 5 % of Rpol.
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
  function auto() { return !gold() && S.settings.drtAuto; }
  // auto: λ is found for each dataset, and lambda is the one that applies without Auto
  function opts() {
    var st = S.settings;
    return { method: st.drtMethod, source: st.drtSource, auto: auto(), lambda: Math.pow(10, st.drtLambda), iterations: Math.round(Math.pow(10, st.drtIter)) };
  }
  // DRT of a dataset, on the points analyses use (without the masked ones when the setting says so). With Auto, the λ of a result that still holds is
  // used again (ds.drt is null once the data have changed): finding it takes longer than the DRT itself
  function calc(ds, o) {
    if (o.method === 'gold' && matches(ds.drt, o)) return ds.drt;                 // Gold is slow: a result that still holds is not computed again
    var data = Y.state.analysisData(ds), q = o.auto ? Object.assign({}, o, { lambda: matches(ds.drt, o) ? ds.drt.lambda : Y.drt.suggest(data, o) }) : o;
    return mark(Y.drt.compute(data, q), o, S.settings.analysisMasked);
  }
  // how a result was made, besides what it says itself (see matches)
  function mark(r, o, skip) { r.auto = o.auto; r.skipMasked = !!skip; return r; }
  // what inductive points mean for the DRT
  function inductiveNote(r) {
    var q = r.inductive;
    var leave = 'delete those points, or turn on “Analyses leave out masked points” (Settings tab, Analysis) and mask them.';
    return q.n + ' points are inductive (Zi > 0' + (q.low ? ', at the low-frequency end: an inductive loop' : '') + (q.high ? (q.low ? ' and' : ',') + ' at the high-frequency end: lead inductance' : '') +
      '). The DRT has no inductive term, so it cannot describe them and they distort g and R∞: ' +
      (q.low ? 'do not read the distribution in that range' + (q.high ? ', and ' + leave : '.') : q.high ? leave :
       'do not read the distribution at their frequencies, or ' + leave);
  }
  // what to know before the numbers of a DRT are used, in full sentences; '' when nothing is wrong. Without values that change with every
  // step of λ, so that the alert is not read out again at each of them
  function cautions(r) {
    var out = [];
    if (r.poor) out.push('The misfit is above 5 %: this distribution does not describe the data, so do not use R∞, Rpol and the peaks. Reasons can be a blocking electrode, inductive points, ' +
      (r.method === 'gold' ? 'too few iterations (Search iterations…)' : 'too large a λ (Search λ…)') + ', noise, or data that drifted (Kramers–Kronig test).');
    if (r.open.low) out.push('More than 10 % of Rpol lies in the last half decade of τ: an arc, a diffusion or a blocking electrode goes on below the lowest frequency, so Rpol and the peaks there are not reliable.');
    else if (r.open.rises) out.push('−Zi rises again towards the lowest frequency: a slow arc, a diffusion or a blocking electrode is measured only in part, so Rpol leaves out the rest of it and can be far too small.');
    if (r.open.high) out.push('More than 10 % of Rpol lies in the first half decade of τ: an arc goes on above the highest frequency, so R∞, Rpol and the peaks there are not reliable.');
    if (r.inductive) out.push(inductiveNote(r));
    return out.join(' ');
  }
  // log10 of the λ in use (or of the Gold iterations): with Auto, that of the dataset shown once it is computed
  function level() {
    var o = opts();
    if (gold()) return S.settings.drtIter;
    return o.auto && current && current.ds === Y.state.first() && matches(current.r, o) ? Math.log10(current.r.lambda) : S.settings.drtLambda;
  }
  function parText() { return gold() ? String(Math.round(Math.pow(10, level()))) : fmt(Math.pow(10, level())); }

  // Slider ranges, log10 of λ (1e-6 to 1) and of the Gold iterations (100 to 100 000). A value outside them, typed or
  // from a settings or project file, widens the range of its slider to whole decades around it (within
  // Y.state.LIMITS) for the rest of the session, so the slider always shows the value in use.
  var RANGE = { lambda: [-6, 0], gold: [2, 5] };
  function widen(r, v, lim) {
    if (!isFinite(v)) return r;
    return [v < r[0] ? Math.max(lim[0], Math.floor(v)) : r[0], v > r[1] ? Math.min(lim[1], Math.ceil(v)) : r[1]];
  }
  function syncControls() {
    var st = S.settings, sl = $('#drt-slider'), L = Y.state.LIMITS, k = gold() ? 'gold' : 'lambda', v = level();
    $('#drt-method').value = st.drtMethod; $('#drt-source').value = st.drtSource; $('#drt-x').value = st.drtX;
    RANGE[k] = widen(RANGE[k], v, gold() ? [0, Math.log10(L.goldIter)] : L.lambdaLog);
    sl.min = RANGE[k][0]; sl.max = RANGE[k][1]; sl.step = 0.05; sl.value = v;
    $('#drt-par-name').textContent = gold() ? 'Iterations' : 'λ';
    sl.setAttribute('aria-label', gold() ? 'Gold iterations, power of ten' : 'Regularisation λ, power of ten');
    sl.setAttribute('aria-valuetext', parText() + (auto() ? ', chosen from the data' : ''));          // the value itself, not its logarithm
    $('#drt-auto').checked = st.drtAuto; $('#drt-auto').parentNode.hidden = gold();
    $('#drt-par').setAttribute('aria-label', gold() ? 'Gold iterations' : 'Regularisation λ');
    if (document.activeElement !== $('#drt-par')) $('#drt-par').value = parText();
    $('#drt-search').textContent = gold() ? 'Search iterations…' : 'Search λ…';
  }

  function tipG(s, i) {
    var r = s.r;
    return r ? '<b>' + esc(s.name) + '</b><br>τ = ' + fmt(r.tau[i]) + ' s, 1/(2πτ) = ' + Y.plots.fmtF(1 / (2 * Math.PI * r.tau[i]), 4) + '<br>g = ' + fmt(r.g[i]) : '';
  }
  function tipZ(s, i) {
    var f = s.fq ? s.fq[i] : s.x[i];
    return esc(s.name || '') + '<br>f = ' + Y.plots.fmtF(f, 4) + ', τ = 1/(2πf) = ' + fmt(1 / (2 * Math.PI * f)) + ' s<br>' + fmt(s.y[i]) + ' ' + (s.unit || 'Ω');
  }
  // the three plots share one axis: frequency (g placed at f = 1/(2πτ)) or time constant (spectra at τ = 1/(2πf))
  function xLabel() { return S.settings.drtX === 'tau' ? 'τ /s' : 'f /Hz'; }

  function init() {
    P.res = new Y.Plot2D($('#drt-res'), { xlog: true, xlabel: 'f /Hz', ylabel: residLabel(), legendMax: 3, tooltip: tipZ });
    // g is normalised to an area of 1 over ln τ (Y.drt); Rpol, in the summary line, gives its scale
    P.g = new Y.Plot2D($('#drt-g'), { xlog: true, xlabel: 'f /Hz', ylabel: 'g, area 1', legend: false, legendMax: 12, tooltip: tipG, empty: 'Select a dataset.' });
    P.z = new Y.Plot2D($('#drt-z'), { xlog: true, xlabel: 'f /Hz', ylabel: 'Zr, −Zi /Ω', legendMax: 4, tooltip: tipZ });
    var trio = [P.res, P.g, P.z];
    trio.forEach(function (a) { a.o.onSeriesKey = function () { Y.plots.seriesDialog('drt'); }; });   // L: show or hide series
    trio.forEach(function (a) {
      // the others follow the x range and the autoscale state (setXView alone turns autoscale off, so a reset of
      // one plot would leave the others frozen on their old view as λ or the data change)
      a.o.onView = function (v) {
        trio.forEach(function (b) {
          if (b === a) return;
          b.setXView(v.x0, v.x1);
          b.auto = a.auto;
        });
      };
    });
    function set(key, val) { Y.state.setSetting(key, val); syncControls(); schedule(); }
    $('#drt-method').addEventListener('change', function (e) { set('drtMethod', e.target.value); });
    $('#drt-source').addEventListener('change', function (e) { set('drtSource', e.target.value); });
    $('#drt-x').addEventListener('change', function (e) { Y.state.setSetting('drtX', e.target.value); [P.res, P.g, P.z].forEach(function (p) { p.setOptions({ xlabel: xLabel() }); }); render(true); });
    // a λ set by the user applies to every dataset: Auto goes off
    function setLevel(v) { if (auto()) Y.state.setSetting('drtAuto', false); set(gold() ? 'drtIter' : 'drtLambda', v); }
    $('#drt-slider').addEventListener('input', function (e) { setLevel(+e.target.value); });
    // switched off, the λ shown stays and applies to every dataset
    $('#drt-auto').addEventListener('change', function (e) { var v = level(); if (!e.target.checked) Y.state.setSetting('drtLambda', v); set('drtAuto', e.target.checked); });
    // typed value: Gold iterations from 1 to LIMITS.goldIter, λ from 1e-12 to 1000 (Y.state.LIMITS); outside the
    // slider's range, the slider is widened to it (syncControls)
    $('#drt-par').addEventListener('change', function (e) {
      var v = Y.ui.parseNum(e.target.value), L = Y.state.LIMITS, lg = Math.log10(v);
      var ok = gold() ? v >= 1 && v <= L.goldIter : lg >= L.lambdaLog[0] && lg <= L.lambdaLog[1];
      if (!ok) {
        Y.ui.toast(gold() ? 'Gold iterations: enter a number from 1 to ' + L.goldIter + '.' :
          'λ: enter a number from 1E' + L.lambdaLog[0] + ' to 1E' + L.lambdaLog[1] + '.', 'warn');
        e.target.value = parText();                       // the value in use, also while the field keeps the focus (Enter)
        return;
      }
      setLevel(lg);
    });
    $('#drt-search').addEventListener('click', searchDialog);
    $('#drt-all').addEventListener('click', saveSelected);
    // stopOthers: a result of the workers is never kept for data, a selection or settings that have changed since
    ['selection', 'data', 'datasets'].forEach(function (ev) { Y.bus.on(ev, function () { stopOthers(); if (visible()) schedule(); }); });
    // the workers belong to the task that starts; the distributions still to compute follow when it has ended
    Y.bus.on('busy', function (b) {
      if (!b) { if (visible() && current && current.wait) schedule(); return; }
      stopOthers();
      if (current && current.wait && !current.held) { current.held = true; if (visible()) render(false); }
    });
    Y.bus.on('settings', function (k) {
      if (k === '*' || k === 'analysisMasked') { stopOthers(); syncControls(); if (visible()) schedule(); }
      else if (k === 'resid' && current) {                    // another unit of y: the x range that the user chose stays
        render(false);
        if (P.res.view && !P.res.auto) P.res.setXView(P.res.view.x0, P.res.view.x1);
      }
    });
    Y.bus.on('theme', function () { if (current) render(false); });
    [P.res, P.g, P.z].forEach(function (p) { p.setOptions({ xlabel: xLabel() }); });
    syncControls();
  }

  // the residual axis: absolute in Ω, or % of |Z| (Settings, Residuals)
  function rel() { return S.settings.resid === 'rel'; }
  function residLabel() { return 'Z − Z drt /' + (rel() ? '%|Z|' : 'Ω'); }
  function residual(exp, drt, zr, zi) {
    return Float64Array.from(exp, function (v, k) { var d = v - drt[k]; return rel() ? 100 * d / Math.hypot(zr[k], zi[k]) : d; });
  }
  // the line under the toolbar, seen in every view
  // the warning keeps one alert region: written only when its text changes, so a redraw does not read it out again
  function summary(text, warn) {
    var el = $('#drt-sum'), line = el.querySelector('.sum'), alert = el.querySelector('.warn');
    if (!line) {
      line = document.createElement('p'); line.className = 'sum';
      alert = document.createElement('p'); alert.className = 'warn'; alert.setAttribute('role', 'alert');
      el.textContent = ''; el.appendChild(line); el.appendChild(alert);
    }
    text = text || ''; warn = text && warn || '';
    if (line.textContent !== text) line.textContent = text;
    if (alert.textContent !== warn) alert.textContent = warn;
    line.hidden = !text; alert.hidden = !warn;
  }
  var NO_DATA = 'No data yet. Use File, drop files on this window, or type demo in the command line below.';

  function visible() { var p = $('#pane-drt'); return !!p && p.classList.contains('on'); }
  function show() { syncControls(); schedule(true); }
  function schedule(now) { stopOthers(); clearTimeout(timer); timer = setTimeout(update, now ? 0 : (gold() ? 300 : 60)); }

  // The distributions of the selected datasets (as many as the plots draw, at most 12) are drawn in the dataset colours;
  // spectra, residuals and peaks are those of the dataset shown in
  // Parameters. That dataset is computed and drawn at once; the others are computed afterwards in short slices, so a large
  // selection does not block the window. A newer update (selection, method, λ ...) cancels the slices still to run.
  // Gold, about a second for each dataset: the others are computed in the workers (bg) and drawn as they arrive, unless a
  // fit or another task is running; a result that still holds (matches) is used again.
  var MAX_OVERLAY = 12, gen = 0, bg = null;
  function stopOthers() { var b = bg; bg = null; if (b) b.cancel(); }
  function update() {
    stopOthers();
    var my = ++gen, sel = Y.plots.plotted(), ds = Y.state.first() || sel[0], n = S.sel.size;
    if (!ds) { current = null; lastId = null; clear('Select one or more datasets to see their distribution of relaxation times.'); return; }
    var o = opts(), rest = sel.filter(function (d) { return d !== ds; });
    var isGold = o.method === 'gold', list = [ds].concat(rest).slice(0, Math.min(MAX_OVERLAY, sel.length)), all = [], none = [], t0 = performance.now(), i = 1, wait = 0;
    try { ds.drt = calc(ds, o); all.push({ ds: ds, r: ds.drt }); }
    catch (e) { current = null; lastId = null; clear(ds.name + ': ' + Y.ui.sentence(e.message)); return; }
    var key = list.map(function (d) { return d.id + ' ' + Y.state.scaleKey(d); }).join(','), fresh = key !== lastId;   // same datasets on the same scale: keep the zoom
    lastId = key;
    function show() {
      // the values and counts written with the plots are kept as they were for this result: the page stays live.
      // r: the data of ds may have changed while the others were computed, and ds.drt is null then.
      // gold: its method; n: the number of datasets selected; most: the number drawn at most, when more are selected (0
      // until all of these are computed); none: those without a DRT, and why; wait: how many Gold has still to compute; held: a task that runs keeps them waiting
      current = { ds: ds, r: all[0].r, gold: isGold, n: n, wait: wait, held: wait > 0 && !!S.busy, all: all.slice(), most: i >= list.length && list.length < n ? list.length : 0, none: none.slice(), ms: performance.now() - t0 };
      render(fresh);
      syncControls();                                     // Auto: the λ found for this dataset
    }
    if (isGold) { others(); return; }
    if (list.length > 1) show();
    (function more() {
      if (my !== gen) return;
      var t = performance.now();
      while (i < list.length && performance.now() - t < 30) {
        var d = list[i++];
        try { d.drt = calc(d, o); all.push({ ds: d, r: d.drt }); } catch (e) { none.push({ name: d.name, why: e.message }); }
      }
      if (i < list.length) setTimeout(more, 0); else show();
    })();
    // Gold: the other datasets, in the order of the list whatever the order of the results
    function others() {
      var first = all[0], skip = S.settings.analysisMasked, got = new Map(), why = new Map();
      var todo = list.slice(1).filter(function (d) { if (!matches(d.drt, o)) return true; got.set(d.id, d.drt); return false; });
      function draw() {
        all = [first]; none = [];
        list.slice(1).forEach(function (d) {
          if (got.has(d.id)) all.push({ ds: d, r: got.get(d.id) }); else if (why.has(d.id)) none.push({ name: d.name, why: why.get(d.id) });
        });
        wait = list.length - 1 - got.size - why.size; i = list.length - wait;
        show();
      }
      draw();
      if (!todo.length || S.busy) return;
      var jobs = todo.map(function (d) { var q = Y.state.analysisData(d); return { id: d.id, data: { f: q.f, zr: q.zr, zi: q.zi }, o: o }; });
      var run = bg = Y.pool.drtMany(jobs, function (r, k) {
        if (my !== gen) return;                            // a run that was stopped gives no result (Y.pool)
        var d = todo[k];
        if (r.ok) got.set(d.id, d.drt = mark(r.drt, o, skip)); else { d.drt = null; why.set(d.id, r.msg); }
        draw();
      });
      run.promise.then(function () { if (bg === run) bg = null; }, function (e) { if (bg === run) bg = null; Y.ui.log('DRT: ' + Y.ui.sentence((e && e.message) || String(e)), 'warn'); });
    }
  }
  // msg: why nothing is shown (no selection, or the error of the DRT), also written on the empty plots
  function clear(msg) {
    P.res.o.ylabel = residLabel();
    P.g.notes = [];                                       // no peak markers of a distribution no longer shown
    [P.res, P.g, P.z].forEach(function (p) { p.o.xlabel = xLabel(); p.o.empty = S.datasets.length ? msg : NO_DATA; p.setSeries([]); });
    $('#drt-peaks').innerHTML = '<p class="hint">' + esc(msg) + '</p>';
    summary(S.datasets.length ? msg : '');
  }
  function neg(a) { return Float64Array.from(a, function (v) { return -v; }); }
  // the datasets computed that have no DRT, by reason, up to three names each
  function without(none) {
    var by = new Map();
    none.forEach(function (d) { by.set(d.why, (by.get(d.why) || []).concat(d.name)); });
    return Array.from(by, function (e) {
      var nm = e[1];
      return ' No DRT of ' + nm.slice(0, 3).join(', ') + (nm.length > 3 ? ' and ' + (nm.length - 3) + ' more' : '') + ': ' + e[0] + '.';
    }).join('');
  }

  function render(auto) {
    if (!current) return;
    var r = current.r, xf = S.settings.drtX !== 'tau', multi = current.all.length > 1, name = current.ds.name, C = Y.theme.get().drt;
    var xs = xf ? r.f : Float64Array.from(r.f, function (f) { return 1 / (2 * Math.PI * f); });
    P.res.o.ylabel = residLabel();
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
    var ru = rel() ? '%' : 'Ω';
    P.res.setSeries([
      { name: 'Zr − Zr drt', group: 'r', x: xs, fq: r.f, y: residual(r.zrExp, r.zr, r.zrExp, r.ziExp), color: C.zr, mode: 'markers', hover: true, legend: true, size: 3, unit: ru },
      { name: 'Zi − Zi drt', group: 'i', x: xs, fq: r.f, y: residual(r.ziExp, r.zi, r.zrExp, r.ziExp), color: C.zi, mode: 'markers', hover: true, legend: true, size: 3, unit: ru }], !auto);
    var rows = r.peaks.map(function (p, k) {
      return '<tr><td>' + (k + 1) + (p.small ? ' ?' : '') + '</td><td>' + fmt(p.f) + '</td><td>' + fmt(p.tau) + '</td><td>' + fmt(p.R) + '</td><td>' + fmt(p.C) + '</td><td>' + (100 * p.share).toFixed(1) + ' %</td></tr>';
    }).join('');
    var n = current.n, np = r.peaks.length, none = current.none, ns = r.peaks.filter(function (p) { return p.small; }).length;
    var others = multi ? ' The spectrum, residuals and peaks are those of ' + name + ' (shown in Parameters), one of ' + n + ' selected datasets; g shows ' +
      (current.most || none.length || current.wait ? current.all.length + ' of them' : 'all ' + current.all.length) + (current.most ? ' (at most ' + current.most + ' are drawn at once).' : '.') :
      current.most ? ' g shows only ' + name + ', one of ' + n + ' selected datasets (at most ' + current.most + (current.most === 1 ? ' is' : ' are') + ' drawn at once).' : '';
    if (current.wait) others += ' Gold is slow: the distribution' + (current.wait === 1 ? ' of 1 more dataset follows' : 's of ' + current.wait + ' more datasets follow') + (current.held ? ' when the task that is running has ended.' : '.');
    summary(name + ': misfit ' + (100 * r.err).toFixed(2) + ' % rms' + (current.gold ? '' : ' at λ = ' + fmt(r.lambda) + (r.auto ? ' (Auto)' : '')) + ', R∞ = ' + fmt(r.rinf) + ' Ω, Rpol = ' + fmt(r.rpol) + ' Ω, ' +
      (np ? np + (np === 1 ? ' peak' : ' peaks') + (ns ? ', ' + ns + ' of them below 5 % of Rpol.' : '.') : 'no peak.') + others + without(none), cautions(r) && name + ': ' + cautions(r));
    $('#drt-peaks').innerHTML = '<table class="grid compact"><thead><tr><th>Peaks of ' + esc(name) + '</th><th>1/(2πτ) /Hz</th><th>τ /s</th><th>R /Ω</th><th>C = τ/R /F</th><th>of Rpol</th></tr></thead><tbody>' +
      (rows || '<tr><td colspan="6">No peak</td></tr>') + '</tbody></table><p class="hint">R∞ ' +
      (r.source === 'im' ? 'is the mean of what remains of Zr, each point weighted by 1/|Z|²' : 'is fitted with g') + ', Rpol is the area of the distribution before it is normalised to 1. ' + r.f.length + ' points, ' + r.tau.length + ' τ values, ' +
      Math.round(current.ms) + ' ms. R and C of each peak are estimates, useful as start values.' +
      (ns ? ' A peak marked ? has less than 5 % of Rpol: noise and the wide arc of a Q make such peaks, too.' : '') + '</p>';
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
  // the peak markers of the g plot: each with the frequency of its peak, or its τ on the τ axis, which the peaks table has too (not its number there);
  // a ? after it for a peak below 5 % of Rpol
  function peakNotes(r, xf, color, group) {
    return r.peaks.map(function (p) {
      return { x: xf ? p.f : p.tau, y: gAt(r, p.tau), color: color, ink: Y.theme.get().ink, group: group, drop: true,
               text: (xf ? Y.plots.fmtF(p.f, 3) : fmt(p.tau) + ' s') + (p.small ? ' ?' : '') };
    }).filter(function (nt) { return isFinite(nt.y); });
  }

  function describe(o) {
    return (o.method === 'gold' ? 'Gold, ' + o.iterations + (o.iterations === 1 ? ' iteration' : ' iterations') : 'Tikhonov, λ ' + (o.auto ? 'chosen for each dataset from its data' : '= ' + fmt(o.lambda))) +
      ', data ' + { both: 'Zr and Zi', im: 'Zi', re: 'Zr' }[o.source];
  }

  // DRT of these datasets with the current settings, in the workers (Y.pool.drtMany), with the progress bar and Stop. What to know of each goes to
  // the Log. Resolves to { items: [{ id, name, r }], bad: how many have none, stopped, error }
  async function computeAll(list) {
    var o = opts(), skip = S.settings.analysisMasked, items = [], bad = 0, error = null, run = null, why = new Map();
    // got: the results by dataset. Those kept with the datasets can be of other settings by the end, as the page stays live
    var got = new Map(), todo = list.filter(function (ds) { if (!matches(ds.drt, o)) return true; got.set(ds.id, ds.drt); return false; });
    var jobs = todo.map(function (ds) {
      var d = Y.state.analysisData(ds);
      return { id: ds.id, data: { f: d.f, zr: d.zr, zi: d.zi }, o: o };
    });
    if (jobs.length) {
      Y.state.setBusy(true, 'the DRT', function () { if (run) run.cancel(); });
      Y.ui.progress(0, jobs.length);
      try {
        run = Y.pool.drtMany(jobs, function (r, i) {
          if (r.ok) got.set(todo[i].id, todo[i].drt = mark(r.drt, o, skip)); else { todo[i].drt = null; why.set(todo[i].id, r.msg); }
        }, Y.ui.progress);
        await run.promise;
      } catch (e) { error = e; } finally { Y.state.setBusy(false); Y.ui.progress(0, 0); }
    }
    var stopped = !!run && !error && run.stopped();
    if (!stopped && !error) list.forEach(function (ds) {
      if (why.has(ds.id)) { bad++; Y.ui.log(ds.name + ' (DRT): ' + Y.ui.sentence(why.get(ds.id)), 'warn'); return; }
      var r = got.get(ds.id);
      items.push({ id: ds.id, name: ds.name, r: r });
      if (cautions(r)) Y.ui.log(ds.name + ' (DRT): ' + cautions(r), 'warn');
    });
    return { items: items, bad: bad, stopped: stopped, error: error };
  }
  // DRT of every selected dataset, saved to a text file
  async function saveSelected() {
    var list = Y.state.selected();
    if (!list.length) { Y.ui.toast('Select one or more datasets first.', 'warn'); return; }
    if (S.busy) { Y.ui.toast(Y.state.busyText(), 'warn'); return; }
    var how = describe(opts()), done = await computeAll(list), items = done.items;
    if (done.stopped) { Y.ui.toast('The DRT was stopped. No file was saved.', 'warn'); return; }
    try {
      if (done.error) throw done.error;
      if (!items.length) { Y.ui.toast('The DRT could not be saved: none could be computed, see Log.', 'err'); return; }
      Y.writers.download('yappari_drt_' + Y.writers.fileStamp() + '.txt', Y.writers.drtText(items, S.settings.sep, how, Y.writers.decimalMark(S.settings.decimal, S.settings.sep)));
    } catch (e) {
      Y.ui.toast('The DRT could not be saved: ' + (e instanceof RangeError ? 'the text is longer than 512 MB, the longest that Chrome and Edge can hold. Save fewer datasets at a time.' : Y.ui.sentence((e && e.message) || String(e))), 'err');
      return;
    }
    Y.ui.toast('Saved the DRT of ' + items.length + ' dataset' + (items.length === 1 ? '' : 's') + ' (' + how + ')' +
      (done.bad ? '; ' + done.bad + ' not possible, see Log' : '') + '.', done.bad ? 'warn' : 'ok');
  }

  function nearestIndex(values, x) {
    var b = 0;
    values.forEach(function (v, k) { if (Math.abs(Math.log(v / x)) < Math.abs(Math.log(values[b] / x))) b = k; });
    return b;
  }

  function searchDialog() {
    var ds = Y.state.first();
    if (!ds) { Y.ui.toast('Select a dataset first.', 'warn'); return; }
    var o = opts(), isGold = gold(), values = Y.drt.scanValues(o.method, isGold ? 25 : Y.drt.SCAN), sc;
    try { sc = Y.drt.scanner(Y.state.analysisData(ds), o, values); } catch (e) { Y.ui.toast(ds.name + ': ' + Y.ui.sentence(e.message), 'err'); return; }
    var body = document.createElement('div'), closed = false, chosen = -1, plot = null, use = null, what = isGold ? 'number of iterations' : 'λ';
    body.innerHTML = '<p class="intro">' + esc(ds.name) + ': misfit of the DRT and re–im cross-validation (Zr predicted by a DRT of Zi alone), both rms and relative to |Z|, for each ' +
      what + '. The suggestion is the strongest regularisation whose misfit stays within 5 % of the best one and at most 0.05 percentage point above it. Click the plot to choose another value.' +
      (isGold ? '' : ' <i>Auto</i> uses the suggestion of each dataset; <i>Use this value</i> sets one λ for all of them.') + '</p>' +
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
        use = $('#dlg .btns button.primary');
        Y.ui.able(use, 'The search is still running. Wait for it to finish.');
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
          Y.ui.able(use, '');
          draw();
        })();
      }
    }).then(function (v) {
      closed = true;
      if (plot) plot.destroy();
      if (v == null) return;
      if (!isGold) Y.state.setSetting('drtAuto', false);
      Y.state.setSetting(isGold ? 'drtIter' : 'drtLambda', Math.log10(v));
      syncControls(); schedule(true);
      Y.ui.toast('DRT ' + (isGold ? 'iterations set to ' + v + '.' : 'λ set to ' + fmt(v) + ' for all datasets; Auto is off.'), 'ok');
    });
  }

  function matches(r, o) {
    return !!r && r.method === o.method && r.source === o.source && !!r.auto === o.auto && !!r.skipMasked === !!S.settings.analysisMasked &&
      (o.method === 'gold' ? r.iterations === o.iterations : o.auto || Math.abs(r.lambda - o.lambda) <= 1e-12 * o.lambda);
  }

  saveSelected = Y.ui.guard(saveSelected); searchDialog = Y.ui.guard(searchDialog);
  return { init: init, show: show, plots: function () { return P.res ? [P.res, P.g, P.z] : []; },
           computeAll: computeAll, cautions: cautions, saveSelected: saveSelected, searchDialog: searchDialog };
})();
