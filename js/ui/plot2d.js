/*  Plot2D - canvas plot for impedance data.
 *  new Y.Plot2D(hostElement | null, opts)   (null host = offscreen, give opts.width / opts.height)
 *  opts: xlog, ylog, equal (same scale, tick step and power of ten on both axes), square (square canvas and frame, centred in the host),
 *        xlabel, ylabel, xname (the x axis in words, for a plot without an axis title), legend, tooltip(series, i) -> html,
 *        onView(view) after the user has changed the view (wheel and keys: after a pause), onManualView() at once at each
 *        step of a zoom or pan (it turns autoscaling off), onInteract() when the user zooms, pans or clicks, except on a
 *        legend entry, onHide(group, off) after a legend click hides or shows a group (group null: all shown again, by
 *        double-click, 0 or Home, just before the autoscale), onRescale() after a resize that autoscales, theme ('light':
 *        the light theme whatever the page shows, for reports; 'print': that of images for publication). Colours, fonts and sizes come from style.css (Y.theme);
 *        the size and width of a series are given for 3.2 px markers and 1.5 px lines and scale with --plot-marker-size
 *        and --plot-line-width.
 *  series: { name, group, x, y (arrays, data units), color, mode 'markers'|'lines'|'area'|'band', size, width,
 *            legend (show entry), hover (tooltip on its points), scaleRole ('data'|'model'), noAuto,
 *            ds, idx (measured points: their dataset, and the index of each one in it) }
 *  mode 'band': the region between the curve x, y and a second curve x2, y2, filled faintly (--plot-band-opacity).
 *  opts.scaleTo: 'data', 'model' or 'both' (default); falls back to available series if the chosen source has no usable points.
 *  The view is stored in axis units (log10 for log axes). When the size of an equal-scale plot changes, limits taken from
 *  the points are fitted to the new frame; a view the user has chosen keeps its scale (units per pixel) and its centre.
 *  Plot2D.together(plots, fn): several changes in one, each plot drawn once at the end.
 *  Plot2D.message(c, text, w, x, y, size): the text of an empty plot, wrapped to its width (Plot3D uses it too).
 *  Mouse: drag = zoom box (thin box = one axis; on an equal-scale plot both axes by the same factor), shift-drag or
 *         right-drag = pan, wheel = zoom,
 *         double-click = autoscale and show hidden series, click on a legend entry = hide/show that group (data, Fit,
 *         a contribution; opts.onHide passes it on to a linked plot). A click elsewhere is passed on (onPointClick, onClick)
 *         once the time of a double-click has passed.
 *  Touch: one finger = pan, two fingers = zoom and pan (fingers side by side: the x axis only, one above the other: the y axis only;
 *         on an equal-scale plot always both). On a page that scrolls (phones), one finger scrolls it while the plot is autoscaled; tap = as a click, and the tooltip of the point near it, double tap = as a double-click.
 *  Keys, when the plot has the focus (Tab): arrows = pan (Shift: small steps), + and - = zoom, x / y = zoom in on one
 *         axis (X / Y zoom out; both axes on an equal-scale plot, where one axis cannot zoom alone), 0 or Home =
 *         autoscale and show hidden series (as double-click), . and , = next and previous point with its tooltip, Enter = click on that point (onPointClick,
 *         else onClick at its data coordinates), Esc = leave the points. legendGroups() and the hidden set serve a
 *         list of series with tick boxes (Y.plots, Show or hide series…), the keyboard form of the click on the legend;
 *         L (or l) opens it when the plot was given opts.onSeriesKey.
 *  The highlighted point (_kbd from the keys, or _hov under the mouse; the mouse takes over when it hovers a point)
 *  is a data point, not a pixel: every draw() places its highlight and tooltip in the current view, and drops it
 *  when its series is hidden or cannot be drawn. It stays while the view pans or zooms, and setSeries() looks it up
 *  again in the new series. A mouse point stays only while it is under the resting mouse (kept in viewport
 *  coordinates, so a canvas that moves is followed): when the view or the series change, the point now under the
 *  mouse is taken, or none. The visible tooltip is not read out; a hidden live region says the values of a point
 *  when . or , chooses it, not again on each refresh.
 *  The canvas says what it shows in its aria-label (axes, series, ranges), kept up to date by draw().
 *  series.shape: 0 square (default), 1 circle, 2 triangle, 3 diamond, 4 triangle pointing down, so that datasets
 *         differ by more than their colour.
 *  plot.notes: labelled points drawn over the series, [{x, y, text, color, ink, group, drop}] (frequency labels,
 *         DRT peaks); a note with a group is hidden with that series, drop adds a dashed line down to the x axis.
 *         The texts keep clear of each other, of the dots and of the legend.
 */
