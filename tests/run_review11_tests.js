/* Run with:  node tests/run_review11_tests.js
 * Regression checks for review 11 fixes (core solvers, globalFit, DRT, workers, readers, UI & commands). */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const root = path.join(__dirname, '..');

function loadCoreContext(extra) {
  const ctx = vm.createContext(Object.assign({
    console, Math, Array, Object, Number, String, Boolean, RegExp, Error, TypeError, RangeError, JSON, Date,
    Float64Array, Uint8Array, Uint16Array, Int32Array, ArrayBuffer, Set, Map, Promise,
    parseFloat, parseInt, isFinite, isNaN, encodeURIComponent, decodeURIComponent,
    setTimeout, clearTimeout, setInterval, clearInterval,
    performance: { now: () => Date.now() },
    localStorage: { getItem: () => null, setItem: () => {} }
  }, extra || {}));
  if (extra && extra.selfWindow) ctx.window = ctx;
  ['js/core/namespace.js', 'js/core/units.js', 'js/core/elements.js', 'js/core/circuit.js', 'js/core/linalg.js',
   'js/core/fit.js', 'js/core/globalfit.js', 'js/core/dataops.js', 'js/core/kk.js', 'js/core/drt.js',
   'js/core/modelrank.js', 'js/io/readers.js', 'js/io/writers.js', 'js/state.js', 'js/history.js']
    .forEach(f => vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f }));
  return ctx;
}

function mkCircuit(Y, cdc, truth, f0, f1, n) {
  const prog = Y.circuit.compile(Y.circuit.parse(cdc));
  const f = Y.dataops.logspace(f0, f1, n);
  const z = Y.circuit.impedance(prog, f, Float64Array.from(truth));
  return { prog, ds: { name: 'd', f, zr: z.re, zi: z.im } };
}

function mkJob(Y, prog, ds, p, over) {
  const lo = [], hi = [];
  prog.params.forEach(pp => { const d = Y.paramDefault(pp.kind, pp.pi); lo.push(d.min); hi.push(d.max); });
  return Object.assign({
    id: 1, cdc: prog.cdc, f: ds.f, zr: ds.zr, zi: ds.zi,
    p: Float64Array.from(p), fit: new Uint8Array(p.length).fill(1),
    lo: Float64Array.from(lo), hi: Float64Array.from(hi),
    method: 'TRDL', weight: 'mod', maxIter: 2500, tol: 1e-12
  }, over || {});
}

function makeEl(tag) {
  const el = {
    tagName: (tag || 'DIV').toUpperCase(),
    children: [], style: {}, classList: null, dataset: {}, _attrs: {}, _listeners: {}, _q: {},
    innerHTML: '', textContent: '', value: '', checked: false, disabled: false, hidden: false, title: '', tabIndex: 0,
    setAttribute(k, v) { this._attrs[k] = String(v); },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null; },
    removeAttribute(k) { delete this._attrs[k]; },
    appendChild(c) { this.children.push(c); return c; },
    addEventListener(t, fn) { (this._listeners[t] = this._listeners[t] || []).push(fn); },
    removeEventListener(t, fn) {
      if (this._listeners[t]) this._listeners[t] = this._listeners[t].filter(x => x !== fn);
    },
    dispatchEvent(e) {
      const ev = Object.assign({ preventDefault() {}, stopPropagation() {}, target: this }, e || {});
      (this._listeners[ev.type] || []).forEach(fn => fn(ev));
    },
    focus() {}, cloneNode() { return makeEl(this.tagName); },
    getBoundingClientRect() { return { left: 0, top: 0, width: 400, height: 300 }; },
    querySelector(s) {
      if (/^\.search-|^tbody$/.test(s)) return (this._q[s] = this._q[s] || makeEl('div'));
      return null;
    },
    querySelectorAll() { return []; },
    closest() { return null; },
    getContext() { return { save(){}, restore(){}, clearRect(){}, beginPath(){}, rect(){}, clip(){}, moveTo(){}, lineTo(){}, stroke(){}, fillRect(){}, fillText(){}, setLineDash(){}, measureText: () => ({ width: 20 }) }; }
  };
  const cls = new Set();
  el.classList = {
    add(...a) { a.forEach(c => cls.add(c)); },
    remove(...a) { a.forEach(c => cls.delete(c)); },
    contains(c) { return cls.has(c); },
    toggle(c, on) { if (on === undefined ? !cls.has(c) : on) cls.add(c); else cls.delete(c); }
  };
  return el;
}

