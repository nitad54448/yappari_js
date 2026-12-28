/* Run with:  node tests/run_review16_tests.js
 * Checks for review 16, the mathematics: smoothing in ln f, noise added to data with standard deviations, the DRT with every point relative to |Z|,
 * the integral of Z-HIT, the noise of the data, C and the peak frequency of an R‖Q, parameters that the data do not determine, random start values, and the
 * second try of a fit from other start values. (The standard deviations of |Z| and phase are checked in run_units_tests.js.) */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const root = path.join(__dirname, '..');
const run = f => vm.runInThisContext(fs.readFileSync(path.join(root, f), 'utf8'), { filename: f });
['js/core/namespace.js', 'js/core/units.js', 'js/core/elements.js', 'js/core/circuit.js', 'js/core/linalg.js', 'js/core/fit.js',
 'js/core/globalfit.js', 'js/core/dataops.js', 'js/core/drt.js', 'js/core/kk.js', 'js/core/modelrank.js', 'js/io/readers.js', 'js/io/writers.js', 'js/state.js'].forEach(run);
const Y = globalThis.Y;
let passed = 0, failed = 0;
function test(name, fn) { seed = 7; try { fn(); passed++; console.log('ok ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n  ' + (e && e.stack || e).toString().slice(0, 900)); } }
const arr = Array.from, grid = (a, b, n) => arr({ length: n }, (_, k) => 10 ** (Math.log10(a) + (Math.log10(b) - Math.log10(a)) * k / (n - 1)));
let seed; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return (seed + .5) / 4294967296; }, gauss = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());
const prog = cdc => Y.circuit.compile(Y.circuit.parse(cdc)), Z = (cdc, v, f) => Y.circuit.impedance(prog(cdc), Float64Array.from(f), Float64Array.from(v));
const median = a => { const s = arr(a).sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
// a spectrum with noise in % of |Z|
function make(cdc, v, f, noise) {
  const z = Z(cdc, v, f), s = f.map((_, k) => Math.hypot(z.re[k], z.im[k]) * (noise || 0) / 100);
  return { name: 'a', f: Float64Array.from(f), zr: Float64Array.from(f, (_, k) => z.re[k] + s[k] * gauss()), zi: Float64Array.from(f, (_, k) => z.im[k] + s[k] * gauss()), mask: new Uint8Array(f.length) };
}
// largest distance of a dataset from the exact spectrum of a circuit, in % of |Z|
function off(d, cdc, v) { const z = Z(cdc, v, d.f); return 100 * Math.max(...arr(d.f, (_, k) => Math.hypot(d.zr[k] - z.re[k], d.zi[k] - z.im[k]) / Math.hypot(z.re[k], z.im[k]))); }

// ---------------------------------------------------------------- smoothing
test('smoothing fits its polynomial in ln f: a missing point, or two sweeps merged, do not bend the curve', () => {
  const v = [10, 100, 1e-5, .9, 200, 1e-3, .85], c = 'R(RQ)(RQ)', f = grid(1e5, .1, 61), s = (g, side, deg) => off(Y.dataops.smooth(make(c, v, g, 0), side, deg), c, v);
  const whole = s(f, 5, 2); assert(whole < 1, 'complete: ' + whole);
  assert(s(f.filter((_, k) => k !== 30), 5, 2) < 1.6, 'one point missing'); assert(s(f.filter((_, k) => k < 28 || k > 32), 3, 2) < 2.5, 'five points missing');
  assert(s(f.concat(grid(8e4, .9, 37)), 5, 2) < whole, 'more points, uneven: ' + s(f.concat(grid(8e4, .9, 37)), 5, 2));
  // a polynomial goes through points on a polynomial in ln f, whatever their spacing, also at the ends and at the highest degree
  const g = f.map(x => x * (1 + .3 * rnd())), p = x => { const l = Math.log(x) / 5; return 50 + l * (3 + l * (2 - l * (.7 + .1 * l))); }, d = { f: Float64Array.from(g), zr: Float64Array.from(g, p), zi: Float64Array.from(g, x => -p(x)), mask: new Uint8Array(61) };
  [[3, 4], [6, 4], [20, 10], [30, 10]].forEach(([side, deg]) => { const o = Y.dataops.smooth(d, side, deg); o.f.forEach((x, k) => assert(Math.abs(o.zr[k] / p(x) - 1) < 1e-9 && Math.abs(o.zi[k] / p(x) + 1) < 1e-9, side + ' ' + deg + ' at ' + x)); });
  // evenly spaced in log f: the classic Savitzky-Golay weights of 5 points and degree 2, (-3, 12, 17, 12, -3) / 35
  const e = { f: Float64Array.from(grid(1e4, 1, 9)), zr: Float64Array.from([5, 1, 4, 1, 9, 2, 6, 5, 3]), zi: new Float64Array(9), mask: new Uint8Array(9) }, o = Y.dataops.smooth(e, 2, 2);
  assert(Math.abs(o.zr[4] - (-3 * 4 + 12 * 1 + 17 * 9 + 12 * 2 - 3 * 6) / 35) < 1e-12);
});

// ---------------------------------------------------------------- noise
test('random noise enlarges the standard deviations of a dataset, so that fits weighted by them stay right', () => {
  const f = grid(1e5, .1, 61), v = [10, 100, 1e-5], chi = [];
  for (let q = 0; q < 60; q++) {
    const d = make('R(RC)', v, f, .1), z = f.map((_, k) => Math.hypot(d.zr[k], d.zi[k])); d.sr = Float64Array.from(z, x => 1e-3 * x); d.si = Float64Array.from(d.sr);
    Y.dataops.addNoise(d, 1, 'z', rnd);
    if (!q) d.sr.forEach((s, k) => assert(Math.abs(s / z[k] / Math.sqrt(1e-6 + 1e-4 / 3) - 1) < 1e-9));
    const r = Y.fit.run({ id: 0, cdc: 'R(RC)', f: d.f, zr: d.zr, zi: d.zi, sr: d.sr, si: d.si, p: Float64Array.from(v), fit: [1, 1, 1], lo: [1e-9, 1e-9, 1e-15], hi: [1e12, 1e12, 1e3], method: 'TRDL', weight: 'sigma', maxIter: 300, tol: 1e-12 }); chi.push(r.chi2red);
  }
  assert(median(chi) > .9 && median(chi) < 1.1, 'χ²red ' + median(chi));
  // only the part that gets the noise; a point without σ stays without; the frequencies have none
  const one = t => { const d = { f: Float64Array.from([1, 2]), zr: Float64Array.from([3, 3]), zi: Float64Array.from([-4, -4]), sr: Float64Array.from([.1, NaN]), si: Float64Array.from([.1, 0]) }; Y.dataops.addNoise(d, 10, t, () => .5); return [d.sr[0] > .1, isNaN(d.sr[1]), d.si[0] > .1, d.si[1]]; };
  assert.deepEqual([one('z'), one('zr'), one('zi'), one('f')], [[true, true, true, 0], [true, true, false, 0], [false, true, true, 0], [false, true, false, 0]]);
});

test('the noise of the data is found without a circuit, in the measure of the misfit', () => {
  const real = (d, c, v) => { const z = Z(c, v, d.f); return Math.sqrt(arr(d.f, (_, k) => ((d.zr[k] - z.re[k]) ** 2 + (d.zi[k] - z.im[k]) ** 2) / (z.re[k] ** 2 + z.im[k] ** 2)).reduce((a, b) => a + b) / d.f.length); };
  const cases = [['R(RQ)', [10, 100, 1e-5, .85]], ['R(RC)(RC)', [10, 100, 1e-6, 50, 1e-3]], ['R(Q[RW])', [10, 1e-5, .9, 100, 50]], ['LR(RC)', [1e-6, 10, 100, 1e-5]]], est = d => Y.dataops.noise(d.f, d.zr, d.zi);
  const ratios = change => [].concat(...[7, 10, 20].map(per => [].concat(...cases.map(([c, v]) => [.1, 1].map(noise => { const d = make(c, v, grid(1e5, .1, 6 * per + 1), noise); if (change) change(d, c, v); return est(d) / real(d, c, v); })))));
  const near = (r, a, b) => { assert(median(r) > .85 && median(r) < 1.15 && r.filter(v => v > a && v < b).length >= .85 * r.length, r.map(v => v.toFixed(2)).join(' ')); };
  near(ratios(), .7, 1.3);
  near(ratios(d => d.f.forEach((_, k) => { if (k === 20) { d.zr[k] *= 1.2; d.zi[k] *= 1.1; } })), .7, 1.3);                                       // one bad point
  near(ratios((d, c, v) => { const z = Z(c, v, d.f); d.f.forEach((x, k) => { const a = 10 * (.1 / x) ** (1 / 6); d.zr[k] = z.re[k] + a * (d.zr[k] - z.re[k]); d.zi[k] = z.im[k] + a * (d.zi[k] - z.im[k]); }); }), .55, 1.35);      // ten times more at low f
  // in any order, and with every frequency measured twice: the noise of one point
  const f = grid(1e5, .1, 61), twice = arr({ length: 9 }, () => make('R(RQ)', [10, 100, 1e-5, .85], f.concat(f), 1)), two = twice[0], turned = { f: two.f.slice().reverse(), zr: two.zr.slice().reverse(), zi: two.zi.slice().reverse() }; near(twice.map(d => est(d) / .01 / Math.SQRT2), .7, 1.3); assert(Math.abs(est(turned) / est(two) - 1) < 1e-9);
  const k = 1e9, d = make('R(RQ)', [10, 100, 1e-5, .85], f, 1); assert(Math.abs(Y.dataops.noise(d.f, d.zr.map(v => k * v), d.zi.map(v => k * v)) / est(d) - 1) < 1e-9);
  assert(est(make('R(RQ)', [10, 100, 1e-5, .85], f, 0)) < 1e-4); assert(isNaN(est(make('R', [1], [1, 2, 3, 4, 5, 6, 7], 1)))); assert(isNaN(est({ f: f.map(() => 0), zr: f, zi: f })));
  // as text, of the unmasked points of a dataset with a fit result
  const ds = make('R(RQ)', [10, 100, 1e-5, .85], f, .5), say = (st, change) => { const q = Object.assign({}, ds, { mask: new Uint8Array(61), zr: ds.zr.slice(), stats: st }); if (change) change(q); return Y.state.noiseText(q); }, ok = () => ({ ok: true, chi2w: 1, n: 61 });
  const clean = say(ok()); assert(/^about 0\.\d+ %$/.test(clean), clean); const bad = q => { q.zr[30] *= 3; }; assert(parseFloat(say(ok(), bad).slice(6)) > 5, 'a point three times too large'); assert(parseFloat(say(ok(), q => { bad(q); q.mask[30] = 1; }).slice(6)) < 1.2, 'masked');
  assert.deepEqual([say(null), say({ ok: false, chi2w: 1 }), say(ok(), q => { q.mask.fill(1, 6); }), say(ok(), q => { const z = Z('R(RQ)', [10, 100, 1e-5, .85], f); q.zr = z.re; q.zi = z.im; })], ['', '', '', 'below 0.01 %']);
});

// ---------------------------------------------------------------- fits
// a job with the usual limits; fixed: names of parameters held fixed
function job(cdc, d, p, fixed) {
  const q = prog(cdc);
  return { id: 0, cdc, f: Float64Array.from(d.f), zr: Float64Array.from(d.zr), zi: Float64Array.from(d.zi), p: Float64Array.from(p), fit: q.names.map(n => fixed && fixed.includes(n) ? 0 : 1), method: 'TRDL', weight: 'mod2', maxIter: 300, tol: 1e-12,
    lo: q.params.map(x => Y.paramDefault(x.kind, x.pi).min), hi: q.params.map(x => Y.paramDefault(x.kind, x.pi).max) };
}
test('C and the peak frequency of each R‖Q, with errors that agree with the scatter of repeated fits', () => {
  const f = grid(1e5, .1, 61), c = 'R(RQ)(QR)', v = [10, 100, 1e-5, .8, 2e-3, .9, 60], got = [], C = (R, Q, n) => (R ** (1 - n) * Q) ** (1 / n), F = (R, Q, n) => 1 / (2 * Math.PI * (R * Q) ** (1 / n));
  const plain = Y.fit.arcs({ cdc: c, p: v }), want = [[100, 1e-5, .8], [60, 2e-3, .9]];
  assert.deepEqual(plain.map(a => a.r + a.q), ['R2Q1', 'R3Q2']); plain.forEach((a, k) => { assert(Math.abs(a.C / C(...want[k]) - 1) < 1e-12 && Math.abs(a.f / F(...want[k]) - 1) < 1e-12 && isNaN(a.seC) && isNaN(a.seF)); });
  // the peak of −Zi of the arc itself lies at f
  const near = grid(plain[0].f / 1.5, plain[0].f * 1.5, 401), one = Z('(RQ)', [100, 1e-5, .8], near); assert(Math.abs(near[arr(one.im).indexOf(Math.min(...one.im))] / plain[0].f - 1) < .003);
  for (let q = 0; q < 120; q++) { const j = job(c, make(c, v, f, .7), v), r = Y.fit.run(j); assert(r.ok, r.msg); j.p = r.p; got.push(Y.fit.arcs(j, true)); }
  const sd = a => { const m = a.reduce((x, y) => x + y) / a.length; return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / (a.length - 1)); };
  [0, 1].forEach(k => [['C', 'seC'], ['f', 'seF']].forEach(([a, b]) => { const q = median(got.map(g => g[k][b])) / 100 / sd(got.map(g => Math.log(g[k][a]))); assert(q > .8 && q < 1.25, k + ' ' + a + ': ' + q); }));
  // held fixed: known; nothing fitted, at a limit, or not told apart from another one: no error; no R‖Q: none
  const d = make('R(RQ)', [10, 100, 1e-5, .8], f, .7), of = (cdc, p, fixed, change) => { const j = job(cdc, d, p, fixed); if (change) change(j); const r = Y.fit.run(j); assert(r.ok, r.msg); j.p = r.p; return Y.fit.arcs(j, true); }, p = [10, 100, 1e-5, .8];
  const all = of('R(RQ)', p)[0], held = of('R(RQ)', p, ['Q1_n'])[0]; assert(held.seC > 0 && held.seC < all.seC && held.seF < all.seF);
  [of('R(RQ)', p, ['R1', 'R2', 'Q1', 'Q1_n']), of('R(RQ)', p, [], j => { j.hi[3] = .7; }), of('R([RR]Q)', [10, 50, 50, 1e-5, .8]).concat({})].forEach((a, k) => assert(k === 2 ? a.length === 1 : a.length === 1 && a[0].C > 0 && isNaN(a[0].seC) && isNaN(a[0].seF), String(k)));
  assert.deepEqual([Y.fit.arcs({ cdc: 'R(RC)', p: [1, 1, 1] }), Y.fit.arcs({ cdc: 'R(Q[RW])', p: [1, 1, 1, 1, 1] }), Y.fit.arcs({ cdc: '(RQC)', p: [1, 1, 1, 1] }), Y.fit.arcs({ cdc: '(RQ)', p: [1, 1, 0] })], [[], [], [], []]);
  assert.deepEqual(Y.fit.arcs({ cdc: 'R1(Q3[R2(Q7R5)])', p: [1, 1, 1, 1, 1e-3, 1, 100] }).map(a => [a.r, a.q, +a.C.toPrecision(9), +(a.f * 2 * Math.PI).toPrecision(9)]), [['R5', 'Q7', 1e-3, 10]]);
});

