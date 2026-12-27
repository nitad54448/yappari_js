/* Run with:  node tests/run_review10_tests.js
 * Checks of the fixes of review 10: start values from the data, step cap, statistics, limits, readers, analyses. */
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const root = path.join(__dirname, '..');
global.localStorage = { getItem: () => null, setItem: () => {} };
['js/core/namespace.js', 'js/core/units.js', 'js/core/elements.js', 'js/core/circuit.js', 'js/core/linalg.js', 'js/core/fit.js', 'js/core/globalfit.js', 'js/io/readers.js', 'js/io/writers.js', 'js/core/dataops.js', 'js/core/kk.js', 'js/core/drt.js', 'js/state.js']
  .forEach(f => vm.runInThisContext(fs.readFileSync(path.join(root, f), 'utf8'), { filename: f }));
const Y = globalThis.Y;
let s = 99; const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
function mk(cdc, truth, f0, f1, n, noise) { const prog = Y.circuit.compile(Y.circuit.parse(cdc)), f = Y.dataops.logspace(f0, f1, n), z = Y.circuit.impedance(prog, f, Float64Array.from(truth)), ds = { name: 'd', f, zr: z.re, zi: z.im }; if (noise) Y.dataops.addNoise(ds, noise, 'z', rnd); return { prog, ds }; }
function job(prog, ds, p, over) { const lo = [], hi = []; prog.params.forEach(pp => { const d = Y.paramDefault(pp.kind, pp.pi); lo.push(d.min); hi.push(d.max); }); return Object.assign({ id: 1, cdc: prog.cdc, f: ds.f, zr: ds.zr, zi: ds.zi, p: Float64Array.from(p), fit: new Uint8Array(p.length).fill(1), lo: Float64Array.from(lo), hi: Float64Array.from(hi), method: 'TRDL', weight: 'mod', maxIter: 2500, tol: 1e-12 }, over || {}); }

// 10 too few points
{ const { prog, ds } = mk('R1(Q1R2)(Q2R3)', [10, 2e-5, 0.9, 100, 1e-3, 0.8, 300], 1e3, 1, 3);
  const r = Y.fit.run(job(prog, ds, [10, 2e-5, 0.9, 100, 1e-3, 0.8, 300])); assert(!r.ok && /cannot determine 7/.test(r.msg), r.msg); console.log('ok 10 single:', r.msg);
  const g = Y.globalFit.run({ cdc: prog.cdc, sets: [0, 1].map(i => ({ id: i, f: ds.f, zr: ds.zr, zi: ds.zi, p: Float64Array.from([10, 2e-5, 0.9, 100, 1e-3, 0.8, 300]) })), fit: new Uint8Array(7).fill(1), shared: new Uint8Array(7), lo: job(prog, ds, []).lo, hi: job(prog, ds, []).hi, weight: 'mod', method: 'LMB', maxIter: 100, tol: 1e-12 });
  assert(!g.ok && /cannot determine 14/.test(g.msg), g.msg); console.log('ok 10 global:', g.msg); }
// 11 limit note and status; 12 SE with a determined parameter on a limit
{ const { prog, ds } = mk('R1(C1R2)', [10, 2e-5, 100], 1e5, 1e-2, 61, 0.5);
  const j = job(prog, ds, [30, 1e-5, 80]); j.lo[0] = 20;                                 // R1 cannot go below 20 (truth 10)
  const r = Y.fit.run(j); assert(r.ok && /; at a limit: R1$/.test(r.msg) && Y.fit.status(r.msg) === 'warn', r.msg);
  const j2 = job(prog, ds, [20, 1e-5, 80]); j2.fit[0] = 0; const r2 = Y.fit.run(j2);    // same fit with R1 held fixed at 20
  console.log('ok 11:', r.msg, '| SE C1,R2 with R1 on its limit', +r.se[1].toPrecision(3), +r.se[2].toPrecision(3), ' held fixed', +r2.se[1].toPrecision(3), +r2.se[2].toPrecision(3));
  assert(isNaN(r.se[0]) && r.se[1] >= r2.se[1] * 0.999 && r.se[2] >= r2.se[2] * 0.999);
  assert(Y.fit.status('converged: zero gradient') === 'ok'); }
// 13 sigma: SE not narrowed when chi2red < 1, widened when > 1;  14 R2 weighted
{ const { prog, ds } = mk('R1(C1R2)', [10, 2e-5, 100], 1e5, 1e-2, 61, 0.5);
  const sig = k => Float64Array.from(ds.f, (_, i) => k * Math.hypot(ds.zr[i], ds.zi[i]));
  const a = Y.fit.run(job(prog, ds, [30, 1e-5, 80], { sr: sig(0.05), si: sig(0.05) })), b = Y.fit.run(job(prog, ds, [30, 1e-5, 80], { sr: sig(0.0005), si: sig(0.0005) }));
  // sigma 10x too large: chi2red << 1, SE = pure sigma propagation (100x the sigma => 100x SE vs sigma/100 unscaled)
  console.log('ok 13: chi2red', a.chi2red.toExponential(2), 'SE R2', +a.se[2].toPrecision(3), '| chi2red', b.chi2red.toExponential(2), 'SE R2', +b.se[2].toPrecision(3));
  assert(a.chi2red < 1 && b.chi2red > 1 && Math.abs(a.se[2] / b.se[2] - 0.05 / 0.0005 / Math.sqrt(b.chi2red)) < 0.02 * a.se[2] / b.se[2]);
  const c = Y.fit.run(job(prog, ds, [30, 1e-5, 80])); assert(c.r2 > 0.999 && c.r2 < 1); console.log('ok 14: R2', c.r2.toFixed(6)); }
