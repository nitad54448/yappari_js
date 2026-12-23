/* Run with: node tests/run_plot_tests.js. Real state, circuit and plotting modules with a minimal canvas/DOM. */
'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const ctx = new Proxy({}, {
  get: (t, k) => k === 'measureText' ? () => ({ width: 10 }) : (k in t ? t[k] : () => {}),
  set: (t, k, v) => { t[k] = v; return true; }
});
function element() {
  return { clientWidth: 600, clientHeight: 400, style: {}, events: {},
    appendChild() {}, setAttribute(k, v) { (this.attrs = this.attrs || {})[k] = v; }, getContext: () => ctx, getBoundingClientRect: () => ({ left: 0, top: 0 }),
    addEventListener(k, fn) { this.events[k] = fn; } };
}
const elements = new Map(), frames = [], storage = new Map(), winListeners = {};
const theme = { fontSize: 11, titleSize: 12, ms: 1, ls: 1, font: 'sans-serif', series: ['#00f'], parts: ['#f00'] };
const sb = vm.createContext({ console, setTimeout(fn) { frames.push(fn); return frames.length; }, clearTimeout() {},
  document: { createElement: element, querySelectorAll: () => [], querySelector(s) {
    if (!elements.has(s)) elements.set(s, element());
    return elements.get(s);
  } },
  localStorage: { setItem: (k, v) => storage.set(k, v), getItem: k => storage.get(k) || null },
  window: { addEventListener(k, fn) { (winListeners[k] = winListeners[k] || []).push(fn); },
            removeEventListener(k, fn) { winListeners[k] = (winListeners[k] || []).filter(g => g !== fn); }, devicePixelRatio: 1 },
  requestAnimationFrame(fn) { frames.push(fn); return frames.length; }
});
function load(f) { vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f + '.js'), 'utf8'), sb, { filename: f }); }
load('core/namespace'); sb.Y = sb.window.Y;
['core/elements', 'core/circuit', 'core/linalg', 'core/fit', 'core/dataops', 'state'].forEach(load);
const Y = sb.Y, S = Y.state.S;
Y.theme = { get: () => theme };
Y.drtTab = { plots: () => [] };
['ui/plot2d', 'ui/plot3d', 'ui/plots'].forEach(load);
function flush() { while (frames.length) frames.shift()(); }
function choose(value) {
  const el = elements.get('#plot-scale'); el.value = value; el.events.change(); flush();
}
// the Options menu of the plot toolbar: Y.ui.menu is a stub that keeps the items it was given
let menuItems = null;
Y.ui = { menu: (anchor, items) => { menuItems = items; } };
Y.cmd = { why: () => '', labelDialog() {}, clearLabels() {} };
function openOptions() { menuItems = null; elements.get('#plot-opts').events.click(); return menuItems; }
function option(label) { return openOptions().find(it => it.label === label); }
function automatic(value) {
  const it = option('Autoscale');
  if (it.checked !== value) it.act();
  flush();
}
function show(tab) { Y.plots.show(tab); flush(); }
let checks = 0;
function test(name, fn) { fn(); checks++; console.log('PASS ' + name); }

Y.plots.init();
Y.state.setModel(Y.circuit.parse('C(RQ)'));
const ds = Y.state.addDatasets([{ name: 'measured', f: [1, 10, 1000], zr: [10, 20, 30], zi: [-1, -2, -3], p: { C1: 1e-14 } }])[0];
flush();
const P = Y.plots._plots;