test('a fit names the parameters that the data do not determine, and is a warning then', () => {
  const f = grid(1e5, .1, 61), d = make('R(RC)', [10, 100, 1e-5], f, .5), fit = (cdc, p, change) => { const j = job(cdc, d, p); if (change) change(j); return Y.fit.run(j); };
  const names = (r, cdc) => { const m = / not determined by the data: ([^;]*)/.exec(r.msg); return [m ? m[1].split(', ') : [], prog(cdc).names.filter((_, j) => !r.atBound[j] && !(r.se[j] <= 100))]; };
  const good = fit('R(RC)', [10, 100, 1e-5]); assert.equal(Y.fit.status(good.msg), 'ok'); assert(!/;/.test(good.msg), good.msg);
  // a second arc that the data do not have
  let told = 0; for (let q = 0; q < 12; q++) {
    const two = Y.fit.run(job('R(RC)(RC)', make('R(RC)', [10, 100, 1e-5], f, .5), [10, 100, 1e-5, 100, 1e-3])), [said, loose] = names(two, 'R(RC)(RC)'); if (/^iteration limit/.test(two.msg)) { assert(!said.length); continue; }
    assert.deepEqual(said, loose, two.msg); if (!said.length) continue;                                                       // now and then the noise looks like an arc
    told++; assert(/^converged: [^;]*(; at a limit: [^;]*)?; not determined by the data: /.test(two.msg), two.msg); assert.equal(Y.fit.status(two.msg), 'warn');
  } assert(told >= 6, String(told));
  // two in series; held fixed, one is not named and the other is determined
  const p = ['R1', 'R2'], both = fit('RR(RC)', [5, 5, 100, 1e-5]); assert.deepEqual(names(both, 'RR(RC)')[0], p); assert.equal(Y.fit.status(fit('RR(RC)', [5, 5, 100, 1e-5], j => { j.fit[0] = 0; }).msg), 'ok');
  // with one at a limit too: two notes, taken apart again
  const lim = fit('RR(RC)', [5, 5, 100, 1e-6], j => { j.hi[3] = 5e-6; }), q = Y.fit.parts(lim.msg); assert.deepEqual(q.notes, ['at a limit: C1', 'not determined by the data: R1, R2'], lim.msg); assert.equal(Y.fit.status(lim.msg), 'warn'); assert(q.end.startsWith('converged: ') && !q.tried);
  // the message alone: only after a convergence, only of fitted parameters, from 100 % on; a parameter at a limit is not named twice
  const n = ['R1', 'C1', 'R2', 'L1'], note = (msg, se, at) => Y.fit.noted(msg, n, [1, 1, 0, 1], se, at || [0, 0, 0, 0]), c = 'converged: zero gradient';
  assert.deepEqual([note(c, [1, 100, NaN, 3]), note(c, [NaN, 100.1, NaN, 3]), note(c, [NaN, 5, NaN, 3], [1, 0, 0, 0]), note(c, [NaN, 500, NaN, NaN], [1, 0, 0, 0]), note('iteration limit reached', [NaN, 500, NaN, NaN], [1, 0, 0, 0])],
    [c, c + '; not determined by the data: R1, C1', c + '; at a limit: R1', c + '; at a limit: R1; not determined by the data: C1, L1', 'iteration limit reached']);
});
test('the message of a fit in its parts: how it ended, what to read its values with, and the second try', () => {
  const p = m => { const q = Y.fit.parts(m); return [q.end, q.notes, q.tried]; }, c = 'converged: zero gradient', found = 'found from other start values (those given led to a misfit of 5.1 %)', none = 'no better fit from 17 other starts';
  assert.deepEqual([p(c), p(c + '; at a limit: R1, R2; not determined by the data: Q1; ' + found), p(c + '; ' + none), p(Y.fit.STALL_MSG), p(Y.fit.STALL_MSG + '; ' + none), p(Y.fit.NO_EFFECT + '; ' + none), p('singular system'), p(''), p(undefined)],
    [[c, [], ''], [c, ['at a limit: R1, R2', 'not determined by the data: Q1'], found], [c, [], none], [Y.fit.STALL_MSG, [], ''], [Y.fit.STALL_MSG, [], none], [Y.fit.NO_EFFECT, [], none], ['singular system', [], ''], ['', [], ''], ['', [], '']]);
});

