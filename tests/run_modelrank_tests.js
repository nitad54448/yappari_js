/* Run with: node tests/run_modelrank_tests.js. Bayesian ranking of the model search (js/core/modelrank.js). */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
function load(f) { vm.runInThisContext(fs.readFileSync(path.join(__dirname, '..', 'js', f + '.js'), 'utf8'), { filename: f }); }
['core/namespace', 'core/units', 'core/elements', 'core/circuit', 'core/linalg', 'core/fit', 'core/dataops', 'core/modelrank', 'ui/model_search'].forEach(load);
const Y = globalThis.Y, R = Y.modelRank, M = Y.modelSearch;
let checks = 0;
function test(name, fn) { fn(); checks++; console.log('PASS ' + name); }
const allowed = Object.fromEntries(Object.keys(Y.elements).map(k => [k, true]));
let seed = 5; const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const gauss = () => Math.sqrt(-2 * Math.log(rnd() || 1e-300)) * Math.cos(2 * Math.PI * rnd());
function spectrum(cdc, p, f, noise) {
  const prog = Y.circuit.compile(Y.circuit.parse(cdc)), z = Y.circuit.impedance(prog, f, Float64Array.from(p));
  const m = k => Math.hypot(z.re[k], z.im[k]);
  return { f, zr: Float64Array.from(z.re, (v, k) => v + noise * m(k) * gauss()), zi: Float64Array.from(z.im, (v, k) => v + noise * m(k) * gauss()) };
}
// best of a few seeded searches of one circuit, ranked as in the dialog
function search(cdc, d, metric, n) {
  const c = M.candidate(cdc, allowed, Y.circuit.elements(Y.circuit.parse(cdc)).length), item = M.newItem(c, 99);
  for (const j of M.jobs(c, d, { method: 'TRDL', weight: 'mod2', maxIter: 2500, tol: 1e-12 }, item.rng, n || 8, metric.ranges))
    M.consider(item, M.assess(c, Y.fit.run(j), d, metric), { reject: '', notes: [] });
  return item.best;
}

test('canonical codes ignore numbering, order, grouping and reducible repeats', () => {
  const k = s => R.canon(Y.circuit.parse(s, { number: false }));
  assert.equal(k('R(RQ)'), k('(QR)R')); assert.equal(k('R(RQ)'), k('R1(Q1R2)'));
  assert.equal(k('R(RC)RR'), k('R(RC)')); assert.equal(k('(RR[RC])'), k('(R[RC])'));
  assert.notEqual(k('R(QQ)'), k('R(Q)')); assert.notEqual(k('R(RC)(RC)'), k('R(C[R(RC)])'));
  assert.equal(R.elementKey(Y.circuit.parse('R(C[R(RC)])')), R.elementKey(Y.circuit.parse('R(RC)(RC)')));
});

test('the shipped catalog/priors.txt reads without warnings', () => {
  const pr = R.parsePriors(fs.readFileSync(path.join(__dirname, '..', 'catalog', 'priors.txt'), 'utf8'));
  assert.deepEqual(pr.warnings, []);
  assert(pr.listed >= 300, pr.listed + ' circuits');
  const w = s => R.weightOf(pr, R.canon(Y.circuit.parse(s)));
  assert(w('R(RQ)') > w('R(RQ)(RQ)') && w('R(RQ)(RQ)') > w('R(C[RW])') && w('R(C[RW])') > w('(RQ)(RQ)') && w('(RQ)R') === w('R(RQ)'));
  // circuits that nobody published weigh far less than any published one, the odder and larger the less
  for (const s of ['(QQQQQ)', 'QQQQQ', '(Q[(QQ)QQ])', '(QQ)(QQ)Q', 'R(QQ)(QQ)', 'R(LQ)(QW)(RC)', '(LC[LW])Q']) assert(w(s) < 0.01, s + ' ' + w(s));
  assert(w('(QQQQQ)') < 1e-3 && w('(QQQQQ)') > 0 && w('(QQQQQQ)') < w('(QQQQQ)'));
  const five = fs.readFileSync(path.join(__dirname, '..', 'catalog', 'models_5_elements.txt'), 'utf8').split(/\r?\n/).filter(Boolean);
  let listed = 0, other = 0;
  five.forEach(c => { const k = R.canon(Y.circuit.parse(c)), x = R.weightOf(pr, k); if (pr.circuits[k]) listed += x; else { other += x; assert(x <= 0.5, c + ' ' + x); } });
  assert(other < listed / 3, 'listed 5-element circuits ' + listed + ', all others together ' + other);
  assert.equal(pr.params.Q_n.type, 'normal'); assert.equal(pr.params['*'].k, 2);
});

