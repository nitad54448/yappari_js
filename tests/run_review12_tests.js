/* Run with:  node tests/run_review12_tests.js
 * Regression checks for the fixes of review 12 (readers, start values, DRT, statistics, undo, plots). */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const root = path.join(__dirname, '..');
['js/core/namespace.js', 'js/core/units.js', 'js/core/elements.js', 'js/core/circuit.js', 'js/core/linalg.js', 'js/core/fit.js',
 'js/core/globalfit.js', 'js/core/dataops.js', 'js/core/drt.js', 'js/core/kk.js', 'js/core/modelrank.js', 'js/io/readers.js', 'js/io/writers.js', 'js/state.js']
  .forEach(f => vm.runInThisContext(fs.readFileSync(path.join(root, f), 'utf8'), { filename: f }));
const Y = globalThis.Y, R = Y.readers;
let passed = 0, failed = 0;
function test(name, fn) { try { fn(); passed++; console.log('ok ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n  ' + (e && e.message)); } }
const arr = a => Array.from(a);

// ---------------------------------------------------------------- readers
test('decimal commas between spaces, three digits before the comma and every value positive', () => {
  const text = '2000,5 153,2 249,8\n800,5 163,4 259,6\n400,5 183,8 279,4\n200,5 213,2 299,8\n';
  [R.auto(text, 'a.txt'), R.threeColumns(text, 'a.txt', 'auto'), R.threeColumns('f Zr -Zi\n' + text, 'a.txt', 'auto')].forEach((d, k) => {
    assert.deepEqual(arr(d[0].f), [2000.5, 800.5, 400.5, 200.5]);
    assert.deepEqual(arr(d[0].zr), [153.2, 163.4, 183.8, 213.2]);
    assert.deepEqual(arr(d[0].zi).map(Math.abs), [249.8, 259.6, 279.4, 299.8]);
    assert.deepEqual(d.warnings.filter(w => /value/.test(w)), [], 'reading ' + k);
  });
  // commas that separate the columns stay separators, with a space behind them or not, also with thousands grouped by a space
  assert.deepEqual(arr(R.auto('1000, 5, 3\n100, 6, 4\n', 'b.csv')[0].zr), [5, 6]);
  assert.deepEqual(arr(R.auto('1000,5,3\n100,6,4\n', 'b.csv')[0].zi), [3, 4]);
  assert.deepEqual(arr(R.auto('1 000,5 283.5,3.5\n100,6 283.5,4.5\n', 'b.csv')[0].zr), [5283.5, 6283.5]);
});
const sweeps = [[1000, 20], [100, 21], [10, 22], [1, 23], [1e5, 119], [1e4, 120], [1000, 121], [100, 122], [10, 123], [1, 124]];
test('a second sweep that starts at a higher frequency keeps its first points', () => {
  const body = sweeps.map(([f, z]) => f + '\t' + z + '\t-1').join('\n') + '\n';
  [R.auto('f/Hz\tZr/Ohm\tZi/Ohm\n' + body, 's.txt'), R.numericBlocks(body, 's.txt', 'auto')].forEach(d => {
    assert.deepEqual(d.map(x => arr(x.f)), [[1000, 100, 10, 1], [1e5, 1e4, 1000, 100, 10, 1]]);
    assert.deepEqual(d.map(x => arr(x.zr)), [[20, 21, 22, 23], [119, 120, 121, 122, 123, 124]]);
    assert.deepEqual(d.warnings.filter(w => /sweep/.test(w)), []);
  });
  // going up, and three sweeps
  const up = [1, 10, 100, 0.1, 1, 10, 100, 0.01, 0.1, 1, 10, 100].map((f, k) => f + '\t' + k + '\t-1').join('\n');
  assert.deepEqual(R.auto('f/Hz\tZr/Ohm\tZi/Ohm\n' + up, 's.txt').map(x => arr(x.f)), [[1, 10, 100], [0.1, 1, 10, 100], [0.01, 0.1, 1, 10, 100]]);
  // up and down: split where the first frequency comes back, as before
  const ud = [1, 10, 100, 1000, 100, 10, 1].map((f, k) => f + '\t' + k + '\t-1').join('\n');
  assert.deepEqual(R.auto('f/Hz\tZr/Ohm\tZi/Ohm\n' + ud, 's.txt').map(x => arr(x.f)), [[1, 10, 100, 1000], [100, 10, 1]]);
});
test('LabOne: a chunk number that comes again is another sweep', () => {
  const part = (ts, k, q) => ['frequency;1000;100;10', 'grid;1000;100;10', 'realz;' + [1, 2, 3].map(v => v + k).join(';'), 'imagz;-1;-2;-3'].map(l => [q ? '"0"' : '0', ts, 3, l].join(';')).join('\n') + '\n';
  const head = 'chunk;timestamp;size;fieldname\n';
  const d = R.auto(head + part(11, 0) + part(22, 10) + part(33, 20), 'j.csv');
  assert.deepEqual(d.map(x => x.name), ['j_0', 'j_0_2', 'j_0_3']);
  assert.deepEqual(d.map(x => arr(x.zr)), [[1, 2, 3], [11, 12, 13], [21, 22, 23]]);
  assert(d.warnings.some(w => /same chunk number \(0\)/.test(w)), d.warnings.join());
  const one = R.auto(head + part(11, 0, true), 'j.csv');
  assert.deepEqual([one[0].name, one.warnings.length], ['j_0', 0]);
  // a field that is there twice in one sweep (grid) makes no second sweep
  const twice = R.auto(head + part(11, 0) + '0;11;3;grid;1000;100;10\n', 'j.csv');
  assert.deepEqual([twice.length, twice.warnings.length], [1, 0]);
});
test('VersaStudio: a segment without its end is read, and told', () => {
  const seg = (n, k, end) => '<Segment' + n + '>\nDefinition=Point, Frequency (Hz), Zreal, Zimag, Extra\n' + [1000, 100, 10].map((f, i) => [i, f, k + i, -1 - i, 7].join(',')).join('\n') + '\n' + (end ? '</Segment' + n + '>\n' : '');
  const whole = R.auto(seg(1, 1, true) + seg(2, 11, true), 'v.par');
  assert.deepEqual([whole.length, whole.warnings.length], [2, 0]);
  const open = R.auto(seg(1, 1, true) + seg(2, 11, false), 'v.par');
  assert.deepEqual(open.map(x => arr(x.zr)), [[1, 2, 3], [11, 12, 13]]);
  assert(open.warnings.some(w => /^The segment 2 has no end/.test(w)));
  assert.deepEqual(R.auto(seg(1, 1, false) + seg(2, 11, true), 'v.par').map(x => arr(x.zr)), [[1, 2, 3], [11, 12, 13]]);
  // cut inside a number: 13 became 1; that row is not read
  const cut = R.auto(seg(1, 1, true) + seg(2, 11, false).replace(/3,-3,7\n$/, ''), 'v.par');
  assert.deepEqual(arr(cut[1].zr), [11, 12]);
  assert.equal(cut.skipped, 1);
});
test('several sweeps read as one dataset are told', () => {
  const f6 = [1000, 100, 10, 1000, 100, 10], told = d => d.warnings.filter(w => /seems? to hold several sweeps/.test(w)).length;
  const table = (head, f, more) => head + '\n' + f.map((x, k) => [x, k + 1, 1].concat(more ? [more] : []).join('\t')).join('\n') + '\n';
  const mpt = 'EC-Lab ASCII FILE\nNb header lines : 4\n\n' + table('freq/Hz\tRe(Z)/Ohm\t-Im(Z)/Ohm\tcycle number', f6, '1.000');
  const m = R.auto(mpt, 'a.mpt');
  assert.deepEqual([m.length, told(m)], [1, 1]);
  assert.equal(told(R.auto(table('f/Hz\tZr/Ohm\tZi/Ohm\tchunk', f6, '0'), 'a.txt')), 1);
  assert.equal(told(R.threeColumns(table('', f6), 'a.txt', 'auto')), 1);
  assert.equal(told(R.threeColumns(table('', [1000.01, 100.01, 10.01, 1000.02, 100.02, 10.02]), 'a.txt', 'auto')), 1);
  assert.equal(told(R.threeColumns(table('', [1000, 1000, 100, 100, 10, 10]), 'a.txt', 'auto')), 1);
  // one sweep, one with a point measured twice, one with a gap, and Save data are not
  [[1000, 100, 10, 1], [1000, 300, 100, 100, 30, 10, 3], [1e6, 1e5, 10, 1, 0.1, 0.01]].forEach(f => assert.equal(told(R.threeColumns(table('', f), 'a.txt', 'auto')), 0, f.join()));
  const n = f6.length, ds = { name: 'up and down', f: Float64Array.from(f6), zr: new Float64Array(n).fill(5), zi: new Float64Array(n).fill(-1), mask: new Uint8Array(n), p: {}, fit: {} };
  assert.equal(told(R.auto(Y.writers.dataText([ds], { sep: 'tab' }), 'x.txt')), 0);
});