test('random start values: every element has the drawn |Z| at the drawn frequency, inside its limits, and values held fixed stay', () => {
  const w = 300, z = 50, at = { wmin: w, wmax: w, zmin: z, zmax: z }, free = { lo: Array(4).fill(1e-30), hi: Array(4).fill(1e30) }, size = (cdc, p) => { const v = Z(cdc, p, [w / 2 / Math.PI]); return Math.hypot(v.re[0], v.im[0]) / z; };
  const draw = (cdc, held, o) => Y.randomStart(prog(cdc).params, (o || free).lo, (o || free).hi, rnd, at, held), near = (cdc, a, b, held) => { for (let q = 0; q < 20; q++) { const p = draw(cdc, held), s = size(cdc, p); assert(s >= a && s <= b, cdc + ' ' + p + ': ' + s); } };
  ['R', 'C', 'L', 'Q', 'W'].forEach(k => near(k, 1 - 1e-9, 1 + 1e-9)); ['Wo', 'Ws'].forEach(k => near(k, .9, 1.1)); ['G', 'HN'].forEach(k => near(k, .4, 1));
  near('Q', 1 - 1e-9, 1 + 1e-9, [NaN, .5]);                              // Q for the n that is held
  assert.equal(draw('Q', [NaN, .5])[1], .5); assert.deepEqual(draw('RQ', [7, 8, .9]), [7, 8, .9]);
  for (let q = 0; q < 50; q++) { const lo = [1, 1e-9, .7], hi = [40, 1e-5, .8]; Y.randomStart(prog('RQ').params, lo, hi, rnd, { wmin: 1, wmax: 1e6, zmin: 1e-3, zmax: 1e6 }).forEach((v, j) => assert(v >= lo[j] && v <= hi[j])); }
  // the draws of one start one after the other; the same numbers for the same circuit and seed
  let k = 0; const all = Y.fit.draws(() => [k++, k++]); assert(all instanceof Float64Array && all.length === 2 * Y.fit.DRAWS && all.every((v, i) => v === i));
  const s = (a, b) => { const r = Y.randomStream(a, b); return [r(), r(), r()]; }; assert.deepEqual(s(1, 'RC'), s(1, 'RC')); assert.notDeepEqual(s(1, 'RC'), s(2, 'RC')); assert.notDeepEqual(s(1, 'RC'), s(1, 'RL')); assert(s(5, 'x').every(v => v >= 0 && v < 1));
});
test('start values from the data with the places of the arcs exchanged: once around they are the first ones again', () => {
  const f = grid(1e5, .1, 61), at = (c, v, turn) => { const d = make(c, v, f, 0); return Y.dataStarts(prog(c), d.f, d.zr, d.zi, null, turn); }, c = 'R(RQ)G', v = [10, 100, 1e-3, .9, 80, 1e-4], a = at(c, v, 0), b = at(c, v, 1);
  const fq = x => (x[1] * x[2]) ** (-1 / x[3]), fg = x => 1 / x[5];      // ω of the arc and of G
  assert(fq(a) > 10 * fg(a) && fg(b) > 10 * fq(b), a + ' | ' + b); assert.deepEqual(at(c, v, 2), a); assert.deepEqual(at(c, v), a); assert.deepEqual([a[0], a[1], a[4]], [b[0], b[1], b[4]]);
  ['R', 'RC', 'R(RQ)'].forEach(x => { const p = [10, 100, 1e-5, .9].slice(0, prog(x).names.length); assert.deepEqual(at(x, p, 1), at(x, p, 0), x); });
  // an n that is held: Q for this n, so that the arc stays at its place
  const d = make('R(RQ)', [10, 100, 1e-5, .9], f, 0), h = Y.dataStarts(prog('R(RQ)'), d.f, d.zr, d.zi, null, 0, [NaN, NaN, NaN, .5]), k = Y.dataStarts(prog('R(RQ)'), d.f, d.zr, d.zi); assert(Math.abs(fq([...h.slice(0, 3), .5]) / fq(k) - 1) < .01 && h[2] > 10 * k[2], h + ' | ' + k);
  // an arc that is cut off at low frequencies: its R goes with its place
  const cut = [10, 100, 1e-3, .95, 5000, 1e3], e = at(c, cut, 0), g = at(c, cut, 1); assert(e[4] > 2 * e[1] && g[1] > 2 * g[4], e + ' | ' + g);
});