test('prior file: bad lines reported and skipped, duplicate canonical warned, weight 0 excludes', () => {
  const pr = R.parsePriors('default\t2\ncircuit\tR(RQ)\t0\ncircuit\t(QR)R\t5\ncircuit\tR(XQ)\t3\ncircuit  RC  -1\nparam\tQ_n\tnormal\t0.9\t0\nparam\tZ\twindow\t2\nfoo\tbar\n');
  assert.equal(pr.defaultWeight, 2); assert.equal(R.weightOf(pr, R.canon(Y.circuit.parse('(QR)R'))), 5);
  assert.equal(pr.listed, 1, 'canonical duplicate not counted twice');
  assert.equal(pr.warnings.length, 6); assert(pr.warnings.some(w => /duplicate circuit/.test(w)));
  const pr0 = R.parsePriors('circuit\tR(RQ)\t0\n');
  assert.equal(R.logPrior(pr0, R.canon(Y.circuit.parse('(QR)R'))), -Infinity);
  assert.equal(pr.params.Q_n.sd, 0.15, 'built-in kept');
});

test('circuits that are not listed: weight by size, times the rules, up to the maximum', () => {
  const pr = R.parsePriors('default\t3\nunlisted\t2\t0.2\nunlisted\t4\t0.01\nunlisted\tmax\t0.5\nrule\tR\t10\nrule\tC_beside_C\t0.5\nrule\tL_parallel\t0\nrule\tno_series_R\t0.1\ncircuit\tRC\t7\n');
  assert.deepEqual(pr.warnings, []);
  const w = s => R.weightOf(pr, R.canon(Y.circuit.parse(s))), near = (a, b, m) => assert(Math.abs(a - b) < 1e-12, m + ' ' + a);
  assert.equal(w('RC'), 7); near(w('L'), 0.3, 'no line for so few elements: default');
  near(w('QW'), 0.02, 'no series R'); near(w('RQW'), 0.5, 'maximum'); near(w('(CQ)W'), 0.01, 'size 3 takes the line of 2');
  near(w('R(C[QW])'), 0.1, 'R'); near(w('R(QCW)'), 0.05, 'Q beside C'); near(w('(QQQQQ)'), 0.01 * 0.1 / 16, 'larger than the last line');
  assert.equal(w('R(QLW)'), 0, 'a factor 0 excludes'); assert(w('R(LR)Q') > 0, '(LR) is not excluded');
  assert.equal(R.parsePriors('unlisted\t0\t1\nunlisted\t2\nunlisted\t3\t-1\nrule\tfoo\t1\nrule\tR\t\nrule\tconstructor\t1\n').warnings.length, 6);
  const f = R.structure(Y.circuit.parse('LR(QQ[RWo])(R[RW])(LR)'));
  assert.deepEqual([f.elements, f.R, f.L, f.Q, f.W, f.no_series_R, f.C_beside_C, f.L_parallel, f.parallel_without_C], [11, 5, 2, 2, 2, 0, 1, 0, 1]);
});

