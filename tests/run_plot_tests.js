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
const elements = new Map(), frames = [], storage = new Map();
const theme = { fontSize: 11, titleSize: 12, ms: 1, ls: 1, font: 'sans-serif', series: ['#00f'], parts: ['#f00'] };
const sb = vm.createContext({ console, setTimeout(fn) { frames.push(fn); return frames.length; }, clearTimeout() {},
  document: { createElement: element, querySelectorAll: () => [], querySelector(s) {
    if (!elements.has(s)) elements.set(s, element());
    return elements.get(s);
  } },
  localStorage: { setItem: (k, v) => storage.set(k, v), getItem: k => storage.get(k) || null },
  window: { addEventListener() {}, devicePixelRatio: 1 },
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
  assert.deepStrictEqual(labels(), ['Autoscale', 'Square', 'Contributions', 'Sensitivity', 'Click labels a point', 'Label frequency…', 'Show or hide series…']);
  option('Contributions').act(); flush();
  assert.equal(S.settings.contrib, true); assert.equal(option('Contributions').checked, true);
  assert.equal(option('Stacked contributions').checked, false);
  option('Stacked contributions').act(); flush(); assert.equal(S.settings.contribStacked, true);
  Y.state.first().notes = [1000]; assert(option('Clear labels'));
  const click = option('Click labels a point'); assert.equal(click.checked, false); click.act(); assert.equal(option('Click labels a point').checked, true);
  show('zi'); assert.deepStrictEqual(labels(), ['Autoscale', 'Contributions', 'Show or hide series…']);
  show('bode'); assert.deepStrictEqual(labels(), ['Autoscale', 'Show or hide series…']);
  Y.state.setSetting('contrib', false); show('nyq'); assert(!option('Stacked contributions'));
});
test('Sensitivity colours the Nyquist model curve by the leading parameter, exponents left out', () => {
  Y.state.setModel(Y.circuit.parse('R(RQ)'));
  const f = Array.from({ length: 9 }, (_, i) => Math.pow(10, i - 2));    // 10 mHz to 1 MHz
  const d = Y.state.addDatasets([{ name: 'wide', f, zr: f.map(() => 1), zi: f.map(() => -1) }])[0];
  Y.state.selectIds([d.id]); Object.assign(d.p, { R1: 10, R2: 1000, Q1: 1e-6, Q1_n: 0.9 }); Y.state.setParam('R1', 10); flush();
  Y.state.setSetting('contrib', true); option('Sensitivity').act(); flush(); show('nyq');
  assert.equal(S.settings.sensitivity, true);
  const fit = P.nyq.series.find(s => s.group === 'fit' && s.mode === 'lines');
  const groups = new Set(fit.colorGroups);
  assert(groups.has('sens0') && groups.has('sens1') && !groups.has('sens3'), [...groups].join());   // R1, R2 lead somewhere; Q1_n never
  assert(!P.nyq.series.some(s => String(s.group).startsWith('part')), 'contributions give way to Sensitivity on the Nyquist plot');
  // low frequency: Z = R1 + R2, R2 leads; high frequency: Z -> R1, R1 leads
  const lo = fit.x.indexOf(Math.max(...fit.x)), hi = fit.x.indexOf(Math.min(...fit.x));
  assert.equal(fit.colorGroups[lo], 'sens1'); assert.equal(fit.colorGroups[hi], 'sens0');
  show('zr'); assert(P.zr.series.some(s => String(s.group).startsWith('part')), 'Zr still shows the contributions');
  Y.state.setSetting('sensitivity', false);
});
test('the parameter row under the mouse draws the model at 0.9 and 1.1 times that parameter and fills between, without rescaling', () => {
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
console.log(checks + ' plot scaling checks passed.');
