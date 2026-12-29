/* Run with:  node tests/run_review15_tests.js
 * Checks for review 15: the sign of −Zi, averages with standard deviations, errors inside the program, the DRT in the workers, the fit of a
 * series, correlated parameters, unsaved changes, and the image for publication. What needs a real page (the wheel, the recovery copies, the
 * saved image) is in tests/browser_panels.py. */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert'), zlib = require('zlib');
const root = path.join(__dirname, '..');
const run = f => vm.runInThisContext(fs.readFileSync(path.join(root, f), 'utf8'), { filename: f });
['js/core/namespace.js', 'js/core/units.js', 'js/core/elements.js', 'js/core/circuit.js', 'js/core/linalg.js', 'js/core/fit.js',
 'js/core/globalfit.js', 'js/core/dataops.js', 'js/core/drt.js', 'js/core/kk.js', 'js/core/modelrank.js', 'js/io/readers.js', 'js/io/writers.js', 'js/state.js'].forEach(run);
const Y = globalThis.Y, R = Y.readers;
let passed = 0, failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('ok ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n  ' + (e && e.stack || e).toString().slice(0, 900)); } }
const arr = Array.from, grid = (a, b, n) => arr({ length: n }, (_, k) => 10 ** (Math.log10(a) + (Math.log10(b) - Math.log10(a)) * k / (n - 1)));
let seed = 7; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return (seed + .5) / 4294967296; }, gauss = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());
function make(cdc, v, f, noise) {
  const z = Y.circuit.impedance(Y.circuit.compile(Y.circuit.parse(cdc)), f, Float64Array.from(v)), s = f.map((_, k) => Math.hypot(z.re[k], z.im[k]) * (noise || 0) / 100);
  return { name: 'a', f, zr: f.map((_, k) => z.re[k] + s[k] * gauss()), zi: f.map((_, k) => z.im[k] + s[k] * gauss()), mask: new Uint8Array(f.length) };
}
const within = (ms, p) => Promise.race([p.then(v => ['settled', v], e => ['rejected', e.message]), new Promise(r => setTimeout(() => r(['never settled']), ms))]);

