/* Run with:  node tests/run_review17_tests.js
 * Checks for review 17: standard errors that are not too small when the weights of the fit are not those of the noise (single and global fits, C and the peak
 * frequency of an R‖Q), R∞ of a DRT of Zi alone, the default and the warning of smoothing, the two meanings of Aw in the manual, the correlated pairs and the errors of
 * an arc after a change of the limits, and one rule for an error of 100 %. */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const root = path.join(__dirname, '..');
const run = f => vm.runInThisContext(fs.readFileSync(path.join(root, f), 'utf8'), { filename: f });
['js/core/namespace.js', 'js/core/units.js', 'js/core/elements.js', 'js/core/circuit.js', 'js/core/linalg.js', 'js/core/fit.js',
 'js/core/globalfit.js', 'js/core/dataops.js', 'js/core/drt.js', 'js/core/kk.js', 'js/core/modelrank.js', 'js/io/readers.js', 'js/io/writers.js', 'js/state.js'].forEach(run);
const Y = globalThis.Y;
let passed = 0, failed = 0;
const waiting = [];
function test(name, fn) {
  seed = 7;
  const end = e => { if (e) { failed++; console.log('FAIL ' + name + '\n  ' + (e && e.stack || e).toString().slice(0, 1200)); } else { passed++; console.log('ok ' + name); } };
  try { const r = fn(); if (r && r.then) waiting.push(r.then(() => end(), end)); else end(); } catch (e) { end(e); }
}
const arr = Array.from, grid = (a, b, n) => arr({ length: n }, (_, k) => 10 ** (Math.log10(a) + (Math.log10(b) - Math.log10(a)) * k / (n - 1)));
let seed; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return (seed + .5) / 4294967296; }, gauss = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());
const prog = cdc => Y.fit.getProg(cdc), Z = (cdc, v, f) => Y.circuit.impedance(prog(cdc), Float64Array.from(f), Float64Array.from(v));
const mean = a => a.reduce((s, v) => s + v, 0) / a.length, sd = a => { const m = mean(a); return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1)); };
const median = a => { const s = arr(a).sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
// the limits of the elements, and every parameter fitted
function limits(cdc) {
  const pr = prog(cdc), lo = new Float64Array(pr.names.length), hi = new Float64Array(pr.names.length);
  pr.params.forEach((pp, j) => { const d = Y.paramDefault(pp.kind, pp.pi); lo[j] = d.min; hi[j] = d.max; });
  return { lo, hi, fit: new Uint8Array(pr.names.length).fill(1) };
}
// a spectrum with noise: sigma(|Z|, k) is the standard deviation of Zr and of Zi at point k
function noisy(cdc, v, f, sigma) {
  const z = Z(cdc, v, f), s = f.map((_, k) => sigma(Math.hypot(z.re[k], z.im[k]), k));
  return { name: 'a', f: Float64Array.from(f), zr: Float64Array.from(f, (_, k) => z.re[k] + s[k] * gauss()), zi: Float64Array.from(f, (_, k) => z.im[k] + s[k] * gauss()),
           sr: Float64Array.from(s), si: Float64Array.from(s), mask: new Uint8Array(f.length) };
}
const jobOf = (cdc, d, p, o) => Object.assign({ id: 1, cdc, f: d.f, zr: d.zr, zi: d.zi, p: Float64Array.from(p), method: 'TRDL', weight: 'mod2', maxIter: 500, tol: 1e-12 }, limits(cdc), o || {});

// The covariance of the fitted parameters of a job at the values p, computed here with nothing of Y.fit but the model: per relative change of each parameter
// (ln p; n as it is), from central differences of the weighted residuals. All in %: { own: from M Jᵀ diag(e²) J M with M = (JᵀJ)⁻¹ and e = r / (1 − h),
// classical: from χ²red M, m: from M alone, se: the error that the program is to give, from the larger of the variance of own and that of classical
// (with measured σ: of χ²red M with a χ²red of 1 at least) }
function direct(job, p) {
  const pr = prog(job.cdc), n = job.f.length, np = pr.names.length, lin = pr.params.map(pp => pp.scale !== 'log');
  const w = job.sr ? [arr(job.sr, s => 1 / s), arr(job.si, s => 1 / s)] : (() => { const q = arr(job.f, (_, k) => { const a = Math.hypot(job.zr[k], job.zi[k]); return job.weight === 'mod2' ? 1 / a : job.weight === 'mod' ? 1 / Math.sqrt(a) : 1; }); return [q, q]; })();
  const res = v => { const z = Y.circuit.impedance(pr, job.f, Float64Array.from(v)), out = []; for (let k = 0; k < n; k++) out.push(w[0][k] * (z.re[k] - job.zr[k]), w[1][k] * (z.im[k] - job.zi[k])); return out; };
  const r = res(p), m = r.length, h = 1e-6;
  const J = arr(p, (v, j) => { const up = arr(p), dn = arr(p); if (lin[j]) { up[j] = v + h; dn[j] = v - h; } else { up[j] = v * Math.exp(h); dn[j] = v * Math.exp(-h); } const a = res(up), b = res(dn); return a.map((q, i) => (q - b[i]) / (2 * h)); });
  const G = new Float64Array(np * np); for (let a = 0; a < np; a++) for (let b = 0; b < np; b++) G[a * np + b] = J[a].reduce((s, q, i) => s + q * J[b][i], 0);
  const M = Y.linalg.invSPD(G, np), V = new Float64Array(np), chi = r.reduce((s, q) => s + q * q, 0), s2 = chi / (m - np);
  for (let i = 0; i < m; i++) {
    const g = J.map(c => c[i]), u = g.map((_, a) => g.reduce((s, q, b) => s + M[a * np + b] * q, 0)), lev = g.reduce((s, q, a) => s + q * u[a], 0), e = r[i] / (1 - lev);
    u.forEach((q, a) => { V[a] += e * e * q * q; });
  }
  const pct = (v, j) => 100 * Math.sqrt(v) / (lin[j] ? Math.abs(p[j]) : 1), scale = job.sr ? Math.max(1, s2) : s2;
  return { se: arr(V, (v, j) => pct(Math.max(v, scale * M[j * np + j]), j)), own: arr(V, pct), classical: arr(V, (_, j) => pct(s2 * M[j * np + j], j)), m: arr(V, (_, j) => pct(M[j * np + j], j)), chi2red: s2 };
}

// ---------------------------------------------------------------- standard errors
const TWO = 'R1(R2Q1)(R3Q2)', pTwo = [10, 100, 1e-6, 0.9, 500, 1e-4, 0.8], fTwo = grid(1e6, 0.1, 60);
// many fits of spectra with the same true values: the mean SE over the scatter of the values for each parameter, with the SE of the program (now), with
// χ²red (JᵀJ)⁻¹ alone (old) and with the covariance of the residuals alone (own)
function repeated(count, sigma, o) {
  const np = pTwo.length, vals = pTwo.map(() => []), ses = pTwo.map(() => []), old = pTwo.map(() => []), own = pTwo.map(() => []), arcsC = [], arcsSe = []; let inside = 0;
  for (let t = 0; t < count; t++) {
    const d = noisy(TWO, pTwo, fTwo, sigma), job = jobOf(TWO, d, pTwo, o), r = Y.fit.run(job);
    assert(r.ok && /^converged/.test(r.msg), r.msg);
    const c = direct(job, r.p), a = Y.fit.arcs(Object.assign({}, job, { p: r.p }), true)[1];
    for (let j = 0; j < np; j++) {
      vals[j].push(r.p[j]); ses[j].push(r.se[j]); old[j].push(c.classical[j]); own[j].push(c.own[j]);
      if (100 * Math.abs(j === 3 || j === 6 ? (r.p[j] - pTwo[j]) / r.p[j] : Math.log(r.p[j] / pTwo[j])) <= 1.96 * r.se[j]) inside++;
    }
    arcsC.push(a.C); arcsSe.push(a.seC);
  }
  const scatter = vals.map(v => 100 * sd(v) / Math.abs(mean(v)));
  const over = list => list.map((s, j) => mean(s) / scatter[j]);
  return { now: over(ses), old: over(old), own: over(own), cover: inside / (count * np), arc: mean(arcsSe) / (100 * sd(arcsC) / mean(arcsC)) };
}
const show = a => a.map(v => v.toFixed(2)).join(' ');
test('no standard error is below the scatter of repeated fits when the weights do not follow the noise: constant noise and the weight 1/|Z|²', () => {
  const q = repeated(150, () => 0.5);
  // χ²red (JᵀJ)⁻¹ alone: too small for the parameter seen where |Z| is small, too large for those of the large arc
  assert(Math.min(...q.old) < 0.6 && Math.max(...q.old) > 3, 'χ²red (JᵀJ)⁻¹ / scatter: ' + show(q.old));
  // the covariance from the residual of each value is right for all of them
  assert(q.own.every(v => v > 0.75 && v < 1.3), 'M Jᵀ diag(e²) J M / scatter: ' + show(q.own));
  // the error of each parameter is the larger of the two: none is too small, and those that were too large stay as they were
  q.now.forEach((v, j) => assert(v > 0.8 && v > 0.99999 * Math.max(q.old[j], q.own[j]) && v < 1.1 * Math.max(q.old[j], q.own[j]), 'SE / scatter: ' + show(q.now)));
  assert(q.cover > 0.94, 'within ±1.96 SE: ' + q.cover);
  assert(q.arc > 0.8, 'C of R3‖Q2: SE / scatter ' + q.arc);
});
test('the same with the weight 1 and a noise that grows with |Z|; when the weights do follow the noise the two errors agree', () => {
  const unit = repeated(120, a => 0.01 * a, { weight: 'unit' });
  assert(Math.min(...unit.old) < 0.8 && Math.max(...unit.old) > 4, 'weight 1, χ²red (JᵀJ)⁻¹ / scatter: ' + show(unit.old));
  assert(unit.own.every(v => v > 0.8 && v < 1.3), 'weight 1, M Jᵀ diag(e²) J M / scatter: ' + show(unit.own));
  unit.now.forEach((v, j) => assert(v > 0.85 && v > 0.99999 * Math.max(unit.old[j], unit.own[j]), 'weight 1, SE / scatter: ' + show(unit.now)));
  const right = repeated(120, a => 0.01 * a);
  assert(right.old.every(v => v > 0.75 && v < 1.3) && right.own.every(v => v > 0.75 && v < 1.3), 'weights right: ' + show(right.old) + ', ' + show(right.own));
  assert(right.now.every(v => v > 0.85 && v < 1.35), 'weights right, SE / scatter: ' + show(right.now));
  assert(right.cover > 0.92 && unit.cover > 0.94, right.cover + ' ' + unit.cover);
});
test('the standard errors are the larger of those of χ²red (JᵀJ)⁻¹ and of M Jᵀ diag(e²) J M with e = r / (1 − h), computed here without Y.fit', () => {
  let residuals = 0, chi = 0;
  [['mod2', () => 0.5], ['mod', a => 0.01 * a], ['unit', a => 0.01 * a]].forEach(([weight, sigma]) => ['TRDL', 'LMB', 'LM', 'NM'].forEach(method => {
    seed = 11; const d = noisy(TWO, pTwo, fTwo, sigma), job = jobOf(TWO, d, pTwo, { weight, method, maxIter: 5000 }), r = Y.fit.run(job), c = direct(job, r.p);
    assert(r.ok, r.msg);
    r.se.forEach((v, j) => { assert(Math.abs(v / c.se[j] - 1) < 1e-6, weight + ' ' + method + ' ' + prog(TWO).names[j] + ': ' + v + ' against ' + c.se[j]); if (c.own[j] > c.classical[j]) residuals++; else chi++; });
  }));
  assert(residuals >= 12 && chi >= 12, 'errors of both kinds in these fits: ' + residuals + ' and ' + chi);
});
test('with measured σ no error is below the one that the σ give, and a fit worse than they allow widens the errors', () => {
  seed = 5; const d = noisy(TWO, pTwo, fTwo, a => 0.01 * a);
  // σ three times too large: χ²red about 1/9, and the errors are those of the σ, (JᵀJ)⁻¹ alone
  const wide = Object.assign({}, d, { sr: d.sr.map(s => 3 * s), si: d.si.map(s => 3 * s) }), jw = jobOf(TWO, wide, pTwo, { sr: wide.sr, si: wide.si }), rw = Y.fit.run(jw), cw = direct(jw, rw.p);
  assert(rw.chi2red < 0.2, 'χ²red ' + rw.chi2red); rw.se.forEach((v, j) => assert(Math.abs(v / cw.m[j] - 1) < 1e-6 && cw.own[j] < cw.m[j], j + ': ' + v + ' ' + cw.m[j] + ' ' + cw.own[j]));
  // σ three times too small: χ²red about 9, and the errors are those of a fit without σ: the larger of χ²red (JᵀJ)⁻¹ and of the residuals
  const tight = Object.assign({}, d, { sr: d.sr.map(s => s / 3), si: d.si.map(s => s / 3) }), jt = jobOf(TWO, tight, pTwo, { sr: tight.sr, si: tight.si }), rt = Y.fit.run(jt), ct = direct(jt, rt.p);
  assert(rt.chi2red > 5, 'χ²red ' + rt.chi2red); rt.se.forEach((v, j) => assert(Math.abs(v / ct.se[j] - 1) < 1e-6 && v > 2 * ct.m[j], j + ': ' + v + ' ' + ct.se[j] + ' ' + ct.m[j]));
  // then the errors do not depend on the size of the σ: five times too small gives the same ones
  const five = Object.assign({}, d, { sr: d.sr.map(s => s / 5), si: d.si.map(s => s / 5) }), r5 = Y.fit.run(jobOf(TWO, five, pTwo, { sr: five.sr, si: five.si }));
  rt.se.forEach((v, j) => assert(Math.abs(v / r5.se[j] - 1) < 1e-6, 'σ / 5 against σ / 3: ' + j + ' ' + v + ' ' + r5.se[j]));
});
test('a global fit: the larger of the two variances, over all the parameters of all the datasets; with every parameter shared the errors of a single fit of all the points', () => {
  seed = 3; const sets = [1, 1.3, 1.6].map((k, i) => { const p = pTwo.slice(); p[1] *= k; p[4] /= k; const d = noisy(TWO, p, fTwo.filter((_, q) => q % 2 === 0), () => 0.3); return { id: i, p: Float64Array.from(pTwo), f: d.f, zr: d.zr, zi: d.zi }; });
  const L = limits(TWO), np = pTwo.length, job = shared => ({ cdc: TWO, sets, fit: L.fit, shared: Uint8Array.from(prog(TWO).names, n => shared(n) ? 1 : 0), lo: L.lo, hi: L.hi, weight: 'mod2', method: 'LMB', maxIter: 3000, tol: 1e-14 });
  const loc = Y.globalFit.run(job(() => false)); assert(loc.ok, loc.msg);
  // every parameter local: the residuals of a dataset give what they give in its single fit, and (JᵀJ)⁻¹ is that of the single fit with the χ²red of all the datasets
  let fromOwn = 0;
  loc.sets.forEach((s, i) => { const c = direct(jobOf(TWO, sets[i], s.p), s.p); for (let j = 0; j < np; j++) { const want = Math.sqrt(Math.max(c.own[j] ** 2, loc.chi2red * c.m[j] ** 2)); if (c.own[j] ** 2 > loc.chi2red * c.m[j] ** 2) fromOwn++; assert(Math.abs(s.se[j] / want - 1) < 1e-5, 'local ' + i + ' ' + j + ': ' + s.se[j] + ' ' + want); } });
  assert(fromOwn >= 3 && fromOwn <= 3 * np - 3, 'errors of both kinds: ' + fromOwn);
  const all = Y.globalFit.run(job(() => true)), cat = key => Float64Array.from([].concat(...sets.map(s => arr(s[key])))); assert(all.ok, all.msg);
  const merged = Y.fit.run(jobOf(TWO, { f: cat('f'), zr: cat('zr'), zi: cat('zi') }, all.sets[0].p, { method: 'LMB', tol: 1e-14 }));
  for (let j = 0; j < np; j++) assert(Math.abs(all.sets[0].se[j] / merged.se[j] - 1) < 1e-5, 'shared ' + j + ': ' + all.sets[0].se[j] + ' ' + merged.se[j]);
  // some shared, some local: against the covariance of all the variables in one matrix (n1 and n2 once, the five others for each dataset)
  const mix = Y.globalFit.run(job(n => /_n$/.test(n))); assert(mix.ok, mix.msg);
  const P0 = [mix.sets[0].p[3], mix.sets[0].p[6]].concat(...mix.sets.map(s => [0, 1, 2, 4, 5].map(j => s.p[j]))), lin = P0.map((_, a) => a < 2);
  const full = (v, i) => [v[2 + 5 * i], v[3 + 5 * i], v[4 + 5 * i], v[0], v[5 + 5 * i], v[6 + 5 * i], v[1]];
  const res = v => [].concat(...sets.map((s, i) => { const z = Z(TWO, full(v, i), s.f), out = []; s.f.forEach((_, k) => { const a = Math.hypot(s.zr[k], s.zi[k]); out.push((z.re[k] - s.zr[k]) / a, (z.im[k] - s.zi[k]) / a); }); return out; }));
  const r = res(P0), nx = P0.length, h = 1e-6;
  const J = P0.map((v, j) => { const up = P0.slice(), dn = P0.slice(); if (lin[j]) { up[j] = v + h; dn[j] = v - h; } else { up[j] = v * Math.exp(h); dn[j] = v * Math.exp(-h); } const a = res(up), b = res(dn); return a.map((q, i) => (q - b[i]) / (2 * h)); });
  const G = new Float64Array(nx * nx); for (let a = 0; a < nx; a++) for (let b = 0; b < nx; b++) G[a * nx + b] = J[a].reduce((s, q, i) => s + q * J[b][i], 0);
  const M = Y.linalg.invSPD(G, nx), V = new Float64Array(nx), s2 = r.reduce((s, q) => s + q * q, 0) / (r.length - nx);
  r.forEach((ri, i) => { const g = J.map(c => c[i]), u = g.map((_, a) => g.reduce((s, q, b) => s + M[a * nx + b] * q, 0)), lev = g.reduce((s, q, a) => s + q * u[a], 0), e = ri / (1 - lev); u.forEach((q, a) => { V[a] += e * e * q * q; }); });
  const want = a => 100 * Math.sqrt(Math.max(V[a], s2 * M[a * nx + a])) / (lin[a] ? Math.abs(P0[a]) : 1);
  assert(Math.abs(mix.chi2red / s2 - 1) < 1e-6 && V.some((v, a) => v > s2 * M[a * nx + a]) && V.some((v, a) => v < s2 * M[a * nx + a]), 'χ²red ' + mix.chi2red + ' ' + s2);
  mix.sets.forEach((s, i) => { [[3, 0], [6, 1]].concat([0, 1, 2, 4, 5].map((j, q) => [j, 2 + 5 * i + q])).forEach(([j, a]) => assert(Math.abs(s.se[j] / want(a) - 1) < 1e-5, 'mixed, dataset ' + i + ', parameter ' + j + ': ' + s.se[j] + ' ' + want(a))); });
});
test('a parameter that one value alone gives: the residuals tell nothing of its noise, and it keeps the error of χ²red (JᵀJ)⁻¹', () => {
  // a resistance from six values of Zr, one of them with a σ ten thousand times smaller: the fit follows that value (its leverage is 1 − 5·10⁻⁸), so its residual is
  // next to nothing whatever its true error was. Divided by 1 − h it would be the distance of that value from the mean of the others, here 1 Ω: an error of 10 %
  assert(Y.fit.LEVERAGE > 1e-6 && Y.fit.LEVERAGE < 0.01);
  const f = [1e5, 1e4, 1e3, 100, 10, 1], zr = [10, 11.2, 10.9, 11.1, 10.8, 11], s0 = 1e-4;
  const job = { id: 1, cdc: 'R1', f: Float64Array.from(f), zr: Float64Array.from(zr), zi: new Float64Array(6), sr: Float64Array.from(f, (_, k) => k ? 1 : s0), si: new Float64Array(6).fill(1), p: Float64Array.from([10.5]),
                fit: Uint8Array.from([1]), lo: Float64Array.from([1e-7]), hi: Float64Array.from([1e10]), method: 'TRDL', weight: 'mod2', maxIter: 300, tol: 1e-14 }, res = Y.fit.run(job);
  assert(res.ok && Math.abs(res.p[0] - 10) < 1e-6, res.msg + ' ' + res.p[0]);
  // the error that the σ give, s0, widened by χ²red as far as it is above 1
  const want = 100 * s0 * Math.sqrt(Math.max(1, res.chi2red)) / res.p[0];
  assert(Math.abs(res.se[0] / want - 1) < 1e-3, 'SE ' + res.se[0] + ' %, wanted ' + want + ' %');
});

// ---------------------------------------------------------------- DRT
test('the DRT of Zi alone finds a small R∞ beside a large arc: the mean of what remains of Zr, each point by 1/|Z|²', () => {
  const f = grid(1e6, 0.01, 81);
  [['R1(R2Q1)', [10, 1e5, 1e-6, 0.9], 0.3, 0.15], ['R1(R2Q1)(R3Q2)', [0.5, 100, 1e-5, 0.9, 5000, 1e-3, 0.85], 0.3, 0.15], ['R1(R2C1)(R3C2)', [1, 100, 1e-5, 2000, 1e-3], 1, 0.15]].forEach(([cdc, p, noise, tol]) => {
    const im = [], both = [], err = [];
    for (let s = 0; s < 6; s++) {
      const d = noisy(cdc, p, f, a => noise / 100 * a), o = { method: 'tikhonov', source: 'im' }; o.lambda = Y.drt.suggest(d, o);
      const r = Y.drt.compute(d, o), b = Y.drt.compute(d, { method: 'tikhonov', source: 'both', lambda: o.lambda });
      im.push(r.rinf); both.push(b.rinf); err.push(r.err); assert(!r.poor, cdc + ': misfit ' + r.err);
      // the least squares of the rows of Zr, each divided by |Z|: no other R∞ lowers their sum
      const sum = x => arr(r.f).reduce((t, _, k) => t + (r.zr[k] - r.rinf + x - r.zrExp[k]) ** 2 / (r.zrExp[k] ** 2 + r.ziExp[k] ** 2), 0);
      assert(sum(r.rinf) <= sum(r.rinf * 1.001) && sum(r.rinf) <= sum(r.rinf * 0.999), cdc + ': not the least squares');
    }
    assert(Math.abs(median(im) / p[0] - 1) < tol, cdc + ': R∞ ' + median(im) + ' for ' + p[0]); assert(Math.abs(median(im) / median(both) - 1) < tol, cdc + ': ' + median(im) + ' against ' + median(both) + ' with Zr and Zi');
    assert(median(err) < 0.02, cdc + ': misfit ' + median(err));
  });
});

// ---------------------------------------------------------------- smoothing
test('smoothing tells how far it moved the points; with 2 points on each side less than their noise, with a wide window much more', () => {
  const v = [10, 100, 1e-5, .9, 200, 1e-3, .85], c = 'R1(R2Q1)(R3Q2)', f = grid(1e5, .1, 61);
  // points on a polynomial are not moved
  const pol = { f: Float64Array.from(f), zr: Float64Array.from(f, x => 50 + Math.log(x) ** 2), zi: Float64Array.from(f, x => -20 - Math.log(x)), mask: new Uint8Array(61) };
  assert(Y.dataops.smooth(pol, 4, 2).shift < 1e-9);
  // 10 points per decade: the noise of 0.3 % is partly taken away by 2 points on each side, and the curve is flattened by 10 on each side
  const shifts = side => arr({ length: 12 }, () => { const d = noisy(c, v, f, a => 0.003 * a), s = Y.dataops.smooth(d, side, 2), z = Z(c, v, f);
    const dist = q => Math.sqrt(mean(arr(f, (_, k) => ((q.zr[k] - z.re[k]) ** 2 + (q.zi[k] - z.im[k]) ** 2) / (z.re[k] ** 2 + z.im[k] ** 2))));
    return { shift: s.shift / Y.dataops.noise(d.f, d.zr, d.zi), gain: dist(s) / dist(d) }; });
  const two = shifts(2), ten = shifts(10);
  assert(two.every(q => q.shift < 1.2 && q.gain < 0.95), 'two: ' + two.map(q => q.shift.toFixed(2) + '/' + q.gain.toFixed(2)).join(' '));
  assert(ten.every(q => q.shift > 3 && q.gain > 2), 'ten: ' + ten.map(q => q.shift.toFixed(2) + '/' + q.gain.toFixed(2)).join(' '));
  // the order of the points stays, and shift is a number for a sweep from low to high frequency too
  const up = noisy(c, v, f.slice().reverse(), a => 0.003 * a), s = Y.dataops.smooth(up, 2, 2); assert(s.f[0] < s.f[1] && s.shift > 0 && s.shift < 0.01);
});

// ---------------------------------------------------------------- elements
test('Aw of W is that of Wo and Ws divided by √2, as the manual says', () => {
  const f = grid(1e5, 1e3, 7), w = Z('W1', [100], f);
  [['Wo1', 'coth'], ['Ws1', 'tanh']].forEach(([el]) => { const z = Z(el, [100 * Math.SQRT2, 30], f); f.forEach((_, k) => assert(Math.abs(z.re[k] / w.re[k] - 1) < 1e-9 && Math.abs(z.im[k] / w.im[k] - 1) < 1e-9, el)); });
  // at low frequency: Wo a capacitor C = B / Aw, Ws a resistance Aw B
  const lowf = [1e-6], wo = Z('Wo1', [100, 2], lowf), ws = Z('Ws1', [100, 2], lowf), om = 2 * Math.PI * 1e-6;
  assert(Math.abs(wo.im[0] / (-1 / (om * 2 / 100)) - 1) < 1e-6 && Math.abs(ws.re[0] / 200 - 1) < 1e-6);
  const help = fs.readFileSync(path.join(root, 'help.html'), 'utf8'), readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  assert(/Aw of W is not Aw of Wo and Ws[\s\S]{0,400}divided by √2[\s\S]{0,400}C = B\/Aw[\s\S]{0,100}Aw·B/.test(help), 'help.html, Elements'); assert(/divided by √2/.test(readme));
});

// ---------------------------------------------------------------- the rule of 100 %
test('an error of exactly 100 % is not above 100 %: not named by the fit, not marked in the Parameters panel', () => {
  const names = ['R1', 'R2'], note = se => Y.fit.noted('converged: x', names, [1, 1], se, [0, 0]);
  assert.equal(note([100, 5]), 'converged: x'); assert.equal(note([100.0001, 5]), 'converged: x; not determined by the data: R1'); assert.equal(note([NaN, 5]), 'converged: x; not determined by the data: R1');
  // the panel: no comparison that takes 100 itself for too large
  const panel = fs.readFileSync(path.join(root, 'js/ui/params_panel.js'), 'utf8');
  assert(!/>=\s*100\b/.test(panel) && (panel.match(/>\s*100 \?/g) || []).length >= 5, 'js/ui/params_panel.js compares with > 100');
});

// ---------------------------------------------------------------- the page: commands and the state, with a page that has only the menus
const menus = {}, said = []; let items = [], answer = null, asked = null;
globalThis.document = { getElementById: () => null, querySelector: () => null,
  querySelectorAll: q => q !== '[data-menu]' ? [] : ['file', 'data', 'analysis'].map(name => ({ getAttribute: () => name, addEventListener: (type, open) => { menus[name] = open; } })) };
globalThis.requestAnimationFrame = () => 0; globalThis.performance = globalThis.performance || { now: () => 0 };
Y.ui = { guard: f => f, fault() {}, esc: String, able() {}, progress() {}, offerUndo() {}, offer() {}, status() {}, log() {}, parseNum: Number,
         sentence: t => { t = t.charAt(0).toUpperCase() + t.slice(1); return /[.!?…]$/.test(t) ? t : t + '.'; },
         toast: (text, kind) => { said.push([text, kind]); }, menu: (at, list) => { items = list; },
         prompt: async (title, fields, ok, intro) => { asked = { title, fields, ok, intro }; return answer; } };
Y.plots = { fmtF: f => f + ' Hz', refresh() {}, reframe() {}, viewFor: () => null, hasPlot: () => true, plotted: () => Y.state.selected() };
Y.app = { fitMode: () => 'single', side: () => 'datasets', showSide() {}, tab: () => 'nyq', showTab() {} }; Y.modelEditor = { takeTyped: () => true }; Y.modelSearch = { why: () => '' }; Y.recovery = { why: () => '' };
['js/history.js', 'js/ui/commands.js'].forEach(run); Y.cmd.init();
const S = Y.state.S, last = () => said[said.length - 1];
const load = raws => { Y.state.clearAll(); const l = Y.state.addDatasets(raws); Y.state.selectIds(l.map(d => d.id)); said.length = 0; return l; };
const raw = (name, d) => ({ name, f: arr(d.f), zr: arr(d.zr), zi: arr(d.zi) });
const menu = async (which, start) => { menus[which](); const it = items.find(x => x.label && x.label.startsWith(start)); assert(it, 'no menu item ' + start); await it.act(); };

test('Smooth: 2 points on each side and degree 2 when nothing is given, in the dialog and on the command line; the dialog tells the points per decade', async () => {
  const c = 'R1(R2Q1)(R3Q2)', v = [10, 100, 1e-5, .9, 200, 1e-3, .85]; seed = 4;
  const d = noisy(c, v, grid(1e5, .1, 61), a => 0.003 * a), want = Y.dataops.smooth(d, 2, 2);
  load([raw('a', d)]); Y.cmd.runCommand('smooth');
  assert.deepEqual(S.datasets.map(x => x.name), ['sm_a', 'a']); assert.deepEqual(arr(S.datasets[0].zr), arr(want.zr)); assert.deepEqual(last(), ['Savitzky–Golay smoothing: 1 new dataset named sm_….', 'ok']);
  load([raw('a', d)]); Y.cmd.runCommand('smooth>>3'); assert.deepEqual(arr(S.datasets[0].zr), arr(Y.dataops.smooth(d, 3, 2).zr));
  // the dialog: the same defaults, and the density of the selected data
  load([raw('a', d), raw('b', noisy(c, v, grid(1e5, .1, 31), a => 0.003 * a))]); answer = null; await menu('data', 'Smooth');
  assert.deepEqual(asked.fields.map(q => [q.key, q.value]), [['side', 2], ['deg', 2]]); assert(/the selected data have about 5 to 10\)/.test(asked.intro) && /2s\/p decades/.test(asked.intro), asked.intro);
  load([raw('a', d)]); await menu('data', 'Smooth'); assert(/the selected data have about 10\)/.test(asked.intro), asked.intro); assert.equal(S.datasets.length, 1, 'cancelled: nothing made');
  answer = { side: 2, deg: 2 }; await menu('data', 'Smooth'); assert.deepEqual(arr(S.datasets[0].zr), arr(want.zr)); answer = null;
  const help = fs.readFileSync(path.join(root, 'help.html'), 'utf8'), readme = fs.readFileSync(path.join(root, 'README.md'), 'utf8');
  [help, readme].forEach(t => assert(/degree d \(2 and 2 when left out\)/.test(t) && !/5 and 2 when left out/.test(t)));
});
test('Smooth says so when the points were moved by more than their noise: the window is too wide for these data', () => {
  const c = 'R1(R2Q1)(R3Q2)', v = [10, 100, 1e-5, .9, 200, 1e-3, .85]; seed = 6;
  const clean = noisy(c, v, grid(1e5, .1, 61), a => 0.001 * a), rough = noisy(c, v, grid(1e5, .1, 61), a => 0.03 * a), sparse = noisy(c, v, grid(1e5, .1, 19), a => 0.001 * a);
  // 5 points on each side, a whole decade: too wide for a noise of 0.1 %, of use for a noise of 3 %
  load([raw('clean', clean)]); Y.cmd.runCommand('smooth>>5&2'); assert.equal(last()[1], 'warn');
  assert.match(last()[0], /^Savitzky–Golay smoothing: 1 new dataset named sm_…\. The smoothed curve of clean lies [\d.]+ % \(rms\) from its points, whose noise is about 0\.\d+ %: the window is too wide for these data and flattens the curve\. Take fewer points on each side, or a higher degree\.$/);
  assert.equal(S.datasets.length, 2, 'the dataset is made all the same');
  load([raw('rough', rough)]); Y.cmd.runCommand('smooth>>5&2'); assert.deepEqual(last(), ['Savitzky–Golay smoothing: 1 new dataset named sm_….', 'ok']);
  // the default on these data, and on noisy ones: nothing to say; on 3 points per decade it is too wide as well
  [clean, rough].forEach(d => { load([raw('d', d)]); Y.cmd.runCommand('smooth'); assert.equal(last()[1], 'ok', last()[0]); });
  load([raw('sparse', sparse)]); Y.cmd.runCommand('smooth'); assert.equal(last()[1], 'warn', last()[0]);
  // several datasets: named together, with the largest distance; a dataset that cannot be smoothed is still named after it
  load([raw('c1', clean), raw('r1', rough), raw('c2', sparse), { name: 'few', f: [10, 1], zr: [1, 2], zi: [-1, -1] }]); Y.cmd.runCommand('smooth>>5&2');
  assert.match(last()[0], /: 3 new datasets named sm_…\. The smoothed curves of c1, c2 lie up to [\d.]+ % \(rms\) from their points, more than 1\.5 times the noise of these: the window is too wide for these data and flattens the curves\. Take fewer points on each side, or a higher degree\. Not made for few: smoothing needs at least 3 points\.$/);
});
test('the correlated pairs and the errors of an arc go with the fit, also when a limit was changed after it', () => {
  const c = 'R1(R2Q1)(R3Q2)', v = [10, 100, 1e-5, .9, 150, 3e-5, .85], st = Y.state; seed = 8;
  st.setModel(Y.circuit.parse(c)); const [ds] = load([raw('a', noisy(c, v, grid(1e5, .1, 61), a => 0.003 * a))]);
  const fit = () => { const job = st.jobFor(ds, st.bounds()); st.applyResult(ds, Y.fit.run(job), st.jobMeta(job)); };
  const told = () => JSON.stringify([st.correlated(ds), st.arcs(ds).map(a => [a.seC, a.seF])]), again = () => { ds.stats = Object.assign({}, ds.stats); return told(); };   // a new result object: nothing kept from before
  const was = { Q1_n: Object.assign({}, S.model.limits.Q1_n), R2: Object.assign({}, S.model.limits.R2) };
  fit(); const free = told(); assert.equal(again(), free); assert(st.arcs(ds).every(a => a.seC > 0 && a.seF > 0) && st.correlated(ds).length > 0, free);
  // a limit set below a value, after the fit: the value is not moved onto it
  st.setLimit('R2', 'max', ds.p.R2 / 2); assert.equal(again(), free); st.setLimit('R2', 'max', was.R2.max);
  st.setLimit('Q2_n', 'min', 0.95); assert.equal(again(), free); st.setLimit('Q2_n', 'min', 0);
  // a parameter that ended on its limit has no error, and the arc of its Q has none: also after the limit was moved away, or onto the other side
  st.setLimit('Q1_n', 'max', 0.8); Object.assign(ds.p, Object.fromEntries(st.names().map((n, j) => [n, v[j]]))); ds.p.Q1_n = 0.8; fit();
  assert(ds.stats.bound.Q1_n, ds.stats.msg); const held = told(); assert(isNaN(st.arcs(ds)[0].seC) && st.arcs(ds)[1].seC > 0, held); assert.notEqual(held, free);
  st.setLimit('Q1_n', 'max', 1.2); assert.equal(again(), held); st.setLimit('Q1_n', 'max', 0.5); assert.equal(again(), held);
  st.setLimit('Q1_n', 'max', was.Q1_n.max);
});

Promise.all(waiting).then(() => {
  console.log(passed + ' of ' + (passed + failed) + ' review 17 checks passed.');
  if (failed) process.exitCode = 1;
});
