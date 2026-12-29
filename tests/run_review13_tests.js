/* Run with:  node tests/run_review13_tests.js
 * Regression checks for the fixes of review 13 (DRT, Kramers–Kronig test, Z-HIT, errors of dependent parameters, saving, undo, commands).
 * The readers are in run_units_tests.js (section 6b), the DRT tab in run_review11_tests.js. */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const root = path.join(__dirname, '..');
['js/core/namespace.js', 'js/core/units.js', 'js/core/elements.js', 'js/core/circuit.js', 'js/core/linalg.js', 'js/core/fit.js',
 'js/core/globalfit.js', 'js/core/dataops.js', 'js/core/drt.js', 'js/core/kk.js', 'js/core/modelrank.js', 'js/io/readers.js', 'js/io/writers.js', 'js/state.js']
  .forEach(f => vm.runInThisContext(fs.readFileSync(path.join(root, f), 'utf8'), { filename: f }));
const Y = globalThis.Y;
let passed = 0, failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('ok ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n  ' + (e && e.stack || e).toString().slice(0, 900)); } }
let seed = 11; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return (seed + .5) / 4294967296; }, gauss = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());
const grid = (a, b, n) => Array.from({ length: n }, (_, k) => 10 ** (Math.log10(a) + (Math.log10(b) - Math.log10(a)) * k / (n - 1)));
// a spectrum of a circuit, with noise in % of |Z|
function make(cdc, v, f, noise) {
  const z = Y.circuit.impedance(Y.circuit.compile(Y.circuit.parse(cdc)), f, Float64Array.from(v)), s = f.map((_, k) => Math.hypot(z.re[k], z.im[k]) * (noise || 0) / 100);
  return { name: 'a', f, zr: f.map((_, k) => z.re[k] + s[k] * gauss()), zi: f.map((_, k) => z.im[k] + s[k] * gauss()), mask: new Uint8Array(f.length) };
}
const job = (cdc, p, ds, more) => { const pr = Y.circuit.compile(Y.circuit.parse(cdc)); return Object.assign({ cdc, fit: pr.names.map(() => 1), lo: pr.params.map(q => Y.paramDefault(q.kind, q.pi).min), hi: pr.params.map(q => Y.paramDefault(q.kind, q.pi).max), weight: 'mod2', method: 'TRDL', maxIter: 500, tol: 1e-12, p }, ds, more); };