// ---------------------------------------------------------------- start values from the data
let seed = 1;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const gauss = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());
const freqs = (a, b, n) => Float64Array.from({ length: n }, (_, k) => a * Math.pow(b / a, k / (n - 1)));
const compile = cdc => Y.circuit.compile(Y.circuit.parse(cdc));
function spectrum(cdc, f, p, noise) {
  const z = Y.circuit.impedance(compile(cdc), f, Float64Array.from(p));
  for (let k = 0; noise && k < f.length; k++) { const m = Math.hypot(z.re[k], z.im[k]); z.re[k] += noise * m * gauss(); z.im[k] += noise * m * gauss(); }
  return { f, zr: z.re, zi: z.im };
}
function fitFrom(cdc, d, p) {
  const ps = compile(cdc).params.map(x => Y.paramDefault(x.kind, x.pi));
  return Y.fit.run({ id: 1, cdc, f: d.f, zr: d.zr, zi: d.zi, p: Float64Array.from(p), fit: Uint8Array.from(ps, x => x.fit ? 1 : 0), lo: Float64Array.from(ps, x => x.min), hi: Float64Array.from(ps, x => x.max), method: 'TRDL', weight: 'mod2', maxIter: 2500, tol: 1e-12 });
}
const starts = (cdc, d) => { const pr = compile(cdc), v = Y.dataStarts(pr, d.f, d.zr, d.zi, d.mask); return pr.params.map((x, j) => v[j] != null ? v[j] : Y.paramDefault(x.kind, x.pi).def); };
test('fits from the start values reach the best minimum, from mΩ to 100 MΩ', () => {
  const f = freqs(0.1, 1e6, 57), lu = (a, b) => a * Math.pow(b / a, rnd()), q = (R, w, n) => 1 / (R * Math.pow(w, n));
  const T = { 'R1(R2Q1)(R3Q2)': (s, w, v) => [.1 * s, s, q(s, w, .85), .85, 2 * s, q(2 * s, v, .9), .9], 'R1(Q1[R2W1])': (s, w, v) => [.1 * s, q(s, w, .9), .9, s, s * Math.sqrt(v)],
    'L1R1(R2Q1)': (s, w) => [.02 * s / 6.3e6, .1 * s, s, q(s, w, .9), .9], 'R1(Q1R2)(L1R3)': (s, w, v) => [.1 * s, q(s, w, .9), .9, s, s / v, s], 'R1(Q1[R2Ws1])': (s, w, v) => [.1 * s, q(s, w, .9), .9, s, s * Math.sqrt(v), 1 / Math.sqrt(v)],
    'R1(Q1[R2Wo1])': (s, w, v) => [.1 * s, q(s, w, .9), .9, s, s * Math.sqrt(v), 1 / Math.sqrt(v)], 'R1(R2Q1)G1': (s, w, v) => [.1 * s, s, q(s, w, .9), .9, s, 1 / v], 'R1(R2Q1)Q2': (s, w, v) => [.1 * s, s, q(s, w, .9), .9, q(s, v, .8), .8] };
  let bad = 0, all = 0; const worst = [];
  Object.keys(T).forEach((cdc, c) => { for (let s = 0; s < 15; s++) {
    seed = 7919 * (s + 1) + c; for (let k = 0; k < 5; k++) rnd();
    const w = lu(1e3, 1e6), p = T[cdc](lu(1e-3, 1e8), w, lu(3, w / 30)), d = spectrum(cdc, f, p, 0.005), best = fitFrom(cdc, d, p), r = fitFrom(cdc, d, starts(cdc, d)); all++;
    if (!(r.ok && r.chi2red < 1.01 * best.chi2red)) { bad++; worst.push(cdc + ' ' + p.map(x => x.toPrecision(3))); }
  } });
  assert(bad <= 2, bad + ' of ' + all + ' in a wrong minimum: ' + worst.join('; '));
});
test('start values: arcs of their own, the mask, the values of the user, no data', () => {
  const cdc = 'R1(R2Q1)(R3Q2)', d = spectrum(cdc, freqs(0.1, 1e6, 57), [10, 100, 1e-6, .9, 100, 1e-3, .9]), v = starts(cdc, d);
  assert(Math.abs(v[0] / 10 - 1) < 0.1 && Math.abs(v[1] / 100 - 1) < 0.05 && v[1] === v[4], v.join());
  assert(v[2] > 2e-7 && v[2] < 5e-6 && v[5] > 2e-4 && v[5] < 5e-3 && v[3] === 0.9, v.join());
  // a point left out of the fits does not count
  const m = { f: d.f, zr: d.zr.slice(), zi: d.zi, mask: new Uint8Array(57) }; m.zr[20] = 1e6; m.mask[20] = 1;
  assert.deepEqual(starts(cdc, m).map(x => +x.toPrecision(2)), v.map(x => +x.toPrecision(2)));
  // start values set by the user, and an n that is not fitted, stay
  Y.elementOverrides = { R: [{ def: 7 }], Q: [null, { fit: false }] };
  try { const u = starts(cdc, d); assert.deepEqual([u[0], u[1], u[3], u[6]], [7, 7, 1, 1]); assert(u[2] !== v[2]); } finally { Y.elementOverrides = {}; }
  assert.deepEqual(Y.dataStarts(compile(cdc), new Float64Array(0), [], []), Array(7).fill(null));
  assert.deepEqual(Y.dataStarts(compile('R1'), [1, 2], [5, 5], [0, 0]), [5]);
  // R1 is in series, R2 in the arc, whatever the order in the code
  assert.deepEqual(starts('(R1Q1)R2', d).map((x, j) => j === 0 ? x > 150 : j === 3 ? x < 11 : true), [true, true, true, true]);
});