// 1-4, 10, 11: core solver, globalFit, DRT, readers
{
  const ctx = loadCoreContext();
  const Y = ctx.Y;

  // Fix 1: dimensionless zero-gradient check + zero-sensitivity stop (single & global)
  {
    const { prog, ds } = mkCircuit(Y, 'R1(C1R2)', [10, 1e-5, 100], 1e4, 1e-1, 41);
    ['TRDL', 'LMB', 'LM'].forEach(method => {
      const r = Y.fit.run(mkJob(Y, prog, ds, [100, 100, 500], { method }));
      assert(r.ok && r.iter > 0 && r.chi2red < 1e-8, method + ': expected full fit, got ' + JSON.stringify(r));
    });
    // Zero sensitivity with nonzero residuals -> stopped (warn), not converged: zero gradient
    const dead = mkCircuit(Y, 'R1(C1R2)L1', [10, 1e-5, 100, 1e-9], 10, 1e-2, 21);
    const jDead = mkJob(Y, dead.prog, dead.ds, [10, 1e-5, 200, 1e-25]);
    jDead.lo[3] = 1e-30;
    jDead.fit = new Uint8Array([0, 0, 0, 1]);
    ['LMB', 'TRDL'].forEach(method => {
      const r = Y.fit.run(Object.assign({}, jDead, { method }));
      assert(r.ok && /zero sensitivity/.test(r.msg) && Y.fit.status(r.msg) === 'warn', method + ': ' + r.msg);
    });
    // Global fit zero sensitivity -> stopped (warn)
    const gDead = Y.globalFit.run({
      cdc: dead.prog.cdc,
      sets: [0, 1].map(i => ({ id: i + 1, f: dead.ds.f, zr: dead.ds.zr, zi: dead.ds.zi, p: Float64Array.from([10, 1e-5, 200, 1e-25]) })),
      fit: new Uint8Array([0, 0, 0, 1]), shared: new Uint8Array(4),
      lo: jDead.lo, hi: jDead.hi, weight: 'mod', method: 'LMB', maxIter: 50, tol: 1e-12
    });
    assert(gDead.ok && /zero sensitivity/.test(gDead.msg) && Y.fit.status(gDead.msg) === 'warn', 'global dead: ' + gDead.msg);
  }

  // Fix 2: failed fits return ok:false without p or chi2w:Infinity
  {
    const { prog, ds } = mkCircuit(Y, 'Wo1', [100, 1e4], 1e2, 1e-1, 21);
    const bad = mkJob(Y, prog, ds, [NaN, 1], { method: 'NM' });
    const r = Y.fit.run(bad);
    assert(r.ok === false && r.p === undefined && r.chi2w === undefined, 'NM fail shape: ' + JSON.stringify(r));
    const rLmb = Y.fit.run(Object.assign({}, bad, { method: 'LMB' }));
    assert(rLmb.ok === false && rLmb.p === undefined && rLmb.chi2w === undefined, 'LMB fail shape: ' + JSON.stringify(rLmb));
    const summ = Y.state.fitSummary([
      { stats: { ok: false, msg: 'boom' } },
      { stats: { ok: true, chi2w: Infinity, chi2red: 1, r2: 0.9 } }
    ]);
    assert.strictEqual(summ.fitted, 0, 'fitSummary should ignore failed/non-finite stats');
  }

  // Fix 3: lo = 0 on log param (lo = -Infinity) & weak diag SE fallback without erasing collinear NaNs
  {
    const { prog, ds } = mkCircuit(Y, 'R1(C1R2)', [10, 1e-5, 100], 1e4, 1e-1, 41);
    const j = mkJob(Y, prog, ds, [15, 2e-5, 80]);
    j.lo = Float64Array.from([0, 0, 0]);
    const r = Y.fit.run(j);
    assert(r.ok && !r.atBound[0] && !r.atBound[1] && !r.atBound[2]);
    assert(Number.isFinite(r.se[0]) && Number.isFinite(r.se[1]) && Number.isFinite(r.se[2]), 'expected finite SEs with lo=0');

    // Weak diag parameter L1 must not wipe out well-determined SEs of R1, C1, R2
    const weak = mkCircuit(Y, 'R1(C1R2)', [10, 2e-5, 100], 100, 1e-2, 41);
    const pWeak = Y.circuit.compile(Y.circuit.parse('R1(C1R2)L1'));
    const rWeak = Y.fit.run(mkJob(Y, pWeak, weak.ds, [15, 1e-5, 130, 1e-10], { method: 'LMB' }));
    assert(rWeak.ok && Number.isFinite(rWeak.se[0]) && Number.isFinite(rWeak.se[1]) && Number.isFinite(rWeak.se[2]) && isNaN(rWeak.se[3]),
      'weak diag fallback SEs: ' + Array.from(rWeak.se));

    // Collinear R1R2 must still yield NaN SEs
    const col = mkCircuit(Y, 'R1R2', [50, 50], 1e4, 1e-1, 41);
    const rCol = Y.fit.run(mkJob(Y, col.prog, col.ds, [50, 50], { method: 'LMB' }));
    assert(rCol.ok && isNaN(rCol.se[0]) && isNaN(rCol.se[1]), 'collinear SEs must remain NaN: ' + Array.from(rCol.se));

    // GlobalFit lo = 0
    const g = Y.globalFit.run({
      cdc: prog.cdc,
      sets: [0, 1].map(i => ({ id: i + 1, f: ds.f, zr: ds.zr, zi: ds.zi, p: Float64Array.from([15, 2e-5, 80]) })),
      fit: new Uint8Array([1, 1, 1]), shared: new Uint8Array([1, 0, 0]),
      lo: Float64Array.from([0, 0, 0]), hi: j.hi, weight: 'mod', method: 'LMB', maxIter: 100, tol: 1e-12
    });
    assert(g.ok && g.sets.every(s => !s.atBound[0] && Number.isFinite(s.se[0]) && Number.isFinite(s.se[2])));
  }

  // Fix 10: globalFit INSENS step clipping with weak L1 across datasets
  {
    const base = mkCircuit(Y, 'R1(C1R2)', [10, 2e-5, 100], 100, 1e-2, 41);
    const pWeak = Y.circuit.compile(Y.circuit.parse('R1(C1R2)L1'));
    const j0 = mkJob(Y, pWeak, base.ds, [20, 1e-5, 150, 1e-10]);
    const g = Y.globalFit.run({
      cdc: pWeak.cdc,
      sets: [0, 1].map(i => ({ id: i + 1, f: base.ds.f, zr: base.ds.zr, zi: base.ds.zi, p: Float64Array.from([20, 1e-5, 150, 1e-10]) })),
      fit: new Uint8Array([1, 1, 1, 1]), shared: new Uint8Array([1, 0, 0, 0]),
      lo: j0.lo, hi: j0.hi, weight: 'mod', method: 'LMB', maxIter: 200, tol: 1e-12
    });
    assert(g.ok && g.iter < 100 && Math.abs(g.sets[0].p[2] - 100) < 1, 'global INSENS failed: ' + g.msg + ' iter=' + g.iter + ' R2=' + g.sets[0].p[2]);
  }

  // Fix 4: DRT prepare rejects |Z| == 0 or non-finite Z
  {
    const f = Y.dataops.logspace(1e4, 1, 10);
    const zr = new Float64Array(10).fill(100).map((_, i) => i === 5 ? 0 : 100 - i * 10);
    const zi = new Float64Array(10).fill(-5); zi[5] = 0;
    assert.throws(() => Y.drt.compute({ f, zr, zi }, { method: 'tikhonov', lambda: 1e-3, source: 'both' }), /finite and nonzero/);
  }

  // Fix 11: readers zview decimal-comma space-separated + tableRows resets #normalized across #dataset
  {
    const zv = Y.readers.zview('1,0e3   10,5   -2,5\n1,0e2   20,0   -5,0\n', 'test.z');
    assert.strictEqual(zv.length, 1);
    assert.deepStrictEqual(Array.from(zv[0].f), [1000, 100]);
    assert.deepStrictEqual(Array.from(zv[0].zr), [10.5, 20]);
    assert.deepStrictEqual(Array.from(zv[0].zi), [-2.5, -5]);

    const tbl = Y.readers.headerTable(
      '#dataset First\n#normalization factor k=2\nf/Hz\tZr/Ohm.cm2\tZi/Ohm.cm2\n1\t10\t-1\n10\t5\t-2\n' +
      '#dataset Second\nf\tZr\tZi\n1\t20\t-3\n10\t10\t-4\n', 'multi.txt');
    assert.strictEqual(tbl.length, 2);
    assert.deepStrictEqual([tbl[0].factor, tbl[0].unit], [2, 'Ω·cm²']);
    assert(!tbl[1].factor && tbl[1].unit === 'Ω', 'the second dataset has the factor or the unit of the first');
  }
  console.log('ok core + readers checks');
}

// From here on the checks wait for promises. One that never settles would end this file without an error, so the exit
// code says that something failed until the last check has passed
process.exitCode = 1;

