/*  Non-linear least squares for one dataset.
 *
 *  Minimised quantity (Yappari definition):  chi2_w = sum_k w_k [ (Zr_calc - Zr_obs)^2 + (Zi_calc - Zi_obs)^2 ]
 *    weight 'mod'  : w = 1/|Z_obs|     'mod2' : w = 1/|Z_obs|^2     'unit' : w = 1
 *  reduced chi2 = chi2_w / DOF,  DOF = 2N - p  (N frequencies, real and imaginary parts both counted, p fitted parameters)
 *  R2 = 1 - chi2_w / SS_tot, with the weights of the fit: SS_tot = sum_k w_k [ (Zr_obs - <Zr>)^2 + (Zi_obs - <Zi>)^2 ],
 *          <Zr> and <Zi> the weighted means of the real and of the imaginary parts (each part around its own mean).
 *  SE (%) = 100 * sqrt(diag(s2 (J^T J)^-1)) / |p|, s2 = reduced chi2, J of the weighted residuals at the solution
 *          (central differences, one-sided next to a limit). With measured standard deviations s2 = max(1, reduced
 *          chi2): the sigmas give the scale, and a fit worse than they allow widens the errors, never narrows them.
 *          A parameter sitting on a limit gets no SE, but its column stays in J^T J when the data determine it, so
 *          the SE of the others include what is not known about it. A fit that converges with a parameter on a
 *          limit says so in its message ("; at a limit: R1") and is a warning.
 *
 *  Internally, parameters with scale 'log' are fitted as x = ln(p): positivity is automatic and
 *  values spanning many decades (Q, C, R) are handled evenly. The solution is the same. A lower limit of 0 keeps
 *  this (ln 0 = −∞); a 'log' parameter that must be fitted linearly (negative lower limit) is scaled by its size.
 *
 *  Measured standard deviations (job.sr, job.si) replace the weights: w = 1/sigma^2 for each part.
 *  Stop messages start with "converged:" followed by the rule that ended the fit (all are normal ends);
 *  the other ends ("iteration limit reached", "stopped: ...", "singular system", "all fitted parameters are at
 *  their limits") are warnings (status 'warn').
 *
 *  Methods:  'TRDL' trust-region dogleg with box bounds (dogbox variant)   'LMB' Levenberg-Marquardt with bounds
 *            'LM'   Levenberg-Marquardt without bounds                        'NM'  Nelder-Mead with bounds
 *  For Nelder-Mead one iteration is n simplex steps (n fitted parameters), about the model evaluations of one iteration
 *  of the other methods, so maxIter limits all methods alike and the iterations reported never exceed it.
 *
 *  job = { id, cdc, f, zr, zi (Float64Array, unmasked points), p (all parameters, circuit order),
 *          fit (Uint8Array 1 = free), lo, hi (limits), method, weight, maxIter, tol, hessian (optional: also return jtj,
 *          the curvature JᵀJ in natural coordinates, and free, the parameters it covers), starts (optional: several sets
 *          of start values one after the other, used instead of p: the fit starts from the set nearest to the data) }
 */