// ---------------------------------------------------------------- DRT
test('the DRT tells a blocking electrode, a cut-off arc and small peaks', () => {
  const f = freqs(0.1, 1e5, 49), o = { method: 'tikhonov', source: 'both', lambda: 1e-3 }, D = (c, p, n) => Y.drt.compute(spectrum(c, f, p, n), o); seed = 5;
  const good = D('R1(R2Q1)(R3Q2)', [20, 100, 1e-6, .9, 100, 1e-3, .9], 0.005);
  assert.deepEqual([good.poor, good.open.low, good.open.high], [false, false, false]);
  assert.deepEqual(good.peaks.map(p => p.small), good.peaks.map(p => p.share < 0.05)); assert(good.peaks.some(p => p.small));
  const block = D('R1(R2Q1)Q2', [50, 200, 1e-6, .9, 1e-4, .9]); assert(block.poor && block.open.low && block.err > 0.1 && Math.abs(block.rinf / 50 - 1) < 0.01);
  const cut = D('R1(R2Q1)', [20, 500, 2e-3, .9], 0.005); assert(cut.open.low && !cut.open.high && !cut.poor);
  const fast = D('R1(R2C1)', [20, 100, 1e-8], 0.005); assert(fast.open.high && !fast.open.low);
});

// ---------------------------------------------------------------- global fit: standard errors with a parameter on a limit
test('a global fit counts a parameter on a limit as a single fit does', () => {
  const cdc = 'R1(R2Q1)(R3C1)', p = [20, 100, 1e-5, .9, 60, 1e-3], names = Y.circuit.compile(Y.circuit.parse(cdc)).names, f = freqs(0.1, 1e5, 40), top = names.map(n => n === 'R3' ? 55 : 1e9);
  seed = 21; const sets = [0, 1].map(id => Object.assign({ id, p: p.slice() }, spectrum(cdc, f, p, 0.01)));
  const job = (shared, list) => ({ cdc, fit: names.map(() => 1), shared: names.map(() => shared), lo: names.map(n => n[0] === 'n' ? .3 : 1e-12), hi: names.map((n, j) => n[0] === 'n' ? 1 : top[j]), weight: 'mod2', method: 'LMB', maxIter: 500, tol: 1e-12, sets: list });
  const one = s => { const r = Y.fit.run(Object.assign({}, job(0, []), s, { p: Float64Array.from(s.p, (v, j) => Math.min(v, top[j])) })); assert(r.ok, r.msg); return r; };
  const near = (a, b, what) => names.forEach((n, j) => assert(n === 'R3' ? !(a[j] > 0) && !(b[j] > 0) : Math.abs(a[j] / b[j] - 1) < 2e-2, what + ' ' + n + ' ' + a[j] + ' ' + b[j]));
  // every parameter local: each variance is the larger of two, that of the residuals of the dataset (as in its single fit) and that of (JᵀJ)⁻¹ with the χ²red
  // of both datasets (the single fit has its own there). So each error lies between that of the single fit and that one times √(χ²red of both / its own)
  const loc = Y.globalFit.run(job(0, sets)); assert(loc.ok, loc.msg);
  sets.forEach((s, i) => {
    const r = one(s), k = Math.sqrt(loc.chi2red / r.chi2red); assert(r.atBound[names.indexOf('R3')]);
    names.forEach((n, j) => { const a = loc.sets[i].se[j], b = r.se[j]; assert(n === 'R3' ? !(a > 0) && !(b > 0) : a / b > Math.min(1, k) - 2e-2 && a / b < Math.max(1, k) + 2e-2, 'local ' + n + ' ' + a + ' ' + b + ' ' + k); });
  });
  // the same spectrum twice, every parameter local: the χ²red of both is that of one, and the errors are those of the single fit
  const twin = Y.globalFit.run(job(0, [sets[0], Object.assign({}, sets[0], { id: 7 })])); assert(twin.ok, twin.msg);
  twin.sets.forEach(s => near(s.se, one(sets[0]).se, 'local, the same spectrum twice'));
  // the same spectrum twice, every parameter shared: the errors of a single fit of all these points together
  const twice = key => Float64Array.from([...sets[0][key], ...sets[0][key]]);
  const two = Y.globalFit.run(job(1, [sets[0], Object.assign({}, sets[0], { id: 7 })])), r = one(Object.assign({}, sets[0], { f: twice('f'), zr: twice('zr'), zi: twice('zi') }));
  assert(two.ok && two.sets[0].atBound[names.indexOf('R3')], two.msg);
  near(two.sets[0].se, r.se, 'shared');
});

