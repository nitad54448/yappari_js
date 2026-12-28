/* Run with:  node tests/run_review14_tests.js
 * Regression checks for the fixes of review 14 (readers, saving, undo, commands, DRT results, priors, model search, report).
 * What needs a real page (keys, focus, menus, plots) is in tests/browser_panels.py. */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const root = path.join(__dirname, '..');
const run = f => vm.runInThisContext(fs.readFileSync(path.join(root, f), 'utf8'), { filename: f });
['js/core/namespace.js', 'js/core/units.js', 'js/core/elements.js', 'js/core/circuit.js', 'js/core/linalg.js', 'js/core/fit.js',
 'js/core/globalfit.js', 'js/core/dataops.js', 'js/core/drt.js', 'js/core/kk.js', 'js/core/modelrank.js', 'js/io/readers.js', 'js/io/writers.js', 'js/state.js'].forEach(run);
const Y = globalThis.Y, R = Y.readers;
let passed = 0, failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('ok ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n  ' + (e && e.stack || e).toString().slice(0, 900)); } }
const arr = Array.from, rows = s => s.split(' / ').join('\n') + '\n', grid = (a, b, n) => arr({ length: n }, (_, k) => 10 ** (Math.log10(a) + (Math.log10(b) - Math.log10(a)) * k / (n - 1)));
const read = s => { const r = R.auto(rows(s), 'x.txt'); return { f: r.map(d => arr(d.f)), zr: r.map(d => arr(d.zr)), zi: r.map(d => arr(d.zi)), skipped: r.skipped, warnings: r.warnings || [] }; };
function make(cdc, v, f) { const z = Y.circuit.impedance(Y.circuit.compile(Y.circuit.parse(cdc)), f, Float64Array.from(v)); return { name: 'a', f, zr: arr(z.re), zi: arr(z.im) }; }