// Laplace evidence of a one-parameter model against direct integration over ln R (known σ, then unknown noise scale)
test('Laplace evidence matches numerical integration for one parameter', () => {
  const f = Y.dataops.logspace(1e4, 1, 30), d = spectrum('R', [100], f, 0.0), sr = new Float64Array(30).fill(2), si = new Float64Array(30).fill(2);
  for (let k = 0; k < 30; k++) { d.zr[k] += 2 * gauss(); d.zi[k] += 2 * gauss(); }
  const c = M.candidate('R', allowed, 1);
  for (const sigma of [true, false]) {
    const dd = sigma ? Object.assign({}, d, { sr, si }) : d, metric = M.scoring(dd, 'unit', 0, { mode: 'bayes', priors: R.builtin() });
    const res = Y.fit.run(Object.assign({ id: 0, cdc: 'R1', p: Float64Array.from([90]), fit: Uint8Array.from([1]), lo: Float64Array.from([1e-3]), hi: Float64Array.from([1e10]),
      method: 'TRDL', weight: 'unit', maxIter: 500, tol: 1e-14, hessian: true }, dd));
    const e = M.assess(c, res, dd, metric), m = 60;
    const pr = R.paramPrior(c.prog, res.p, 0, metric.priors, metric.ranges);
    let s = 0, h = 1e-4, peak = -Infinity; const vals = [];
    for (let x = Math.log(res.p[0]) - 0.2; x <= Math.log(res.p[0]) + 0.2; x += h) {
      let chi = 0; const Rv = Math.exp(x);
      for (let k = 0; k < 30; k++) { const a = (Rv - dd.zr[k]) * metric.wr[k], b = (0 - dd.zi[k]) * metric.wi[k]; chi += a * a + b * b; }
      const lnL = sigma ? -chi / 2 : -(m / 2) * Math.log(chi / metric.energy);
      const v = lnL - 0.5 * ((x - pr.mu) / pr.sd) ** 2 - Math.log(pr.sd) - 0.5 * Math.log(2 * Math.PI);
      vals.push(v); peak = Math.max(peak, v);
    }
    for (const v of vals) s += Math.exp(v - peak) * h;
    const direct = peak + Math.log(s);
    assert(Math.abs(e.lnZ - direct) < (sigma ? 0.01 : 0.03), (sigma ? 'known σ' : 'unknown scale (Student-t shape, Laplace error O(1/m))') + ': Laplace ' + e.lnZ + ' vs integral ' + direct);
  }
});

test('evidence prefers the true circuit to a simpler and a more complex one', () => {
  const f = Y.dataops.logspace(1e5, 1e-1, 51), d = spectrum('R(RC)(RC)', [20, 1000, 1e-6, 3000, 1e-3], f, 0.005);
  const metric = M.scoring(d, 'mod2', 0, { mode: 'bayes', priors: R.builtin() });
  const lw = {};
  for (const cdc of ['R(RC)', 'R(RC)(RC)', 'R(RC)(RC)(RC)', 'R(RQ)(RQ)']) lw[cdc] = search(cdc, d, metric).lw;
  console.log('  ln P:', Object.entries(lw).map(([k, v]) => k + ' ' + v.toFixed(1)).join(', '));
  assert(lw['R(RC)(RC)'] > lw['R(RC)'] + 10, 'misses an arc');
  assert(lw['R(RC)(RC)'] > lw['R(RC)(RC)(RC)'], 'an arc too many');
  assert(lw['R(RC)(RC)'] > lw['R(RQ)(RQ)'], 'two needless exponents');
});