// ---------------------------------------------------------------- how far the curve is from the points
test('the misfit is the rms of |ΔZ|/|Z| for every weight, and a converged fit far from the points is not good', () => {
  const S = Y.state; S.setModel(Y.circuit.parse('R1(R2Q1)'), { quiet: true }); seed = 9;
  const d = S.makeDataset(Object.assign({ name: 'a' }, spectrum('R1(R2Q1)', freqs(0.1, 1e5, 40), [20, 100, 1e-5, .9], 0.01))); d.mask[3] = 1; d.zr[3] = 1e5;
  assert.equal(S.misfit(d), null); assert.equal(S.misfitText(d), '—'); assert.equal(S.poorFit(d), false);
  ['mod2', 'mod', 'unit'].forEach(w => {
    S.S.settings.weight = w; const job = S.jobFor(d, S.bounds()); S.applyResult(d, Y.fit.run(job), S.jobMeta(job));
    const z = S.calcFor(d); let s = 0; for (let k = 0; k < 40; k++) if (!d.mask[k]) s += ((z.re[k] - d.zr[k]) ** 2 + (z.im[k] - d.zi[k]) ** 2) / (d.zr[k] ** 2 + d.zi[k] ** 2);
    assert(Math.abs(S.misfit(d) / Math.sqrt(s / 39) - 1) < 1e-6, w + ' ' + S.misfit(d) + ' ' + Math.sqrt(s / 39)); assert(S.misfit(d) > 0.008 && S.misfit(d) < 0.02 && !S.poorFit(d), w);
  });
  S.S.settings.weight = 'mod2'; assert(!('misfit' in d.stats));
  d.stats = Object.assign({}, d.stats, { weight: 'mod2', chi2w: 39 * 0.0121 }); assert(S.poorFit(d)); assert.equal(S.misfitText(d), '11 %');
  d.stats = Object.assign({}, d.stats, { weight: 'sigma', chi2red: 1 }); assert.equal(S.poorFit(d), false);
});

