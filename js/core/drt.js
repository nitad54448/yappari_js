/*  Step 2 analyses (DOM-free; the DRT of many datasets runs in the workers).
 *
 *  DRT, distribution of relaxation times (series RC behaviour):
 *    Z(w) = Rinf + Rpol * integral g(tau) / (1 + j w tau) dln(tau),   integral g dln(tau) = 1
 *    Rinf is fitted with the distribution: one more unknown (>= 0, not regularised) of the same least squares, and
 *    Rpol is the area of the fitted distribution. With Zi alone (source 'im') Rinf is the mean of what remains of Zr, each
 *    point weighted by 1/|Z|² as in the fit (the least squares of these rows: the plain mean follows the largest |Z|, and was
 *    several times too large for a small Rinf beside a large arc).
 *    tau grid: log-spaced over 1/w_max .. 1/w_min with the density of the data, at least 10 per decade (so gaps
 *    in the frequencies leave no holes in the distribution) and at most 20 (the cost grows as the cube of it).
 *    Every point given is used: the caller leaves out the masked ones when Settings → Analysis "Analyses leave out
 *    masked points" is on (Y.state.analysisData). Each row of the system is divided by |Z| of its point: the errors of a
 *    measurement are a part of |Z|, and so is the misfit that is told. With equal rows the few largest values decide, and a
 *    small Rinf, or a small fast arc beside a large slow one, comes out wrong by some %.
 *    The unknowns are in units of the span of Zr (Zr at the lowest minus Zr at the highest frequency, close to Rpol; with Zi
 *    alone and no such span, 2·max(−Zi)). So lambda means the same for a small and a large impedance or Rinf: it follows the
 *    relative noise (suggested: about 0.01 for 0.1 % of noise, 0.1 for 3 %, within 0.3 decades whatever Rinf / Rpol is).
 *    'tikhonov'  min |A g - y|^2 + lambda^2 |g|^2 with g >= 0 (active-set NNLS of Bro & De Jong, normal equations)
 *    'gold'      Gold's multiplicative deconvolution of the non-negative system; the iterations regularise
 *                (GOLD_ITER = 50 000 by default, fewer = smoother)
 *    source: 'both' (Zr and Zi), 're' (Zr only), 'im' (Zi only)
 *    lambda search: rms misfit of the DRT, and re-im cross-validation (Zr predicted by a DRT of Zi alone, its Rinf
 *    the weighted mean of what remains of Zr, compared with the measured Zr, shown for information). The suggested value is the strongest regularisation whose
 *    misfit stays within 5 % of the best one and at most 0.05 percentage point above it: the elbow where more
 *    smoothing starts to cost accuracy. suggest() finds the same value without the cross-validation, in half the time (Auto in the DRT tab).
 *    Peaks: R = Rpol * area, tau = exp(g-weighted mean of ln tau), C = tau / R.
 *
 *  Z-HIT: ln|Z(w0)| = C + (2/pi) integral phi dln(w) + g1 phi' + g3 phi''' + g5 phi(5) + g7 phi(7)  (derivatives in ln w)
 *    g1 = -pi/6, g3 = -pi^3/360, g5 = -pi^5/15120, g7 = -pi^7/604800: terms of coth(pi k / 2), the kernel
 *    linking ln|Z| and the phase. The phase is unwrapped (made continuous where it crosses ±180°, going up in
 *    frequency), then resampled on a uniform ln w grid (cubic spline, >= 10 points per decade);
 *    derivatives from local least-squares polynomials of degree 5 over +-1 decade, so phi(7) is taken as 0: a
 *    degree-7 fit is deliberately excluded. Noise and endpoint effects can still amplify errors with degree 5.
 *    Within one half-window of either endpoint, smoothly blend toward a first-derivative-only correction
 *    from a local quadratic over about half a decade. This avoids one-sided high-order derivatives.
 *    Each checked range must contain the full two-decade derivative window and at least 10 distinct points.
 *    C matches the median log-modulus difference in each range. Every point given is used (as for the DRT, the
 *    caller leaves out masked points when the setting says so); gaps split ranges.
 *    Unchecked ranges are reported explicitly; they are not presented as reconstructed data.
 */