test('Voigt and ladder forms merge into one class; a different circuit does not', () => {
  const f = Y.dataops.logspace(1e5, 1e-1, 51), d = spectrum('R(RC)(RC)', [20, 1000, 1e-6, 3000, 1e-3], f, 0.005);
  const metric = M.scoring(d, 'mod2', 0, { mode: 'bayes', priors: R.builtin() }), rows = [];
  const a = search('R(RC)(RC)', d, metric), b = search('R(C[R(RC)])', d, metric), c = search('R(RQ)(RC)', d, metric);
  R.addEntry(rows, a); R.addEntry(rows, b); R.addEntry(rows, c);
  const cls = rows.find(cl => cl.members.some(m => m.cdc === a.cdc));
  assert(cls.members.some(m => m.cdc === b.cdc), 'ladder merged with Voigt');
  assert(!cls.members.some(m => m.cdc === c.cdc), 'different elements stay apart');
  const mean = R.logAddExp(a.lnZ, b.lnZ) - Math.log(2), wmax = Math.max(a.lw - a.lnZ, b.lw - b.lnZ);
  assert(Math.abs(cls.lw - (mean + wmax)) < 1e-9, 'class: highest prior, mean evidence');
  const dropped = []; const small = []; R.addEntry(small, a, 1, v => dropped.push(v)); R.addEntry(small, c, 1, v => dropped.push(v));
  assert(small.length === 1 && dropped.length === 1 && Math.abs(R.logTotal(small, dropped[0]) - R.logAddExp(a.lw, c.lw)) < 1e-9, 'classes leaving the table still count in the total');
  assert(R.addEntry(rows, Object.assign({}, a, { lw: a.lw + 1 })) && cls.rep.lw === a.lw + 1, 'better fit of a member replaces it');
});

test('a degenerate extra element costs evidence (Occam factor), BIC-like', () => {
  const f = Y.dataops.logspace(1e5, 1e-1, 51), d = spectrum('R(RQ)', [20, 1000, 1e-6, 0.85], f, 0.01);
  const metric = M.scoring(d, 'mod2', 0, { mode: 'bayes', priors: R.builtin() });
  const t = search('R(RQ)', d, metric), x = search('R(RQ)L', d, metric);
  assert(t.lw > x.lw + 1, 'R(RQ) ' + t.lw.toFixed(2) + ' vs R(RQ)L ' + x.lw.toFixed(2));
});

test('evidence supports fixed parameters via free indices and class tracks highest prior', () => {
  const f = Y.dataops.logspace(1e4, 1, 25), d = spectrum('R(RQ)', [50, 500, 1e-5, 1], f, 0.002);
  const res = Y.fit.run(Object.assign({ id: 0, cdc: 'R1(R2Q1)', p: Float64Array.from([45, 480, 1.2e-5, 1]),
    fit: Uint8Array.from([1, 1, 1, 0]), lo: Float64Array.from([1e-3, 1e-3, 1e-14, 0]), hi: Float64Array.from([1e10, 1e10, 1e5, 1.2]),
    method: 'TRDL', weight: 'mod2', maxIter: 500, tol: 1e-12, hessian: true }, d));
  assert.equal(res.free.length, 3);
  const metric = M.scoring(d, 'mod2', 0, { mode: 'bayes', priors: R.builtin() });
  const ev = R.evidence({ prog: Y.circuit.compile(Y.circuit.parse('R1(R2Q1)')), p: res.p, jtj: res.jtj, free: res.free,
                          chi2: res.chi2w, m: 2 * f.length, sigma: false, energy: metric.energy }, metric.priors, metric.ranges);
  assert(ev && isFinite(ev.lnZ), 'evidence computed over the 3 free parameters');

  const rows = [], curve = new Float64Array(10).fill(1);
  R.addEntry(rows, { cdc: 'R1(C1[R2(R3C2)])', canon: '[R(C[R(CR)])]', key: 'C,C,R,R,R', weight: 0.5, lnZ: 100, lw: 100 + Math.log(0.5), rms: 1, curve, parameters: 5 });
  R.addEntry(rows, { cdc: 'R1(R2C1)(R3C2)', canon: '[R(CR)(CR)]', key: 'C,C,R,R,R', weight: 10, lnZ: 97, lw: 97 + Math.log(10), rms: 1, curve, parameters: 5 });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].rep.cdc, 'R1(C1[R2(R3C2)])', 'higher-lw form is rep');
  assert.equal(rows[0].weight, 10, 'class prior is the highest prior among equivalent forms');
  assert.equal(rows[0].priorCanon, '[R(CR)(CR)]');
});