test('large blocking capacitor and contributions cannot squash data in the default mode', () => {
  assert.equal(S.settings.plotScale, 'data'); assert.equal(S.settings.plotAuto, true);
  Y.state.setSetting('contrib', true); flush();
  assert(P.nyq.series.some(s => s.scaleRole === 'model' && Math.max(...s.y) > 1e12));
  assert(P.nyq.view.x1 < 100 && P.nyq.view.y1 < 100);
});
test('model and both modes include the large model; data mode restores the data limits', () => {
  choose('model'); assert(P.nyq.view.y1 > 1e12);
  choose('both'); assert(P.nyq.view.y1 > 1e12 && P.nyq.view.y0 < 0);
  choose('data'); assert(P.nyq.view.y1 < 100);
});
test('both includes disjoint data and model ranges; log plots fall back when the source is unusable', () => {
  const p = new Y.Plot2D(null, { width: 400, height: 300, scaleTo: 'data' });
  p.setSeries([{ x: [-30, -20], y: [1, 2], scaleRole: 'data' },
    { x: [100, 200], y: [1e14, 2e14], scaleRole: 'model' }]);
  assert(p.view.x1 < 0);
  p.o.scaleTo = 'model'; p.autoscale(true); assert(p.view.x0 > 0);
  p.o.scaleTo = 'both'; p.autoscale(true); assert(p.view.x0 < -30 && p.view.x1 > 200);
  p.o.scaleTo = 'data'; p.o.xlog = true; p.autoscale(true);
  assert(p.view.x0 > 0 && p.view.y1 > 1e14);
});
test('all spectrum views honor the source while residuals use their own values', () => {
  for (const [tab, key] of [['zr', 'zr'], ['zi', 'zi'], ['bode', 'mod']]) {
    show(tab); choose('data'); const data = { ...P[key].view };
    choose('model'); assert.notDeepStrictEqual({ ...P[key].view }, data);
    choose('data'); assert.deepStrictEqual({ ...P[key].view }, data);
  }
  assert(P.ziRes.view.y1 > 1e12);
});
test('Autoscale off holds both linked panels through parameter, data and source changes', () => {
  show('zi'); automatic(false);
  const main = { ...P.zi.view }, res = { ...P.ziRes.view };
  Y.state.setParam('C1', 1e-13); ds.zi[0] = -50; Y.bus.emit('data'); flush();
  choose('both');
  assert.deepStrictEqual({ ...P.zi.view }, main);
  assert.deepStrictEqual({ ...P.ziRes.view }, res);
  automatic(true); assert.notDeepStrictEqual({ ...P.zi.view }, main);
});
test('wheel zoom turns Autoscale off and double-click turns it back on for linked plots', () => {
  P.zi.canvas.events.wheel({ clientX: 200, clientY: 200, deltaY: 100, preventDefault() {} }); flush();
  assert.equal(S.settings.plotAuto, false); assert.equal(option('Autoscale').checked, false);
  assert.equal(P.ziRes.view.x0, P.zi.view.x0);
  P.ziRes.canvas.events.dblclick(); flush();
  assert.equal(S.settings.plotAuto, true); assert.equal(option('Autoscale').checked, true);
  assert.equal(P.zi.auto, true); assert.equal(P.ziRes.auto, true);
});
test('drag zoom and pan disable Autoscale immediately and retain the manual view on updates', () => {
  show('nyq');
  for (const button of [0, 2]) {
    automatic(true);
    P.nyq.canvas.events.mousedown({ clientX: 150, clientY: 150, button, preventDefault() {} });
    P.nyq._winMove({ clientX: 280, clientY: 280 }); P.nyq._winUp(); flush();
    assert.equal(S.settings.plotAuto, false);
    const held = { ...P.nyq.view };
    Y.state.setParam('C1', button === 0 ? 1e-12 : 1e-11); flush();
    assert.deepStrictEqual({ ...P.nyq.view }, held);
  }
  automatic(true);
});
test('missing or hidden model falls back to data, and masked points do not set limits', () => {
  Y.state.setSetting('contrib', false); choose('model');
  show('nyq'); P.nyq.hidden.add('fit'); P.nyq.autoscale(true);
  assert(P.nyq.view.y1 < 200);
  Y.state.setModel(null); flush(); assert(P.nyq.view.y1 < 200);
  choose('data'); ds.zr[0] = 1e20; ds.mask[0] = 1; Y.bus.emit('data'); flush();
  assert(P.nyq.view.x1 < 100);
});
test('initial data are framed even if Autoscale was disabled before loading', () => {
  automatic(false); Y.state.clearAll(); flush();
  Y.state.addDatasets([{ name: 'new', f: [1, 2], zr: [1e6, 2e6], zi: [-1e6, -2e6] }]); flush();
  assert(P.nyq.view.x1 > 2e6); assert.equal(P.nyq.auto, false);
});
test('settings persist and are validated, but startup always selects data', () => {
  choose('both'); automatic(false);
  const saved = JSON.parse(storage.get('yappari.settings'));
  assert.equal(saved.plotScale, 'both'); assert.equal(saved.plotAuto, false);
  const old = Y.state.cleanSettings({ nyqEqual: false });
  assert.equal(old.plotScale, 'data'); assert.equal(old.plotAuto, true);
  const invalid = Y.state.cleanSettings({ plotScale: 'other', plotAuto: 'false' });
  assert.equal(invalid.plotScale, 'data'); assert.equal(invalid.plotAuto, true);
  Y.state.restore();
  assert.equal(S.settings.plotScale, 'data'); assert.equal(S.settings.plotAuto, false);
});
test('the Options menu shows what applies to the plot shown, with ticks for what is on', () => {
  const labels = () => [...openOptions().filter(it => !it.sep).map(it => it.label)];
  Y.state.setModel(Y.circuit.parse('R(RC)')); Y.state.selectIds(S.datasets.map(d => d.id)); flush();
  Y.state.setSetting('contrib', false); show('nyq');
  assert.deepStrictEqual(labels(), ['Autoscale', 'Square', 'Plot labels', 'Contributions', 'Frequency labels', 'Click labels a point', 'Label frequency…', 'Show or hide series…']);
  option('Contributions').act(); flush();
  assert.equal(S.settings.contrib, true); assert.equal(option('Contributions').checked, true);
  assert.equal(option('Stacked contributions').checked, false);
  option('Stacked contributions').act(); flush(); assert.equal(S.settings.contribStacked, true);
  Y.state.first().notes = [1000]; assert(option('Clear labels'));
  const click = option('Click labels a point'); assert.equal(click.checked, false); click.act(); assert.equal(option('Click labels a point').checked, true);
  // Frequency labels: on by default; off hides the labels without removing them
  assert.equal(Y.state.cleanSettings({}).showLabels, true); assert.equal(option('Frequency labels').checked, true);
  Y.plots.refresh(false); flush(); assert.equal(P.nyq.notes.length, 1);
  option('Frequency labels').act(); flush();
  assert.equal(S.settings.showLabels, false); assert.equal(P.nyq.notes.length, 0); assert.deepStrictEqual(Y.state.first().notes, [1000]);
  option('Frequency labels').act(); flush(); assert.equal(P.nyq.notes.length, 1);
  show('zi'); assert.deepStrictEqual(labels(), ['Autoscale', 'Contributions', 'Show or hide series…']);
  show('bode'); assert.deepStrictEqual(labels(), ['Autoscale', 'Contributions', 'Show or hide series…']);
  // |Z|: one dashed |Zk| per part of the series chain, never setting the limits; the phase plot has none
  flush(); const parts = P.mod.series.filter(s => String(s.group).startsWith('part'));
  assert.equal(parts.length, 2); assert(parts.every(s => s.noAuto && s.name.startsWith('|')));
  assert(parts.every(s => Array.from(s.y).every(v => v > 0)));
  assert.equal(P.ph.series.filter(s => String(s.group).startsWith('part')).length, 0);
  Y.state.setSetting('contrib', false); show('nyq'); assert(!option('Stacked contributions'));
});
test('Plot labels takes the legend off the Nyquist plot only, on by default, saved, and hides no curve', () => {
  Y.state.setSetting('contrib', false); show('nyq');
  const drawn = p => [...p.legendHits.map(h => h.group)], all = drawn(P.nyq), view = { ...P.nyq.view }, series = P.nyq.series.length;
  assert.equal(S.settings.nyqLegend, true); assert.equal(option('Plot labels').checked, true);
  assert(all.includes('fit') && all.length > 1);
  P.nyq.hidden.add('fit');
  option('Plot labels').act(); flush();
  assert.equal(S.settings.nyqLegend, false); assert.equal(option('Plot labels').checked, false);
  assert.deepStrictEqual(drawn(P.nyq), []); assert.equal(P.nyq.series.length, series); assert.deepStrictEqual({ ...P.nyq.view }, view);
  assert.deepStrictEqual([...P.nyq.legendGroups()].filter(g => g.off).map(g => g.group), ['fit']);   // Show or hide series… still has it
  assert.equal(JSON.parse(storage.get('yappari.settings')).nyqLegend, false);
  assert.equal(Y.state.cleanSettings({ nyqLegend: false }).nyqLegend, false);
  assert.equal(Y.state.cleanSettings({ nyqLegend: 'false' }).nyqLegend, true); assert.equal(Y.state.cleanSettings({}).nyqLegend, true);
  Y.state.setSetting('nyqSquare', true); Y.bus.emit('data'); flush(); assert.deepStrictEqual(drawn(P.nyq), []);   // stays off on redraws
  Y.state.setSetting('nyqSquare', false); flush();
  for (const [tab, key] of [['zr', 'zr'], ['zi', 'zi'], ['bode', 'mod']]) { show(tab); assert(drawn(P[key]).length > 0, tab); assert(!option('Plot labels'), tab); }
  show('nyq'); option('Plot labels').act(); flush();
  assert.deepStrictEqual(drawn(P.nyq), all);
});
test('the parameter row under the mouse draws the model at 0.9 and 1.1 times that parameter and fills between, without rescaling', () => {
  Y.state.setModel(Y.circuit.parse('R(RQ)'));
  const f = Array.from({ length: 9 }, (_, i) => Math.pow(10, i - 2));    // 10 mHz to 1 MHz
  const d = Y.state.addDatasets([{ name: 'wide', f, zr: f.map(() => 1), zi: f.map(() => -1) }])[0];
  Y.state.selectIds([d.id]); Object.assign(d.p, { R1: 10, R2: 1000, Q1: 1e-6, Q1_n: 0.9 }); Y.state.setParam('R1', 10); flush();
  show('nyq'); const before = { ...P.nyq.view };
  Y.plots.ghost('R2'); flush();
  const g = P.nyq.series.filter(s => String(s.group).startsWith('ghost') && s.mode === 'lines');
  const band = P.nyq.series.find(s => s.mode === 'band');
  assert.equal(g.length, 2); assert(g.every(s => s.noAuto) && band && band.noAuto);
  assert(band.x === g[0].x && band.x2 === g[1].x);
  const fit = P.nyq.series.find(s => s.group === 'fit' && s.mode === 'lines');
  const width = s => Math.max(...s.x) - Math.min(...s.x);
  assert(width(g[0]) < width(fit) && width(g[1]) > width(fit));   // R2 x 0.9 gives a smaller arc, x 1.1 a larger one
  assert.deepStrictEqual({ ...P.nyq.view }, before);
  show('bode'); assert.equal(P.mod.series.filter(s => String(s.group).startsWith('ghost')).length, 3);
  Y.plots.ghost(null); flush(); show('nyq'); assert(!P.nyq.series.some(s => String(s.group).startsWith('ghost')));
});
test('an equal-scale plot comes back to the same view after being made narrower and wider again', () => {
  const host = element(), p = new Y.Plot2D(host, { equal: true });
  p.setSeries([{ x: [0, 10], y: [0, 5], hover: true }]); flush();
  p.auto = false;
  const v0 = { ...p.view };
  for (let k = 0; k < 3; k++) { host.clientWidth = 300; p.resize(); host.clientWidth = 600; p.resize(); }
  for (const key of ['x0', 'x1', 'y0', 'y1']) assert(Math.abs(p.view[key] - v0[key]) < 1e-9 * (v0.x1 - v0.x0), key + ' ' + p.view[key] + ' vs ' + v0[key]);
  p.destroy();
});
test('a double-click on a point autoscales without clicking the point; a single click clicks it once', () => {
  let clicks = 0;
  const p = new Y.Plot2D(element(), { onPointClick: () => { clicks++; } });
  p.setSeries([{ x: [1, 2, 3], y: [1, 2, 3], hover: true }]); flush();
  const X = p.px(p.tx(2)), Yp = p.py(p.ty(2));
  const press = detail => { p.canvas.events.mousedown({ clientX: X, clientY: Yp, button: 0, detail, preventDefault() {} }); winListeners.mouseup.forEach(fn => fn({})); };
  press(1); press(2); p.canvas.events.dblclick(); flush();
  assert.equal(clicks, 0);
  press(1); flush();
  assert.equal(clicks, 1);
  p.destroy();
});
test('the residual plot keeps the x range of Zr and Zi after a resize and after Show or hide series', () => {
  Y.state.setSetting('plotAuto', true); choose('both');
  const [a, b] = Y.state.addDatasets([{ name: 'short', f: [10, 100, 1000], zr: [3, 2, 1], zi: [-1, -2, -1] }, { name: 'long', f: [0.01, 1, 1e5], zr: [3, 2, 1], zi: [-1, -2, -1] }]);
  b.mask.fill(1); Y.state.selectIds([a.id, b.id]); flush();
  const aligned = (m, r, what) => { assert(m.view && r.view); assert(Math.abs(m.view.x0 - r.view.x0) < 1e-9 && Math.abs(m.view.x1 - r.view.x1) < 1e-9, what); assert(m.auto && r.auto, what + ': still automatic'); };
  for (const [tab, m, r] of [['zr', P.zr, P.zrRes], ['zi', P.zi, P.ziRes]]) {
    show(tab); aligned(m, r, tab + ' shown');
    const w = { ...m.view }; r.autoscale(true);
    assert(Math.abs(r.view.x0 - w.x0) > 0.01 || Math.abs(r.view.x1 - w.x1) > 0.01, 'the residuals alone span another range, so this test means something');
    r.resize(); aligned(m, r, tab + ' after a resize of the residuals');
    r.autoscale(true); m.resize(); aligned(m, r, tab + ' after a resize of the main plot');
    r.canvas.events.dblclick({ preventDefault() {} }); flush(); aligned(m, r, tab + ' after a double-click on the residuals');
    assert(Math.abs(m.view.x0 - w.x0) < 1e-9 && Math.abs(m.view.x1 - w.x1) < 1e-9, 'the main plot keeps its own range');
    let answer = null;
    Y.ui.prompt = (t, fields) => ({ then(fn) { answer = {}; fields.forEach(q => { answer[q.key] = true; }); fn(answer); } });
    Y.plots.seriesDialog(tab); assert(answer); aligned(m, r, tab + ' after Show or hide series');
  }
});
test('the −Zi, M″ view: peaks of an R‖C, units by normalization, contributions that add up, masking in the plot used last', () => {
  const R = 1e4, C = 1e-9, f = Array.from({ length: 121 }, (_, i) => Math.pow(10, 2 + i / 20)), w = f.map(v => 2 * Math.PI * v);
  const zr = w.map(v => R / (1 + (v * R * C) ** 2)), zi = w.map(v => -v * R * R * C / (1 + (v * R * C) ** 2));
  Y.state.setModel(Y.circuit.parse('R(RC)'));
  const d = Y.state.addDatasets([{ name: 'rc', f, zr, zi, sr: f.map(() => 2), si: f.map(() => 3) }])[0];
  Y.state.selectIds([d.id]); Object.assign(d.p, { R1: 50, R2: R, C1: C }); Y.state.setSetting('contrib', true); choose('data');
  show('modulus');
  const data = p => p.series.find(s => s.scaleRole === 'data'), top = s => { const m = Math.max(...s.y); return [m, s.x[Array.from(s.y).indexOf(m)]]; };
  const [hz, fz] = top(data(P.nzi)), [hm, fm] = top(data(P.mim));
  assert(Math.abs(hz / (R / 2) - 1) < 0.01, 'the peak of −Zi is R/2'); assert(Math.abs(hm * 2 * C - 1) < 0.01, 'the peak of ωZr is 1/(2C)');
  assert.equal(fz, fm); assert.equal(P.mim.o.ylabel, 'M″/C₀ = ωZr /F⁻¹'); assert.equal(P.nzi.o.ylabel, '−Zi /Ω');
  assert.equal(data(P.nzi).ey[0], 3); assert(Math.abs(data(P.mim).ey[5] / (2 * w[5]) - 1) < 1e-12);
  for (const p of [P.nzi, P.mim]) {
    const parts = p.series.filter(s => String(s.group).startsWith('part')), fit = p.series.find(s => s.group === 'fit');
    assert.equal(parts.length, 2);
    fit.y.forEach((v, k) => assert(Math.abs(parts[0].y[k] + parts[1].y[k] - v) <= 1e-9 * Math.abs(v), 'the parts add up to the fit'));
  }
  assert(option('Contributions') && !option('Stacked contributions'));
  assert.equal(P.nzi.view.x0, P.mim.view.x0); assert.equal(P.nzi.view.x1, P.mim.view.x1);
  // masking takes the rectangle of the plot used last
  assert.equal(Y.plots.viewFor('modulus').kind, 'nzi');
  P.mim.canvas.events.wheel({ clientX: 200, clientY: 200, deltaY: -100, preventDefault() {} }); flush();
  const v = Y.plots.viewFor('modulus'); assert.equal(v.kind, 'mim');
  assert.equal(Y.dataops.inView(d, 'mim', { x0: 0, x1: 1e9, y0: 0.99 * hm, y1: 1.01 * hm }).count > 0, true);
  assert.equal(Y.dataops.inView(d, 'mim', { x0: 0, x1: 1e9, y0: 1.01 * hm, y1: 2 * hm }).count, 0);
  automatic(true);
  // resistivity: M″ = ωε0·Zr, no unit; Ω·cm²: ωZr; datasets of different units are marked
  Y.state.normalize(d, { type: 'resist', k: 0.5, A: 0.1, L: 0.2 }); Y.bus.emit('data'); flush();
  assert.equal(P.mim.o.ylabel, 'M″'); assert(Math.abs(top(data(P.mim))[0] / (8.8541878188e-14 * 0.5 / (2 * C)) - 1) < 0.01);
  assert(/<br>M″ = [\d.e+-]+$/.test(P.mim.o.tooltip(data(P.mim), 5)), P.mim.o.tooltip(data(P.mim), 5));
  Y.state.normalize(d, { type: 'area', k: 2, A: 2 }); Y.bus.emit('data'); flush();
  assert.equal(P.mim.o.ylabel, 'M″/C₀ = ωZr /cm²·F⁻¹'); assert(/ωZr = [\d.e+-]+ cm²·F⁻¹$/.test(P.mim.o.tooltip(data(P.mim), 5)));
  Y.state.addDatasets([{ name: 'plain', f, zr, zi }]); Y.state.selectIds(S.datasets.map(q => q.id)); flush();
  assert.equal(P.mim.o.ylabel, 'M″ (mixed units)');
  Y.state.setSetting('contrib', false);
});
test('the ε′, σ′ view: values and units of an R‖C, propagated σ, points a log axis cannot show, one x range', () => {
  const R = 1e4, C = 1e-9, f = Array.from({ length: 61 }, (_, i) => Math.pow(10, 2 + i / 10)), w = f.map(v => 2 * Math.PI * v);
  const zr = w.map(v => R / (1 + (v * R * C) ** 2)), zi = w.map(v => -v * R * R * C / (1 + (v * R * C) ** 2));
  const near = (a, b, what) => assert(Math.abs(a / b - 1) < 1e-9, what + ': ' + a + ' for ' + b);
  Y.state.setModel(Y.circuit.parse('(RC)'));
  const d = Y.state.addDatasets([{ name: 'rc2', f, zr, zi, sr: f.map(() => 2), si: f.map(() => 3) }])[0];
  Y.state.selectIds([d.id]); Object.assign(d.p, { R1: R, C1: C }); Y.state.setSetting('contrib', true); choose('data'); automatic(true);
  show('perm');
  const data = p => p.series.find(s => s.ds && !s.masked), fit = p => p.series.find(s => s.group === 'fit'), note = elements.get('#plot-note');
  for (const s of [data(P.eps), fit(P.eps)]) s.y.forEach(v => near(v, C, 'C′'));
  for (const s of [data(P.sig), fit(P.sig)]) s.y.forEach(v => near(v, 1 / R, 'Y′'));
  assert.equal(P.eps.o.ylabel, 'C′ /F'); assert.equal(P.sig.o.ylabel, 'Y′ /S'); assert.equal(note.textContent, '');
  // σ against numerical derivatives of the plotted values
  const k = 25, h = 1e-3;
  for (const [p, kind] of [[P.eps, 'eps'], [P.sig, 'sig']]) {
    const at = (a, b) => Y.dataops.coords({ f: [f[k]], zr: [zr[k] + a], zi: [zi[k] + b], norm: null }, 0, kind)[1];
    const dr = (at(h, 0) - at(-h, 0)) / (2 * h), di = (at(0, h) - at(0, -h)) / (2 * h);
    assert(Math.abs(data(p).ey[k] / Math.hypot(2 * dr, 3 * di) - 1) < 1e-4, kind + ' σ');
  }
  // no contributions here: parts in series do not add in 1/Z
  assert(!option('Contributions')); assert(![...P.eps.series, ...P.sig.series].some(s => String(s.group).startsWith('part')));
  // inductive points at the end: left out of C′, counted in the note, and both plots keep the x range of all points
  for (let i = 51; i < 61; i++) d.zi[i] = 5;
  Y.bus.emit('data'); flush();
  assert.equal(note.textContent, '10 points with C′ ≤ 0 not shown (log axis)');
  const same = what => { assert.equal(P.eps.view.x0, P.sig.view.x0, what); assert.equal(P.eps.view.x1, P.sig.view.x1, what); assert(P.sig.view.x1 > Math.log10(f[60]), what); assert(P.eps.auto && P.sig.auto, what); };
  same('shown');
  P.eps.canvas.events.dblclick({ preventDefault() {} }); flush(); same('double-click on C′');
  P.sig.canvas.events.dblclick({ preventDefault() {} }); flush(); same('double-click on Y′');
  P.eps.resize(); same('resize');
  assert.equal(Y.dataops.inView(d, 'eps', P.eps.dataView()).count, 51);
  show('nyq'); assert.equal(note.textContent, ''); show('perm'); assert(note.textContent);      // the note follows the plot shown
  // masking takes the plot used last
  assert.equal(Y.plots.viewFor('perm').kind, 'eps');
  P.sig.canvas.events.wheel({ clientX: 200, clientY: 200, deltaY: -100, preventDefault() {} }); flush();
  assert.equal(Y.plots.viewFor('perm').kind, 'sig'); assert.equal(P.eps.view.x0, P.sig.view.x0); automatic(true);
  // units
  Y.state.normalize(d, { type: 'resist', k: 0.5, A: 0.1, L: 0.2 }); Y.bus.emit('data'); flush();
  assert.equal(P.eps.o.ylabel, 'ε′'); assert.equal(P.sig.o.ylabel, 'σ′ /S·cm⁻¹');
  near(data(P.eps).y[0], C / 0.5 / 8.8541878188e-14, 'ε′'); near(data(P.sig).y[0], 1 / (0.5 * R), 'σ′');
  assert(/<br>ε′ = [\d.e+-]+$/.test(P.eps.o.tooltip(data(P.eps), 5))); assert(/<br>σ′ = [\d.e+-]+ S·cm⁻¹$/.test(P.sig.o.tooltip(data(P.sig), 5)));
  Y.state.normalize(d, { type: 'area', k: 2, A: 2 }); Y.bus.emit('data'); flush();
  assert.equal(P.eps.o.ylabel, 'C′ /F·cm⁻²'); assert.equal(P.sig.o.ylabel, 'Y′ /S·cm⁻²');
  Y.state.setSetting('contrib', false);
});
test('the ε′, σ′ view keeps a zoom or pan through redraws, frames new data when Autoscale is off, and lines up masked points', () => {
  const f = [1, 10, 100, 1e3, 1e4], zr = [5, 4, 3, 2, 1], zi = [-1, -1, -1, 1, 1];
  const close = (a, b, what) => assert(Math.abs(a - b) < 1e-9, what + ': ' + a + ' for ' + b);
  const lined = what => { close(P.eps.view.x0, P.sig.view.x0, what); close(P.eps.view.x1, P.sig.view.x1, what); };
  Y.state.setModel(null);
  const d = Y.state.addDatasets([{ name: 'part inductive', f, zr, zi }])[0];
  Y.state.selectIds([d.id]); choose('data'); show('perm');
  const press = (p, key) => p.canvas.events.keydown({ key, preventDefault() {} });
  const wheel = p => p.canvas.events.wheel({ clientX: 300, clientY: 200, deltaY: -100, preventDefault() {} });
  for (const p of [P.eps, P.sig]) for (const [what, act] of [['x key', () => press(p, 'x')], ['pan key', () => press(p, 'ArrowRight')], ['wheel', () => wheel(p)]]) {
    automatic(true); lined('automatic'); const full = { ...p.view };
    act(); const want = { ...p.view };                       // as the action left it, before the redraw of the next frame
    assert(Math.abs(want.x0 - full.x0) > 0.01, what + ' moves the x axis');
    flush(); close(p.view.x0, want.x0, what); close(p.view.x1, want.x1, what); lined(what);
    act(); const more = { ...p.view }; Y.plots.refresh(false); flush();   // a redraw (parameter edit, fit) right after a later one
    close(p.view.x0, more.x0, what + ', again'); close(p.view.x1, more.x1, what + ', again'); lined(what + ', again');
  }
  // Autoscale off and nothing drawn before: both plots start with the range of all points
  automatic(false); Y.state.selectIds([]); flush(); Y.state.selectIds([d.id]); flush();
  assert.equal(S.settings.plotAuto, false); lined('first view'); assert(P.eps.view.x1 > 4 && P.eps.view.x0 < 0, 'first view spans all points');
  // every point masked, no circuit: the masked points place both plots
  automatic(true); d.mask.fill(1); Y.bus.emit('data'); flush();
  lined('all masked'); assert(P.eps.view.x1 > 4 && P.eps.view.x0 < 0, 'the view spans the masked points');
});
test('Zr, Zi and their residuals keep a zoom or pan made on either plot through redraws, and when the circuit is removed', () => {
  const f = [1, 10, 100, 1e3, 1e4], close = (a, b, what) => assert(Math.abs(a - b) < 1e-9, what + ': ' + a + ' for ' + b);
  const press = (p, key) => p.canvas.events.keydown({ key, preventDefault() {} });
  const wheel = p => p.canvas.events.wheel({ clientX: 300, clientY: 50, deltaY: -100, preventDefault() {} });
  const circuit = () => Y.state.setModel(Y.circuit.parse('R(RC)'));
  circuit();
  const d = Y.state.addDatasets([{ name: 'res', f, zr: [5, 4, 3, 2, 1], zi: [-1, -2, -3, -2, -1] }])[0];
  Y.state.selectIds([d.id]); choose('data');
  for (const [tab, main, res] of [['zr', P.zr, P.zrRes], ['zi', P.zi, P.ziRes]]) {
    show(tab);
    const both = (want, what) => { for (const p of [main, res]) { close(p.view.x0, want.x0, what); close(p.view.x1, want.x1, what); } };
    for (const p of [main, res]) for (const [name, act] of [['x key', () => press(p, 'x')], ['pan key', () => press(p, 'ArrowRight')], ['wheel', () => wheel(p)]]) {
      const what = tab + (p === res ? ' residuals, ' : ', ') + name;
      automatic(true); const full = { ...p.view }; both(full, what + ', automatic');
      act(); let want = { ...p.view }; assert(Math.abs(want.x0 - full.x0) > 0.01, what + ' moves the x axis');
      flush(); both(want, what);
      act(); want = { ...p.view }; Y.plots.refresh(false); flush(); both(want, what + ', again');
    }
    // the residuals, used last, lose their curves with the circuit and get them back: the view stays
    const held = { ...main.view };
    Y.state.setModel(null); flush(); Y.plots.refresh(false); flush(); both(held, tab + ' without a circuit');
    circuit(); flush(); both(held, tab + ' with a circuit again');
    // Autoscale off and nothing drawn before: the range of the main plot
    Y.state.selectIds([]); flush(); Y.state.selectIds([d.id]); flush();
    assert.equal(S.settings.plotAuto, false); both(main.view, tab + ' first view'); assert(main.view.x0 < 0 && main.view.x1 > 4, tab + ' first view spans all points');
  }
  automatic(true);
});
console.log(checks + ' plot scaling checks passed.');