// ---------------------------------------------------------------- second try
const again = j => Y.fit.run({ ...j, again: true }), wrong = (r, best) => !r.ok || r.chi2w > best.chi2w + 10 * best.chi2red, fromData = (c, d) => { const s = Y.dataStarts(prog(c), d.f, d.zr, d.zi); return prog(c).params.map((x, j) => s[j] != null ? s[j] : Y.paramDefault(x.kind, x.pi).def); };
test('a fit that ended in a wrong minimum is tried again from other start values: found in most cases, never worse, the same every time', () => {
  const T = {}; let same = 0;
  // the arcs in another order, an element that vanishes (R2 near 0), and four arcs that overlap
  [['order', 'R(RQ)G', [10, 100, 1e-3, .9, 80, 1e-4], .1], ['vanished', 'R(C[RWo])', [16, .0028, 160, 76, .51], .01], ['fuel cell', 'R(RQ)(RQ)GWs', [.2, .061, 1.2e-3, .95, .18, 7.8e-3, .85, .37, 4.6e-3, .059, .315], .1]].forEach(([name, c, v, end]) => {
    const t = T[name] = [0, 0], f = grid(1e6, end, 57);
    for (let q = 0; q < 12; q++) {
      const d = make(c, v, f, .2), p = fromData(c, d), a = Y.fit.run(job(c, d, p)), b = again(job(c, d, p)), best = Y.fit.run(job(c, d, v)); assert(a.ok && b.ok);
      if (wrong(a, best)) t[0]++; if (wrong(b, best)) t[1]++; assert(b.chi2w <= a.chi2w, 'never worse');
      if (b.again === 'better') { assert(/; found from other start values \(those given led to a misfit of [\d.]+ %\)$/.test(b.msg), b.msg); assert(b.iter > 0 && b.n === 57); if (q < 4) { const r = again(job(c, d, p)); assert.deepEqual([r.p, r.msg, r.iter], [b.p, b.msg, b.iter]); same++; } }
      else { assert.deepEqual([b.p, b.chi2w, b.iter], [a.p, a.chi2w, a.iter]); if (b.again) assert(/; no better fit from \d+ other starts$/.test(b.msg), b.msg); else assert.equal(b.msg, a.msg); }
    }
  });
  console.log('  first fits wrong, and after the second try: ' + JSON.stringify(T)); assert(same >= 3);
  Object.keys(T).forEach(k => assert(T[k][0] >= 8 && T[k][1] <= 2, k + ': ' + T[k]));
});
test('the second try is for fits that look wrong: not for a good one, one at the iteration limit, or statistics alone; and only when asked for', () => {
  const f = grid(1e5, .1, 61), d = make('R(RQ)', [10, 100, 1e-5, .9], f, .5), c = 'R(RQ)', p = [20, 50, 1e-4, .8], bare = r => { const o = { ...r }; delete o.ms; return o; };
  let tries = 0; for (let q = 0; q < 12; q++) {                        // good fits: the same result, and only few are tried again, those whose misfit is by chance above the noise that is found
    const e = make(c, [10, 100, 1e-5, .9], f, .5), a = Y.fit.run(job(c, e, p)), b = again(job(c, e, p)); assert.equal(Y.fit.status(a.msg), 'ok'); assert.deepEqual([b.p, b.se, b.chi2w], [a.p, a.se, a.chi2w]); assert.equal(Y.fit.status(b.msg), 'ok');
    if (b.again) { tries++; assert.equal(b.again, 'same'); } else assert.deepEqual(bare(b), bare(a));
  } assert(tries <= 7, String(tries));
  const poor = job('RC', d, [10, 1e-5]); assert.equal(Y.fit.run(poor).again, undefined); assert.equal(again(poor).again, 'same');      // the wrong circuit: far from the points
  const short = { ...job(c, d, p), maxIter: 2 }; assert(/^iteration limit/.test(again(short).msg)); assert.equal(again(short).again, undefined);
  const none = { ...poor, fit: [0, 0] }; assert(/^no free parameters/.test(again(none).msg)); assert.equal(again(none).again, undefined);
  const few = job(c, make(c, [10, 100, 1e-5, .9], grid(1e5, .1, 2), 0), p), r = again(few); assert(!r.ok && !r.again && /cannot determine/.test(r.msg), r.msg);
  // start values without a finite curve: any result is better than none
  const bad = job(c, d, [1e200, 100, 1e-5, .9]); bad.hi[0] = 1e300; assert(!Y.fit.run(bad).ok); const s = again(bad); assert(s.ok && s.again === 'better' && /led to no result\)$/.test(s.msg), s.msg); assert(Math.abs(s.p[3] - .9) < .02);
});
test('the second try keeps values held fixed and the limits, weighs with σ, and uses all the points of a long spectrum', () => {
  const f = grid(1e6, .1, 57), v = [10, 100, 1e-3, .9, 80, 1e-4], c = 'R(RQ)G', d = make(c, v, f, .3), p = fromData(c, d), run = change => { const j = job(c, d, p); change(j); const a = Y.fit.run(j), b = again(j); assert(b.again, b.msg); return [a, b, j]; };
  const [, held] = run(j => { j.fit[0] = j.fit[3] = 0; j.p[0] = 10; j.p[3] = .9; }); assert.equal(held.again, 'better'); assert.deepEqual([held.p[0], held.p[3]], [10, .9]); assert(Math.abs(held.p[4] / 80 - 1) < .05);
  const [, lim, jl] = run(j => { j.hi[4] = 60; }); lim.p.forEach((x, k) => assert(x >= jl.lo[k] && x <= jl.hi[k]));
  const s = f.map((_, k) => .003 * Math.hypot(d.zr[k], d.zi[k])), [first, sig] = run(j => { j.sr = Float64Array.from(s); j.si = Float64Array.from(s); }); assert(first.chi2red > 3 && sig.chi2red < 2, first.chi2red + ' ' + sig.chi2red);
  // 1200 points, in no order: the short fits use some of them, the result all
  const g = grid(1e6, .1, 1200).sort(() => rnd() - .5), long = make(c, v, g, .3), j = job(c, long, fromData(c, long)), t = Date.now(), r = again(j); assert(r.again === 'better' && r.n === 1200 && r.dof === 2394 && r.chi2red < 1.5e-5, r.msg + ' ' + r.chi2red); assert(Date.now() - t < 5000);
});
test('after a second try, equal arcs are in the order of the start values: the first arc of one spectrum is not the second one of the next', () => {
  const f = grid(1e5, .1, 49), A = [100, 1e-6, .9], B = [50, 1e-3, .8], C = [70, 1e-1, .95], put = (c, from, p, o) => arr(Y.fit.arrange({ ...job(c, make(c, p, f, 0), from), ...o }, prog(c), Float64Array.from(p)));
  const same = (c, from, p, want, o) => { const q = put(c, from, p, o); assert.deepEqual(q, want, c); const a = Z(c, p, f), b = Z(c, q, f); a.re.forEach((x, k) => assert(Math.hypot(x - b.re[k], a.im[k] - b.im[k]) < 1e-12 * Math.hypot(x, a.im[k]))); };
  same('R(RQ)(RQ)', [1, ...A, ...B], [2, ...B, ...A], [2, ...A, ...B]); same('R(RQ)(RQ)', [1, ...B, ...A], [2, ...B, ...A], [2, ...B, ...A]);
  same('R(RQ)(RQ)(RQ)', [1, ...A, ...B, ...C], [2, ...C, ...A, ...B], [2, ...A, ...B, ...C]); same('R(QR)(RQ)', [1, A[1], A[2], A[0], ...B], [2, B[1], B[2], B[0], ...A], [2, A[1], A[2], A[0], ...B]);
  same('R(Q[R(RQ)])(Q[R(RQ)])', [1, 1e-7, .9, 20, ...A, 1e-4, .9, 30, ...B], [2, 1e-4, .9, 30, ...B, 1e-7, .9, 20, ...A], [2, 1e-7, .9, 20, ...A, 1e-4, .9, 30, ...B]);
  // start values that are all alike: the fastest first. Parts that are not equal stay: other limits, a value held fixed at another number, another element
  same('R(RQ)(RQ)', [1, ...A, ...A], [2, ...B, ...A], [2, ...A, ...B]);
  same('R(RQ)(RQ)', [1, ...A, ...B], [2, ...B, ...A], [2, ...B, ...A], { fit: [1, 1, 1, 0, 1, 1, 1] }); same('R(RQ)(RQ)', [1, ...A, ...B], [2, ...B, ...A], [2, ...B, ...A], { hi: [1e9, 1e3, 1, 1, 1e9, 1, 1] }); same('R(RQ)(RC)', [1, ...A, 50, 1e-3], [2, ...B, 100, 1e-6], [2, ...B, 100, 1e-6]);
  // with fits: the arcs of spectra that differ a little
  const got = []; for (let q = 0; q < 12; q++) { const c = 'R(RQ)(RQ)G', d = make(c, [10, 100, 1e-6, .9, 80, 1e-2, .9, 60, 1e-4], grid(1e6, .1, 57), .3), r = again(job(c, d, fromData(c, d))); if (r.again === 'better') got.push(Y.fit.arcs({ cdc: c, p: r.p })); }
  assert(got.length >= 3, 'second tries: ' + got.length); got.forEach(a => assert(a[0].f > 10 * a[1].f, JSON.stringify(a)));
});

