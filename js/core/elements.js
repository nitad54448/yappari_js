/*  Element library.
 *  Each element: kind, title, formula (text), params[], z(w, p, o, re, im, lnw)
 *    w      Float64Array of angular frequencies (rad/s)
 *    p      full parameter vector of the circuit, o = offset of this element's first parameter
 *    re,im  output arrays (same length as w)
 *    lnw    optional: ln w, all finite; ω^n is then computed as exp(n ln ω), which is faster than Math.pow
 *  z may depend on nothing but w and the parameters of the element: the evaluator (Y.circuit.makeEvaluator) calls it
 *  again only when one of them has changed.
 *  Parameter fields: suffix (appended to the element name, e.g. Q1 + '_n'), label, unit,
 *    def (default value), min/max (default limits), scale ('log' = fitted as ln p, 'lin'), fit (fitted by default).
 *  Equations follow help/theory.md of Yappari 5.1 (W, Wo, Ws, Zarc/CPE).
 */
Y.defineCore('elements', function (Y) {
  'use strict';
  var HALF_PI = Math.PI / 2;

  function P(suffix, label, unit, def, min, max, scale, fit) {
    return { suffix: suffix, label: label, unit: unit, def: def, min: min, max: max, scale: scale, fit: fit };
  }

  // tanh(c + i c): odd in c, including negative B allowed by custom bounds / unbounded fits.
  function tanhDiag(c, out) {
    if (Math.abs(c) > 20) { out[0] = c < 0 ? -1 : 1; out[1] = 0; return; } // error < 1e-17
    var c2 = 2 * c, den = Math.cosh(c2) + Math.cos(c2);
    out[0] = Math.sinh(c2) / den;
    out[1] = Math.sin(c2) / den;
  }

  var E = {};

  E.R = {
    kind: 'R', title: 'Resistor', formula: 'Z = R',
    params: [P('', 'R', 'Ω', 100, 1e-7, 1e10, 'log', true)],
    z: function (w, p, o, re, im) {
      var R = p[o];
      for (var k = 0; k < w.length; k++) { re[k] = R; im[k] = 0; }
    }
  };

  E.C = {
    kind: 'C', title: 'Capacitor', formula: 'Z = 1/(jωC)',
    params: [P('', 'C', 'F', 1e-9, 1e-14, 1e5, 'log', true)],
    z: function (w, p, o, re, im) {
      var C = p[o];
      for (var k = 0; k < w.length; k++) { re[k] = 0; im[k] = -1 / (w[k] * C); }
    }
  };

  E.L = {
    kind: 'L', title: 'Inductor', formula: 'Z = jωL',
    params: [P('', 'L', 'H', 1e-6, 1e-10, 1e8, 'log', true)],
    z: function (w, p, o, re, im) {
      var L = p[o];
      for (var k = 0; k < w.length; k++) { re[k] = 0; im[k] = w[k] * L; }
    }
  };

  E.Q = {
    kind: 'Q', title: 'Constant phase element (CPE)', formula: 'Z = 1/(Q·(jω)^n)',
    params: [P('', 'Q', 'F·s^(n−1)', 1e-9, 1e-14, 1e5, 'log', true),
             P('_n', 'n', '', 1, 0, 1.2, 'lin', true)],
    z: function (w, p, o, re, im, lnw) {
      var Q = p[o], n = p[o + 1], c = Math.cos(n * HALF_PI), s = Math.sin(n * HALF_PI);
      for (var k = 0; k < w.length; k++) {
        var m = 1 / (Q * (lnw ? Math.exp(n * lnw[k]) : Math.pow(w[k], n)));
        re[k] = m * c; im[k] = -m * s;
      }
    }
  };

  E.W = {
    kind: 'W', title: 'Warburg, semi-infinite diffusion', formula: 'Z = Aw/√ω − j·Aw/√ω',
    params: [P('', 'Aw', 'Ω·s^−½', 100, 1e-6, 1e10, 'log', true)],
    z: function (w, p, o, re, im) {
      var A = p[o];
      for (var k = 0; k < w.length; k++) { var a = A / Math.sqrt(w[k]); re[k] = a; im[k] = -a; }
    }
  };

  // shared code for Wo (coth) and Ws (tanh): Z = Aw/sqrt(jw) * f(B sqrt(jw))
  function finiteWarburg(useCoth) {
    return function (w, p, o, re, im) {
      var A = p[o], B = p[o + 1], t = [0, 0];
      for (var k = 0; k < w.length; k++) {
        // coth(z)/z = 1/z² + 1/3 - z²/45 + 2z⁴/945 - z⁶/4725 + ...,
        // with z² = j*w*B². Avoid subtracting huge, nearly equal terms in Zr.
        var x = w[k] * B * B;
        if (useCoth && B === 0) { re[k] = 0; im[k] = -Infinity; continue; }   // no diffusion length: open circuit, Z -> -j∞
        if (useCoth && Math.abs(x) < 0.01) {
          var x2 = x * x, ab = A * B;
          re[k] = ab * (1 / 3 - 2 * x2 / 945 + 2 * x2 * x2 / 93555);
          im[k] = -A / (w[k] * B) - ab * x * (1 / 45 - x2 / 4725);
          continue;
        }
        if (!useCoth && Math.abs(x) < 0.01) {
          var x2s = x * x, abs = A * B;
          re[k] = abs * (1 - 2 * x2s / 15 + 62 * x2s * x2s / 2835);
          im[k] = -abs * x * (1 / 3 - 17 * x2s / 315);
          continue;
        }
        var sw = Math.sqrt(w[k] / 2);            // sqrt(j w) = sw (1 + j)
        var pr = A / (2 * sw), pi = -pr;         // A / sqrt(j w) = A (1 - j) / (2 sw)
        tanhDiag(B * sw, t);
        var fr = t[0], fi = t[1];
        if (useCoth) { var d = fr * fr + fi * fi; fr = fr / d; fi = -fi / d; }
        re[k] = pr * fr - pi * fi;
        im[k] = pr * fi + pi * fr;
      }
    };
  }

  E.Wo = {
    kind: 'Wo', title: 'Warburg open (finite length, reflective boundary)', formula: 'Z = Aw/√(jω) · coth(B·√(jω))',
    params: [P('_A', 'Aw', 'Ω·s^−½', 100, 1e-6, 1e10, 'log', true),
             P('_B', 'B', 's^½', 1, 1e-4, 1e3, 'log', true)],
    z: finiteWarburg(true)
  };

  E.Ws = {
    kind: 'Ws', title: 'Warburg short (finite length, transmissive boundary)', formula: 'Z = Aw/√(jω) · tanh(B·√(jω))',
    params: [P('_A', 'Aw', 'Ω·s^−½', 100, 1e-6, 1e10, 'log', true),
             P('_B', 'B', 's^½', 1, 1e-4, 1e3, 'log', true)],
    z: finiteWarburg(false)
  };

  E.G = {
    kind: 'G', title: 'Gerischer', formula: 'Z = R/√(1 + jωτ)',
    params: [P('_R', 'R', 'Ω', 100, 1e-7, 1e10, 'log', true),
             P('_tau', 'τ', 's', 1e-3, 1e-9, 1e4, 'log', true)],
    z: function (w, p, o, re, im) {
      var R = p[o], tau = p[o + 1];
      for (var k = 0; k < w.length; k++) {
        var x = w[k] * tau, m = Math.hypot(1, x);          // |1 + j x|
        var sr = Math.sqrt(m / 2 + 0.5), si = x / (2 * sr); // signed imaginary part of sqrt(1 + j x)
        re[k] = R * sr / m; im[k] = -R * si / m;
      }
    }
  };

  E.HN = {
    kind: 'HN', title: 'Havriliak–Negami', formula: 'Z = R/(1 + (jωτ)^α)^β',
    params: [P('_R', 'R', 'Ω', 100, 1e-7, 1e10, 'log', true),
             P('_tau', 'τ', 's', 1e-3, 1e-9, 1e4, 'log', true),
             P('_a', 'α', '', 1, 0.01, 1, 'lin', false),
             P('_b', 'β', '', 1, 0.01, 1, 'lin', false)],
    z: function (w, p, o, re, im) {
      var R = p[o], tau = p[o + 1], a = p[o + 2], b = p[o + 3];
      var ca = Math.cos(a * HALF_PI), sa = Math.sin(a * HALF_PI);
      for (var k = 0; k < w.length; k++) {
        var m = Math.pow(w[k] * tau, a), ur = 1 + m * ca, ui = m * sa;
        var mag = R * Math.pow(ur * ur + ui * ui, -b / 2), ang = -b * Math.atan2(ui, ur);
        re[k] = mag * Math.cos(ang); im[k] = mag * Math.sin(ang);
      }
    }
  };

  Y.elements = E;
  Y.elementKinds = ['R', 'C', 'L', 'Q', 'W', 'Wo', 'Ws', 'G', 'HN'];

  // user overrides of default value / limits / fit flag, per kind and parameter index:
  // Y.elementOverrides = { Q: [ {def:..,min:..,max:..,fit:..}, {...} ] }
  Y.elementOverrides = Y.elementOverrides || {};
  Y.paramDefault = function (kind, index) {
    var base = E[kind].params[index], ov = (Y.elementOverrides[kind] || [])[index] || {};
    return {
      def: ov.def != null ? ov.def : base.def,
      min: ov.min != null ? ov.min : base.min,
      max: ov.max != null ? ov.max : base.max,
      fit: ov.fit != null ? ov.fit : base.fit,
      scale: base.scale, unit: base.unit, label: base.label
    };
  };

  // Start values of the parameters of a circuit (prog: Y.circuit.compile) taken from the data of a dataset, so that every element is
  // visible in the measured window whatever the system (1e-12 F of a ceramic, 1e-5 F of a double layer; mΩ of a battery, GΩ of a
  // coating) and equal arcs do not start as twins. An array like prog.params, with null where the fixed start value applies: without
  // usable points, for α and β, and for a parameter whose start value the user set (Settings, start values for new elements).
  // The values are kept inside the default limits. Points left out of the fits (mask) are not used.
  //   R in series with all the rest: the smallest Zr. Other R, and those of G and HN: equal parts of the rise of Zr.
  //   Q, C, L, G, HN, Wo and Ws that make an arc or a step: each has its own ω, from high to low in the order of the circuit, and
  //     the value at which its impedance is its part of the rise there (n = 0.9; τ = 1/ω; B = 1/√ω). In a circuit that lets a direct
  //     current through, element i of N gets the ω where Zr has done (i - ½)/N of its rise. In one that blocks (W, Wo, a C or Q in
  //     series) Zr goes on rising and does not show the arcs: the ω are then evenly spaced in log over the measured window.
  //   C, Q and W in series with all the rest: from Zi at the lowest frequency. L in series: from Zi at the highest one.
  // turn (optional): each arc or step takes the place of the one that comes so many later, in a circle. For the second try of a fit (Y.fit): with
  // elements of several kinds the fast arc of the data can belong to the last one of the circuit. held (optional): as in Y.randomStart.
  Y.dataStarts = function (prog, f, zr, zi, mask, turn, held) {
    var ps = prog.params, out = ps.map(function () { return null; }), pts = [], j, k;
    for (k = 0; f && k < f.length; k++) {
      var m = Math.hypot(zr[k], zi[k]);
      if (f[k] > 0 && f[k] < Infinity && m > 0 && m < Infinity && !(mask && mask[k])) pts.push({ w: 2 * Math.PI * f[k], re: zr[k], im: zi[k], m: m });
    }
    if (pts.length < 2) return out;
    pts.sort(function (a, b) { return a.w - b.w; });
    var lo = pts[0], hi = pts[pts.length - 1], top = 0, rmin = Infinity, rmax = -Infinity;
    pts.forEach(function (q) { top = Math.max(top, q.m); rmin = Math.min(rmin, q.re); rmax = Math.max(rmax, q.re); });
    rmin = Math.max(rmin, 1e-3 * top);

    // dc: does this part of the circuit let a direct current through? main: the elements in series with all the rest
    var dc = {}, main = {}, root = null;
    prog.ops.forEach(function (op) {
      var on = (op.ins || []).map(function (i) { return dc[i]; });
      dc[op.out] = op.t === 0 ? ['C', 'Q', 'W', 'Wo'].indexOf(op.kind) < 0 : op.t === 1 ? on.every(Boolean) : on.some(Boolean);
      if (op.out === prog.root) root = op;
    });
    var chain = root.t === 1 ? root.ins : [root.out];
    prog.ops.forEach(function (op) { if (op.t === 0 && chain.indexOf(op.out) >= 0) main[ps[op.o].elem] = true; });
    var els = [], seen = {};
    for (j = 0; j < ps.length; j++) if (!seen[ps[j].elem]) { seen[ps[j].elem] = true; els.push({ k: ps[j].kind, o: j, main: !!main[ps[j].elem] }); }
    function count(test) { return els.filter(test).length; }
    function relaxes(e) { return e.k === 'G' || e.k === 'HN'; }
    function placed(e) { return e.k !== 'R' && e.k !== 'W' && (!e.main || relaxes(e) || e.k === 'Wo' || e.k === 'Ws'); }

    var nMain = count(function (e) { return e.k === 'R' && e.main; }), base = nMain ? rmin : 0;
    var parts = count(function (e) { return relaxes(e) || (e.k === 'R' && !e.main); });
    var follow = dc[prog.root] && !count(function (e) { return e.k === 'L' && !e.main; });     // an inductive loop makes Zr fall again
    var n = count(placed), i = 0, r = 0, last = Math.max(Math.abs(lo.im), 1e-3 * lo.m), v0 = 0;
    // The place, counted from the fastest one, of the k-th arc of the circuit (arc) and of its k-th step of Zr (step): k, or with turn the place so many
    // later, in a circle. An arc that is cut off (below) has a place here too, the last one
    function place(all) { return function (k) { return (k - 1 + (turn || 0)) % all + 1; }; }
    var arc = place(n), step = place(parts);
    // An arc that is cut off: -Zi still grows at the lowest frequencies, by more than its noise. The last arc then closes outside the
    // window, and the others end at the valley before it, the point v0 where -Zi (mean of three points) is smallest
    var im = !follow || lo.im >= 0 || !n || !parts ? [0] : pts.map(function (q, h) { var x = pts.slice(Math.max(0, h - 1), h + 2); return x.reduce(function (t, y) { return t + y.im; }, 0) / x.length; });
    var bend = im.length < 3 ? [] : pts.slice(2).map(function (q, h) { return Math.abs(q.im - 2 * pts[h + 1].im + pts[h].im) / pts[h + 1].m; }).sort(function (a, b) { return a - b; });
    var noise = bend.length ? bend[bend.length >> 1] / 1.65 : 0;         // of one point, relative to |Z|: from the median of the second differences
    if (im[0] < 0) for (k = 1; k < im.length && im[k] > 1.15 * im[v0] - 2 * noise * pts[k].m; k++) if (im[k] > im[v0]) v0 = k;
    var cut = v0 > 0 && im[v0] > 0.75 * im[0] && im[v0] - im[0] > Math.max(4 * noise, 2e-3) * lo.m;
    if (cut) { rmax = pts[v0].re; n--; parts--; }
    var rise = Math.max(rmax - base, 1e-3 * top), part = rise / Math.max(1, parts);
    function omega() {
      var at = arc(++i);
      if (cut && at > n) return lo.w;
      if (!follow) return Math.exp(Math.log(hi.w) + (Math.log(lo.w) - Math.log(hi.w)) * at / (n + 1));
      var goal = base + rise * (at - 0.5) / n, q = pts.length - 1;
      while (q > 0 && pts[q].re < goal) q--;
      return pts[q].w;
    }
    var own = function (kind, q) { return ((Y.elementOverrides[kind] || [])[q] || {}).def != null; };
    els.forEach(function (e) {
      var w = placed(e) ? omega() : lo.w, v = [], dn, z = cut && w === lo.w ? last : part;     // z: |Z| of the element at its ω
      if (e.k === 'R' && !e.main || relaxes(e)) r++;
      var R = cut && step(r) > parts ? 5 * last : part;
      if (e.k === 'R') v = [e.main ? rmin / nMain : R];
      else if (e.k === 'L') v = [e.main ? (hi.im > 0 ? hi.im : 0.1 * hi.m) / hi.w : z / w];
      else if (e.k === 'C') v = [1 / (w * (e.main ? last : z))];
      else if (e.k === 'Q') {
        dn = Y.paramDefault('Q', 1);
        dn = held && held[e.o + 1] >= 0 ? held[e.o + 1] : dn.fit && !own('Q', 1) ? Math.min(dn.max, Math.max(dn.min, 0.9)) : dn.def;       // an n that is not fitted keeps its value
        v = [1 / (Math.pow(w, dn) * (e.main ? last : z)), dn];
      }
      else if (e.k === 'W') v = [e.main ? last * Math.sqrt(w) : part * Math.sqrt(w / 2)];
      else if (e.k === 'Wo' || e.k === 'Ws') v = [part * Math.sqrt(w), 1 / Math.sqrt(w)];
      else if (relaxes(e)) v = [R, R / (z * w)];
      v.forEach(function (x, q) {
        var d = Y.paramDefault(e.k, q);
        if (!own(e.k, q) && x > 0 && x < Infinity) out[e.o + q] = Math.min(d.max, Math.max(d.min, x));
      });
    });
    return out;
  };

  // ---------------------------------------------------------------- random start values
  // For the model search and the second try of a fit (Y.fit): each element gets values that make it visible in the measured window, a random ω
  // inside the range of the frequencies and a random |Z| around the measured ones.

  // the window that data cover: angular frequencies, and |Z| with some room (unmasked points)
  Y.dataRanges = function (data) {
    var wmin = Infinity, wmax = 0, zmin = Infinity, zmax = 0;
    for (var k = 0; k < data.f.length; k++) {
      var w = 2 * Math.PI * data.f[k], z = Math.hypot(data.zr[k], data.zi[k]);
      if (w > 0 && isFinite(w)) { wmin = Math.min(wmin, w); wmax = Math.max(wmax, w); }
      if (z > 0 && isFinite(z)) { zmin = Math.min(zmin, z); zmax = Math.max(zmax, z); }
    }
    if (!(wmax > 0)) { wmin = 1; wmax = 1e6; }
    if (!(zmax > 0)) { zmin = 1; zmax = 1e3; }
    if (wmin === wmax) { wmin /= 10; wmax *= 10; }
    return { wmin: wmin, wmax: wmax, zmin: zmin / 30, zmax: zmax * 10 };
  };

  // random numbers from 0 to 1, always the same ones for the same seed and text (the circuit code): mulberry32, small, fast, good enough here
  Y.randomStream = function (seed, text) {
    var a = (seed >>> 0) ^ 0x9E3779B9;
    for (var i = 0; i < text.length; i++) { a = Math.imul(a ^ text.charCodeAt(i), 0x01000193); a ^= a >>> 13; }
    return function () {
      a = (a | 0) + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  };

  function logUniform(rng, a, b) { return Math.exp(Math.log(a) + rng() * (Math.log(b) - Math.log(a))); }
  // value of parameter pi of an element whose impedance has the magnitude z at the angular frequency w (el holds the draws)
  function guess(kind, pi, el) {
    var w = el.w, z = el.z;
    switch (kind) {
      case 'R': return z;
      case 'C': return 1 / (w * z);
      case 'L': return z / w;
      case 'Q': return pi ? el.n : 1 / (z * Math.pow(w, el.n));
      case 'W': return z * Math.sqrt(w / 2);
      case 'Wo': case 'Ws': return pi ? 1 / Math.sqrt(el.w2) : z * Math.sqrt(w);
      case 'G': return pi ? 1 / w : z;
      case 'HN': return [z, 1 / w, el.n, el.b][pi];
    }
    return NaN;
  }
  // One draw for the parameters ps of a circuit (prog.params), between their limits lo and hi. held (optional): a number for each parameter that
  // keeps its value, NaN for the others; the Q of a CPE is drawn for the n it will have.
  Y.randomStart = function (ps, lo, hi, rng, ranges, held) {
    var el = null;
    function inside(j, v) { return held && held[j] === held[j] ? held[j] : Math.min(hi[j], Math.max(lo[j], v)); }
    return ps.map(function (pp, j) {
      if (pp.pi === 0) {
        el = { w: logUniform(rng, ranges.wmin, ranges.wmax), w2: logUniform(rng, ranges.wmin, ranges.wmax), z: logUniform(rng, ranges.zmin, ranges.zmax),
               n: 0.6 + 0.4 * rng(), b: 0.5 + 0.5 * rng() };
        if (pp.kind === 'Q') el.n = inside(j + 1, el.n);
      }
      var v = guess(pp.kind, pp.pi, el);
      if (!isFinite(v)) v = pp.scale === 'log' && lo[j] > 0 ? logUniform(rng, lo[j], hi[j]) : lo[j] + rng() * (hi[j] - lo[j]);
      return inside(j, v);
    });
  };
});
