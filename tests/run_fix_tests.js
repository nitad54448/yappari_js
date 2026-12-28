/* Regression tests for the review fixes (LM damping, project loading, missing fields, normalization of
 * remembered values, space-separated export, fit metadata, null statistics), and for the second review (MFLI csv
 * recursion, endless tick loops, global-fit standard errors, fit status, model-only export, masked points in
 * spline and smooth, DRT block in Save data, MFLI phase, element start values, Gold iterations), and for the
 * code review of 1.52 (SE of dependent parameters, table headings, units, quotes and repeated sweeps) and of 1.56
 * (standard deviation and unit headings, project validation, DRT of Zi alone, Z-HIT short ranges);
 * called from run_core_tests.js */
'use strict';
module.exports = function (Y, ok, close) {
  const S = Y.state.S;
  const R1 = (lo, hi) => ({ lo: Float64Array.from([lo]), hi: Float64Array.from([hi]) });

  // ---------- 1. LM / LMB: damping no longer scales with the size of JᵀJ
  {
    const n = 20, f = Float64Array.from({ length: n }, (_, k) => 10 ** (k - 5));
    const zi = new Float64Array(n), s = new Float64Array(n).fill(1e-6);
    const base = { id: 1, cdc: 'R', f, zi, p: Float64Array.from([100]), fit: Uint8Array.from([1]), maxIter: 2500, tol: 1e-12 };
    for (const m of ['LM', 'LMB', 'TRDL']) {
      const r = Y.fit.run(Object.assign({}, base, R1(1e-3, 1e9), { zr: new Float64Array(n).fill(50), sr: s, si: s, method: m, weight: 'mod' }));
      close(r.p[0], 50, 1e-9, 'tiny sigma, ' + m + ' reaches 50 Ω');
      const u = Y.fit.run(Object.assign({}, base, R1(1e-3, 1e12), { zr: new Float64Array(n).fill(5e6), p: Float64Array.from([1e7]), method: m, weight: 'unit' }));
      close(u.p[0], 5e6, 1e-9, 'equal weights, 5 MΩ, ' + m);
    }
    for (const m of ['LM', 'LMB']) {
      const zr = new Float64Array(n).fill(50);
      const g = Y.globalFit.run(Object.assign({ cdc: 'R', fit: Uint8Array.from([1]), shared: Uint8Array.from([1]), weight: 'mod', method: m, maxIter: 2500, tol: 1e-12,
        sets: [{ id: 1, f, zr, zi, sr: s, si: s, p: Float64Array.from([100]) }, { id: 2, f, zr, zi, sr: s, si: s, p: Float64Array.from([100]) }] }, R1(1e-3, 1e9)));
      close(g.sets[0].p[0], 50, 1e-9, 'global fit, tiny sigma, ' + m);
    }
    // stagnation is not reported as convergence
    const P = new Y.fit.Problem(Object.assign({ f, zr: new Float64Array(n).fill(50), zi, sr: s, si: s, p: Float64Array.from([100]), fit: Uint8Array.from([1]), method: 'LMB', weight: 'mod' }, R1(1e-3, 1e9)), Y.fit.getProg('R'));
    ok(Y.fit.stalled(P, P.initialX(), 1e-12), 'a point away from the minimum is detected as stalled');
    const P2 = new Y.fit.Problem(Object.assign({ f, zr: new Float64Array(n).fill(50), zi, sr: s, si: s, p: Float64Array.from([50]), fit: Uint8Array.from([1]), method: 'LMB', weight: 'mod' }, R1(1e-3, 1e9)), Y.fit.getProg('R'));
    ok(!Y.fit.stalled(P2, P2.initialX(), 1e-12), 'the minimum is not reported as stalled');
    ok(Y.fit.status(Y.fit.STALL_MSG) === 'warn' && Y.fit.status('converged: x') === 'ok' && Y.fit.status('iteration limit reached') === 'warn', 'fit status from message');
  }

  // helpers for state tests
  const mk = name => ({ name, f: [1000, 100, 10], zr: [10, 20, 30], zi: [-1, -2, -3] });
  function reset(cdc) {
    S.datasets = []; S.sel.clear();
    Y.state.setModel(cdc ? Y.circuit.parse(cdc) : null, { quiet: true, limits: {}, shared: {} });
    Y.state.addDatasets([mk('a'), mk('b')]);
  }

  // ---------- 2. a malformed project leaves the current state untouched
  {
    reset('R(RC)');
    S.settings.method = 'LM';
    const good = JSON.parse(Y.writers.projectJSON(S));
    const cases = {
      'invalid circuit': Object.assign({}, good, { model: { cdc: 'R(R' } }),
      'short Zr': Object.assign({}, good, { datasets: [Object.assign({}, good.datasets[0], { zr: [1, 2] })] }),
      'non-numeric Zi': Object.assign({}, good, { datasets: [Object.assign({}, good.datasets[0], { zi: [1, 'x', 3] })] }),
      'negative frequency': Object.assign({}, good, { datasets: [Object.assign({}, good.datasets[0], { f: [1, -2, 3] })] }),
      'future version': Object.assign({}, good, { version: 99 }),
      'bad limits': Object.assign({}, good, { model: Object.assign({}, good.model, { limits: { R0: { min: 5, max: 1 } } }) })
    };
    Object.keys(cases).forEach(k => {
      const before = { n: S.datasets.length, cdc: S.model.cdc, method: S.settings.method, ids: S.datasets.map(d => d.id).join() };
      let threw = false;
      try { Y.state.loadProject(JSON.parse(JSON.stringify(Object.assign({}, cases[k], { settings: { method: 'NM' } })))); } catch (e) { threw = true; }
      ok(threw && S.datasets.length === before.n && S.model.cdc === before.cdc && S.settings.method === before.method &&
         S.datasets.map(d => d.id).join() === before.ids, 'bad project (' + k + ') is rejected and nothing changes');
    });
    const cdc0 = S.model.cdc;
    Y.state.loadProject(good);
    ok(S.datasets.length === 2 && S.model.cdc === cdc0 && S.settings.method === 'LM', 'a good project still loads');
    Y.state.loadProject(Object.assign({}, good, { settings: { method: 'nonsense', maxIter: 'x', tol: 1e-6 } }));
    ok(S.settings.method === 'TRDL' && S.settings.maxIter === 2500 && S.settings.tol === 1e-6, 'unknown setting values fall back to the defaults');
  }

  // ---------- 2b. a project keeps every setting, the start values of new elements and the labels
  {
    reset('R(RQ)');
    S.settings = Y.state.defaults();                 // the cases above leave some changed
    const d0 = Y.state.defaults(), changed = {};
    // every switch the other way, and other valid values for the DRT choices
    Object.keys(d0).forEach(k => { if (typeof d0[k] === 'boolean') changed[k] = !d0[k]; });
    Object.assign(changed, { drtMethod: 'gold', drtSource: 'im', drtLambda: -1.5, drtX: 'tau', resid: 'rel', theme: 'dark', maxIter: 777 });
    Object.keys(changed).forEach(k => { S.settings[k] = changed[k]; });
    ok(['contrib', 'nyqLegend', 'showLabels', 'schematicValues'].every(k => k in changed), 'the new switches are among the settings checked');
    Y.elementOverrides = { Q: [{ def: 2e-6, min: 1e-9, max: 1e-3, fit: true }, { def: 0.9 }] };
    S.datasets[0].notes = [100];
    const doc = JSON.parse(Y.writers.projectJSON(S));
    S.settings = Y.state.defaults(); Y.elementOverrides = {}; S.datasets[0].notes = [];
    Y.state.loadProject(doc);
    const lost = Object.keys(d0).filter(k => JSON.stringify(S.settings[k]) !== JSON.stringify(k in changed ? changed[k] : d0[k]));
    ok(!lost.length, 'every setting comes back from a project' + (lost.length ? ', not: ' + lost.join(', ') : ''));
    ok(Y.elementOverrides.Q && Y.elementOverrides.Q[0].def === 2e-6 && Y.elementOverrides.Q[1].def === 0.9, 'start values of new elements come back from a project');
    ok(S.datasets.some(d => d.notes.length === 1 && d.notes[0] === 100), 'frequency labels come back from a project');
    Y.state.loadProject(Object.assign({}, doc, { elements: {} }));
    ok(Object.keys(Y.elementOverrides).length === 0, 'a project without changed start values of new elements leaves the built-in ones');
    S.settings = Y.state.defaults(); Y.elementOverrides = {};
  }

  // ---------- 3. missing fields do not shift columns
  {
    for (const [sep, ch] of [['comma', ','], ['semicolon', ';'], ['tab', '\t']]) {
      const txt = ['1', '10', '-1', '7'].join(ch) + '\n' + ['2', '', '-3', '88'].join(ch) + '\n' + ['3', '30', '-4', '9'].join(ch) + '\n';
      const d = Y.readers.threeColumns(txt, 'x.csv', sep);
      ok(d[0].f.length === 2 && d[0].f[1] === 3 && d[0].zr[1] === 30 && d.skipped === 1, 'missing Zr rejected, ' + sep);
      const a = Y.readers.threeColumns(txt, 'x.csv', 'auto');
      ok(a[0].f.join() === '1,3' && a.skipped === 1, 'missing Zr rejected, auto separator for ' + sep);
      const b = Y.readers.numericBlocks(txt, 'x.csv', sep);
      ok(b[0].f.join() === '1,3' && b.skipped === 1, 'numeric blocks: missing Zr rejected, ' + sep);
    }
    const t = Y.readers.threeColumns('1,10,-1,\n2,20,-2,\n', 'x.csv', 'comma');
    ok(t[0].f.length === 2 && !t.skipped, 'trailing separators are fine');
  }

  // ---------- 4. a correction of the unit of Z keeps remembered parameter values
  {
    reset('R(RC)');
    const ds = S.datasets[0];
    const C = Y.state.names().filter(n => /^C/.test(n))[0];
    ds.p[C] = 2e-6; ds.fit[C] = false;
    Y.state.setModel(Y.circuit.parse('R(RR)'), { quiet: true });
    const memBefore = ds.mem[C];
    Y.state.correctReadUnit(ds, null, { factor: 2 });
    ok(memBefore[0] === 2e-6, 'the old remembered pair (shared with undo records) is not modified');
    Y.state.setModel(Y.circuit.parse('R(RC)'), { quiet: true });
    close(ds.p[C], 1e-6, 1e-12, 'remembered capacitance scaled by 1/k');
    ok(ds.fit[C] === false, 'remembered fit flag kept');
  }

  // ---------- 6. every export separator reads back with its standard deviations
  {
    const ds = { name: 'sig', f: Float64Array.from([1000, 100, 10]), zr: Float64Array.from([10, 20, 30]), zi: Float64Array.from([-1, -2, -3]),
                 sr: Float64Array.from([0.1, 0.2, 0.3]), si: Float64Array.from([0.4, 0.5, 0.6]), mask: new Uint8Array(3) };
    const calc = () => ({ re: Float64Array.from([11, 21, 31]), im: Float64Array.from([-1, -2, -3]) });
    for (const sep of ['tab', 'comma', 'semicolon', 'space']) {
      const d = Y.readers.headerTable(Y.writers.dataText([ds], { sep, calc: true }, calc), 'x.txt');
      ok(d.length === 1 && d[0].zr[2] === 30 && d[0].sr && d[0].sr[1] === 0.2 && d[0].si[2] === 0.6, 'export and read back with sigma, ' + sep);
    }
  }

  // ---------- 7. results record the settings of the submitted job
  {
    reset('R');
    S.settings.method = 'TRDL'; S.settings.maxIter = 2500;
    const ds = S.datasets[0];
    Y.state.applyResult(ds, { p: Float64Array.from([5]), chi2w: 1, chi2red: 1, r2: 1, n: 3, iter: 4, msg: 'converged: x', ok: true },
      Object.assign(Y.state.jobMeta({ method: 'LMB', weight: 'unit', maxIter: 77, tol: 1e-5 }), { global: true }));
    ok(ds.stats.method === 'LMB' && ds.stats.weight === 'unit' && ds.stats.maxIter === 77 && ds.stats.tol === 1e-5, 'job settings stored with the result');
    const fs = Y.state.fitSummary([ds]);
    ok(/bounded/.test(fs.method) && /global/.test(fs.method) && /equal/.test(fs.weight) && fs.iter === '77, 0.00001', 'summary from stored settings, not current ones');
    ok(/method: Levenberg/.test(Y.writers.paramsText([ds], ['R0'], Object.assign({ cdc: 'R' }, fs))), 'parameter export heading uses the stored method');
  }

  // ---------- empty datasets (all points deleted) save and reopen
  {
    reset('R');
    Y.dataops.removePoints(S.datasets[0], Uint8Array.from([1, 1, 1]));
    ok(S.datasets[0].f.length === 0, 'all points of a dataset deleted');
    let err = null;
    try { Y.state.loadProject(JSON.parse(Y.writers.projectJSON(S))); } catch (e) { err = e.message; }
    ok(!err && S.datasets.length === 2 && S.datasets[0].f.length === 0 && S.datasets[1].f.length === 3, 'project with an empty dataset reopens' + (err ? ' (' + err + ')' : ''));
  }

  // ---------- rows missing their last required column are counted as skipped
  {
    for (const [sep, ch] of [['comma', ','], ['semicolon', ';'], ['tab', '\t']]) {
      const txt = ['1', '10', '-1'].join(ch) + '\n' + ['2', '20', ''].join(ch) + '\n' + ['3', '30', '-3'].join(ch) + '\n';
      const d = Y.readers.threeColumns(txt, 'x.csv', sep), b = Y.readers.numericBlocks(txt, 'x.csv', sep);
      ok(d[0].f.join() === '1,3' && d.skipped === 1 && b.skipped === 1, 'missing last column counted as skipped, ' + sep);
    }
  }

  // ---------- 8. NaN statistics survive a project round trip as NaN
  {
    reset('R');
    const ds = S.datasets[0];
    ds.stats = { chi2w: 1, chi2red: NaN, r2: NaN, n: 3, se: {}, bound: {}, msg: 'converged: x', ok: true, method: 'TRDL', weight: 'mod' };
    Y.state.loadProject(JSON.parse(Y.writers.projectJSON(S)));
    const st = S.datasets[0].stats;
    ok(Number.isNaN(st.r2) && Number.isNaN(st.chi2red) && st.chi2w === 1, 'null statistics restored as NaN');
  }

  // ---------- settings files: values of the wrong type are ignored, missing keys keep the current values
  {
    const d = Y.state.defaults();
    ok(d.weight === 'mod2', 'default weight of each point: 1/|Z|²');
    ok(d.nyqSquare === false, 'square Nyquist plot is off by default');
    const st = Y.state.cleanSettings({ maxIter: 'abc', nyqEqual: 'false', nyqSquare: true, tol: -1, method: 'XX', bogus: 1, simPoints: Infinity },
                                     Object.assign({}, d, { maxPlots: 7 }));
    ok(st.maxIter === d.maxIter && st.nyqEqual === d.nyqEqual && st.nyqSquare === true && st.tol === d.tol && st.method === d.method &&
       !('bogus' in st) && st.simPoints === d.simPoints && st.maxPlots === 7, 'settings file cleaned (wrong types ignored, other keys kept)');
    ok(Y.state.cleanSettings(null).method === d.method && Y.state.cleanSettings([1, 2]).maxIter === d.maxIter, 'no settings object: defaults');
  }

  // ======================================================================== second review
  const sim = (cdc, pv, f) => Y.circuit.impedance(Y.circuit.compile(Y.circuit.parse(cdc)), f, Float64Array.from(pv));
  const lcg = s => () => ((s = (1664525 * s + 1013904223) >>> 0) / 4294967296);
  const limits = pr => ({ lo: Float64Array.from(pr.params.map(pp => Y.paramDefault(pp.kind, pp.pi).min)), hi: Float64Array.from(pr.params.map(pp => Y.paramDefault(pp.kind, pp.pi).max)) });
  const noisy = (z, seed) => { const r = lcg(seed), zr = Float64Array.from(z.re), zi = Float64Array.from(z.im);
    for (let k = 0; k < zr.length; k++) { const m = Math.hypot(zr[k], zi[k]); zr[k] += 0.005 * m * (2 * r() - 1); zi[k] += 0.005 * m * (2 * r() - 1); } return { zr, zi }; };

  // ---------- 2. "fieldname" outside the chunk line: a one-column-per-field table, read without endless recursion
  {
    const t = '% LabOne, columns: chunk, timestamp, frequency, realz, imagz (no fieldname)\nchunk;timestamp;frequency;realz;imagz\n0;1;1000;10;-5\n0;2;100;20;-8\n';
    let d = null, err = '';
    try { d = Y.readers.auto(t, 'x.csv', 'auto'); } catch (e) { err = e.message; }
    ok(d && d.length === 1 && d[0].f.length === 2 && d[0].zi[1] === -8, 'one-column-per-field LabOne table with "fieldname" in a comment' + (err ? ' (' + err + ')' : ''));
    ok(Y.readers.mfliCsv(t, 'x.csv')[0].zr[0] === 10, 'MFLI csv menu on such a table reads it as a table');
  }

  // ---------- 3. tick loops end: a range below the floating-point resolution, a log axis zoomed far out
  {
    const vm = require('vm'), fs = require('fs'), path = require('path'), root = path.join(__dirname, '..');
    const ctx2d = new Proxy({}, { get: (t, k) => k === 'measureText' ? () => ({ width: 10 }) : (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } });
    const el = () => ({ getContext: () => ctx2d, style: {}, addEventListener() {}, appendChild() {}, setAttribute() {}, toDataURL: () => '' });
    const T = { fontSize: 11, titleSize: 12, ms: 1, ls: 1, font: 'sans-serif', series: ['#00f'], parts: ['#f00'] };
    const sb = vm.createContext({ Y: { theme: { get: () => T, ramp: n => Array(n).fill('#000') } }, document: { createElement: el }, window: { addEventListener() {}, devicePixelRatio: 1 }, requestAnimationFrame: () => 0 });
    ['js/ui/plot2d.js', 'js/ui/plot3d.js'].forEach(f => vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), sb, { filename: f }));
    const run = code => { try { return vm.runInContext(code, sb, { timeout: 5000 }); } catch (e) { return 'error: ' + e.message; } };
    const flat = "[{ name: 'a', group: 1, x: [1, 2, 3], y: [100, 100.00000000000001, 100], mode: 'markers' }]";
    const span = run(`var p = new Y.Plot2D(null, { width: 400, height: 300 }); p.setSeries(${flat}); p.view.y1 - p.view.y0`);
    ok(Math.abs(span - 20) < 1e-9, 'values one ulp apart: plotted as one value, ±10 % (' + span + ')');
    ok(run(`var q = new Y.Plot2D(null, { width: 400, height: 300, ylog: true }); q.setSeries(${flat}); 'done'`) === 'done', 'same on a log axis');
    ok(run(`var z = new Y.Plot2D(null, { width: 400, height: 300, xlog: true }); z.setSeries([{ name: 'a', group: 1, x: [1, 10], y: [1, 2], mode: 'markers' }]);
            z.view = { x0: -1e12, x1: 1e12, y0: 0, y1: 3 }; z.draw(); 'done'`) === 'done', 'log axis zoomed out to 10^±1e12 draws at once');
    ok(run(`var d3 = new Y.Plot3D({ clientWidth: 600, clientHeight: 400, appendChild: function () {} });
            d3.setData({ x: [1, 2, 3], y: [0, 1, 2], z: [100, 100.00000000000001, 100], labels: { x: 'x', y: 'y', z: 'z' } }); 'done'`) === 'done', '3D plot of values one ulp apart');
  }

  // ---------- 5. global fit: standard errors with a singular local block, and with a parameter on its limit
  {
    const f = Y.dataops.logspace(1e5, 1e-1, 41), A = Y.circuit.compile(Y.circuit.parse('R(RC)(RL)')), B = Y.circuit.compile(Y.circuit.parse('R(RC)'));
    const setsA = [], setsB = [];
    for (let i = 0; i < 4; i++) {
      const z = noisy(sim('R(RC)', [20 + 10 * i, 1000, 1e-6], f), 10 + i);
      setsA.push({ id: i, f, zr: z.zr, zi: z.zi, p: Float64Array.from([25 + 5 * i, 800, 2e-6, 100, 1e-15]) });   // R3 ‖ 1 fH: no effect at all
      setsB.push({ id: i, f, zr: z.zr, zi: z.zi, p: Float64Array.from([25 + 5 * i, 800, 2e-6]) });
    }
    const ga = Y.globalFit.run(Object.assign({ cdc: A.cdc, sets: setsA, fit: Uint8Array.from([1, 1, 1, 1, 0]), shared: Uint8Array.from([0, 1, 1, 0, 1]), weight: 'mod', method: 'LMB', maxIter: 500, tol: 1e-12 }, limits(A)));
    const gb = Y.globalFit.run(Object.assign({ cdc: B.cdc, sets: setsB, fit: Uint8Array.from([1, 1, 1]), shared: Uint8Array.from([0, 1, 1]), weight: 'mod', method: 'LMB', maxIter: 500, tol: 1e-12 }, limits(B)));
    // each variance is the larger of two: that of the residuals, the same in both fits, and that of (JᵀJ)⁻¹, the same but for its factor χ²red (the parameter
    // without effect counts in the degrees of freedom). So the ratio of the errors lies between 1 and the root of the ratio of the χ²red
    const ratio = j => ga.sets[0].se[j] / gb.sets[0].se[j], k = Math.sqrt(ga.chi2red / gb.chi2red), same = v => v > Math.min(1, k) - 1e-3 && v < Math.max(1, k) + 1e-3;
    ok(same(ratio(1)) && same(ratio(2)) && Math.abs(k - 1) < 0.02, 'parameter without effect in a local block: shared SE as without it (' + ratio(1).toFixed(4) + ', ' + ratio(2).toFixed(4) + '; χ²red ' + k.toFixed(4) + ')');
    ok(ga.sets.every(s => isFinite(s.se[0]) && isNaN(s.se[3])), 'its own SE is missing, the other local SE of that dataset is kept');
    const pr = Y.circuit.compile(Y.circuit.parse('R(RQ)')), L = limits(pr), sets = [];
    L.hi[3] = 0.7;                                                          // n held against a limit below its true 0.88
    for (let i = 0; i < 4; i++) { const z = noisy(sim('R(RQ)', [20 + 5 * i, 1000 * (1 + i), 2e-6, 0.88], f), 30 + i); sets.push({ id: i, f, zr: z.zr, zi: z.zi, p: Float64Array.from([30, 1500, 3e-6, 0.7]) }); }
    const job = fit => Object.assign({ cdc: pr.cdc, sets, fit: Uint8Array.from(fit), shared: Uint8Array.from([0, 0, 1, 1]), weight: 'mod', method: 'LMB', maxIter: 2000, tol: 1e-12 }, L);
    const g1 = Y.globalFit.run(job([1, 1, 1, 1])), g2 = Y.globalFit.run(job([1, 1, 1, 0]));
    const rq = g1.sets[1].se[2] / g2.sets[1].se[2];
    // the whole JᵀJ (R1 and R2 of each dataset, then Q1 and n1) from numerical derivatives of the weighted residuals, its inverse M, and the
    // covariance M Jᵀ diag(e²) J M of Y.fit, with e = r / (1 − h) and h the leverage of the residual r: each variance is the larger of that one and χ²red M
    const P0 = g1.sets.flatMap(s => [s.p[0], s.p[1]]).concat(g1.sets[0].p[2], g1.sets[0].p[3]), W = sets.flatMap(s => [...s.zr].map((v, k) => 1 / Math.sqrt(Math.hypot(v, s.zi[k]))));
    const model = v => sets.flatMap((s, i) => { const z = Y.circuit.impedance(pr, f, Float64Array.from([v[2 * i], v[2 * i + 1], v[8], v[9]])); return [[...z.re], [...z.im]]; });
    const flat = v => { const z = model(v), out = []; for (let i = 0; i < 4; i++) for (const part of [z[2 * i], z[2 * i + 1]]) part.forEach((q, k) => out.push(q * W[i * f.length + k])); return out; };
    const J = P0.map((v, j) => { const h = 1e-5, up = P0.slice(), dn = P0.slice(); up[j] = v * (1 + h); dn[j] = v * (1 - h); const a = flat(up), b = flat(dn); return a.map((q, k) => (q - b[k]) / (2 * h)); });   // per relative change
    const dot = (a, b) => J[a].reduce((s, q, k) => s + q * J[b][k], 0), most = Math.max(...J.map((c, j) => dot(j, j)));
    const use = J.map((c, j) => j).filter(j => dot(j, j) > 1e-10 * most), M = use.length;                          // a resistance that ended at 0, its limit, has no effect
    const G = new Float64Array(M * M); use.forEach((a, i) => use.forEach((b, k) => { G[i * M + k] = dot(a, b); }));
    const inv = Y.linalg.invSPD(G, M), measured = sets.flatMap((s, i) => [...s.zr, ...s.zi].map((v, k) => v * W[i * f.length + k % f.length])), V = new Float64Array(M);
    flat(P0).forEach((v, k) => {
      const g = use.map(j => J[j][k]), u = use.map((_, i) => g.reduce((s, q, c) => s + inv[i * M + c] * q, 0)), h = g.reduce((s, q, i) => s + q * u[i], 0), e = (v - measured[k]) / (1 - h);
      u.forEach((q, i) => { V[i] += e * e * q * q; });
    });
    const want = j => { const i = use.indexOf(j); return i < 0 ? NaN : 100 * Math.sqrt(Math.max(V[i], g1.chi2red * inv[i * M + i])); };
    ok(g1.sets[0].atBound[3] === 1 && isNaN(g1.sets[0].se[3]) && rq > 2 && Math.abs(g1.sets[1].se[2] / want(8) - 1) < 1e-3 && M >= 9 && [0, 1, 2, 3].every(i => [0, 1].every(j => isNaN(want(2 * i + j)) ? isNaN(g1.sets[i].se[j]) : Math.abs(g1.sets[i].se[j] / want(2 * i + j) - 1) < 1e-3)),
      'shared parameter on its limit: no SE, but the others include what is not known about it (Q1 SE ' + rq.toFixed(2) + ' times that with n1 fixed; full matrix ' + (g1.sets[1].se[2] / want(8)).toFixed(4) + ')');
  }

  // ---------- 6. only convergence is green
  ok(Y.fit.status('singular system') === 'warn' && Y.fit.status('all fitted parameters are at their limits') === 'warn' &&
     Y.fit.status('no free parameters: statistics only') === 'ok', 'singular system and parameters at their limits are warnings');

  // ---------- 7. Save data with the model values only reads back
  {
    const ds = { name: 'm', f: Float64Array.from([1000, 100, 10]), zr: Float64Array.from([10, 20, 30]), zi: Float64Array.from([-1, -2, -3]), mask: new Uint8Array(3) };
    const calc = () => ({ re: Float64Array.from([11, 21, 31]), im: Float64Array.from([-4, -5, -6]) });
    for (const sep of ['tab', 'comma', 'semicolon', 'space']) {
      let d = null; try { d = Y.readers.headerTable(Y.writers.dataText([ds], { sep, exp: false, calc: true }, calc), 'model.txt'); } catch (e) { /* d stays null */ }
      ok(d && d[0].name === 'm' && d[0].zr[2] === 31 && d[0].zi[0] === -4, 'model-only export reads back, ' + sep);
    }
    const both = Y.readers.headerTable(Y.writers.dataText([ds], { sep: 'tab', calc: true }, calc), 'both.txt');
    ok(both[0].zr[0] === 10, 'with measured and model columns the measured ones are read');
  }

  // ---------- 8. spline and smooth use masked points (masks are for fits only); average already did
  {
    const n = 21, fq = Y.dataops.logspace(1e4, 1, n), ds = { name: 'x', f: fq, zr: Float64Array.from(fq, (v, k) => 100 + k), zi: Float64Array.from(fq, (v, k) => -k), mask: new Uint8Array(n) };
    ds.mask[0] = 1; ds.mask[10] = 1; ds.zr[10] = 500;
    const sp = Y.dataops.spline(ds, 30), sm = Y.dataops.smooth(ds, 2, 1), k10 = sm.f.findIndex(v => Math.abs(v / fq[10] - 1) < 1e-9);
    ok(Math.max(...sp.f) === 1e4 && sm.f.length === n && k10 >= 0 && sm.zr[k10] > 150, 'spline and smooth include masked points');
    ok(Y.dataops.average([ds, ds]).zr[10] === 500, 'average includes masked points');
    ok(Y.drt.compute(ds, { method: 'tikhonov', source: 'both', lambda: 1e-3 }).f.length === n && Y.drt.zhit(ds).f.length === n, 'the DRT and Z-HIT use masked points too');
    // Save data writes masked points with a "masked" column; reading it back restores the masks
    for (const sep of ['tab', 'comma', 'semicolon', 'space']) {
      const d = Y.readers.headerTable(Y.writers.dataText([ds], { sep, calc: true }, x => ({ re: x.zr, im: x.zi })), 'm.txt')[0];
      ok(d.f.length === n && d.mask && d.mask[0] === 1 && d.mask[10] === 1 && d.mask.reduce((a, m) => a + m, 0) === 2 && d.zr[10] === 500, 'masked points saved and read back as masked, ' + sep);
    }
    // in view: masking takes the unmasked points, deleting takes all of them
    const v = { x0: 0, x1: 1e9, y0: -1e9, y1: 1e9 };
    ok(Y.dataops.inView(ds, 'zr', v).count === n - 2 && Y.dataops.inView(ds, 'zr', v, true).count === n, 'points in view: unmasked ones to mask, all to delete');
  }

  // ---------- 9. Save data with the DRT of a dataset: the DRT tables are not read as more points
  {
    const ds = { name: 'd', f: Float64Array.from([1000, 100, 10]), zr: Float64Array.from([10, 20, 30]), zi: Float64Array.from([-1, -2, -3]), mask: new Uint8Array(3) };
    ds.drt = { method: 'tikhonov', lambda: 1e-3, source: 'both', rinf: 10, rpol: 20, tau: Float64Array.from([1e-4, 1e-3, 1e-2, 1e-1]), g: Float64Array.from([0.1, 0.5, 0.3, 0.1]), f: ds.f, zr: ds.zr, zi: ds.zi };
    const e = Object.assign({}, ds, { name: 'e' }), d = Y.readers.headerTable(Y.writers.dataText([ds, e], { sep: 'tab', drt: true }, () => null), 'drt.txt');
    ok(d.length === 2 && d.every(x => x.f.length === 3), 'data + DRT export reads back with 3 points per dataset (' + d.map(x => x.f.length).join(',') + ')');
  }

  // ---------- 10. MFLI phasez is in radians, also beyond ±2π
  {
    const fq = [1e4, 1e3, 1e2], Z = [[100, -10], [80, -60], [-30, -90]], ph = Z.map(z => Math.atan2(z[1], z[0]));
    ph[1] += 4 * Math.PI;
    const row = (name, v) => ['0', '1', '3', name].concat(v.map(String)).join(';');
    const m = Y.readers.mfliCsv(['chunk;timestamp;size;fieldname', row('frequency', fq), row('absz', Z.map(z => Math.hypot(z[0], z[1]))), row('phasez', ph)].join('\n'), 'p.csv')[0];
    ok(Z.every((z, k) => Math.abs(m.zr[k] - z[0]) < 1e-9 && Math.abs(m.zi[k] - z[1]) < 1e-9), 'absz and phasez (radians) give Zr and Zi');
  }

  // ---------- 11. start values of new elements: min < max and min <= start value <= max
  {
    const P = Y.state.elementDefaultProblem;
    ok(P('R', 0, { min: 10 }) === '' && P('R', 0, { min: 2e3, def: 1e4 }) === '' && P('R', 0, {}) === '', 'start values and limits that fit together are accepted');
    ok(P('R', 0, { min: 1e11 }) !== '' && P('R', 0, { def: 1e11 }) !== '' && P('Q', 1, { min: 0.8, max: 0.5 }) !== '', 'min >= max, or a start value outside the limits, refused');
    const c = Y.state.cleanElementOverrides({ R: [{ min: 1e11, fit: false }], Q: [{ def: 2e-9 }, { min: 0.5, max: 1 }], X: [{}] });
    ok(!('min' in c.R[0]) && c.R[0].fit === false && c.Q[0].def === 2e-9 && c.Q[1].max === 1 && !('X' in c), 'settings file: values that do not fit together are dropped, the others kept');
  }

  // ---------- 13. Gold: 50 000 iterations by default and at the top of the search, which runs step by step
  {
    const gv = Y.drt.scanValues('gold', 25);
    ok(gv[0] === 100 && gv[gv.length - 1] === 50000 && Math.round(10 ** Y.state.defaults().drtIter) === 50000, 'Gold iterations: search 100 to 50 000, default 50 000');
    const f = Y.dataops.logspace(1e-1, 1e7, 61), z = sim('(RC)(RC)', [200, 48e-9, 100, 1e-6], f), ds = { name: 'g', f, zr: z.re, zi: z.im, mask: new Uint8Array(61) };
    const vals = [300, 2000, 9000], sc = Y.drt.scanner(ds, { method: 'gold', source: 'both' }, vals);
    for (let k = 0; k < sc.total; k++) sc.step(k);
    ok(sc.total === 3 && vals.every((v, k) => Math.abs(sc.result.err[k] - Y.drt.compute(ds, { method: 'gold', source: 'both', iterations: v }).err) < 1e-12),
       'stepwise Gold scan gives the misfit of a DRT with that many iterations');
  }

  // ---------- 14. sigma validation, sweep-order-independent average, rndf labels, cached partsFor
  {
    const f = Float64Array.from([1000, 100, 10]), z = sim('R(RC)', [50, 100, 1e-4], f);
    const bad = Y.fit.run({ id: 1, cdc: 'R1(R2C1)', f, zr: z.re, zi: z.im, sr: Float64Array.from([1, NaN, 1]), si: Float64Array.from([1, 1, 1]),
      p: Float64Array.from([40, 90, 1e-4]), fit: Uint8Array.from([1, 1, 1]), lo: Float64Array.from([1e-3, 1e-3, 1e-14]), hi: Float64Array.from([1e10, 1e10, 1e5]),
      method: 'TRDL', weight: 'mod', maxIter: 100, tol: 1e-12 });
    ok(!bad.ok && /standard deviations/.test(bad.msg), 'fit.run rejects NaN/non-positive sigma with explicit error: ' + bad.msg);

    const d1 = { name: 'up', f: Float64Array.from([10, 100, 1000]), zr: Float64Array.from([150, 100, 50]), zi: Float64Array.from([-5, -50, -5]), mask: new Uint8Array(3) };
    const d2 = { name: 'down', f: Float64Array.from([1000, 100, 10]), zr: Float64Array.from([52, 102, 152]), zi: Float64Array.from([-7, -52, -7]), mask: new Uint8Array(3) };
    const av = Y.dataops.average([d1, d2]);
    ok(av.f[0] === 10 && Math.abs(av.zr[0] - 151) < 1e-12 && Math.abs(av.zr[2] - 51) < 1e-12 && Math.abs(av.zi[0] - -6) < 1e-12,
       'average aligns ascending and descending sweeps measured at the same frequencies');

    const dn = { name: 'n', f: Float64Array.from([1000, 100, 10]), zr: Float64Array.from([1, 2, 3]), zi: Float64Array.from([-1, -2, -3]), mask: new Uint8Array(3), notes: [100] };
    Y.dataops.addNoise(dn, 5, 'f', () => 0.8);
    Y.dataops.removePoints(dn, Uint8Array.from([1, 0, 0]));
    ok(dn.notes.length === 1 && Math.abs(dn.notes[0] - dn.f[0]) < 1e-12, 'frequency noise updates frequency labels so point deletion preserves them');

    Y.state.setModel(Y.circuit.parse('R(RC)'), { quiet: true });
    const dm = Y.state.makeDataset({ name: 'm', f, zr: z.re, zi: z.im });
    const p1 = Y.state.partsFor(dm), p2 = Y.state.partsFor(dm);
    ok(p1 === p2 && p1.length === 2, 'partsFor caches series contributions at dataset frequencies');
    Y.state.setParam('R1', 75, [dm]);
    const p3 = Y.state.partsFor(dm);
    ok(p3 !== p1 && Math.abs(p3[0].re[0] - 75) < 1e-12, 'partsFor invalidates when a parameter changes');
  }

  // ---------- code review of 1.52: SE of dependent parameters, table reader
  {
    // data on which the SE used to be NaN for every parameter (JᵀJ singular)
    let s5 = 5; const r5 = () => { s5 = (s5 * 1103515245 + 12345) % 2147483648; return s5 / 2147483648; };
    const cdc = 'R1R2(R3C1)', pg = Y.fit.getProg(cdc), fq = Y.dataops.logspace(1e-1, 1e5, 41), zz = Y.circuit.impedance(pg, fq, [5, 5, 100, 1e-6]);
    const zr5 = Float64Array.from(zz.re), zi5 = Float64Array.from(zz.im);
    for (let k = 0; k < 41; k++) { zr5[k] *= 1 + 0.003 * (2 * r5() - 1); zi5[k] *= 1 + 0.003 * (2 * r5() - 1); }
    const r = Y.fit.run({ cdc, f: fq, zr: zr5, zi: zi5,
      p: Float64Array.of(3, 7, 50, 2e-6), fit: Uint8Array.of(1, 1, 1, 1), lo: Float64Array.of(1e-7, 1e-7, 1e-7, 1e-14), hi: Float64Array.of(1e10, 1e10, 1e10, 1e5),
      weight: 'mod', method: 'LMB', maxIter: 500, tol: 1e-12 });
    const vague = v => isNaN(v) || v > 100;          // no SE, or one so large that the value is not determined
    ok(vague(r.se[0]) && vague(r.se[1]) && r.se[2] > 0 && r.se[2] < 1 && r.se[3] > 0 && r.se[3] < 1,
       'R1 and R2 in series are not determined, R3 and C1 keep their SE (' + Array.from(r.se).map(v => v.toFixed(3)).join(', ') + ')');

    const R = Y.readers, one = (t, name) => R.autoRead(t, name || 'x.txt', []);
    let d = one("Frequency (kHz) Z' (kOhm) Z'' (kOhm)\n1 2 -3\n0.1 4 -5\n");
    ok(d.format === 'table with column headers' && d[0].f[0] === 1000 && d[0].zr[0] === 2000 && d[0].zi[0] === -3000, 'space-separated headings with units in brackets');
    d = one("Freq (Hz) |Z| (Ohm) Phase (deg)\n1000 10 -90\n100 20 -90\n");
    ok(Math.abs(d[0].zr[0]) < 1e-9 && Math.abs(d[0].zi[0] + 10) < 1e-9, 'space-separated |Z| and phase headings with units');
    d = one("Zi (Ohm) Zr (Ohm) f (Hz)\n-5 10 1000\n-8 20 100\n");
    ok(d[0].f[0] === 1000 && d[0].zr[0] === 10 && d[0].zi[0] === -5, 'space-separated headings in another order');
    d = one("Angular frequency (rad/s)\tZ'\tZ''\n6283.185307179586\t2\t-3\n628.3185307179586\t4\t-5\n");
    ok(Math.abs(d[0].f[0] - 1000) < 1e-9, 'an angular frequency in rad/s is divided by 2π');
    d = one("Freq\tZ'\tZ''\nHz\tkOhm\tkOhm\n1000\t10\t-5\n100\t20\t-8\n");
    ok(d[0].zr[0] === 10000 && d[0].zi[1] === -8000 && d[0].f.length === 2, 'a line of units under the headings');
    d = one('Freq/Hz,Zr,Zi\n"1,000",10.5,-5.2\n100,20.1,-8\n');
    ok(d[0].f[0] === 1000 && d[0].zr[0] === 10.5 && d[0].zi[0] === -5.2, 'quoted thousands in a comma-separated table');
    d = one("frequency\tabsz\tphasez\n1000\t10\t-0.5\n100\t20\t-0.6\n");
    ok(Math.abs(d[0].zi[0] - 10 * Math.sin(-0.5)) < 1e-9, 'LabOne phasez is in radians');
    d = one("Freq/Hz\tZr\tZi\n1000\t10\t-5\n100\t20\t-8\n10\t30\t-9\n1000\t11\t-6\n100\t21\t-9\n10\t31\t-10\n");
    ok(d.length === 2 && d[0].f.length === 3 && d[1].zr[0] === 11, 'sweeps one after the other under one header become two datasets');
    d = one("Freq/Hz\tZr\tZi\n1000\t10\t-5\n1000\t10.1\t-5\n100\t20\t-8\n");
    ok(d.length === 1 && d[0].f.length === 3, 'a frequency repeated on the next row does not start another sweep');
    d = one("1000 10 -5\n100 20 -8\n10 30 -9\n1000 11 -6\n100 21 -9\n");
    ok(d.length === 2 && d[1].f.length === 2, 'numeric blocks: a sweep that starts again is another dataset');
    d = one("Freq Zr measured Zi measured\n1000 10 -5\n100 20 -8\n");
    ok(d.format === 'numeric columns f, Zr, Zi' && d[0].zi[1] === -8 && /do not fit/.test(d.warnings.join(' ')), 'headings that do not fit the data columns: read by position with a warning');
  }

  // ---------- 1.55: medium findings of the review
  {
    // a "__proto__" key of a project dataset is an own key after JSON.parse; it must not pass unchecked values
    reset('R(RC)');
    const good = JSON.parse(Y.writers.projectJSON(S));
    // (only fields the file leaves out can come from a prototype: the ones written are own keys and shadow it)
    const each = v => JSON.stringify(Object.fromEntries(S.model.prog.names.map(n => [n, v]))), evil = '"mask":[7,7,7,7,7],"p":{"R1":1e300},"notes":"abc","look":-1,"sr":[1],"si":["q"],"read":{"unit":"bogus","k":5}';
    const parts = '"name":"x","read":null,"f":[1000,100,10],"zr":[10,20,30],"zi":[-1,-2,-3],"mask":[0,0,0],"sr":null,"si":null,"stats":null,"fit":' + each(true);
    const load = own => Y.state.loadProject(JSON.parse(JSON.stringify(Object.assign({}, good, { datasets: [] })).replace('"datasets":[]', '"datasets":[{' + own + ',"__proto__":{' + evil + '}}]')));
    load(parts + ',"p":' + each(3));
    const ds = S.datasets[0];
    ok(S.datasets.length === 1 && ds.mask.length === 3 && Array.isArray(ds.notes) && ds.sr === null && ds.read === null && ds.p.R1 === 3 && ds.look > 0,
       'a "__proto__" key in a project dataset brings in no unchecked values');
    let why = '';
    try { load(parts); } catch (e) { why = e.message; }
    ok(why === 'invalid project: dataset 1: the part "p" is missing', 'nor does it stand in for a part that is missing');

    const R = Y.readers, one = (t, name) => R.autoRead(t, name || 'x.txt', []);
    let d = one("Freq/Hz, Z'/kOhm, -Z''/kOhm\n1000\t10,5\t5,25\n100\t20,5\t8,25\n10\t30,5\t9,5\n");
    ok(d.format === 'table with column headers' && d[0].zr[0] === 10500 && d[0].zi[0] === -5250,
       'tab-separated numbers with decimal commas under comma-separated headings');
    d = one("Freq/Hz, Z'/kOhm, -Z''/kOhm\n1000;10,5;5,25\n100;20,5;8,25\n10;30,5;9,5\n");
    ok(d.format === 'table with column headers' && d[0].zr[0] === 10500 && d[0].zi[0] === -5250,
       'semicolon-separated numbers with decimal commas under comma-separated headings');

    // two points at almost the same frequency: Z-HIT and the spline average them instead of swinging through them
    const rc = v => { const x = v / 10, q = 1 + x * x; return [1 + 10 / q, -10 * x / q]; };
    const f = Array.from(Y.dataops.logspace(0.01, 1e5, 71)), clean = { f: Float64Array.from(f), zr: Float64Array.from(f, v => rc(v)[0]), zi: Float64Array.from(f, v => rc(v)[1]), mask: new Uint8Array(f.length) };
    const r0 = Y.drt.zhit(clean);
    [1e-5, 1e-8].forEach(rel => {
      const f2 = f.concat([1000 * (1 + rel)]), n = f2.length;
      const nd = { f: Float64Array.from(f2), zr: Float64Array.from(f2, v => rc(v)[0]), zi: Float64Array.from(f2, v => rc(v)[1]), mask: new Uint8Array(n) };
      nd.zr[n - 1] *= 1.003; nd.zi[n - 1] *= 0.997;
      const r = Y.drt.zhit(nd);
      ok(r.rms < 2 * r0.rms + 1e-3, 'Z-HIT with a near-duplicate frequency (relative ' + rel + '): rms ' + (100 * r.rms).toFixed(3) + ' %');
      const s = Y.dataops.spline(nd, 200);
      let worst = 0;
      s.f.forEach((v, k) => { const t = rc(v)[0]; worst = Math.max(worst, Math.abs(s.zr[k] - t) / t); });
      ok(worst < 0.01, 'spline with a near-duplicate frequency (relative ' + rel + '): Zr within ' + (100 * worst).toFixed(2) + ' %');
    });
    const kept = Y.dataops.cleanSorted({ f: Float64Array.from([10, 100, 100 * (1 + 1e-9), 1000]), zr: Float64Array.from([1, 2, 4, 5]), zi: new Float64Array(4) });
    ok(kept.f.length === 4, 'without the near option, only equal frequencies are merged (KK, DRT, smoothing)');
  }
  // ---------- 1.56: readers (standard deviations, units with an area, -Z" headings, ZView test), project
  // validation, DRT of Zi alone, Z-HIT short ranges
  {
    const R = Y.readers, one = (t, name) => R.autoRead(t, name || 'x.txt', []);
    let d = one('Freq/Hz,Zr/Ohm,Zi/Ohm,Zr_std,Zi_std\n1000,10,-5,0.1,0.2\n100,20,-8,0.1,0.2\n10,30,-9,0.1,0.2\n');
    ok(d[0].sr && d[0].sr[0] === 0.1 && d[0].si[0] === 0.2, 'Zr_std and Zi_std columns read as standard deviations');
    d = one('freq_hz,z_re_ohm,z_im_ohm,u_z_re_ohm_k2,u_z_im_ohm_k2\n1000,10,-5,0.2,0.4\n100,20,-8,0.2,0.4\n10,30,-9,0.2,0.4\n');
    ok(d[0].sr && Math.abs(d[0].sr[0] - 0.1) < 1e-12 && Math.abs(d[0].si[0] - 0.2) < 1e-12, 'expanded uncertainty u_..._k2 read as half of it');
    d = one('Freq/Hz, Zr/kOhm cm2, Zi/kOhm cm2\n1000\t1\t-0.5\n100\t2\t-0.8\n10\t3\t-0.9\n');
    ok(d[0].zr[0] === 1000 && d[0].zi[0] === -500, 'kOhm cm2 heading scales by 1000');
    d = one('Freq/Hz, Z\' (kOhm), -Z" (kOhm)\n1000\t1\t0.5\n100\t2\t0.8\n10\t3\t0.9\n');
    ok(d[0].zr[0] === 1000 && d[0].zi[0] === -500, '-Z" heading read as -Z\'\'');
    d = one('Freq/Hz\tZr/Ohm\tZi/Ohm\n# exported for ZPLOT users\n1000\t10\t-5\n100\t20\t-8\n10\t30\t-9\n');
    ok(!/ZView|ZPlot/i.test(d.format), 'a table that names ZPLOT in a comment is not read as a ZView file (' + d.format + ')');

    // 1.57: quoted ZView headers, σ in %, sweeps under a "# Dataset:" line
    const zrow = '1.0E+05, 0, 0, 1.0, 12, -3.4, 0, 0, 0\n1.0E+04, 0, 0, 2.0, 22, -5.4, 0, 0, 0\n', filler = '"a comment line"\n'.repeat(500);
    [['"ZPLOT2 ASCII"\n' + filler, 'quoted ZPLOT2 line'], ['ZPLOTW Data File: Version 1.1\n' + filler, 'ZPLOTW line'], ['"Some program"\n' + filler + '"End Comments"\n', 'quoted End Comments']].forEach(c => {
      const z = one(c[0] + zrow, 'a.z');
      ok(z.format === 'ZView' && z[0].zr[0] === 12 && z[0].zi[0] === -3.4, 'ZView file with a ' + c[1] + ' (' + z.format + ')');
    });
    const pct = '1000,10,-5,0.5,0.5\n100,20,-8,0.5,0.5\n10,30,-9,0.5,0.5\n';
    ['Freq/Hz,Zreal/Ohm,Zimag/Ohm,Zreal deviation (%),Zimag deviation (%)\n', 'Freq/Hz,Zreal/Ohm,Zimag/Ohm,Zreal std (%),Zimag std (%)\n',
     'Freq/Hz,Zreal/Ohm,Zimag/Ohm,Zreal deviation,Zimag deviation\n', 'Freq,Zreal,Zimag,Zreal std,Zimag std\nHz,Ohm,Ohm,%,%\n'].forEach(h => {
      const t = one(h + pct);
      ok(!t[0].sr && !t[0].si && t[0].zr[0] === 10 && t[0].zi[0] === -5, 'not read as σ in ohms: ' + h.trim().replace('\n', ' | '));
    });
    d = one('Freq/Hz,Zr/Ohm,Zi/Ohm,Standard deviation of Zr (kOhm),Standard deviation of Zi (kOhm)\n' + pct);
    ok(d[0].sr && d[0].sr[0] === 500, 'Standard deviation of Zr (kOhm) read as σ');
    d = one('freq,Zr,Zi,Zr st. deviation,Zi st. deviation\n1000,10,-5,1,2\n100,20,-8,1,2\n');
    ok(d[0].sr && d[0].sr[0] === 1 && d[0].si[0] === 2, 'St. deviation columns read as σ');
    d = one('freq,Zr,Zi,Zr std,Zi std,Zr std,Zi std\nHz,Ohm,Ohm,%,%,Ohm,kOhm\n1000,10,-5,50,50,1,2\n100,20,-8,50,50,1,2\n');
    ok(d[0].sr && d[0].sr[0] === 1 && d[0].si[0] === 2000, 'σ in ohms read after σ in % named in the line of units');
    ['kHz\tkOhm\tkOhm\t\t', 'kHz\tkOhm\tkOhm'].forEach(u => {
      d = one('freq\tZr\tZi\t\t\n' + u + '\n1\t10\t-5\n0.1\t20\t-6\n');
      ok(d[0].f[0] === 1000 && d[0].zr[0] === 10000 && d[0].zi[1] === -6000, 'units kept under headings padded with tabs (' + JSON.stringify(u) + ')');
    });
    d = one('freq\t\tZr (kOhm)\tZi (MOhm)\nkHz\t\t\tOhm\n1\t10\t-5\n0.1\t20\t-6\n');   // two units in the headings, so neither is passed on
    ok(d[0].f[0] === 1000 && d[0].zr[0] === 10000 && d[0].zi[0] === -5, 'a missing unit does not shift the others under padded headings');
    // 1.59: a unit for every heading is read in order whatever the padding; an empty field keeps the heading's unit
    [['freq\t\tZr\t\tZi', 'kHz\tkOhm\tkOhm\t\t'], ['\tfreq\tZr\tZi', 'kHz\tkOhm\tkOhm\t'], ['freq\t\tZr\t\tZi', 'kHz\t\tkOhm\t\tkOhm'],
     ['freq (kHz)\tZr (kOhm)\tZi (kOhm)\t\t', '\tkOhm\t\t\t']].forEach(c => {
      d = one(c.join('\n') + '\n1\t10\t-5\n0.1\t20\t-6\n');
      ok(d[0].f[0] === 1000 && d[0].zr[0] === 10000 && d[0].zi[0] === -5000, 'one scale for Zr and Zi under padded headings (' + JSON.stringify(c) + ')');
    });
    [['freq\tZr (kOhm)\tZi (kOhm)\t\t\nHz\t\t\t\t\n', '\t'], ['freq\tZr (kOhm)\tZi (kOhm)\nHz\t\t\n', '\t'], ['freq,Zr (kOhm),Zi (kOhm)\nHz,,\n', ',']].forEach(c => {
      d = one(c[0] + '1000,10,-5\n100,20,-6\n'.replace(/,/g, c[1]));
      ok(d[0].f[0] === 1000 && d[0].zr[0] === 10000 && d[0].zi[0] === -5000, 'an empty field in the line of units keeps the unit of the heading (' + JSON.stringify(c[0]) + ')');
    });
    d = one('omega,Zr,Zi,Zr std (kOhm),Zi std (kOhm),u_Z_re_ohm_k2\n,kOhm,kOhm,,Ohm,\n6283.185307179586,10,-5,1,2,3\n628.3185307179586,20,-8,1,2,3\n');
    ok(Math.abs(d[0].f[0] - 1000) < 1e-9 && d[0].zr[0] === 10000 && d[0].sr[0] === 1 && d[0].si[0] === 2, 'an empty unit keeps ω; the unit of one σ column holds for the other');
    d = one('freq,Zr,Zi,u_Z_re_ohm_k2,u_Z_im_ohm_k2\nHz,Ohm,Ohm,,kOhm\n1000,10,-5,1,2\n100,20,-8,1,2\n');
    ok(d[0].sr[0] === 500 && d[0].si[0] === 1000, 'expanded uncertainties stay halved under a line of units');
    // 1.60: a unit given for only one of Zr and Zi, or of their σ, holds for both; [headings, units, Zr, Zi] for the row 1000,10,-5
    [['Zr (kOhm),Zi (kOhm)', 'Hz,Ohm,', 10, -5], ['Zr (kOhm),Zi (kOhm)', 'Hz,,Ohm', 10, -5], ['Zr,Zi', 'Hz,kOhm,', 10000, -5000], ['Zr,Zi', 'Hz,,kOhm', 10000, -5000],
     ['Zr (kOhm),Zi (kOhm)', 'Hz,MOhm,-', 1e7, -5e6], ['Zr (kOhm),Zi (kOhm)', 'Hz,-,-', 10000, -5000], ['Zr (kOhm),Zi', 'Hz,kOhm,', 10000, -5000], ['Zr,Zi (kOhm)', 'Hz,Ohm,', 10, -5],
     ['Zr (Ohm),Zi (kOhm)', 'Hz,Ohm,', 10, -5000], ['Zr (Ohm),Zi (kOhm)', 'Hz,,', 10, -5000], ['Zr (kOhm),Zi (kOhm)', 'Hz,Ohm,kOhm', 10, -5000]].forEach(c => {
      d = one('freq,' + c[0] + '\n' + c[1] + '\n1000,10,-5\n100,20,-6\n');
      ok(d[0].f[0] === 1000 && d[0].zr[0] === c[2] && d[0].zi[0] === c[3], 'units of Zr and Zi: ' + c[0] + ' | ' + c[1] + ' (' + d[0].zr[0] + ', ' + d[0].zi[0] + ')');
      d = one('freq,Zr,Zi,' + c[0].replace(/(Z[ri])/g, '$1 std') + '\nHz,Ohm,Ohm' + c[1].slice(2) + '\n1000,10,-5,10,5\n100,20,-6,10,5\n');
      ok(d[0].zr[0] === 10 && d[0].zi[0] === -5 && d[0].sr[0] === c[2] && d[0].si[0] === -c[3], 'units of σ: ' + c[0] + ' | ' + c[1] + ' (' + d[0].sr[0] + ', ' + d[0].si[0] + ')');
    });
    d = one('freq\tZr (kOhm)\tZi (kOhm)\t\t\nHz\t\tOhm\t\t\n1000\t10\t-5\n100\t20\t-6\n');
    ok(d[0].zr[0] === 10 && d[0].zi[0] === -5, 'one unit for Zr and Zi under headings padded with tabs');
    [['Zr (kOhm),Zi (kOhm)', ',\u2126,'], ['Zr,Zi (kOhm)', ',,\u2126']].forEach(c => {
      d = one('freq,' + c[0] + '\n' + c[1] + '\n1000,10,-5\n100,20,-6\n');
      ok(d[0].zr[0] === 10 && d[0].zi[0] === -5, 'the ohm sign U+2126 alone makes a line of units (' + c[1] + ')');
    });
    // units for the σ columns only; % for one σ column holds for the other unless that has a unit of its own; [headings, units, σr, σi]
    [['Zr std,Zi std', ',,,mOhm,', 0.001, 0.002], ['Zr std,Zi std', '-,-,-,mOhm,mOhm', 0.001, 0.002], ['Zr std,Zi std', ',,,%,%'], ['Zr std,Zi std', 'Hz,Ohm,Ohm,%,'],
     ['Zr std,Zi std', 'Hz,Ohm,Ohm,,%'], ['Zr std,Zi std (Ohm)', 'Hz,Ohm,Ohm,%,', NaN, 2], ['Zr std,Zi std,Zr std,Zi std', 'Hz,Ohm,Ohm,%,%,,', 3, 4]].forEach(c => {
      d = one('freq/Hz,Zr/Ohm,Zi/Ohm,' + c[0] + '\n' + c[1] + '\n1000,10,-5,1,2,3,4\n100,20,-8,1,2,3,4\n'.replace(/,3,4/g, c[0].split(',').length > 2 ? '$&' : ''));
      const s = d[0].sr ? [d[0].sr[0], d[0].si[0]] : [];
      ok(d[0].zr[0] === 10 && d[0].zi[0] === -5 && s.length === c.length - 2 && s.every((v, k) => Object.is(v, c[k + 2])), 'σ units: ' + c[0] + ' | ' + c[1] + ' (' + s + ')');
    });
    d = one('freq,|Z| (kOhm),phase (deg)\nHz,Ohm,\n1000,10,-90\n100,20,-90\n');
    ok(Math.abs(d[0].zi[0] + 10) < 1e-9, 'the unit of |Z| is not passed on to the phase');
    const twice = 'freq\tZr\tZi\n' + '100\t1\t-1\n10\t2\t-2\n1\t3\t-3\n'.repeat(2);
    d = one('# Dataset: sample A\n' + twice);
    ok(d.length === 2 && d[0].f.length === 3 && d[1].name === 'sample A_2', 'two sweeps under a "# Dataset:" line stay two datasets');
    const savedText = '#dataset up and down\n' + twice.replace('freq\t', 'freq/Hz\t');
    ok(one(savedText).length === 1 && R.headerTable(savedText, 'x.txt').length === 1, 'a Save data block with a repeated frequency stays one dataset');

    const each = v => Object.fromEntries(Y.state.names().map(n => [n, v]));
    const ds = { name: 'a', read: null, f: [100, 10], zr: [1, 2], zi: [-1, -2], mask: [0, 2], sr: null, si: null, p: each(1), fit: each(true), stats: null }, pj = Object.assign(JSON.parse(Y.writers.projectJSON(S)), { datasets: [ds] });
    let err = '';
    try { Y.state.prepareProject(pj); } catch (e) { err = e.message; }
    ok(/mask value 2 is not 0 or 1/.test(err), 'project with a mask value of 2 is refused (' + err + ')');

    const fz = Array.from(Y.dataops.logspace(0.01, 1e5, 61)), ri = v => { const x = v / 10; return -10 * x / (1 + x * x); };
    const zi = { f: Float64Array.from(fz), zr: new Float64Array(fz.length).fill(5), zi: Float64Array.from(fz, ri), mask: new Uint8Array(fz.length) };
    let dr = null; err = '';
    try { dr = Y.drt.compute(zi, { method: 'tikhonov', source: 'im', lambda: 1e-3 }); } catch (e) { err = e.message; }
    ok(dr && Math.abs(dr.rpol - 10) < 1, 'DRT of Zi alone with a constant Zr: Rpol ' + (dr ? dr.rpol.toFixed(2) : err));

    const fs = Array.from(Y.dataops.logspace(10, 1e4, 31)), rcz = v => { const x = v / 100, q = 1 + x * x; return [1 + 10 / q, -10 * x / q]; };
    const sh = { f: Float64Array.from(fs), zr: Float64Array.from(fs, v => rcz(v)[0]), zi: Float64Array.from(fs, v => rcz(v)[1]), mask: new Uint8Array(fs.length) };
    const zh = Y.drt.zhit(sh);
    ok(Array.isArray(zh.shortRanges) && zh.shortRanges.length === 1, 'Z-HIT reports a range shorter than 4 windows (' + JSON.stringify(zh.shortRanges) + ')');
  }
};

if (require.main === module) console.log('Nothing runs on its own here: this module is called from tests/run_core_tests.js.');