// ---------------------------------------------------------------- files written
test('a name that ends with separators comes back whole, in quotes in the file; a spreadsheet may add its empty fields', () => {
  const W = Y.writers, names = ['plain', 'a,,', 'b;;', 'c,', 'say "x",,', 'd;'], S = Y.state;
  const list = names.map(name => S.makeDataset({ name, f: [100, 10, 1], zr: [1, 2, 3], zi: [-1, -2, -3] }));
  for (const sep of ['tab', 'comma', 'semicolon']) {
    const text = W.dataText(list, { sep, dec: 'point' }, () => null);
    assert.deepEqual(R.auto(text, 'x.txt').map(d => d.name), names, sep);
    assert(text.includes('#dataset plain\n') || text.includes('#dataset plain\r\n')); assert(text.includes('"#dataset a,,"'));
    // as a spreadsheet writes it: a line with the separator in quotes, two empty fields behind every short line
    const c = { comma: ',', semicolon: ';' }[sep]; if (!c) continue;
    const saved = text.split(/\r?\n/).map(l => /^"?#/.test(l) ? (l[0] !== '"' && l.includes(c) ? '"' + l.replace(/"/g, '""') + '"' : l) + c + c : l).join('\n');
    assert.deepEqual(R.auto(saved, 'x.csv').map(d => d.name), names, sep + ', from a spreadsheet');
  }
});