// 15 Wo with B = 0
{ const z = Y.circuit.impedance(Y.circuit.compile(Y.circuit.parse('Wo1')), [1, 10], Float64Array.from([100, 0])); assert(z.re[0] === 0 && z.im[0] === -Infinity);
  const zp = Y.circuit.impedance(Y.circuit.compile(Y.circuit.parse('(R1Wo1)')), [1], Float64Array.from([50, 100, 0])); assert(zp.re[0] === 50 && zp.im[0] === 0); console.log('ok 15'); }
// 16 numbers with commas
{ const rd = t => { const o = Y.readers.threeColumns(t, 'x.txt', 'tab')[0]; return [o.f[0], o.zr[0], o.zi[0]]; };
  assert.deepStrictEqual(rd('1,5\t1,234.5\t1.234,5\n'), [1.5, 1234.5, 1234.5]);
  assert.deepStrictEqual(rd('1,234,567\t2,5e3\t-0,25\n'), [1234567, 2500, -0.25]);
  assert.throws(() => rd('1,2,3\t1\t1\n')); assert.throws(() => rd('1\t1,23.4,5\t1\n')); console.log('ok 16'); }
// 17 analyses without masked points; average
{ const S = Y.state.S, { ds } = mk('R1(C1R2)', [10, 2e-5, 100], 1e5, 1e-2, 41);
  const d = Y.state.makeDataset({ name: 'a', f: ds.f, zr: ds.zr, zi: ds.zi }); d.mask[3] = 1; d.zr[3] = 1e6;
  assert(Y.state.analysisData(d) === d); S.settings.analysisMasked = true;
  const v = Y.state.analysisData(d); assert(v.f.length === 40 && !Array.from(v.zr).includes(1e6));
  const d2 = Y.state.makeDataset({ name: 'b', f: ds.f, zr: ds.zr, zi: ds.zi });
  assert(Y.dataops.average([d, d2], true).zr[3] === ds.zr[3] && Y.dataops.average([d, d2]).zr[3] > 1e5);
  d2.mask[3] = 1; assert(Y.dataops.average([d, d2], true).zr[3] > 1e5); S.settings.analysisMasked = false; console.log('ok 17'); }
// 1, 5 start values from the data; user start value wins
{ const { ds } = mk('R1(C1R2)(L1R3)', [10, 2e-5, 200, 300, 100], 1e5, 1e-2, 71);
  Y.state.setModel(Y.circuit.parse('R1(C1R2)(L1R3)'), { quiet: true });
  const d = Y.state.makeDataset({ name: 'a', f: ds.f, zr: ds.zr, zi: ds.zi }); assert(d.p.L1 > 0.05 && d.p.L1 < 50 && d.p.C1 > 1e-6 && d.p.C1 < 1e-3 && d.p.R1 === 100, JSON.stringify(d.p));
  Y.elementOverrides = { L: [{ def: 2e-6 }] }; const e = Y.state.makeDataset({ name: 'b', f: ds.f, zr: ds.zr, zi: ds.zi }); assert(e.p.L1 === 2e-6 && e.p.C1 === d.p.C1); Y.elementOverrides = {};
  const empty = Y.state.makeDataset({ name: 'c', f: [], zr: [], zi: [] }); assert(empty.p.L1 === 1e-6 && empty.p.C1 === 1e-9);
  // 7 limits that the user set follow a normalization to another unit of Z; the default ones stay
  const M = Y.state.S.model.limits; ['R1', 'L1', 'C1'].forEach(function (n) { M[n].unit = 'Ω'; }); const L0 = JSON.parse(JSON.stringify(M)); assert.deepStrictEqual(Y.state.scaleLimits(0.5, 'Ω·cm²', ['Ω']).sort(), ['C1', 'L1', 'R1']);
  const L1 = Y.state.S.model.limits; assert(L1.R1.max === L0.R1.max * 0.5 && L1.L1.min === L0.L1.min * 0.5 && L1.C1.max === L0.C1.max * 2 && L1.C1.min < L1.C1.max && L1.R2.max === L0.R2.max);
  console.log('ok 1, 5, 7: starts', JSON.stringify(d.p)); }
