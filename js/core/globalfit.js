/*  Global fit of several datasets with one circuit.
 *  Each fitted parameter is either shared (one value for all datasets) or local (one value per dataset).
 *  All shared = Yappari's global_fit_selected_datasets.
 *  Levenberg-Marquardt on the block-arrow normal equations (Schur complement on the shared block),
 *  so hundreds of datasets with local parameters stay cheap. Bounds (except for method 'LM', unbounded) are kept
 *  with an active set, as in a single fit: a variable on a limit whose gradient points outwards is held for the
 *  step, and the steps of the others are projected into the box. The projected step is capped as in a single fit (a
 *  factor e^3 for log-scaled parameters).
 *
 *  job = { cdc, sets:[{id, f, zr, zi, p}], fit, shared (Uint8Array over all parameters), lo, hi,
 *          weight, method, maxIter, tol }
 *  Shared parameters start from sets[0].p, local ones from each set's own values.
 *
 *  run(job) is one fit from these start values. others(job, values), best(job, first, list), toEnd(job, res) and ended(job, first, top, end) make the
 *  search from other start values, the Thorough search of a global fit: see "other starts" below.
 */
Y.defineCore('globalfit', function (Y) {
  'use strict';
  var LA = Y.linalg;

  function dotCols(J, m, a, b) { var t = 0, ca = a * m, cb = b * m; for (var i = 0; i < m; i++) t += J[ca + i] * J[cb + i]; return t; }
  function dotColVec(J, m, a, r) { var t = 0, ca = a * m; for (var i = 0; i < m; i++) t += J[ca + i] * r[i]; return t; }

  function run(job) {
    var t0 = Date.now();
    try {
      var prog = Y.fit.getProg(job.cdc), np = prog.names.length, j, i, a, b, c;
      var S = [], L = [];
      for (j = 0; j < np; j++) if (job.fit[j]) (job.shared[j] ? S : L).push(j);
      var nS = S.length, nL = L.length, nd = job.sets.length, nV = nS + nL;
      if (!nV) throw new Error('no free parameters');
      if (nd < 1) throw new Error('no datasets');
      var order = S.concat(L);
      var probs = job.sets.map(function (st) {
        var p = Float64Array.from(st.p);
        S.forEach(function (jj) { p[jj] = job.sets[0].p[jj]; });
        return new Y.fit.Problem({ f: st.f, zr: st.zr, zi: st.zi, sr: st.sr, si: st.si, p: p, fit: job.fit, lo: job.lo, hi: job.hi,
                                   method: job.method, weight: job.weight, freeOrder: order }, prog);
      });
      probs.forEach(function (P) { if (P.n < 1) throw new Error('a dataset has no data points'); });
      var nValues = 0;
      probs.forEach(function (P) { nValues += 2 * P.n; });
      if (nValues <= nS + nd * nL) throw new Error(nValues + ' values (Zr and Zi of every point) cannot determine ' + (nS + nd * nL) + ' fitted parameters; unmask points, share parameters or hold some fixed');
      var bounded = job.method !== 'LM';
      var nX = nS + nd * nL, X = new Float64Array(nX), lo = new Float64Array(nX), hi = new Float64Array(nX);
      var x0 = probs[0].initialX();
      for (a = 0; a < nS; a++) { X[a] = x0[a]; lo[a] = probs[0].lo[a]; hi[a] = probs[0].hi[a]; }
      probs.forEach(function (P, ii) {
        var xi0 = P.initialX();
        for (var bb = 0; bb < nL; bb++) {
          var k = nS + ii * nL + bb;
          X[k] = xi0[nS + bb]; lo[k] = P.lo[nS + bb]; hi[k] = P.hi[nS + bb];
        }
      });
      // log-scaled variables (x = ln p), for the step cap of step()
      var isLog = new Uint8Array(nX);
      for (a = 0; a < nS; a++) isLog[a] = probs[0].isLog[a];
      probs.forEach(function (P, ii) { for (var bb = 0; bb < nL; bb++) isLog[nS + ii * nL + bb] = P.isLog[nS + bb]; });
      var xs = probs.map(function () { return new Float64Array(nV); });
      function xOf(ii, V) {
        var out = xs[ii];
        for (var aa = 0; aa < nS; aa++) out[aa] = V[aa];
        for (var bb = 0; bb < nL; bb++) out[nS + bb] = V[nS + ii * nL + bb];
        return out;
      }
      var R = probs.map(function (P) { return new Float64Array(2 * P.n); });
      var Rn = probs.map(function (P) { return new Float64Array(2 * P.n); });
      function total(V, RR) {
        var s = 0;
        for (var ii = 0; ii < nd; ii++) { s += probs[ii].resid(xOf(ii, V), RR[ii]); if (!(s < Infinity)) return Infinity; }
        return s;
      }

      var A = new Float64Array(nS * nS), gS = new Float64Array(nS);
      var B = [], D = [], gL = [], Js = [];
      for (i = 0; i < nd; i++) { B.push(new Float64Array(nS * nL)); D.push(new Float64Array(nL * nL)); gL.push(new Float64Array(nL)); Js.push(new Float64Array(2 * probs[i].n * nV)); }
      function blocks(central) {
        A.fill(0); gS.fill(0);
        for (var ii = 0; ii < nd; ii++) {
          var P = probs[ii], m = 2 * P.n, J = Js[ii];
          P.jac(xOf(ii, X), R[ii], J, central);
          for (var aa = 0; aa < nS; aa++) {
            gS[aa] += dotColVec(J, m, aa, R[ii]);
            for (var cc = 0; cc <= aa; cc++) { var t = dotCols(J, m, aa, cc); A[aa * nS + cc] += t; if (cc !== aa) A[cc * nS + aa] += t; }
          }
          for (var bb = 0; bb < nL; bb++) {
            gL[ii][bb] = dotColVec(J, m, nS + bb, R[ii]);
            for (aa = 0; aa < nS; aa++) B[ii][aa * nL + bb] = dotCols(J, m, aa, nS + bb);
            for (cc = 0; cc <= bb; cc++) { var t2 = dotCols(J, m, nS + bb, nS + cc); D[ii][bb * nL + cc] = t2; D[ii][cc * nL + bb] = t2; }
          }
        }
      }

      // gradient (JᵀR) and diagonal of JᵀJ of variable k of X
      function grad(k) { return k < nS ? gS[k] : gL[((k - nS) / nL) | 0][(k - nS) % nL]; }
      function diagOf(k) { return k < nS ? A[k * nS + k] : D[((k - nS) / nL) | 0][((k - nS) % nL) * nL + (k - nS) % nL]; }
      function dataScale() {
        var s = 0;
        probs.forEach(function (P) { for (var k = 0; k < P.n; k++) { var u = P.swr[k] * P.zr[k], w2 = P.swi[k] * P.zi[k]; s += u * u + w2 * w2; } });
        return s;
      }
      function atBoundLo(x, l, tol) { return l > -Infinity && x <= l + tol * (1 + Math.abs(l)); }
      function atBoundHi(x, h, tol) { return h < Infinity && x >= h - tol * (1 + Math.abs(h)); }
      // Variables on a limit whose gradient points outwards are held for the next step, as in a single fit (Y.fit):
      // their rows and columns leave the system, so the others take the best step with them held. 1 = held.
      function held() {
        var h = new Uint8Array(nX);
        if (!bounded) return h;
        for (var k = 0; k < nX; k++) {
          var g = grad(k), atLo = atBoundLo(X[k], lo[k], 1e-12), atHi = atBoundHi(X[k], hi[k], 1e-12);
          if ((atLo && g > 0) || (atHi && g < 0)) h[k] = 1;
        }
        return h;
      }

      // damped step (Schur complement on the shared block) from X into Xn, the variables flagged in hold kept where
      // they are; false when the system is singular
      function step(mu, hold) {
        var a, b, c, i, maxd = 0;
        for (a = 0; a < nX; a++) if (!hold[a]) maxd = Math.max(maxd, diagOf(a));
        var M = Float64Array.from(A), rhs = new Float64Array(nS), chol = [], zg = [], Bh = [], ok = true;
        for (a = 0; a < nS; a++) {
          rhs[a] = -gS[a]; M[a * nS + a] += mu * Math.max(A[a * nS + a], 1e-12 * maxd, 1e-300);
          if (hold[a]) { for (c = 0; c < nS; c++) { M[a * nS + c] = 0; M[c * nS + a] = 0; } M[a * nS + a] = 1; rhs[a] = 0; }
        }
        for (i = 0; i < nd && nL; i++) {
          var Dd = Float64Array.from(D[i]), Bi = Float64Array.from(B[i]), gi = Float64Array.from(gL[i]), off = nS + i * nL;
          for (b = 0; b < nL; b++) Dd[b * nL + b] += mu * Math.max(D[i][b * nL + b], 1e-12 * maxd, 1e-300);
          for (b = 0; b < nL; b++) if (hold[off + b]) {
            for (c = 0; c < nL; c++) { Dd[b * nL + c] = 0; Dd[c * nL + b] = 0; }
            Dd[b * nL + b] = 1; gi[b] = 0;
            for (a = 0; a < nS; a++) Bi[a * nL + b] = 0;
          }
          for (a = 0; a < nS; a++) if (hold[a]) for (b = 0; b < nL; b++) Bi[a * nL + b] = 0;
          var Lc = LA.cholesky(Dd, nL);
          if (!Lc) { ok = false; break; }
          chol.push(Lc); Bh.push(Bi);
          zg.push(LA.cholSolve(Lc, gi, nL));
          for (a = 0; a < nS; a++) {
            var col = new Float64Array(nL);
            for (b = 0; b < nL; b++) col[b] = Bi[a * nL + b];
            var z = LA.cholSolve(Lc, col, nL);                 // D^-1 B^T e_a
            for (c = 0; c < nS; c++) { var t = 0; for (b = 0; b < nL; b++) t += Bi[c * nL + b] * z[b]; M[c * nS + a] -= t; }
          }
          for (a = 0; a < nS; a++) { var t3 = 0; for (b = 0; b < nL; b++) t3 += Bi[a * nL + b] * zg[i][b]; rhs[a] += t3; }
        }
        var dS = ok ? (nS ? LA.solveSPD(M, rhs, nS) : new Float64Array(0)) : null;
        if (!dS) return false;
        dX.fill(0);
        for (a = 0; a < nS; a++) dX[a] = dS[a];
        for (i = 0; i < nd && nL; i++) {
          var v = new Float64Array(nL), o2 = nS + i * nL;
          for (b = 0; b < nL; b++) {
            if (hold[o2 + b]) continue;
            var t4 = -gL[i][b];
            for (a = 0; a < nS; a++) t4 -= Bh[i][a * nL + b] * dS[a];
            v[b] = t4;
          }
          var dl = LA.cholSolve(chol[i], v, nL);
          for (b = 0; b < nL; b++) dX[o2 + b] = dl[b];
        }
        // the step, projected into the limits, is capped as in a single fit (a factor e^3 for log-scaled parameters), so
        // that a poor start cannot fling parameters to 0 or infinity in one jump. The cap applies to the projected step:
        // a parameter held by its limit does not shorten the steps of all the others (of every dataset).
        var scl = 1, weak = [];
        for (a = 0; a < nX; a++) {
          if (!(Math.abs(dX[a]) < Infinity)) return false;
          var d = bounded ? Math.min(hi[a], Math.max(lo[a], X[a] + dX[a])) - X[a] : dX[a];
          var cap = isLog[a] ? 3 : 0.5 * Math.max(Math.abs(X[a]), 1);
          dX[a] = d;
          var w = diagOf(a) <= 1e-10 * maxd;
          weak.push(w);
          if (w) dX[a] = Math.max(-cap, Math.min(cap, d));
          else if (Math.abs(d) * scl > cap) scl = cap / Math.abs(d);
        }
        for (a = 0; a < nX; a++) Xn[a] = X[a] + (weak[a] ? dX[a] : scl * dX[a]);
        return true;
      }

      function onBound(k) {
        return bounded && (atBoundLo(X[k], lo[k], 1e-9) || atBoundHi(X[k], hi[k], 1e-9));
      }

      var f = total(X, R);
      if (!(f < Infinity)) throw new Error('the model gives non-finite values at the start values');
      var mu = -1, nu = 2, it, conv = 0, needJ = true, msg = 'iteration limit reached', hold = null;
      if (!Number.isInteger(job.maxIter) || job.maxIter < 1 || job.maxIter > 65535) throw new Error('Maximum iterations must be an integer from 1 to 65535');
      var Xn = new Float64Array(nX), dX = new Float64Array(nX), st = new Float64Array(nX), maxIter = job.maxIter, tol = job.tol > 0 ? job.tol : 1e-12;
      for (it = 0; it < maxIter; it++) {
        if (needJ) {
          blocks(false); needJ = false;
          if (mu < 0) mu = 1e-3;          // dimensionless: the damping is mu × the diagonal of JᵀJ
          hold = held();
          var gmax = 0, nFree = 0, maxd = 0;
          for (a = 0; a < nX; a++) if (!hold[a]) { nFree++; gmax = Math.max(gmax, Math.abs(grad(a))); maxd = Math.max(maxd, diagOf(a)); }
          if (!nFree) { msg = 'all fitted parameters are at their limits'; break; }
          if (f === 0 || (maxd > 0 ? gmax <= 1e-14 * Math.sqrt(maxd * f) : f <= 1e-16 * dataScale())) { msg = 'converged: zero gradient'; break; }
          if (!(maxd > 0)) { msg = Y.fit.NO_EFFECT; break; }
        }
        if (!step(mu, hold)) { mu *= nu; nu *= 2; if (mu > 1e30) { msg = 'singular system'; break; } continue; }
        for (a = 0; a < nX; a++) st[a] = Xn[a] - X[a];
        // predicted decrease with the undamped blocks
        var gs = 0, sAs = 0;
        for (a = 0; a < nS; a++) { gs += gS[a] * st[a]; for (c = 0; c < nS; c++) sAs += st[a] * A[a * nS + c] * st[c]; }
        for (i = 0; i < nd && nL; i++) {
          var off = nS + i * nL;
          for (b = 0; b < nL; b++) {
            gs += gL[i][b] * st[off + b];
            for (c = 0; c < nL; c++) sAs += st[off + b] * D[i][b * nL + c] * st[off + c];
            for (a = 0; a < nS; a++) sAs += 2 * st[a] * B[i][a * nL + b] * st[off + b];
          }
        }
        var pred = -(2 * gs + sAs), snorm = 0, xnorm = 0;
        for (a = 0; a < nX; a++) { snorm = Math.max(snorm, Math.abs(st[a])); xnorm = Math.max(xnorm, Math.abs(X[a])); }
        var fn = total(Xn, Rn);
        if (fn < f) {
          var rho = pred > 0 ? (f - fn) / pred : 0.5, rel = (f - fn) / f;
          X.set(Xn); var tmp = R; R = Rn; Rn = tmp; f = fn; needJ = true;
          mu *= Math.max(1 / 3, 1 - Math.pow(2 * rho - 1, 3)); nu = 2;
          if (rel < tol) { if (++conv >= 2) { msg = 'converged: χ² change below the tolerance'; it++; break; } } else conv = 0;
          if (snorm <= 1e-12 * (xnorm + 1e-12)) { msg = 'converged: steps below numerical resolution'; it++; break; }
        } else {
          mu *= nu; nu *= 2;
          if (mu > 1e25 || snorm <= 1e-15 * (xnorm + 1e-12)) { msg = 'converged: no step lowers χ² further'; break; }
        }
      }
      f = total(X, R);
      var centralReady = false;
      // a stop that looks like convergence is checked with one nearly undamped step (see Y.fit.stalled)
      if (/^converged/.test(msg) && f > 0 && f > 1e-16 * dataScale()) {
        blocks(true); centralReady = true;
        if (step(1e-9, held()) && total(Xn, Rn) < f * (1 - Math.max(1e-6, 100 * tol))) msg = Y.fit.STALL_MSG;
        f = total(X, R);
      }

      // statistics. As for a single fit (Y.fit), a parameter that ends on a limit gets no SE, but it stays in the
      // covariance when the data determine it, so the SE of the others include what is not known about it. It is left out
      // (held fixed) when it has no effect, or when the matrix cannot be inverted with it: for the local parameters of
      // one dataset when they depend on each other, for all parameters when the shared block is singular.
      // In a local block, columns that depend on the ones before them (parameters of one dataset that
      // the data cannot tell apart, or that have no effect) are left out as well: the column space is the same, so
      // the covariance of everything the data determine is unchanged, and only the parameters of that dependency get
      // no SE. The same for a shared parameter that depends on the other shared ones, or on them and local ones (R1 shared, R2 local, in series).
      var nPts = 0;
      probs.forEach(function (P) { nPts += 2 * P.n; });
      var dof = nPts - nX, chi2red = dof > 0 ? f / dof : NaN;
      // The errors are those of a single fit (Y.fit, sandwich), for all the parameters of all the datasets together: each variance is the larger of that of
      // s2 (JᵀJ)⁻¹ and that of the covariance in which the square of each residual stands for the variance of its own value. s2: reduced χ² of all the datasets,
      // or with measured standard deviations in every dataset max(1, reduced χ²); also for a value that the fit follows exactly (see Y.fit)
      var s2 = probs.every(function (P) { return P.sigma; }) ? Math.max(1, chi2red) : chi2red;
      var seS = new Float64Array(nS).fill(NaN), seL = probs.map(function () { return new Float64Array(nL).fill(NaN); });
      // wide: with the parameters on a limit that the data determine. False when a matrix cannot be inverted
      function errors(wide) {
        var A2 = Float64Array.from(A), B2 = B.map(function (v) { return Float64Array.from(v); }), D2 = D.map(function (v) { return Float64Array.from(v); });
        var offS = new Uint8Array(nS), offL = [], undL = [], top = 0;
        for (a = 0; a < nX; a++) top = Math.max(top, diagOf(a));
        function drop(k) { return onBound(k) && !(wide && diagOf(k) > 1e-10 * top); }
        for (a = 0; a < nS; a++) if (drop(a)) {                // shared parameter held: row and column removed
          offS[a] = 1;
          for (c = 0; c < nS; c++) { A2[a * nS + c] = 0; A2[c * nS + a] = 0; }
          A2[a * nS + a] = 1;
          for (i = 0; i < nd && nL; i++) for (b = 0; b < nL; b++) B2[i][a * nL + b] = 0;
        }
        for (i = 0; i < nd && nL; i++) {
          var mi = 2 * probs[i].n, first = nS + i * nL, offI, und, dMax, none = function (v) { return !v; };
          for (var pass = wide ? 0 : 1; pass < 2; pass++) {
            offI = new Uint8Array(nL); dMax = 0;                   // local parameters of dataset i left out
            for (b = 0; b < nL; b++) if (pass ? onBound(first + b) : drop(first + b)) offI[b] = 1;
            for (a = 0; a < nS; a++) if (!offS[a]) dMax = Math.max(dMax, dotCols(Js[i], mi, a, a));
            for (b = 0; b < nL; b++) if (!offI[b]) dMax = Math.max(dMax, D[i][b * nL + b]);
            und = LA.dependent(D[i], nL, offI, dMax);                  // marks dependent columns in offI as well
            if (und.every(none)) break;
          }
          undL.push(und); offL.push(offI);
          for (b = 0; b < nL; b++) if (offI[b]) {
            for (c = 0; c < nL; c++) { D2[i][b * nL + c] = 0; D2[i][c * nL + b] = 0; }
            D2[i][b * nL + b] = 1;
            for (a = 0; a < nS; a++) B2[i][a * nL + b] = 0;
          }
        }
        var Ssch = A2, Z = [], Dinv = [], sharedOK = true;
        for (i = 0; i < nd && nL; i++) {
          var Di = LA.invSPD(D2[i], nL);
          Dinv.push(Di);
          if (!Di) { Z.push(null); sharedOK = false; continue; }   // cannot happen once dependent columns are out
          var Zi = new Float64Array(nL * nS);                   // D^-1 B^T
          for (b = 0; b < nL; b++) for (a = 0; a < nS; a++) {
            var t5 = 0;
            for (c = 0; c < nL; c++) t5 += Di[b * nL + c] * B2[i][a * nL + c];
            Zi[b * nS + a] = t5;
          }
          Z.push(Zi);
          for (a = 0; a < nS; a++) for (c = 0; c < nS; c++) {
            var t6 = 0;
            for (b = 0; b < nL; b++) t6 += B2[i][a * nL + b] * Zi[b * nS + c];
            Ssch[a * nS + c] -= t6;
          }
        }
        if (!sharedOK) return false;
        var S0 = Float64Array.from(Ssch), gone = Uint8Array.from(offS), undS;
        // almost nothing of the column is left once the local parameters are taken out: it depends on them
        for (a = 0; a < nS; a++) if (!offS[a] && !(Ssch[a * nS + a] > 1e-10 * diagOf(a))) Ssch[a * nS + a] = 0;
        undS = LA.dependent(Ssch, nS, gone, 0);
        for (a = 0; a < nS; a++) if (gone[a]) { for (c = 0; c < nS; c++) { Ssch[a * nS + c] = 0; Ssch[c * nS + a] = 0; } Ssch[a * nS + a] = 1; }
        var Sinv = nS ? LA.invSPD(Ssch, nS) : new Float64Array(0);
        if (!Sinv) return false;
        for (a = 0; a < nS; a++) if (gone[a]) {
          Sinv[a * nS + a] = 0;
          if (offS[a]) continue;
          // the column a is the sum of w_c times the shared columns c and of the local columns b with these coefficients
          for (i = 0; i < nd && nL; i++) for (b = 0; b < nL; b++) {
            var part = Z[i][b * nS + a];
            for (c = 0; c < nS; c++) if (!gone[c]) {
              var wc = 0;
              for (var e = 0; e < nS; e++) if (!gone[e]) wc += Sinv[c * nS + e] * S0[e * nS + a];
              part -= wc * Z[i][b * nS + c];
            }
            if (Math.abs(part) * Math.sqrt(D2[i][b * nL + b]) > 1e-6 * Math.sqrt(diagOf(a))) undL[i][b] = 1;
          }
        }
        // The sum over the residuals of e² u uᵀ, with u = (JᵀJ)⁻¹ g and the gradient g of the residual: it has entries for the shared parameters (s) and for the
        // local ones of its own dataset (l) only. With Z = D⁻¹Bᵀ of that dataset, u is Sinv (s − Zᵀ l) for the shared parameters (uS), D⁻¹ l − Z uS for its own
        // local ones (uL), and −Z′ uS for the local ones of every other dataset (Z′: its Z). e = r / (1 − gᵀu). T: the sum of e² uS uSᵀ, Tset: that of each
        // dataset, vL: that of e² uL² of its own residuals. The parameters left out above have no entry: their rows of Sinv, of Z and of D⁻¹ are 0.
        var T = new Float64Array(nS * nS), Tset = [], vL = [], uS = new Float64Array(nS), wS = new Float64Array(nS), l = new Float64Array(nL), uL = new Float64Array(nL), row, t7;
        for (i = 0; i < nd; i++) {
          var mm = 2 * probs[i].n, Jd = Js[i], Rd = R[i], Ti = new Float64Array(nS * nS), vi = new Float64Array(nL);
          for (row = 0; row < mm; row++) {
            var lev = 0;
            for (b = 0; b < nL; b++) l[b] = offL[i][b] ? 0 : Jd[(nS + b) * mm + row];
            for (a = 0; a < nS; a++) { t7 = Jd[a * mm + row]; for (b = 0; b < nL; b++) t7 -= Z[i][b * nS + a] * l[b]; wS[a] = t7; }
            for (a = 0; a < nS; a++) { t7 = 0; for (c = 0; c < nS; c++) t7 += Sinv[a * nS + c] * wS[c]; uS[a] = t7; lev += t7 * Jd[a * mm + row]; }
            for (b = 0; b < nL; b++) {
              t7 = 0;
              for (c = 0; c < nL; c++) t7 += Dinv[i][b * nL + c] * l[c];
              for (a = 0; a < nS; a++) t7 -= Z[i][b * nS + a] * uS[a];
              uL[b] = t7; lev += t7 * l[b];
            }
            var left = 1 - lev, e2 = left > Y.fit.LEVERAGE ? Rd[row] * Rd[row] / (left * left) : s2;
            for (a = 0; a < nS; a++) for (c = 0; c <= a; c++) { t7 = e2 * uS[a] * uS[c]; T[a * nS + c] += t7; Ti[a * nS + c] += t7; }
            for (b = 0; b < nL; b++) vi[b] += e2 * uL[b] * uL[b];
          }
          for (a = 0; a < nS; a++) for (c = 0; c < a; c++) Ti[c * nS + a] = Ti[a * nS + c];
          Tset.push(Ti); vL.push(vi);
        }
        for (a = 0; a < nS; a++) for (c = 0; c < a; c++) T[c * nS + a] = T[a * nS + c];
        for (a = 0; a < nS; a++) if (!offS[a] && !undS[a]) seS[a] = Math.sqrt(Math.max(0, T[a * nS + a], s2 * Sinv[a * nS + a]));
        for (i = 0; i < nd && nL; i++) {
          for (b = 0; b < nL; b++) {
            if (offL[i][b] || undL[i][b]) continue;
            var vv = Dinv[i][b * nL + b], rv = vL[i][b];           // vv: of (JᵀJ)⁻¹; rv: its own residuals, then those of the other datasets
            for (a = 0; a < nS; a++) for (c = 0; c < nS; c++) {
              var zz = Z[i][b * nS + a] * Z[i][b * nS + c];
              vv += zz * Sinv[a * nS + c]; rv += zz * (T[a * nS + c] - Tset[i][a * nS + c]);
            }
            seL[i][b] = Math.sqrt(Math.max(0, rv, s2 * vv));
          }
        }
        return true;
      }
      if (dof > 0) {
        if (!centralReady) blocks(true);
        if (!errors(true)) errors(false);
      }

      var sets = probs.map(function (P, ii) {
        var r = R[ii], m = 2 * P.n, chi = 0, k, q;
        P.resid(xOf(ii, X), r);
        for (k = 0; k < m; k++) chi += r[k] * r[k];
        var r2 = Y.fit.r2Of(P);                             // P holds the model of this dataset at the solution
        var se = new Float64Array(np).fill(NaN), atBound = new Uint8Array(np);
        for (q = 0; q < nV; q++) {
          var jj = order[q], xv = xs[ii][q], sev = q < nS ? seS[q] : seL[ii][q - nS];
          var onB = bounded && (atBoundLo(xv, P.lo[q], 1e-9) || atBoundHi(xv, P.hi[q], 1e-9));
          if (onB) { atBound[jj] = 1; continue; }
          if (P.p[jj] !== 0) se[jj] = P.isLog[q] ? 100 * sev : 100 * sev * P.sc[q] / Math.abs(P.p[jj]);
        }
        var localDof = m - nL - nS / nd;
        return { id: job.sets[ii].id, p: Float64Array.from(P.p), se: se, atBound: atBound, chi2w: chi,
                 chi2red: localDof > 0 ? chi / localDof : NaN, r2: r2, n: P.n };
      });
      return { ok: true, sets: sets, chi2w: f, chi2red: chi2red, dof: dof, iter: it, msg: msg,
               nShared: nS, nLocal: nL, ms: Date.now() - t0 };
    } catch (e) {
      return { ok: false, msg: String((e && e.message) || e) };
    }
  }

  // ---------------------------------------------------------------- other starts (Thorough search)
  // A global fit can end in a wrong minimum as a single fit can, and it starts from more values that nobody looked at: those of every dataset. With Thorough
  // search (Fit options) the command (Y.cmd.globalFit) therefore fits the datasets one by one as a series first (as the mode Series does), and then makes the
  // global fit from several sets of start values, side by side in the workers: the values given, which is the fit without the search (first), and those of
  // others():
  //   the results of the series, and
  //   STARTS more: the results of the series with every fitted value of every dataset changed at random, by a factor of up to e^SPREAD (n, α and β by up
  //   to 0.05 SPREAD).
  // In all of these a shared parameter starts from the median of its values in the datasets, not from the value of the first one.
  // The fits of others() are candidates: they stop at a relative χ² step of COARSE (or at the tolerance of the fit, when that is larger). A candidate in a worse
  // valley otherwise crawls on to the iteration limit, with a χ² that hardly changes any more: with the tolerance of the fit (1e-12) the search of 1000 spectra
  // of 200 points (R(RQ)(RQ)GWs, 5 shared and 6 local parameters) took 762 s in 12 workers, against 27 s for the fit alone, and found nothing. At COARSE
  // the χ² of a candidate is within 0.1 % of the one it would end at, which is enough to tell a better minimum from a worse one.
  // best() keeps the result from the values given unless the χ² of another one is lower by more than BETTER times χ²red (Y.fit: the data are then more than a
  // hundred times as likely), and goes through the others in their order by the same rule. So the values do not jump between minima that are as good as each
  // other, a fit never gets worse, and the results of the series come before those from values changed at random. A candidate that took the place is then fitted
  // to the end with the tolerance of the fit (the job of toEnd), and ended() gives the result that stays. Equal parts of the circuit, such as the arcs
  // of R(RQ)(RQ), are put in the order that they have in the start values of the first dataset, in the same way in every dataset (arranged): the curves are
  // the same in any order. The random numbers are the same for a circuit: so is the result.
  // On 90 simulated series of 8 spectra (R(RQ)(RQ) with both n shared, R(RQ)(RQ)(RQ) with the three n shared, and with R1 alone shared; 0.5 % noise, the
  // start values taken from the data of each spectrum) the global fit from the values given missed the best minimum by more than 10 % in χ² 20 times, the
  // one from the results of the series once, and the search never: with candidates that stop at COARSE as with candidates fitted to the end. With a stop at
  // 1e-4, or after 300 iterations, it missed one. The search replaced the result of 31 of the 90. It takes 3 to 7 times as long as the one fit on one
  // thread (0.2 to 0.8 s here), and 2 to 5 times with the global fits side by side.
  // In Chromium with 12 workers, for series of the circuit of the demo (R(RQ)(RQ)GWs, 5 shared and 6 local parameters, 200 points; the fit alone in brackets):
  // 24 spectra 7.4 s (6.1 s, which stopped at the iteration limit with a χ² 32 times as large), 100 spectra 8.8 s (2.9 s, a χ² 2.1 times as large), 1000
  // spectra from good values 118 s (27.5 s, the same result). 1000 spectra from the values of the first one: 391 s (339 s), both at the iteration limit with
  // the same χ², 5 times that of the best minimum: the search does not find everything.
  var STARTS = 8, SPREAD = 1, COARSE = 1e-6;
  // The jobs of the other global fits. values[i]: the parameters of dataset i after the fits one by one, null for a dataset that got none (its own are used)
  function others(job, values) {
    var prog = Y.fit.getProg(job.cdc), np = prog.names.length, rng = Y.randomStream(2, prog.cdc), out = [];
    var base = job.sets.map(function (s, i) { return Float64Array.from(s.p, function (v, j) { return job.fit[j] && values[i] ? values[i][j] : v; }); });
    function inside(v, j) { return Math.min(job.hi[j], Math.max(job.lo[j], v)); }
    function made(ps) {
      for (var j = 0; j < np; j++) if (job.fit[j] && job.shared[j]) {
        var sorted = ps.map(function (p) { return p[j]; }).sort(function (a, b) { return a - b; });
        ps.forEach(function (p) { p[j] = sorted[sorted.length >> 1]; });
      }
      return Object.assign({}, job, { tol: Math.max(job.tol > 0 ? job.tol : 0, COARSE), sets: job.sets.map(function (s, i) { return Object.assign({}, s, { p: ps[i] }); }) });
    }
    out.push(made(base.map(function (p) { return Float64Array.from(p); })));
    for (var k = 0; k < STARTS; k++) out.push(made(base.map(function (p) {
      return Float64Array.from(p, function (v, j) {
        if (!job.fit[j]) return v;
        var u = 2 * rng() - 1;
        return inside(prog.params[j].scale === 'log' ? v * Math.exp(SPREAD * u) : v + 0.05 * SPREAD * u, j);
      });
    })));
    return out;
  }
  // The result res with equal parts of the circuit in the order of the start values of the first dataset (Y.fit.places), by the same exchange in every
  // dataset: its values, their errors and the marks of the limits. Equal are parts of the same elements with the same limits, fitted and shared alike, and
  // with the same values held fixed in every dataset.
  function arranged(job, res) {
    var s0 = job.sets[0], from = Y.fit.places({ cdc: job.cdc, f: s0.f, lo: job.lo, hi: job.hi, fit: job.fit, p: s0.p }, Y.fit.getProg(job.cdc), res.sets[0].p, function (j) {
      return job.fit[j] ? (job.shared[j] ? '~' : '') : '=' + job.sets.map(function (s) { return s.p[j]; }).join();
    }).from;
    if (from.every(function (k, j) { return k === j; })) return res;
    res.sets.forEach(function (r) { ['p', 'se', 'atBound'].forEach(function (key) { var was = r[key]; r[key] = was.map(function (_, j) { return was[from[j]]; }); }); });
    return res;
  }
  // what the search gave when the result top took the place of first, for the message of the fit (Y.fit.parts)
  function told(first, top) {
    var q = first.ok ? first.chi2w / top.chi2w : NaN;
    return 'found from other start values (those given led to ' + (!first.ok ? 'no result' : !(q < Infinity) ? 'a larger χ²' : q >= 2 ? 'a χ² ' + +q.toPrecision(3) + ' times as large' :
      'a χ² larger by ' + +(100 * (q - 1)).toPrecision(2) + ' %') + ')';
  }
  // first: the result of the job itself; list: those of the jobs of others(), in their order (a fit that gave none: null or ok false). Gives the result that
  // stays, with tried: what the search gave. It is first itself, or a candidate, which is still to be fitted to the end (toEnd, ended).
  function best(job, first, list) {
    var top = first;
    list.forEach(function (r) {
      if (r && r.ok && (!top.ok || top.chi2w - r.chi2w > (/^converged/.test(top.msg) ? Y.fit.BETTER * r.chi2red : 0))) top = r;
    });
    if (top === first) {
      if (first.ok) first.tried = 'no better fit from ' + list.length + ' other starts';
      return first;
    }
    top = arranged(job, top);
    top.tried = told(first, top);
    return top;
  }
  // The job that fits the candidate top to the end: from its values, with the tolerance of the fit
  function toEnd(job, top) {
    return Object.assign({}, job, { sets: job.sets.map(function (s, i) { return Object.assign({}, s, { p: Float64Array.from(top.sets[i].p) }); }) });
  }
  // The result that stays when the candidate top took the place of first: end, the result of the job of toEnd, with the iterations of both. A fit to the end
  // that gave no result, or a larger χ², leaves the candidate as it is. (Larger by more than rounding: a fit that had nothing left to gain ends at the χ² of
  // the candidate, but for the last digits.)
  function ended(job, first, top, end) {
    if (!end || !end.ok || !(end.chi2w <= top.chi2w * (1 + 1e-9))) return top;
    end.iter += top.iter;
    end = arranged(job, end);
    end.tried = told(first, end);
    return end;
  }

  Y.globalFit = { run: run, others: others, best: best, toEnd: toEnd, ended: ended, STARTS: STARTS, COARSE: COARSE };
});
