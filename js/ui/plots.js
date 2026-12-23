/*  The plot tabs. Only the visible tab is redrawn; the others are marked dirty.
 *  Selected datasets are decimated to "max plots" for display (all selected ones are still used in
 *  calculations, as in Yappari). Model lines are smooth curves; residuals use the model at the data points.
 */
Y.plots = (function () {
  'use strict';
  var S = Y.state.S, P = {}, current = 'nyq', dirty = { nyq: true, zr: true, zi: true, bode: true, modulus: true, perm: true, d3: true }, raf = 0;
  var lastPlot = { zr: 'zr', zi: 'zi', bode: 'mod', modulus: 'nzi', perm: 'eps' };
  // lastPlot: the plot used last in the views with two plots, for masking and to keep its x range
  var resetLegend = { nyq: true, zr: true, zi: true, bode: true, modulus: true, perm: true, d3: true };

  function $(s) { return document.querySelector(s); }
  // dataset colours, in turn, from --series-1, --series-2 ... of style.css; colorVar gives the CSS form for HTML
  function color(ds, theme) { var p = Y.theme.get(theme).series; return p[(ds.id - 1) % p.length]; }
  function colorVar(ds) { return Y.theme.seriesVar(ds.id - 1); }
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
    if (c) h += '<br><span class="muted">model: Zr = ' + fmtZ(c.re[k]) + ', Zi = ' + fmtZ(c.im[k]) + '</span>';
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
      var shape = opts.report ? 0 : (ds.id - 1) % 5;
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
        var calc = Y.state.calcFor(ds), rx = new Float64Array(idx.length), ry = new Float64Array(idx.length);
        idx.forEach(function (kk, i) {
          var obs = kind === 'zr' ? ds.zr[kk] : ds.zi[kk], mod = kind === 'zr' ? calc.re[kk] : calc.im[kk];
          rx[i] = ds.f[kk];
          ry[i] = rel ? 100 * (obs - mod) / Math.hypot(ds.zr[kk], ds.zi[kk]) : obs - mod;
        });
        var rey = ey ? Float64Array.from(idx, function (kk, i) { return rel ? 100 * ey[i] / Math.hypot(ds.zr[kk], ds.zi[kk]) : ey[i]; }) : null;
        res.push({ name: ds.name, group: ds.id, x: rx, y: ry, color: col, mode: 'markers', hover: true, ds: ds, idx: idx, size: 3, ey: rey, shape: shape });
        if (midx.length) res.push({ name: ds.name, group: ds.id, x: Float64Array.from(midx, function (kk) { return ds.f[kk]; }),
          y: Float64Array.from(midx, function (kk) {
            var obs = kind === 'zr' ? ds.zr[kk] : ds.zi[kk], mod = kind === 'zr' ? calc.re[kk] : calc.im[kk];
            return rel ? 100 * (obs - mod) / Math.hypot(ds.zr[kk], ds.zi[kk]) : obs - mod;
          }), color: col, mode: 'markers', hollow: true, noAuto: true, hover: true, masked: true, ds: ds, idx: midx, size: 3, shape: shape });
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

  function viewChanged(p) {
    if (S.settings.plotAuto !== p.auto) Y.state.setSetting('plotAuto', p.auto);
  }

  // align (Zr, Zi, and ε′ with σ′): gives both plots one x range in auto. For Zr and Zi, b is the residual plot under a,
  // whose x range comes from a; autoscale of b (double-click, 0) is then an autoscale of both, not the range of b alone
  function linkX(a, b, align) {
    function link(from, to, v) {
      var keepY = !S.settings.plotAuto;
      viewChanged(from);
      if (!to || !v || v.x0 === undefined) return;
      to.setXView(v.x0, v.x1, keepY);
      to.auto = S.settings.plotAuto;
    }
    a.o.onView = function (v) { if (align && a.auto) { viewChanged(a); align(); } else link(a, b, v); };
    b.o.onView = function (v) {
      if (align && b.auto) { viewChanged(b); a.autoscale(true); align(); } else link(b, a, v);
    };
  }

  // a series hidden from the legend of one of two linked plots is hidden on the other too (Zr or Zi and its
  // residuals, |Z| and phase, -Zi and M″, ε′ and σ′), as Show or hide series… does; after: re-aligns the two plots
  function linkHide(a, b, after) {
    function link(to) {
      return function (g, off) {
        if (g == null) to.hidden.clear(); else if (off) to.hidden.add(g); else to.hidden.delete(g);
        if (to.auto) to.autoscale(true); else to.draw();
        if (after) after();
      };
    }
    a.o.onHide = link(b); b.o.onHide = link(a);
  }

  // the residual plot under Zr or Zi shares its x axis: its own autoscale would place the points from the residual
  // series alone, which need not span what the plot above shows (masked points, a model curve past the data)
  function alignRes(main, res) {
    if (!main.view || !res.view) return;
    var auto = main.auto;
    res.setXView(main.view.x0, main.view.x1, !auto);   // in auto, y is fitted to the residuals in that x range
    res.auto = auto;
  }

  // ε′ and σ′: a log axis leaves out values of 0 or less, so each plot alone may span fewer points than the other; both
  // get the range that covers both
  function alignPerm() {
    var both = [P.eps, P.sig], x0 = Infinity, x1 = -Infinity;
    if (!P.eps.view || !P.sig.view) return;
    both.forEach(function (p) {
      if (p.auto) p.autoscale(true);
      // a plot with no point to draw has a view of its own that means nothing; masked points count, as in autoscale
      if (!p.visibleSeries().some(function (s) { return Array.prototype.some.call(s.y, function (v) { return v > 0; }); })) return;
      x0 = Math.min(x0, p.view.x0); x1 = Math.max(x1, p.view.x1);
    });
    if (x0 < x1) both.forEach(function (p) { var auto = p.auto; p.setXView(x0, x1, !auto); p.auto = auto; });
  }

  // one x range for the two plots of Zr, Zi and ε′, σ′: from the data in auto, and when the plot used last had no curve
  // before this redraw (fresh), so its view means nothing. Otherwise the view was chosen by the user and is kept: the
  // other plot takes the x range of the plot used last, which a redraw may find changed before onView passed it on.
  function alignTab(tab, fresh) {
    var pair = { zr: [P.zr, P.zrRes], zi: [P.zi, P.ziRes], perm: [P.eps, P.sig] }[tab];
    if (!pair) return;
    if (S.settings.plotAuto || fresh) {
      if (tab === 'perm') alignPerm(); else alignRes(pair[0], pair[1]);
      return;
    }
    var from = P[lastPlot[tab]], to = from === pair[0] ? pair[1] : pair[0];
    if (from.view && to.view) to.setXView(from.view.x0, from.view.x1, true);
  }

  function init() {
    var lm = S.settings.legendMax;
    P.nyq = new Y.Plot2D($('#nyq-host'), { xlabel: 'Zr /Ω', ylabel: '−Zi /Ω', equal: S.settings.nyqEqual, square: !!S.settings.nyqSquare, tooltip: tooltip, legend: S.settings.nyqLegend, legendMax: lm, empty: 'Select one or more datasets.',
                                           onPointClick: toggleNote, pointClickActive: function () { return clickLabels; } });
    P.zr = new Y.Plot2D($('#zr-host'), { xlog: true, ylabel: 'Zr /Ω', tooltip: tooltip, legendMax: lm, empty: 'Select one or more datasets.',
                                         onInteract: function () { lastPlot.zr = 'zr'; } });
    P.zrRes = new Y.Plot2D($('#zr-res'), { xlog: true, xlabel: 'f /Hz', ylabel: residLabel('Zr'), legend: false, tooltip: tooltip,
                                           onInteract: function () { lastPlot.zr = 'zrRes'; } });
    P.zi = new Y.Plot2D($('#zi-host'), { xlog: true, ylabel: 'Zi /Ω', tooltip: tooltip, legendMax: lm, empty: 'Select one or more datasets.',
                                         onInteract: function () { lastPlot.zi = 'zi'; } });
    P.ziRes = new Y.Plot2D($('#zi-res'), { xlog: true, xlabel: 'f /Hz', ylabel: residLabel('Zi'), legend: false, tooltip: tooltip,
                                           onInteract: function () { lastPlot.zi = 'ziRes'; } });
    P.mod = new Y.Plot2D($('#mod-host'), { xlog: true, ylog: true, ylabel: '|Z| /Ω', tooltip: tooltip, legendMax: lm, empty: 'Select one or more datasets.',
                                           onInteract: function () { lastPlot.bode = 'mod'; } });
    P.ph = new Y.Plot2D($('#ph-host'), { xlog: true, xlabel: 'f /Hz', ylabel: phaseLabel(), legend: false, tooltip: tooltip,
                                         onInteract: function () { lastPlot.bode = 'ph'; } });
    P.nzi = new Y.Plot2D($('#nzi-host'), { xlog: true, ylabel: '−Zi /Ω', tooltip: tooltip, legendMax: lm, empty: 'Select one or more datasets.',
                                           onInteract: function () { lastPlot.modulus = 'nzi'; } });
    P.mim = new Y.Plot2D($('#mim-host'), { xlog: true, xlabel: 'f /Hz', ylabel: modulusLabel('Ω'), legend: false, tooltip: tooltipWith('mim', modulusLabel),
                                           onInteract: function () { lastPlot.modulus = 'mim'; } });
    P.eps = new Y.Plot2D($('#eps-host'), { xlog: true, ylog: true, ylabel: permLabel('Ω'), tooltip: tooltipWith('eps', permLabel), legendMax: lm, empty: 'Select one or more datasets.',
                                           onInteract: function () { lastPlot.perm = 'eps'; } });
    P.sig = new Y.Plot2D($('#sig-host'), { xlog: true, ylog: true, xlabel: 'f /Hz', ylabel: condLabel('Ω'), legend: false, tooltip: tooltipWith('sig', condLabel),
                                           onInteract: function () { lastPlot.perm = 'sig'; } });
    Object.keys(P).forEach(function (k) {
      P[k].o.onView = function () { viewChanged(P[k]); };
      P[k].o.onManualView = function () { viewChanged(P[k]); };
    });
    linkX(P.zr, P.zrRes, function () { alignTab('zr'); }); linkX(P.zi, P.ziRes, function () { alignTab('zi'); }); linkX(P.mod, P.ph); linkX(P.nzi, P.mim);
    linkX(P.eps, P.sig, function () { alignTab('perm'); });
    linkHide(P.zr, P.zrRes, function () { alignTab('zr'); });
    linkHide(P.zi, P.ziRes, function () { alignTab('zi'); });
    // a resize in auto mode scales each plot to its own series again
    P.zr.o.onRescale = P.zrRes.o.onRescale = function () { alignTab('zr'); };
    P.zi.o.onRescale = P.ziRes.o.onRescale = function () { alignTab('zi'); };
    linkHide(P.mod, P.ph);
    linkHide(P.nzi, P.mim);
    linkHide(P.eps, P.sig, function () { alignTab('perm'); });
    P.eps.o.onRescale = P.sig.o.onRescale = function () { alignTab('perm'); };
    Object.keys(P).forEach(function (k) { P[k].o.onSeriesKey = function () { seriesDialog(current); }; });   // L on a focused plot
    P.d3 = new Y.Plot3D($('#d3-host'));
    var sel3 = $('#view3d');
    if (sel3) { sel3.value = S.settings.view3d; sel3.addEventListener('change', function () { Y.state.setSetting('view3d', sel3.value); }); }

    ['selection', 'datasets', 'model', 'data'].forEach(function (ev) { Y.bus.on(ev, function () { refresh(true); }); });
    ['params', 'stats', 'theme'].forEach(function (ev) { Y.bus.on(ev, function () { refresh(false); }); });
    var scale = $('#plot-scale'), opts = $('#plot-opts');
    scale.addEventListener('change', function () { Y.state.setSetting('plotScale', scale.value); });
    if (opts) opts.addEventListener('click', function () { optionsMenu(opts); });
    function syncScale() {
      scale.value = S.settings.plotScale;
      Object.keys(P).forEach(function (k) { if (k !== 'd3') P[k].auto = S.settings.plotAuto; });
      [P.nyq, P.zr, P.zi, P.mod, P.ph, P.nzi, P.mim, P.eps, P.sig].forEach(function (p) { p.o.scaleTo = S.settings.plotScale; });
    }
    syncScale();
    Y.bus.on('settings', function (key) {
      syncScale();
      P.nyq.setOptions({ equal: S.settings.nyqEqual, square: !!S.settings.nyqSquare, legend: S.settings.nyqLegend, legendMax: S.settings.legendMax });
      [P.zr, P.zi, P.mod, P.nzi, P.eps].forEach(function (p) { p.setOptions({ legendMax: S.settings.legendMax }); });
      P.zrRes.o.ylabel = residLabel('Zr'); P.ziRes.o.ylabel = residLabel('Zi'); P.ph.o.ylabel = phaseLabel();
      refresh(key === 'maxPlots' || key === 'nyqEqual' || key === 'nyqSquare' || key === 'phase' || key === 'resid' || key === '*' || key === 'view3d' || key === 'legendMax');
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

  function refresh(reset) {
    if (reset) Object.keys(resetLegend).forEach(function (k) { resetLegend[k] = true; });
    Object.keys(dirty).forEach(function (k) { dirty[k] = true; });
    if (raf) return;
    raf = requestAnimationFrame(function () { raf = 0; render(current); });
  }

  function resetHidden(tab, list) {
    if (!resetLegend[tab]) return;
    resetLegend[tab] = false;
    list.forEach(function (p) { p.hidden.clear(); });
  }

  function setSeries(p, series) {
    // The first nonempty view needs limits even when automatic updates are disabled.
    p.auto = S.settings.plotAuto || !p.series.length;
    p.setSeries(series, true);
    p.auto = S.settings.plotAuto;
  }

  function render(tab) {
    if (!tab || !dirty[tab]) return;
    dirty[tab] = false;
    var list = plotted(), s, fresh = !!lastPlot[tab] && !P[lastPlot[tab]].series.length;
    var u = Y.state.zUnitOf(list), uz = u ? ' /' + u : ' (mixed units)';     // unit of Z (normalization)
    P.nyq.o.xlabel = 'Zr' + uz; P.nyq.o.ylabel = '−Zi' + uz; P.zr.o.ylabel = 'Zr' + uz; P.zi.o.ylabel = 'Zi' + uz; P.mod.o.ylabel = '|Z|' + uz;
    P.nzi.o.ylabel = '−Zi' + uz; P.mim.o.ylabel = modulusLabel(u);
    P.eps.o.ylabel = permLabel(u); P.sig.o.ylabel = condLabel(u);
    P.zrRes.o.ylabel = residLabel('Zr', uz); P.ziRes.o.ylabel = residLabel('Zi', uz);
    var empty = S.datasets.length ? 'Select one or more datasets.' : 'No data yet. Use File, drop files on this window, or type demo in the command line below.';
    [P.nyq, P.zr, P.zi, P.mod, P.nzi, P.eps].forEach(function (p) { p.o.empty = empty; });
    switch (tab) {
      case 'nyq':
        resetHidden('nyq', [P.nyq]);
        P.nyq.notes = S.settings.showLabels ? notesFor(list) : [];
        setSeries(P.nyq, build('nyq', list).main);
        break;
      case 'zr':
        resetHidden('zr', [P.zr, P.zrRes]); s = build('zr', list);
        setSeries(P.zr, s.main); setSeries(P.zrRes, s.res);
        alignTab('zr', fresh);
        break;
      case 'zi':
        resetHidden('zi', [P.zi, P.ziRes]); s = build('zi', list);
        setSeries(P.zi, s.main); setSeries(P.ziRes, s.res);
        alignTab('zi', fresh);
        break;
      case 'bode':
        resetHidden('bode', [P.mod, P.ph]);
        setSeries(P.mod, build('mod', list).main); setSeries(P.ph, build('phase', list).main);
        break;
      case 'modulus':
        resetHidden('modulus', [P.nzi, P.mim]);
        setSeries(P.nzi, build('nzi', list).main); setSeries(P.mim, build('mim', list).main);
        break;
      case 'perm':
        resetHidden('perm', [P.eps, P.sig]);
        setSeries(P.eps, build('eps', list).main); setSeries(P.sig, build('sig', list).main);
        alignTab('perm', fresh);
        break;
      case 'd3':
        P.d3.setData(data3d(list));
        break;
    }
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
    var empty = !list.length ? 'Select datasets to see them in 3D.' : (needCalc && !S.model.prog ? 'Build a circuit in the Model tab for this 3D view.' : '');
    return { x: xs, y: ys, z: zs, xlog: fBased, empty: empty, labels: { x: fBased ? 'f /Hz' : 'Zr' + uz, y: 'dataset', z: zl } };
  }

  function show(tab) {
    current = tab;
    if (dirty[tab]) { if (!raf) raf = requestAnimationFrame(function () { raf = 0; render(current); }); } else showNote(tab);
  }

  // the 2D plots of a tab, from top to bottom
  function plotsOf(tab) {
    return { nyq: [P.nyq], zr: [P.zr, P.zrRes], zi: [P.zi, P.ziRes], bode: [P.mod, P.ph], modulus: [P.nzi, P.mim], perm: [P.eps, P.sig], drt: Y.drtTab.plots() }[tab] || [];
  }

  function autoscale(tab) {
    plotsOf(tab).forEach(function (p) { p.hidden.clear(); p.autoscale(true); });
    alignTab(tab);
    if (tab === 'd3') { P.d3.reset(); P.d3.draw(); }
  }

  // Show or hide series… (Options menu, or L on a focused plot): the legend as a list of tick boxes, to hide or show data, fit and contributions without the mouse
  function seriesDialog(tab) {
    var parts = plotsOf(tab);
    if (tab === 'drt') { var open = parts.filter(function (p) { return p.canvas.offsetParent !== null; }); if (open.length) parts = open; }
    var groups = [], seen = new Set();
    parts.forEach(function (p) { p.legendGroups().forEach(function (g) { if (!seen.has(g.group)) { seen.add(g.group); groups.push(g); } }); });
    if (!groups.length) { Y.ui.toast(tab === 'd3' ? 'The 3D view has no series to hide.' : 'Nothing is plotted yet. Select a dataset first.', 'warn'); return; }
    Y.ui.prompt('Show or hide series', groups.map(function (g, i) { return { key: 'g' + i, label: g.name, type: 'checkbox', value: !g.off, boxFirst: true }; }), 'Apply',
      'Ticked series are drawn. This is the same as clicking their entry in the legend of the plot.').then(function (v) {
      if (!v) return;
      parts.forEach(function (p) {
        groups.forEach(function (g, i) { if (v['g' + i]) p.hidden.delete(g.group); else p.hidden.add(g.group); });
        if (p.auto) p.autoscale(true); else p.draw();
      });
      alignTab(tab);
    });
  }

  // visible rectangle of the current 2D plot, in data units, for mask / delete
  function viewFor(tab) {
    tab = tab || current;
    var v;
    switch (tab) {
      case 'nyq': return P.nyq.view ? { kind: 'nyq', v: P.nyq.dataView() } : null;
      case 'zr': return P.zr.view ? { kind: 'zr', v: P.zr.dataView() } : null;
      case 'zi': return P.zi.view ? { kind: 'zi', v: P.zi.dataView() } : null;
      case 'bode':
        if (lastPlot.bode === 'ph' && P.ph.view) {
          v = P.ph.dataView(); var s = 1 / phaseScale();
          return { kind: 'phase', v: { x0: v.x0, x1: v.x1, y0: v.y0 * s, y1: v.y1 * s } };
        }
        return P.mod.view ? { kind: 'mod', v: P.mod.dataView() } : null;
      case 'modulus': case 'perm':
        v = lastPlot[tab];
        return P[v].view ? { kind: v, v: P[v].dataView() } : null;
    }
    return null;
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

  return { init: init, show: show, refresh: refresh, viewFor: viewFor, color: color, plotted: plotted, redrawAll: redrawAll, _plots: P,
           colorVar: colorVar, nearestPoint: nearestPoint,
           imagesFor: imagesFor, seriesDialog: seriesDialog, ghost: setGhost, current: function () { return current; }, fmtF: fmtF, fmtZ: fmtZ };
})();