// ---------------------------------------------------------------- commands, with a page that has only the status bar
const said = [], offers = []; let typedOk = true, applied = 0;
globalThis.document = { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] };
globalThis.requestAnimationFrame = () => 0; globalThis.performance = globalThis.performance || { now: () => 0 };
Y.ui = { guard: f => f, fault() {}, esc: String, able() {}, progress() {}, offerUndo() {}, offer: (label, name) => { offers.push([label, name]); }, status() {}, log() {},
         sentence: t => { t = t.charAt(0).toUpperCase() + t.slice(1); return /[.!?…]$/.test(t) ? t : t + '.'; }, parseNum: Number,
         toast: (text, kind) => { said.push([text, kind]); } };
Y.plots = { fmtF: f => f + ' Hz', refresh() {}, nearestPoint: (ds, f) => arr(ds.f).reduce((b, v, k) => ds.mask[k] || (b >= 0 && Math.abs(Math.log(v / f)) >= Math.abs(Math.log(ds.f[b] / f))) ? b : k, -1) };
let side = 'datasets';
Y.app = { fitMode: () => 'single', side: () => side, showSide() {} }; Y.modelEditor = { takeTyped: () => { applied++; return typedOk; } };
Y.pool = { fitMany: (jobs, one) => { const res = jobs.map(j => Y.fit.run(j)); res.forEach((r, i) => { r.id = jobs[i].id; one(r, i); }); return { promise: Promise.resolve(res), stopped: () => false }; } };
['js/history.js', 'js/ui/commands.js'].forEach(f => vm.runInThisContext(fs.readFileSync(path.join(root, f), 'utf8'), { filename: f }));
const S12 = Y.state.S, C12 = Y.cmd, last = () => said[said.length - 1];
const load12 = raws => { Y.state.clearAll(); const l = Y.state.addDatasets(raws); Y.state.selectIds(l.map(d => d.id)); said.length = offers.length = 0; return l; };
const full = name => ({ name, f: [1000, 100, 10, 1], zr: [1, 2, 3, 4], zi: [-1, -2, -2, -1] }), few = name => ({ name, f: [10, 1], zr: [1, 2], zi: [-1, -1] });