Y.Plot2D = (function () {
  'use strict';
  var SUP = { '-': '⁻', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };
  function sup(n) { return String(n).split('').map(function (c) { return SUP[c] || c; }).join(''); }


  var HIT = 100, HIT_TOUCH = 484;                        // hover and click radius, squared pixels (10 px; 22 px for a finger)
  var DBL_MS = 300;                                      // a point click waits this long for a second click (double-click)

  function niceStep(span, target) {
    var raw = span / Math.max(target, 1), mag = Math.pow(10, Math.floor(Math.log10(raw))), r = raw / mag;
    return (r < 1.5 ? 1 : r < 3 ? 2 : r < 7 ? 5 : 10) * mag;
  }

  // Ticks are counted first and built from their index (at most MAX_TICKS): a range smaller than the floating-point
  // resolution of its values, or a view zoomed out to huge numbers, cannot turn the loop into an endless one.
  var MAX_TICKS = 200;
  function tickCount(first, last, step) {
    var n = Math.floor((last - first) / step + 1e-9) + 1;
    if (!(n > 0) || !isFinite(n) || first + step === first) return 0;      // not finite, or below the resolution
    return Math.min(n, MAX_TICKS);
  }

  // a spread of the values below ~1e-12 of their size (on a log axis: of a decade) is round-off, shown as one value
  function roundOff(a, b, log) { return b - a <= 1e-12 * Math.max(Math.abs(a), Math.abs(b), log ? 1 : 0); }

  // the limits of an axis for values from a to b: 4 % more on both sides; one value (or values equal up to round-off)
  // goes in the middle
  function padded(a, b, log) {
    if (roundOff(a, b, log)) { var c = (a + b) / 2, d = log ? 0.5 : Math.abs(c) * 0.1 || 1; return [c - d, c + d]; }
    var p = (b - a) * 0.04;
    return [a - p, b + p];
  }

  // the shared power of ten of linear tick labels: only for very large or very small numbers
  function linExp(v0, v1) {
    var big = Math.max(Math.abs(v0), Math.abs(v1)), e = big > 0 ? Math.floor(Math.log10(big)) : 0;
    return e >= 4 || e <= -3 ? e : 0;
  }
  // linear ticks with a shared power of ten for very large / small numbers; step and exp may be imposed (an
  // equal-scale plot gives both axes the same ones, so its grid cells are square and its labels comparable)
  function linTicks(v0, v1, target, step, exp) {
    step = step || niceStep(v1 - v0, target);
    var t = [], s = Math.ceil(v0 / step) * step, n = tickCount(s, v1, step);
    for (var i = 0; i < n; i++) { var v = s + i * step; t.push(Math.abs(v) < step * 1e-9 ? 0 : v); }
    if (exp == null) exp = linExp(v0, v1);
    var sc = Math.pow(10, exp), dec = Math.max(0, Math.min(8, -Math.floor(Math.log10(step / sc) + 1e-9)));
    return { ticks: t, labels: t.map(function (v) { return (v / sc).toFixed(dec); }), exp: exp, minor: [] };
  }

  function logTicks(v0, v1, target) {
    var d0 = Math.ceil(v0 - 1e-9), d1 = Math.floor(v1 + 1e-9), span = v1 - v0, t = [], labels = [], minor = [], i;
    var stride = Math.max(1, Math.ceil((d1 - d0 + 1) / Math.max(target, 2))), n = tickCount(d0, d1, stride);
    for (i = 0; i < n; i++) { var d = d0 + i * stride; t.push(d); labels.push('10' + sup(d)); }
    for (i = stride > 1 ? tickCount(d0, d1, 1) - 1 : 0; i > 0; i--) if (i % stride) minor.push(d0 + i);      // the decades without a label
    var m0 = Math.floor(v0), nm = span <= 8 ? tickCount(m0, Math.ceil(v1), 1) : 0;     // decades holding minor ticks
    for (i = 0; i < nm; i++) for (var k = 2; k <= 9; k++) {
      var v = m0 + i + Math.log10(k);
      if (v > v0 && v < v1) minor.push(v);
    }
    if (t.length < 3 && span <= 3.2) {                     // one or two decade labels: label 1, 2 and 5 × 10ⁿ as well
      var r = ticks125(v0, v1, target, minor);
      if (r) return r;
    }
    if (t.length < 2 && span < 1.2) return linLabelsOnLog(v0, v1, target);
    return { ticks: t, labels: labels, exp: 0, minor: minor };
  }
  // ticks at 1, 2 and 5 × 10ⁿ of a log axis a few decades wide, in plain numbers with a shared power of ten; null
  // when fewer than three fall in the view (a narrow range) or more than fit (a short axis)
  function ticks125(v0, v1, target, minor) {
    var t = [], vals = [], d0 = Math.floor(v0), n = tickCount(d0, Math.ceil(v1), 1);
    for (var i = 0; i < n; i++) [1, 2, 5].forEach(function (k) {
      var v = d0 + i + Math.log10(k);
      if (v >= v0 - 1e-9 && v <= v1 + 1e-9) { t.push(v); vals.push(k * Math.pow(10, d0 + i)); }
    });
    if (t.length < 3 || t.length > Math.max(3, 1.6 * target)) return null;
    var exp = linExp(vals[0], vals[vals.length - 1]), sc = Math.pow(10, exp);
    return { ticks: t, minor: minor.filter(function (v) { return t.every(function (w) { return Math.abs(v - w) > 1e-9; }); }),
             labels: vals.map(function (v) { return String(+(v / sc).toPrecision(1)); }), exp: exp };
  }
  // narrow log range: plain numbers placed on the log axis
  function linLabelsOnLog(v0, v1, target) {
    var a = Math.pow(10, v0), b = Math.pow(10, v1), lt = linTicks(a, b, target), ticks = [], labels = [];
    lt.ticks.forEach(function (v, i) { if (v > 0) { ticks.push(Math.log10(v)); labels.push(lt.labels[i]); } });
    return { ticks: ticks, labels: labels, exp: lt.exp, minor: [] };
  }

  // A change of devicePixelRatio (browser zoom, or the window moved to another screen) does not resize the host, so
  // the ResizeObserver misses it: every plot with a host is resized from one media query, re-armed at each new ratio.
  var dprPlots = [], dprMq = null;
  function dprArm() {
    if (!window.matchMedia) return;
    if (dprMq) dprMq.removeEventListener('change', dprChanged);
    dprMq = window.matchMedia('(resolution: ' + (window.devicePixelRatio || 1) + 'dppx)');
    if (dprMq.addEventListener) dprMq.addEventListener('change', dprChanged); else dprMq = null;
  }
  function dprChanged() {
    dprArm();
    dprPlots.slice().forEach(function (p) { p.resize(); });
  }
  function watchDpr(p) { if (dprPlots.indexOf(p) < 0) dprPlots.push(p); if (!dprMq) dprArm(); }
  function unwatchDpr(p) { var i = dprPlots.indexOf(p); if (i >= 0) dprPlots.splice(i, 1); }

  function Plot2D(host, opts) {
    this.o = Object.assign({ xlog: false, ylog: false, equal: false, square: false, xlabel: '', ylabel: '', legend: true, legendMax: 24,
                             tooltip: null, onView: null, onRescale: null, onInteract: null, empty: '', scaleTo: 'both' }, opts || {});
    this.host = host; this.series = []; this.view = null; this.auto = true; this.hidden = new Set();
    this.canvas = document.createElement('canvas');
    this.ctx = this.canvas.getContext('2d');
    this.legendHits = []; this.drag = null;
    this._held = 0; this._owed = false;               // see together: how many hold the drawing, and a draw() meanwhile
    if (host) {
      this.canvas.className = 'plot-canvas';
      this.canvas.tabIndex = 0;                       // keys, see the top of this file
      this.canvas.setAttribute('role', 'application'); this.canvas.setAttribute('aria-roledescription', 'plot');
      host.appendChild(this.canvas);
      this.tip = document.createElement('div'); this.tip.className = 'plot-tip'; this.tip.hidden = true;
      this.tip.setAttribute('aria-hidden', 'true');   // visual only: its values change with every refresh during a fit
      host.appendChild(this.tip);
      this.live = document.createElement('div'); this.live.className = 'vh';
      this.live.setAttribute('role', 'status');       // the values of a point chosen with . and , are read out once
      host.appendChild(this.live);
      this._bind();
      var self = this;
      if (window.ResizeObserver) { this.ro = new ResizeObserver(function () { self.resize(); }); this.ro.observe(host); }
      watchDpr(this);
    }
    this.resize();
  }
  Plot2D.axis = { minus: minus, lin: linTicks, log: logTicks, step: niceStep, exp: linExp, sup: sup };      // the ticks of Plot3D
  Plot2D.watchDpr = watchDpr; Plot2D.unwatchDpr = unwatchDpr;   // Plot3D uses them too
  // Runs fn while these plots are not drawn, then draws each of them once. A view that changes in several steps is not
  // drawn half done, which costs time and would drop the tooltip of a point that is out of place only in between.
  Plot2D.together = function (plots, fn) {
    plots.forEach(function (p) { p._held++; });
    try { fn(); } finally { plots.forEach(function (p) { if (!--p._held && p._owed) p.draw(); }); }
  };
  // Writes the text of an empty plot on the canvas context c, in the colour and font set on it (size: of the font), centred
  // at x, y. It is wrapped to the width w, so a narrow plot does not cut it or run it over the axes.
  Plot2D.message = function (c, text, w, x, y, size) {
    var room = Math.max(40, w - 24), lines = [], line = '', lh = Math.round(size * 1.4);
    String(text).split(' ').forEach(function (word) {
      var t = line ? line + ' ' + word : word;
      if (line && c.measureText(t).width > room) { lines.push(line); line = word; } else line = t;
    });
    if (line) lines.push(line);
    c.textAlign = 'center'; c.textBaseline = 'middle';
    lines.forEach(function (t, i) { c.fillText(t, x, y + (i - (lines.length - 1) / 2) * lh); });
  };
  var P = Plot2D.prototype;

  P.resize = function () {
    var w = this.host ? this.host.clientWidth : this.o.width, h = this.host ? this.host.clientHeight : this.o.height;
    if (!w || !h) return;
    var T = Y.theme.get(this.o.theme), k = T.fontSize / 11, kt = T.titleSize / 12;      // margins follow the font sizes
    var m = this.o.margin || { l: Math.round(46 * k + 18 * kt), r: Math.round(14 * k), t: Math.round(12 * k), b: Math.round(this.o.xlabel ? 24 * k + 16 * kt : 24 * k) }, ox = 0;
    if (this.o.square) {                     // square canvas holding a square frame; the spare margin goes above (or right)
      var s = Math.max(Math.min(w, h), 120), side = s - Math.max(m.l + m.r, m.t + m.b);
      m = { l: m.l, r: s - side - m.l, t: s - side - m.b, b: m.b };
      if (this.host) ox = Math.max(0, Math.floor((w - s) / 2));          // centred across the host
      w = h = s;
    }
    var dpr = this.host ? (window.devicePixelRatio || 1) : (this.o.scale || 1);
    var oldBox = this.box;
    this.W = w; this.H = h; this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr);
    if (this.host) { this.canvas.style.width = w + 'px'; this.canvas.style.height = h + 'px'; this.canvas.style.marginLeft = ox ? ox + 'px' : ''; }
    this.box = { x0: m.l, x1: w - m.r, y0: m.t, y1: h - m.b };
    if (this.view && this.auto) {
      var self = this;
      Plot2D.together([this], function () {
        self.autoscale(true);
        if (self.o.onRescale) self.o.onRescale();      // the owner lines up linked plots again
      });
      return;
    }
    // limits taken from the points are fitted to the new frame, also with autoscale off (it matters when the scales are
    // equal, or were until now). On an equal-scale plot a view the user has chosen keeps the data units per pixel of the
    // old frame (a narrower then wider plot comes back to the same view, rather than zooming out a little at every resize)
    if (this.view && this.view === this._limView) this._setLimits(this._lim);
    else if (this.view && this.o.equal) this._equalize('center', oldBox);
    this.draw();
  };

  // double-click, 0 or Home: every series shown again (on a linked plot too, before both are scaled), and autoscale
  P._showAll = function () {
    var had = this.hidden.size > 0, self = this;
    if (this._leg) this._leg.kept = false;
    this.hidden.clear();
    if (had && this.o.onHide) this.o.onHide(null, false);
    Plot2D.together([this], function () { self.autoscale(); });
  };

  P.setOptions = function (o) {
    var old = this.o;
    if (Object.keys(o).every(function (k) { return old[k] === o[k]; })) return;
    Object.assign(this.o, o); this.resize();
  };
  P.setSeries = function (list, keep) {
    var k = this._kbd, h = this._hov;
    this.series = list || [];
    if (this._leg && !this._legClick) this._leg.kept = false;      // other data: the legend may have to make room for them
    // the chosen point (keys) and the point under the mouse are looked up again in the new series (the old ones are
    // no longer drawn), so a refresh during a fit keeps the tooltip the user is reading
    this._kbd = k ? this._findPoint(k) : null;
    this._hov = h && h.s && !this._kbd ? this._findPoint(h) : null;
    // the mouse point is gone from the new series, the mouse still rests on the plot: _syncPoint takes the point
    // now under it (a point with no series is never drawable, so it falls through to _nearest), or none
    if (!this._kbd && !this._hov && h && this._mouse) this._hov = { s: null, i: -1 };
    if (!this._kbd && !this._hov) this._leavePoint();
    if (!keep || this.auto || !this.view) this.autoscale(true); else this.draw();   // places the highlight and tooltip
  };

  // the point of the current series that shows the same measured point as k ({ s, i } of an earlier series):
  // series of a dataset by its id and the point's index in the dataset (idx), other series by group, name and index
  P._findPoint = function (k) {
    var o = k.s, i = k.i, list = this.visibleSeries().filter(function (s) { return s.hover && s.x.length; }), n;   // hidden series: the point is left
    if (o.ds && o.idx) {
      var id = o.ds.id, j = o.idx[i];
      for (n = 0; n < list.length; n++) {
        var s = list[n];
        if (!s.ds || s.ds.id !== id || !s.idx || !s.masked !== !o.masked) continue;
        var p = Array.prototype.indexOf.call(s.idx, j);
        if (p >= 0) return { s: s, i: p };
      }
      return null;
    }
    for (n = 0; n < list.length; n++) if (list[n].group === o.group && list[n].name === o.name && i < list[n].x.length) return { s: list[n], i: i };
    return null;
  };

  P.tx = function (v) { return this.o.xlog ? (v > 0 ? Math.log10(v) : NaN) : v; };
  P.ty = function (v) { return this.o.ylog ? (v > 0 ? Math.log10(v) : NaN) : v; };
  P.px = function (a) { var b = this.box, v = this.view; return b.x0 + (a - v.x0) / (v.x1 - v.x0) * (b.x1 - b.x0); };
  P.py = function (a) { var b = this.box, v = this.view; return b.y1 - (a - v.y0) / (v.y1 - v.y0) * (b.y1 - b.y0); };
  P.ix = function (p) { var b = this.box, v = this.view; return v.x0 + (p - b.x0) / (b.x1 - b.x0) * (v.x1 - v.x0); };
  P.iy = function (p) { var b = this.box, v = this.view; return v.y0 + (b.y1 - p) / (b.y1 - b.y0) * (v.y1 - v.y0); };

  // the groups a user can hide or show, in the order of the series: [{ group, parent, name, off }]
  P.legendGroups = function () {
    var out = [], seen = new Set(), h = this.hidden;
    this.series.forEach(function (s) {
      if (s.group == null || !s.name || seen.has(s.group)) return;
      seen.add(s.group);
      out.push({ group: s.group, parent: s.parent, name: s.name, off: h.has(s.group) });
    });
    return out;
  };

  // what the plot shows, in words, for screen readers
  var KEYS = 'Keys: arrows pan, plus and minus zoom, X and Y zoom one axis, 0 autoscales, period and comma step through the points.';
  var KEYS_EQ = 'Keys: arrows pan, plus and minus zoom (X and Y zoom too, both axes keep the same scale), 0 autoscales, period and comma step through the points.';
  function short(v) { return isFinite(v) ? String(+v.toPrecision(3)) : '?'; }
  P._describe = function () {
    if (!this.host || this.drag) return;
    var o = this.o, names = [], seen = new Set();
    this.visibleSeries().forEach(function (s) { if (s.name && s.group != null && !seen.has(s.group)) { seen.add(s.group); names.push(s.name); } });
    var xn = o.xlabel || o.xname, t = (o.ylabel || 'y') + (xn ? ' versus ' + xn : '') + ' plot. ';
    if (names.length) {
      var v = this.dataView();
      t += names.length + ' series: ' + names.slice(0, 6).join(', ') + (names.length > 6 ? ' and ' + (names.length - 6) + ' more' : '') +
        '. Horizontal axis from ' + short(v.x0) + ' to ' + short(v.x1) + ', vertical axis from ' + short(v.y0) + ' to ' + short(v.y1) + '. ';
    } else { var e = this.series.length && !this.visibleSeries().length ? 'Every series is hidden.' : o.empty || 'No data.'; t += e + (/[.!?]$/.test(e) ? ' ' : '. '); }   // the empty texts are sentences
    t += o.equal && !o.xlog && !o.ylog ? KEYS_EQ : KEYS;
    if (o.onSeriesKey) t += ' L lists the series to show or hide.';
    if (t !== this._label) { this._label = t; this.canvas.setAttribute('aria-label', t); }
  };

  // a series with a parent (the band between the ±10 % curves) is hidden with it
  P.visibleSeries = function () { var h = this.hidden; return this.series.filter(function (s) { return !h.has(s.group) && !(s.parent != null && h.has(s.parent)); }); };

  // a number on an axis is written with a minus sign, not with a hyphen
  function minus(t) { return t.replace('-', '−'); }

  // whether one of these series has a point to draw (a log axis cannot show 0 or less)
  P._drawable = function (list) {
    var self = this;
    return list.some(function (s) {
      for (var i = 0; i < s.x.length; i++) if (isFinite(self.tx(s.x[i])) && isFinite(self.ty(s.y[i]))) return true;
      return false;
    });
  };
  // a point to see; all: also in a series hidden in the legend
  P.hasPoints = function (all) { return this._drawable(all ? this.series : this.visibleSeries()); };
  // whether a measured point to see lies in the view
  P.inFrame = function () {
    var self = this, v = this.view;
    return this.visibleSeries().filter(function (s) { return s.ds; }).some(function (s) {
      for (var i = 0; i < s.x.length; i++) {
        var a = self.tx(s.x[i]), b = self.ty(s.y[i]);
        if (a >= v.x0 && a <= v.x1 && b >= v.y0 && b <= v.y1) return true;
      }
      return false;
    });
  };

  P.scaleSeries = function (all) {
    var self = this, series = (all ? this.series : this.visibleSeries()).filter(function (s) { return !s.noAuto; });
    if (this.o.scaleTo === 'data' || this.o.scaleTo === 'model') {
      var chosen = series.filter(function (s) { return s.scaleRole === self.o.scaleTo; });
      if (this._drawable(chosen)) return chosen;
    }
    return series;
  };

  // the range, in axis units, of the points of these series with x from a to b; null when there is none
  P._rangeOf = function (list, a, b) {
    var self = this, r = null;
    list.forEach(function (s) {
      for (var i = 0; i < s.x.length; i++) {
        var u = self.tx(s.x[i]), v = self.ty(s.y[i]);
        if (!isFinite(u) || !isFinite(v) || u < a || u > b) continue;
        if (!r) { r = { x0: u, x1: u, y0: v, y1: v }; continue; }
        if (u < r.x0) r.x0 = u; if (u > r.x1) r.x1 = u; if (v < r.y0) r.y0 = v; if (v > r.y1) r.y1 = v;
      }
    });
    return r;
  };
  // the same for the points that set the limits. With nothing to scale to there (every point masked and no model), the
  // series left out of autoscale (masked points) count, rather than a view away from the data; and with nothing to see
  // there, the series hidden in the legend, which can be shown again at any time
  P._extent = function (a, b) {
    return this._rangeOf(this.scaleSeries(), a, b) || this._rangeOf(this.visibleSeries(), a, b) ||
           this._rangeOf(this.scaleSeries(true), a, b) || this._rangeOf(this.series, a, b);
  };
  // the range of the measured points, also of those masked or hidden; null when there is none. With another range, the
  // plot shows other data
  P.measured = function () { return this._rangeOf(this.series.filter(function (s) { return s.ds; }), -Infinity, Infinity); };

  P.autoscale = function (silent) {
    var r = this._extent(-Infinity, Infinity) || { x0: 0, x1: 1, y0: 0, y1: 1 };
    var X = padded(r.x0, r.x1, this.o.xlog), Yr = padded(r.y0, r.y1, this.o.ylog);
    this._setLimits({ x0: X[0], x1: X[1], y0: Yr[0], y1: Yr[1] });
    this.auto = true;
    this.draw();
    if (!silent && this.o.onView) this.o.onView(this.view);
  };

  // The view from the limits v, widened to the frame on an equal-scale plot. Both are kept: as long as the view is still
  // this one (every zoom and pan makes a new one), a frame of another size gets the same limits (resize).
  P._setLimits = function (v) {
    this._lim = this.view = v;
    if (this.o.equal) this._equalize('low');
    this._limView = this.view;
  };

  // same data units per pixel on both axes; 'low' keeps the lower-left corner, 'center' the centre. from: the frame
  // the view was drawn in, when the frame has just changed size (resize); the scale is taken from it
  P._equalize = function (anchor, from) {
    if (!this.box || this.o.xlog || this.o.ylog) return;
    var b = this.box, v = this.view, pw = b.x1 - b.x0, ph = b.y1 - b.y0, f = from || b, fw = f.x1 - f.x0, fh = f.y1 - f.y0;
    if (pw <= 0 || ph <= 0) return;
    if (!(fw > 0 && fh > 0)) { fw = pw; fh = ph; }
    var sx = (v.x1 - v.x0) / fw, sy = (v.y1 - v.y0) / fh, s = Math.max(sx, sy);
    var w = s * pw, h = s * ph;
    if (anchor === 'center') {
      var cx = (v.x0 + v.x1) / 2, cy = (v.y0 + v.y1) / 2;
      this.view = { x0: cx - w / 2, x1: cx + w / 2, y0: cy - h / 2, y1: cy + h / 2 };
    } else this.view = { x0: v.x0, x1: v.x0 + w, y0: v.y0, y1: v.y0 + h };
  };

  // the x range of a linked plot; y is fitted to the points in it, if there are any, unless keepY
  P.setXView = function (x0, x1, keepY) {
    if (!this.view) return;
    this.view.x0 = x0; this.view.x1 = x1; this.auto = false;
    var r = keepY ? null : this._extent(x0, x1);
    if (r) { var y = padded(r.y0, r.y1, this.o.ylog); this.view.y0 = y[0]; this.view.y1 = y[1]; }
    this.draw();
  };

  // current view in data units
  P.dataView = function () {
    var v = this.view, fx = this.o.xlog ? function (a) { return Math.pow(10, a); } : function (a) { return a; };
    var fy = this.o.ylog ? function (a) { return Math.pow(10, a); } : function (a) { return a; };
    return { x0: fx(v.x0), x1: fx(v.x1), y0: fy(v.y0), y1: fy(v.y1) };
  };

  // ---------------------------------------------------------------- drawing
  P.draw = function () {
    this._owed = this._held > 0;                         // see together
    if (this._owed || !this.W || !this.view) return;
    var c = this.ctx, T = this._T = Y.theme.get(this.o.theme), b = this.box, self = this;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.fillStyle = T.bg; c.fillRect(0, 0, this.W, this.H);
    c.font = T.fontSize + 'px ' + T.font; c.lineWidth = 1;

    var vw = this.view, xn = Math.max(2, (b.x1 - b.x0) / 80), yn = Math.max(2, (b.y1 - b.y0) / 45), eqStep, eqExp;
    if (this.o.equal && !this.o.xlog && !this.o.ylog) {     // one step and one power of ten: square grid cells
      eqStep = Math.max(niceStep(vw.x1 - vw.x0, xn), niceStep(vw.y1 - vw.y0, yn));
      eqExp = linExp(Math.max(Math.abs(vw.x0), Math.abs(vw.x1)), Math.max(Math.abs(vw.y0), Math.abs(vw.y1)));
    }
    var xt = this.o.xlog ? logTicks(vw.x0, vw.x1, Math.max(2, (b.x1 - b.x0) / 70)) : linTicks(vw.x0, vw.x1, xn, eqStep, eqExp);
    var yt = this.o.ylog ? logTicks(vw.y0, vw.y1, Math.max(2, (b.y1 - b.y0) / 40)) : linTicks(vw.y0, vw.y1, yn, eqStep, eqExp);
    // grid
    c.strokeStyle = T.minor; c.beginPath();
    xt.minor.forEach(function (v) { var p = Math.round(self.px(v)) + 0.5; c.moveTo(p, b.y0); c.lineTo(p, b.y1); });
    yt.minor.forEach(function (v) { var p = Math.round(self.py(v)) + 0.5; c.moveTo(b.x0, p); c.lineTo(b.x1, p); });
    c.stroke();
    c.strokeStyle = T.grid; c.beginPath();
    xt.ticks.forEach(function (v) { var p = Math.round(self.px(v)) + 0.5; if (p >= b.x0 && p <= b.x1) { c.moveTo(p, b.y0); c.lineTo(p, b.y1); } });
    yt.ticks.forEach(function (v) { var p = Math.round(self.py(v)) + 0.5; if (p >= b.y0 && p <= b.y1) { c.moveTo(b.x0, p); c.lineTo(b.x1, p); } });
    c.stroke();
    // zero line on linear axes
    c.strokeStyle = T.axis;
    if (!this.o.ylog && this.view.y0 < 0 && this.view.y1 > 0) { var zy = Math.round(this.py(0)) + 0.5; c.beginPath(); c.moveTo(b.x0, zy); c.lineTo(b.x1, zy); c.stroke(); }
    if (T.tick) {                                          // tick marks, inside the frame
      var bar = function (x, y, dx, dy) { c.moveTo(x, y); c.lineTo(x + dx, y + dy); };
      var marks = function (list, len) {
        list[0].forEach(function (v) { var p = self.px(v); if (p >= b.x0 && p <= b.x1) bar(p + 0.5, b.y1, 0, -len); });
        list[1].forEach(function (v) { var p = self.py(v); if (p >= b.y0 && p <= b.y1) bar(b.x0, p + 0.5, len, 0); });
      };
      c.lineWidth = T.frame; c.beginPath(); marks([xt.ticks, yt.ticks], T.tick); marks([xt.minor, yt.minor], T.tick / 2); c.stroke();
    }
    c.lineWidth = T.frame; c.strokeRect(b.x0 + 0.5, b.y0 + 0.5, b.x1 - b.x0, b.y1 - b.y0); c.lineWidth = 1;
    // tick labels
    c.fillStyle = T.ink2; c.textAlign = 'center'; c.textBaseline = 'top';
    xt.ticks.forEach(function (v, i) { var p = self.px(v); if (p >= b.x0 - 1 && p <= b.x1 + 1) c.fillText(minus(xt.labels[i]), p, b.y1 + 5); });
    // a long label (5012.300, after a deep zoom) is drawn narrower rather than over the axis title: the frames of linked plots stay in line
    var yw = Math.max(20, b.x0 - 8 - (this.o.ylabel ? 7 + T.titleSize : 0));
    c.textAlign = 'right'; c.textBaseline = 'middle';
    yt.ticks.forEach(function (v, i) { var p = self.py(v); if (p >= b.y0 - 1 && p <= b.y1 + 1) c.fillText(minus(yt.labels[i]), b.x0 - 6, p, yw); });
    if (xt.exp) {                                          // without an axis title there is no room below the labels: inside the frame
      c.textAlign = 'right';
      if (this.o.xlabel) { c.textBaseline = 'top'; c.fillText('×10' + sup(xt.exp), b.x1, b.y1 + 8 + T.fontSize); }
      else { c.textBaseline = 'bottom'; c.fillText('×10' + sup(xt.exp), b.x1 - 4, b.y1 - 3); }
    }
    if (yt.exp) { c.textAlign = 'left'; c.textBaseline = 'bottom'; c.fillText('×10' + sup(yt.exp), b.x0 + 2, b.y0 - 1 > T.fontSize - 1 ? b.y0 - 1 : b.y0 + T.fontSize + 1); }
    // axis titles
    c.fillStyle = T.ink; c.font = T.titleSize + 'px ' + T.font;
    if (this.o.xlabel) { c.textAlign = 'center'; c.textBaseline = 'bottom'; c.fillText(this.o.xlabel, (b.x0 + b.x1) / 2, this.H - 4); }
    if (this.o.ylabel) {
      c.save(); c.translate(7 + T.titleSize / 2, (b.y0 + b.y1) / 2); c.rotate(-Math.PI / 2);
      c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(this.o.ylabel, 0, 0); c.restore();
    }
    // data
    c.save(); c.beginPath(); c.rect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0); c.clip();
    var vis = this.visibleSeries();
    vis.forEach(function (s) { if (s.mode === 'area') self._area(c, s); else if (s.mode === 'band') self._band(c, s); });
    vis.forEach(function (s) { if (s.mode === 'lines') self._line(c, s); });
    vis.forEach(function (s) { if (s.mode !== 'lines' && s.mode !== 'area' && s.mode !== 'band') self._markers(c, s); });
    c.restore();
    var legend = this._legendPlace(c, T);
    this._notes(c, T, legend);
    var pt = this._syncPoint();
    if (this.hoverPt) {
      var hb = 4.5 * T.ms;
      c.strokeStyle = T.ink; c.lineWidth = 1.5 * T.ls;
      c.strokeRect(this.hoverPt[0] - hb, this.hoverPt[1] - hb, 2 * hb, 2 * hb);
    }
    if (!this.series.length && this.o.empty) {
      var fs = Math.round(T.titleSize * 13 / 12);
      c.fillStyle = T.ink2; c.font = fs + 'px ' + T.font;
      Plot2D.message(c, this.o.empty, b.x1 - b.x0, (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, fs);
    }
    if (legend) this._legend(c, T, legend);
    if (this.drag && this.drag.mode === 'zoom' && this.drag.moved) {
      var d = this.drag;
      c.fillStyle = T.zoomFill; c.strokeStyle = T.zoomLine; c.lineWidth = 1;
      var rx = Math.min(d.x, d.cx), ry = Math.min(d.y, d.cy), rw = Math.abs(d.cx - d.x), rh = Math.abs(d.cy - d.y);
      if (rh < 5) { ry = b.y0; rh = b.y1 - b.y0; } else if (rw < 5) { rx = b.x0; rw = b.x1 - b.x0; }
      c.fillRect(rx, ry, rw, rh); c.strokeRect(rx + 0.5, ry + 0.5, rw, rh);
    }
    if (pt) this._placeTip(pt);
    this._describe();
  };

  // Where the legend goes: right top; when it would cover points there, the first corner where it covers none, else the one with the
  // most room, with fewer names (at least 4, or all). w: its width, rows: the lines it needs. { right, top, rows }. It stays where it is as
  // long as it covers nothing there, while the user zooms, and after a click on it (the next entry is still under the mouse) until the data change.
  P._corner = function (key, w, rows, lh) {
    var was = this._leg, b = this.box, self = this, room = [0, 1, 2, 3].map(function () { return b.y1 - b.y0; });       // from the edge to the nearest point
    if (was && was.key === key && (was.kept || !this.auto || this.drag)) return was;
    this.visibleSeries().forEach(function (s) {
      for (var i = 0; i < s.x.length; i++) {
        var q = self._xy(s, i);
        if (!q || q[0] < b.x0 || q[0] > b.x1 || q[1] < b.y0 || q[1] > b.y1) continue;
        if (q[0] > b.x1 - w - 10) { room[0] = Math.min(room[0], q[1] - b.y0); room[2] = Math.min(room[2], b.y1 - q[1]); }
        if (q[0] < b.x0 + w + 10) { room[1] = Math.min(room[1], q[1] - b.y0); room[3] = Math.min(room[3], b.y1 - q[1]); }
      }
    });
    var fit = room.map(function (r) { return Math.floor((r - 18) / lh); }), order = [0, 1, 2, 3], best;      // right top, left top, right bottom, left bottom
    if (was && was.key === key) order.unshift((was.right ? 0 : 1) + (was.top ? 0 : 2));
    best = order.filter(function (k) { return fit[k] >= rows; })[0];
    if (best == null) best = order.reduce(function (a, k) { return fit[k] > fit[a] ? k : a; });
    return (this._leg = { key: key, right: best % 2 === 0, top: best < 2, rows: Math.min(rows, Math.max(fit[best], 5)) });
  };

  // the legend to draw, null when there is none: { x, y, w, h, lh, groups (those named), more (how many others) }
  P._legendPlace = function (c, T) {
    this.legendHits = [];
    if (!this.o.legend) return null;
    var groups = [], seen = {};
    this.series.forEach(function (s) {
      if (!s.legend || seen[s.group]) return;
      seen[s.group] = true;
      groups.push({ group: s.group, parent: s.parent, name: s.name, color: s.color, dash: s.dash, marker: s.mode !== 'lines' && s.mode !== 'area' && s.mode !== 'band', shape: s.shape || 0 });
    });
    if (!groups.length) return null;
    // at most legendMax names (0: no legend), and no more than fit in the plot; the last line then counts the others
    var lh = T.fontSize + 4, room = Math.floor((this.box.y1 - this.box.y0 - 20) / lh), max = Math.min(this.o.legendMax, room);
    if (groups.length > max) max = Math.min(this.o.legendMax, room - 1);
    if (max < 1) return null;
    max = Math.min(max, groups.length);
    c.font = T.fontSize + 'px ' + T.font;
    var wMax = 0, all = groups.length, place;
    groups.forEach(function (g) { wMax = Math.max(wMax, c.measureText(g.name).width); });
    var w = Math.min(wMax + 30, 220), rows = max < all ? max + 1 : all;
    place = this._corner([this.W, this.H, max].concat(groups.map(function (g) { return g.group; })).join(), w, rows, lh);
    if (place.rows < all) max = Math.min(max, place.rows - 1);
    var more = all - max, h = max * lh + 8 + (more > 0 ? lh : 0);
    return { x: place.right ? this.box.x1 - w - 6 : this.box.x0 + 6, y: place.top ? this.box.y0 + 6 : this.box.y1 - h - 6, w: w, h: h, lh: lh, groups: more > 0 ? groups.slice(0, max) : groups, more: more };
  };

  P._legend = function (c, T, place) {
    var self = this, x = place.x, y = place.y, w = place.w, h = place.h, lh = place.lh, groups = place.groups, more = place.more;
    c.font = T.fontSize + 'px ' + T.font;
    c.globalAlpha = 0.9; c.fillStyle = T.bg; c.fillRect(x, y, w, h); c.globalAlpha = 1;
    c.strokeStyle = T.grid; c.strokeRect(x + 0.5, y + 0.5, w, h);
    c.textAlign = 'left'; c.textBaseline = 'middle';
    groups.forEach(function (g, i) {
      var yy = y + 4 + i * lh + lh / 2, off = self.hidden.has(g.group) || (g.parent != null && self.hidden.has(g.parent));
      c.globalAlpha = off ? 0.35 : 1;
      c.strokeStyle = g.color; c.lineWidth = 1.5 * T.ls; c.setLineDash((g.dash || []).map(function (v) { return v * T.ls; })); c.beginPath(); c.moveTo(x + 6, yy); c.lineTo(x + 20, yy); c.stroke(); c.setLineDash([]);
      if (g.marker) {
        var mk = 3.5 * T.ms; c.fillStyle = g.color;
        if (g.shape) { c.beginPath(); markPath(c, g.shape, x + 13.25, yy, mk / 2); c.fill(); } else c.fillRect(x + 13.25 - mk / 2, yy - mk / 2, mk, mk);
      }
      // the name of a hidden series stays readable (it is still a toggle): full contrast in ink-2, struck through
      c.globalAlpha = 1; c.fillStyle = off ? T.ink2 : T.ink;
      var name = g.name;
      while (c.measureText(name).width > w - 30 && name.length > 4) name = name.slice(0, -2);
      var shown = name === g.name ? name : name + '…';
      c.fillText(shown, x + 25, yy);
      if (off) { c.strokeStyle = T.ink2; c.lineWidth = 1; c.beginPath(); c.moveTo(x + 25, yy); c.lineTo(x + 25 + c.measureText(shown).width, yy); c.stroke(); }
      self.legendHits.push({ x0: x, x1: x + w, y0: yy - lh / 2, y1: yy + lh / 2, group: g.group });
    });
    if (more > 0) { c.fillStyle = T.ink2; c.fillText('+' + more + ' more', x + 25, y + 4 + groups.length * lh + lh / 2); }
  };

  // ---------------------------------------------------------------- interaction
  P._bind = function () {
    var self = this, cv = this.canvas;
    function validView(v) { return !!(v && isFinite(v.x0) && isFinite(v.x1) && isFinite(v.y0) && isFinite(v.y1) && v.x1 > v.x0 && v.y1 > v.y0); }
    function pos(e) { var r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
    function inBox(p) { var b = self.box; return p[0] >= b.x0 && p[0] <= b.x1 && p[1] >= b.y0 && p[1] <= b.y1; }
    function legendAt(x, y) { return self.legendHits.filter(function (h) { return x >= h.x0 && x <= h.x1 && y >= h.y0 && y <= h.y1; })[0]; }
    cv.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    cv.addEventListener('mousedown', function (e) {
      var p = pos(e);
      if (!self.view || !inBox(p)) return;
      if (self.o.onInteract && !legendAt(p[0], p[1])) self.o.onInteract();   // a press on the legend: only once it is a drag
      var pan = e.button === 2 || e.shiftKey;
      if (self._pc) { clearTimeout(self._pc); self._pc = 0; }            // a second press: a double-click, not a point click
      self.drag = { mode: pan ? 'pan' : 'zoom', x: p[0], y: p[1], cx: p[0], cy: p[1], v: Object.assign({}, self.view), moved: false, clicks: e.detail || 1 };
      if (self._raf) { cancelAnimationFrame(self._raf); self._raf = 0; }   // a hover queued before the press
      if (self._hov) { self._hov = null; self.tip.hidden = true; self.draw(); }   // no hover tooltip while dragging (a keyboard point stays)
      e.preventDefault();
    });
    window.addEventListener('mousemove', self._winMove = function (e) {
      var d = self.drag;
      if (!d) return;
      var p = pos(e);
      d.cx = Math.max(self.box.x0, Math.min(self.box.x1, p[0])); d.cy = Math.max(self.box.y0, Math.min(self.box.y1, p[1]));
      if (!d.moved && Math.abs(p[0] - d.x) + Math.abs(p[1] - d.y) > 3) {
        d.moved = true;
        if (self.o.onInteract) self.o.onInteract();
      }
      if (d.mode === 'pan' && d.moved) {
        var b = self.box, v = d.v, dx = (p[0] - d.x) / (b.x1 - b.x0) * (v.x1 - v.x0), dy = (p[1] - d.y) / (b.y1 - b.y0) * (v.y1 - v.y0);
        self.view = { x0: v.x0 - dx, x1: v.x1 - dx, y0: v.y0 + dy, y1: v.y1 + dy };
        self.auto = false;
        if (self.o.onManualView) self.o.onManualView();
      }
      self.draw();
    });
    window.addEventListener('mouseup', self._winUp = function () {
      var d = self.drag;
      if (!d) return;
      self.drag = null;
      if (d.mode === 'zoom' && d.moved) {
        var w = Math.abs(d.cx - d.x), h = Math.abs(d.cy - d.y), v = self.view;
        var X0 = self.ix(Math.min(d.x, d.cx)), X1 = self.ix(Math.max(d.x, d.cx)), Y0 = self.iy(Math.max(d.y, d.cy)), Y1 = self.iy(Math.min(d.y, d.cy));
        var nv = (w >= 5 && h >= 5) ? { x0: X0, x1: X1, y0: Y0, y1: Y1 }
          : (w >= 5) ? { x0: X0, x1: X1, y0: v.y0, y1: v.y1 }
          : (h >= 5) ? { x0: v.x0, x1: v.x1, y0: Y0, y1: Y1 } : null;
        // same scale on both axes: a box thin in one direction zooms the other axis by the same factor, around its
        // centre (as the x and y keys); with that axis left as it was, _equalize would undo the zoom and only move the view
        if (nv && self.o.equal && !self.o.xlog && !self.o.ylog && !(w >= 5 && h >= 5)) {
          var kz = w >= 5 ? (X1 - X0) / (v.x1 - v.x0) : (Y1 - Y0) / (v.y1 - v.y0);
          var mx = (v.x0 + v.x1) / 2, my = (v.y0 + v.y1) / 2, hx = (v.x1 - v.x0) * kz / 2, hy = (v.y1 - v.y0) * kz / 2;
          nv = w >= 5 ? { x0: X0, x1: X1, y0: my - hy, y1: my + hy } : { x0: mx - hx, x1: mx + hx, y0: Y0, y1: Y1 };
        }
        if (!validView(nv)) { self.draw(); return; }
        self.view = nv;
        self.auto = false;
        if (self.o.equal) self._equalize('center');
        if (self.o.onManualView) self.o.onManualView();      // last: it can put the limits from the points back
        self.draw();
        if (self.o.onView) self.o.onView(self.view);
      } else if (d.mode === 'pan' && d.moved) {
        self._describe();                                // skipped while dragging: the label says the new ranges now
        if (self.o.onView) self.o.onView(self.view);
      } else if (d.mode === 'zoom') click(d.x, d.y, d.clicks > 1);
    });
    // a click or a tap, not a drag. again: the second one of a double-click
    function click(x, y, again) {
      var hit = legendAt(x, y);
      if (hit) {
        if (self.hidden.has(hit.group)) self.hidden.delete(hit.group); else self.hidden.add(hit.group);   // draw() drops a point on it
        if (self._leg) self._leg.kept = true;
        self._legClick = true;                               // the legend also stays when the owner gives the series again for this click
        try {
          Plot2D.together([self], function () {
            if (self.auto) self.autoscale(true); else self.draw();
            if (self.o.onHide) self.o.onHide(hit.group, self.hidden.has(hit.group));
          });
        } finally { self._legClick = false; }
      }
      else if (!again) {
        // Run once the double-click time has passed, so a double-click (autoscale) is not also a click: a second press cancels it.
        // A point: as the hover, same radius, not one hidden past the frame
        var act = null;
        if (self.o.onPointClick && (!self.o.pointClickActive || self.o.pointClickActive())) {
          var nb = self._nearest([x, y], self._reach || HIT, true);
          if (nb) act = function () { self.o.onPointClick(nb.s, nb.i); };
        } else if (self.o.onClick) { var dv = self.dataAt(x, y); act = function () { self.o.onClick(dv[0], dv[1]); }; }
        if (act) { var tok = self._pc = setTimeout(function () { if (self._pc !== tok) return; self._pc = 0; act(); }, DBL_MS); }
      }
    }

    // ---- touch. A touch that starts in the frame is that of the plot: the page does not scroll and gets no mouse events. One in the margin
    // scrolls the page, and so does one finger while the plot shows everything (autoscale): there is nothing to move then.
    // t: the fingers on the plot { p: where each was, v: the view then, moved, page: may scroll the page }; it starts again when a finger comes or goes
    var t = null, tapped = null;
    function pageScrolls() { var r = document.documentElement; return !!r && r.scrollHeight > window.innerHeight + 1; }
    function fingers(e) { return Array.prototype.slice.call(e.targetTouches, 0, 2).map(pos); }
    function grab(p, moved) { t = p.length ? { p: p, v: Object.assign({}, self.view), moved: moved } : null; }
    function middle(p) { return p.length > 1 ? [(p[0][0] + p[1][0]) / 2, (p[0][1] + p[1][1]) / 2] : p[0]; }
    cv.addEventListener('touchstart', function (e) {
      var p = fingers(e), page = p.length === 1 && self.auto && pageScrolls();
      if (!self.view || (!t && !inBox(p[0])) || !e.cancelable) return;      // not cancelable: the page scrolls already
      if (!page) e.preventDefault();
      if (!t && self.o.onInteract && !legendAt(p[0][0], p[0][1])) self.o.onInteract();
      if (self._pc) { clearTimeout(self._pc); self._pc = 0; }
      if (self._hov) { self._hov = null; self.tip.hidden = true; self.draw(); }
      grab(p, !!t && t.moved || p.length > 1);
      t.page = page;
    }, { passive: false });
    cv.addEventListener('touchmove', function (e) {
      var p = fingers(e);
      if (!t || !p.length || p.length !== t.p.length) return;
      if (t.page) { if (Math.hypot(p[0][0] - t.p[0][0], p[0][1] - t.p[0][1]) >= 8) t = null; return; }
      e.preventDefault();
      var a = middle(t.p), c = middle(p), v = t.v, b = self.box, kx = 1, ky = 1;
      if (!t.moved) {
        if (Math.abs(c[0] - a[0]) + Math.abs(c[1] - a[1]) < 8) return;        // a finger is never quite still in a tap
        t.moved = true;
        if (self.o.onInteract) self.o.onInteract();
      }
      if (p.length > 1) {
        var ux = Math.abs(t.p[0][0] - t.p[1][0]), uy = Math.abs(t.p[0][1] - t.p[1][1]), one = !(self.o.equal && !self.o.xlog && !self.o.ylog);
        var k = Math.max(0.05, Math.min(20, Math.hypot(ux, uy) / Math.max(10, Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]))));
        if (!(one && ux < 0.4 * uy)) kx = k;
        if (!(one && uy < 0.4 * ux)) ky = k;
      }
      // what was under the fingers stays under them
      var w = (v.x1 - v.x0) * kx, h = (v.y1 - v.y0) * ky, bw = b.x1 - b.x0, bh = b.y1 - b.y0;
      var x0 = v.x0 + (a[0] - b.x0) / bw * (v.x1 - v.x0) - (c[0] - b.x0) / bw * w, y1 = v.y1 - (a[1] - b.y0) / bh * (v.y1 - v.y0) + (c[1] - b.y0) / bh * h;
      var nv = { x0: x0, x1: x0 + w, y0: y1 - h, y1: y1 };
      if (!validView(nv)) return;
      self.view = nv; self.auto = false;
      if (self.o.onManualView) self.o.onManualView();
      self.draw();
    }, { passive: false });
    function release(e) {
      if (!t) return;
      var p = fingers(e), was = t, at = t.p[0], now = Date.now();
      if (e.cancelable) e.preventDefault();                // no mouse events after it
      grab(p, t.moved);
      if (p.length) return;
      if (was.moved) {
        self._describe(); tapped = null;
        if (self.o.onView) self.o.onView(self.view);
      } else if (e.type === 'touchend') {
        if (tapped && now - tapped.at < DBL_MS + 50 && Math.hypot(at[0] - tapped.p[0], at[1] - tapped.p[1]) < 30) { tapped = null; self._showAll(); return; }
        tapped = legendAt(at[0], at[1]) ? null : { p: at, at: now };         // a second tap on the legend hides the next series, too
        self._reach = HIT_TOUCH;
        click(at[0], at[1], false);
        if (self.o.tooltip && !self.legendHits.some(function (q) { return at[0] >= q.x0 && at[0] <= q.x1 && at[1] >= q.y0 && at[1] <= q.y1; })) self._hover(at);
      }
    }
    cv.addEventListener('touchend', release); cv.addEventListener('touchcancel', release);
    cv.addEventListener('dblclick', function () { self._showAll(); });
    cv.addEventListener('keydown', function (e) {
      if (!self.view || e.ctrlKey || e.metaKey || e.altKey) return;
      var v = self.view, k = e.key, dx = v.x1 - v.x0, dy = v.y1 - v.y0, st = e.shiftKey ? 0.02 : 0.1, nv = null;
      var eq = self.o.equal && !self.o.xlog && !self.o.ylog;  // one axis alone would be undone by _equalize: zoom both
      function zoom(kx, ky) { var cx = (v.x0 + v.x1) / 2, cy = (v.y0 + v.y1) / 2; return { x0: cx - dx * kx / 2, x1: cx + dx * kx / 2, y0: cy - dy * ky / 2, y1: cy + dy * ky / 2 }; }
      function pan(mx, my) { return { x0: v.x0 + mx * dx * st, x1: v.x1 + mx * dx * st, y0: v.y0 + my * dy * st, y1: v.y1 + my * dy * st }; }
      if (k === 'ArrowLeft') nv = pan(-1, 0); else if (k === 'ArrowRight') nv = pan(1, 0);
      else if (k === 'ArrowUp') nv = pan(0, 1); else if (k === 'ArrowDown') nv = pan(0, -1);
      else if (k === '+' || k === '=') nv = zoom(0.8, 0.8); else if (k === '-' || k === '_') nv = zoom(1.25, 1.25);
      else if (k === 'x' || k === 'y') nv = eq ? zoom(0.8, 0.8) : k === 'x' ? zoom(0.8, 1) : zoom(1, 0.8);
      else if (k === 'X' || k === 'Y') nv = eq ? zoom(1.25, 1.25) : k === 'X' ? zoom(1.25, 1) : zoom(1, 1.25);
      else if (k === '0' || k === 'Home') { e.preventDefault(); self._showAll(); return; }
      else if ((k === 'l' || k === 'L') && self.o.onSeriesKey) { e.preventDefault(); self.o.onSeriesKey(); return; }
      else if (k === '.' || k === ',') { e.preventDefault(); self._stepPoint(k === '.' ? 1 : -1); return; }
      else if (k === 'Enter' && self._kbd) {
        e.preventDefault();
        var ks = self._kbd.s, ki = self._kbd.i;            // as a mouse click on the point: onPointClick, else onClick
        if (self.o.onPointClick && (!self.o.pointClickActive || self.o.pointClickActive())) self.o.onPointClick(ks, ki);
        else if (self.o.onClick) self.o.onClick(ks.x[ki], ks.y[ki]);
        return;
      } else if (k === 'Escape' && self._kbd) { e.preventDefault(); self._leavePoint(); self.draw(); return; }
      if (!validView(nv)) return;
      e.preventDefault();
      if (self.o.onInteract) self.o.onInteract();
      self.view = nv; self.auto = false;                  // a chosen point stays chosen, draw() places it in the new view
      if (self.o.equal) self._equalize('center');
      if (self.o.onManualView) self.o.onManualView();
      self.draw();
      clearTimeout(self._wt);
      self._wt = setTimeout(function () { if (self.o.onView) self.o.onView(self.view); }, 120);
    });
    cv.addEventListener('blur', function () { if (self._kbd) { self._leavePoint(); self.draw(); } });
    cv.addEventListener('wheel', function (e) {
      if (!self.view) return;
      var p = pos(e);
      if (!inBox(p)) return;
      e.preventDefault();
      if (!e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;    // a sideways swipe on a trackpad is no zoom
      var k = Math.exp(Math.max(-1, Math.min(1, e.deltaY * 0.0015))), ax = self.ix(p[0]), ay = self.iy(p[1]), v = self.view;
      var nv = { x0: ax + (v.x0 - ax) * k, x1: ax + (v.x1 - ax) * k, y0: ay + (v.y0 - ay) * k, y1: ay + (v.y1 - ay) * k };
      if (!validView(nv)) return;
      if (self.o.onInteract) self.o.onInteract();
      self.view = nv;
      self.auto = false;
      if (self.o.equal) self._equalize('center');
      if (self.o.onManualView) self.o.onManualView();
      self.draw();
      clearTimeout(self._wt);
      self._wt = setTimeout(function () { if (self.o.onView) self.o.onView(self.view); }, 120);
    }, { passive: false });
    cv.addEventListener('mousemove', function (e) {
      if (self.drag || !self.o.tooltip) return;
      self._reach = HIT;
      var p = pos(e);
      if (self._raf) return;
      self._raf = requestAnimationFrame(function () { self._raf = 0; self._hover(p); });
    });
    // the mouse point goes with the mouse; a point chosen with the keys keeps its tooltip
    cv.addEventListener('mouseleave', function () {
      self._mouse = null;
      if (self._raf) { cancelAnimationFrame(self._raf); self._raf = 0; }   // a hover queued before the mouse left
      if (self._hov) { self._hov = null; self.tip.hidden = true; self.draw(); }
    });
  };

  P._hover = function (p) {
    if (this.drag) return;
    var r = this.canvas.getBoundingClientRect();
    this._mouse = [p[0] + r.left, p[1] + r.top];          // viewport (client) coordinates: _syncPoint keeps the mouse point under it
    var best = this._nearest(p, this._reach || HIT, true); // points past the frame (in the margin) have no hover tooltip
    if (!best) { if (this._hov) { this._hov = null; this.tip.hidden = true; this.draw(); } return; }   // a keyboard point stays
    if (this._hov && this._hov.s === best.s && this._hov.i === best.i) return;
    if (this._kbd && this.live) { clearTimeout(this._liveT); this.live.textContent = ''; }   // its values no longer apply
    this._kbd = null;                                     // the mouse takes over: Enter, . and , start again from the keys
    this._hov = { s: best.s, i: best.i };
    this.draw();
  };

  // . and , : the next or previous point of the series that have tooltips, one series after the other
  P._stepPoint = function (dir) {
    if (!this.o.tooltip || !this.view) return;
    var list = this.visibleSeries().filter(function (s) { return s.hover && s.x.length; });
    if (!list.length) return;
    var total = list.reduce(function (a, s) { return a + s.x.length; }, 0), k = this._kbd, si = k ? list.indexOf(k.s) : -1, i, q = null;
    if (si < 0) { si = dir > 0 ? 0 : list.length - 1; i = dir > 0 ? -1 : list[si].x.length; } else i = k.i;
    for (var t = 0; t < total && !q; t++) {                 // points that cannot be drawn (log of a negative value) are passed over
      i += dir;
      if (i < 0) { si = (si - 1 + list.length) % list.length; i = list[si].x.length - 1; }
      else if (i >= list[si].x.length) { si = (si + 1) % list.length; i = 0; }
      q = this._xy(list[si], i);
    }
    if (!q) return;
    this._kbd = { s: list[si], i: i }; this._hov = null;
    this.draw();
    // read out once, when chosen; the same text again (a single point stepped onto twice) is cleared first
    if (this.live && this.tip && !this.tip.hidden) {
      var raw = this.tip.innerText || this.tip.textContent || '', live = this.live;     // innerText keeps the line breaks
      var text = raw.split(/\n/).map(function (t) { return t.trim(); }).filter(Boolean).join(', ');
      clearTimeout(this._liveT);                          // a write still pending from a faster step is dropped
      if (live.textContent === text) { live.textContent = ''; this._liveT = setTimeout(function () { live.textContent = text; }, 50); }
      else live.textContent = text;
    }
  };
  P._leavePoint = function () {
    this._kbd = null; this._hov = null; this.hoverPt = null;
    if (this.tip) this.tip.hidden = true;
    if (this.live) { clearTimeout(this._liveT); this.live.textContent = ''; }   // no values of a point no longer chosen
  };

  // in draw(): the highlight of the chosen point in the current view. A point whose series is hidden or that cannot
  // be drawn is left, and so is a mouse point outside the view; a keyboard point outside the view keeps its tooltip.
  P._syncPoint = function () {
    var ref = this._kbd || this._hov;
    if (!ref) { this.hoverPt = null; return null; }
    var q = this.visibleSeries().indexOf(ref.s) >= 0 ? this._xy(ref.s, ref.i) : null, b = this.box, m = null;
    if (ref === this._hov && this._mouse) {               // the resting mouse, in canvas pixels now (the canvas may have moved)
      var r = this.canvas.getBoundingClientRect();
      m = [this._mouse[0] - r.left, this._mouse[1] - r.top];
      // a hidden or detached canvas has an empty rectangle: the mouse is not over it
      var gone = this.canvas.isConnected === false || (r.width === 0 && r.height === 0);
      if (gone || m[0] < 0 || m[1] < 0 || m[0] > this.W || m[1] > this.H) { this._mouse = null; this._leavePoint(); return null; }
    }
    // a refresh, zoom or resize moved the mouse point away from the resting mouse: the point now under it, or none
    if (m && (!q || (q[0] - m[0]) * (q[0] - m[0]) + (q[1] - m[1]) * (q[1] - m[1]) > (this._reach || HIT))) {
      var nb = this._nearest(m, this._reach || HIT, true);
      if (!nb) { this._leavePoint(); return null; }
      ref = this._hov = { s: nb.s, i: nb.i }; q = [nb.X, nb.Yp];
    }
    var inside = !!q && q[0] >= b.x0 && q[0] <= b.x1 && q[1] >= b.y0 && q[1] <= b.y1;
    if (!q || (!inside && ref !== this._kbd)) { this._leavePoint(); return null; }
    this.hoverPt = inside ? q : null;
    return { s: ref.s, i: ref.i, X: q[0], Yp: q[1], inside: inside };
  };

  // the tooltip of the point _syncPoint returned, next to it (clamped to the frame when it lies outside the view).
  // Its text is rewritten only when it changes. It is visual only (aria-hidden); _stepPoint writes the live region.
  P._placeTip = function (pt) {
    if (!this.tip || !this.host || !this.o.tooltip) return;
    var b = this.box, inside = pt.inside;
    var best = { X: Math.max(b.x0, Math.min(b.x1, pt.X)), Yp: Math.max(b.y0, Math.min(b.y1, pt.Yp)) };
    var html = this.o.tooltip(pt.s, pt.i) + (inside ? '' : '<br><span class="muted">outside the view</span>');
    if (html !== this._tipHtml || this.tip.hidden) { this.tip.innerHTML = html; this._tipHtml = html; }
    this.tip.hidden = false;
    // in host coordinates: a square plot sits centred in its host
    var tw = this.tip.offsetWidth, th = this.tip.offsetHeight, ox = this.canvas.offsetLeft, oy = this.canvas.offsetTop;
    var hw = this.host.clientWidth || this.W, hh = this.host.clientHeight || this.H;
    var x = ox + best.X + 12, y = oy + best.Yp + 12;
    if (x + tw > hw) x = ox + best.X - tw - 12;
    if (y + th > hh) y = oy + best.Yp - th - 12;
    this.tip.style.left = Math.max(0, x) + 'px'; this.tip.style.top = Math.max(0, y) + 'px';
  };

  P._xy = function (s, i) {
    var a = this.tx(s.x[i]), b = this.ty(s.y[i]);
    return (isFinite(a) && isFinite(b)) ? [this.px(a), this.py(b)] : null;
  };
  P._area = function (c, s) {
    var y0 = this.ty(0), base = isFinite(y0) ? this.py(Math.max(this.view.y0, Math.min(this.view.y1, y0))) : this.box.y1, pts = [], i;
    for (i = 0; i < s.x.length; i++) { var p = this._xy(s, i); if (p) pts.push(p); }
    if (!pts.length) return;
    c.beginPath(); c.moveTo(pts[0][0], base);
    pts.forEach(function (q) { c.lineTo(q[0], q[1]); });
    c.lineTo(pts[pts.length - 1][0], base); c.closePath();
    c.globalAlpha = this._T.area; c.fillStyle = s.color; c.fill(); c.globalAlpha = 1;
    c.beginPath();
    pts.forEach(function (q, k) { if (k) c.lineTo(q[0], q[1]); else c.moveTo(q[0], q[1]); });
    c.strokeStyle = s.color; c.lineWidth = (s.width || 1.4) * this._T.ls; c.stroke();
  };
  // the region between two curves: along x, y and back along x2, y2 (points that cannot be drawn are skipped)
  P._band = function (c, s) {
    var self = this, pts = [], i, a, b;
    for (i = 0; i < s.x.length; i++) { a = this.tx(s.x[i]); b = this.ty(s.y[i]); if (isFinite(a) && isFinite(b)) pts.push([this.px(a), this.py(b)]); }
    for (i = s.x2.length - 1; i >= 0; i--) { a = self.tx(s.x2[i]); b = self.ty(s.y2[i]); if (isFinite(a) && isFinite(b)) pts.push([self.px(a), self.py(b)]); }
    if (pts.length < 3) return;
    c.beginPath(); c.moveTo(pts[0][0], pts[0][1]);
    for (i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
    c.closePath();
    c.globalAlpha = this._T.band; c.fillStyle = s.color; c.fill(); c.globalAlpha = 1;
  };
  P._line = function (c, s) {
    var prev = null, pen = false, i, p, ls = this._T.ls;
    c.lineWidth = (s.width || 1.5) * ls; c.setLineDash((s.dash || []).map(function (v) { return v * ls; }));
    if (s.colors) {                                          // one colour per segment (contributions)
      for (i = 0; i < s.x.length; i++) {
        p = this._xy(s, i);
        if (!p) { prev = null; continue; }
        if (prev) { c.strokeStyle = s.colorGroups && this.hidden.has(s.colorGroups[i]) ? s.color : s.colors[i]; c.beginPath(); c.moveTo(prev[0], prev[1]); c.lineTo(p[0], p[1]); c.stroke(); }
        prev = p;
      }
    } else {
      c.strokeStyle = s.color; c.beginPath();
      for (i = 0; i < s.x.length; i++) {
        p = this._xy(s, i);
        if (!p) { pen = false; continue; }
        if (pen) c.lineTo(p[0], p[1]); else { c.moveTo(p[0], p[1]); pen = true; }
      }
      c.stroke();
    }
    c.setLineDash([]);
  };
  P._markers = function (c, s) {
    var T = this._T, sz = (s.size || 3.2) * T.ms, h = sz / 2, i, p;
    if (s.ex || s.ey) {                                      // error bars: plus or minus one standard deviation
      c.strokeStyle = s.color; c.lineWidth = 1; c.globalAlpha = T.errorbar; c.beginPath();
      for (i = 0; i < s.x.length; i++) {
        p = this._xy(s, i);
        if (!p) continue;
        var ey = s.ey ? s.ey[i] : 0, ex = s.ex ? s.ex[i] : 0, a1, a2;
        if (ey > 0) { a1 = this.o.ylog && s.y[i] <= ey ? this.view.y0 : this.ty(s.y[i] - ey); a2 = this.ty(s.y[i] + ey); if (isFinite(a1) && isFinite(a2)) {   // to 0 or below on a log axis: down to the frame
          c.moveTo(p[0], this.py(a1)); c.lineTo(p[0], this.py(a2)); } }
        if (ex > 0) { a1 = this.tx(s.x[i] - ex); a2 = this.tx(s.x[i] + ex); if (isFinite(a1) && isFinite(a2)) { c.moveTo(this.px(a1), p[1]); c.lineTo(this.px(a2), p[1]); } }
      }
      c.stroke(); c.globalAlpha = 1;
    }
    var shape = s.shape || 0;
    if (s.hollow) {                                          // masked points: hollow and pale
      c.strokeStyle = s.color; c.lineWidth = 1; c.globalAlpha = s.alpha != null ? s.alpha : T.masked;
      if (shape) this._marks(c, s, shape, h + 0.5, 'stroke');
      else for (i = 0; i < s.x.length; i++) { p = this._xy(s, i); if (p) c.strokeRect(p[0] - h - 0.5, p[1] - h - 0.5, sz + 1, sz + 1); }
      c.globalAlpha = 1;
      return;
    }
    c.fillStyle = s.color;
    if (shape) { this._marks(c, s, shape, h, 'fill'); return; }
    for (i = 0; i < s.x.length; i++) { p = this._xy(s, i); if (p) c.fillRect(p[0] - h, p[1] - h, sz, sz); }
  };
  // The markers of a series that are not squares, in paths of 200: the time to fill one path with all of them grows much faster than their number
  // (10 s instead of a fraction of a second for 60 spectra of 10 000 points).
  P._marks = function (c, s, shape, h, draw) {
    var i, p, n = 0;
    c.beginPath();
    for (i = 0; i < s.x.length; i++) {
      p = this._xy(s, i);
      if (!p) continue;
      if (n === 200) { c[draw](); c.beginPath(); n = 0; }
      markPath(c, shape, p[0], p[1], h); n++;
    }
    c[draw]();
  };
  // one marker added to the current path; h: half the side of the square marker, the other shapes have about its area
  function markPath(c, shape, x, y, h) {
    var a;
    if (shape === 1) { a = h * 1.13; c.moveTo(x + a, y); c.arc(x, y, a, 0, 2 * Math.PI); }
    else if (shape === 3) { a = h * 1.41; c.moveTo(x, y - a); c.lineTo(x + a, y); c.lineTo(x, y + a); c.lineTo(x - a, y); c.closePath(); }
    else { a = h * 1.5; var d = shape === 4 ? -1 : 1; c.moveTo(x, y - d * a); c.lineTo(x + a, y + d * a * 0.8); c.lineTo(x - a, y + d * a * 0.8); c.closePath(); }
  }
  // labels attached to data points (frequency labels on Nyquist plots, DRT peaks): {x, y, text, color, ink, group, drop};
  // color: the dot (and drop line); ink: colour of the text, the theme ink if not given (text in a series colour can be
  // below 4.5:1 on the plot background); group: hidden with that series group; drop: a dashed line down to the x axis.
  // The text stands beside its dot. Where it would cover another label, the dot of another or the legend, it goes to the nearest free place
  // (_notePlace), with a line to its dot when that is farther away. legend: see _legendPlace
  P._notes = function (c, T, legend) {
    if (!this.notes || !this.notes.length) return;
    var b = this.box, self = this, h = this.hidden, shown = [], taken = legend ? [[legend.x, legend.y, legend.x + legend.w, legend.y + legend.h]] : [];
    c.font = T.fontSize + 'px ' + T.font; c.textBaseline = 'bottom'; c.textAlign = 'left'; c.lineJoin = 'round';
    this.notes.forEach(function (nt) {
      if (nt.group != null && h.has(nt.group)) return;
      var a = self.tx(nt.x), bb = self.ty(nt.y);
      if (!isFinite(a) || !isFinite(bb)) return;
      var X = self.px(a), Yp = self.py(bb);
      if (X < b.x0 || X > b.x1 || Yp < b.y0 || Yp > b.y1) return;
      if (nt.drop) {
        c.save(); c.strokeStyle = nt.color; c.lineWidth = 1; c.setLineDash([4, 3]);
        c.beginPath(); c.moveTo(X, Yp); c.lineTo(X, b.y1); c.stroke(); c.restore();
      }
      shown.push({ nt: nt, X: X, Y: Yp, r: 3.2 * T.ms, w: c.measureText(nt.text).width });
    });
    shown.forEach(function (q) {
      c.fillStyle = q.nt.color; c.beginPath(); c.arc(q.X, q.Y, q.r, 0, 2 * Math.PI); c.fill();
      q.at = self._notePlace(q, shown, taken, T.fontSize);
      taken.push([q.at.x - 2, q.at.y - T.fontSize - 1, q.at.x + q.w + 2, q.at.y]);
      if (q.at.far) {
        c.strokeStyle = q.nt.color; c.lineWidth = 1;
        c.beginPath(); c.moveTo(q.X, q.Y); c.lineTo(q.at.x > q.X ? q.at.x - 2 : q.at.x + q.w + 2, q.at.y - T.fontSize / 2); c.stroke();
      }
    });
    shown.forEach(function (q) {
      c.lineWidth = 3; c.strokeStyle = T.bg; c.strokeText(q.nt.text, q.at.x, q.at.y);
      c.fillStyle = q.nt.ink || T.ink; c.fillText(q.nt.text, q.at.x, q.at.y);
    });
  };
  // Where the text of label q goes, { x: left, y: bottom, far: not beside its dot }: right of the dot and just above it, else left of it, then line by
  // line higher up and below; the first place inside the frame that covers no box of taken [x0, y0, x1, y1] and no dot of another label of all.
  // Without such a place, the one that covers the least.
  P._notePlace = function (q, all, taken, fs) {
    var b = this.box, right = q.X + 7, left = q.X - 7 - q.w, best = null, least = Infinity;
    function covered(x, y) {
      var sum = 0;
      function add(x0, y0, x1, y1) { sum += Math.max(0, Math.min(x + q.w, x1) - Math.max(x, x0)) * Math.max(0, Math.min(y, y1) - Math.max(y - fs - 1, y0)); }
      taken.forEach(function (t) { add(t[0], t[1], t[2], t[3]); });
      all.forEach(function (o) { if (o !== q) add(o.X - o.r, o.Y - o.r, o.X + o.r, o.Y + o.r); });
      return sum;
    }
    function look(y, far) {
      if (y - fs - 1 < b.y0 || y > b.y1) return;
      [right, left].forEach(function (x) {
        if (!least || x < b.x0 || x + q.w > b.x1) return;
        var s = covered(x, y);
        if (s < least) { least = s; best = { x: x, y: y, far: far }; }
      });
    }
    for (var k = 0; k < 7 && least; k++) {
      look(q.Y - 5 - k * (fs + 4), k > 0);
      if (k) look(q.Y + fs + 6 + (k - 1) * (fs + 4), k > 1);
    }
    return best || { x: right + q.w > b.x1 ? left : right, y: q.Y - fs - 6 < b.y0 ? q.Y + fs + 6 : q.Y - 5, far: false };      // a plot too small for the text
  };
  // inFrame: only points inside the frame, so a point just past the edge does not hide a nearer one inside it
  P._nearest = function (p, maxD2, inFrame) {
    var best = null, bd = maxD2, self = this, b = this.box;
    if (!this.view) return null;
    this.visibleSeries().forEach(function (s) {
      if (!s.hover) return;
      for (var i = 0; i < s.x.length; i++) {
        var q = self._xy(s, i);
        if (!q || (inFrame && (q[0] < b.x0 || q[0] > b.x1 || q[1] < b.y0 || q[1] > b.y1))) continue;
        var dx = q[0] - p[0], dy = q[1] - p[1], d = dx * dx + dy * dy;
        if (d < bd) { bd = d; best = { s: s, i: i, X: q[0], Yp: q[1] }; }
      }
    });
    return best;
  };
  P.dataAt = function (px, py) {
    var a = this.ix(px), b = this.iy(py);
    return [this.o.xlog ? Math.pow(10, a) : a, this.o.ylog ? Math.pow(10, b) : b];
  };

  P.toDataURL = function () { return this.canvas.toDataURL('image/png'); };

  // for plots in dialogs: drops the window listeners and the resize observer once the plot is gone
  P.destroy = function () {
    if (this._winMove) window.removeEventListener('mousemove', this._winMove);
    if (this._winUp) window.removeEventListener('mouseup', this._winUp);
    if (this.ro) this.ro.disconnect();
    unwatchDpr(this);
    if (this._raf) { cancelAnimationFrame(this._raf); this._raf = 0; }   // a queued hover
    clearTimeout(this._wt);                                               // a pending onView
    clearTimeout(this._liveT);                                            // a pending live-region write
    clearTimeout(this._pc);                                               // a pending point click
  };

  // static helper for reports: render series offscreen and return a PNG data URL
  Plot2D.image = function (series, opts, w, h) {
    var pl = new Plot2D(null, Object.assign({ width: w, height: h, scale: 2 }, opts));
    pl.setSeries(series);
    return pl.toDataURL();
  };

  // The canvas of this plot drawn anew with another theme and size: the series to see, the same view, the labels.
  // o: { theme, width, height, scale } and other options that differ (xlabel)
  P.picture = function (o) {
    var self = this, pl = new Plot2D(null, Object.assign({}, this.o, o));
    pl.setSeries(this.visibleSeries());
    pl.notes = (this.notes || []).filter(function (n) { return n.group == null || !self.hidden.has(n.group); });
    if (this.view) {
      if (this.view === this._limView) pl._setLimits(Object.assign({}, this._lim));
      else { pl.view = Object.assign({}, this.view); if (this.o.equal) pl._equalize('center'); }
      pl.auto = false;
    }
    pl.draw();
    return pl.canvas;
  };

  return Plot2D;
})();
