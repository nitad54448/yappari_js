/*  Plot3D - orthographic 3D scatter on a canvas, points coloured by their z value (colour map --map-k of style.css,
 *  through Y.theme.ramp).
 *  setData({ x, y, z: arrays, labels: {x, y, z}, xlog })   y is usually the number of the dataset, a whole number.
 *  The axes have the ticks of Plot2D: labels with the decimals of their step, a power of ten shared by an axis and
 *  written after its name, whole decades on a log axis. The y axis has whole numbers only.
 *  Drag = rotate, wheel = zoom, double-click = reset view. Touch: one finger = rotate, two = zoom, double tap = reset view.
 *  Keys, when the plot has the focus (Tab): arrows = rotate (Shift: small steps), + and - = zoom, 0 or Home = reset view.
 */
Y.Plot3D = (function () {
  'use strict';

  var AX = Y.Plot2D.axis;
  // three values of the colour bar, top to bottom, with a shared power of ten and three digits of their span
  function barLabels(r) {
    var exp = AX.exp(r.lo, r.hi), sc = Math.pow(10, exp);
    var dec = Math.max(0, Math.min(8, 2 - Math.floor(Math.log10((r.hi - r.lo) / sc) + 1e-9)));
    return { exp: exp, text: [r.hi, (r.hi + r.lo) / 2, r.lo].map(function (v) { var t = (v / sc).toFixed(dec); return +t === 0 ? t.replace('-', '') : t; }) };
  }

  function Plot3D(host) {
    this.host = host; this.data = null;
    this.canvas = document.createElement('canvas'); this.canvas.className = 'plot-canvas';
    this.canvas.tabIndex = 0;                         // keys: arrows rotate, + and - zoom, 0 resets the view
    this.canvas.setAttribute('role', 'application'); this.canvas.setAttribute('aria-roledescription', 'plot');
    host.appendChild(this.canvas);
    this.ctx = this.canvas.getContext('2d');
    this.reset();
    var self = this;
    if (window.ResizeObserver) { this.ro = new ResizeObserver(function () { self.resize(); }); this.ro.observe(host); }
    if (Y.Plot2D && Y.Plot2D.watchDpr) Y.Plot2D.watchDpr(this);   // resized when devicePixelRatio changes
    this._bind();
    this.resize();
  }
  var P = Plot3D.prototype;

  // how far the numbers and the names of the axes are from the box, in half edges of it
  P.out = [1.12, 1.35];

  P.reset = function () { this.az = -0.95; this.el = 0.42; this.zoom = 1; };

  P.resize = function () {
    var w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h) return;
    var dpr = window.devicePixelRatio || 1;
    this.W = w; this.H = h; this.dpr = dpr;
    this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr);
    this.canvas.style.width = w + 'px'; this.canvas.style.height = h + 'px';
    this.draw();
  };

  P.setData = function (d) {
    this.data = d;
    if (!d || !d.x.length) { this.draw(); return; }
    var n = d.x.length, X = new Float64Array(n), rng = function () { return { lo: Infinity, hi: -Infinity }; };
    var rx = rng(), ry = rng(), rz = rng();
    for (var k = 0; k < n; k++) {
      X[k] = d.xlog ? (d.x[k] > 0 ? Math.log10(d.x[k]) : NaN) : d.x[k];
      if (isFinite(X[k]) && isFinite(d.z[k])) {
        rx.lo = Math.min(rx.lo, X[k]); rx.hi = Math.max(rx.hi, X[k]);
        ry.lo = Math.min(ry.lo, d.y[k]); ry.hi = Math.max(ry.hi, d.y[k]);
        rz.lo = Math.min(rz.lo, d.z[k]); rz.hi = Math.max(rz.hi, d.z[k]);
      }
    }
    [rx, ry, rz].forEach(function (r) {
      if (!isFinite(r.lo)) { r.lo = 0; r.hi = 1; }
      if (r.hi - r.lo <= 1e-12 * Math.max(Math.abs(r.lo), Math.abs(r.hi))) {   // one value, or equal up to round-off
        var c = (r.lo + r.hi) / 2, d = Math.abs(c) * 0.1 || 0.5; r.lo = c - d; r.hi = c + d;
      }
    });
    this.X = X; this.rx = rx; this.ry = ry; this.rz = rz;
    this.draw();
  };

  // normalised coordinates in [-1, 1]
  P._n = function (v, r) { return -1 + 2 * (v - r.lo) / (r.hi - r.lo); };
  // projection: returns [screenX, screenY, depth] (larger depth = farther away)
  P._p = function (u, v, w) {
    var ca = Math.cos(this.az), sa = Math.sin(this.az), ce = Math.cos(this.el), se = Math.sin(this.el);
    var x1 = u * ca - v * sa, y1 = u * sa + v * ca;
    var s = this.scale;
    return [this.cx + s * x1, this.cy - s * (w * ce + y1 * se), y1 * ce - w * se];
  };

  P.draw = function () {
    if (!this.W) return;
    var c = this.ctx, T = Y.theme.get(this.theme), self = this;                     // colours, fonts and sizes from style.css
    var bg = T.bg, grid = T.grid, ink = T.ink, ink2 = T.ink2, font = T.font, fs = T.fontSize + 'px ', ts = T.titleSize + 'px ';
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.fillStyle = bg; c.fillRect(0, 0, this.W, this.H);
    c.font = fs + font;
    var has = this.data && this.data.x.length, L = has ? this.data.labels : null, empty = (this.data && this.data.empty) || 'Select datasets to see them in 3D.';
    var label = 'Three-dimensional plot. ' + (has ? L.z + ' against ' + L.x + ' and ' + L.y + ', ' + has + (has === 1 ? ' point' : ' points') + ', coloured by ' + L.z + '. ' :
      empty + ' ') + 'Keys: arrows rotate, plus and minus zoom, 0 resets the view.';
    if (label !== this._label) { this._label = label; this.canvas.setAttribute('aria-label', label); }
    if (!has) { c.fillStyle = ink2; Y.Plot2D.message(c, empty, this.W, this.W / 2, this.H / 2, T.fontSize); return; }
    var bar = barLabels(this.rz), side = Math.max(64, 26 + Math.max.apply(null, bar.text.map(function (t) { return c.measureText(t).width; })));
    var plotW = this.W - side - 26;
    this.cx = plotW / 2 + 10; this.cy = this.H / 2 + 10;
    this.scale = Math.min(plotW, this.H) * 0.3 * this.zoom;
    var near = this.out[0], far = this.out[1];

    // box: back faces with grid
    var faces = [
      { axis: 0, val: -1 }, { axis: 0, val: 1 }, { axis: 1, val: -1 }, { axis: 1, val: 1 }
    ].map(function (f) { var p = f.axis === 0 ? self._p(f.val, 0, 0) : self._p(0, f.val, 0); f.depth = p[2]; return f; });
    var backU = faces[0].depth > faces[1].depth ? -1 : 1, backV = faces[2].depth > faces[3].depth ? -1 : 1;
    var floorW = Math.sin(this.el) >= 0 ? -1 : 1;
    var ax = this.data.xlog ? AX.log(this.rx.lo, this.rx.hi, 5) : AX.lin(this.rx.lo, this.rx.hi, 5);
    var ay = AX.lin(this.ry.lo, this.ry.hi, 5, Math.max(1, AX.step(this.ry.hi - this.ry.lo, 5)), 0), az = AX.lin(this.rz.lo, this.rz.hi, 5);
    var tx = ax.ticks, ty = ay.ticks, tz = az.ticks;
    var line = function (a, b) { c.moveTo(a[0], a[1]); c.lineTo(b[0], b[1]); };
    c.strokeStyle = grid; c.lineWidth = 1; c.beginPath();
    tx.forEach(function (v) { var u = self._n(v, self.rx); line(self._p(u, -1, floorW), self._p(u, 1, floorW)); line(self._p(u, backV, -1), self._p(u, backV, 1)); });
    ty.forEach(function (v) { var w = self._n(v, self.ry); line(self._p(-1, w, floorW), self._p(1, w, floorW)); line(self._p(backU, w, -1), self._p(backU, w, 1)); });
    tz.forEach(function (v) { var w = self._n(v, self.rz); line(self._p(-1, backV, w), self._p(1, backV, w)); line(self._p(backU, -1, w), self._p(backU, 1, w)); });
    c.stroke();
    c.strokeStyle = T.axis; c.beginPath();
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (q, k, arr) {
      var r = arr[(k + 1) % 4];
      line(self._p(q[0], q[1], floorW), self._p(r[0], r[1], floorW));
    });
    line(self._p(backU, backV, -1), self._p(backU, backV, 1));
    line(self._p(-backU, backV, -1), self._p(-backU, backV, 1));
    line(self._p(backU, -backV, -1), self._p(backU, -backV, 1));
    c.stroke();

    // points, far to near
    var d = this.data, n = d.x.length, sx = new Float32Array(n), sy = new Float32Array(n), dep = new Float32Array(n), ci = new Uint8Array(n), order = [];
    for (var k = 0; k < n; k++) {
      if (!isFinite(this.X[k]) || !isFinite(d.z[k])) continue;
      var w = this._n(d.z[k], this.rz), p = this._p(this._n(this.X[k], this.rx), this._n(d.y[k], this.ry), w);
      sx[k] = p[0]; sy[k] = p[1]; dep[k] = p[2]; ci[k] = Math.round((w + 1) / 2 * 63); order.push(k);
    }
    if (!this.dragging || order.length < 60000) order.sort(function (a, b) { return dep[b] - dep[a]; });
    var sz = (n > 50000 ? 1.6 : n > 8000 ? 2.2 : 3) * T.ms;
    var MAP = Y.theme.ramp(64);
    order.forEach(function (k2) { c.fillStyle = MAP[ci[k2]]; c.fillRect(sx[k2] - sz / 2, sy[k2] - sz / 2, sz, sz); });

    // tick labels on the front edges
    c.fillStyle = ink2; c.textBaseline = 'middle';
    var frontV = -backV, frontU = -backU;
    tx.forEach(function (v, i) { var p = self._p(self._n(v, self.rx), frontV * near, floorW); c.textAlign = 'center'; c.fillText(AX.minus(ax.labels[i]), p[0], p[1] + 4); });
    ty.forEach(function (v, i) { var p = self._p(frontU * near, self._n(v, self.ry), floorW); c.textAlign = 'center'; c.fillText(ay.labels[i], p[0], p[1] + 4); });
    var zEdge = self._p(-backU, backV, 0)[0] < self._p(backU, -backV, 0)[0] ? [-backU, backV] : [backU, -backV];
    tz.forEach(function (v, i) { var p = self._p(zEdge[0], zEdge[1], self._n(v, self.rz)); c.textAlign = 'right'; c.fillText(AX.minus(az.labels[i]), p[0] - 6, p[1]); });
    c.fillStyle = ink; c.font = ts + font; c.textAlign = 'center';
    var lx = self._p(0, frontV * far, floorW), ly = self._p(frontU * far, 0, floorW), lz = self._p(zEdge[0], zEdge[1], 1.18);
    var title = function (t, exp) { return t + (exp ? '  ×10' + AX.sup(exp) : ''); };
    c.fillText(title(d.labels.x, ax.exp), lx[0], lx[1] + 6); c.fillText(d.labels.y, ly[0], ly[1] + 6); c.fillText(title(d.labels.z, az.exp), lz[0], lz[1] - 6);

    // colour bar
    var bx = this.W - side, by = 30, bh = this.H - 70;
    for (var j = 0; j < bh; j++) { c.fillStyle = MAP[Math.round((1 - j / bh) * 63)]; c.fillRect(bx, by + j, 14, 1.5); }
    c.strokeStyle = T.axis; c.strokeRect(bx + 0.5, by + 0.5, 14, bh);
    c.fillStyle = ink2; c.font = fs + font; c.textAlign = 'left';
    [by + 4, by + bh / 2, by + bh - 2].forEach(function (y, i) { c.fillText(AX.minus(bar.text[i]), bx + 18, y); });
    if (bar.exp) c.fillText('×10' + AX.sup(bar.exp), bx, by - 12);
  };

  // the canvas of this plot drawn anew, as seen now, with another theme and size: o as for Plot2D.picture
  P.picture = function (o) {
    var pl = Object.create(this);
    pl.canvas = document.createElement('canvas'); pl.ctx = pl.canvas.getContext('2d');
    pl.out = [1.24, 1.62];                               // a small picture with large text: the names clear of the numbers
    pl.theme = o.theme; pl.W = o.width; pl.H = o.height; pl.dpr = o.scale; pl.dragging = false;
    pl.canvas.width = Math.round(o.width * o.scale); pl.canvas.height = Math.round(o.height * o.scale);
    pl.draw();
    return pl.canvas;
  };

  P._bind = function () {
    var self = this, cv = this.canvas, last = null;
    cv.addEventListener('mousedown', function (e) { if (!self.data || !self.data.x.length) return; last = [e.clientX, e.clientY]; self.dragging = true; e.preventDefault(); });
    window.addEventListener('mousemove', self._winMove = function (e) {
      if (!last) return;
      self.az += (e.clientX - last[0]) * 0.01;
      self.el = Math.max(-1.5, Math.min(1.5, self.el + (e.clientY - last[1]) * 0.01));
      last = [e.clientX, e.clientY];
      if (!self._raf) self._raf = requestAnimationFrame(function () { self._raf = 0; self.draw(); });
    });
    window.addEventListener('mouseup', self._winUp = function () { if (last) { last = null; self.dragging = false; self.draw(); } });
    cv.addEventListener('wheel', function (e) {
      if (!self.data || !self.data.x.length) return;
      e.preventDefault();
      self.zoom = Math.max(0.3, Math.min(5, self.zoom * Math.exp(-e.deltaY * 0.001)));
      self.draw();
    }, { passive: false });
    cv.addEventListener('dblclick', function () { self.reset(); self.draw(); });
    // touch: the page does not scroll from a touch on the plot; hold: the fingers, and the zoom when they came
    var hold = null, tapped = 0;
    function fingers(e) { return Array.prototype.slice.call(e.targetTouches, 0, 2).map(function (f) { return [f.clientX, f.clientY]; }); }
    function apart(p) { return p.length > 1 ? Math.max(10, Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1])) : 0; }
    function grab(p, moved) { hold = p.length ? { p: p, d: apart(p), zoom: self.zoom, moved: moved } : null; self.dragging = !!hold; }
    cv.addEventListener('touchstart', function (e) {
      if (!self.data || !self.data.x.length) return;
      e.preventDefault(); grab(fingers(e), !!hold && hold.moved || e.targetTouches.length > 1);
    }, { passive: false });
    cv.addEventListener('touchmove', function (e) {
      var p = fingers(e);
      if (!hold || !p.length || p.length !== hold.p.length) return;
      e.preventDefault();
      var dx = p[0][0] - hold.p[0][0], dy = p[0][1] - hold.p[0][1];
      if (!hold.moved && Math.abs(dx) + Math.abs(dy) < 8) return;             // a finger is never quite still in a tap
      hold.moved = true;
      if (p.length > 1) self.zoom = Math.max(0.3, Math.min(5, hold.zoom * apart(p) / hold.d));
      else { self.az += dx * 0.01; self.el = Math.max(-1.5, Math.min(1.5, self.el + dy * 0.01)); hold.p = p; }
      if (!self._raf) self._raf = requestAnimationFrame(function () { self._raf = 0; self.draw(); });
    }, { passive: false });
    function release(e) {
      if (!hold) return;
      var was = hold, now = Date.now();
      if (e.cancelable) e.preventDefault();
      grab(fingers(e), was.moved);
      if (hold) return;
      if (!was.moved && e.type === 'touchend') { if (now - tapped < 350) { tapped = 0; self.reset(); } else tapped = now; } else tapped = 0;
      self.draw();
    }
    cv.addEventListener('touchend', release); cv.addEventListener('touchcancel', release);
    cv.addEventListener('keydown', function (e) {
      if (!self.data || !self.data.x.length || e.ctrlKey || e.metaKey || e.altKey) return;
      var k = e.key, st = e.shiftKey ? 0.02 : 0.1;
      if (k === 'ArrowLeft') self.az -= st; else if (k === 'ArrowRight') self.az += st;
      else if (k === 'ArrowUp') self.el = Math.max(-1.5, Math.min(1.5, self.el + st));
      else if (k === 'ArrowDown') self.el = Math.max(-1.5, Math.min(1.5, self.el - st));
      else if (k === '+' || k === '=') self.zoom = Math.min(5, self.zoom * 1.15);
      else if (k === '-' || k === '_') self.zoom = Math.max(0.3, self.zoom / 1.15);
      else if (k === '0' || k === 'Home') self.reset();
      else return;
      e.preventDefault();
      self.draw();
    });
  };

  return Plot3D;
})();