test('Spline and Smooth leave out the datasets they cannot treat, and name them', () => {
  load12([full('a'), few('b'), full('c')]); const undo = Y.history.why();
  C12.runCommand('spline>>16'); assert.deepEqual(S12.datasets.map(d => d.name), ['sp_a', 'sp_c', 'a', 'b', 'c']);
  assert.deepEqual(last(), ['Spline on 16 log-spaced frequencies: 2 new datasets named sp_…. Not made for b: spline needs at least 3 distinct frequencies.', 'warn']);
  load12(['b1', 'b2', 'b3', 'b4'].map(few)); const n = S12.datasets.length;
  C12.runCommand('smooth>>2&2'); assert.equal(S12.datasets.length, n); assert.equal(last()[1], 'err');
  assert.equal(last()[0], 'Savitzky–Golay smoothing. Not made for b1, b2, b3 … (4 datasets): smoothing needs at least 3 points.');
  load12([full('a')]); C12.runCommand('spline>>16'); assert.deepEqual(last(), ['Spline on 16 log-spaced frequencies: 1 new dataset named sp_….', 'ok']);
});
test('a label that is there already is told, and takes no restore point', () => {
  const [a, b] = load12([full('a'), full('b')]), points = () => Y.history.count();
  C12.addLabels(100); assert.deepEqual([arr(a.notes), arr(b.notes)], [[100], [100]]); assert.match(last()[0], /^Labelled the point nearest to 100 Hz in 2 datasets\.$/);
  const was = points(); C12.addLabels(110); assert.equal(last()[0], 'The point nearest to 110 Hz already has its label in the 2 selected datasets.'); assert.equal(points(), was);
  b.notes = []; C12.addLabels(100); assert.match(last()[0], /in 1 dataset\.$/); assert.equal(points(), was + 1); assert.deepEqual(arr(a.notes), [100]);
  Y.history.undo(); assert.deepEqual([arr(Y.state.byId(a.id).notes), arr(Y.state.byId(b.id).notes || [])], [[100], []], 'the labels before the change are kept');
  Y.state.selected().forEach(d => { d.mask.fill(1); }); C12.addLabels(100); assert.equal(last()[0], 'The selected datasets have no point to label.');
});
const later = [];
later.push(['an exponent n of a CPE above 1 by more than twice its error is told', async () => {
  Y.state.setModel(Y.circuit.parse('R1(R2Q1)')); const f = freqs(1, 1e5, 40); seed = 3;
  const [a] = load12([Object.assign({ name: 'a' }, spectrum('R1(R2Q1)', f, [20, 100, 1e-6, 1.08], 0.003))]); await C12.fitSelected();
  assert(a.p.Q1_n > 1.05, a.p.Q1_n); assert.deepEqual(Y.state.overOne(a), ['Q1_n']);
  assert.deepEqual([/^Q1_n is above 1, which no passive element can have: set the upper limit to 1 in Settings, or try another circuit\. Fit of a: misfit /.test(last()[0]), last()[1]], [true, 'warn'], last()[0]);
  const st = a.stats; a.stats = Object.assign({}, st, { se: Object.assign({}, st.se, { Q1_n: 5 }) }); assert.deepEqual(Y.state.overOne(a), [], 'within its error');
  a.stats = Object.assign({}, st, { se: Object.assign({}, st.se, { Q1_n: null }) }); assert.deepEqual(Y.state.overOne(a), ['Q1_n'], 'on its limit, without an error');
  a.stats = st; a.fit.Q1_n = false; assert.deepEqual(Y.state.overOne(a), [], 'a value the user holds fixed'); a.stats = null; a.fit.Q1_n = true; assert.deepEqual(Y.state.overOne(a), []);
}]);
later.push(['a fit takes the circuit typed first, waits when it cannot be used, and offers its values', async () => {
  Y.state.setModel(Y.circuit.parse('R1(R2C1)')); const [d] = load12([full('a')]); applied = 0;
  typedOk = false; await C12.fitSelected(); assert.equal(applied, 1); assert.equal(d.stats, null); assert.equal(offers.length, 0);
  typedOk = true; await C12.fitSelected(); assert(d.stats && d.stats.ok); assert.deepEqual(offers.map(o => o[0]), ['Show parameters']); assert(offers[0][1].startsWith('Show parameters'), 'the name starts with the label');
  side = 'params'; await C12.fitSelected(); assert.equal(offers.length, 1, 'nothing offered when the values are on screen'); side = 'datasets';
}]);

(async () => {
for (const [name, fn] of later) { try { await fn(); passed++; console.log('ok ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n  ' + (e && e.message)); } }
console.log(passed + ' of ' + (passed + failed) + ' review 12 checks passed.');
process.exitCode = failed ? 1 : 0;
})();