// Fix 6: workers.js mainThread cancel stops progress callbacks
(async () => {
  const scheduled = [];
  let fakeNow = 0;
  const ctx = loadCoreContext({
    Worker: undefined,
    navigator: { hardwareConcurrency: 4 },
    performance: { now: () => fakeNow },
    setTimeout(fn) { scheduled.push(fn); return scheduled.length; }
  });
  vm.runInContext(fs.readFileSync(path.join(root, 'js/workers.js'), 'utf8'), ctx, { filename: 'js/workers.js' });
  const Y = ctx.Y;
  const { prog, ds } = mkCircuit(Y, 'R1C1', [10, 1e-5], 1e4, 1, 21);
  const jobs = [1, 2, 3, 4].map(id => mkJob(Y, prog, ds, [10, 1e-5], { id }));
  let progressCalls = 0;
  const job = Y.pool.fitMany(jobs, () => { fakeNow += 30; }, () => { progressCalls++; }, { workerCount: 0 });
  assert.strictEqual(progressCalls, 1, 'initial slice should report progress once before pausing');
  job.cancel();
  while (scheduled.length) scheduled.shift()();
  await job.promise;
  assert(job.stopped(), 'job should report stopped');
  assert.strictEqual(progressCalls, 1, 'onProgress must not run after cancel(), got ' + progressCalls);
  console.log('ok workers cancel check');
})().then(async () => {
  // Fix 5, 7, 8, 9, 12, 13: UI & commands tests inside isolated browser-like vm context
  const toasts = [], logs = [], downloads = [];
  let confirmReply = true, promptReply = null, refusedAt = '', modalFn = null, fetchFn = null;
  const undoOffers = [];
  const dlg = makeEl('dialog'); dlg.open = false;
  const dsListEl = makeEl('div'), dsCountEl = makeEl('div'), dataMenuBtn = makeEl('button'), fileMenuBtn = makeEl('button');
  dataMenuBtn.setAttribute('data-menu', 'data'); fileMenuBtn.setAttribute('data-menu', 'file');
  const winListeners = {}, elStubs = {};
  const document = {
    body: makeEl('body'),
    documentElement: makeEl('html'),
    createElement: makeEl,
    querySelector(sel) {
      if (sel === '#dlg') return dlg;
      if (sel === '#ds-list') return dsListEl;
      if (sel === '#ds-count') return dsCountEl;
      if (!elStubs[sel]) {
        const e = makeEl('div');
        e.width = 400; e.height = 300; e.parentNode = makeEl('div');
        e.getContext = () => ({ save(){}, restore(){}, clearRect(){}, beginPath(){}, rect(){}, clip(){}, moveTo(){}, lineTo(){}, stroke(){}, fillRect(){}, fillText(){}, setLineDash(){}, measureText: () => ({ width: 20 }) });
        elStubs[sel] = e;
      }
      return elStubs[sel];
    },
    querySelectorAll(sel) { return sel === '[data-menu]' ? [dataMenuBtn, fileMenuBtn] : []; },
    getElementById(id) { return this.querySelector('#' + id); }
  };
  const windowObj = {
    addEventListener(t, fn) { (winListeners[t] = winListeners[t] || []).push(fn); },
    removeEventListener(t, fn) {
      if (winListeners[t]) winListeners[t] = winListeners[t].filter(x => x !== fn);
    },
    innerWidth: 1200, innerHeight: 800,
    requestAnimationFrame(fn) { return setTimeout(fn, 0); },
    cancelAnimationFrame(id) { clearTimeout(id); }
  };

  const ctx = loadCoreContext({
    selfWindow: true,
    document,
    addEventListener: windowObj.addEventListener,
    removeEventListener: windowObj.removeEventListener,
    innerWidth: 1200,
    innerHeight: 800,
    requestAnimationFrame: windowObj.requestAnimationFrame,
    cancelAnimationFrame: windowObj.cancelAnimationFrame,
    AbortController: globalThis.AbortController || function () { this.signal = {}; this.abort = function () {}; },
    fetch: (...args) => fetchFn ? fetchFn(...args) : Promise.resolve({ ok: false }),
    getComputedStyle: () => ({ getPropertyValue: () => '1' }),
    navigator: { hardwareConcurrency: 4 }
  });
  const Y = ctx.Y;
  vm.runInContext(fs.readFileSync(path.join(root, 'js/ui/theme.js'), 'utf8'), ctx, { filename: 'js/ui/theme.js' });
  Y.theme.get = () => ({ fontSize: 11, titleSize: 12, ms: 1, ls: 1, font: 'sans-serif', bg: '#fff', ink: '#000', ink2: '#666', grid: '#ddd', series: ['#00f', '#f00'], parts: ['#080'], drt: { misfit: '#00f', cv: '#f00', g: '#000', chosen: '#0a0', peaks: '#080', spectrum: '#00f' } });
  Y.ui = {
    guard: f => f,
    esc: s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])),
    parseNum: s => { const n = Number(String(s).trim().replace(',', '.')); return isFinite(n) ? n : NaN; },
    sentence: t => t.charAt(0).toUpperCase() + t.slice(1) + '.',
    toast(msg, kind, merge, snap) {
      const s = snap !== undefined ? snap : Y.history.takePending();
      toasts.push({ msg, kind, snap: s });
    },
    log(msg, kind) { logs.push({ msg, kind }); },
    progress() {},
    slices(what, list, work, done) { Y.state.setBusy(true, what, () => {}); let error = null; try { list.forEach(d => work(d)); } catch (e) { error = e; } Y.state.setBusy(false); done(error, false); },
    confirm: async () => (typeof confirmReply === 'function' ? confirmReply() : confirmReply),
    // the fields refuse a number that is not positive, as in the dialog itself
    prompt: async (title, fields) => { const v = typeof promptReply === 'function' ? promptReply() : promptReply, low = v && fields.filter(f => f.positive && v[f.key] !== undefined && !(v[f.key] > 0)); refusedAt = low ? low.map(f => f.key).join() : ''; return refusedAt ? null : v; },
    modal: async opts => (modalFn ? modalFn(opts) : null),
    readText: async f => f._text,
    menu(btn, items) { btn._lastMenu = items; },
    able() {},
    offerUndo(snap, what) { undoOffers.push({ snap, what }); },
    logEntries: () => [],
    logLoad() {}
  };
  Y.writers.download = (name, txt) => downloads.push({ name, txt });

  // Load plot2d, plots, model_search, datasets_panel, drt_tab, commands, app
  vm.runInContext(fs.readFileSync(path.join(root, 'js/ui/plot2d.js'), 'utf8'), ctx, { filename: 'js/ui/plot2d.js' });
  vm.runInContext(fs.readFileSync(path.join(root, 'js/ui/model_search.js'), 'utf8'), ctx, { filename: 'js/ui/model_search.js' });
  vm.runInContext(fs.readFileSync(path.join(root, 'js/ui/datasets_panel.js'), 'utf8'), ctx, { filename: 'js/ui/datasets_panel.js' });
  vm.runInContext(fs.readFileSync(path.join(root, 'js/ui/drt_tab.js'), 'utf8'), ctx, { filename: 'js/ui/drt_tab.js' });
  vm.runInContext(fs.readFileSync(path.join(root, 'js/ui/commands.js'), 'utf8'), ctx, { filename: 'js/ui/commands.js' });

  // Stub minimal plots for viewFor & plotted & colorVar
  const curView = { x0: 0, x1: 50, y0: -50, y1: 50 }, exported = [];
  Y.plots = {
    viewFor: () => ({ kind: 'nyq', v: curView }),
    hasPlot: tab => tab === 'nyq',
    exportPNG: async tab => { exported.push(tab); },
    plotted: () => Y.state.selected(),
    colorVar: () => '#000',
    color: () => '#00f',
    fmt: v => String(v),
    fmtF: f => f + ' Hz',
    nyqPoint: () => null,
    series: () => []
  };
  Y.app = { tab: () => 'nyq', showTab() {}, fitMode: () => 'single' };
  Y.recovery = { why: () => '', open() {} };

  // Set up two datasets
  const { prog, ds: raw } = mkCircuit(Y, 'R1(C1R2)', [10, 1e-5, 100], 1e4, 1, 10);
  Y.state.setModel(Y.circuit.parse('R1(C1R2)'), { quiet: true });
  Y.state.addDatasets([
    { name: 'dsA', f: raw.f, zr: Float64Array.from(raw.zr), zi: Float64Array.from(raw.zi) },
    { name: 'dsB', f: raw.f, zr: Float64Array.from(raw.zr).map(v => v > 40 ? 200 : 10), zi: Float64Array.from(raw.zi) }
  ]);
  const dsA = Y.state.S.datasets[0], dsB = Y.state.S.datasets[1];
  dsA.zr[0] = 200; // 1 point of dsA is outside curView=[0..50], ALL points of dsB? wait dsB has 10 pts, let's check:
  for (let i = 0; i < dsB.zr.length; i++) dsB.zr[i] = 20; // all dsB inside curView
  Y.state.selectIds([dsA.id, dsB.id]);

  // Fix 5: inView per-dataset emptiness confirmation + abort when S.busy changes during confirm
  let confirmCalls = 0;
  confirmReply = () => { confirmCalls++; return false; };
  await Y.cmd.inView(false);
  assert.strictEqual(confirmCalls, 1, 'inView(false) must confirm when ONE dataset loses all its unmasked points');

  // 1.41: deleteDatasets asks nothing; it deletes at once and offers Undo with the restore point taken before
  confirmCalls = 0;
  confirmReply = () => { confirmCalls++; return false; };
  Y.state.addDatasets([{ name: 'dsC', f: raw.f, zr: Float64Array.from(raw.zr), zi: Float64Array.from(raw.zi) }]);
  const dsC = Y.state.S.datasets.find(d => d.name === 'dsC');
  Y.state.selectIds([dsC.id]);
  Y.cmd.deleteDatasets();
  assert.strictEqual(confirmCalls, 0, 'deleteDatasets must not ask');
  assert(Y.state.S.datasets.length === 2 && !Y.state.byId(dsC.id), 'deleteDatasets deletes the selected dataset at once');
  assert(undoOffers.length === 1 && undoOffers[0].snap != null && /1 dataset/.test(undoOffers[0].what), 'deleteDatasets offers Undo: ' + JSON.stringify(undoOffers));
  Y.state.selectIds([dsA.id, dsB.id]);

  // Fix 5: Correct unit of Z rejects negative A & L (invoked via Data menu)
  Y.cmd.init();
  Y.state.selectIds([dsA.id]);
  promptReply = { unit: 'Ohm.cm', A: -2, L: -1, k: 1 };
  toasts.length = 0;
  dataMenuBtn.dispatchEvent({ type: 'click' });
  const normItem = dataMenuBtn._lastMenu.find(x => x && /Correct unit of Z/.test(x.label));
  await normItem.act();
  assert.strictEqual(refusedAt, 'A,L', 'Correct unit of Z must reject negative A and L');

  // Save plot as PNG in the File menu: the plot on screen; greyed with the reason on a tab without a plot, and with nothing selected
  const pngItem = () => { fileMenuBtn.dispatchEvent({ type: 'click' }); return fileMenuBtn._lastMenu.find(x => x && x.label === 'Save plot as PNG'); }, tabWas = Y.app.tab;
  assert.strictEqual(pngItem().off, ''); await pngItem().act(); assert.deepStrictEqual(exported, ['nyq']);
  Y.app.tab = () => 'model'; assert.strictEqual(pngItem().off, 'Open the Spectra or DRT tab first. The tab shown has no plot to save.'); Y.app.tab = tabWas;
  Y.state.selectIds([]); assert.strictEqual(pngItem().off, 'Select one or more datasets first.'); Y.state.selectIds([dsA.id]);

  // 1.77: the file dialog of every File entry shows the types of data files, not all files; Auto adds the definitions and
  // the projects it reads, too, and Open project shows projects only
  const asked = {};
  fileMenuBtn.dispatchEvent({ type: 'click' });
  for (const it of fileMenuBtn._lastMenu.filter(x => x && /…$/.test(x.label))) {
    Y.ui.pickFiles = async o => { asked[it.label] = o; return []; };
    await it.act();
  }
  const typesOf = label => asked[label].accept.split(','), AUTO = 'Auto: detect the format…', PROJECT = 'Open project…';
  const readers = Object.keys(asked).filter(l => l !== PROJECT);
  assert.strictEqual(readers.length, 7, 'every reading entry opens a file dialog: ' + readers.join(' | '));
  readers.forEach(l => {
    ['.txt', '.csv', '.dat', '.z', '.mpt', '.dta', '.par'].forEach(x => assert(typesOf(l).includes(x), l + ' must show ' + x));
    assert(typesOf(l).every(x => /^\.[a-z]+$/.test(x)), l + ' must name extensions only: ' + asked[l].accept);
    ['.pdf', '.doc', '.docx', '.xls', '.xlsx', '.exe', '.zip', '.png', '.mpr'].forEach(x => assert(!typesOf(l).includes(x), l + ' must not show ' + x));
    assert.strictEqual(asked[l].multiple, true, l + ' reads several files at once');
  });
  assert.deepStrictEqual(readers.filter(l => typesOf(l).includes('.xml') || typesOf(l).includes('.json')), [AUTO], 'only Auto reads definitions and projects as well');
  assert(typesOf(AUTO).includes('.xml') && typesOf(AUTO).includes('.json'), 'Auto must show definitions and projects');
  assert(asked[PROJECT].accept === '.json,application/json' && !asked[PROJECT].multiple, 'Open project shows projects, one at a time');

  // Fix 12: runCommand rejects non-numeric rnd*/spline/smooth args
  const zr0 = Float64Array.from(dsA.zr);
  toasts.length = 0;
  Y.cmd.runCommand('rndz>>abc');
  Y.cmd.runCommand('spline>>xyz');
  Y.cmd.runCommand('smooth>>foo&2');
  assert.strictEqual(toasts.filter(t => t.kind === 'err').length, 3, 'all 3 invalid commands must report errors');
  assert.deepStrictEqual(Array.from(dsA.zr), Array.from(zr0), 'dataset must not change on invalid command args');

  // Fix 2 & Fix 8: fitSelected single-dataset fail toast + snapshot attachment without warnOutside stealing pending
  Y.state.selectIds([dsA.id]);
  Y.state.S.model.limits.R1.min = 500; // dsA.p.R1 outside limit -> triggers warnOutside
  dsA.p.R1 = 10;
  const drtMany = (jobs, onRes) => { jobs.forEach((j, i) => onRes(Y.drt.run(j), i)); return { promise: Promise.resolve([]), cancel() {}, stopped: () => false }; };
  Y.pool = {
    drtMany, fitMany: () => ({ promise: Promise.resolve([{ id: dsA.id, ok: false, msg: 'solver boom' }]), cancel() {}, stopped: () => false })
  };
  toasts.length = 0;
  await Y.cmd.fitSelected();
  assert(toasts[0].kind === 'warn' && /outside their limits/.test(toasts[0].msg) && /Settings tab/.test(toasts[0].msg));
  assert(toasts[0].snap == null, 'warnOutside must not consume fit snapshot');
  assert(toasts[1].kind === 'err' && /dsA failed: solver boom/.test(toasts[1].msg), 'single failure toast: ' + JSON.stringify(toasts[1]));
  assert(toasts[1].snap != null, 'final fit toast must carry the fit snapshot');
  assert.strictEqual(Y.history.takePending(), null, 'no pending snapshot may remain');

  // Fix 7: model/params clear stats dot & drag-drop consumes pending snapshot
  Y.datasetsPanel.init();
  const rowsById = new Map();
  function wireRows() {
    rowsById.clear();
    Y.state.S.datasets.forEach(d => {
      const r = makeEl('div'), st = makeEl('span'), nm = makeEl('span');
      st.className = 'st ok'; nm.className = 'nm';
      r.setAttribute('data-id', d.id);
      r.querySelector = sel => sel === '.st' ? st : sel === '.nm' ? nm : null;
      rowsById.set(d.id, r);
    });
  }
  wireRows();
  dsListEl.querySelector = sel => {
    const m = /data-id="(\d+)"/.exec(sel);
    return m ? rowsById.get(+m[1]) || null : null;
  };
  dsListEl.querySelectorAll = sel => sel === '.ds' ? [...rowsById.values()] : [];
  dsA.stats = { ok: true, chi2w: 1e-3, n: 10, weight: 'mod2', chi2red: 1e-4, r2: 0.999, msg: 'converged' };
  Y.bus.emit('stats');
  assert.strictEqual(rowsById.get(dsA.id).querySelector('.st').className, 'st ok');
  // converged, but the curve is 10 % of |Z| from the points: not a good fit
  dsA.stats = { ok: true, chi2w: 0.1, n: 10, weight: 'mod2', chi2red: 1e-2, r2: 0.999, msg: 'converged' };
  Y.bus.emit('stats');
  assert.strictEqual(rowsById.get(dsA.id).querySelector('.st').className, 'st warn'); assert(/^misfit 10 % of \|Z\|, the curve is far from the points/.test(rowsById.get(dsA.id).querySelector('.st').title), rowsById.get(dsA.id).querySelector('.st').title);
  dsA.stats = null;
  Y.bus.emit('model');
  assert.strictEqual(rowsById.get(dsA.id).querySelector('.st').className, 'st');

  // Drag-drop reorder consumes pending snapshot via toast
  toasts.length = 0;
  dsListEl.dispatchEvent({ type: 'dragstart', dataTransfer: { setData() {} }, target: { closest: () => rowsById.get(dsB.id) } });
  dsListEl.dispatchEvent({ type: 'drop', target: { closest: () => rowsById.get(dsA.id) } });
  assert.strictEqual(Y.history.takePending(), null, 'drag-drop reorder must not leave dangling pending snapshot');

  // Fix 13 (drt_tab): invalid save reports err rather than "Saved the DRT of 0 datasets", and first() takes priority without dropping sel[0]
  Y.state.selectIds([dsA.id, dsB.id]);
  Y.state.setFocus(dsB.id);
  const badF = new Float64Array(10).fill(1);
  dsA.f = badF; dsA.zr = new Float64Array(10); dsA.zi = new Float64Array(10);
  dsB.f = badF; dsB.zr = new Float64Array(10); dsB.zi = new Float64Array(10);
  toasts.length = 0; downloads.length = 0;
  await Y.drtTab.saveSelected();
  assert.strictEqual(downloads.length, 0);
  assert(toasts.some(t => t.kind === 'err' && !/0 datasets/.test(t.msg)), 'drt save all failed: ' + JSON.stringify(toasts));

  // Verify drtTab.update computes dsB (first()) AND dsA (sel[0])
  dsA.f = raw.f; dsA.zr = Float64Array.from(raw.zr); dsA.zi = Float64Array.from(raw.zi); dsA.drt = null;
  dsB.f = raw.f; dsB.zr = Float64Array.from(raw.zr); dsB.zi = Float64Array.from(raw.zi); dsB.drt = null;
  Y.drtTab.init();
  Y.drtTab.show(true);
  await new Promise(r => setTimeout(r, 40));
  assert(dsB.drt && dsA.drt, 'drtTab.update must compute first() (dsB) and remaining selected (dsA)');

  // the peaks are marked on the g plot with their frequency (their τ on the τ axis) and not with their number in the table; a ? after it for a small peak
  {
    const texts = () => Y.drtTab.plots()[1].notes.map(n => n.text), small = () => dsB.drt.peaks.map(p => !!p.small);
    const marked = (unit, t, k) => assert(unit.test(t.replace(/ \?$/, '')) && / \?$/.test(t) === small()[k], JSON.stringify(texts()));
    assert(small().length > 0 && texts().length === small().length, JSON.stringify(texts()));
    texts().forEach((t, k) => marked(/^\d[\d.]* (M|k|m|µ)?Hz$/, t, k));
    assert.strictEqual(texts()[0], Y.plots.fmtF(dsB.drt.peaks[0].f, 3) + (small()[0] ? ' ?' : ''));
    Y.state.setSetting('drtX', 'tau'); Y.drtTab.show(); await new Promise(r => setTimeout(r, 40));
    assert(texts().length === small().length); texts().forEach((t, k) => marked(/^\d[\d.]*(E[-+]\d+)? s$/, t, k));
    Y.state.setSetting('drtX', 'f'); Y.drtTab.show(); await new Promise(r => setTimeout(r, 40));
    assert(texts().every(t => / Hz$| Hz \?$|[Mkmµ]Hz( \?)?$/.test(t)), JSON.stringify(texts()));
  }

  // the data of the dataset shown change while the others are computed, and the user is in another tab by then: the
  // result computed before is drawn (drt is null then). Back in the tab, it is computed again
  {
    const compute = Y.drt.compute, resistance = () => /: misfit .* R∞ = (\S+) ([^,]+), Rpol = (\S+) ([^,]+),/.exec(document.querySelector('#drt-sum').children.slice(-2)[0].textContent).slice(1);
    const peaks = () => /<th>R \/([^<]+)<\/th><th>C = τ\/R \/([^<]+)<\/th>/.exec(document.querySelector('#drt-peaks').innerHTML).slice(1).join();
    const tip = () => Y.drtTab.plots()[2].o.tooltip({ name: 'Zr', x: [1], y: [10] }, 0).split('<br>').pop();
    let n = 0; const errors = [], failed = e => { errors.push(e); }; process.on('uncaughtException', failed);
    Y.drt.compute = (...a) => { const r = compute(...a); if (++n === 2) Y.state.correctReadUnit(dsB, null, { factor: 4 }); return r; };
    try { Y.drtTab.show(); await new Promise(r => setTimeout(r, 40)); } finally { Y.drt.compute = compute; process.removeListener('uncaughtException', failed); }
    assert.deepStrictEqual(errors, [], 'the DRT tab stopped with an error when the data changed');
    assert(n === 2 && dsB.drt === null && dsB.read.factor === 4, 'the data changed between the two results');
    const old = resistance(); assert.deepStrictEqual([old[1], old[3], peaks(), tip()], ['Ω', 'Ω', 'Ω,F', '10 Ω']);
    Y.drtTab.show(); await new Promise(r => setTimeout(r, 40));
    const now = resistance(); assert.deepStrictEqual([now[1], now[3], peaks(), tip()], ['Ω', 'Ω', 'Ω,F', '10 Ω']);
    assert(Math.abs(now[2] / old[2] / 4 - 1) < 1e-2, 'Rpol ' + old[2] + ' Ω, then ' + now[2] + ' Ω');
    Y.state.correctReadUnit(dsB, null, { factor: 1 }); assert.strictEqual(dsB.read, null);
  }

  // the line under the toolbar says how many distributions are drawn, and names those of the datasets computed that have
  // none, with the reason; the axis titles of empty plots have the x axis chosen
  {
    const compute = Y.drt.compute, plotted = Y.plots.plotted, made = (name, n, falls) => ({ name, f: raw.f.slice(0, n), zr: raw.zr.slice(0, n).map((v, k) => falls ? 20 - k : v), zi: raw.zi.slice(0, n) });
    const few = [1, 2, 3, 4].map(k => made('few' + k, 5)), good = Array.from({ length: 12 }, (_, k) => made('good' + k, 10)), [a, b, c, d, flat, ...rest] = Y.state.addDatasets([...few, made('flat', 10, true), ...good]);
    const FEW = ': the DRT needs at least 6 distinct frequencies (unmasked ones when analyses leave out masked points).', FLAT = ' No DRT of flat: Zr at the lowest frequency is not above Zr at the highest, so there is no polarization resistance to distribute; check the sign of Zr, or choose Zi only as the DRT data.';
    // the last sentences of the line; first: those written with the dataset shown alone, before the others are computed
    const last = () => document.querySelector('#drt-sum').children.slice(-2)[0].textContent.replace(/^\S+: misfit .*? \d+ peaks?\./, '').replace(/^ The spectrum, residuals and peaks are those of (\S+) \(shown in Parameters\), one of /, ' $1 of ');
    Y.state.S.settings.drtAuto = false;                                          // one λ: a dataset without a DRT is counted, too (with Auto it fails before, in Y.drt.suggest)
    let n = 0, first = '', meanwhile = () => {}; Y.drt.compute = (...q) => { if (++n === 2) { first = last(); meanwhile(); } return compute(...q); };
    // the same for these datasets, the first one being shown, once m of them are computed
    const line = async (list, m = list.length) => {
      Y.state.selectIds(list.map(q => q.id)); Y.state.setFocus(list[0].id); n = 0; Y.drtTab.show(); for (let i = 0; n < m && i < 1000; i++) await new Promise(r => setTimeout(r, 5));
      assert.strictEqual(n, m); return last();
    };
    try {
      assert.strictEqual(await line([dsA, dsB]), ' dsA of 2 selected datasets; g shows all 2.');
      assert.strictEqual(await line([dsA, a, dsB]), ' dsA of 3 selected datasets; g shows 2 of them. No DRT of few1' + FEW);
      assert.strictEqual(await line([dsA, b]), ' No DRT of few2' + FEW);
      assert.strictEqual(await line([dsB, a, b, c, d, flat]), ' No DRT of few1, few2, few3 and 1 more' + FEW + FLAT);
      assert.strictEqual(await line([dsA, dsB, ...rest], 12), ' dsA of 14 selected datasets; g shows 12 of them (at most 12 are drawn at once).'); assert.strictEqual(first, '', 'before the others are computed');
      meanwhile = () => { Y.state.S.sel = new Set([dsA.id]); };                   // only dsA is selected by the time the others are computed: the line is that of the 14
      assert.strictEqual(await line([dsA, dsB, ...rest], 12), ' dsA of 14 selected datasets; g shows 12 of them (at most 12 are drawn at once).'); meanwhile = () => {};
      assert.strictEqual(await line([dsA, flat, dsB, ...rest], 12), ' dsA of 15 selected datasets; g shows 11 of them (at most 12 are drawn at once).' + FLAT);
      Y.plots.plotted = () => Y.state.selected().slice(0, 4);                     // the setting: 4 datasets drawn at most, dsA not one of them
      assert.strictEqual(await line([dsA, ...rest], 4), ' dsA of 13 selected datasets; g shows 4 of them (at most 4 are drawn at once).');
      Y.plots.plotted = () => [dsA, a, b, c];                                     // only one of the 4 has a DRT
      assert.strictEqual(await line([dsA, a, b, c, ...rest], 4), ' g shows only dsA, one of 16 selected datasets (at most 4 are drawn at once). No DRT of few1, few2, few3' + FEW);
      Y.plots.plotted = () => Y.state.selected().slice(0, 1);                     // the setting: only one drawn
      assert.strictEqual(await line([dsA, ...rest], 1), ' g shows only dsA, one of 13 selected datasets (at most 1 is drawn at once).'); Y.plots.plotted = plotted;
      // Gold: the dataset shown is computed in the window, the others in the workers (here a pool that answers at once), unless a task is running;
      // a result that still holds is not computed again
      const GOLD = ' Gold is slow: the distribution of 1 more dataset follows when the task that is running has ended.', both = ' dsA of 2 selected datasets; g shows all 2.', method = m => { Y.state.S.settings.drtMethod = m; };
      const later = async list => { Y.state.selectIds(list.map(q => q.id)); Y.state.setFocus(list[0].id); Y.drtTab.show(); await new Promise(r => setTimeout(r, 30)); return last(); };
      const pool = Y.pool.drtMany; let jobs = 0, held = null; Y.pool.drtMany = (j, onRes) => { jobs += j.length; return pool(j, onRes); };
      method('gold'); assert.strictEqual(await line([dsA], 1), ''); assert.strictEqual(jobs, 0);
      assert.strictEqual(await later([dsA, dsB, a]), ' dsA of 3 selected datasets; g shows 2 of them. No DRT of few1' + FEW); assert.deepStrictEqual([jobs, Y.drtTab.plots()[1].series.length, dsB.drt.method], [2, 2, 'gold']);
      assert.strictEqual(await later([dsA, dsB]), both); assert.strictEqual(jobs, 2, 'the results are used again');
      // the results arrive later, one by one, in any order: the curves are in the order of the list; a change of the data stops the rest
      dsB.drt = rest[0].drt = rest[1].drt = null; Y.pool.drtMany = (j, onRes) => { held = { j, onRes, cancelled: false }; return { promise: new Promise(() => {}), cancel() { held.cancelled = true; }, stopped: () => held.cancelled }; };
      assert.strictEqual(await later([dsA, dsB, rest[0], rest[1]]), ' Gold is slow: the distributions of 3 more datasets follow.'); assert.strictEqual(Y.drtTab.plots()[1].series.length, 1);
      held.onRes(Y.drt.run(held.j[2]), 2); assert.strictEqual(last(), ' dsA of 4 selected datasets; g shows 2 of them. Gold is slow: the distributions of 2 more datasets follow.');
      held.onRes(Y.drt.run(held.j[0]), 0); assert.strictEqual(Y.drtTab.plots()[1].series.map(q => q.name).join(), ['dsA', held.j[0], held.j[2]].map(q => q.id ? Y.state.S.datasets.find(d => d.id === q.id).name : q).join());
      const old = held; Y.bus.emit('data'); assert.strictEqual(old.cancelled, true, 'stopped at a change of the data'); Y.drtTab.show(); await new Promise(r => setTimeout(r, 30));
      assert.deepStrictEqual([held !== old, held.j.length], [true, 1], 'only the one still missing'); held.onRes(Y.drt.run(held.j[0]), 0); assert.strictEqual(last(), ' dsA of 4 selected datasets; g shows all 4.');
      // while a task runs the workers are not used, and the others follow when it has ended
      Y.pool.drtMany = (j, onRes) => { jobs += j.length; return pool(j, onRes); }; dsB.drt = null; jobs = 0; Y.state.S.busy = true;
      assert.strictEqual(await later([dsA, dsB]), GOLD); assert.strictEqual(jobs, 0); Y.state.S.busy = false; Y.pool.drtMany = pool;
      // drawn again before the next result, when the method or the selection has changed: the line is still that of the result drawn
      method('tikhonov'); Y.bus.emit('theme'); assert.strictEqual(last(), GOLD, 'the method changed');
      assert.strictEqual(await line([dsA, dsB]), both); method('gold'); Y.state.selectIds([]); Y.bus.emit('theme'); assert.strictEqual(last(), both, 'the method and the selection changed'); method('tikhonov');
      const titles = () => Y.drtTab.plots().map(q => q.o.xlabel + ' ' + q.o.ylabel).concat(Y.drtTab.plots().map(q => q.series.length)).join();
      await line([dsB]); assert(titles().startsWith('f /Hz Z − Z drt /%|Z|,f /Hz g, area 1,f /Hz Zr, −Zi /Ω,'), titles());
      Y.state.S.settings.drtX = 'tau'; const empty = 'τ /s Z − Z drt /%|Z|,τ /s g, area 1,τ /s Zr, −Zi /Ω,0,0,0', shown = Y.state.selectIds;
      await line([a]); assert.strictEqual(titles(), empty, 'no DRT');
      shown([]); Y.drtTab.show(); await new Promise(r => setTimeout(r, 40)); assert.strictEqual(titles(), empty, 'nothing selected');
    } finally { Y.drt.compute = compute; Y.plots.plotted = plotted; Y.state.S.settings.drtX = 'f'; Y.state.S.settings.drtMethod = 'tikhonov'; Y.state.S.settings.drtAuto = true; }
    Y.state.removeDatasets([a, b, c, d, flat, ...rest].map(q => q.id));
  }

  // Auto: each dataset gets the λ that the search suggests for it; a λ set by the user applies to all and turns it off
  {
    const st = Y.state.S.settings, q = s => document.querySelector(s), wait = () => new Promise(r => setTimeout(r, 120)), sum = () => q('#drt-sum').children.slice(-2)[0].textContent, f = Array.from({ length: 31 }, (_, k) => 10 ** (5 - k / 5));
    const cell = (name, noise) => ({ name, f, zr: f.map((x, k) => (10 + 100 / (1 + (x / 80) ** 2)) * (1 + noise * Math.sin(7.3 * k * k))), zi: f.map((x, k) => -100 * (x / 80) / (1 + (x / 80) ** 2) * (1 + noise * Math.cos(5.1 * k * k))) });
    const [clean, noisy] = Y.state.addDatasets([cell('clean', 0), cell('noisy', 0.02)]), suggested = d => { const v = Y.drt.scanValues('tikhonov', 31), sc = Y.drt.scanner(d, { method: 'tikhonov', source: 'both' }, v); v.forEach((_, k) => sc.step(k)); return v[Y.drt.bestIndex(sc.result, 'tikhonov')]; };
    assert(st.drtAuto === true); Y.state.selectIds([noisy.id, clean.id]); Y.state.setFocus(noisy.id); Y.drtTab.show(); await wait();
    assert.deepStrictEqual([clean.drt.lambda, noisy.drt.lambda], [suggested(clean), suggested(noisy)]); assert(noisy.drt.lambda > 5 * clean.drt.lambda, noisy.drt.lambda + ' ' + clean.drt.lambda);
    assert(sum().includes(' at λ = ' + q('#drt-par').value + ' (Auto), R∞ = '), sum()); assert.strictEqual(Math.abs(q('#drt-slider').value - Math.log10(noisy.drt.lambda)) < 1e-9, true); assert(q('#drt-auto').checked && !q('#drt-auto').parentNode.hidden);
    // the λ of a result that still holds is not searched again; after a change of the data it is
    const suggest = Y.drt.suggest; let searched = []; Y.drt.suggest = (d, o) => { searched.push(d.f.length); return suggest(d, o); };
    Y.drtTab.show(); await wait(); assert.deepStrictEqual(searched, []); clean.drt = null; Y.drtTab.show(); await wait(); assert.strictEqual(searched.length, 1);
    // a value that is refused does not stay in the field, a value typed applies to all
    const type = v => { q('#drt-par').value = v; document.activeElement = q('#drt-par'); q('#drt-par').dispatchEvent({ type: 'change', target: q('#drt-par') }); document.activeElement = null; }, used = q('#drt-par').value;
    toasts.length = 0; type('0'); assert.strictEqual(q('#drt-par').value, used); assert(/λ: enter a number from 1E-12 to 1E3\./.test(toasts[0].msg) && st.drtAuto, JSON.stringify(toasts));
    // off: the λ shown stays and is used for every dataset
    q('#drt-auto').checked = false; q('#drt-auto').dispatchEvent({ type: 'change', target: q('#drt-auto') }); await wait(); assert.strictEqual(st.drtAuto, false); assert(Math.abs(clean.drt.lambda / noisy.drt.lambda - 1) < 1e-9 && Math.abs(st.drtLambda - Math.log10(suggested(noisy))) < 1e-9);
    q('#drt-auto').checked = true; q('#drt-auto').dispatchEvent({ type: 'change', target: q('#drt-auto') }); await wait(); assert.strictEqual(clean.drt.lambda, suggested(clean));
    type('0.5'); await wait(); assert.strictEqual(st.drtAuto, false); assert(Math.abs(clean.drt.lambda - 0.5) < 1e-9 && Math.abs(noisy.drt.lambda - 0.5) < 1e-9 && !sum().includes('(Auto)'), sum());
    // Save DRT: one λ for each dataset, named in the summary table
    st.drtAuto = true; downloads.length = 0; toasts.length = 0; await Y.drtTab.saveSelected(); const table = downloads[0].txt.split('\n'), at = table.indexOf('#summary');
    assert(table[1].startsWith('# Tikhonov, λ chosen for each dataset from its data, data Zr and Zi;'), table[1]); assert(/^Dataset\tlambda\tRinf\/Ohm/.test(table[at + 1])); assert.deepStrictEqual(table.slice(at + 2, at + 4).map(l => l.split('\t')[0]).sort(), ['clean', 'noisy']); assert.notStrictEqual(table[at + 2].split('\t')[1], table[at + 3].split('\t')[1]);
    // stopped: no file
    Y.pool.drtMany = () => ({ promise: Promise.resolve([]), cancel() {}, stopped: () => true }); clean.drt = null; downloads.length = 0; toasts.length = 0; await Y.drtTab.saveSelected(); assert.deepStrictEqual([downloads.length, toasts[0].msg], [0, 'The DRT was stopped. No file was saved.']); assert.strictEqual(Y.state.S.busy, false); Y.pool.drtMany = drtMany;
    Y.drt.suggest = suggest; Y.state.removeDatasets([clean.id, noisy.id]);
  }

  // Fix 9 & Fix 13 (model_search defaults, idempotent stop retaining results once, and apply emitting stats)
  {
    Y.state.selectIds([dsA.id]);
    let openedBody = null;
    modalFn = async opts => { openedBody = opts.body; return null; };
    await Y.modelSearch.open();
    assert(openedBody && !/value="Wo" checked/.test(openedBody.innerHTML) && /value="W" checked/.test(openedBody.innerHTML),
      'Wo/Ws/G/HN should not be checked by default');

    // Run minimal search, click Stop during progress, then click Apply -> verify no duplicate rows and 'stats' emitted
    dsA.f = raw.f; dsA.zr = Float64Array.from(raw.zr); dsA.zi = Float64Array.from(raw.zi);
    Y.state.selectIds([dsA.id]);
    const rcProg = Y.circuit.compile(Y.circuit.parse('R1C1'));
    const rcZ = Y.circuit.impedance(rcProg, raw.f, Float64Array.from([10, 1e-5]));
    dsA.zr = rcZ.re; dsA.zi = rcZ.im;
    fetchFn = async url => {
      if (/models_2_elements\.txt/.test(url)) return { ok: true, text: async () => 'R1C1\n' };
      if (/models_1_elements\.txt/.test(url)) return { ok: true, text: async () => '' };
      return { ok: false };
    };
    const origRanking = Y.modelRank.ranking;
    let addCalls = 0;
    Y.modelRank.ranking = function (max) { const table = origRanking(max), add = table.add; table.add = e => { addCalls++; return add(e); }; return table; };
    Y.pool = require('./pool_rounds.js')((jobs, onRes) => {
        const res = jobs.map(j => ({ id: j.id, ok: true, p: Float64Array.from([10, 1e-5]), se: Float64Array.from([0.1, 0.1]),
          atBound: new Uint8Array(2), chi2w: 1e-6, chi2red: 1e-7, r2: 1, dof: 18, n: 10, iter: 2, nev: 6, msg: 'converged',
          jtj: Float64Array.from([1e4, 0, 0, 1e4]), free: Uint16Array.from([0, 1]) }));
        return {
          promise: new Promise(resolve => setTimeout(() => { res.forEach((r, i) => onRes(r, i)); resolve(res); }, 5)),
          cancel() {}
        };
    });
    let statsEmits = 0, modalCount = 0;
    Y.bus.on('stats', () => { statsEmits++; });
    modalFn = async opts => {
      modalCount++;
      if (modalCount === 1) {
        const b = opts.body;
        b.querySelector('.search-max').value = '2';
        b.querySelector('.search-mode').value = 'bic';
        b.querySelector('.search-penalty').value = '1';
        b.querySelector('.search-starts').value = '4';
        b.querySelector('.search-seed').value = '1';
        b.querySelector('.search-drop-bounds').checked = false;
        b.querySelector('.search-drop-se').checked = false;
        b.querySelector('.search-maxse').value = '50';
        b.querySelectorAll = s => s === '.search-kinds input[type=checkbox]:checked' ? [{ value: 'R' }, { value: 'C' }] : [];
        return opts.buttons[1].onClick() !== false ? opts.buttons[1].value : null;
      }
      const b = opts.body;
      b.querySelectorAll = () => [];
      if (opts.onOpen) {
        const fakeDlg = makeEl('dialog');
        fakeDlg.querySelectorAll = () => [makeEl('button'), makeEl('button'), makeEl('button')];
        opts.onOpen({ closest: () => fakeDlg });
      }
      for (let i = 0; i < 400 && !addCalls; i++) await new Promise(r => setTimeout(r, 5));      // the first result; a fixed time was too short on a busy computer
      opts.buttons[0].onClick(); // user clicks Stop once
      const tbody = b.querySelector('tbody');
      if (tbody.children.length) tbody.children[0].onclick(); // select top row
      opts.buttons[2].onClick(); // Apply button triggers stop() again
      return 'apply';
    };
    await Y.modelSearch.open();
    Y.modelRank.ranking = origRanking;
    assert.strictEqual(addCalls, 1, 'retain/stop must add entry only once even across Stop + Apply + close, got ' + addCalls);
    assert(statsEmits > 0, 'applying model search circuit must emit stats');
  }

  // Fix 13 (plot2d right-click & validView guard)
  {
    const cv = makeEl('canvas');
    cv.width = 400; cv.height = 300; cv.parentNode = makeEl('div');
    cv.getContext = () => ({ save(){}, restore(){}, clearRect(){}, beginPath(){}, rect(){}, clip(){}, moveTo(){}, lineTo(){}, stroke(){}, fillRect(){}, fillText(){}, setLineDash(){}, measureText: () => ({ width: 20 }) });
    let clicks = 0, manual = 0;
    const p = new Y.Plot2D(cv, { onClick: () => { clicks++; }, onManualView: () => { manual++; } });
    p.view = { x0: 0, x1: 100, y0: 0, y1: 100 };
    p.box = { x0: 20, x1: 380, y0: 20, y1: 280 };
    cv.dispatchEvent({ type: 'mousedown', button: 2, clientX: 100, clientY: 100 });
    winListeners.mouseup.forEach(fn => fn({}));
    assert.strictEqual(clicks, 0, 'unmoved right-click must not fire onClick');

    // Huge zoom-out causing Infinity view -> rejected cleanly (view stays [-1e308, 1e308] rather than Infinity)
    p.view = { x0: -1e308, x1: 1e308, y0: 0, y1: 100 };
    cv.dispatchEvent({ type: 'wheel', clientX: 100, clientY: 100, deltaY: 500 });
    assert(isFinite(p.view.x0) && isFinite(p.view.x1) && p.view.x1 > p.view.x0, 'invalid view zoom should be rejected');
    assert.strictEqual(manual, 0);
  }

  // Fix 5 (app.js window drop ignored when #dlg is open, while still calling preventDefault)
  {
    const appWin = {}, appDocListeners = {};
    const appDlg = makeEl('dialog'); appDlg.open = true;
    const stubEl = makeEl('div'); stubEl.value = 'g';      // it stands for every element of the page but the dialog and those of the Fit options below
    const bar = {}, heard = {}, ran = [];
    ['#fit-mode', '#fit-mode-row', '#fit-mode-hint', '#fit-thorough-row', '#fit-thorough-hint', '#btn-fit'].forEach(s => { bar[s] = makeEl('div'); });
    bar['#fit-mode'].options = ['single', 'series', 'global'].map(value => ({ value, disabled: false }));
    const appDoc = {
      body: makeEl('body'),
      documentElement: makeEl('html'),
      addEventListener(t, fn) { (appDocListeners[t] = appDocListeners[t] || []).push(fn); },
      querySelector(s) { return s === '#dlg' ? appDlg : bar[s] || stubEl; },
      querySelectorAll() { return []; },
      getElementById() { return stubEl; }
    };
    const appWinL = {};
    appWin.addEventListener = (t, fn) => { (appWinL[t] = appWinL[t] || []).push(fn); };
    appWin.matchMedia = () => ({ matches: false, addEventListener() {} });
    appWin.innerWidth = 1200;
    let readCalls = 0;
    const noop = () => {}, shown = [];
    const appCtx = vm.createContext({
      document: appDoc, window: appWin, localStorage: { getItem: () => null, setItem: () => {} },
      getComputedStyle: () => ({ getPropertyValue: () => '300' }),
      matchMedia: appWin.matchMedia,
      setTimeout, clearTimeout, Array, Object, Number, String, Boolean, Math,
      Y: {
        state: { S: { settings: { theme: 'light', drtSource: 'both', drtMethod: 'tikhonov' }, datasets: [], sel: new Set(), model: {} },
          restore: noop, store: noop, load: () => null, setSetting: noop, byId: () => null, first: () => null, selected: () => [], thoroughNow: () => true },
        fit: { TRIES: 16, MORE_TRIES: 64, SHORT: 30 }, globalFit: { STARTS: 8 },
        bus: { on(ev, fn) { (heard[ev] = heard[ev] || []).push(fn); }, emit: noop },
        plots: { init: noop, redrawAll: noop, show(tab) { shown.push(tab); } }, drtTab: { init: noop, show: noop }, datasetsPanel: { init: noop },
        paramsPanel: { init: noop, commitEditing: () => '', refusedField: () => '' }, modelEditor: { init: noop },
        cmd: { init: noop, syncButtons: noop, why: () => '', readFiles() { readCalls++; }, globalFit() { ran.push('global'); }, fitSelected(series) { ran.push(series ? 'series' : 'single'); } },
        pool: { usingWorkers: () => false, size: () => 0 }, ui: { toast: noop, able: noop, guard: f => f, fault: noop }, recovery: { init: noop, unsaved: () => false }, version: 'test',
        history: { init: noop }, theme: { refresh: noop }
      }
    });
    vm.runInContext(fs.readFileSync(path.join(root, 'js/app.js'), 'utf8'), appCtx, { filename: 'js/app.js' });
    (appDocListeners.DOMContentLoaded || []).forEach(fn => fn());
    let prevented = false;
    (appWinL.drop || []).forEach(fn => fn({ dataTransfer: { types: ['Files'], files: [{ name: 'a.txt' }] }, preventDefault() { prevented = true; } }));
    assert(prevented, 'window drop must call preventDefault even when modal dialog is open');
    assert.strictEqual(readCalls, 0, 'window drop must not readFiles while #dlg is open');
    appDlg.open = false;
    (appWinL.drop || []).forEach(fn => fn({ dataTransfer: { types: ['Files'], files: [{ name: 'a.txt' }] }, preventDefault() {} }));
    assert.strictEqual(readCalls, 1, 'window drop should readFiles once #dlg is closed');
    // the plots are told of every tab, also of one without plots: the view shown last must not be drawn behind it
    ['zr', 'model', 'eis'].forEach(tab => appCtx.Y.app.showTab(tab));
    assert.deepStrictEqual(shown.slice(-3), ['zr', 'model', 'zr']);

    // Series and Global need two selected datasets or more. With fewer, the mode in force is Individual whatever was chosen: the list shows it, offers nothing
    // else and says why in its tooltip, and Fit makes an individual fit. The mode chosen stays, and is in force again with two.
    const St = appCtx.Y.state.S, list = bar['#fit-mode'], tell = ev => (heard[ev] || []).forEach(fn => fn());
    const fitted = () => { ran.length = 0; bar['#btn-fit'].dispatchEvent({ type: 'click' }); return ran.join(); };
    const seen = () => [appCtx.Y.app.fitMode(), list.value, list.options.filter(o => o.disabled).map(o => o.value).join(), St.fitMode, bar['#btn-fit'].dataset.tip, fitted()];
    const pick = n => { St.sel = new Set([1, 2, 3].slice(0, n)); tell('selection'); return seen(); };
    const few = 'Series and Global need two or more selected datasets: with fewer, a fit is an individual one.', one = 'Fit selected datasets (F9)';
    St.datasets = [{ id: 1 }, { id: 2 }, { id: 3 }]; St.thorough = true; St.fitMode = 'series';
    assert.deepStrictEqual([pick(0), pick(1), pick(2), pick(3)], [['single', 'single', 'series,global', 'series', one, 'single'], ['single', 'single', 'series,global', 'series', one, 'single'],
      ['series', 'series', '', 'series', 'Fit selected datasets as a series (F9)', 'series'], ['series', 'series', '', 'series', 'Fit selected datasets as a series (F9)', 'series']]);
    St.fitMode = 'global'; tell('fitmode');
    assert.deepStrictEqual([seen(), pick(1)], [['global', 'global', '', 'global', 'Global fit of selected datasets (F9)', 'global'], ['single', 'single', 'series,global', 'global', one, 'single']]);
    assert.strictEqual(bar['#fit-mode-row'].title, few + ' Global, the mode chosen, is in force again as soon as two are selected.');
    St.fitMode = 'single'; tell('fitmode');
    assert.deepStrictEqual([bar['#fit-mode-row'].title, pick(2)], [few, ['single', 'single', '', 'single', one, 'single']]);
    assert.strictEqual(bar['#fit-mode-row'].title, 'Each selected dataset is fitted on its own, in parallel.');
    assert.strictEqual(bar['#fit-mode-row'].hidden, false); St.datasets = [{ id: 1 }]; tell('datasets'); assert.strictEqual(bar['#fit-mode-row'].hidden, true);      // one dataset in memory: no row
    // the explanations are the tooltips of the rows, and the description of the controls for a screen reader, in a paragraph that is not shown. Only a Thorough
    // search that is ticked and not made says so under its box
    const told = s => [bar[s + '-hint'].className, bar[s + '-hint'].textContent === bar[s + '-row'].title];
    St.datasets = [{ id: 1 }, { id: 2 }, { id: 3 }]; St.fitMode = 'series'; tell('fitmode');
    assert.deepStrictEqual([told('#fit-mode'), told('#fit-thorough')], [['vh', true], ['vh', true]]);
    assert(/^For spectra that change step by step /.test(bar['#fit-mode-row'].title) && /^The dataset fitted first, the one shown in Parameters, is also fitted from 64 or more /.test(bar['#fit-thorough-row'].title));
    assert(!/Not ticked/.test(bar['#fit-thorough-row'].title), 'in a series the tooltip of the box says what the box does, and the Help the rest');
    appCtx.Y.state.thoroughNow = () => false; tell('settings');
    assert.deepStrictEqual([bar['#fit-thorough-hint'].className, bar['#fit-thorough-hint'].textContent, bar['#fit-thorough-row'].title.slice(0, 43)],
      ['hint fit-mode-hint', 'Not made now: Max iterations is 30 or fewer.', 'Not made now: Max iterations is 30 or fewer']);
    St.thorough = false; tell('fitmode'); assert.deepStrictEqual(told('#fit-thorough'), ['vh', true]);      // not ticked: nothing to tell under it
  }

  // Fix 13 (plots.js legendMax sync)
  {
    const plotsSrc = fs.readFileSync(path.join(root, 'js/ui/plots.js'), 'utf8');
    assert(/\[P\.zr,\s*P\.zi,\s*P\.mod\]\.forEach\(function \(p\) \{ p\.setOptions\(\{ legendMax: S\.settings\.legendMax \}\); \}\)/.test(plotsSrc));
  }

  console.log('ok UI & commands checks');
  console.log('ALL REVIEW 11 TESTS PASSED'); process.exitCode = 0;
}).catch(e => { console.error(e); process.exit(1); });