test('correlated residuals: share of independent points', () => {
  const n = 200, white = Float64Array.from({ length: 2 * n }, gauss), smooth = Float64Array.from({ length: 2 * n }, (_, i) => Math.sin((i >> 1) / 15) + (i & 1));
  assert(Math.abs(R.correlation(white)) < 0.2 && R.correlation(smooth) > 0.9, R.correlation(white) + ' ' + R.correlation(smooth));
  assert.equal(R.independentShare(-0.3), 1); assert.equal(R.independentShare(0), 1); assert(Math.abs(R.independentShare(0.5) - 1 / 3) < 1e-12);
  assert.equal(R.correlation(new Float64Array(6)), 0);
  // the evidence is the same with share 1, and falls by (1 - share) ln L plus the wider posterior
  const f = Y.dataops.logspace(1e5, 1e-1, 51), d = spectrum('R(RQ)', [20, 1000, 1e-6, 0.85], f, 0.01);
  const metric = M.scoring(d, 'mod2', 0, { mode: 'bayes', priors: R.builtin() }), e = search('R(RQ)', d, metric);
  assert.equal(e.at(1), e.lnZ); assert(Math.abs(e.rho) < 0.35, 'random noise: rho ' + e.rho);
  const lnL = -51 * Math.log(e.chi2 / metric.energy);
  assert(e.at(0.2) > e.lnZ - 0.8 * lnL && e.at(0.2) < e.lnZ - 0.8 * lnL + 0.5 * 4 * Math.log(5) + 1e-6, 'share 0.2');
  // the order of the points in the file does not matter
  const o = Array.from(f, (_, i) => (i * 7) % 51), pick = a => Float64Array.from(o, i => a[i]), d2 = { f: pick(d.f), zr: pick(d.zr), zi: pick(d.zi) };
  const e2 = M.assess(M.candidate('R(RQ)', allowed, 3), e.result, d2, M.scoring(d2, 'mod2', 0, { mode: 'bayes', priors: R.builtin() }));
  assert(Math.abs(e2.rho - e.rho) < 1e-9);
});

test('ranking: a smooth misfit lowers the value of a better fit; random residuals change nothing', () => {
  // an unpublished circuit that fits better by 100 ln units against a published one
  const entry = (cdc, lnL, weight, chi2, rho) => ({ cdc, key: cdc, parameters: 5, rms: 1, curve: null, weight, chi2, rho, at: s => s * lnL });
  for (const [rho, first] of [[0, 'odd'], [0.9, 'known']]) {
    const T = R.ranking(100); T.add(entry('known', 900, 30, 2, 0.95)); T.add(entry('odd', 1000, 1e-5, 1, rho));
    assert.equal(T.rows[0].rep.cdc, 'odd'); assert.equal(T.settle(), rho > 0); assert.equal(T.settle(), false);
    assert.equal(T.rows[0].rep.cdc, first, 'rho ' + rho); assert.equal(T.rows.length, 2);
  }
  // more entries than are kept: the same table and total as from all of them
  const T = R.ranking(100), all = [];
  for (let i = 0; i < 5000; i++) { const e = entry('c' + i, 900 + 100 * rnd(), Math.exp(12 * rnd() - 9), 2 + rnd(), 0.5); all.push(e); T.add(e); }
  const last = entry('best', 1001, 1e-6, 1, 0.8); all.push(last); T.add(last); assert(T.settle());
  const want = all.map(e => [e.cdc, e.at(T.share) + Math.log(e.weight)]).sort((a, b) => b[1] - a[1]);
  assert.deepEqual(T.rows.map(r => r.rep.cdc), want.slice(0, 100).map(x => x[0]));
  const total = want.reduce((s, x) => R.logAddExp(s, x[1]), -Infinity);
  assert(Math.abs(R.logTotal(T.rows, T.other) - total) < 0.1, R.logTotal(T.rows, T.other) + ' ' + total);
});

console.log(checks + ' model ranking checks passed.');
