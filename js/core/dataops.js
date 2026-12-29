/*  Operations on datasets. A dataset here is any object with Float64Array f, zr, zi and Uint8Array mask
 *  (mask[k] = 1: point left out of fits). Every operation here uses all the points it is given, masked ones included;
 *  with Settings → Analysis "Analyses leave out masked points" on, the callers (spline and smooth, as the DRT, Z-HIT
 *  and the Kramers–Kronig test) give it the dataset without its masked points (Y.state.analysisData). Only average
 *  gets whole datasets: it leaves out the masked points of each itself, when asked to.
 *  DOM-free (also used by the Node tests and, for the DRT, by the workers).
 */
Y.defineCore('dataops', function (Y) {
  'use strict';

  function logspace(a, b, n) {
    var out = new Float64Array(n), la = Math.log10(a), lb = Math.log10(b);
    for (var k = 0; k < n; k++) out[k] = n === 1 ? a : Math.pow(10, la + (lb - la) * k / (n - 1));
    return out;
  }

  // uniform noise in [-pct, +pct] % of |Z|, added to Zr and/or Zi; target 'f' perturbs the frequencies. A measured standard deviation of the
  // part that gets noise grows by that of the noise, a|Z|/√3, so that it still tells how far the point can be from the truth (as a weight, and
  // as an error bar); a point without one (0 or NaN) stays without
  function addNoise(ds, pct, target, rnd) {
    rnd = rnd || Math.random;
    var a = pct / 100;
    function wider(s, k, m) { if (s && s[k] > 0) s[k] = Math.sqrt(s[k] * s[k] + a * a * m * m / 3); }
    for (var k = 0; k < ds.f.length; k++) {
      var m = Math.hypot(ds.zr[k], ds.zi[k]);
      if (target === 'z' || target === 'zr') { ds.zr[k] += a * m * (2 * rnd() - 1); wider(ds.sr, k, m); }
      if (target === 'z' || target === 'zi') { ds.zi[k] += a * m * (2 * rnd() - 1); wider(ds.si, k, m); }
      if (target === 'f') {
        var oldF = ds.f[k], newF = oldF * (1 + a * (2 * rnd() - 1));
        ds.f[k] = newF;
        if (ds.notes && ds.notes.length) {
          for (var j = 0; j < ds.notes.length; j++) if (Math.abs(ds.notes[j] / oldF - 1) < 1e-9) ds.notes[j] = newF;
        }
      }
    }
  }

  function negateZi(ds) { for (var k = 0; k < ds.zi.length; k++) ds.zi[k] = -ds.zi[k]; }
  // Zr × r and Zi × i (both positive), with their standard deviations
  function scaleZ(ds, r, i) {
    for (var k = 0; k < ds.zr.length; k++) { ds.zr[k] *= r; ds.zi[k] *= i; if (ds.sr) ds.sr[k] *= r; if (ds.si) ds.si[k] *= i; }
  }

  // points sorted by ascending frequency, duplicate frequencies averaged; masked points included (masks are for fits)
  // near: also average points closer than this fraction of the median log-frequency spacing (at the geometric mean of
  // their frequencies). For the methods that interpolate (spline, Z-HIT): two points at almost the same frequency with
  // slightly different Z would make a cubic spline through them swing far away from the data.
  var NEAR = 0.02;
  function cleanSorted(ds, near) {
    var idx = [];
    for (var k = 0; k < ds.f.length; k++) if (ds.f[k] > 0 && isFinite(ds.f[k]) && isFinite(ds.zr[k]) && isFinite(ds.zi[k])) idx.push(k);
    idx.sort(function (a, b) { return ds.f[a] - ds.f[b]; });
    var f = [], zr = [], zi = [], cnt = [], j;
    idx.forEach(function (k) {
      var last = f.length - 1;
      if (last >= 0 && Math.abs(ds.f[k] - f[last]) <= 1e-12 * f[last]) {
        zr[last] += ds.zr[k]; zi[last] += ds.zi[k]; cnt[last]++;
      } else { f.push(ds.f[k]); zr.push(ds.zr[k]); zi.push(ds.zi[k]); cnt.push(1); }
    });
    if (near > 0 && f.length > 2) {
      var sp = [];
      for (j = 1; j < f.length; j++) sp.push(Math.log(f[j] / f[j - 1]));
      sp.sort(function (a, b) { return a - b; });
      var tol = near * sp[sp.length >> 1], F = [], R = [], I = [], C = [], L = [];
      for (j = 0; j < f.length; j++) {
        var q = F.length - 1, lf = Math.log(f[j]);
        if (q >= 0 && lf - L[q] / C[q] < tol) { L[q] += cnt[j] * lf; R[q] += zr[j]; I[q] += zi[j]; C[q] += cnt[j]; }
        else { L.push(cnt[j] * lf); R.push(zr[j]); I.push(zi[j]); C.push(cnt[j]); F.push(0); }
      }
      for (j = 0; j < F.length; j++) F[j] = Math.exp(L[j] / C[j]);
      f = F; zr = R; zi = I; cnt = C;
    }
    for (j = 0; j < f.length; j++) { zr[j] /= cnt[j]; zi[j] /= cnt[j]; }
    return { f: Float64Array.from(f), zr: Float64Array.from(zr), zi: Float64Array.from(zi), count: cnt };      // count: points averaged into each
  }

  // The scatter of the points themselves, found without a model: rms of |ΔZ| / |Z|, the same measure as the misfit of a fit, which comes near to it
  // when the circuit is right; NaN with fewer than 8 frequencies. Each point is compared with the polynomial in ln f through its neighbours, 1 to 4
  // on each side. The difference holds the errors of all of them: it is divided by what points with an error of 1 would give. A polynomial of
  // low order leaves some of the curvature of the spectrum, so the least of the four counts. On simulated spectra with 7 to 20 points per
  // decade it is right within 30 % in more than 9 cases of 10, also when the noise grows towards low f or a few points are bad; with fewer
  // points it can be too large, by several times with 2 or 3 per decade. What changes slowly with f, as a drift or a wrong gain, does not show.
  function noise(f, zr, zi) {
    var c = cleanSorted({ f: f, zr: zr, zi: zi }), n = c.f.length, x = Float64Array.from(c.f, function (v) { return Math.log(v); }), best = NaN;
    var m = Float64Array.from(c.f, function (v, i) { return (c.zr[i] * c.zr[i] + c.zi[i] * c.zi[i]) / c.count[i]; });
    for (var h = 1; h <= 4; h++) {
      var s = 0, cnt = 0;
      for (var i = h; i + h < n; i++) {
        var a = c.zr[i], b = c.zi[i], v = m[i];
        for (var j = i - h; j <= i + h; j++) {
          if (j === i) continue;
          var w = 1;
          for (var q = i - h; q <= i + h; q++) if (q !== i && q !== j) w *= (x[i] - x[q]) / (x[j] - x[q]);
          a -= w * c.zr[j]; b -= w * c.zi[j]; v += w * w * m[j];
        }
        if (v > 0) { s += (a * a + b * b) / v; cnt++; }
      }
      if (cnt >= 6 && !(Math.sqrt(s / cnt) >= best)) best = Math.sqrt(s / cnt);
    }
    return best;
  }

  function descending(ds) { var n = ds.f.length; return n > 1 && ds.f[0] > ds.f[n - 1]; }
  function reverseAll(o) { Array.prototype.reverse.call(o.f); Array.prototype.reverse.call(o.zr); Array.prototype.reverse.call(o.zi); return o; }

  // natural cubic spline: second derivatives
  function splineY2(x, y) {
    var n = x.length, y2 = new Float64Array(n), u = new Float64Array(n);
    for (var i = 1; i < n - 1; i++) {
      var sig = (x[i] - x[i - 1]) / (x[i + 1] - x[i - 1]), p = sig * y2[i - 1] + 2;
      y2[i] = (sig - 1) / p;
      u[i] = (y[i + 1] - y[i]) / (x[i + 1] - x[i]) - (y[i] - y[i - 1]) / (x[i] - x[i - 1]);
      u[i] = (6 * u[i] / (x[i + 1] - x[i - 1]) - sig * u[i - 1]) / p;
    }
    for (var k = n - 2; k >= 0; k--) y2[k] = y2[k] * y2[k + 1] + u[k];
    return y2;
  }
  function splineAt(x, y, y2, xq) {
    var lo = 0, hi = x.length - 1;
    while (hi - lo > 1) { var mid = (hi + lo) >> 1; if (x[mid] > xq) hi = mid; else lo = mid; }
    var h = x[hi] - x[lo], a = (x[hi] - xq) / h, b = (xq - x[lo]) / h;
    return a * y[lo] + b * y[hi] + ((a * a * a - a) * y2[lo] + (b * b * b - b) * y2[hi]) * h * h / 6;
  }

  // cubic spline of Zr and Zi versus log10(f), resampled on n log-spaced frequencies (masked points included)
  function spline(ds, n) {
    var c = cleanSorted(ds, NEAR), m = c.f.length;
    if (m < 3) throw new Error('spline needs at least 3 distinct frequencies');
    var lx = c.f.map(Math.log10), y2r = splineY2(lx, c.zr), y2i = splineY2(lx, c.zi);
    var fq = logspace(c.f[0], c.f[m - 1], n), zr = new Float64Array(n), zi = new Float64Array(n);
    for (var k = 0; k < n; k++) {
      var xq = Math.log10(fq[k]);
      zr[k] = splineAt(lx, c.zr, y2r, xq); zi[k] = splineAt(lx, c.zi, y2i, xq);
    }
    var out = { f: fq, zr: zr, zi: zi };
    return descending(ds) ? reverseAll(out) : out;
  }

  // Savitzky-Golay: least-squares polynomial of degree deg in ln f on 2*side+1 neighbours, so a missing point or uneven
  // spacing does not bend the curve; windows are shifted at the ends instead of shrunk (masked points included).
  // The polynomial is in x from -1 to 1 over its window: powers of a wider or one-sided range lose digits at a high degree.
  // shift: how far the points were moved, rms of |ΔZ| / |Z| (the measure of noise()). Smoothing that takes away noise alone moves them by less than their
  // noise; what goes beyond is the curve itself, flattened by a window too wide for it (see smoothN in js/ui/commands.js).
  function smooth(ds, side, deg) {
    var c = cleanSorted(ds), n = c.f.length, w = 2 * side + 1;
    if (n < 3) throw new Error('smoothing needs at least 3 points');
    if (w > n) { side = (n - 1) >> 1; w = 2 * side + 1; }
    deg = Math.max(0, Math.min(deg, w - 1));
    var zr = new Float64Array(n), zi = new Float64Array(n), nc = deg + 1, lf = c.f.map(Math.log), a, v, moved = 0, counted = 0;
    function at(p, x) { for (var s = 0, q = deg; q >= 0; q--) s = s * x + p[q]; return s; }
    for (var i = 0; i < n; i++) {
      var s0 = Math.min(Math.max(0, i - side), n - w), A = new Float64Array(nc * nc), br = new Float64Array(nc), bi = new Float64Array(nc);
      var mid = (lf[s0] + lf[s0 + w - 1]) / 2, half = (lf[s0 + w - 1] - lf[s0]) / 2;
      for (var j = s0; j < s0 + w; j++) {
        var x = (lf[j] - mid) / half, pw = [];
        for (a = 0, v = 1; a < nc; a++, v *= x) pw.push(v);
        for (a = 0; a < nc; a++) {
          br[a] += pw[a] * c.zr[j]; bi[a] += pw[a] * c.zi[j];
          for (var b = 0; b < nc; b++) A[a * nc + b] += pw[a] * pw[b];
        }
      }
      var L = Y.linalg.cholesky(A, nc), xi = (lf[i] - mid) / half;
      if (!L) { zr[i] = c.zr[i]; zi[i] = c.zi[i]; continue; }
      zr[i] = at(Y.linalg.cholSolve(L, br, nc), xi);
      zi[i] = at(Y.linalg.cholSolve(L, bi, nc), xi);
      var m2 = c.zr[i] * c.zr[i] + c.zi[i] * c.zi[i], dr = zr[i] - c.zr[i], di = zi[i] - c.zi[i];
      if (m2 > 0 && m2 < Infinity) { moved += (dr * dr + di * di) / m2; counted++; }
    }
    var out = { f: c.f, zr: zr, zi: zi, shift: counted ? Math.sqrt(moved / counted) : NaN };
    return descending(ds) ? reverseAll(out) : out;
  }

  // Point-by-point mean of every point, masked or not; all datasets must share the same frequencies (any sweep order).
  // skipMasked: a masked point is left out of the mean of its frequency. A frequency masked in every dataset keeps
  // the mean of all of them, so the result has every frequency, and it stays masked (mask).
  // sr, si: the standard deviations of the means of Zr and Zi, from the scatter of the datasets; null when there is no scatter (copies of one
  // dataset). A deviation from a few values is itself uncertain (that of 3 values by half of it), and as weights 1/σ² such numbers would give a few
  // points nearly all the weight. So the variance, relative to |Z|², is that of the neighbouring frequencies together, as many as give 10 degrees of
  // freedom: 5 frequencies for 3 datasets, each frequency alone from 11 datasets on.
  function average(list, skipMasked) {
    if (list.length < 2) throw new Error('select at least two datasets to average');
    var f0 = list[0].f, n = f0.length, ord0 = null;
    var perms = list.map(function (d, idx) {
      if (d.f.length !== n) throw new Error('"' + d.name + '" has a different number of points');
      var k, same = true;
      for (k = 0; k < n; k++) if (Math.abs(d.f[k] - f0[k]) > 1e-6 * Math.abs(f0[k])) { same = false; break; }
      if (same || !idx) return null;
      if (!ord0) { ord0 = Array.from({ length: n }, function (_, i) { return i; }).sort(function (a, b) { return f0[a] - f0[b]; }); }
      var ordD = Array.from({ length: n }, function (_, i) { return i; }).sort(function (a, b) { return d.f[a] - d.f[b]; });
      var perm = new Int32Array(n);
      for (k = 0; k < n; k++) {
        if (Math.abs(d.f[ordD[k]] - f0[ord0[k]]) > 1e-6 * Math.abs(f0[ord0[k]]))
          throw new Error('"' + d.name + '" was measured at different frequencies');
        perm[ord0[k]] = ordD[k];
      }
      return perm;
    });
    var zr = new Float64Array(n), zi = new Float64Array(n), ar = new Float64Array(n), ai = new Float64Array(n), cnt = new Float64Array(n);
    list.forEach(function (d, idx) {
      var p = perms[idx];
      for (var k = 0; k < n; k++) {
        var j = p ? p[k] : k;
        ar[k] += d.zr[j]; ai[k] += d.zi[j];
        if (!(skipMasked && d.mask && d.mask[j])) { zr[k] += d.zr[j]; zi[k] += d.zi[j]; cnt[k]++; }
      }
    });
    var k, mask = new Uint8Array(n);
    for (k = 0; k < n; k++) {
      if (cnt[k]) { zr[k] /= cnt[k]; zi[k] /= cnt[k]; } else { zr[k] = ar[k] / list.length; zi[k] = ai[k] / list.length; cnt[k] = list.length; }
      mask[k] = list.every(function (d, idx) { return d.mask && d.mask[perms[idx] ? perms[idx][k] : k]; }) ? 1 : 0;
    }
    // sums of the squared deviations from the mean, relative to |Z|, at each frequency; at: the points in the order of the frequencies. Those
    // masked in every dataset are bad points: their scatter says nothing about their neighbours
    var vr = new Float64Array(n), vi = new Float64Array(n), at = Array.from({ length: n }, function (_, i) { return i; }).sort(function (a, b) { return f0[a] - f0[b]; });
    list.forEach(function (d, idx) {
      var p = perms[idx];
      for (k = 0; k < n; k++) {
        var j = p ? p[k] : k, m = Math.hypot(zr[k], zi[k]);
        if (m > 0 && !mask[k] && !(skipMasked && d.mask && d.mask[j])) { vr[k] += Math.pow((d.zr[j] - zr[k]) / m, 2); vi[k] += Math.pow((d.zi[j] - zi[k]) / m, 2); }
      }
    });
    var sr = new Float64Array(n), si = new Float64Array(n), dof = at.map(function (j) { return mask[j] ? 0 : cnt[j] - 1; });
    for (k = 0; k < n; k++) {                               // k: position in the order of the frequencies
      var a = k, b = k, free = dof[k], qr = vr[at[k]], qi = vi[at[k]];
      while (free < 10 && (a > 0 || b < n - 1)) {
        if (a > 0) { a--; free += dof[a]; qr += vr[at[a]]; qi += vi[at[a]]; }
        if (b < n - 1) { b++; free += dof[b]; qr += vr[at[b]]; qi += vi[at[b]]; }
      }
      var z = Math.hypot(zr[at[k]], zi[at[k]]) / Math.sqrt(Math.max(1, free) * cnt[at[k]]);
      sr[at[k]] = Math.sqrt(qr) * z; si[at[k]] = Math.sqrt(qi) * z;
    }
    function real(s) { return s.every(function (v) { return v > 0 && isFinite(v); }); }
    var known = real(sr) && real(si);
    return { f: Float64Array.from(f0), zr: zr, zi: zi, mask: mask, sr: known ? sr : null, si: known ? si : null };
  }

  // value of a point in the coordinates of a plot: 'nyq' x=Zr y=-Zi | 'zr' x=f y=Zr | 'zi' x=f y=Zi | 'mod' x=f y=|Z| |
  // 'phase' x=f y=phase (deg) | 'zrRes', 'ziRes' x=f y=residual of Zr or Zi, 'zrRel', 'ziRel' the same in % of |Z|: these need
  // calc, the model at the points of the dataset ({ re, im }, Y.state.calcFor)
  function coords(ds, k, kind, calc) {
    var f = ds.f[k], zr = ds.zr[k], zi = ds.zi[k];
    switch (kind) {
      case 'nyq': return [zr, -zi];
      case 'zr': return [f, zr];
      case 'zi': return [f, zi];
      case 'mod': return [f, Math.hypot(zr, zi)];
      case 'phase': return [f, Math.atan2(zi, zr) * 180 / Math.PI];
      case 'zrRes': case 'ziRes': case 'zrRel': case 'ziRel':
        if (!calc) break;
        var d = kind.charAt(1) === 'r' ? zr - calc.re[k] : zi - calc.im[k];
        return [f, kind.slice(2) === 'Rel' ? 100 * d / Math.hypot(zr, zi) : d];
    }
    return [NaN, NaN];
  }

  // flags of the points inside the rectangle [x0,x1] x [y0,y1] (data units): the unmasked ones (to mask them), or
  // all of them with withMasked (to delete them); kind and calc: see coords
  function inView(ds, kind, v, withMasked, calc) {
    var n = ds.f.length, out = new Uint8Array(n), cnt = 0;
    for (var k = 0; k < n; k++) {
      if (ds.mask[k] && !withMasked) continue;
      var c = coords(ds, k, kind, calc);
      if (c[0] >= v.x0 && c[0] <= v.x1 && c[1] >= v.y0 && c[1] <= v.y1) { out[k] = 1; cnt++; }
    }
    out.count = cnt;
    return out;
  }

  // remove flagged points (returns number removed); a frequency label (ds.notes) goes with its point
  function removePoints(ds, flags) {
    var keep = [];
    for (var k = 0; k < ds.f.length; k++) if (!flags[k]) keep.push(k);
    var removed = ds.f.length - keep.length;
    if (ds.notes && ds.notes.length) ds.notes = ds.notes.filter(function (fv) {
      return keep.some(function (k) { return Math.abs(fv / ds.f[k] - 1) < 1e-9; });
    });
    ['f', 'zr', 'zi', 'sr', 'si'].forEach(function (key) { if (ds[key]) ds[key] = Float64Array.from(keep, function (k) { return ds[key][k]; }); });
    ds.mask = Uint8Array.from(keep, function (k) { return ds.mask[k]; });
    return removed;
  }

  Y.dataops = { NEAR: NEAR, logspace: logspace, addNoise: addNoise, negateZi: negateZi, scaleZ: scaleZ, cleanSorted: cleanSorted, noise: noise,
           spline: spline, smooth: smooth, splineY2: splineY2, splineAt: splineAt, average: average, coords: coords, inView: inView, removePoints: removePoints };
});