(async function () {
  // ---------------------------------------------------------------- readers
  await test('a decimal comma is found beside a column of text, and among whole numbers with points between the thousands', () => {
    for (const c of [['A', 'B', 'C'], ['1', '2', '3'], ['', '', '']]) {
      const r = read(`sample;f (Hz);Zr (Ohm);Zi (Ohm) / ${c[0]};10.000;10,5;-5,25 / ${c[1]};1.000;20,5;-8,25 / ${c[2]};100;30,5;-9,25`);
      assert.deepEqual([r.f[0], r.zr[0], r.zi[0]], [[10000, 1000, 100], [10.5, 20.5, 30.5], [-5.25, -8.25, -9.25]], c.join());
    }
    assert.deepEqual(read('f (Hz);Zr (Ohm);Zi (Ohm) / 1.000.000;50;-30 / 100.000;190;-100 / 10.000;330;-170 / 1.000;400;-200 / 100;500;-100').f[0], [1e6, 1e5, 1e4, 1000, 100]);
  });
  await test('the last row of a file with decimal commas is no cut-off row, and a row of a real file cut anywhere gives no wrong value', () => {
    const r = read('1000,5 120,8 -49,8 / 316,2 180,4 -88,3 / 100 283,8 -449,25'); assert.deepEqual([r.f[0].length, r.zi[0][2]], [3, -449.25]);
    const text = fs.readFileSync(path.join(root, 'files', 'mfia-20261201T215038Z-0273.csv'), 'utf8').trimEnd(), full = R.auto(text + '\n', 'x.csv')[0], start = text.lastIndexOf('\n');
    for (let c = start + 1; c < text.length; c += 5) {
      const l = R.auto(text.slice(0, c), 'x.csv'), d = l[0], same = arr(d.f).every((f, i) => f === full.f[i] && d.zr[i] === full.zr[i] && d.zi[i] === full.zi[i]);
      assert(same || (l.warnings || []).length || l.skipped, 'cut at ' + (c - start) + ' says nothing of a wrong value');
    }
  });
  await test('rows without a value are counted, also those that begin with a text and those before the first good row', () => {
    const a = read('sample,f (Hz),Zr (Ohm),Zi (Ohm) / A,1000,NaN,NaN / A,100,20,-8 / A,10,, / A,1,40,-9'); assert.deepEqual([a.f[0], a.skipped], [[100, 1], 2]);
    const b = read('1000\tNaN\tNaN / 100\t20\t-8 / 10\t30\t-9'); assert.deepEqual([b.f[0], b.skipped], [[100, 10], 1]);
  });
  await test('rows that stand alone between lines of text are refused with the reason', () =>
    assert.throws(() => R.auto(rows('T=300 / 1000 10 -5 / T=301 / 100 20 -8'), 'x.txt'), /every row with three numbers stands alone between lines of text, and a dataset needs two points or more/));
  await test('what follows an end marker is left out until the next empty line', () => {
    const def = R.normalizeModern(Object.assign({}, R.modernDefaults, { mode: 'blankLines', end_marker: 'END', delimiter: 'tab', column_freq: 1, column_zr: 2, column_zi: 3 }));
    const l = R.custom('1000 10 -5\n100 20 -8\nEND\n5 6 7\n3 4 5\n\n1000 11 -5\n100 21 -8\n'.replace(/ /g, '\t'), 'x.txt', def); assert.deepEqual(l.map(d => arr(d.f)), [[1000, 100], [1000, 100]]);
  });
  await test('a Zr that is negative in every row is told, as the columns can stand in another order', () => {
    const say = t => R.threeColumns(rows(t), 'x.txt').warnings || []; assert(say('1000 -10 5 / 100 -20 8 / 10 -30 9').some(w => /^Zr is negative in every row/.test(w))); assert(!say('1000 10 -5 / 100 -20 -8 / 10 30 -9').some(w => /negative in every row/.test(w)));
  });
  // ---------------------------------------------------------------- the ranking
  await test('a line of priors.txt that would have no effect is reported', () => {
    const p = Y.modelRank.parsePriors(['param\tQ_n\twindow\t2', 'param\tR\tnormal\t100\t10', 'param\t*\tnormal\t1\t1', 'param\tHN\tnormal\t1\t1', 'param\tHN_a\tnormal\t0.7\t0.1', 'param\tC\twindow\t3', 'param\tWo\twindow\t1', 'param\t*\twindow\t2.5'].join('\n'));
    assert.deepEqual(p.warnings.map(w => +/^line (\d)/.exec(w)[1]), [1, 2, 3, 4]); assert.equal(p.params.HN_a.mean, .7); assert.deepEqual([p.params.C.k, p.params.Wo.k, p.params['*'].k], [3, 1, 2.5]); assert.equal(p.params.Q_n.type, 'normal');
    assert.deepEqual(Y.modelRank.parsePriors(fs.readFileSync(path.join(root, 'catalog/priors.txt'), 'utf8')).warnings, []);
  });
  // ---------------------------------------------------------------- commands and undo, with a page that has only the status bar
  const said = [], saved = [];
  globalThis.document = { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [] }; globalThis.requestAnimationFrame = () => 0;
  Y.ui = { guard: f => f, fault() {}, esc: String, sup: String, able() {}, progress() {}, offerUndo() {}, offer() {}, status() {}, log() {}, logEntries: () => [], logRestore() {}, readText: async f => f.text, sentence: t => t, parseNum: Number, toast: (t, k, m, s) => { said.push([t, k, s]); } };
  Y.plots = { fmtF: f => f + ' Hz', refresh() {}, reframe() {} }; Y.app = { fitMode: () => 'single', side: () => 'params', showSide() {} }; Y.modelEditor = { takeTyped: () => true, typed: () => false };
  Y.pool = { fitMany: (jobs, one) => { const res = jobs.map(j => Y.fit.run(j)); res.forEach((r, i) => { r.id = jobs[i].id; one(r, i); }); return { promise: Promise.resolve(res), stopped: () => false }; } };
  Y.writers.download = (name, text) => saved.push(text);
  ['js/history.js', 'js/ui/commands.js', 'js/ui/model_search.js'].forEach(run);
  { const g = document.getElementById; document.getElementById = () => ({ addEventListener() {} }); Y.history.init(); document.getElementById = g; }
  const S = Y.state.S, H = Y.history, C = Y.cmd, last = () => said[said.length - 1];
  const load = n => { Y.state.clearAll(); Y.state.setModel(Y.circuit.parse('R(RC)')); const l = Y.state.addDatasets([...Array(n).keys()].map(k => Object.assign(make('R(RC)', [10, 100 + 50 * k, 1e-5], grid(1e5, 1, 26)), { name: 'd' + k }))); Y.state.selectIds(l.map(d => d.id)); said.length = 0; return l; };
  S.settings.decimal = 'point';

  await test('a value set to what it is, or copied from the same, leaves the fit result', async () => {
    const l = load(2); await C.fitSelected(); assert(l.every(d => d.stats)); Y.state.setParam('R1', l[0].p.R1, [l[0]]); assert(l[0].stats, 'the same value'); Y.state.copyParams(l[0], [l[0]]); assert(l[0].stats, 'its own values');
    Y.state.setParam('R1', 11, [l[0]]); assert(!l[0].stats && l[1].stats);
  });
  await test('Simulate gives the dataset the values that made it, and refuses a range without width', () => {
    load(1); S.datasets[0].p.R2 = 321; C.simulate(); const d = S.datasets.find(x => x.name !== 'd0'); assert.equal(d.p.R2, 321); const c = Y.state.calcFor(d); assert(arr(d.zr).every((v, k) => Math.abs(v - c.re[k]) <= 1e-9 * Math.abs(v)));
    const { simStart, simEnd } = S.settings, n = S.datasets.length; Object.assign(S.settings, { simStart: 1000, simEnd: 1000 }); C.simulate(); Object.assign(S.settings, { simStart, simEnd }); assert.equal(S.datasets.length, n); assert.equal(last()[1], 'warn');
  });
  await test('a DRT made without the masked points is dropped when the masks change', () => {
    const d = load(1)[0]; S.settings.analysisMasked = true; C.runCommand('mask>>1000&100000'); d.drt = { skipMasked: true }; C.runCommand('unmask'); assert(!d.drt); d.drt = { skipMasked: false }; S.settings.analysisMasked = false;
    C.runCommand('mask>>1000&100000'); assert(d.drt, 'one that uses every point stays');
  });
  await test('Redo does not take back a setting changed by hand since, and other steps can still be redone', () => {
    load(1); Y.state.setSetting('maxIter', 100); H.take('reset settings', { settings: true }); Y.state.resetSettings(); C.undo(); assert.equal(S.settings.maxIter, 100); Y.state.setSetting('maxIter', 77); C.redo(); assert.equal(S.settings.maxIter, 77); assert.match(last()[0], /^Nothing to redo/);
    H.take('parameter R1'); Y.state.setParam('R1', 5, [S.datasets[0]]); C.undo(); Y.state.setSetting('maxIter', 78); C.redo(); assert.deepEqual([S.datasets[0].p.R1, S.settings.maxIter], [5, 78]); S.settings.decimal = 'point';
  });
  await test('Save data writes the DRT results given for it, not those kept with a dataset from earlier settings', () => {
    const d = load(1)[0], D = l => Y.drt.compute(d, { method: 'tikhonov', source: 'both', lambda: l }), now = D(.01); d.drt = D(.3);
    const w = drtOf => Y.writers.dataText([d], { sep: 'tab', exp: true, drt: true, dec: '.', drtOf }, () => null, () => null), text = w(() => now); d.drt = now; assert.equal(text, w()); d.drt = null; assert.notEqual(text, w());
  });
  await test('a name that a spreadsheet takes for a formula is written with an apostrophe before it', () => {
    const l = load(5); ['=1+1', '+A', '@x', '-5', 'plain'].forEach((n, k) => { l[k].name = n; }); C.saveParams();
    const names = saved.pop().split(/\r?\n/).map(x => x.split('\t')[0]).filter(x => /1\+1|^'?\+A|@x|-5$|^'?plain$/.test(x)); assert.deepEqual(names.sort(), ["'=1+1", "'+A", "'@x", '-5', 'plain'].sort());
  });
  await test('projects and settings of an earlier version are refused, with what to do instead', () => {
    load(1); const doc = JSON.parse(Y.writers.projectJSON(S, { log: [], fitMode: 'single' })), set = JSON.parse(Y.writers.settingsJSON(S.settings, Y.elementOverrides)); assert.deepEqual([doc.version, set.version], [4, 3]);
    assert.throws(() => Y.state.prepareProject(Object.assign({}, doc, { version: 3 })), /project version 3, and this program reads version 4 only\. .*Save data, in the menu File or Data/);
  });
  await test('RMS % of the model search is the misfit of the Parameters panel', async () => {
    const d = load(1)[0]; d.zr = Float64Array.from(d.zr, (v, k) => v * (1 + .02 * Math.sin(3 * k))); await C.fitSelected();
    const c = Y.modelSearch.candidate('R(RC)', { R: 1, C: 1 }, 3), prog = c.prog, e = Y.modelSearch.assess(c, { ok: true, p: Float64Array.from(prog.names, n => d.p[n]), msg: 'converged' }, d); assert(Math.abs(e.rms / 100 - Y.state.misfit(d)) < 1e-9, e.rms + ' / ' + Y.state.misfit(d)); assert(e.rms > .1);
  });
  await test('a fit whose parameters do not change the curve says what to do, single and global', () => {
    const ds = make('R1(C1R2)L1', [10, 1e-5, 100, 1e-9], grid(1e5, 1, 21)), prog = Y.circuit.compile(Y.circuit.parse('R1(C1R2)L1')), p = Float64Array.from([10, 1e-5, 200, 1e-25]);
    const job = { cdc: prog.cdc, f: ds.f, zr: ds.zr, zi: ds.zi, p, fit: new Uint8Array([0, 0, 0, 1]), lo: new Float64Array(4).fill(1e-30), hi: new Float64Array(4).fill(1e9), weight: 'mod', maxIter: 50, tol: 1e-12 };
    ['TRDL', 'LMB'].forEach(method => assert.equal(Y.fit.run(Object.assign({ method }, job)).msg, Y.fit.NO_EFFECT, method));
    const g = Y.globalFit.run(Object.assign({ method: 'LMB', shared: new Uint8Array(4), sets: [0, 1].map(id => ({ id, f: ds.f, zr: ds.zr, zi: ds.zi, p })) }, job)); assert.equal(g.msg, Y.fit.NO_EFFECT); assert.match(Y.fit.NO_EFFECT, /other start values, or hold them fixed/);
  });
  console.log(passed + ' of ' + (passed + failed) + ' review 14 checks passed.');
  if (failed) process.exitCode = 1;
})();
