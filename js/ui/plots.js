/*  The plot tabs. Only the visible tab is redrawn; the others are marked dirty.
 *  Selected datasets are decimated to "max plots" for display (all selected ones are still used in
 *  calculations, as in Yappari). Model lines are smooth curves; residuals use the model at the data points.
 *  The two plots of a view share one frequency range, and a curve hidden on one is hidden on the other.
 *  Limits: with Autoscale (settings.plotAuto, one switch for all 2D views) each redraw takes them from the points
 *  (frame); without, they are held (drawView). A view that is due takes them once more at its next redraw, unless the
 *  user has zoomed it and it still has the same data.
 */
Y.plots = (function () {
  'use strict';
  // the plots of each 2D view, from top to bottom
  var VIEWS = { nyq: ['nyq'], zr: ['zr', 'zrRes'], zi: ['zi', 'ziRes'], bode: ['mod', 'ph'], modulus: ['nzi', 'mim'], perm: ['eps', 'sig'] };
  function everyView() { return { nyq: true, zr: true, zi: true, bode: true, modulus: true, perm: true, d3: true }; }
  var S = Y.state.S, P = {}, current = 'nyq', raf = 0;
  // dirty: to be redrawn when shown. due: Autoscale was on when the view was drawn last or since (even for a moment, in
  // another view), no dataset with points was selected since, or every dataset was replaced. resetLegend: to show the
  // curves hidden in its legend again
  var dirty = everyView(), due = everyView(), resetLegend = everyView();
  // the data of each view when it was drawn last (its datasets, and the range of the measured points of each plot), and the
  // data the user zoomed or panned it on, null while its limits are those taken from the points
  var drawnData = {}, zoomed = {};
  // the plot used last (zoom, pan or click) of each view: its rectangle counts for masking and deleting points
  var lastPlot = { nyq: 'nyq', zr: 'zr', zi: 'zi', bode: 'mod', modulus: 'nzi', perm: 'eps' };

  function $(s) { return document.querySelector(s); }
  // dataset colours, in turn, from --series-1, --series-2 ... of style.css; colorVar gives the CSS form for HTML
  function color(ds, theme) { var p = Y.theme.get(theme).series; return p[(ds.look - 1) % p.length]; }
  function colorVar(ds) { return Y.theme.seriesVar(ds.look - 1); }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  function fmtF(f, digits) {
    var u = [[1e6, 'MHz'], [1e3, 'kHz'], [1, 'Hz'], [1e-3, 'mHz'], [1e-6, 'µHz']];
    for (var i = 0; i < u.length; i++) if (f >= u[i][0] * 0.9999) return +(f / u[i][0]).toPrecision(digits || 5) + ' ' + u[i][1];
    return f.toExponential(3) + ' Hz';
  }
  function fmtZ(v) {
    var a = Math.abs(v);
    return (a !== 0 && (a >= 1e5 || a < 1e-2)) ? v.toExponential(4) : String(+v.toPrecision(5));
  }
  function phaseScale() { return S.settings.phase === 'rad' ? Math.PI / 180 : 1; }
  // axis title of M″ (see Y.dataops.modulusFactor); u: unit of Z of the datasets, null when they differ
  function modulusLabel(u) {
    return u === null ? 'M″ (mixed units)' : u === 'Ω·cm' ? 'M″' : 'M″/C₀ = ωZr /' + (u === 'Ω·cm²' ? 'cm²·F⁻¹' : 'F⁻¹');
  }
  function permLabel(u) { return u === null ? 'C′ (mixed units)' : u === 'Ω·cm' ? 'ε′' : 'C′ /' + (u === 'Ω·cm²' ? 'F·cm⁻²' : 'F'); }
  function condLabel(u) { return u === null ? 'Y′ (mixed units)' : u === 'Ω·cm' ? 'σ′ /S·cm⁻¹' : 'Y′ /' + (u === 'Ω·cm²' ? 'S·cm⁻²' : 'S'); }
  function phaseLabel() { return S.settings.phase === 'rad' ? 'θ /rad' : 'θ /°'; }

  function tooltip(s, i) {
    var ds = s.ds, k = s.idx[i], zr = ds.zr[k], zi = ds.zi[k], c = Y.state.calcFor(ds), u = Y.state.zUnit(ds);
    var th = Math.atan2(zi, zr) * 180 / Math.PI * phaseScale();
    var h = '<b>' + esc(ds.name) + '</b>' + (s.masked ? ' <i>masked</i>' : '') + '<br>f = ' + fmtF(ds.f[k]) + '<br>Zr = ' + fmtZ(zr) + ' ' + u + ', Zi = ' + fmtZ(zi) + ' ' + u +
            '<br>|Z| = ' + fmtZ(Math.hypot(zr, zi)) + ' ' + u + ', θ = ' + (+th.toPrecision(4)) + (S.settings.phase === 'rad' ? ' rad' : '°');
    if (c) h += '<br><span class="muted">model: Zr = ' + fmtZ(c.re[k]) + ' ' + u + ', Zi = ' + fmtZ(c.im[k]) + ' ' + u + '</span>';
    return h;
  }
  // the same with the value plotted, for a quantity the tooltip does not show; label: its axis title for a unit of Z
  function tooltipWith(kind, label) {
    return function (s, i) {
      var t = label(Y.state.zUnit(s.ds)).split(' /');           // name, unit (none for M″ and ε′)
      return tooltip(s, i) + '<br>' + t[0] + ' = ' + fmtZ(Y.dataops.coords(s.ds, s.idx[i], kind)[1]) + (t[1] ? ' ' + t[1] : '');
    };
  }

  // selected datasets, decimated evenly to at most maxPlots
  function plotted() {
    var sel = Y.state.selected(), n = sel.length, m = Math.max(1, S.settings.maxPlots | 0);
    if (n <= m) return sel;
    var out = [];
    for (var i = 0; i < m; i++) out.push(sel[Math.round(i * (n - 1) / (m - 1 || 1))]);
    return out;
  }

  function curveXY(ds, cv, kind) {
    var n = cv.f.length, x = new Float64Array(n), y = new Float64Array(n), ps = phaseScale(), mf = Y.dataops.modulusFactor(ds);
    for (var k = 0; k < n; k++) {
      var re = cv.re[k], im = cv.im[k];
      switch (kind) {
        case 'nyq': x[k] = re; y[k] = -im; break;
        case 'zr': x[k] = cv.f[k]; y[k] = re; break;
        case 'zi': x[k] = cv.f[k]; y[k] = im; break;
        case 'mod': x[k] = cv.f[k]; y[k] = Math.hypot(re, im); break;
        case 'phase': x[k] = cv.f[k]; y[k] = Math.atan2(im, re) * 180 / Math.PI * ps; break;
        case 'nzi': x[k] = cv.f[k]; y[k] = -im; break;
        case 'mim': x[k] = cv.f[k]; y[k] = mf * cv.f[k] * re; break;
        case 'eps': x[k] = cv.f[k]; y[k] = -im / (mf * cv.f[k] * (re * re + im * im)); break;
        case 'sig': x[k] = cv.f[k]; y[k] = re / (re * re + im * im); break;
      }
    }
    return [x, y];
  }

  // series for one plot kind; residuals for 'zr' / 'zi'
  function build(kind, list, opts) {
    opts = opts || {};
    // data, model curves and contributions are hidden independently from the legend
    var main = [], res = [], lmax = S.settings.legendMax, rel = S.settings.resid === 'rel', ps = phaseScale();
    list.forEach(function (ds, n) {
      var col = color(ds, opts.report ? 'light' : null), idx = [], k;
      for (k = 0; k < ds.f.length; k++) if (!ds.mask[k]) idx.push(k);
      var X = new Float64Array(idx.length), Yv = new Float64Array(idx.length);
      idx.forEach(function (kk, i) {
        var c = Y.dataops.coords(ds, kk, kind);
        X[i] = c[0]; Yv[i] = kind === 'phase' ? c[1] * ps : c[1];
      });
      var ex = null, ey = null;                              // measured standard deviations as error bars
      if (ds.sr && ds.si && kind !== 'mod' && kind !== 'phase') {
        var mf = Y.dataops.modulusFactor(ds);
        ey = Float64Array.from(idx, function (kk) {
          var sr = ds.sr[kk], si = ds.si[kk], r = ds.zr[kk], q = ds.zi[kk], m4 = Math.pow(r * r + q * q, 2);
          switch (kind) {
            case 'zr': return sr;
            case 'mim': return mf * ds.f[kk] * sr;
            case 'eps': return Math.hypot(2 * r * q * sr, (q * q - r * r) * si) / (m4 * mf * ds.f[kk]);   // σ of Zr and Zi propagated to 1/Z
            case 'sig': return Math.hypot((q * q - r * r) * sr, 2 * r * q * si) / m4;
          }
          return si;
        });
        if (kind === 'nyq') ex = Float64Array.from(idx, function (kk) { return ds.sr[kk]; });
      }
      // marker shape, in turn like the colours (5 shapes, 12 colours: 60 distinct pairs), so that datasets can be told
      // apart without relying on colour; report images hold one dataset and keep the square
      var shape = opts.report ? 0 : (ds.look - 1) % 5;
      main.push({ name: ds.name, group: ds.id, x: X, y: Yv, color: col, mode: 'markers', scaleRole: 'data', hover: true,
                  legend: n < lmax, ds: ds, idx: idx, size: opts.size, ex: ex, ey: ey, shape: shape });
      var midx = [];                                         // masked points stay visible, hollow and pale
      for (k = 0; k < ds.f.length; k++) if (ds.mask[k]) midx.push(k);
      if (midx.length) {
        var MX = new Float64Array(midx.length), MY = new Float64Array(midx.length);
        midx.forEach(function (kk, i) { var c = Y.dataops.coords(ds, kk, kind); MX[i] = c[0]; MY[i] = kind === 'phase' ? c[1] * ps : c[1]; });
        main.push({ name: ds.name, group: ds.id, x: MX, y: MY, color: col, mode: 'markers', hollow: true, noAuto: true,
                    hover: true, masked: true, ds: ds, idx: midx, size: opts.size, shape: shape });
      }
      var cv = Y.state.curveFor(ds);
      if (cv) {
        var xy = curveXY(ds, cv, kind), line = { name: 'Fit', group: 'fit', x: xy[0], y: xy[1], color: col, mode: 'lines', scaleRole: 'model', legend: true, width: opts.width };
        main.push(line);
        if (n === 0 && S.settings.contrib && !opts.noContrib && kind !== 'phase' && kind !== 'eps' && kind !== 'sig')
          Array.prototype.push.apply(main, contribSeries(ds, kind, cv, kind === 'nyq' ? line : null).map(function (part) { part.scaleRole = 'model'; return part; }));
        if (n === 0 && ghost && !opts.report) Array.prototype.push.apply(main, ghostSeries(ds, kind, cv, col));
      }
      if (cv && (kind === 'zr' || kind === 'zi')) {
        var calc = Y.state.calcFor(ds), freqs = function (at) { return Float64Array.from(at, function (kk) { return ds.f[kk]; }); };
        var resid = function (at) { return Float64Array.from(at, function (kk) { return Y.dataops.coords(ds, kk, kind + (rel ? 'Rel' : 'Res'), calc)[1]; }); };
        var rey = ey ? Float64Array.from(idx, function (kk, i) { return rel ? 100 * ey[i] / Math.hypot(ds.zr[kk], ds.zi[kk]) : ey[i]; }) : null;
        res.push({ name: ds.name, group: ds.id, x: freqs(idx), y: resid(idx), color: col, mode: 'markers', hover: true, ds: ds, idx: idx, size: 3, ey: rey, shape: shape });
        if (midx.length) res.push({ name: ds.name, group: ds.id, x: freqs(midx), y: resid(midx), color: col, mode: 'markers', hollow: true, noAuto: true,
                                    hover: true, masked: true, ds: ds, idx: midx, size: 3, shape: shape });
      }
    });
    return { main: main, res: res };
  }

  // ---------------------------------------------------------------- contributions of the parts in series
  // The parts of the top-level series chain add up: Z = sum of Z_part. On the Zr, Zi, -Zi and M″ plots each part is
  // drawn exactly; on the Nyquist plot the model curve takes the colour of the part with the largest |Zi| at each
  // frequency, and each part is drawn alone, shifted along Zr as if the relaxations were separate. With
  // contribStacked the Nyquist plot shows the running sums instead: series resistances first, then the other parts
  // from the highest characteristic frequency down, each curve Z_1 + ... + Z_j in the colour of the part it adds;
  // the last one is the model curve itself. On the |Z| plot each part is drawn as its own |Z_k|: these do not add up
  // to |Z| (the parts add as complex numbers), but show which part dominates at each frequency; they never set the
  // axis limits, since the |Z_k| of a small part at high frequency would stretch the log axis by decades. The phase
  // plot has none: the phase of one part alone says nothing about the phase of the whole. Nor have ε′ and σ′: parts in
  // series add in Z, not in 1/Z.
  function partsOf(ds, f) {
    var pc = Y.theme.get().parts;
    return Y.state.partsFor(ds, f).map(function (p) {
      var imax = 0, zmax = 0, kmax = 0;
      for (var k = 0; k < f.length; k++) { var a = Math.abs(p.im[k]); if (a > imax) { imax = a; kmax = k; } zmax = Math.max(zmax, Math.hypot(p.re[k], p.im[k])); }
      return Object.assign(p, { color: pc[p.i % pc.length], resistive: !(imax > 1e-9 * zmax), kmax: kmax });
    });
  }
  function contribSeries(ds, kind, cv, total) {
    var parts = partsOf(ds, cv.f), out = [], n = cv.f.length;
    if (!parts.length) return out;
    if (kind === 'zr' || kind === 'zi' || kind === 'nzi' || kind === 'mim') {
      parts.forEach(function (p) { out.push({ name: p.label, group: 'part' + p.i, x: cv.f, y: curveXY(ds, { f: cv.f, re: p.re, im: p.im }, kind)[1], color: p.color, mode: 'lines', dash: [6, 4], width: 1.6, legend: true }); });
      return out;
    }
    if (kind === 'mod') {
      parts.forEach(function (p) {
        out.push({ name: '|' + p.label + '|', group: 'part' + p.i, x: cv.f, y: Float64Array.from(p.re, function (v, k) { return Math.hypot(v, p.im[k]); }),
                   color: p.color, mode: 'lines', dash: [6, 4], width: 1.6, legend: true, noAuto: true });
      });
      return out;
    }
    var react = parts.filter(function (p) { return !p.resistive; });
    if (total) {
      total.colors = new Array(n); total.colorGroups = new Array(n); total.width = 2.4;
      for (var k = 0; k < n; k++) {
        var best = react[0] || parts[0], bv = -1;
        react.forEach(function (p) { var v = Math.abs(p.im[k]); if (v > bv) { bv = v; best = p; } });
        total.colors[k] = best.color; total.colorGroups[k] = 'part' + best.i;
      }
    }
    var x0 = 0;
    parts.forEach(function (p) {
      if (!p.resistive) return;
      out.push({ name: p.label, group: 'part' + p.i, x: [x0, x0 + p.re[0]], y: [0, 0], color: p.color, mode: 'lines', width: 4, legend: true });
      x0 += p.re[0];
    });
    var order = react.slice().sort(function (a, b) { return cv.f[b.kmax] - cv.f[a.kmax]; });
    if (S.settings.contribStacked) {
      var sre = new Float64Array(n).fill(x0), sim = new Float64Array(n);
      order.forEach(function (p) {
        for (var k = 0; k < n; k++) { sre[k] += p.re[k]; sim[k] += p.im[k]; }
        out.push({ name: p.label, group: 'part' + p.i, x: Float64Array.from(sre), y: Float64Array.from(sim, function (v) { return -v; }),
                   color: p.color, mode: 'lines', dash: [6, 4], width: 1.6, legend: true });
      });
      return out;
    }
    order.forEach(function (p, i) {
      var off = x0;
      order.forEach(function (q, j) { if (j < i) off += q.re[0]; else if (j > i) off += q.re[n - 1]; });
      out.push({ name: p.label, group: 'part' + p.i, x: Float64Array.from(p.re, function (v) { return v + off; }), y: Float64Array.from(p.im, function (v) { return -v; }),
                 color: p.color, mode: 'lines', dash: [6, 4], width: 1.6, legend: true });
    });
    return out;
  }

  // ---------------------------------------------------------------- ±10 % ghost curves
  // They work for any circuit, nested or parallel, unlike the contributions (which split a series chain only).
  function pvec(ds) { return Float64Array.from(S.model.prog.names, function (nm) { return ds.p[nm]; }); }
  // the parameter whose row the mouse or the keyboard focus is on (Parameters panel): the model curve of the first
  // dataset with that parameter at 0.9 (dotted) and 1.1 (dashed) times its value, on the plot shown, and the region
  // between them faintly filled (hidden with the 0.9 curve); they do not change the axis limits
  var ghost = null;
  function setGhost(name) {
    if (name === ghost) return;
    ghost = name;
    refresh(false);
  }
  function ghostSeries(ds, kind, cv, col) {
    var prog = S.model.prog, j = prog ? prog.names.indexOf(ghost) : -1;
    if (j < 0 || !isFinite(ds.p[ghost])) return [];
    var out = [[0.9, '× 0.9', [2, 3]], [1.1, '× 1.1', [8, 4]]].map(function (g) {
      var v = pvec(ds); v[j] *= g[0];
      var z = Y.circuit.impedance(prog, cv.f, v), xy = curveXY(ds, { f: cv.f, re: z.re, im: z.im }, kind);
      return { name: ghost + ' ' + g[1], group: 'ghost' + g[0], x: xy[0], y: xy[1], color: col, mode: 'lines', dash: g[2], width: 1.2,
               legend: true, noAuto: true };
    });
    out.unshift({ name: ghost + ' ± 10 %', group: 'ghostband', parent: 'ghost0.9', x: out[0].x, y: out[0].y, x2: out[1].x, y2: out[1].y,
                  color: col, mode: 'band', noAuto: true });
    return out;
  }

  // ---------------------------------------------------------------- frequency labels on the Nyquist plot
  // nearest point to a frequency, masked or not (a label stays on its point when that point is masked)
  function nearestPoint(ds, fv) {
    var best = -1, bd = Infinity;
    for (var k = 0; k < ds.f.length; k++) {
      if (!(ds.f[k] > 0)) continue;
      var d = Math.abs(Math.log(ds.f[k] / fv));
      if (d < bd) { bd = d; best = k; }
    }
    return best;
  }
  function notesFor(list) {
    var out = [];
    list.forEach(function (ds) {
      (ds.notes || []).forEach(function (fv) {
        var k = nearestPoint(ds, fv);
        if (k >= 0) out.push({ x: ds.zr[k], y: -ds.zi[k], text: fmtF(ds.f[k], 3), color: color(ds), group: ds.id });   // hidden with the dataset
      });
    });
    return out;
  }
  function toggleNote(s, i) {
    if (!s.ds || !s.idx) return;
    if (S.busy) { Y.ui.toast(Y.state.busyText(), 'warn'); return; }
    var ds = s.ds, fk = ds.f[s.idx[i]];
    Y.history.take('frequency label');
    ds.notes = ds.notes || [];
    var at = ds.notes.findIndex(function (v) { return Math.abs(v / fk - 1) < 1e-9; });
    if (at >= 0) ds.notes.splice(at, 1); else ds.notes.push(fk);
    if (at < 0 && !S.settings.showLabels) Y.state.setSetting('showLabels', true);   // a new label is meant to be seen
    refresh(false);
    Y.bus.emit('labels');
    Y.ui.toast((at >= 0 ? 'Removed' : 'Added') + ' the label at ' + fmtF(fk) + ' in ' + ds.name + '.', 'info');
  }

  // ---------------------------------------------------------------- limits, and the links between the plots of a view
  // The limits from the points, as Autoscale does: each plot by itself, then one frequency range for both, that of the
  // upper plot. The range of the lower one alone could be shorter: θ has no contributions, and the residuals have no
  // model curve. ε′ and σ′ get the range that covers both, as the log axis of either leaves out values of 0 or less.
  function frame(tab) {
    var ps = plotsOf(tab);
    zoomed[tab] = null;
    Y.Plot2D.together(ps, function () {
      ps.forEach(function (p) { p.autoscale(true); });
      if (ps.length < 2) return;
      // a plot with no point to see has a range of its own that means nothing
      var by = tab === 'perm' ? ps.filter(function (p) { return p.hasPoints(); }) : [ps[0]];
      if (!by.length) by = ps;
      var x0 = Math.min.apply(null, by.map(function (p) { return p.view.x0; })), x1 = Math.max.apply(null, by.map(function (p) { return p.view.x1; }));
      ps.forEach(function (p) { p.setXView(x0, x1); p.auto = true; });
    });
  }

  function link(tab) {
    var ps = plotsOf(tab);
    ps.forEach(function (p, i) {
      var other = ps[1 - i];                                  // undefined on the Nyquist view, which has one plot
      p.o.onInteract = function () { lastPlot[tab] = VIEWS[tab][i]; };
      // Each step of a zoom or pan turns Autoscale off, and the other plot takes the new frequency range at once: a
      // redraw, or a zoom on the other plot, may come before the user pauses. Without a point to see there is nothing
      // to zoom on: Autoscale stays on, for the data chosen next.
      p.o.onManualView = function () {
        if (S.settings.plotAuto && !ps.some(function (q) { return q.hasPoints(); })) { frame(tab); return; }
        due[tab] = false; zoomed[tab] = drawnData[tab];       // the view the user chose is kept by a redraw still to come
        if (S.settings.plotAuto) Y.state.setSetting('plotAuto', false);
        if (other) other.setXView(p.view.x0, p.view.x1, true);
      };
      // double-click, 0 or Home: Autoscale on again, for both plots
      p.o.onView = function () {
        if (!p.auto) return;                                  // the end of a zoom or pan: see onManualView
        if (!S.settings.plotAuto) Y.state.setSetting('plotAuto', true);
        frame(tab);
      };
      if (!other) return;
      p.o.onRescale = function () { frame(tab); };
      // a legend click on one plot counts for both, as Show or hide series… does
      p.o.onHide = function (g, off) {
        if (g == null) { other.hidden.clear(); return; }      // the autoscale that follows draws both
        if (off) other.hidden.add(g); else other.hidden.delete(g);
        if (p.auto) frame(tab); else other.draw();
      };
    });
  }

  function init() {
    var lm = S.settings.legendMax;
    P.nyq = new Y.Plot2D($('#nyq-host'), { xlabel: 'Zr /Ω', ylabel: '−Zi /Ω', equal: S.settings.nyqEqual, square: !!S.settings.nyqSquare, tooltip: tooltip, legend: S.settings.nyqLegend, legendMax: lm, empty: 'Select one or more datasets.',
                                           onPointClick: toggleNote, pointClickActive: function () { return clickLabels; } });
    // the upper of two plots has no axis title of its own: xname names its frequency axis for screen readers
    P.zr = new Y.Plot2D($('#zr-host'), { xlog: true, xname: 'f /Hz', ylabel: 'Zr /Ω', tooltip: tooltip, legendMax: lm, empty: 'Select one or more datasets.' });
    P.zrRes = new Y.Plot2D($('#zr-res'), { xlog: true, xlabel: 'f /Hz', ylabel: residLabel('Zr'), legend: false, tooltip: tooltip });
    P.zi = new Y.Plot2D($('#zi-host'), { xlog: true, xname: 'f /Hz', ylabel: 'Zi /Ω', tooltip: tooltip, legendMax: lm, empty: 'Select one or more datasets.' });
    P.ziRes = new Y.Plot2D($('#zi-res'), { xlog: true, xlabel: 'f /Hz', ylabel: residLabel('Zi'), legend: false, tooltip: tooltip });
    P.mod = new Y.Plot2D($('#mod-host'), { xlog: true, ylog: true, xname: 'f /Hz', ylabel: '|Z| /Ω', tooltip: tooltip, legendMax: lm, empty: 'Select one or more datasets.' });
    P.ph = new Y.Plot2D($('#ph-host'), { xlog: true, xlabel: 'f /Hz', ylabel: phaseLabel(), legend: false, tooltip: tooltip });
    P.nzi = new Y.Plot2D($('#nzi-host'), { xlog: true, xname: 'f /Hz', ylabel: '−Zi /Ω', tooltip: tooltip, legendMax: lm, empty: 'Select one or more datasets.' });
    P.mim = new Y.Plot2D($('#mim-host'), { xlog: true, xlabel: 'f /Hz', ylabel: modulusLabel('Ω'), legend: false, tooltip: tooltipWith('mim', modulusLabel) });
    P.eps = new Y.Plot2D($('#eps-host'), { xlog: true, ylog: true, xname: 'f /Hz', ylabel: permLabel('Ω'), tooltip: tooltipWith('eps', permLabel), legendMax: lm, empty: 'Select one or more datasets.' });
    P.sig = new Y.Plot2D($('#sig-host'), { xlog: true, ylog: true, xlabel: 'f /Hz', ylabel: condLabel('Ω'), legend: false, tooltip: tooltipWith('sig', condLabel) });
    Object.keys(VIEWS).forEach(link);
    Object.keys(P).forEach(function (k) { P[k].o.onSeriesKey = function () { seriesDialog(current); }; });   // L on a focused plot
    P.d3 = new Y.Plot3D($('#d3-host'));
    var sel3 = $('#view3d');
    if (sel3) sel3.addEventListener('change', function () { Y.state.setSetting('view3d', sel3.value); });

    // every dataset replaced (a project opened, or that undone; all deleted, then a file read): limits held for the
    // earlier ones would leave the new ones out of sight, so every view is due
    var known = new Set();
    Y.bus.on('datasets', function () {
      if (!S.datasets.some(function (d) { return known.has(d.id); })) due = everyView();
      known = new Set(S.datasets.map(function (d) { return d.id; }));
    });
    ['selection', 'datasets', 'model'].forEach(function (ev) { Y.bus.on(ev, function () { refresh(true); }); });
    ['data', 'params', 'stats', 'theme'].forEach(function (ev) { Y.bus.on(ev, function () { refresh(false); }); });
    var scale = $('#plot-scale'), opts = $('#plot-opts');
    scale.addEventListener('change', function () { Y.state.setSetting('plotScale', scale.value); });
    if (opts) opts.addEventListener('click', function () { optionsMenu(opts); });
    function syncScale() {
      scale.value = S.settings.plotScale;
      if (sel3) sel3.value = S.settings.view3d;
      Object.keys(P).forEach(function (k) { if (k !== 'd3') P[k].auto = S.settings.plotAuto; });
      [P.nyq, P.zr, P.zi, P.mod, P.ph, P.nzi, P.mim, P.eps, P.sig].forEach(function (p) { p.o.scaleTo = S.settings.plotScale; });
    }
    syncScale();
    Y.bus.on('settings', function () {
      syncScale();
      P.nyq.setOptions({ equal: S.settings.nyqEqual, square: !!S.settings.nyqSquare, legend: S.settings.nyqLegend, legendMax: S.settings.legendMax });
      [P.zr, P.zi, P.mod, P.nzi, P.eps].forEach(function (p) { p.setOptions({ legendMax: S.settings.legendMax }); });
      refresh(true);
    });
    document.querySelectorAll('[data-plot-action]').forEach(function (b) {
      b.addEventListener('click', function () {
        var a = b.getAttribute('data-plot-action');
        if (a === 'auto') autoscale(current);
        if (a === 'png') exportPNG(current);
      });
    });
  }

  // The Options menu of the plot toolbar, built each time it opens for the plot shown: on/off items with a tick, then
  // the commands of that plot. What does not apply is left out: Square, Plot labels and the frequency labels belong to
  // the Nyquist plot, Contributions to the views that can show them (not ε′, σ′), Stacked contributions to the Nyquist plot while contributions are shown,
  // Clear labels to a selection with labels. Show or hide series… is the keyboard form of a click on the legend.
  // Plot labels (setting nyqLegend, on by default) shows or hides the legend, the names of the curves; it hides no curve.
  // Frequency labels (setting showLabels, on by default) hides these labels without removing them (adding a
  // label turns it on again). Click labels a point is not saved: it starts off with each session.
  var clickLabels = false;
  function optionsMenu(btn) {
    var nyq = current === 'nyq', items = [];
    function toggle(label, key, tip) {
      return { label: label, checked: !!S.settings[key], tip: tip, act: function () { Y.state.setSetting(key, !S.settings[key]); } };
    }
    items.push(toggle('Autoscale', 'plotAuto', 'Update axis limits automatically. Zooming or panning turns this off; double-clicking the plot turns it on.'));
    if (nyq) items.push(toggle('Square', 'nyqSquare', 'Square frame and saved image. With the same scale on both axes (Settings), both axes span the same range.'));
    if (nyq) items.push(toggle('Plot labels', 'nyqLegend', 'Show the legend of the Nyquist plot, with the name of each curve: datasets, fit and contributions. Off hides only the names, also in the saved image; the curves stay.'));
    if (current !== 'd3' && current !== 'perm') {
      items.push({ sep: true });
      items.push(toggle('Contributions', 'contrib', 'Each part of the series chain in its own colour, on the Nyquist, Zr, Zi, |Z| and M″ plots and in the circuit drawing (the same setting as Show contributions in the Model tab). On the |Z| plot each part shows its own |Zk|, which do not add up to |Z|.'));
      if (nyq && S.settings.contrib) items.push(toggle('Stacked contributions', 'contribStacked', 'Draw the running sums Z1, Z1 + Z2, ... of the parts, which end on the model curve, instead of each part alone. Nyquist plot only.'));
    }
    if (nyq) {
      items.push({ sep: true });
      items.push(toggle('Frequency labels', 'showLabels', 'Show the frequency labels of the selected datasets. Off hides them without removing them; adding a label turns this on again.'));
      items.push({ label: 'Click labels a point', checked: clickLabels, tip: 'Clicking a point of the Nyquist plot adds or removes its frequency label.',
                   act: function () { clickLabels = !clickLabels; } });
      items.push({ label: 'Label frequency…', act: Y.cmd.labelDialog, off: Y.cmd.why('edit') });
      var labelled = Y.state.selected().some(function (ds) { return !!(ds.notes && ds.notes.length); });
      if (labelled) items.push({ label: 'Clear labels', act: Y.cmd.clearLabels, off: Y.cmd.why('unlabel') });
    }
    items.push({ sep: true });
    items.push({ label: 'Show or hide series…', act: function () { seriesDialog(current); }, tip: 'Show or hide the data, the fit and the contributions of this plot (same as clicking the legend).' });
    Y.ui.menu(btn, items);
  }

  function residLabel(part, uz) { return S.settings.resid === 'rel' ? part + ' − calc /%|Z|' : part + ' − calc' + (uz || ' /Ω'); }

  function idsOf(list) { return list.map(function (ds) { return ds.id; }).sort().join(); }      // the same in any order
  // reset: the datasets drawn or the circuit may have changed. Then the curves hidden in the legends are shown again; any
  // other change (values, masks, names, order, settings) leaves them hidden.
  var shown = null;
  function refresh(reset) {
    if (reset) {
      var now = idsOf(plotted()) + ' ' + S.model.cdc;
      if (now !== shown) { shown = now; resetLegend = everyView(); }
    }
    dirty = everyView();
    if (S.settings.plotAuto) due = everyView();
    if (!raf) raf = requestAnimationFrame(redraw);
  }
  // The view on screen, in the next frame. When no dataset with points is selected by then, that view is empty and takes
  // the limits of what comes next; the others, which are not drawn now, are due. A selection that is empty only in
  // between (while Open project replaces the datasets) does not count.
  function redraw() {
    raf = 0;
    if (!plotted().some(function (ds) { return ds.f.length; })) due = everyView();
    render(current);
  }

  // Z was converted by a factor, or its unit corrected (Normalize): limits held for the earlier numbers, also those of a
  // zoom, say nothing about the new ones, so every view takes them from its points once more
  function reframe() { due = everyView(); zoomed = {}; }

  // the setting that gives the y axis of a plot its unit, where one does, and what it was when the plot was drawn
  function unitOf(k) { return k === 'ph' ? S.settings.phase : k === 'zrRes' || k === 'ziRes' ? S.settings.resid : ''; }
  var drawnUnit = {};
  // the factor that converts the y axis of plot k from the unit it was drawn in: 0 when there is none, for the residuals
  // (each % has its own |Z|). Notes the unit of now
  function newUnit(k) {
    var was = drawnUnit[k], unit = drawnUnit[k] = unitOf(k);
    return was === unit ? 1 : k !== 'ph' ? 0 : unit === 'rad' ? Math.PI / 180 : 180 / Math.PI;
  }
  // whether the measured points of a plot have the range they had, a, now b, with y in another unit by the factor c (the
  // tolerance is for round-off of the conversion); both null: no point that can be drawn, then as now
  function sameRange(a, b, c) {
    function near(u, v) { return Math.abs(u - v) <= 1e-9 * (Math.abs(u) + Math.abs(v)); }
    return a && b ? near(a.x0, b.x0) && near(a.x1, b.x1) && near(a.y0 * c, b.y0) && near(a.y1 * c, b.y1) : a === b;
  }

  // the series of the plots of a 2D view, from top to bottom
  function seriesOf(tab, list) {
    if (tab === 'zr' || tab === 'zi') { var s = build(tab, list); return [s.main, s.res]; }
    return VIEWS[tab].map(function (k) { return build(k === 'ph' ? 'phase' : k, list).main; });
  }

  // A 2D view with new series. Its limits are taken from the points with Autoscale on, when the view was empty until now,
  // and when it is due, unless the user has zoomed it and the zoom is still good. Otherwise they are held, those of θ
  // converted when its unit has changed.
  // A zoom is good while the view has the data it had when it was drawn last: the same datasets, with the same range of
  // measured points in the first of its plots that can draw any. When other data were chosen after the zoom, with the view
  // on screen, a measured point of them must be in the frame of that plot, too; when none is, the view takes their limits.
  // In a view held, a plot takes a new y range, for its points in the frequency range held, when it was empty until now
  // (residuals of a first circuit; C′ after inductive data, without a circuit), when its unit cannot be converted
  // (residuals), and when the view is due and only the points of this plot have another range (residuals after a fit, θ
  // after a change of sign of Zi).
  function drawView(tab, list) {
    var ps = plotsOf(tab), series = seriesOf(tab, list), had = ps.map(function (p) { return p.hasPoints(true); }), from = ps[had.indexOf(true)];
    var x0 = from && from.view.x0, x1 = from && from.view.x1, conv = VIEWS[tab].map(newUnit);
    Y.Plot2D.together(ps, function () {
      if (resetLegend[tab]) ps.forEach(function (p) { p.hidden.clear(); });
      resetLegend[tab] = false;
      ps.forEach(function (p, i) { p.auto = false; p.setSeries(series[i], true); });
      var has = ps.map(function (p) { return p.hasPoints(true); }), again = due[tab] && has.indexOf(true) >= 0;
      var last = drawnData[tab], now = drawnData[tab] = { ids: idsOf(list), range: ps.map(function (p) { return p.measured(); }) };
      due[tab] = S.settings.plotAuto;
      function good() {
        var i = Math.max(0, now.range.findIndex(Boolean)), z = zoomed[tab];       // plot i: the upper one, or σ′. Its unit does not change
        function same(d) { return d.ids === now.ids && sameRange(d.range[i], now.range[i], 1); }
        return !!z && same(last) && (same(z) || ps[i].inFrame());
      }
      if (!from || S.settings.plotAuto || (again && !good())) frame(tab);
      else ps.forEach(function (p, i) {
        var c = conv[i] || 1, fitY = has[i] && (!had[i] || !conv[i] || (again && !sameRange(last.range[i], now.range[i], c)));
        if (fitY) p.autoscale(true); else { p.view.y0 *= c; p.view.y1 *= c; }      // autoscale: for a range held without a point
        p.setXView(x0, x1, !fitY);
      });
      ps.forEach(function (p) { p.auto = S.settings.plotAuto; });
    });
  }

  // why the datasets drawn show no point, and what to do instead; '' when they do. masked: masked points count too.
  // "Datasets drawn at most" is the reason only when a selected dataset that is not drawn has a point to show
  function noneDrawn(list, masked) {
    return Y.state.noPoints(list, masked) && (Y.state.noPoints(Y.state.selected(), masked) ||
      'The datasets drawn have no points to show. Raise “Datasets drawn at most” (Settings tab, Plots), or select other datasets.');
  }

  function render(tab) {
    if (!tab || !dirty[tab]) return;
    dirty[tab] = false;
    var list = plotted(), none = list.length ? noneDrawn(list, true) : '';
    var u = Y.state.zUnitOf(list), uz = u ? ' /' + u : ' (mixed units)';     // unit of Z (normalization)
    P.nyq.o.xlabel = 'Zr' + uz; P.nyq.o.ylabel = '−Zi' + uz; P.zr.o.ylabel = 'Zr' + uz; P.zi.o.ylabel = 'Zi' + uz; P.mod.o.ylabel = '|Z|' + uz;
    P.nzi.o.ylabel = '−Zi' + uz; P.mim.o.ylabel = modulusLabel(u); P.ph.o.ylabel = phaseLabel();
    P.eps.o.ylabel = permLabel(u); P.sig.o.ylabel = condLabel(u);
    P.zrRes.o.ylabel = residLabel('Zr', uz); P.ziRes.o.ylabel = residLabel('Zi', uz);
    var empty = none || (S.datasets.length ? 'Select one or more datasets.' : 'No data yet. Use File, drop files on this window, or type demo in the command line below.');
    [P.nyq, P.zr, P.zi, P.mod, P.nzi, P.eps].forEach(function (p) { p.o.empty = empty; });
    if (tab === 'nyq') P.nyq.notes = S.settings.showLabels ? notesFor(list) : [];
    if (tab === 'd3') P.d3.setData(data3d(list)); else drawView(tab, none ? [] : list);
    showNote(tab);
  }

  // the note of the plot toolbar: datasets left out by "max plots", and points the log axes of ε′ and σ′ cannot show
  function showNote(tab) {
    var el = $('#plot-note'), nsel = S.sel.size, n = plotted().length, out = [];
    if (!el) return;
    if (nsel > n) out.push('Showing ' + n + ' of ' + nsel + ' selected (max plots)');
    if (tab === 'perm') [P.eps, P.sig].forEach(function (p) {
      var lost = 0;
      p.series.forEach(function (s) { if (s.ds) for (var k = 0; k < s.y.length; k++) if (!(s.y[k] > 0)) lost++; });
      if (lost) out.push(lost + (lost === 1 ? ' point' : ' points') + ' with ' + p.o.ylabel.split(' ')[0] + ' ≤ 0 not shown (log axis)');
    });
    el.textContent = out.join(' · ');
  }

  function data3d(list) {
    var mode = S.settings.view3d, xs = [], ys = [], zs = [], fBased = !/^nyq/.test(mode);
    var needCalc = /calc|diff/.test(mode);
    list.forEach(function (ds, n) {
      var c = needCalc ? Y.state.calcFor(ds) : null;
      if (needCalc && !c) return;
      for (var k = 0; k < ds.f.length; k++) {
        if (ds.mask[k]) continue;
        var x, z;
        switch (mode) {
          case 'nyq': x = ds.zr[k]; z = -ds.zi[k]; break;
          case 'nyqcalc': x = c.re[k]; z = -c.im[k]; break;
          case 'zr': x = ds.f[k]; z = ds.zr[k]; break;
          case 'zi': x = ds.f[k]; z = ds.zi[k]; break;
          case 'zrdiff': x = ds.f[k]; z = ds.zr[k] - c.re[k]; break;
          case 'zidiff': x = ds.f[k]; z = ds.zi[k] - c.im[k]; break;
        }
        xs.push(x); ys.push(n); zs.push(z);
      }
    });
    var u = Y.state.zUnitOf(list), uz = u ? ' /' + u : ' (mixed units)';
    var zl = { nyq: '−Zi' + uz, nyqcalc: '−Zi calc' + uz, zr: 'Zr' + uz, zi: 'Zi' + uz, zrdiff: 'Zr − calc' + uz, zidiff: 'Zi − calc' + uz }[mode];
    var empty = !list.length ? 'Select datasets to see them in 3D.' : needCalc && !S.model.prog ? 'Build a circuit in the Model tab for this 3D view.' :
      xs.length ? '' : noneDrawn(list);
    return { x: xs, y: ys, z: zs, xlog: fBased, empty: empty, labels: { x: fBased ? 'f /Hz' : 'Zr' + uz, y: 'dataset', z: zl } };
  }

  // the tab on screen, also one without plots: then none is drawn, and the changes wait until a view is shown again
  function show(tab) {
    current = tab;
    if (!dirty[tab]) showNote(tab); else if (!raf) raf = requestAnimationFrame(redraw);
  }

  // the 2D plots of a tab, from top to bottom
  function plotsOf(tab) { return tab === 'drt' ? Y.drtTab.plots() : (VIEWS[tab] || []).map(function (k) { return P[k]; }); }

  // the buttons Autoscale of the DRT tab and Reset view of the 3D view (the 2D views have the item of the Options menu)
  function autoscale(tab) {
    if (tab === 'd3') { P.d3.reset(); P.d3.draw(); return; }
    plotsOf(tab).forEach(function (p) { p.hidden.clear(); p.autoscale(true); });
  }

  // Show or hide series… (Options menu, or L on a focused plot): the legend as a list of tick boxes, to hide or show data, fit and contributions without the mouse
  function seriesDialog(tab) {
    var parts = plotsOf(tab);
    if (tab === 'drt') { var open = parts.filter(function (p) { return p.canvas.offsetParent !== null; }); if (open.length) parts = open; }
    var groups = [], seen = new Set();
    parts.forEach(function (p) { p.legendGroups().forEach(function (g) { if (!seen.has(g.group)) { seen.add(g.group); groups.push(g); } }); });
    if (!groups.length) { Y.ui.toast(tab === 'd3' ? 'The 3D view has no series to hide.' : parts[0].o.empty, 'warn'); return; }          // why the plot is empty
    Y.ui.prompt('Show or hide series', groups.map(function (g, i) { return { key: 'g' + i, label: g.name, type: 'checkbox', value: !g.off, boxFirst: true }; }), 'Apply',
      'Ticked series are drawn. This is the same as clicking their entry in the legend of the plot.').then(function (v) {
      if (!v) return;
      Y.Plot2D.together(parts, function () {
        parts.forEach(function (p) {
          groups.forEach(function (g, i) { if (v['g' + i]) p.hidden.delete(g.group); else p.hidden.add(g.group); });
          if (p.auto) p.autoscale(true); else p.draw();
        });
        if (VIEWS[tab] && S.settings.plotAuto) frame(tab);
      });
    });
  }

  // What mask / delete need of the current 2D view, from the plot used last: v, its visible rectangle in data units; kind,
  // its coordinates (Y.dataops.coords); resid, true when these need the model values; hidden, the groups hidden in its
  // legend (the group of a dataset is its id). Without a circuit there are no residuals, and the plot above them counts.
  function viewFor(tab) {
    tab = tab || current;
    if (!VIEWS[tab]) return null;
    var k = lastPlot[tab], resid = (k === 'zrRes' || k === 'ziRes') && P[k].series.length > 0;
    if (!resid && (tab === 'zr' || tab === 'zi')) k = tab;
    if (!P[k].view) return null;
    var v = P[k].dataView(), c = k === 'ph' && drawnUnit.ph === 'rad' ? 180 / Math.PI : 1;
    if (c !== 1) { v.y0 *= c; v.y1 *= c; }                    // coords gives θ in degrees
    return { kind: k === 'ph' ? 'phase' : resid && drawnUnit[k] === 'rel' ? tab + 'Rel' : k, v: v, resid: resid, hidden: P[k].hidden };
  }

  function exportPNG(tab) {
    var parts = tab === 'd3' ? [P.d3] : plotsOf(tab);
    if (tab === 'drt') {                          // only the plot open in the accordion, or all rendered plots when the peak table is open
      var open = parts.filter(function (p) { return p.canvas.offsetParent !== null && p.W > 0; });
      parts = open.length ? open : parts.filter(function (p) { return p.W > 0; });
    } else parts = parts.filter(function (p) { return p.W > 0; });
    if (!parts.length) { if (Y.ui && Y.ui.toast) Y.ui.toast('Open a plot view first to save it as PNG.', 'warn'); return; }
    var cvs = parts.map(function (p) { return p.canvas; }), w = Math.max.apply(null, cvs.map(function (c) { return c.width; }));
    var h = cvs.reduce(function (a, c) { return a + c.height; }, 0), out = document.createElement('canvas');
    out.width = w; out.height = h;
    var ctx = out.getContext('2d'), y = 0;
    cvs.forEach(function (c) { ctx.drawImage(c, 0, y); y += c.height; });
    var a = document.createElement('a');
    a.href = out.toDataURL('image/png'); a.download = 'yappari_' + tab + '_' + Y.writers.fileStamp() + '.png';
    document.body.appendChild(a); a.click(); a.remove();
  }

  // static images of one dataset for the report, always in the light theme of style.css; without contributions,
  // which the images (no legend) could not name
  function imagesFor(ds, w, h) {
    var uz = ' /' + Y.state.zUnit(ds), L = Y.theme.get('light');
    var one = [ds], out = {}, nq = build('nyq', one, { size: 4, width: 1.6, noContrib: true, report: true }), zr = build('zr', one, { size: 4, noContrib: true, report: true }), zi = build('zi', one, { size: 4, noContrib: true, report: true });
    function img(series, o, hh) { return Y.Plot2D.image(series, Object.assign({ legend: false, theme: 'light', scaleTo: S.settings.plotScale }, o), w, hh || h); }
    out.nyq = img(nq.main, { xlabel: 'Zr' + uz, ylabel: '−Zi' + uz, equal: S.settings.nyqEqual, square: !!S.settings.nyqSquare });
    out.zr = img(zr.main, { xlog: true, xlabel: 'f /Hz', ylabel: 'Zr' + uz });
    out.zi = img(zi.main, { xlog: true, xlabel: 'f /Hz', ylabel: 'Zi' + uz });
    out.mod = img(build('mod', one, { size: 4, noContrib: true, report: true }).main, { xlog: true, ylog: true, xlabel: 'f /Hz', ylabel: '|Z|' + uz });
    out.ph = img(build('phase', one, { size: 4, report: true }).main, { xlog: true, xlabel: 'f /Hz', ylabel: phaseLabel() });
    // residuals of Zr and Zi in the two report colours (not the dataset colour, which can be either of them), named in a legend
    function tint(list, c, name) { return list.map(function (s, i) { return Object.assign({}, s, { color: c, group: name, name: name, legend: i === 0 }); }); }
    if (zr.res.length) out.res = img(tint(zr.res, L.reportZr, 'Zr − calc').concat(tint(zi.res, L.reportZi, 'Zi − calc')),
      { xlog: true, xlabel: 'f /Hz', ylabel: S.settings.resid === 'rel' ? 'residuals /%|Z|' : 'residuals' + uz, legend: true }, Math.round(h * 0.6));
    return out;
  }

  function redrawAll() {
    Object.keys(P).forEach(function (k) { P[k].draw(); });
    if (Y.drtTab) Y.drtTab.plots().forEach(function (p) { p.draw(); });
  }

  return { init: init, show: show, refresh: refresh, reframe: reframe, viewFor: viewFor, color: color, plotted: plotted, redrawAll: redrawAll, _plots: P,
           colorVar: colorVar, nearestPoint: nearestPoint,
           imagesFor: imagesFor, seriesDialog: seriesDialog, ghost: setGhost, current: function () { return current; }, fmtF: fmtF, fmtZ: fmtZ };
})();
