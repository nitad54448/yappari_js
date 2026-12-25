/* Run with: node tests/run_plot_tests.js. Real state, circuit and plotting modules with a minimal canvas/DOM. */
'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const ctx = new Proxy({}, {
  get: (t, k) => k === 'measureText' ? () => ({ width: 10 }) : (k in t ? t[k] : () => {}),
  set: (t, k, v) => { t[k] = v; return true; }
});
let draws = 0;                                             // drawings of plots: each one sets the transform once
ctx.setTransform = () => { draws++; };
function element() {
  return { clientWidth: 600, clientHeight: 400, style: {}, events: {},
    appendChild() {}, remove() {}, setAttribute(k, v) { (this.attrs = this.attrs || {})[k] = v; }, getContext: () => ctx, getBoundingClientRect: () => ({ left: 0, top: 0 }),
    addEventListener(k, fn) { this.events[k] = fn; } };
}
const elements = new Map(), frames = [], timers = new Map(), storage = new Map(), winListeners = {};
let lastTimer = 0;
const theme = { fontSize: 11, titleSize: 12, ms: 1, ls: 1, font: 'sans-serif', series: ['#00f'], parts: ['#f00'] };
const sb = vm.createContext({ console, setTimeout(fn) { timers.set(++lastTimer, fn); return lastTimer; }, clearTimeout(id) { timers.delete(id); },
  document: { createElement: element, querySelectorAll: () => [], getElementById: () => null, querySelector(s) {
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
['core/elements', 'core/circuit', 'core/linalg', 'core/fit', 'core/dataops', 'state', 'history'].forEach(load);
const Y = sb.Y, S = Y.state.S;
Y.theme = { get: () => theme, ramp: n => Array(n).fill('#888') };
Y.drtTab = { plots: () => [] };
['ui/plot2d', 'ui/plot3d', 'ui/plots'].forEach(load);
// As in a browser, a redraw (next frame, up to 16 ms) comes before the timers: 120 ms after a zoom step, 300 ms after a click
function frame() { while (frames.length) frames.shift()(); }
function late() { const fns = [...timers.values()]; timers.clear(); fns.forEach(fn => fn()); }
function flush() { for (frame(); timers.size; frame()) late(); }
function choose(value) {
  const el = elements.get('#plot-scale'); el.value = value; el.events.change(); flush();
}
// the Options menu of the plot toolbar: Y.ui.menu is a stub that keeps the items it was given
let menuItems = null;
const said = [];                                           // the messages of the status bar
Y.ui = { menu: (anchor, items) => { menuItems = items; }, toast: msg => { said.push(msg); }, log() {} };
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
  for (const p of [P.sig, P.eps]) for (const [what, act] of [['x key', () => press(p, 'x')], ['pan key', () => press(p, 'ArrowRight')], ['wheel', () => wheel(p)]]) {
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
    for (const p of [res, main, res]) for (const [name, act] of [['x key', () => press(p, 'x')], ['pan key', () => press(p, 'ArrowRight')], ['wheel', () => wheel(p)]]) {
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

// ---- the views with two plots, limits held and taken, curves hidden, masking
const PAIRS = { zr: ['zr', 'zrRes'], zi: ['zi', 'ziRes'], bode: ['mod', 'ph'], modulus: ['nzi', 'mim'], perm: ['eps', 'sig'] };
const TABS = Object.keys(PAIRS), pair = tab => PAIRS[tab].map(k => P[k]), views = tab => pair(tab).map(p => ({ ...p.view }));
const equal = (a, b, what) => assert(Math.abs(a - b) < 1e-9 * Math.max(1, Math.abs(b)), what + ': ' + a + ' for ' + b);
const lined = (tab, want, what) => pair(tab).forEach(p => { equal(p.view.x0, want.x0, tab + ', ' + what); equal(p.view.x1, want.x1, tab + ', ' + what); });
const press = (p, key) => p.canvas.events.keydown({ key, preventDefault() {} });
const wheel = (p, deltaY = -100, deltaX = 0) => p.canvas.events.wheel({ clientX: 300, clientY: 50, deltaX, deltaY, preventDefault() {} });
const down = (p, x, y, button = 0) => p.canvas.events.mousedown({ clientX: x, clientY: y, button, detail: 1, preventDefault() {} });
const click = (p, x, y) => { down(p, x, y); p._winUp(); };
const drag = (p, x0, y0, x1, y1, button) => { down(p, x0, y0, button); p._winMove({ clientX: x1, clientY: y1 }); p._winUp(); };
const legend = (p, group) => { const h = p.legendHits.find(q => q.group === group); assert(h, 'no legend entry ' + group); return [(h.x0 + h.x1) / 2, (h.y0 + h.y1) / 2]; };
// 41 points of R(RC) times scale, 0.1 Hz to 10 kHz, off the model by up to about 1 %; change(k) adds to Zr and Zi
const F = Array.from({ length: 41 }, (_, i) => Math.pow(10, -1 + i / 8));
function add(name, scale = 1, change = () => [0, 0]) {
  const zr = [], zi = [];
  F.forEach((f, k) => {
    const wrc = 2 * Math.PI * f * 1e-3, [a, b] = change(k);
    zr.push(scale * (10 + 100 / (1 + wrc * wrc) + Math.sin(k)) + a); zi.push(scale * (-100 * wrc / (1 + wrc * wrc) - 0.5 + 0.3 * Math.cos(k)) + b);
  });
  const d = Y.state.addDatasets([{ name, f: F, zr, zi }])[0];
  Object.assign(d.p, { R1: 10 * scale, R2: 100 * scale, C1: 1e-5 / scale }); Y.state.invalidate(d);
  return d;
}
const circuit = code => { Y.state.setModel(code ? Y.circuit.parse(code) : null); flush(); };
// every point of the data in the frame of both plots
const inFrame = (tab, what) => pair(tab).forEach((p, i) => {
  let n = 0;
  p.series.filter(s => s.ds && !s.masked).forEach(s => s.x.forEach((x, k) => {
    const a = p.tx(x), b = p.ty(s.y[k]), v = p.view;
    if (!isFinite(a) || !isFinite(b)) return;
    n++; assert(a >= v.x0 && a <= v.x1 && b >= v.y0 && b <= v.y1, tab + ', plot ' + i + ', ' + what + ': a point is out of the frame');
  }));
  assert(n > 0, tab + ', ' + what + ': no point');
});

test('a zoom on one plot reaches the other at once: neither a redraw before the pause nor steps on the other plot undo it', () => {
  circuit('R(RC)'); const d = add('zoomed'); Y.state.selectIds([d.id]); choose('data');
  for (const tab of TABS) for (const [a, b] of [pair(tab), pair(tab).reverse()]) {
    show(tab); automatic(true); const full = { ...a.view }, y = [b.view.y0, b.view.y1]; lined(tab, full, 'automatic');
    wheel(a); const want = { ...a.view }; assert(want.x0 > full.x0 + 0.01); lined(tab, want, 'at once'); assert.deepStrictEqual([b.view.y0, b.view.y1], y, tab + ': y of the other plot');
    click(b, 200, 200); Y.bus.emit('stats'); frame(); lined(tab, want, 'a click on the other plot and a redraw'); flush(); lined(tab, want, 'after the pause');
    // ten steps at one place, the first four on one plot: the pause after them falls between the steps on the other
    automatic(true);
    for (let i = 0; i < 10; i++) { wheel(i < 4 ? a : b); if (i === 6) late(); }
    flush();
    const at = full.x0 + (300 - a.box.x0) / (a.box.x1 - a.box.x0) * (full.x1 - full.x0), k = Math.exp(-1.5);
    lined(tab, { x0: at + (full.x0 - at) * k, x1: at + (full.x1 - at) * k }, 'ten steps over two plots');
  }
});
test('without a circuit, a zoom on the empty residual plot counts from its first step', () => {
  circuit(null);
  for (const tab of ['zr', 'zi']) for (const act of [p => press(p, 'x'), p => wheel(p)]) {
    const [up, low] = pair(tab); show(tab); automatic(true); assert.equal(low.series.length, 0); const full = { ...up.view };
    act(low); const want = { ...low.view }; assert(want.x0 > full.x0 + 0.01);
    flush(); lined(tab, want, 'zoom on the empty residual plot'); assert.equal(S.settings.plotAuto, false);
  }
});
test('a plot without points neither widens the frequency range of its view nor undoes a zoom', () => {
  const [d] = Y.state.addDatasets([{ name: 'inductive, 100 kHz to 10 GHz', f: F.map(f => 1e6 * f), zr: F.map(() => 5), zi: F.map((f, k) => 1 + k) }]);
  Y.state.selectIds([d.id]); flush();
  for (const [tab, i] of [['zr', 0], ['zi', 0], ['perm', 1]]) {                // the plot that has points
    show(tab); automatic(true); const p = pair(tab)[i]; assert.deepStrictEqual(pair(tab).map(q => q.hasPoints()), [i === 0, i === 1]);
    lined(tab, { x0: 5 - 0.2, x1: 10 + 0.2 }, 'automatic');
    wheel(p); const want = { ...p.view }; flush(); lined(tab, want, 'zoomed'); Y.bus.emit('stats'); flush(); lined(tab, want, 'zoomed, and a redraw');
  }
});
test('a view opens on the data selected: Autoscale turned off in another view, project opened and undone, C′ after inductive data', () => {
  circuit('R(RC)'); const a = add('small'), b = add('large', 1e5);
  Y.state.selectIds([a.id]); flush(); automatic(true); TABS.forEach(show);
  show('nyq'); Y.state.selectIds([b.id]); flush(); wheel(P.nyq); flush(); assert.equal(S.settings.plotAuto, false);
  for (const tab of TABS) { show(tab); inFrame(tab, 'Autoscale turned off on the Nyquist plot'); }
  // then the limits are held, whatever is selected
  for (const tab of TABS) {
    show(tab); wheel(pair(tab)[0]); flush(); const held = views(tab);
    Y.state.selectIds([a.id]); flush(); assert.deepStrictEqual(views(tab), held, tab + ' held'); Y.state.selectIds([b.id]); flush();
    Y.state.rename(b.id, 'large, renamed'); Y.state.rename(b.id, 'large'); Y.state.removeDatasets([add('one more').id]); Y.state.selectIds([b.id]); flush();
    assert.deepStrictEqual(views(tab), held, tab + ' held when the list of datasets changes');
    show('nyq'); Y.history.take('delete'); Y.state.removeDatasets(S.datasets.map(d => d.id)); flush(); Y.history.undo(); flush(); show(tab);
    assert.deepStrictEqual(views(tab), held, tab + ' held when all datasets are deleted and brought back');
  }
  // a zoom just before a redraw that would take new limits is kept
  show('zr'); automatic(true); Y.bus.emit('stats'); wheel(P.zr); const kept = { ...P.zr.view }; flush(); assert.deepStrictEqual({ ...P.zr.view }, kept);
  // every dataset replaced while Autoscale is off, and back
  const c = add('tiny', 1e-4), doc = { format: 'yappari-js-project', settings: { plotAuto: false }, model: { cdc: 'R(RC)' },
    datasets: [{ name: 'from a file', f: F, zr: Array.from(c.zr), zi: Array.from(c.zi), p: { ...c.p } }] };
  Y.state.removeDatasets([c.id]); Y.state.selectIds([b.id]); flush();
  Y.history.take('open project', { settings: true }); Y.state.loadProject(doc); flush();
  assert.equal(S.settings.plotAuto, false); assert.equal(Y.state.first().name, 'from a file');
  for (const tab of TABS) { show(tab); inFrame(tab, 'project opened'); }
  Y.history.undo(); flush(); assert.equal(Y.state.first().name, 'large');
  for (const tab of TABS) { show(tab); inFrame(tab, 'project undone'); }
  // no point of the first data can be drawn on the log axis of C′
  circuit(null); const l = add('inductive'); l.zi.forEach((v, k) => { l.zi[k] = -v; });
  Y.state.selectIds([l.id]); show('perm'); automatic(true); automatic(false); assert(!P.eps.hasPoints());
  Y.state.selectIds([Y.state.S.datasets.find(q => q.name === 'small').id]); flush(); inFrame('perm', 'after inductive data');
});
test('with Autoscale off, another unit converts the limits of θ and fits those of the residuals again', () => {
  circuit('R(RC)'); const d = add('units'); Y.state.selectIds([d.id]); flush();
  show('bode'); automatic(true); press(P.ph, 'y'); press(P.ph, 'ArrowUp'); flush();
  const deg = { ...P.ph.view }, mod = { ...P.mod.view }, q = Math.PI / 180;
  const theta = (c, what) => { equal(P.ph.view.y0, deg.y0 * c, what); equal(P.ph.view.y1, deg.y1 * c, what); lined('bode', deg, what); assert.deepStrictEqual({ ...P.mod.view }, mod); };
  Y.state.setSetting('phase', 'rad'); flush(); theta(q, 'radians'); equal(Y.plots.viewFor('bode').v.x0, 10 ** P.mod.view.x0, 'frequency');
  Y.state.setSetting('phase', 'deg'); flush(); theta(1, 'degrees');
  show('nyq'); Y.state.setSetting('phase', 'rad'); flush(); show('bode'); theta(q, 'changed while another view was shown'); Y.state.setSetting('phase', 'deg'); flush();
  for (const tab of ['zr', 'zi']) {
    const [up, low] = pair(tab); show(tab); automatic(true); wheel(up); flush(); const held = { ...up.view };
    for (const unit of ['rel', 'abs']) {
      Y.state.setSetting('resid', unit); flush();
      const s = low.series[0], y = Array.from(s.y).filter((v, k) => low.tx(s.x[k]) >= held.x0 && low.tx(s.x[k]) <= held.x1), lo = Math.min(...y), hi = Math.max(...y);
      const calc = Y.state.calcFor(d), at = k => tab === 'zr' ? d.zr[k] - calc.re[k] : d.zi[k] - calc.im[k];
      s.y.forEach((v, k) => equal(v, unit === 'rel' ? 100 * at(k) / Math.hypot(d.zr[k], d.zi[k]) : at(k), tab + ' residual, ' + unit));
      assert(y.length > 10); equal(low.view.y0, lo - 0.04 * (hi - lo), tab + ' ' + unit); equal(low.view.y1, hi + 0.04 * (hi - lo), tab + ' ' + unit);
      lined(tab, held, unit); assert.deepStrictEqual({ ...up.view }, held);
    }
  }
});
test('a sideways swipe, or a zoom where there is no point to see, leaves the view and Autoscale alone', () => {
  const d = add('swiped'), far = add('far', 1e6); Y.state.selectIds([d.id]); show('nyq'); automatic(true); const v = { ...P.nyq.view };
  wheel(P.nyq, 0, 60); wheel(P.nyq, -10, 60); flush(); assert.deepStrictEqual({ ...P.nyq.view }, v); assert.equal(S.settings.plotAuto, true);
  assert.equal(JSON.parse(storage.get('yappari.settings')).plotAuto, true);
  wheel(P.nyq, -60, 10); flush(); assert.equal(S.settings.plotAuto, false); automatic(true);
  Y.state.selectIds([]); flush();
  const all = [['nyq', [P.nyq]], ...TABS.map(tab => [tab, pair(tab)])];
  for (const [tab, plots] of all) for (const p of plots) {
    show(tab); const empty = { ...p.view };
    wheel(p); press(p, 'x'); press(p, 'ArrowRight'); drag(p, 150, 100, 300, 250); drag(p, 150, 100, 300, 250, 2); flush();
    assert.deepStrictEqual({ ...p.view }, empty, tab); assert.equal(S.settings.plotAuto, true, tab);
  }
  Y.state.selectIds([far.id]); flush(); for (const tab of TABS) { show(tab); inFrame(tab, 'after a wheel step on the empty plot'); }
  // the only curve hidden: the same
  circuit(null); show('nyq'); click(P.nyq, ...legend(P.nyq, far.id)); wheel(P.nyq); flush(); assert.equal(S.settings.plotAuto, true);
  click(P.nyq, ...legend(P.nyq, far.id)); flush(); assert(P.nyq.view.x1 > 1e8, 'shown again, in its own limits');
});
test('masking takes the rectangle of the plot used last, also that of the residuals, and a click on the legend does not count', () => {
  circuit('R(RC)'); const at = 20, d = add('outlier', 1, k => k === at ? [6, 6] : [0, 0]); Y.state.selectIds([d.id]); flush();
  const taken = tab => { const vf = Y.plots.viewFor(tab), fl = Y.dataops.inView(d, vf.kind, vf.v, false, vf.resid ? Y.state.calcFor(d) : null); return [vf.kind, [...fl].reduce((l, v, k) => v ? [...l, k] : l, [])]; };
  for (const unit of ['abs', 'rel']) for (const tab of ['zr', 'zi']) {
    const [up, low] = pair(tab); Y.state.setSetting('resid', unit); show(tab); automatic(true);
    const s = low.series[0], X = low.px(low.tx(s.x[at])), V = low.py(low.ty(s.y[at]));
    drag(low, X - 40, V - 8, X + 40, V + 25); flush();
    assert.deepStrictEqual(taken(tab), [tab + (unit === 'rel' ? 'Rel' : 'Res'), [at]], tab + ' ' + unit);
    wheel(up, 1); assert.equal(taken(tab)[0], tab); assert(taken(tab)[1].length > 3);
    wheel(low, 1); circuit(null); assert.equal(taken(tab)[0], tab, 'no residuals without a circuit'); circuit('R(RC)');
  }
  Y.state.setSetting('resid', 'abs'); flush();
  for (const tab of ['bode', 'modulus', 'perm']) {
    const [up, low] = pair(tab), kinds = tab === 'bode' ? ['mod', 'phase'] : PAIRS[tab];
    show(tab); automatic(true); wheel(low); flush(); assert.equal(taken(tab)[0], kinds[1]);
    const [x, y] = legend(up, 'fit');
    click(up, x, y); flush(); assert(up.hidden.has('fit') && low.hidden.has('fit')); assert.equal(taken(tab)[0], kinds[1], tab + ' after a click on the legend');
    click(up, x, y); flush(); assert(!up.hidden.has('fit') && !low.hidden.has('fit'));
    drag(up, x, y, x - 100, y + 100); flush(); assert.equal(taken(tab)[0], kinds[0], tab + ' after a drag from the legend');
  }
});
test('θ takes the frequency range of |Z|, also with the contributions alone', () => {
  const d = Y.state.first(); Y.state.setSetting('contrib', true); show('bode'); automatic(true); const full = { ...P.mod.view };
  click(P.mod, ...legend(P.mod, d.id)); click(P.mod, ...legend(P.mod, 'fit')); flush();
  assert(P.mod.hasPoints() && !P.ph.hasPoints()); lined('bode', P.mod.view, 'contributions alone'); assert(P.mod.view.x1 - P.mod.view.x0 > 0.9 * (full.x1 - full.x0));
  const before = { ...P.mod.view }; wheel(P.ph); const want = { ...P.ph.view }; flush();
  lined('bode', want, 'a step on the empty θ'); assert(want.x1 - want.x0 > 0.8 * (before.x1 - before.x0));
  Y.state.setSetting('contrib', false); P.ph.canvas.events.dblclick(); flush(); assert.equal(P.mod.hidden.size + P.ph.hidden.size, 0); lined('bode', full, 'double-click on θ');
});
test('the list of the 3D view follows the setting, and an empty 3D view says why', () => {
  const list = elements.get('#view3d'); list.value = 'zr'; list.events.change(); flush(); assert.equal(S.settings.view3d, 'zr');
  Y.state.resetSettings(); flush(); assert.equal(S.settings.view3d, 'nyq'); assert.equal(list.value, 'nyq');
  const d = Y.state.first(), label = () => P.d3.canvas.attrs['aria-label'];
  show('d3'); assert(/ 41 points/.test(label()), label());
  d.mask.fill(1); Y.bus.emit('data'); flush(); assert(/no unmasked points\. Unmask them in the Data menu\./.test(label()), label());
  d.mask.fill(0); Y.bus.emit('data'); flush(); Y.state.selectIds([]); flush(); assert(/Select datasets/.test(label()), label());
});
test('curves hidden in the legend stay hidden until the selection or the circuit changes', () => {
  circuit('R(RC)'); const a = add('a'), b = add('b', 10); Y.state.selectIds([a.id, b.id]); show('nyq'); automatic(true);
  const hide = () => { click(P.nyq, ...legend(P.nyq, b.id)); click(P.nyq, ...legend(P.nyq, 'fit')); flush(); assert.equal(P.nyq.hidden.size, 2); };
  hide(); const v = { ...P.nyq.view };
  const same = what => { flush(); assert(P.nyq.hidden.has(b.id) && P.nyq.hidden.has('fit'), what); assert.deepStrictEqual({ ...P.nyq.view }, v, what); };
  Y.state.rename(a.id, 'renamed'); same('renamed'); Y.state.move(a.id, b.id); same('reordered'); Y.state.setFocus(b.id); same('next dataset in Parameters');
  for (const [k, x, y] of [['resid', 'rel', 'abs'], ['phase', 'rad', 'deg'], ['legendMax', 5, 24], ['view3d', 'zr', 'nyq']]) { Y.state.setSetting(k, x); same(k); Y.state.setSetting(k, y); same(k); }
  Y.history.take('mask'); b.mask[3] = 1; Y.bus.emit('data'); same('masked'); Y.history.undo(); same('undone');
  Y.state.selectIds([a.id]); flush(); assert.equal(P.nyq.hidden.size, 0, 'another selection'); Y.state.selectIds([a.id, b.id]); flush();
  hide(); circuit('R(RQ)'); assert.equal(P.nyq.hidden.size, 0, 'another circuit'); circuit('R(RC)');
  hide(); Y.state.setSetting('maxPlots', 1); flush(); assert.equal(P.nyq.hidden.size, 0, 'fewer datasets drawn'); Y.state.setSetting('maxPlots', 60); flush();
});
test('a click on the legend, and a double-click, set the limits of both plots; with Autoscale off they hold them, also with every curve hidden', () => {
  const a = add('one'), b = add('other', 1e4); Y.state.selectIds([a.id]); flush(); choose('data');
  for (const tab of TABS) for (const p of pair(tab)) {
    const up = pair(tab)[0]; Y.state.selectIds([a.id]); show(tab); automatic(true); const alone = views(tab);
    Y.state.selectIds([a.id, b.id]); flush(); const all = views(tab); assert.notDeepStrictEqual(all, alone);
    click(up, ...legend(up, b.id)); assert.deepStrictEqual(views(tab), alone, tab + ', one dataset hidden');
    p.canvas.events.dblclick(); assert.deepStrictEqual(views(tab), all, tab + ', shown again by a double-click'); flush(); assert.deepStrictEqual(views(tab), all);
    wheel(p); flush(); const held = views(tab), groups = [a.id, b.id, 'fit'];
    groups.forEach(g => click(up, ...legend(up, g))); assert(!up.hasPoints()); Y.bus.emit('stats'); flush(); assert.deepStrictEqual(views(tab), held, tab + ', every curve hidden');
    groups.forEach(g => click(up, ...legend(up, g))); flush(); assert.deepStrictEqual(views(tab), held, tab + ', every curve shown again');
  }
});
test('a redraw, a resize and a click on the legend draw each plot once, and the point under the mouse keeps its tooltip', () => {
  const d = add('hovered'), n = fn => { draws = 0; fn(); return draws; };
  for (let k = 33; k < 41; k++) d.zi[k] = 5;                                  // inductive at the end: C′ alone spans fewer decades than Y′
  Y.state.selectIds([d.id]); flush();
  for (const on of [true, false]) for (const tab of TABS) {
    const [up, low] = pair(tab); show(tab); automatic(on);
    assert.equal(n(() => { Y.bus.emit('stats'); frame(); }), 2, tab + ', redraw, Autoscale ' + on);
    assert.equal(n(() => { Y.state.setSetting('view3d', on ? 'zi' : 'nyq'); frame(); }), 2, tab + ', another setting, Autoscale ' + on);
    assert.equal(n(() => low.resize()), on ? 2 : 1, tab + ', resize, Autoscale ' + on);
    const [x, y] = legend(up, 'fit'); assert.equal(n(() => click(up, x, y)), 2, tab + ', legend, Autoscale ' + on); click(up, x, y); flush();
  }
  show('nyq'); assert.equal(n(() => { Y.bus.emit('stats'); frame(); }), 1);
  for (const tab of TABS) for (const p of pair(tab)) {
    show(tab); automatic(true); const s = p.series.find(q => q.ds && !q.masked); let seen = 0;
    s.x.forEach((x, k) => {
      const q = p._xy(s, k); if (!q) return;
      p._hover(q); if (!p._hov || p._hov.i !== k) return;
      seen++; Y.bus.emit('stats'); frame(); assert(p._hov && p._hov.i === k && !p.tip.hidden, tab + ': the tooltip of point ' + k + ' is lost at a redraw');
    });
    assert(seen > 20, tab + ' ' + seen); p.canvas.events.mouseleave();
  }
});
test('every plot names both axes for screen readers, and a double-click gives the limits of a redraw', () => {
  for (const tab of TABS) {
    show(tab); automatic(true); const v = views(tab);
    for (const p of pair(tab)) {
      assert(/ versus f \/Hz plot\. /.test(p.canvas.attrs['aria-label']), tab + ': ' + p.canvas.attrs['aria-label']);
      p.canvas.events.dblclick(); assert.deepStrictEqual(views(tab), v, tab + ', double-click'); flush(); assert.deepStrictEqual(views(tab), v, tab + ', redraw after it');
    }
  }
});

// Masking and deleting with the real commands (js/ui/commands.js)
(async () => {
  const asked = []; let answer = true;
  Y.ui.confirm = async text => { asked.push(text); return answer; };
  Y.app = { tab: () => Y.plots.current() };
  load('ui/commands');
  circuit('R(RC)'); const a = add('drawn'), b = add('hidden in the legend'), c = add('elsewhere', 1e5);
  const masked = d => [...d.mask].reduce((n, v) => n + v, 0), last = () => said[said.length - 1];
  const rule = n => ' The command acts on every selected dataset, here also on ' + n + ' points of 1 dataset not drawn on the plot.';
  const box = () => { show('zr'); automatic(true); P.zr.view = { x0: 0.9, x1: 2.1, y0: 0, y1: 200 }; P.zr.o.onInteract(); P.zr.auto = false; P.zr.o.onManualView(); flush(); };
  Y.state.selectIds([a.id, b.id, c.id]); flush(); c.stats = { ok: true }; show('zr'); click(P.zr, ...legend(P.zr, b.id)); flush(); box();
  await Y.cmd.inView(false);
  const n = masked(a);
  assert(n > 5 && n < 15 && masked(b) === n && masked(c) === 0, 'the hidden dataset is masked too'); assert.equal(asked.length, 0);
  assert.equal(last(), 'Masked ' + 2 * n + ' points in 2 datasets.' + rule(n));
  assert(c.stats, 'the fit results of a dataset without a point in the view stay'); assert.equal(Y.cmd.why('inView'), 'No unmasked point of the selected datasets in the current view.');
  Y.state.selectIds([a.id, b.id]); flush(); a.mask.fill(0); b.mask.fill(0); Y.bus.emit('data'); flush(); box();
  await Y.cmd.inView(false); assert.equal(last(), 'Masked ' + 2 * n + ' points in 2 datasets.', 'all drawn: nothing to add');
  // left out by "Datasets drawn at most": the question before deleting says it
  Y.state.setSetting('maxPlots', 1); flush(); box(); answer = false; await Y.cmd.inView(true);
  assert.equal(asked.pop(), 'Delete ' + 2 * n + ' points (' + 2 * n + ' of them masked) from 2 datasets?' + rule(n) + ' Unlike masked points, deleted points are removed from the dataset (Undo brings them back).');
  assert.equal(a.f.length + b.f.length, 82); answer = true; await Y.cmd.inView(true); assert.equal(a.f.length + b.f.length, 82 - 2 * n); assert.equal(last(), 'Deleted ' + 2 * n + ' points in 2 datasets.' + rule(n));
  // so does the question asked when every point of a dataset is in the view, which can name a dataset one does not see
  answer = false; automatic(true); const left = b.f.length - masked(b); await Y.cmd.inView(false);
  assert.equal(asked.pop(), 'All ' + 2 * left + ' unmasked points are inside the view.' + rule(left) + ' Zoom on the points to mask first, or continue to mask all of them.');
  assert.equal(masked(a) + masked(b), 0); answer = true; Y.state.setSetting('maxPlots', 60); flush();
  // an outlier, zoomed in the residual plot
  const o = add('outlier again', 1, k => k === 7 ? [6, 0] : [0, 0]); Y.state.selectIds([o.id]); show('zr'); automatic(true);
  const s = P.zrRes.series[0], X = P.zrRes.px(P.zrRes.tx(s.x[7])), V = P.zrRes.py(s.y[7]);
  drag(P.zrRes, X - 40, V - 8, X + 40, V + 25); flush(); assert.equal(Y.cmd.why('inView'), '');
  await Y.cmd.inView(false); assert.equal(last(), 'Masked 1 point in 1 dataset.'); assert(o.mask[7] === 1 && masked(o) === 1);
  checks++; console.log('PASS mask and delete take the plot used last and every selected dataset, and say so for one that is not drawn');
  console.log(checks + ' plot scaling checks passed.');
})().catch(e => { console.error(e); process.exit(1); });