Y.defineCore('drt', function (Y) {
  'use strict';
  var LA = Y.linalg;
  var GAMMA = [-Math.PI / 6, -Math.pow(Math.PI, 3) / 360, -Math.pow(Math.PI, 5) / 15120, -Math.pow(Math.PI, 7) / 604800];

  function maxAbs(v) { var m = 0; for (var i = 0; i < v.length; i++) m = Math.max(m, Math.abs(v[i])); return m; }
  function median(a) { var s = Array.prototype.slice.call(a).sort(function (x, y) { return x - y; }), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }

  var TAU_PER_DECADE = 20;
  var EDGE = 0.1;           // part of Rpol in the outer half decade of τ above which an arc is taken to go on outside the window
  var POOR = 0.05;          // misfit (rms, relative to |Z|) above which the distribution does not describe the data
  var SMALL = 0.05;         // part of Rpol below which a peak can as well be false: noise, and the arc of a Q, made such peaks at the suggested λ
                            // (9 of 10 of them below 3.3 %, in 160 spectra of two arcs)
  function prepare(ds, source) {
    var c = Y.dataops.cleanSorted(ds), n = c.f.length;
    if (n < 6) throw new Error('the DRT needs at least 6 distinct frequencies (unmasked ones when analyses leave out masked points)');
    var k;
    for (k = 0; k < n; k++) {
      var mod = Math.hypot(c.zr[k], c.zi[k]);
      if (!(mod > 0 && mod < Infinity)) throw new Error('Z must be finite and nonzero at every frequency for the DRT');
    }
    // unit of the unknowns: the span of Zr, close to Rpol. λ is relative to it, and so is the threshold of `rises`; a dataset
    // without one has nothing to distribute. A DRT of Zi alone does not need Zr: there the scale is 2 max(−Zi) (R of one RC arc) when Zr gives none.
    var scale = c.zr[0] - c.zr[n - 1];
    if (!(scale > 0) && source === 'im') { for (k = 0; k < n; k++) scale = Math.max(scale, -2 * c.zi[k]); }
    if (!(scale > 0)) throw new Error(source === 'im' ? 'the DRT of Zi needs some capacitive points (−Zi above 0)'
      : 'Zr at the lowest frequency is not above Zr at the highest, so there is no polarization resistance to distribute; check the sign of Zr, or choose Zi only as the DRT data');
    var w = new Float64Array(n);
    for (k = 0; k < n; k++) w[k] = 2 * Math.PI * c.f[k];
    // τ points: the density of the data, at least 10 and at most TAU_PER_DECADE per decade (the cost grows as nt³)
    var lt0 = Math.log(1 / w[n - 1]), lt1 = Math.log(1 / w[0]), dec = (lt1 - lt0) / Math.LN10;
    var nt = Math.min(Math.max(n, Math.ceil(dec * 10) + 1), Math.max(Math.ceil(dec * TAU_PER_DECADE) + 1, 6)), h = (lt1 - lt0) / (nt - 1);
    var tau = new Float64Array(nt), lt = new Float64Array(nt), dl = new Float64Array(nt).fill(h);
    for (k = 0; k < nt; k++) { lt[k] = lt0 + k * h; tau[k] = Math.exp(lt[k]); }
    return { f: c.f, w: w, zr: c.zr, zi: c.zi, n: n, nt: nt, scale: scale, tau: tau, lt: lt, dl: dl };
  }

  // kernels: re[m*nt+j] = dl_j/(1+x^2), im[m*nt+j] = -dl_j x/(1+x^2), x = w_m tau_j
  function kernels(P) {
    var n = P.n, nt = P.nt, re = new Float64Array(n * nt), im = new Float64Array(n * nt);
    for (var m = 0; m < n; m++) for (var j = 0; j < nt; j++) {
      var x = P.w[m] * P.tau[j], d = 1 + x * x;
      re[m * nt + j] = P.dl[j] / d; im[m * nt + j] = -P.dl[j] * x / d;
    }
    return { re: re, im: im };
  }

  // Rows of the chosen data, each divided by |Z| of its point. Unknowns x = [Rinf / scale, γ_1 .. γ_nt] (sy.off = 1), or γ alone
  // for Zi alone (sy.off = 0), with γ = Rpol g / scale. sy.n is the number of unknowns.
  function system(P, K, source) {
    var n = P.n, nt = P.nt, useRe = source !== 'im', useIm = source !== 're', rows = (useRe ? n : 0) + (useIm ? n : 0);
    var off = useRe ? 1 : 0, N = nt + off, A = new Float64Array(rows * N), y = new Float64Array(rows), r = 0, m, j;
    if (useRe) for (m = 0; m < n; m++, r++) { A[r * N] = 1; for (j = 0; j < nt; j++) A[r * N + 1 + j] = K.re[m * nt + j]; y[r] = P.zr[m] / P.scale; }
    if (useIm) for (m = 0; m < n; m++, r++) { for (j = 0; j < nt; j++) A[r * N + off + j] = K.im[m * nt + j]; y[r] = P.zi[m] / P.scale; }
    for (r = 0; r < rows; r++) {
      m = r % n;
      var wt = P.scale / Math.hypot(P.zr[m], P.zi[m]);
      y[r] *= wt;
      for (j = 0; j < N; j++) A[r * N + j] *= wt;
    }
    return { A: A, y: y, rows: rows, n: N, off: off, nt: nt };
  }

  function normal(sy) {
    var n = sy.n, A = sy.A, H = new Float64Array(n * n), c = new Float64Array(n), a, b;
    for (var r = 0; r < sy.rows; r++) {
      var off = r * n, yr = sy.y[r];
      for (a = 0; a < n; a++) {
        var v = A[off + a];
        if (!v) continue;
        c[a] += v * yr;
        for (b = a; b < n; b++) H[a * n + b] += v * A[off + b];
      }
    }
    for (a = 0; a < n; a++) for (b = 0; b < a; b++) H[a * n + b] = H[b * n + a];
    return { H: H, c: c };
  }

  // min 1/2 g'Gg - b'g with g >= 0, G symmetric positive definite (active set, Bro & De Jong 1997). x0: optional start, the solution of a
  // problem close to this one (another λ): its positive unknowns are taken at once, instead of one after the other. The minimum is the same,
  // but where it is very flat (λ below 1e-3 on data without noise) other unknowns can be the positive ones.
  // It works on unknowns x = g / d scaled so that the diagonal H_jj = 1: when |Z| spans decades, so do the columns of G, and one tolerance (or
  // the ridge of solveSPD) for all of them would be too coarse for the small ones
  function fnnls(G, b0, n, x0) {
    var j, q, d = new Float64Array(n), H = new Float64Array(n * n), c = new Float64Array(n);
    for (j = 0; j < n; j++) d[j] = G[j * n + j] > 0 ? 1 / Math.sqrt(G[j * n + j]) : 1;
    for (j = 0; j < n; j++) { c[j] = b0[j] * d[j]; for (q = 0; q < n; q++) H[j * n + q] = G[j * n + q] * d[j] * d[q]; }
    var x = new Float64Array(n), P = new Uint8Array(n), w = Float64Array.from(c), tol = 1e-10 * Math.max(maxAbs(c), 1e-300), it = 0;
    function solveP() {
      var idx = [];
      for (var jj = 0; jj < n; jj++) if (P[jj]) idx.push(jj);
      var m = idx.length, M = new Float64Array(m * m), b = new Float64Array(m), s = new Float64Array(n);
      for (var a = 0; a < m; a++) { b[a] = c[idx[a]]; for (var qq = 0; qq < m; qq++) M[a * m + qq] = H[idx[a] * n + idx[qq]]; }
      var sol = LA.solveSPD(M, b, m);
      if (sol) for (a = 0; a < m; a++) s[idx[a]] = sol[a];
      return s;
    }
    // the solution for the unknowns in P, those that would be negative taken out one after the other
    function settle() {
      var s = solveP(), inner = 0;
      while (inner++ < n) {
        var alpha = Infinity, neg = false;
        for (j = 0; j < n; j++) if (P[j] && s[j] <= 0) { neg = true; var den = x[j] - s[j], t = den > 0 ? x[j] / den : 0; if (t < alpha) alpha = t; }
        if (!neg) break;
        for (j = 0; j < n; j++) x[j] += alpha * (s[j] - x[j]);
        for (j = 0; j < n; j++) if (P[j] && x[j] <= 1e-15) { P[j] = 0; x[j] = 0; }
        s = solveP();
      }
      for (j = 0; j < n; j++) x[j] = P[j] ? s[j] : 0;
      for (j = 0; j < n; j++) { var hx = 0; for (q = 0; q < n; q++) hx += H[j * n + q] * x[q]; w[j] = c[j] - hx; }
    }
    if (x0) { for (j = 0; j < n; j++) if (x0[j] > 0) { P[j] = 1; x[j] = x0[j] / d[j]; } settle(); }
    while (it++ < 3 * n + 50) {
      var jm = -1, wm = tol;
      for (j = 0; j < n; j++) if (!P[j] && w[j] > wm) { wm = w[j]; jm = j; }
      if (jm < 0) break;
      P[jm] = 1;
      settle();
    }
    for (j = 0; j < n; j++) x[j] *= d[j];
    return x;
  }

  // λ² is added for the distribution only: Rinf (unknown 0 when sy.off = 1) is not regularised
  function regularised(NE, sy, lambda) {
    var n = sy.n, H = Float64Array.from(NE.H), l2 = lambda * lambda;
    for (var j = sy.off; j < n; j++) H[j * n + j] += l2;
    return H;
  }
  function tikhonov(NE, sy, lambda, x0) { return fnnls(regularised(NE, sy, lambda), NE.c, sy.n, x0); }

  // Gold: imaginary rows negated so that the system and the data are non-negative (negative data set to 0).
  // Entries that have decayed below 1e-14 of the maximum are frozen at 0 (checked every 200 iterations),
  // which speeds up the many late iterations without changing the result. goldStart prepares the iteration and
  // goldAdvance continues it up to a number of iterations, so a scan can stop at each value it needs.
  var GOLD_ITER = 50000;
  function goldStart(sy) {
    var n = sy.n, rows = sy.rows, A = new Float64Array(sy.A.length), y = new Float64Array(rows), j;
    for (var r = 0; r < rows; r++) {
      var neg = false;
      for (j = 0; j < n; j++) if (sy.A[r * n + j] < 0) { neg = true; break; }
      for (j = 0; j < n; j++) A[r * n + j] = Math.abs(sy.A[r * n + j]);
      y[r] = Math.max(0, neg ? -sy.y[r] : sy.y[r]);
    }
    var NE = normal({ A: A, y: y, rows: rows, n: n }), act = [];
    for (j = 0; j < n; j++) act.push(j);
    return { n: n, H: NE.H, c: NE.c, g: new Float64Array(n).fill(1 / n), Hg: new Float64Array(n), act: act, it: 0 };
  }
  function goldAdvance(st, iters) {
    var n = st.n, H = st.H, c = st.c, g = st.g, Hg = st.Hg, act = st.act, na = act.length, j, q, a;
    while (st.it < iters) {
      st.it++;
      for (a = 0; a < na; a++) { j = act[a]; var s = 0, row = j * n; for (var b = 0; b < na; b++) { q = act[b]; s += H[row + q] * g[q]; } Hg[j] = s; }
      for (a = 0; a < na; a++) { j = act[a]; g[j] = Hg[j] > 0 ? g[j] * c[j] / Hg[j] : 0; }
      if (st.it % 200 === 0) {
        var gmax = 0;
        for (a = 0; a < na; a++) gmax = Math.max(gmax, g[act[a]]);
        act = st.act = act.filter(function (jj) { if (g[jj] > 1e-14 * gmax) return true; g[jj] = 0; return false; });
        na = act.length;
      }
    }
    return g;
  }
  function goldRun(sy, iters) { return goldAdvance(goldStart(sy), iters); }

  function solve(sy, o) {
    if (o.method === 'gold') return goldRun(sy, Math.max(1, Math.round(o.iterations || GOLD_ITER)));
    var NE = normal(sy);
    return tikhonov(NE, sy, o.lambda);
  }

  // From a solution x: Rinf and Rpol (in the unit of Z), the distribution g normalised to an area of 1, and the spectrum it gives.
  // For Zi alone (no Rinf unknown), Rinf is the mean of what remains of Zr, each point weighted by 1/|Z|²: the value that the least squares of
  // the rows of Zr give, each divided by |Z| as in system().
  function unpack(P, K, sy, x) {
    var n = P.n, nt = P.nt, off = sy.off, area = 0, j, m;
    for (j = 0; j < nt; j++) area += x[off + j] * P.dl[j];
    var zr = new Float64Array(n), zi = new Float64Array(n), rinf = off ? P.scale * x[0] : 0;
    for (m = 0; m < n; m++) {
      var a = 0, b = 0, row = m * nt;
      for (j = 0; j < nt; j++) { a += K.re[row + j] * x[off + j]; b += K.im[row + j] * x[off + j]; }
      zr[m] = P.scale * a; zi[m] = P.scale * b;
    }
    if (!off) {
      var sum = 0;
      for (m = 0; m < n; m++) { var wt = 1 / (P.zr[m] * P.zr[m] + P.zi[m] * P.zi[m]); rinf += wt * (P.zr[m] - zr[m]); sum += wt; }
      rinf /= sum;
    }
    for (m = 0; m < n; m++) zr[m] += rinf;
    var g = new Float64Array(nt);
    if (area > 0) for (j = 0; j < nt; j++) g[j] = x[off + j] / area;
    return { rinf: rinf, rpol: P.scale * area, area: area > 0 ? 1 : 0, g: g, zr: zr, zi: zi };
  }

  // Peaks of g: each stretch above 0.1 % of the maximum, split at the low points between its humps. Two neighbouring
  // maxima are separate peaks when g between them falls below SPLIT times the lower of the two (a dip of at least 25 %);
  // a shallower dip is a wiggle of one peak. The area of each part gives R, its g-weighted mean of ln τ gives τ.
  var SPLIT = 0.75;
  function peaks(P, g, rpol) {
    var n = P.nt, max = 0, out = [], j;
    for (j = 0; j < n; j++) max = Math.max(max, g[j]);
    var thr = max * 1e-3;
    for (j = 0; j < n; j++) {
      if (!(g[j] > thr)) continue;
      var a = j;
      while (j < n && g[j] > thr) j++;
      splitAt(g, a, j).forEach(function (seg) {
        var p = { a: 0, m: 0 };
        for (var k = seg[0]; k < seg[1]; k++) { var w = g[k] * P.dl[k]; p.a += w; p.m += w * P.lt[k]; }
        out.push(p);
      });
    }
    return out.map(function (p) {
      var tau = Math.exp(p.m / p.a), R = rpol * p.a;
      return { tau: tau, f: 1 / (2 * Math.PI * tau), R: R, C: tau / R, share: p.a, small: p.a < SMALL };
    }).filter(function (p) { return p.share > 0.002; }).sort(function (a, b) { return b.f - a.f; });
  }
  // [start, end) of the parts of the stretch g[a..b): local maxima, merged while the dip between two neighbours is
  // shallow, then cut at the lowest point between the ones left (that point goes to the part before it)
  function splitAt(g, a, b) {
    var tops = [], k;
    for (k = a; k < b; k++) {
      var l = k > a ? g[k - 1] : -Infinity, r = k + 1 < b ? g[k + 1] : -Infinity;
      if (g[k] >= l && g[k] > r) tops.push(k);            // a plateau counts once, at its last point
    }
    function low(i, j) { var m = i; for (var q = i; q <= j; q++) if (g[q] < g[m]) m = q; return m; }
    var merged = true;
    while (merged && tops.length > 1) {
      merged = false;
      var best = -1, worst = 0;                            // merge the shallowest dip first
      for (k = 0; k + 1 < tops.length; k++) {
        var v = g[low(tops[k], tops[k + 1])], d = v / Math.min(g[tops[k]], g[tops[k + 1]]);
        if (d > SPLIT && d > worst) { worst = d; best = k; }
      }
      if (best >= 0) { tops.splice(g[tops[best]] >= g[tops[best + 1]] ? best + 1 : best, 1); merged = true; }
    }
    var segs = [], s0 = a;
    for (k = 0; k + 1 < tops.length; k++) { var cut = low(tops[k], tops[k + 1]) + 1; segs.push([s0, cut]); s0 = cut; }
    segs.push([s0, b]);
    return segs;
  }

  // True when −Zi rises again towards the lowest frequency (mean of the three lowest points, against the lowest such mean within two
  // decades, never below 0): the start of an arc of which the window holds only a part. The rise must stand out from the noise (4 standard deviations of such a
  // mean, from the second differences) and be more than 0.5 % of the span of Zr.
  // Of 340 simulated spectra (0.1 to 1 % noise) whose Rpol was wrong by more than 5 %, the rule for the outer half decade alone told 256, both together 318;
  // of 347 whose slow arc was measured to the end, neither was wrong about one
  function rises(P) {
    var n = P.n, d2 = [], s = [], low = Infinity, k;
    for (k = 1; k + 1 < n; k++) {
      d2.push(Math.abs(P.zi[k - 1] - 2 * P.zi[k] + P.zi[k + 1]) / Math.hypot(P.zr[k], P.zi[k]));
      s[k] = -(P.zi[k - 1] + P.zi[k] + P.zi[k + 1]) / 3;
      if (P.f[k] <= 100 * P.f[0]) low = Math.min(low, s[k]);
    }
    var sigma = median(d2) / 1.65 * Math.hypot(P.zr[1], P.zi[1]) / Math.sqrt(3);    // the second difference of noise has sqrt(6) times its deviation, and its median is 0.67 of that
    return s[1] - Math.max(0, low) > Math.max(4 * sigma, 0.005 * P.scale);
  }

  function compute(ds, o) {
    var P = prepare(ds, o.source || 'both'), K = kernels(P), sy = system(P, K, o.source || 'both'), u = unpack(P, K, sy, solve(sy, o)), n = P.n, err = 0;
    // Inductive points (Zi > 0 by more than 2 % of |Z|): the kernel has no inductive term, so they cannot be fitted and
    // they distort g and Rinf. { n, low, high }: how many, and whether they lie in the lowest or highest quarter of the
    // frequencies (an inductive loop, lead inductance); null with fewer than 2 (noise).
    var ind = 0, low = false, high = false;
    for (var m = 0; m < n; m++) {
      var mod = Math.hypot(P.zr[m], P.zi[m]);
      var de = mod > 0 ? Math.hypot(u.zr[m] - P.zr[m], u.zi[m] - P.zi[m]) / mod : 0;
      err += de * de;
      if (P.zi[m] > 0.02 * mod) { ind++; if (m < n / 4) low = true; if (m >= 3 * n / 4) high = true; }
    }
    // An arc that goes on outside the measured window piles up at the edge of the τ grid. In 1040 simulated spectra of two arcs, the slow one measured
    // to its end or only in part, Rpol was wrong by 14 % (median) with more than 10 % of the area in the outer half decade of τ, and by 0.2 % below 6 %
    function edge(at) { var s = 0; for (var j = 0; j < P.nt; j++) if (Math.abs(P.lt[j] - at) <= Math.LN10 / 2) s += u.g[j] * P.dl[j]; return s > EDGE; }
    err = Math.sqrt(err / n);
    return { open: { low: edge(P.lt[P.nt - 1]), high: edge(P.lt[0]), rises: rises(P) }, poor: err > POOR, inductive: ind >= 2 ? { n: ind, low: low, high: high } : null, f: P.f, tau: P.tau, g: u.g, zr: u.zr, zi: u.zi, zrExp: P.zr, ziExp: P.zi, rinf: u.rinf, rpol: u.rpol, peaks: peaks(P, u.g, u.rpol),
             err: err, area: u.area, method: o.method, source: o.source || 'both', lambda: o.lambda, iterations: o.iterations };
  }

  // values to scan: lambda from 1e-6 to 1, or Gold iterations from 100 to GOLD_ITER (50 000)
  function scanValues(method, count) {
    var out = [], k;
    if (method === 'gold') {
      var top = Math.log10(GOLD_ITER) - 2;
      for (k = 0; k < count; k++) { var v = Math.round(Math.pow(10, 2 + top * k / (count - 1))); if (!out.length || v > out[out.length - 1]) out.push(v); }
      return out;
    }
    for (k = 0; k < count; k++) out.push(Math.pow(10, -6 + 6 * k / (count - 1)));
    return out;
  }

  // rms misfit of a rebuilt spectrum u, relative to |Z|
  function misfit(P, u) {
    var e = 0;
    for (var m = 0; m < P.n; m++) { var d = Math.hypot(u.zr[m] - P.zr[m], u.zi[m] - P.zi[m]) / Math.hypot(P.zr[m], P.zi[m]); e += d * d; }
    return Math.sqrt(e / P.n);
  }
  // misfit of the Tikhonov solution for each of these λ (increasing), for the search and for the suggestion. From the largest λ, whose distribution
  // has the fewest details, down to the smallest, each one starting from the solution before it: 3 times faster than each on its own
  function misfits(P, K, sy, values) {
    var NE = normal(sy), err = new Float64Array(values.length), x = null;
    for (var k = values.length - 1; k >= 0; k--) { x = tikhonov(NE, sy, values[k], x); err[k] = misfit(P, unpack(P, K, sy, x)); }
    return err;
  }
  // the λ that the search suggests for a dataset (Tikhonov): its values and its rule, without the cross-validation
  var SCAN = 31;
  function suggest(ds, o) {
    var P = prepare(ds, o.source || 'both'), K = kernels(P), v = scanValues('tikhonov', SCAN);
    return v[bestIndex({ err: misfits(P, K, system(P, K, o.source || 'both'), v) }, 'tikhonov')];
  }

  // lambda search, done step by step by the caller: step(k) for value k, in increasing k (for Gold, each step
  // continues the iterations of the previous one up to values[k])
  function scanner(ds, o, values) {
    var P = prepare(ds, o.source || 'both'), K = kernels(P), n = P.n, sF = system(P, K, o.source || 'both'), sI = system(P, K, 'im');
    var res = { values: values, err: new Float64Array(values.length).fill(NaN), cv: new Float64Array(values.length).fill(NaN) };
    function score(k, err, xI) {
      var uI = unpack(P, K, sI, xI), cv = 0;
      for (var m = 0; m < n; m++) { var dc = (uI.zr[m] - P.zr[m]) / Math.hypot(P.zr[m], P.zi[m]); cv += dc * dc; }
      res.err[k] = err; res.cv[k] = Math.sqrt(cv / n);
    }
    if (o.method === 'gold') {
      var stF = goldStart(sF), stI = goldStart(sI);
      return { total: values.length, result: res, step: function (k) {
        score(k, misfit(P, unpack(P, K, sF, goldAdvance(stF, values[k]))), goldAdvance(stI, values[k]));
      } };
    }
    var NI = normal(sI), err = misfits(P, K, sF, values);
    return { total: values.length, result: res, step: function (k) { score(k, err[k], tikhonov(NI, sI, values[k])); } };
  }
  // suggested value: the strongest regularisation whose misfit stays within 5 % of the best misfit and at most
  // 0.05 percentage point above it (largest lambda, or fewest Gold iterations): where smoothing starts to cost accuracy.
  // Twice these numbers merged half of the arcs four times apart in τ at 1 % noise; generalised cross-validation told close R‖C apart better, but
  // found false peaks of more than 5 % of Rpol in nearly half of the spectra of one Q arc
  // The walk starts at the best misfit and goes towards stronger regularisation while the misfit stays under the
  // threshold, so a value beyond a stretch of worse misfits (a curve that is not monotonic) is never suggested.
  function bestIndex(res, method) {
    var emin = Infinity, k, b = -1, dir = method === 'gold' ? -1 : 1;
    for (k = 0; k < res.err.length; k++) if (res.err[k] < emin) { emin = res.err[k]; b = k; }
    if (!(emin < Infinity)) return -1;
    var thr = emin + Math.min(0.05 * emin, 0.0005);
    for (k = b + dir; k >= 0 && k < res.err.length && res.err[k] <= thr; k += dir) b = k;
    return b;
  }

  // derivatives of orders 1, 3, 5, 7 on a uniform grid (step h): local least-squares polynomials
  function derivatives(y, h, half, deg) {
    var n = y.length, w = Math.min(2 * half + 1, n % 2 ? n : n - 1);
    half = (w - 1) >> 1; w = 2 * half + 1; deg = Math.min(deg, w - 1);
    var nc = deg + 1, fact = [1, 1, 2, 6, 24, 120, 720, 5040], orders = [1, 3, 5, 7], out = orders.map(function () { return new Float64Array(n); });
    var pw = new Float64Array(nc);
    for (var i = 0; i < n; i++) {
      var s0 = Math.min(Math.max(0, i - half), n - w), A = new Float64Array(nc * nc), b = new Float64Array(nc), a, q;
      for (var j = s0; j < s0 + w; j++) {
        var t = (j - i) / half;
        pw[0] = 1;
        for (a = 1; a < nc; a++) pw[a] = pw[a - 1] * t;
        for (a = 0; a < nc; a++) { b[a] += pw[a] * y[j]; for (q = 0; q < nc; q++) A[a * nc + q] += pw[a] * pw[q]; }
      }
      var coef = LA.solveSPD(A, b, nc);
      if (!coef) throw new Error('Z-HIT phase derivative calculation failed');
      for (var o = 0; o < 4; o++) if (orders[o] < nc) out[o][i] = fact[orders[o]] * coef[orders[o]] / Math.pow(half * h, orders[o]);
    }
    return out;
  }

  // phase made continuous, in place: going up in frequency, 2π is added or subtracted where it jumps by more than π
  // (a phase crossing ±180°, Zr < 0). A phase without such jumps is left exactly as it is.
  function unwrap(ph) {
    var off = 0, prev = ph[0];
    for (var k = 1; k < ph.length; k++) {
      var raw = ph[k];
      off -= 2 * Math.PI * Math.round((raw - prev) / (2 * Math.PI));
      prev = raw;
      ph[k] = raw + off;
    }
    return ph;
  }

  // |Z| rebuilt from the phase at the points of one continuous range (f ascending)
  function rebuild(f, zr, zi, o) {
    var n = f.length, k, i, x = new Float64Array(n), ph = new Float64Array(n), lz = new Float64Array(n);
    for (k = 0; k < n; k++) { x[k] = Math.log(2 * Math.PI * f[k]); ph[k] = Math.atan2(zi[k], zr[k]); lz[k] = Math.log(Math.hypot(zr[k], zi[k])); }
    unwrap(ph);
    var N = Math.max(n, Math.ceil((x[n - 1] - x[0]) / Math.LN10 * 10) + 1), h = (x[n - 1] - x[0]) / (N - 1);
    var y2 = Y.dataops.splineY2(x, ph), X = new Float64Array(N), Ph = new Float64Array(N), I = new Float64Array(N), L = new Float64Array(N);
    for (i = 0; i < N; i++) { X[i] = x[0] + i * h; Ph[i] = Y.dataops.splineAt(x, ph, y2, X[i]); }
    // the integral of the cubic spline through the grid: trapezoids cut the corners of a peak of the phase
    var y2P = Y.dataops.splineY2(X, Ph);
    for (i = 1; i < N; i++) I[i] = I[i - 1] + 0.5 * h * (Ph[i] + Ph[i - 1]) - h * h * h / 24 * (y2P[i] + y2P[i - 1]);
    var D = derivatives(Ph, h, Math.max(2, Math.round(o.win * Math.LN10 / h)), o.deg);
    // A high-degree polynomial evaluated at the end of a shifted window gives unstable
    // third/fifth derivatives. Use a short, low-degree slope estimate at the boundary,
    // smoothly returning to the full correction where its window is centered.
    // This rule uses phase and frequency only, never the measured modulus.
    var E = derivatives(Ph, h, Math.max(2, Math.round(0.25 * o.win * Math.LN10 / h)), Math.min(2, o.deg));
    for (i = 0; i < N; i++) {
      var t = Math.min(1, Math.min(i, N - 1 - i) * h / (o.win * Math.LN10));
      var blend = t * t * (3 - 2 * t);  // smoothstep: zero slope at either end of the blend
      var full = GAMMA[0] * D[0][i] + GAMMA[1] * D[1][i] + GAMMA[2] * D[2][i] + GAMMA[3] * D[3][i];
      L[i] = (2 / Math.PI) * I[i] + blend * full + (1 - blend) * GAMMA[0] * E[0][i];
    }
    var yL = Y.dataops.splineY2(X, L), Lm = new Float64Array(n), diff = new Float64Array(n);
    for (k = 0; k < n; k++) { Lm[k] = Y.dataops.splineAt(X, L, yL, x[k]); diff[k] = lz[k] - Lm[k]; }
    var C = median(diff), mod = new Float64Array(n);
    for (k = 0; k < n; k++) {
      mod[k] = Math.exp(Lm[k] + C);
      if (!(mod[k] > 0) || !isFinite(mod[k])) throw new Error('Z-HIT reconstruction is not finite and positive; the phase or frequency range is unsuitable');
    }
    return { mod: mod, ph: ph, lz: lz };
  }

  // Z-HIT of a dataset. A gap in the frequencies (more than 4 times the usual spacing and half a decade)
  // splits the data: each continuous range is rebuilt on its own, since the phase integral cannot cross a gap.
  // A range needs 10 distinct points and the full derivative window (2*win decades).
  // Unchecked points have NaN output/deviation and are omitted from the UI's reconstructed dataset.
  function zhit(ds, o) {
    o = Object.assign({ deg: 5, win: 1 }, o || {});      // local polynomials of degree 5 over +-1 decade (see header)
    if (!Number.isInteger(o.deg) || o.deg < 1 || o.deg > 5 || !(o.win >= 1) || !isFinite(o.win))
      throw new Error('Z-HIT requires a polynomial degree from 1 to 5 and a half-window of at least 1 decade');
    if (!ds || !ds.f || !ds.zr || !ds.zi || ds.f.length !== ds.zr.length || ds.f.length !== ds.zi.length)
      throw new Error('Z-HIT needs matching frequency, Zr and Zi arrays');
    function valid(f, re, im) {
      var m = Math.hypot(re, im);
      return f > 0 && isFinite(f) && isFinite(re) && isFinite(im) && m > 0 && isFinite(m) && isFinite(2 * Math.PI * f);
    }
    for (var j = 0; j < ds.f.length; j++) if (!valid(ds.f[j], ds.zr[j], ds.zi[j]))
      throw new Error('Z-HIT needs finite positive frequencies and finite nonzero |Z| (invalid point ' + (j + 1) + ')');
    var c = Y.dataops.cleanSorted(ds, Y.dataops.NEAR), n = c.f.length, k;
    for (k = 0; k < n; k++) if (!valid(c.f[k], c.zr[k], c.zi[k]))
      throw new Error('Z-HIT found invalid impedance after averaging duplicate frequencies');
    if (n < 10) throw new Error('Z-HIT needs at least 10 points');
    var sp = [];
    for (k = 1; k < n; k++) sp.push(Math.log10(c.f[k] / c.f[k - 1]));
    var lim = Math.max(4 * median(sp), 0.5), segs = [], start = 0, gap = null;
    for (k = 1; k < n; k++) if (sp[k - 1] > lim) {
      segs.push([start, k]); start = k;
      if (!gap || sp[k - 1] > gap.decades) gap = { f0: c.f[k - 1], f1: c.f[k], decades: sp[k - 1] };
    }
    segs.push([start, n]);
    var zr = new Float64Array(n).fill(NaN), zi = new Float64Array(n).fill(NaN), dev = new Float64Array(n).fill(NaN), rms = 0, done = 0, worst = 0, fw = null, skippedRanges = [];
    // inner and ends: the largest deviation farther than one window from both ends of its range, and nearer: there it is nearly always the largest, from the
    // method itself, so it says little about the data. { dev, f }, null without such points
    var inner = null, ends = null;
    // shortRanges: checked ranges shorter than 4 windows. The full correction applies only where its window is
    // centred, so on such a range most points get the low-degree end estimate: a few % on exact data (1-100 Hz, one RC)
    var shortRanges = [];
    segs.forEach(function (sg) {
      var a = sg[0], m = sg[1] - a;
      var span = Math.log10(c.f[a + m - 1]) - Math.log10(c.f[a]);
      if (m < 10 || span + 1e-9 < 2 * o.win) {
        skippedRanges.push({ f0: c.f[a], f1: c.f[a + m - 1], n: m,
          reason: m < 10 ? 'fewer than 10 distinct points' : 'less than ' + (2 * o.win) + ' decades (the full derivative window)' });
        return;
      }
      if (span < 4 * o.win) shortRanges.push({ f0: c.f[a], f1: c.f[a + m - 1], decades: span });
      var r = rebuild(c.f.subarray(a, a + m), c.zr.subarray(a, a + m), c.zi.subarray(a, a + m), o);
      for (var i = 0; i < m; i++) {
        var q = a + i;
        zr[q] = r.mod[i] * Math.cos(r.ph[i]); zi[q] = r.mod[i] * Math.sin(r.ph[i]);
        dev[q] = Math.exp(r.lz[i]) / r.mod[i] - 1;
        if (!isFinite(dev[q]) || !isFinite(dev[q] * dev[q])) throw new Error('Z-HIT deviation is non-finite; no result was accepted');
        rms += dev[q] * dev[q]; done++;
        var d = Math.abs(dev[q]), near = Math.min(Math.log10(c.f[q] / c.f[a]), Math.log10(c.f[a + m - 1] / c.f[q])) < o.win - 1e-9;
        if (fw == null || d > worst) { worst = d; fw = c.f[q]; }
        if (near) { if (!ends || d > ends.dev) ends = { dev: d, f: c.f[q] }; } else if (!inner || d > inner.dev) inner = { dev: d, f: c.f[q] };
      }
    });
    if (!done) throw new Error('Z-HIT needs a continuous range with at least 10 distinct points spanning at least ' + (2 * o.win) + ' decades; no range was checked');
    if (!isFinite(rms)) throw new Error('Z-HIT RMS deviation is non-finite; no result was accepted');
    return { f: c.f, zr: zr, zi: zi, dev: dev, rms: Math.sqrt(rms / done), max: worst, fmax: fw, inner: inner, ends: ends, gap: gap,
             ranges: segs.length, checked: done, unchecked: n - done, skippedRanges: skippedRanges, shortRanges: shortRanges };
  }

  // One DRT as a job of the workers (Y.pool.drtMany): { id, data: { f, zr, zi }, o: as for compute, with auto true to take the λ of suggest }.
  // Gives { id, ok: true, drt } or { id, ok: false, msg }
  function run(job) {
    try {
      var o = job.o.auto ? Object.assign({}, job.o, { lambda: suggest(job.data, job.o) }) : job.o;
      return { id: job.id, ok: true, drt: compute(job.data, o) };
    } catch (e) { return { id: job.id, ok: false, msg: String((e && e.message) || e) }; }
  }

  Y.drt = { run: run, compute: compute, scanValues: scanValues, scanner: scanner, bestIndex: bestIndex, suggest: suggest, SCAN: SCAN, zhit: zhit, unwrap: unwrap, GAMMA: GAMMA, GOLD_ITER: GOLD_ITER };
});