(async function () {
  // ---------------------------------------------------------------- DRT
  await test('the λ suggested for a dataset is that of the search, and finds the arcs in the noise', () => {
    const v = Y.drt.scanValues('tikhonov', Y.drt.SCAN);
    ['both', 're', 'im'].forEach((source, k) => {
      const ds = make('R(RQ)(RQ)', [10, 50, 1e-5, .9, 80, 1e-3, .9], grid(1e5, .1, 61), [0, .5, 2][k]), sc = Y.drt.scanner(ds, { method: 'tikhonov', source }, v); v.forEach((_, q) => sc.step(q));
      assert.equal(Y.drt.suggest(ds, { source }), v[Y.drt.bestIndex(sc.result, 'tikhonov')], source);
    });
    for (let k = 0; k < 5; k++) { const ds = make('R(RC)(RC)', [10, 100, 1e-5, 100, 1e-3], grid(1e5, .1, 61), 1), n = l => Y.drt.compute(ds, { method: 'tikhonov', source: 'both', lambda: l }).peaks.filter(p => !p.small).length; assert.equal(n(Y.drt.suggest(ds, {})), 2); }
    const st = Y.state.defaults(); assert.deepEqual([st.drtAuto, st.drtMethod], [true, 'tikhonov']); assert(v.some(l => Math.abs(Math.log10(l) - st.drtLambda) < 1e-9));
  });
  await test('−Zi that rises again at the lowest frequencies is told, a finished arc and an inductive loop are not', () => {
    const f = grid(1e5, .1, 61), D = (cdc, p, noise) => Y.drt.compute(make(cdc, p, f, noise), { method: 'tikhonov', source: 'both', lambda: .04 });
    // R2 = 70 with τ = 80 s: most of it lies below 0.1 Hz
    [0, .3].forEach(noise => { const r = D('R(RC)(RC)', [10, 70, 1e-5, 70, 80 / 70], noise); assert(r.open.rises && !r.poor && r.rpol < 100, 'Rpol ' + r.rpol); });
    for (let k = 0; k < 20; k++) assert(!D('R(RC)(RC)', [10, 70, 1e-5, 70, 1e-4], 1).open.rises);
    assert(!D('R(RC)', [10, 70, 1e-5], 0).open.rises); assert(!D('R(C[R(RL)])', [10, 1e-5, 50, 50, 20], 0).open.rises);
  });
  await test('Z-HIT gives the largest deviation in the middle and near the ends apart', () => {
    const r = Y.drt.zhit(make('R(RQ)', [20, 300, 1e-5, .85], grid(1e5, .1, 61), 0)), at = (x, i) => i ? x.f > 0.999 && x.f < 1.001e4 : x.f < 1 || x.f > 1e4;
    assert(r.ends.dev === r.max && r.ends.f === r.fmax && r.ends.dev > 3 * r.inner.dev, JSON.stringify([r.inner, r.ends])); assert(at(r.inner, true) && at(r.ends, false), JSON.stringify([r.inner, r.ends]));
    const two = Y.drt.zhit(make('R(RQ)', [20, 300, 1e-5, .85], grid(1e3, 10, 21), 0)); assert(two.ends); assert(!two.inner || Math.abs(two.inner.f / 100 - 1) < 1e-6);
  });
  // ---------------------------------------------------------------- Kramers–Kronig test
  await test('the Kramers–Kronig test accepts good data with few points per decade, and sees a drift', () => {
    [['R(RQ)', [20, 300, 1e-5, .85], 1e5, 10], ['R(RC)', [20, 300, 1e-6], 1e6, 1], ['R(C[RW])', [20, 1e-6, 300, 200], 1e5, 10]].forEach(([cdc, p, a, b]) => [3, 5].forEach(n => {
      const r = Y.kk.run(make(cdc, p, grid(a, b, Math.round(Math.log10(a / b) * n) + 1), 0), {}); assert(r.rms < 2e-3, cdc + ' ' + n + ': ' + r.rms); assert(Math.abs(r.perDecade - n) < 1e-9);
    }));
    const f = grid(1e4, .1, 26), ds = make('R(RQ)(RQ)', [20, 100, 1e-5, .9, 100, 1e-3, .85], f, .3), good = Y.kk.run(ds, {}).rms, t = f.map(x => .1 / x); ds.zr = ds.zr.map((v, k) => v * (1 + .3 * t[k])); ds.zi = ds.zi.map((v, k) => v * (1 + .3 * t[k]));
    assert(good < .005 && Y.kk.run(ds, {}).rms > 3 * good); assert.throws(() => Y.kk.run(ds, { M: 25 }), /too many for 26 distinct frequencies \(at most 24\)/);
  });
  // ---------------------------------------------------------------- errors of the parameters
  await test('parameters that the data cannot tell apart have no error, the others keep theirs', () => {
    const f = grid(1e5, .1, 50);
    for (let k = 0; k < 40; k++) {
      const ds = make('R(RQ)', [20, 250, 1e-5, .9], f, .5), x = 10 * 10 ** (-4 * rnd()), a = Y.fit.run(job('RR(RQ)', [x, 20 - x, 250, 1e-5, .9], ds)), b = Y.fit.run(job('R(RQ)', [20, 250, 1e-5, .9], ds));
      assert(!(a.se[0] >= 0) && !(a.se[1] >= 0), 'R1 = ' + x + ': ' + a.se); [2, 3, 4].forEach(j => assert(Math.abs(a.se[j] / b.se[j - 1] - 1) < .1, 'R1 = ' + x + ': ' + a.se + ' / ' + b.se));
    }
  });
  await test('the same in a global fit, with the two parameters shared, local, or one of each', () => {
    const f = grid(1e5, .1, 40);
    for (let k = 0; k < 4; k++) {
      const sets = [250, 400, 700].map(R => make('R(RQ)', [20, R, 1e-5, .9], f, .5)), x = 1 + 8 * rnd();
      const run = (cdc, p, shared) => { const r = Y.globalFit.run(job(cdc, p, {}, { method: 'LMB', shared, sets: sets.map((d, id) => ({ id, p: p.slice(), f: d.f, zr: d.zr, zi: d.zi })) })); assert(r.ok, r.msg); return r.sets; };
      const P = [x, 20 - x, 300, 1e-5, .9], one = shared => run('R(RQ)', [20, 300, 1e-5, .9], shared);
      [[[1, 1, 0, 1, 1], [1, 0, 1, 1]], [[1, 0, 0, 1, 1], [0, 0, 1, 1]], [[0, 0, 0, 1, 1], [0, 0, 1, 1]]].forEach(([two, ref]) => {
        const a = run('RR(RQ)', P, two), b = one(ref);
        a.forEach((s, i) => { assert(!(s.se[0] >= 0) && !(s.se[1] >= 0), two + ': ' + s.se); [2, 3, 4].forEach(j => assert(Math.abs(s.se[j] / b[i].se[j - 1] - 1) < .05, two + ': ' + s.se + ' / ' + b[i].se)); });
      });
    }
  });
  // ---------------------------------------------------------------- commands and undo, with a page that has only the status bar
  const said = [], lines = [], saved = []; let cut = null;
  globalThis.document = { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] }; globalThis.requestAnimationFrame = () => 0;
  Y.ui = { guard: f => f, fault() {}, esc: String, able() {}, progress() {}, offerUndo() {}, offer() {}, status() {}, log: (t, k) => { lines.push([t, k]); }, logEntries: () => [], logRestore() {}, readText: async f => f.text,
           sentence: t => { t = t.charAt(0).toUpperCase() + t.slice(1); return /[.!?…]$/.test(t) ? t : t + '.'; }, parseNum: Number, toast: (t, k) => { said.push([t, k]); lines.push([t, k]); } };
  Y.plots = { fmtF: f => f + ' Hz', refresh() {}, reframe() {} }; Y.app = { fitMode: () => 'single', side: () => 'params', showSide() {} }; Y.modelEditor = { takeTyped: () => true, typed: () => typed };
  Y.pool = { fitMany: (jobs, one) => { const res = jobs.map((j, i) => cut != null && i >= cut ? undefined : Y.fit.run(j)); res.forEach((r, i) => { if (r) { r.id = jobs[i].id; one(r, i); } }); return { promise: Promise.resolve(res), stopped: () => cut != null }; } };
  Y.writers.download = (name, text) => saved.push(text); let typed = false;
  ['js/history.js', 'js/ui/commands.js'].forEach(f => vm.runInThisContext(fs.readFileSync(path.join(root, f), 'utf8'), { filename: f }));
  const S = Y.state.S, H = Y.history, C = Y.cmd, last = () => said[said.length - 1], arr = Array.from;
  const spectra = (n, noise) => [...Array(n).keys()].map(k => Object.assign(make('R(RC)', [10, 100 + 50 * k, 1e-5], grid(1e5, 1, 26), noise || 0), { name: 'd' + k, mask: undefined }));
  const load = raws => { Y.state.clearAll(); const l = Y.state.addDatasets(raws); Y.state.selectIds(l.map(d => d.id)); said.length = lines.length = 0; return l; };
  await test('Redo does again what Undo took back, step by step, until something else is changed', () => {
    Y.state.setModel(Y.circuit.parse('R(RC)')); load(spectra(2)); const ds = () => S.datasets[0], set = (v, o) => { H.take('parameter R1', o); Y.state.setParam('R1', v, [ds()]); };
    const R1 = () => ds().p.R1, r0 = R1(), n0 = H.count(); set(1); set(2); set(3); assert.equal(C.why('redo'), 'Nothing to redo: Redo takes back an Undo, until something else is changed.');
    H.undo(); H.undo(); assert.deepEqual([R1(), H.count(), C.why('redo')], [1, n0 + 1, '']); H.redo(); assert.equal(R1(), 2); assert.equal(last()[0], 'Redone: parameter R1.'); H.redo(); assert.deepEqual([R1(), H.count()], [3, n0 + 3]);
    H.redo(); assert.equal(R1(), 3); assert.match(last()[0], /^Nothing to redo/); H.undo(); H.undo(); H.undo(); assert.equal(R1(), r0); H.redo(); set(9); assert.notEqual(C.why('redo'), ''); H.redo(); assert.equal(R1(), 9); H.undo(); assert.equal(R1(), 1);
    // also a step of the wheel that joins the one before; the settings and data that an action replaced; the selection
    H.undo(); set(4, { merge: 'w' }); set(5, { merge: 'w' }); H.undo(); assert.equal(R1(), r0); H.redo(); assert.equal(R1(), 5);
    H.take('reset settings', { settings: true }); S.settings.maxIter = 7; H.undo(); assert.equal(S.settings.maxIter, 2500); H.redo(); assert.equal(S.settings.maxIter, 7); H.undo();
    const z = arr(ds().zr), id = ds().id; H.take('noise'); ds().zr[0] += 5; H.take('delete'); Y.state.removeDatasets([id]); assert.equal(S.datasets.length, 1); H.undo(); H.undo(); assert.deepEqual(arr(ds().zr), z); H.redo(); assert.equal(ds().zr[0], z[0] + 5); H.redo(); assert.equal(S.datasets.length, 1);
    const b = H.bytes(); for (let k = 0; k < 10; k++) { H.undo(); H.redo(); } assert.equal(H.bytes(), b, 'nothing is held twice'); while (H.count()) H.undo(); set(1); while (H.count()) H.undo();
  });
  await test('the message of a fit begins with what is wrong, counts what was not fitted, and leaves out what Stop left', async () => {
    S.settings.decimal = 'point'; const l = load(spectra(3, .2)); await C.fitSelected(); assert.match(last()[0], /^Fitted 3 of 3 datasets in .* s, with the thorough search: 3 converged\.$/); assert.equal(last()[1], 'ok');
    Object.keys(l[1].fit).forEach(k => { l[1].fit[k] = false; }); await C.fitSelected(); assert.match(last()[0], /^Fitted 2 of 3 datasets in .* s, with the thorough search: 2 converged\. 1 has no parameter ticked, so only χ² and R² of its values were calculated\.$/); assert.equal(last()[1], 'warn');
    l[1].p.R1 = 500; await C.fitSelected(); assert.match(last()[0], /^1 curve is far from the points, by more than 5 % of \|Z\| \(d1\): look at the residuals, then try other start values or another circuit\. Fitted 2 of 3 /);
    // Stop after the first: the poor curve of the second belongs to an earlier fit
    cut = 1; await C.fitSelected(); cut = null; assert.match(last()[0], /^Stopped\. Fitted 1 of 3 datasets in .* s, with the thorough search: 1 converged\. The 2 not fitted keep their values\.$/);
    Y.state.setModel(Y.circuit.parse('RC')); Y.state.selectIds([l[0].id]); await C.fitSelected(); assert.match(last()[0], /^The curve is far from the points \([\d.]+ % of \|Z\|\): look at the residuals, then try other start values or another circuit\. Fit of d0: misfit /);
    C.saveParams(); const t = saved.pop().replace(/^[^]*?\n(?=Dataset\t)/, '').split('\n').slice(0, 2).map(x => x.split('\t')); assert.equal(t[0][1], 'misfit_rms'); assert(Math.abs(t[1][1] - Y.state.misfit(S.datasets[0])) < 1e-6 && t[1][1] > .05); assert.equal(t[0][t[0].length - 1], 'note'); assert.equal(t[1][t[1].length - 1], 'not determined by the data: C1; the curve is far from the points');
  });
  await test('Fit can run with a circuit typed and not applied yet, also the first one', () => {
    load(spectra(1)); Y.state.setModel(null); assert.equal(C.why('fit'), 'No circuit yet. Build one in the Model tab.'); typed = true; assert.equal(C.why('fit'), ''); Y.state.selectIds([]); assert.notEqual(C.why('fit'), ''); typed = false; Y.state.setModel(Y.circuit.parse('R(RC)'));
  });
  await test('a global fit names the datasets without an unmasked point, and select>> and label>> say what they need', async () => {
    const l = load(spectra(3)); l[1].mask.fill(1); await C.globalFit(); assert.deepEqual(last(), ['The global fit was not started: d1 has no unmasked point. Unmask points there (Data menu), or leave it out of the selection.', 'warn']); assert(!S.busy);
    ['select>>', 'select', 'label>>', 'label'].forEach(c => { C.runCommand(c); assert.match(last()[0], new RegExp('^' + c.slice(0, 5) + '[a-z]*>> needs a ')); });
    // spaces around >>, as every other command takes them (rndz >> 1): they gave "Unknown command: select."
    C.runCommand('select >> d[02]'); assert.deepEqual([last(), Y.state.selected().map(d => d.name).join()], [['Selected 2 datasets matching d[02].', 'ok'], 'd0,d2']);
    C.runCommand('Select>>d 1'); assert.deepEqual(last(), ['Selected 0 datasets matching d 1.', 'warn'], 'a space inside the text stays');
    C.runCommand(' select >>  D1 '); assert.equal(Y.state.selected().map(d => d.name).join(), 'd1');
    ['select >>', 'label >> ', 'LABEL  >>'].forEach(c => { C.runCommand(c); assert.match(last()[0], new RegExp('^' + c.slice(0, 5).toLowerCase() + '[a-z]*>> needs a ')); });
    Y.plots.nearestPoint = () => 3; C.runCommand('label >> 1k'); assert.deepEqual(last(), ['Labelled the point nearest to 1000 Hz in 1 dataset.', 'ok']); assert.equal(S.datasets.find(d => d.name === 'd1').notes.length, 1);
    C.runCommand('label>>x'); assert.deepEqual(last(), ['Not a frequency. Examples: 1000, 1k, 2.5M, 10m.', 'warn']); delete Y.plots.nearestPoint;
  });
  await test('files that were read while a fit started are named, and not lost without a word', async () => {
    const l = load(spectra(1)), file = { name: 'late.txt', text: '1000\t1\t-2\n100\t2\t-3\n10\t4\t-1\n' }; let p = C.readFiles([file], 'three'); Y.state.setBusy(true, 'fit'); await p;
    assert.deepEqual(last(), ['1 dataset of late.txt was read but not added. A fit is running. Wait for it to finish or press Stop. Then read the file again.', 'warn']); assert.equal(S.datasets.length, 1);
    Y.state.setBusy(false); C.saveProject(); const pj = { name: 'p.json', text: saved.pop() }; p = C.readFiles([pj], 'project'); Y.state.setBusy(true, 'fit'); await p; Y.state.setBusy(false);
    assert.match(last()[0], /^p\.json: The project was not opened\. A fit is running\. .* Then open it again\.$/); assert.equal(S.datasets[0].id, l[0].id);
    await C.readFiles([file], 'three'); assert.equal(S.datasets.length, 2);
  });
  await test('Reset settings keeps light or dark', () => { Y.state.setSetting('theme', 'dark'); Y.state.setSetting('maxIter', 9); Y.state.resetSettings(); assert.deepEqual([S.settings.theme, S.settings.maxIter, S.settings.drtAuto], ['dark', 2500, true]); });
  console.log(passed + ' of ' + (passed + failed) + ' review 13 checks passed.');
  if (failed) process.exitCode = 1;
})();