// ---------------------------------------------------------------- DRT
const drt = (d, o) => Y.drt.compute(d, Object.assign({ method: 'tikhonov', source: 'both' }, o, o && o.lambda ? {} : { lambda: Y.drt.suggest(d, o || {}) }));
test('the DRT finds a small R∞ and a small fast arc beside large ones', () => {
  const f = grid(1e6, .1, 71), e = [[], []];
  for (let q = 0; q < 8; q++) {
    const d = drt(make('R(RC)(RC)', [10, 1000, 3e-8, 1000, 3e-5], f, .2)); e[0].push(Math.abs(d.rinf / 10 - 1));
    const b = drt(make('R(RC)(RC)', [10, 20, 1.5e-6, 1000, 3e-5], f, .2)); e[1].push(Math.abs(b.peaks.filter(p => p.f > 100).reduce((s, p) => s + p.R, 0) / 20 - 1));
  }
  assert(median(e[0]) < .005, 'R∞ 10 Ω beside 2000 Ω: ' + median(e[0])); assert(median(e[1]) < .01, 'an arc of 20 Ω beside 1000 Ω: ' + median(e[1]));
  const block = drt(make('R(RQ)Q', [10, 100, 1e-5, .9, 1e-3, .9], f, .3)); assert(Math.abs(block.rinf / 10 - 1) < .02 && block.poor, 'R∞ beside a blocking electrode: ' + block.rinf);
});
test('λ of the DRT means the same for every size of Z and every R∞: it follows the noise', () => {
  const f = grid(1e6, .1, 57), lam = (ri, noise, k) => median(arr({ length: 5 }, () => Math.log10(Y.drt.suggest(make('R(RQ)(RQ)', [ri * k, 100 * k, 1e-6 / k, .9, 100 * k, 1e-4 / k, .9], f, noise), {}))));
  const low = [.1, 100, 2000].map(ri => lam(ri, .1, 1)), high = [.1, 100, 2000].map(ri => lam(ri, 1, 1));
  assert(Math.max(...low) - Math.min(...low) < .7 && Math.max(...high) - Math.min(...high) < .7, low + ' | ' + high); assert(low.every(l => l < -1.4) && high.every(l => l > -1.7 && l < 0), low + ' | ' + high);
  const d = make('R(RQ)(RQ)', [10, 100, 1e-6, .9, 100, 1e-4, .9], f, .3), big = { f: d.f, zr: d.zr.map(v => v * 1e7), zi: d.zi.map(v => v * 1e7), mask: d.mask }, a = drt(d, { lambda: .03 }), b = drt(big, { lambda: .03 });
  assert(Math.abs(b.rpol / a.rpol / 1e7 - 1) < 1e-9 && a.g.every((v, j) => Math.abs(v - b.g[j]) < 1e-9));
});
test('the DRT of a spectrum that spans six decades of |Z| is a minimum, also with a tiny λ', () => {
  // the optimality conditions, from the outside: no change of one value of g (or of R∞) lowers the function that is minimised
  const f = grid(1e6, .01, 49), d = make('(RQ)(RQ)', [1e9, 1e-11, .95, 1e4, 1e-10, .95], f, .1), lam = 1e-4, r = drt(d, { lambda: lam }), n = f.length, w = arr(r.f, x => 2 * Math.PI * x), h = Math.log(r.tau[1] / r.tau[0]), span = r.zrExp[0] - r.zrExp[n - 1];
  const fun = (ri, g) => { let s = 0; for (let m = 0; m < n; m++) { let a = ri, b = 0; r.tau.forEach((t, j) => { const x = w[m] * t; a += span * g[j] * h / (1 + x * x); b -= span * g[j] * h * x / (1 + x * x); }); s += ((a - r.zrExp[m]) ** 2 + (b - r.ziExp[m]) ** 2) / (r.zrExp[m] ** 2 + r.ziExp[m] ** 2); } return s + lam * lam * g.reduce((q, v) => q + v * v, 0); };
  const g = arr(r.g, v => v * r.rpol / span), base = fun(r.rinf, g); assert(r.err < .003, 'misfit ' + r.err);
  g.forEach((v, j) => [1e-3, -1e-3].forEach(k => { const q = g.slice(); q[j] = Math.max(0, v * (1 + k) + (v ? 0 : k * 1e-3)); assert(fun(r.rinf, q) >= base * (1 - 1e-9), 'g ' + j); }));
});
test('close arcs, and a broad one: the suggested λ keeps two apart and does not split one', () => {
  const f = grid(1e6, .1, 71), n = (c, v, noise, want) => arr({ length: 10 }, () => drt(make(c, v, f, noise)).peaks.filter(p => !p.small).length).filter(k => k === want).length;
  assert(n('R(RC)(RC)', [10, 100, 1e-5, 100, 3e-5], .3, 2) >= 8, 'three times apart, 0.3 %'); assert(n('R(RC)(RC)', [10, 100, 1e-5, 100, 5e-5], 1, 2) >= 8, 'five times apart, 1 %');
  assert(n('R(RQ)', [10, 100, 1e-5, .8], .3, 1) >= 9, 'one Q arc, 0.3 %'); assert(n('R(RQ)', [10, 100, 1e-5, .8], 1, 1) >= 7, 'one Q arc, 1 %');
});