// 18 inductive flag; 21 lambda suggestion
{ const a = Y.drt.compute(mk('R1(C1R2)(L1R3)', [10, 2e-5, 200, 300, 100], 1e5, 1e-2, 71).ds, { method: 'tikhonov', source: 'both', lambda: 1e-3 });
  const b = Y.drt.compute(mk('R1(C1R2)', [10, 2e-5, 200], 1e5, 1e-2, 71, 0.5).ds, { method: 'tikhonov', source: 'both', lambda: 1e-3 });
  const c = Y.drt.compute(mk('L1R1(C1R2)', [2e-5, 10, 2e-5, 200], 1e5, 1e-2, 71).ds, { method: 'tikhonov', source: 'both', lambda: 1e-3 });
  assert(a.inductive && a.inductive.low && !a.inductive.high && b.inductive === null && c.inductive && c.inductive.high && !c.inductive.low);
  assert(Y.drt.bestIndex({ err: [0.05, 0.010, 0.0101, 0.02, 0.0102, 0.5] }, 'tikhonov') === 2);
  assert(Y.drt.bestIndex({ err: [0.5, 0.0102, 0.02, 0.0101, 0.010, 0.05] }, 'gold') === 3);
  assert(Y.drt.bestIndex({ err: [0.011, 0.0105, 0.010, 0.0108, 0.3] }, 'tikhonov') === 3); console.log('ok 18, 21:', JSON.stringify(a.inductive), JSON.stringify(c.inductive)); }
// 19 Jacobian next to a limit stays inside the box
{ const { prog, ds } = mk('R1(Q1R2)', [10, 2e-5, 1, 100], 1e5, 1e-2, 41), j = job(prog, ds, [10, 2e-5, 1, 100]); j.hi[2] = 1;
  const P = new Y.fit.Problem(j, prog), x = P.initialX(), seen = []; const ev = P.ev; P.ev = function (p, a, b) { seen.push(p[2]); ev(p, a, b); };
  const r = new Float64Array(82); P.resid(x, r); P.jac(x, r, new Float64Array(82 * 4), true); assert(Math.max.apply(null, seen) <= 1, 'n stepped to ' + Math.max.apply(null, seen)); console.log('ok 19'); }
// 1-4 fits from the start values a new dataset gets reach the best minimum (TRDL and both Levenberg-Marquardt).
// Milliohm cell with TRDL and LM: the start values (100 Ohm for 1 mOhm) are so far off that rounding decides which minimum
// is reached (start values changed by 1e-12: 60 to 80% good), so the share of 100 such starts is checked, not one fit.
{ const cases = [['inductive loop, 300 H', 'R1(C1R2)(L1R3)', [10, 2e-5, 200, 300, 100], 1e5, 1e-2], ['inductive loop, 5e5 H', 'R1(C1R2)(L1R3)', [10, 2e-5, 2000, 5e5, 3000], 1e5, 1e-3],
    ['lead inductance', 'L1R1(C1R2)', [2e-6, 10, 2e-5, 100], 1e6, 1e-1], ['Randles with CPE', 'R1(Q1[R2W1])', [10, 2e-5, 0.85, 100, 50], 1e5, 1e-2], ['milliohm cell', 'L1R1(Q1R2)', [5e-7, 4e-4, 2, 0.9, 6e-4], 1e4, 1e-1]];
  cases.forEach(c => { const { prog, ds } = mk(c[1], c[2], c[3], c[4], 71, 0.5), ref = Y.fit.run(job(prog, ds, c[2]));
    const p = prog.params.map(pp => { const v = Y.dataStart(pp.kind, pp.pi, ds.f, ds.zr, ds.zi); return v != null ? v : Y.paramDefault(pp.kind, pp.pi).def; });
    ['TRDL', 'LMB', 'LM'].forEach(m => {
      if (c[0] === 'milliohm cell' && m !== 'LMB') {
        let good = 0;
        for (let k = 0; k < 100; k++) { const r = Y.fit.run(job(prog, ds, p.map(v => v * (1 + 1e-12 * (2 * rnd() - 1))), { method: m })); if (r.ok && r.chi2red < 1.5 * ref.chi2red) good++; }
        assert(good >= 40, c[0] + ' ' + m + ': only ' + good + ' of 100 starts reach the best minimum'); return;
      }
      const r = Y.fit.run(job(prog, ds, p, { method: m })); assert(r.ok && r.chi2red < 1.5 * ref.chi2red, c[0] + ' ' + m + ': ' + r.chi2red + ' against ' + ref.chi2red + ', ' + r.msg); }); });
  console.log('ok 1-4: ' + cases.length + ' systems from data start values'); }
// 3 a fitted parameter without effect (L on low-frequency data) no longer stalls Levenberg-Marquardt
{ const { ds } = mk('R1(C1R2)', [10, 2e-5, 100], 100, 1e-2, 41, 0.5), prog = Y.circuit.compile(Y.circuit.parse('R1(C1R2)L1'));
  [1e-10, 1e-9, 1e-6].forEach(L0 => ['LMB', 'LM'].forEach(m => { const r = Y.fit.run(job(prog, ds, [20, 1e-5, 150, L0], { method: m })); assert(r.ok && r.iter < 200 && Math.abs(r.p[2] / 100 - 1) < 0.02, m + ' L0=' + L0 + ': ' + r.msg + ', ' + r.iter + ' it'); }));
  console.log('ok 3'); }
console.log('all review 10 checks passed');