Y.defineCore('fit', function (Y) {
  'use strict';
  var LA = Y.linalg;
  var progCache = Object.create(null), progKeys = [];

  function getProg(cdc) {
    var pr = progCache[cdc];
    if (!pr) { pr = Y.circuit.compile(Y.circuit.parse(cdc)); progCache[cdc] = pr; progKeys.push(cdc);
      if (progKeys.length > 128) delete progCache[progKeys.shift()]; }
    else { var at = progKeys.indexOf(cdc);       // LRU touch: a cache hit becomes the newest key, so the circuit in use is never evicted
      if (at >= 0 && at < progKeys.length - 1) { progKeys.splice(at, 1); progKeys.push(cdc); } }
    return pr;
  }

  function weights(zr, zi, mode) {
    var n = zr.length, w = new Float64Array(n);
    for (var k = 0; k < n; k++) {
      var m = Math.hypot(zr[k], zi[k]), v = 1;
      if (mode === 'mod' || mode === 'mod2') {
        if (!(m > 0) || !isFinite(m)) throw new Error('modulus weighting needs finite nonzero |Z| at every point (point ' + (k + 1) + '); mask that point or use equal or valid sigma weights');
        v = mode === 'mod2' ? (1 / m) * (1 / m) : 1 / m;
        if (!(v > 0) || !isFinite(v)) throw new Error('modulus weight is outside the numeric range at point ' + (k + 1) + '; rescale the data or use equal or valid sigma weights');
      }
      w[k] = v;
    }
    return w;
  }

  // ---------------------------------------------------------------- problem
  function Problem(job, prog) {
    var n = job.f.length, k, q;
    this.prog = prog; this.n = n;
    this.w = new Float64Array(n);
    for (k = 0; k < n; k++) this.w[k] = 2 * Math.PI * job.f[k];
    this.zr = job.zr; this.zi = job.zi;
    // sqrt of the weights of the real and imaginary parts: 1/sigma when measured standard deviations are given
    var sig = job.sr && job.si && job.sr.length === n && job.si.length === n;
    this.sigma = !!sig;
    var wt = sig ? null : weights(job.zr, job.zi, job.weight);
    this.swr = new Float64Array(n); this.swi = new Float64Array(n);
    for (k = 0; k < n; k++) {
      if (sig) {
        if (!(job.sr[k] > 0) || !(job.si[k] > 0) || !isFinite(job.sr[k]) || !isFinite(job.si[k]))
          throw new Error('measured standard deviations must be positive and finite at point ' + (k + 1));
        this.swr[k] = 1 / job.sr[k]; this.swi[k] = 1 / job.si[k];
      } else this.swr[k] = this.swi[k] = Math.sqrt(wt[k]);
    }
    this.ev = Y.circuit.makeEvaluator(prog, this.w);
    this.cr = new Float64Array(n); this.ci = new Float64Array(n);
    this.p = Float64Array.from(job.p);
    this.bounded = job.method !== 'LM';
    var free = [];
    if (job.freeOrder) free = job.freeOrder.slice();
    else for (q = 0; q < this.p.length; q++) if (job.fit[q]) free.push(q);
    this.free = free;
    var nf = free.length;
    // Solver variables. A 'log' parameter with a positive value is fitted as x = ln p; a lower limit of 0 is then
    // ln 0 = −∞ (no lower limit for x). The others are fitted as x = p / s: s = 1 for n, α, β, and for a 'log'
    // parameter that must stay linear (negative lower limit, start value 0, or negative with LM) s is its size, so
    // that difference steps, step caps and the trust region follow it (1e-9 F as well as 1e4 Ω).
    this.isLog = new Uint8Array(nf); this.sc = new Float64Array(nf); this.lo = new Float64Array(nf); this.hi = new Float64Array(nf);
    for (q = 0; q < nf; q++) {
      var j = free[q], v = this.p[j], lo = job.lo[j], hi = job.hi[j], logKind = prog.params[j].scale === 'log';
      if (lo > hi) { var t = lo; lo = hi; hi = t; }
      var logOK = logKind && v > 0 && (!this.bounded || (lo >= 0 && hi > 0));
      this.isLog[q] = logOK ? 1 : 0;
      this.sc[q] = logOK || !logKind ? 1 : linScale(v, lo, hi);
      if (this.bounded) { this.lo[q] = logOK ? Math.log(lo) : lo / this.sc[q]; this.hi[q] = logOK ? Math.log(hi) : hi / this.sc[q]; }
      else { this.lo[q] = -Infinity; this.hi[q] = Infinity; }
    }
    this.nev = 0;
    this._r1 = new Float64Array(2 * n); this._r2 = new Float64Array(2 * n);
  }

  // size of a 'log' parameter that is fitted linearly: its start value, else its smallest nonzero finite limit, else 1
  function linScale(v, lo, hi) {
    var a = Math.abs(v);
    if (a > 0 && a < Infinity) return a;
    var c = [Math.abs(lo), Math.abs(hi)].filter(function (b) { return b > 0 && b < Infinity; });
    return c.length ? Math.min.apply(null, c) : 1;
  }

  Problem.prototype.initialX = function () {
    var nf = this.free.length, x = new Float64Array(nf);
    for (var q = 0; q < nf; q++) {
      var v = this.p[this.free[q]];
      x[q] = this.isLog[q] ? Math.log(v) : v / this.sc[q];
      if (this.bounded) x[q] = Math.min(this.hi[q], Math.max(this.lo[q], x[q]));
    }
    return x;
  };

  Problem.prototype.setX = function (x) {
    for (var q = 0; q < x.length; q++) {
      var j = this.free[q];
      this.p[j] = this.isLog[q] ? Math.exp(x[q]) : x[q] * this.sc[q];
    }
  };

  // weighted residuals r (length 2N); returns chi2_w (Infinity if not finite)
  Problem.prototype.resid = function (x, r) {
    this.setX(x); this.nev++;
    this.ev(this.p, this.cr, this.ci);
    var s = 0, n = this.n, zr = this.zr, zi = this.zi, swr = this.swr, swi = this.swi, cr = this.cr, ci = this.ci;
    for (var k = 0; k < n; k++) {
      var a = swr[k] * (cr[k] - zr[k]), b = swi[k] * (ci[k] - zi[k]);
      r[2 * k] = a; r[2 * k + 1] = b;
      s += a * a + b * b;
    }
    return s < Infinity ? s : Infinity;     // also catches NaN
  };

  // finite-difference Jacobian, column-major: J[q*m + i] = d r_i / d x_q
  Problem.prototype.jac = function (x, r0, J, central) {
    var m = 2 * this.n, nf = x.length, xs = Float64Array.from(x), r1 = this._r1, r2 = this._r2, i, q;
    for (q = 0; q < nf; q++) {
      var h = this.isLog[q] ? 1e-6 : 1e-6 * Math.max(Math.abs(x[q]), 0.1), col = q * m;
      var up = !this.bounded || x[q] + h <= this.hi[q], down = !this.bounded || x[q] - h >= this.lo[q];
      if (central && (up || down)) {
        // central difference; next to a limit, the one-sided difference that stays inside the box
        var den = up && down ? 2 * h : h, src1 = r1, src2 = r2;
        if (up) { xs[q] = x[q] + h; this.resid(xs, r1); } else src1 = r0;
        if (down) { xs[q] = x[q] - h; this.resid(xs, r2); } else src2 = r0;
        for (i = 0; i < m; i++) { var d = (src1[i] - src2[i]) / den; J[col + i] = d === d && Math.abs(d) < Infinity ? d : 0; }
      } else {
        var hh = (this.bounded && x[q] + h > this.hi[q]) ? -h : h;
        xs[q] = x[q] + hh; this.resid(xs, r1);
        for (i = 0; i < m; i++) { var e = (r1[i] - r0[i]) / hh; J[col + i] = e === e && Math.abs(e) < Infinity ? e : 0; }
      }
      xs[q] = x[q];
    }
    this.setX(x);
  };

  // A = J^T J (nf x nf), g = J^T r
  function normalEq(J, r, m, nf, A, g) {
    for (var a = 0; a < nf; a++) {
      var ca = a * m, s = 0, i;
      for (i = 0; i < m; i++) s += J[ca + i] * r[i];
      g[a] = s;
      for (var b = 0; b <= a; b++) {
        var cb = b * m, t = 0;
        for (i = 0; i < m; i++) t += J[ca + i] * J[cb + i];
        A[a * nf + b] = t; A[b * nf + a] = t;
      }
    }
  }

  function atBoundLo(x, lo, tol) { return lo > -Infinity && x <= lo + tol * (1 + Math.abs(lo)); }
  function atBoundHi(x, hi, tol) { return hi < Infinity && x >= hi - tol * (1 + Math.abs(hi)); }

  // variables sitting on a bound with the gradient pushing outwards are frozen for this step
  function activeSet(P, x, g, act) {
    var nfree = 0;
    for (var q = 0; q < x.length; q++) {
      var atLo = P.bounded && atBoundLo(x[q], P.lo[q], 1e-12);
      var atHi = P.bounded && atBoundHi(x[q], P.hi[q], 1e-12);
      act[q] = ((atLo && g[q] > 0) || (atHi && g[q] < 0)) ? 1 : 0;
      if (!act[q]) nfree++;
    }
    return nfree;
  }

  // The step d of the variables F, projected into the limits and capped (a factor e^3 for log-scaled parameters, half
  // the value for the others), so that a poor start cannot fling parameters to 0 or infinity in one jump. The cap
  // applies to the projected step: a variable that its limit holds does not shorten the steps of the others. A
  // variable the data hardly determine (curvature below INSENS of the largest one: its step is round-off noise
  // divided by almost nothing) is clipped on its own for the same reason; the others keep their common scale and so
  // their direction. Returns the steps, in place.
  var INSENS = 1e-10;
  function capStep(P, x, F, d, A, nf, maxd) {
    var scl = 1, a, q, cap, weak = [];
    for (a = 0; a < F.length; a++) {
      q = F[a]; cap = P.isLog[q] ? 3 : 0.5 * Math.max(Math.abs(x[q]), 1);
      if (P.bounded) d[a] = Math.min(P.hi[q], Math.max(P.lo[q], x[q] + d[a])) - x[q];
      weak.push(A[q * nf + q] <= INSENS * maxd);
      if (weak[a]) d[a] = Math.max(-cap, Math.min(cap, d[a]));
      else if (Math.abs(d[a]) * scl > cap) scl = cap / Math.abs(d[a]);
    }
    for (a = 0; a < F.length; a++) if (!weak[a]) d[a] *= scl;
    return d;
  }

  function maxAbs(v) { var m = 0; for (var i = 0; i < v.length; i++) { var a = Math.abs(v[i]); if (a > m) m = a; } return m; }

  // predicted decrease of f = r.r for step s:  -(2 g.s + s^T A s)
  function predicted(A, g, s, nf) {
    var gs = 0, sAs = 0;
    for (var a = 0; a < nf; a++) {
      if (!s[a]) continue;
      gs += g[a] * s[a];
      var t = 0;
      for (var c = 0; c < nf; c++) t += A[a * nf + c] * s[c];
      sAs += s[a] * t;
    }
    return -(2 * gs + sAs);
  }

  // ---------------------------------------------------------------- Levenberg-Marquardt
  function lm(P, x, o) {
    var nf = x.length, m = 2 * P.n;
    var r = new Float64Array(m), rn = new Float64Array(m), J = new Float64Array(m * nf);
    var A = new Float64Array(nf * nf), g = new Float64Array(nf), act = new Uint8Array(nf);
    var xn = new Float64Array(nf), s = new Float64Array(nf);
    var f = P.resid(x, r);
    if (!(f < Infinity)) return { x: x, it: 0, msg: 'the model gives non-finite values at the start values', fail: true };
    var mu = -1, nu = 2, it, needJ = true, conv = 0, msg = 'iteration limit reached', q, a, c;
    for (it = 0; it < o.maxIter; it++) {
      if (needJ) {
        P.jac(x, r, J, false); normalEq(J, r, m, nf, A, g); needJ = false;
        if (mu < 0) mu = 1e-3;              // dimensionless: the damping below is mu × diag(JᵀJ) (Marquardt scaling)
      }
      if (!activeSet(P, x, g, act)) { msg = 'all fitted parameters are at their limits'; break; }
      var F = [], gmax = 0, maxd = 0;
      for (q = 0; q < nf; q++) if (!act[q]) { F.push(q); gmax = Math.max(gmax, Math.abs(g[q])); maxd = Math.max(maxd, A[q * nf + q]); }
      if (f === 0 || (maxd > 0 ? gmax <= 1e-14 * Math.sqrt(maxd * f) : f <= 1e-16 * dataScale(P))) { msg = 'converged: zero gradient'; break; }
      if (!(maxd > 0)) { msg = NO_EFFECT; break; }
      var nF = F.length, M = new Float64Array(nF * nF), b = new Float64Array(nF);
      for (a = 0; a < nF; a++) {
        b[a] = -g[F[a]];
        for (c = 0; c < nF; c++) M[a * nF + c] = A[F[a] * nf + F[c]];
        M[a * nF + a] += mu * Math.max(A[F[a] * nf + F[a]], 1e-12 * maxd, 1e-300);
      }
      var dF = LA.solveSPD(M, b, nF);
      if (!dF) { mu *= nu; nu *= 2; if (mu > 1e30) { msg = 'singular system'; break; } continue; }
      capStep(P, x, F, dF, A, nf, maxd);                 // projected into the limits and capped
      xn.set(x); s.fill(0);
      for (a = 0; a < nF; a++) {
        q = F[a];
        var v = x[q] + dF[a];
        if (P.bounded) v = Math.min(P.hi[q], Math.max(P.lo[q], v));
        xn[q] = v; s[q] = v - x[q];
      }
      var pred = predicted(A, g, s, nf), snorm = maxAbs(s), xnorm = maxAbs(x);
      var fn = P.resid(xn, rn);
      if (fn < f) {
        var rho = pred > 0 ? (f - fn) / pred : 0.5, rel = (f - fn) / f;
        x.set(xn); var tmp = r; r = rn; rn = tmp; f = fn; needJ = true;
        mu *= Math.max(1 / 3, 1 - Math.pow(2 * rho - 1, 3)); nu = 2;
        if (rel < o.tol) { if (++conv >= 2) { msg = 'converged: χ² change below the tolerance'; it++; break; } } else conv = 0;
        if (snorm <= 1e-12 * (xnorm + 1e-12)) { msg = 'converged: steps below numerical resolution'; it++; break; }
      } else {
        mu *= nu; nu *= 2;
        if (mu > 1e25 || snorm <= 1e-15 * (xnorm + 1e-12)) { msg = 'converged: no step lowers χ² further'; break; }
      }
    }
    P.resid(x, r);
    return { x: x, it: it, msg: msg };
  }

  // ---------------------------------------------------------------- trust-region dogleg with bounds
  // Gauss-Newton step for the free variables F0 (tiny ridge for safety): { plain: the step of all of them (null when the
  // system cannot be solved), F, pg: the variables that move and their step once a free variable sitting on a limit
  // that the step pushes out of the box is held there }. Held one at a time, the farthest out first, the step of the
  // others recomputed each time; a held variable is released again when the model, with the step of the others, pulls
  // it back into the box. F is F0 itself when nothing is held.
  function gnStep(P, x, A, g, F0, nf, maxd) {
    var n0 = F0.length, side = new Int8Array(n0), held = new Uint8Array(n0), any = false, gmax = 0, a, b, q;
    function solve(F) {
      var n = F.length, M = new Float64Array(n * n), rhs = new Float64Array(n), i, j;
      for (i = 0; i < n; i++) {
        rhs[i] = -g[F[i]];
        for (j = 0; j < n; j++) M[i * n + j] = A[F[i] * nf + F[j]];
        M[i * n + i] += 1e-12 * maxd + 1e-300;
      }
      var sol = LA.solveSPD(M, rhs, n);
      if (sol) for (i = 0; i < n; i++) if (!(Math.abs(sol[i]) < Infinity)) return null;
      return sol;
    }
    for (a = 0; a < n0; a++) {
      q = F0[a]; gmax = Math.max(gmax, Math.abs(g[q]));
      if (!P.bounded) continue;
      if (atBoundLo(x[q], P.lo[q], 1e-12)) side[a] = -1;
      else if (atBoundHi(x[q], P.hi[q], 1e-12)) side[a] = 1;
      if (side[a]) any = true;
    }
    var plain = solve(F0), none = { plain: plain, F: F0, pg: plain };
    if (!plain || !any) return none;
    for (var pass = 0, nh = 0; pass < 2 * n0 + 2; pass++) {
      var F = [], ia = [];
      for (a = 0; a < n0; a++) if (!held[a]) { F.push(F0[a]); ia.push(a); }
      var st = nh ? solve(F) : plain;
      if (!st || !F.length) return none;
      var out = -1, ov = 0;                                // the step farthest out of the box from a limit
      for (b = 0; b < F.length; b++) { var v = side[ia[b]] * st[b]; if (v > ov) { ov = v; out = ia[b]; } }
      if (out >= 0) { held[out] = 1; nh++; continue; }
      var back = -1, bv = 1e-9 * gmax;                     // a held variable that the model now pulls back in
      for (a = 0; a < n0; a++) if (held[a]) {
        q = F0[a];
        var w = g[q];
        for (b = 0; b < F.length; b++) w += A[q * nf + F[b]] * st[b];
        if (side[a] * w > bv) { bv = side[a] * w; back = a; }
      }
      if (back >= 0) { held[back] = 0; nh--; continue; }
      return nh ? { plain: plain, F: F, pg: st } : none;
    }
    return none;                                           // no settled set: nothing held
  }

  // Dogleg step of the variables F, in the box = trust region (inf-norm, Delta) intersected with the limits: the
  // Gauss-Newton step pg when it fits, otherwise the Cauchy step along -g, or the path from it towards pg up to the side
  // of the box. Returns { x: the new point, s: the step } (all the variables; the others do not move).
  function dogleg(P, x, A, g, F, pg, Delta, nf) {
    var nF = F.length, a, c, q, gg = 0, gAg = 0;
    for (a = 0; a < nF; a++) {
      var ga = g[F[a]], t = 0;
      gg += ga * ga;
      for (c = 0; c < nF; c++) t += A[F[a] * nf + F[c]] * g[F[c]];
      gAg += ga * t;
    }
    var alpha = gAg > 0 ? gg / gAg : Delta / (Math.sqrt(gg) || 1);
    var pc = new Float64Array(nF), lb = new Float64Array(nF), ub = new Float64Array(nF), p = new Float64Array(nF);
    for (a = 0; a < nF; a++) {
      q = F[a]; pc[a] = -alpha * g[q];
      lb[a] = P.bounded ? Math.max(P.lo[q] - x[q], -Delta) : -Delta;
      ub[a] = P.bounded ? Math.min(P.hi[q] - x[q], Delta) : Delta;
    }
    function frac(v) {                                     // largest t in [0,1] with t*v inside the box
      var tt = 1;
      for (var i = 0; i < nF; i++) {
        if (v[i] > 0) tt = Math.min(tt, ub[i] / v[i]);
        else if (v[i] < 0) tt = Math.min(tt, lb[i] / v[i]);
      }
      return Math.max(0, tt);
    }
    if (pg && frac(pg) >= 1) p.set(pg);
    else {
      var tc = frac(pc);
      if (tc < 1 || !pg) for (a = 0; a < nF; a++) p[a] = tc * pc[a];
      else {
        var tt = 1;
        for (a = 0; a < nF; a++) {
          var d = pg[a] - pc[a];
          if (d > 0) tt = Math.min(tt, (ub[a] - pc[a]) / d);
          else if (d < 0) tt = Math.min(tt, (lb[a] - pc[a]) / d);
        }
        tt = Math.max(0, tt);
        for (a = 0; a < nF; a++) p[a] = pc[a] + tt * (pg[a] - pc[a]);
      }
    }
    var xn = Float64Array.from(x), s = new Float64Array(nf);
    for (a = 0; a < nF; a++) {
      q = F[a];
      var v = x[q] + p[a];
      if (P.bounded) v = Math.min(P.hi[q], Math.max(P.lo[q], v));
      xn[q] = v; s[q] = v - x[q];
    }
    return { x: xn, s: s };
  }

  function trdl(P, x, o) {
    var nf = x.length, m = 2 * P.n;
    var r = new Float64Array(m), rn = new Float64Array(m), J = new Float64Array(m * nf);
    var A = new Float64Array(nf * nf), g = new Float64Array(nf), act = new Uint8Array(nf);
    var f = P.resid(x, r);
    if (!(f < Infinity)) return { x: x, it: 0, msg: 'the model gives non-finite values at the start values', fail: true };
    var Delta = 1, needJ = true, conv = 0, msg = 'iteration limit reached', it, q;
    for (it = 0; it < o.maxIter; it++) {
      if (needJ) { P.jac(x, r, J, false); normalEq(J, r, m, nf, A, g); needJ = false; }
      if (!activeSet(P, x, g, act)) { msg = 'all fitted parameters are at their limits'; break; }
      var F = [], gmax = 0, maxd = 0;
      for (q = 0; q < nf; q++) if (!act[q]) { F.push(q); gmax = Math.max(gmax, Math.abs(g[q])); maxd = Math.max(maxd, A[q * nf + q]); }
      if (f === 0 || (maxd > 0 ? gmax <= 1e-14 * Math.sqrt(maxd * f) : f <= 1e-16 * dataScale(P))) { msg = 'converged: zero gradient'; break; }
      if (!(maxd > 0)) { msg = NO_EFFECT; break; }
      // The dogleg of the free variables; when a free variable sits on a limit that the Gauss-Newton step pushes out
      // of the box, also the dogleg of the others with that variable held there (gnStep), and the step with the larger
      // predicted decrease is taken (the usual step alone stops at such a limit after a tiny move). The step taken is
      // never predicted to lower χ² less than the usual one, so the method keeps its convergence.
      var gn = gnStep(P, x, A, g, F, nf, maxd), dl = dogleg(P, x, A, g, F, gn.plain, Delta, nf), pred = predicted(A, g, dl.s, nf);
      if (gn.F !== F) {
        var dh = dogleg(P, x, A, g, gn.F, gn.pg, Delta, nf), ph = predicted(A, g, dh.s, nf);
        if (ph > pred) { dl = dh; pred = ph; }
      }
      var xn = dl.x, pinf = maxAbs(dl.s), xnorm = maxAbs(x);
      var fn = P.resid(xn, rn);
      var rho = (pred > 0 && fn < Infinity) ? (f - fn) / pred : -1;
      if (rho < 0.25) Delta = Math.max(0.25 * pinf, 1e-300);
      else if (rho > 0.75 && pinf >= 0.95 * Delta) Delta = Math.min(2 * Delta, 1e3);
      if (rho > 1e-4 && fn < f) {
        var rel = (f - fn) / f;
        x.set(xn); var tmp = r; r = rn; rn = tmp; f = fn; needJ = true;
        if (rel < o.tol) { if (++conv >= 2) { msg = 'converged: χ² change below the tolerance'; it++; break; } } else conv = 0;
      }
      if (Delta <= 1e-13 * (1 + xnorm)) { msg = 'converged: steps below numerical resolution'; it++; break; }
    }
    P.resid(x, r);
    return { x: x, it: it, msg: msg };
  }

  // ---------------------------------------------------------------- Nelder-Mead with bounds
  // At most maxIter x n simplex steps; the iterations reported are the steps / n (see the header)
  function nelderMead(P, x0, o) {
    var n = x0.length, rt = new Float64Array(2 * P.n), lo = P.lo, hi = P.hi;
    var alpha = 1, gamma = n > 1 ? 1 + 2 / n : 2, rho = n > 1 ? 0.75 - 1 / (2 * n) : 0.5, sigma = n > 1 ? 1 - 1 / n : 0.5;
    var maxIt = Math.max(o.maxIter, 1) * Math.max(n, 1), totalIt = 0;
    function iters() { return Math.ceil(totalIt / Math.max(n, 1)); }
    function clip(v) { if (P.bounded) for (var j = 0; j < n; j++) v[j] = Math.min(hi[j], Math.max(lo[j], v[j])); return v; }
    function F(v) { return P.resid(v, rt); }
    function run(start, scale) {
      var S = [], fs = [], j, i, it;
      var v0 = clip(Float64Array.from(start));
      S.push(v0); fs.push(F(v0));
      if (!(fs[0] < Infinity)) return { x: v0, it: 0, fail: true, msg: 'the model gives non-finite values at the start values' };
      for (j = 0; j < n; j++) {
        var v = Float64Array.from(v0);
        var step = (P.isLog[j] ? 0.1 : 0.05 * Math.max(Math.abs(v0[j]), 0.1)) * scale;
        v[j] += step;
        if (P.bounded && v[j] > hi[j]) v[j] = v0[j] - step;
        clip(v); S.push(v); fs.push(F(v));
      }
      var xc = new Float64Array(n), xr = new Float64Array(n), xe = new Float64Array(n), xk = new Float64Array(n);
      for (it = 0; it < maxIt && totalIt < maxIt; it++, totalIt++) {
        var idx = fs.map(function (_, k) { return k; }).sort(function (a2, b2) { return fs[a2] < fs[b2] ? -1 : fs[a2] > fs[b2] ? 1 : 0; });   // Infinity − Infinity would be NaN
        S = idx.map(function (k) { return S[k]; }); fs = idx.map(function (k) { return fs[k]; });
        var diam = 0;
        for (i = 1; i <= n; i++) for (j = 0; j < n; j++) diam = Math.max(diam, Math.abs(S[i][j] - S[0][j]));
        if ((fs[n] - fs[0]) <= o.tol * Math.abs(fs[0]) + 1e-300 || diam < 1e-11 * (1 + maxAbs(S[0]))) break;
        xc.fill(0);
        for (i = 0; i < n; i++) for (j = 0; j < n; j++) xc[j] += S[i][j] / n;
        for (j = 0; j < n; j++) xr[j] = xc[j] + alpha * (xc[j] - S[n][j]);
        clip(xr); var fr = F(xr);
        if (fr < fs[0]) {
          for (j = 0; j < n; j++) xe[j] = xc[j] + gamma * (xr[j] - xc[j]);
          clip(xe); var fe = F(xe);
          if (fe < fr) { S[n] = Float64Array.from(xe); fs[n] = fe; } else { S[n] = Float64Array.from(xr); fs[n] = fr; }
        } else if (fr < fs[n - 1]) {
          S[n] = Float64Array.from(xr); fs[n] = fr;
        } else {
          var outside = fr < fs[n];
          for (j = 0; j < n; j++) xk[j] = outside ? xc[j] + rho * (xr[j] - xc[j]) : xc[j] + rho * (S[n][j] - xc[j]);
          clip(xk); var fk = F(xk);
          if (fk < (outside ? fr : fs[n])) { S[n] = Float64Array.from(xk); fs[n] = fk; }
          else {
            for (i = 1; i <= n; i++) {
              for (j = 0; j < n; j++) S[i][j] = S[0][j] + sigma * (S[i][j] - S[0][j]);
              clip(S[i]); fs[i] = F(S[i]);
            }
          }
        }
      }
      var best = 0;
      for (i = 1; i <= n; i++) if (fs[i] < fs[best]) best = i;
      return { x: S[best], f: fs[best] };
    }
    var res = run(x0, 1);
    if (!(res.f < Infinity)) return { x: x0, it: iters(), msg: 'the model gives non-finite values at the start values', fail: true };
    var res2 = run(res.x, 0.1);                       // one restart guards against a collapsed simplex
    if (res2.f < res.f) res = res2;
    var msg = totalIt >= maxIt ? 'iteration limit reached' : 'converged: simplex collapsed';
    P.resid(res.x, rt);
    return { x: res.x, it: iters(), msg: msg };
  }

  // ---------------------------------------------------------------- statistics
  // weighted as the fit, the real and the imaginary parts each around their own weighted mean (see header);
  // P.cr, P.ci hold the model at the solution
  function r2Of(P) {
    var sr = 0, si = 0, mr = 0, mi = 0, sst = 0, ssr = 0, k, wr, wi;
    for (k = 0; k < P.n; k++) { wr = P.swr[k] * P.swr[k]; wi = P.swi[k] * P.swi[k]; sr += wr; si += wi; mr += wr * P.zr[k]; mi += wi * P.zi[k]; }
    mr /= sr; mi /= si;
    for (k = 0; k < P.n; k++) {
      wr = P.swr[k] * P.swr[k]; wi = P.swi[k] * P.swi[k];
      var u = P.zr[k] - mr, v = P.zi[k] - mi, e1 = P.zr[k] - P.cr[k], e2 = P.zi[k] - P.ci[k];
      sst += wr * u * u + wi * v * v; ssr += wr * e1 * e1 + wi * e2 * e2;
    }
    return sst > 0 && isFinite(sst) ? 1 - ssr / sst : NaN;
  }

  function finalStats(P, x, chi2, r2, getJ) {
    var m = 2 * P.n, nf = x.length, q, a, c, i;
    var dof = m - nf, chi2red = dof > 0 ? chi2 / dof : NaN;
    var np = P.p.length, se = new Float64Array(np).fill(NaN), atBound = new Uint8Array(np), idx = [];
    for (q = 0; q < nf; q++) {
      var onB = P.bounded && (atBoundLo(x[q], P.lo[q], 1e-9) || atBoundHi(x[q], P.hi[q], 1e-9));
      if (onB) atBound[P.free[q]] = 1; else idx.push(q);
    }
    var out = { chi2w: chi2, chi2red: chi2red, r2: r2, dof: dof, se: se, atBound: atBound };
    if (idx.length && dof > 0 && chi2 < Infinity) {
      var J = getJ(), s2 = P.sigma ? Math.max(1, chi2red) : chi2red, diag = new Float64Array(nf), maxd = 0;
      P.setX(x);
      for (q = 0; q < nf; q++) { var cq = q * m, tq = 0; for (i = 0; i < m; i++) tq += J[cq + i] * J[cq + i]; diag[q] = tq; if (tq > maxd) maxd = tq; }
      var cov = function (cols) {
        var sub = cols.length, A = new Float64Array(sub * sub);
        for (a = 0; a < sub; a++) for (c = 0; c <= a; c++) {
          var ca = cols[a] * m, cb = cols[c] * m, t = 0;
          for (i = 0; i < m; i++) t += J[ca + i] * J[cb + i];
          A[a * sub + c] = t; A[c * sub + a] = t;
        }
        // columns that depend on each other leave a matrix that rounding can make invertible, with meaningless errors: no inverse then
        return LA.dependent(A, sub, new Uint8Array(sub), maxd).some(function (v) { return v; }) ? null : LA.invSPD(A, sub);
      };
      // with the parameters on a limit that the data determine (the others have no effect: nothing to add); when
      // that matrix cannot be inverted, as if they were held fixed
      var wide = [];
      for (q = 0; q < nf; q++) if (!atBound[P.free[q]] || diag[q] > 1e-10 * maxd) wide.push(q);
      var cols = wide, inv = wide.length > idx.length ? cov(wide) : null;
      if (!inv) { cols = idx; inv = cov(idx); }
      // still singular: parameters the data do not determine, one with no effect or several that depend on each
      // other (R1 and R2 in series), have no SE; the others get theirs with those left out (Y.linalg.dependent)
      var und = null;
      if (!inv && maxd > 0) {
        var ni = idx.length, G = new Float64Array(ni * ni), off = new Uint8Array(ni);
        for (a = 0; a < ni; a++) for (c = 0; c <= a; c++) {
          var ga = idx[a] * m, gb = idx[c] * m, gt = 0;
          for (i = 0; i < m; i++) gt += J[ga + i] * J[gb + i];
          G[a * ni + c] = gt; G[c * ni + a] = gt;
        }
        var u = LA.dependent(G, ni, off, maxd), keep = [];
        und = new Uint8Array(nf);
        for (a = 0; a < ni; a++) { if (u[a]) und[idx[a]] = 1; if (!off[a]) keep.push(idx[a]); }
        if (keep.length && keep.length < ni) { cols = keep; inv = cov(keep); }
      }
      if (inv) for (a = 0; a < cols.length; a++) {
        q = cols[a];
        var j = P.free[q], vv = s2 * inv[a * cols.length + a];
        if (atBound[j] || (und && und[q])) continue;
        if (vv >= 0 && P.p[j] !== 0) se[j] = P.isLog[q] ? 100 * Math.sqrt(vv) : 100 * Math.sqrt(vv) * P.sc[q] / Math.abs(P.p[j]);
      }
      // for correlated: the covariance (without its scale) and the fitted parameters it is of; und: those that the data do not determine
      if (inv) { out.cov = inv; out.cols = cols; }
      out.und = und;
    }
    return out;
  }

  // Which fitted parameters the data hardly tell apart, for a job whose p are the fitted values: [[name, name, r], ...], the pairs whose
  // correlation coefficient |r| is at least CORRELATED, the strongest first: the error of each is then at least ten times what it would be if the
  // other one were known, 1 / √(1 − r²). A change of one is then almost made up for by a change of the other,
  // so each has a large error although the curve is good. Q and n of one constant phase element are correlated in every fit (r from −0.94 to
  // −0.994, near −0.97 for a whole arc), so two parameters of one element count from OF_ONE. Parameters without an error (at a limit, or not
  // determined at all) are in no pair.
  var CORRELATED = 0.995, OF_ONE = 0.999;
  function correlated(job) {
    var P = new Problem(job, getProg(job.cdc)), x = P.initialX(), m = 2 * P.n, r = new Float64Array(m), out = [], a, c;
    if (!x.length || m <= x.length) return out;
    var st = finalStats(P, x, P.resid(x, r), 0, function () { var J = new Float64Array(m * x.length); P.jac(x, r, J, true); P.setX(x); return J; });
    if (!st.cov) return out;
    var n = st.cols.length, name = function (q) { return P.prog.names[P.free[q]]; }, of = function (q) { return P.prog.params[P.free[q]].elem; }, shown = function (q) { return st.se[P.free[q]] >= 0; };
    for (a = 0; a < n; a++) for (c = a + 1; c < n; c++) {
      var v = st.cov[a * n + c] / Math.sqrt(st.cov[a * n + a] * st.cov[c * n + c]);
      if (Math.abs(v) >= (of(st.cols[a]) === of(st.cols[c]) ? OF_ONE : CORRELATED) && shown(st.cols[a]) && shown(st.cols[c])) out.push([name(st.cols[a]), name(st.cols[c]), Math.max(-1, Math.min(1, v))]);
    }
    return out.sort(function (p, q) { return Math.abs(q[2]) - Math.abs(p[2]); });
  }

  // ---------------------------------------------------------------- curvature for model comparison
  // Gauss-Newton Hessian JᵀJ of the weighted residuals at x, in natural coordinates: ln p for the parameters that span
  // decades (scale 'log'), p for n, α, β; fitted parameters in circuit order (P.free), row-major. Central differences.
  // Asked for with job.hessian (the model search: Laplace approximation of the evidence, Y.modelSearch).
  function naturalJtJ(P, x, J0) {
    var m = 2 * P.n, nf = x.length, J = J0 || new Float64Array(m * nf), d = new Float64Array(nf), q, a, i;
    if (!J0) { var r = new Float64Array(m); P.resid(x, r); P.jac(x, r, J, true); P.resid(x, r); }
    else P.setX(x);
    for (q = 0; q < nf; q++) {                         // dx / d(natural): 1 for x = ln p; p / s for x = p / s with a 'log' parameter
      var j = P.free[q];
      d[q] = P.isLog[q] ? 1 : P.prog.params[j].scale === 'log' ? P.p[j] / P.sc[q] : 1 / P.sc[q];
    }
    var H = new Float64Array(nf * nf);
    for (q = 0; q < nf; q++) for (a = 0; a <= q; a++) {
      var t = 0, cq = q * m, ca = a * m;
      for (i = 0; i < m; i++) t += J[cq + i] * J[ca + i];
      H[q * nf + a] = H[a * nf + q] = t * d[q] * d[a];
    }
    return H;
  }

  // ---------------------------------------------------------------- stagnation check
  // A solver can stop with tiny steps that are not at a minimum (heavy damping, a trust region shrunk by
  // noise ...). Before a stop is reported as convergence, one bounded Gauss-Newton step is tried from the
  // final point: if it still lowers χ² by more than max(1e-6, 100·tol) (relative), the fit stalled.
  var STALL_MSG = 'stopped: no further progress, but χ² can still decrease (not a minimum; try other start values or another method)';
  var NO_EFFECT = 'zero sensitivity: at these values the fitted parameters have no effect on the curve (give them other start values, or hold them fixed)';
  function dataScale(P) {
    var s = 0;
    for (var k = 0; k < P.n; k++) { var a = P.swr[k] * P.zr[k], b = P.swi[k] * P.zi[k]; s += a * a + b * b; }
    return s;
  }
  function stalled(P, x, tol, r0, f0, getJ) {
    var m = 2 * P.n, nf = x.length, shared = !!getJ, r = r0 || new Float64Array(m), q, a, c;
    if (!nf) return false;
    var f = shared ? f0 : P.resid(x, r);
    if (!(f < Infinity) || f <= 1e-16 * dataScale(P)) { if (!shared) P.resid(x, r); return false; }   // residuals at round-off level
    var J = shared ? getJ() : new Float64Array(m * nf), A = new Float64Array(nf * nf), g = new Float64Array(nf), act = new Uint8Array(nf);
    if (!shared) P.jac(x, r, J, true);
    normalEq(J, r, m, nf, A, g);
    if (!activeSet(P, x, g, act)) { if (shared) P.setX(x); else P.resid(x, r); return false; }
    var F = [];
    for (q = 0; q < nf; q++) if (!act[q]) F.push(q);
    var nF = F.length, M = new Float64Array(nF * nF), b = new Float64Array(nF);
    for (a = 0; a < nF; a++) {
      b[a] = -g[F[a]];
      for (c = 0; c < nF; c++) M[a * nF + c] = A[F[a] * nf + F[c]];
      M[a * nF + a] *= 1 + 1e-9;
    }
    var d = LA.solveSPD(M, b, nF), better = false;
    if (d) {
      var xn = Float64Array.from(x), maxd = 0;
      for (a = 0; a < nF; a++) maxd = Math.max(maxd, A[F[a] * nf + F[a]]);
      capStep(P, x, F, d, A, nf, maxd);
      for (a = 0; a < nF; a++) {
        q = F[a]; var v = x[q] + d[a];
        if (P.bounded) v = Math.min(P.hi[q], Math.max(P.lo[q], v));
        xn[q] = v;
      }
      var fn = P.resid(xn, new Float64Array(m));
      better = fn < f * (1 - Math.max(1e-6, 100 * tol));
    }
    if (shared) P.setX(x); else P.resid(x, r);         // leave P at the final point
    return better;
  }

  // fit status from the message: 'ok' converged (or statistics only, nothing fitted); 'warn' every other end:
  // iteration limit, stalled, singular system, all fitted parameters at their limits. Failures are told by ok: false.
  // A fit that converged with a parameter on a limit ("; at a limit: ...") is a warning as well: the minimum lies
  // outside the limits, or the fit went to a wrong minimum.
  var LIMIT_NOTE = '; at a limit: ';
  function status(msg) { return /^(converged|no free parameters)/.test(msg || '') && (msg || '').indexOf(LIMIT_NOTE) < 0 ? 'ok' : 'warn'; }

  // ---------------------------------------------------------------- entry point (also used inside workers)
  // The set of start values in job.starts whose curve is nearest to the data: least sum of (ln|Z| difference)² +
  // (phase difference)². Logarithms, because a random start may be decades off and must still be comparable. A
  // screening costs one model evaluation, a fit hundreds. job.p when no set gives a finite curve.
  function nearestStart(job, prog) {
    var n = job.f.length, np = prog.names.length, count = Math.floor(job.starts.length / np), best = job.p, least = Infinity, k;
    var w = new Float64Array(n), lnz = new Float64Array(n), ph = new Float64Array(n), re = new Float64Array(n), im = new Float64Array(n);
    for (k = 0; k < n; k++) { w[k] = 2 * Math.PI * job.f[k]; lnz[k] = Math.log(Math.hypot(job.zr[k], job.zi[k])); ph[k] = Math.atan2(job.zi[k], job.zr[k]); }
    var ev = Y.circuit.makeEvaluator(prog, w);
    for (var s = 0; s < count; s++) {
      var p = job.starts.slice(s * np, (s + 1) * np), sum = 0;
      ev(p, re, im);
      for (k = 0; k < n; k++) {
        if (lnz[k] === -Infinity) continue;                 // a point with Z = 0 has no logarithm
        var a = Math.log(Math.hypot(re[k], im[k])) - lnz[k], b = Math.abs(Math.atan2(im[k], re[k]) - ph[k]);
        if (b > Math.PI) b = 2 * Math.PI - b;
        sum += a * a + b * b;
      }
      if (sum < least) { least = sum; best = p; }           // false for NaN too
    }
    return best;
  }
  function run(job) {
    var t0 = Date.now();
    try {
      var prog = getProg(job.cdc);
      if (prog.names.length !== job.p.length) throw new Error('parameter count does not match the circuit');
      if (job.starts) job = Object.assign({}, job, { p: nearestStart(job, prog) });
      var P = new Problem(job, prog);
      if (P.n < 1) return { id: job.id, ok: false, msg: 'no data points left (all masked?)' };
      if (!Number.isInteger(job.maxIter) || job.maxIter < 1 || job.maxIter > 65535) throw new Error('Maximum iterations must be an integer from 1 to 65535');
      var o = { maxIter: job.maxIter, tol: job.tol > 0 ? job.tol : 1e-12 };
      var x = P.initialX(), res;
      // as many values (Zr and Zi of each point) as fitted parameters, or fewer: any curve fits, nothing is determined
      if (x.length && 2 * P.n <= x.length) throw new Error(P.n + ' point' + (P.n === 1 ? '' : 's') + ' (' + 2 * P.n + ' values) cannot determine ' + x.length + ' fitted parameters; unmask points or hold parameters fixed');
      if (!x.length) res = { x: x, it: 0, msg: 'no free parameters: statistics only' };
      else if (job.method === 'NM') res = nelderMead(P, x, o);
      else if (job.method === 'LM' || job.method === 'LMB') res = lm(P, x, o);
      else res = trdl(P, x, o);
      if (res.fail) return { id: job.id, ok: false, msg: res.msg, iter: res.it, nev: P.nev, ms: Date.now() - t0 };
      var m = 2 * P.n, nf = res.x.length, r = new Float64Array(m), chi2 = P.resid(res.x, r), r2 = r2Of(P), J = null;
      function getJ() { if (!J) { J = new Float64Array(m * nf); P.jac(res.x, r, J, true); P.setX(res.x); } return J; }
      if (/^converged/.test(res.msg) && stalled(P, res.x, o.tol, r, chi2, getJ))
        res.msg = STALL_MSG;
      var st = finalStats(P, res.x, chi2, r2, getJ);
      P.setX(res.x);
      var onLimit = prog.names.filter(function (_, jj) { return st.atBound[jj]; });
      if (onLimit.length && /^converged/.test(res.msg)) res.msg += LIMIT_NOTE + onLimit.join(', ');
      if (!isFinite(st.chi2w)) throw new Error('the model or weighted residuals are non-finite; check the parameter values and data');
      var out = { id: job.id, ok: true, p: Float64Array.from(P.p), se: st.se, atBound: st.atBound,
               chi2w: st.chi2w, chi2red: st.chi2red, r2: st.r2, dof: st.dof, n: P.n,
               iter: res.it, nev: P.nev, msg: res.msg, ms: Date.now() - t0 };
      if (job.hessian && nf && chi2 < Infinity) { out.jtj = naturalJtJ(P, res.x, getJ()); out.free = Uint16Array.from(P.free); }
      return out;
    } catch (e) {
      return { id: job.id, ok: false, msg: String((e && e.message) || e) };
    }
  }

  Y.fit = { run: run, correlated: correlated, naturalJtJ: naturalJtJ, status: status, r2Of: r2Of, LIMIT_NOTE: LIMIT_NOTE, stalled: stalled, STALL_MSG: STALL_MSG, NO_EFFECT: NO_EFFECT, getProg: getProg, weights: weights, Problem: Problem, normalEq: normalEq,
            methods: { TRDL: 'Trust-region dogleg (bounded)', LMB: 'Levenberg–Marquardt (bounded)',
                       LM: 'Levenberg–Marquardt (unbounded)', NM: 'Nelder–Mead (bounded)' },
            weightModes: { mod: '|Z|  (w = 1/|Z|)', mod2: '|Z|²  (w = 1/|Z|²)', unit: 'equal  (w = 1)' } };
});