// ---------------------------------------------------------------- Z-HIT
test('Z-HIT integrates the phase as a spline: exact data deviate by less than 0.1 % (rms) in the middle', () => {
  [['R(RC)', [10, 100, 1e-6]], ['R(RQ)(RQ)', [10, 100, 1e-6, .85, 200, 1e-4, .8]], ['R(C[RW])', [10, 1e-6, 100, 50]], ['R(RC)C', [10, 100, 1e-6, 1e-3]]].forEach(([c, v]) => [5, 10].forEach(per => {
    const h = Y.drt.zhit(make(c, v, grid(1e6, .01, 8 * per + 1), 0), {}), mid = arr(h.dev).filter((_, k) => h.f[k] > .1 && h.f[k] < 1e5), rms = 100 * Math.sqrt(mid.reduce((s, x) => s + x * x, 0) / mid.length); assert(rms < .085, c + ' ' + per + '/decade: ' + rms); }));
  // an integral that is known: a phase that is a parabola of ln ω. Without derivatives above the second, ln|Z| = C + (2/π)·∫φ − (π/6)·φ'
  const f = grid(1e5, .1, 25), x = f.map(v => Math.log(v)), m = 6, ph = x.map(v => -.2 - .008 * (v - m) ** 2), l = x.map(v => 2 / Math.PI * (-.2 * v - .008 * (v - m) ** 3 / 3) + Math.PI / 6 * .016 * (v - m));
  const h = Y.drt.zhit({ name: 'p', f: Float64Array.from(f), zr: Float64Array.from(l, (v, k) => Math.exp(v) * Math.cos(ph[k])), zi: Float64Array.from(l, (v, k) => Math.exp(v) * Math.sin(ph[k])), mask: new Uint8Array(25) }, {}); assert(h.rms < 2e-4, 'parabola: ' + h.rms);
});

console.log(passed + ' of ' + (passed + failed) + ' review 16 checks passed.');
if (failed) process.exitCode = 1;