(async function () {
  // ---------------------------------------------------------------- reader
  await test('−Zi in a file whose columns are not named is told, with the command that corrects it; named columns and Zi are not', () => {
    const d = make('R(RC)', [10, 100, 1e-5], grid(1e5, 1, 11), 0), rows = (s, head) => (head ? head + '\n' : '') + d.f.map((f, k) => [f, d.zr[k], s * d.zi[k]].join('\t')).join('\n') + '\n';
    const told = t => [R.auto(t, 'x.txt'), R.threeColumns(t, 'x.txt')].map(l => (l.warnings || []).some(w => /Negate Zi/.test(w)));
    assert.deepEqual(told(rows(-1)), [true, true]); assert.deepEqual(told(rows(1)), [false, false]);
    ['f/Hz\tZr/Ohm\tZi/Ohm', 'f/Hz\tZr/Ohm\t-Zi/Ohm'].forEach(h => assert.equal((R.auto(rows(-1, h), 'x.txt').warnings || []).some(w => /Negate Zi/.test(w)), false, h));
  });
  // ---------------------------------------------------------------- average
  await test('an average has the standard deviations of the mean, and a point masked in every dataset stays masked', () => {
    const f = grid(1e5, .1, 41), truth = make('R(RQ)', [20, 300, 1e-5, .85], f, 0), rms = [];
    for (let q = 0; q < 40; q++) {
      const l = [0, 1, 2, 3].map(() => make('R(RQ)', [20, 300, 1e-5, .85], f, 1)), a = Y.dataops.average(l, false); assert(arr(a.sr).concat(arr(a.si)).every(v => v > 0));
      rms.push(Math.sqrt(f.reduce((s, _, k) => s + ((a.zr[k] - truth.zr[k]) / a.sr[k]) ** 2 + ((a.zi[k] - truth.zi[k]) / a.si[k]) ** 2, 0) / 2 / f.length));
    }
    const mean = rms.reduce((a, b) => a + b) / rms.length; assert(mean > .85 && mean < 1.2, 'error of the mean over σ: ' + mean);      // 1 for an exact σ
    const l = [0, 1, 2].map(() => make('R(RQ)', [20, 300, 1e-5, .85], f, .5)); l.forEach(d => { d.mask[4] = 1; d.zr[4] *= 50; }); l[0].mask[9] = 1;
    [false, true].forEach(skip => { const a = Y.dataops.average(l, skip); assert.deepEqual([a.mask[4], a.mask[9], arr(a.mask).reduce((x, y) => x + y)], [1, 0, 1]); assert(a.sr[5] < 5 * a.sr[8], 'a bad point says nothing about its neighbours'); });
    const one = make('R(RC)', [10, 100, 1e-5], f, 0), copies = Y.dataops.average([one, one], false); assert.deepEqual([copies.sr, copies.si], [null, null]);
  });
  // ---------------------------------------------------------------- DRT
  await test('the λ search and the suggestion agree, also without noise; a job of the workers gives the result of the page', () => {
    const v = Y.drt.scanValues('tikhonov', Y.drt.SCAN);
    [0, .1, 1].forEach(noise => {
      const d = make('R(RQ)(RQ)', [10, 50, 1e-5, .9, 80, 1e-3, .9], grid(1e5, .1, 41), noise), sc = Y.drt.scanner(d, { method: 'tikhonov', source: 'both' }, v); v.forEach((_, k) => sc.step(k));
      const best = v[Y.drt.bestIndex(sc.result, 'tikhonov')], r = Y.drt.run({ id: 3, data: d, o: { method: 'tikhonov', source: 'both', auto: true } }); assert.equal(Y.drt.suggest(d, {}), best); assert.deepEqual([r.id, r.ok, r.drt.lambda], [3, true, best]);
      assert.deepEqual(arr(r.drt.g), arr(Y.drt.compute(d, { method: 'tikhonov', source: 'both', lambda: best }).g));
    });
    const bad = Y.drt.run({ id: 1, data: make('R', [1], [1, 2, 3], 0), o: { method: 'tikhonov', source: 'both', lambda: .1 } }); assert(!bad.ok && /at least/.test(bad.msg), bad.msg);
  });
  // ---------------------------------------------------------------- correlated parameters
  await test('parameters that the data hardly tell apart are named, those of a good circuit are not', () => {
    const say = (cdc, p, f) => { const d = make(cdc, p, f, .3), q = Y.circuit.compile(Y.circuit.parse(cdc)), job = { cdc, f: d.f, zr: d.zr, zi: d.zi, p: Float64Array.from(p), fit: q.names.map(() => 1), lo: q.params.map(x => Y.paramDefault(x.kind, x.pi).min),
      hi: q.params.map(x => Y.paramDefault(x.kind, x.pi).max), weight: 'mod2', method: 'TRDL', maxIter: 300, tol: 1e-12 }, r = Y.fit.run(job); assert(r.ok, r.msg); job.p = r.p; return Y.fit.correlated(job); }, f = grid(1e5, .1, 61);
    [['R(RQ)', [20, 300, 1e-5, .85]], ['R(RQ)(RQ)', [10, 50, 1e-5, .9, 80, 1e-2, .9]], ['R(Q[RW])', [20, 1e-5, .9, 300, 200]], ['RQ', [20, 1e-5, .95]]].forEach(([c, p]) => assert.deepEqual(say(c, p, f), [], c));
    const near = say('R(RQ)(RQ)', [10, 50, 1e-5, .9, 80, 2e-5, .9], f); assert.deepEqual([near[0][0], near[0][1], near[0][2] < -.999], ['R2', 'R3', true]);
    const cut = say('R(RQ)', [5, 300, 1e-7, .9], grid(1e4, .1, 51)); assert.deepEqual(cut[0].slice(0, 2), ['R1', 'R2'], 'R1 lies beyond the highest frequency');
  });
  // ---------------------------------------------------------------- image
  await test('an image gets its resolution, in a chunk that every reader of PNG accepts', () => {
    const chunk = (t, d) => { const b = Buffer.alloc(12 + d.length); b.writeUInt32BE(d.length); b.write(t, 4, 'latin1'); d.copy(b, 8); b.writeUInt32BE(zlib.crc32(b.subarray(4, 8 + d.length)), 8 + d.length); return b; };
    const head = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]), png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(Buffer.from([0, 255, 255, 255]))), chunk('IEND', Buffer.alloc(0))]);
    const out = Buffer.from(Y.writers.pngDensity(new Uint8Array(png), 600)), d = Buffer.alloc(9); d.writeUInt32BE(23622); d.writeUInt32BE(23622, 4); d[8] = 1;
    assert(out.equals(Buffer.concat([png.subarray(0, 33), chunk('pHYs', d), png.subarray(33)])));
  });
  // ---------------------------------------------------------------- workers
  await test('an error while a result is stored ends the fits and rejects, instead of leaving the program busy for ever', async () => {
    const keep = globalThis.Worker; let made = 0, ended = 0;
    globalThis.Worker = class {
      constructor() { made++; setTimeout(() => this.onmessage && this.onmessage({ data: { ready: true } }), 1); }
      postMessage(m) { m.jobs.forEach((j, i) => setTimeout(() => { if (this.gone) return; try { this.onmessage({ data: { k: m.first + i, result: { id: j.id, ok: true, module: m.module }, last: i === m.jobs.length - 1 } }); } catch (e) { /* the browser would write it in its console */ } }, 2 + i)); }
      terminate() { this.gone = true; ended++; }
    };
    const said = console.warn; console.warn = () => {};
    try {
      run('js/workers.js'); const jobs = arr({ length: 8 }, (_, id) => ({ id }));
      const good = Y.pool.fitMany(jobs, () => {}, () => {}, { workerCount: 2 }), first = await within(1500, good.promise);
      if (first[0] === 'settled' && first[1].filter(Boolean).length === 8) {        // the messages of the fake are those of the real worker
        const many = await within(1500, Y.pool.fitMany(jobs, (r, i) => { if (i === 2) throw Error('not stored'); }, null).promise); assert.deepEqual(many, ['rejected', 'not stored']);
        const told = await within(1500, Y.pool.fitMany(jobs, null, () => { throw Error('no progress bar'); }).promise); assert.deepEqual(told, ['rejected', 'no progress bar']);
        assert.equal((await within(1500, Y.pool.fitMany(jobs).promise))[0], 'settled', 'the next fits run'); assert(made > 0 && ended > 0);
      } else assert.fail('the fake worker does not answer as the real one: ' + JSON.stringify(first).slice(0, 200));
    } finally { globalThis.Worker = keep; console.warn = said; }
    // without workers, on the main thread
    globalThis.Worker = undefined; console.warn = () => {};
    try {
      run('js/workers.js'); const d = make('R(RC)(RC)', [10, 100, 1e-5, 100, 1e-3], grid(1e5, .1, 31), 1), o = { method: 'tikhonov', source: 'both', lambda: .05 };
      const got = [], l = await Y.pool.drtMany([0, 1, 2].map(id => ({ id, data: d, o })), (r, i) => got.push(i)).promise; assert.deepEqual([got, l.map(r => r.drt.lambda)], [[0, 1, 2], [.05, .05, .05]]);
      assert.deepEqual(await within(1500, Y.pool.drtMany([{ id: 0, data: d, o }], () => { throw Error('not stored'); }).promise), ['rejected', 'not stored']);
    } finally { globalThis.Worker = keep; console.warn = said; }
  });
  // ---------------------------------------------------------------- commands, with a page that has only the status bar
  const said = [], saved = [], events = {};
  globalThis.document = { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener: (t, f) => { events[t] = f; } }; globalThis.requestAnimationFrame = () => 0; globalThis.window = { addEventListener: (t, f) => { events[t] = f; } };
  Y.ui = { guard: f => f, fault() {}, esc: String, sup: String, able() {}, progress() {}, offerUndo() {}, offer() {}, status() {}, log() {}, logEntries: () => [], logRestore() {}, logLoad() {}, confirm: async () => true, readText: async f => f.text, sentence: t => t, parseNum: Number, toast: (t, k) => { said.push([t, k]); } };
  Y.plots = { fmtF: f => f + ' Hz', refresh() {}, reframe() {} }; Y.app = { fitMode: () => 'single', side: () => 'params', showSide() {} }; Y.modelEditor = { takeTyped: () => true, typed: () => false };
  let stopAfter = Infinity, pick = () => 0;                 // results before the user presses Stop; which of the n fits in work ends next
  Y.pool = {
    fitMany: (jobs, one) => { const res = jobs.map(j => Y.fit.run(j)); res.forEach((r, i) => one(r, i)); return { promise: Promise.resolve(res), stopped: () => false }; },
    fitQueue: (next, one) => {
      let n = 0, stopped = false; order.length = 0; const open = [];
      for (;;) { for (let l = next(); l && l.length; l = next()) open.push(...l); const t = open.splice(pick(open.length), 1)[0]; if (!t) break; if (n >= stopAfter) { stopped = true; break; } if (!t.second && !t.near) order.push(t.i); n++; one(Y.fit.run(t.job), t); }
      return { promise: Promise.resolve(), stopped: () => stopped, cancel() {} };
    } };
  const order = [];                                         // the datasets in the order of the chains
  Y.writers.download = (name, text) => saved.push(text);
  ['js/history.js', 'js/ui/commands.js', 'js/ui/recovery.js'].forEach(run);
  { const g = document.getElementById; document.getElementById = () => ({ addEventListener() {} }); Y.history.init(); document.getElementById = g; }
  const S = Y.state.S, C = Y.cmd, last = () => said[said.length - 1];
  S.settings.decimal = 'point';

  // a series in which two arcs move by a factor of 1000 along the list, all with the start values of dataset k
  const CDC = 'R(RQ)(RQ)', n = 16, values = i => { const t = 10 ** (-3 * i / (n - 1)); return [10, 60, 1e-4 * t, .9, 90, 3e-3 * t, .88]; };
  function series(k) {
    Y.state.clearAll(); Y.state.setModel(Y.circuit.parse(CDC)); const l = Y.state.addDatasets(arr({ length: n }, (_, i) => Object.assign(make(CDC, values(i), grid(1e6, .1, 50), .3), { name: 's' + i })));
    const nm = Y.state.names(); l.forEach(d => nm.forEach((p, j) => { d.p[p] = values(k)[j]; d.fit[p] = true; })); Y.state.selectIds(l.map(d => d.id)); Y.state.setFocus(l[k].id); said.length = 0; return l;
  }
  const wrong = l => l.filter((d, i) => { const best = Y.fit.run(Object.assign(Y.state.jobFor(d, Y.state.bounds()), { p: Float64Array.from(values(i)) })); return !(d.stats && d.stats.ok && d.stats.chi2w < best.chi2w * 1.001); }).map(d => d.name);
  await test('Series: every dataset starts from its neighbour, and all come to the right minimum; fits on their own need their second try for that', async () => {
    let l = series(0); l.forEach(d => { d.stats = Y.fit.run(Y.state.jobFor(d, Y.state.bounds())); }); const n1 = wrong(l).length; assert(n1 >= 2, 'the test needs fits that go wrong at first: ' + n1);
    for (const on of [false, true]) {                      // the second try of the fits that look wrong, and the Thorough search, which is on at the start of the program
      S.thorough = on; l = series(0); await C.fitSelected(); assert.deepEqual(wrong(l), [], 'thorough ' + on);
      assert.match(last()[0], new RegExp('^Fitted 16 of 16 datasets in .* s' + (on ? ', with the thorough search' : '') + ': 16 converged; for \\d+ of them other start values than those given led to a better minimum\\.$')); assert(+/for (\d+) of/.exec(last()[0])[1] >= n1, last()[0]);
    }
    for (const k of [0, 7, n - 1]) { l = series(k); await C.fitSelected(true); assert.deepEqual(wrong(l), [], 'from ' + k); assert.equal(order[0], k); assert(last()[0].startsWith('Fitted 16 of 16 datasets in ') && last()[0].includes(', from neighbour to neighbour, beginning at "s' + k + '": 16 converged.'), last()[0]); }
    assert.deepEqual(order.slice(0, 4), [15, 14, 13, 12]);
  });
  await test('Series: a good fit is never replaced by a worse one, values held fixed are not handed on, and a dataset without points does not break the chain', async () => {
    let l = series(3); l.forEach((d, i) => Y.state.names().forEach((p, j) => { d.p[p] = values(i)[j]; })); await C.fitSelected(); const was = l.map(d => d.stats.chi2w);
    S.datasets.sort((a, b) => Math.sin(77 * a.id) - Math.sin(77 * b.id)); await C.fitSelected(true); l.forEach((d, i) => assert(d.stats.chi2w <= was[i] * 1.0001, d.name + ': ' + d.stats.chi2w + ' after ' + was[i]));
    l = series(3); l.forEach((d, i) => { d.p.R1 = 9.9 + i / 100; d.fit.R1 = false; }); l[8].mask.fill(1); await C.fitSelected(true); assert(l.every((d, i) => d.p.R1 === 9.9 + i / 100)); assert.equal(l[8].stats.ok, false); assert.match(last()[0], /15 converged, 1 failed/); assert(l[9].stats.ok && l[15].stats.ok);
  });
  await test('Series: a wrong minimum at its beginning, where the data hardly tell the arcs apart, is not handed on along the list, whichever worker is ready first', async () => {
    // the circuit of the demo from 500 to 860 °C. The fit of the first spectrum looks right whatever the arcs, and misses the later ones by a little more from one to the next
    const c = 'R(RQ)(RQ)GWs', at = i => { const T = 773 + 15 * i, a = e => Math.exp(e / 8.617e-5 * (1 / T - 1 / 1073)), rq = (R, f0, x) => [R, (2 * Math.PI * f0) ** -x / R, x]; return [.06 * a(.75), ...rq(.012 * a(1), 2e4, .95), ...rq(.035 * a(1), 2.5e3, .85), .045 * a(1.3), a(.9) / 942, .07 / a(.1), .3154]; };
    const fit = Y.fit.run, tries = {}; let off = 0, ends = 0; Y.fit.run = j => { const r = fit(j); if (r.again) tries[j.id] = (tries[j.id] || 0) + 1; return r; };
    try {
      for (let q = 0; q < 5; q++) {
        Y.state.clearAll(); Y.state.setModel(Y.circuit.parse(c)); const l = Y.state.addDatasets(arr({ length: 25 }, (_, i) => Object.assign(make(c, at(i), grid(1e6, .1, 57), .2), { name: 'T' + i }))), nm = Y.state.names(), p0 = Y.dataStarts(S.model.prog, l[0].f, l[0].zr, l[0].zi);
        const go = async () => { l.forEach(d => nm.forEach((p, j) => { d.p[p] = p0[j]; })); Y.state.selectIds(l.map(d => d.id)); Y.state.setFocus(l[0].id); await C.fitSelected(true); };
        if (q < 2) { pick = n => Math.floor(rnd() * n); await go(); pick = () => 0; } const was = JSON.stringify(l.map(d => d.stats && [d.p, d.stats.msg, d.stats.iter])); Object.keys(tries).forEach(k => delete tries[k]); await go(); if (q < 2) assert.equal(JSON.stringify(l.map(d => [d.p, d.stats.msg, d.stats.iter])), was);
        const no = l.filter((d, i) => { const best = fit(Object.assign(Y.state.jobFor(d, Y.state.bounds()), { p: Float64Array.from(at(i)) })); return !(d.stats && d.stats.ok && d.stats.chi2w < best.chi2w + 10 * best.chi2red); }); off += no.length; if (no.includes(l[24])) ends++;
      }
    } finally { Y.fit.run = fit; }
    assert(off <= 12 && !ends, off + ' of 125 wrong, the last one in ' + ends + ' of 5 series'); assert(Object.keys(tries).length >= 3 && Object.values(tries).every(x => x === 1), 'at most one second try for each dataset');
    // a second try that stops its worker (out of memory) leaves the result as it was, and the datasets are all counted
    const l = S.datasets.slice(); Y.fit.run = j => j.first ? { id: j.id, ok: false, msg: 'the fit worker stopped' } : fit(j); try { await C.fitSelected(true); } finally { Y.fit.run = fit; }
    assert(l.every(d => d.stats && d.stats.ok)); assert.match(last()[0], /Fitted 25 of 25 datasets/); assert(!/failed/.test(last()[0]), last()[0]);
  });
  await test('Series: Stop keeps what was fitted, says how many were not, and one Undo takes all of it back', async () => {
    const l = series(0), p = JSON.stringify(l.map(d => d.p)); stopAfter = 5; await C.fitSelected(true); stopAfter = Infinity; const done = l.filter(d => d.stats).length; assert(done >= 3 && done <= 5, done); assert.match(last()[0], /Stopped\. Fitted \d of 16 .* not fitted keep their values/); assert.equal(S.busy, false);
    C.undo(); assert.equal(JSON.stringify(S.datasets.map(d => d.p)), p); assert(S.datasets.every(d => !d.stats));
  });
  await test('the mode Series is kept by a project and by the browser; an unknown mode is Individual', () => {
    series(0); Y.state.setFitMode('series'); assert.equal(S.fitMode, 'series'); const doc = JSON.parse(Y.writers.projectJSON(S, { log: [], fitMode: S.fitMode })); assert.deepEqual([doc.version, doc.fitMode, Y.state.prepareProject(doc).fitMode], [4, 'series', 'series']);
    doc.fitMode = 'other'; assert.equal(Y.state.prepareProject(doc).fitMode, 'single'); Y.state.setFitMode('x'); assert.equal(S.fitMode, 'single');
  });
  await test('Average gives the new dataset its masks and standard deviations, which the fit uses as weights when the setting says so', async () => {
    Y.state.clearAll(); Y.state.setModel(Y.circuit.parse('R(RC)')); const l = Y.state.addDatasets([0, 1, 2].map(k => Object.assign(make('R(RC)', [10, 100, 1e-5], grid(1e5, 1, 26), 1), { name: 'r' + k }))); l.forEach(d => { d.mask[2] = 1; }); Y.state.selectIds(l.map(d => d.id));
    C.runCommand('average'); const a = S.datasets.find(d => d.name === 'average'); assert(a.sr[5] > 0 && a.si[5] > 0 && a.mask[2] === 1); assert.match(last()[0], /with the standard deviations of the mean.*tick "Use measured standard deviations as weights"/);
    S.settings.useSigma = true; try { Y.state.selectIds([a.id]); Y.state.names().forEach((p, j) => { a.p[p] = [10, 100, 1e-5][j]; a.fit[p] = true; }); await C.fitSelected(); assert.equal(a.stats.weight, 'sigma'); assert(a.stats.chi2red > .3 && a.stats.chi2red < 3, 'χ²red ' + a.stats.chi2red); } finally { S.settings.useSigma = false; }
    assert.deepEqual(Y.state.correlated(a), []); assert.equal(Y.state.correlatedText(a, 3), '');
  });
  await test('the page has unsaved changes after a change of data, values, limits or circuit, not after a look around, nor after saving or opening', async () => {
    Y.state.clearAll(); Y.state.setModel(Y.circuit.parse('R(RC)')); await Y.recovery.init(); const un = () => Y.recovery.unsaved(); assert.equal(un(), false); assert(Y.recovery.why().length > 20, 'no storage in Node: the menu says why');
    const [d] = Y.state.addDatasets([make('R(RC)', [10, 100, 1e-5], grid(1e5, 1, 26), 1)]); assert.equal(un(), true); C.saveProject(); assert.equal(un(), false); Y.state.selectIds([d.id]); Y.state.setSetting('plotAuto', false); Y.state.setFitMode('single'); assert.equal(un(), false);
    for (const [what, act] of [['a value', () => Y.state.setParam('R1', 12, [d])], ['a tick', () => Y.state.setFit('R1', false)], ['a limit', () => Y.state.setLimit('R1', 'max', 1e6)], ['a mask', () => C.runCommand('mask>>1&10')], ['a name', () => Y.state.rename(d.id, 'b')], ['Undo', () => C.undo()], ['a circuit', () => Y.state.setModel(Y.circuit.parse('RC'))], ['all deleted, then new', () => { Y.state.clearAll(); assert.equal(un(), false); Y.state.addDatasets([make('RC', [10, 1e-5], grid(1e5, 1, 9), 0)]); }]]) {
      Y.bus.emit('saved'); assert.equal(un(), false, what); act(); assert.equal(un(), true, what);
    }
    C.saveProject(); const text = saved.pop(); Y.state.setParam('R1', 13, S.datasets); await C.openProject(text); assert.equal(un(), false); await C.openProject(text, '2026-12-28 10:00'); assert.equal(un(), true, 'a recovery copy is still to be saved'); assert.match(last()[0], /^Restored the recovery copy of 2026-12-28 10:00 with 1 dataset.*Save the project to keep it\.$/);
  });
  console.log(passed + ' of ' + (passed + failed) + ' review 15 checks passed.');
  process.exit(failed ? 1 : 0);
})();
