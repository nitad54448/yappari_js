/* Run with: node tests/run_plot_tests.js. Real state, circuit and plotting modules with a minimal canvas/DOM. */
'use strict';
const assert = require('assert'), fs = require('fs'), path = require('path'), vm = require('vm');
const ctx = new Proxy({}, {
  get: (t, k) => k in t ? t[k] : k === 'measureText' ? () => ({ width: 10 }) : () => {},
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
    if (!elements.has(s)) {
      elements.set(s, element());
      if (/^#(zr|zi|mod|ph)-(host|res)$/.test(s)) elements.get(s).clientWidth = elements.get(s).clientHeight = 0;   // not on screen yet, see show
    }
    return elements.get(s);
  } },
  localStorage: { setItem: (k, v) => storage.set(k, v), getItem: k => storage.get(k) || null },
  window: { addEventListener(k, fn) { (winListeners[k] = winListeners[k] || []).push(fn); },
            removeEventListener(k, fn) { winListeners[k] = (winListeners[k] || []).filter(g => g !== fn); }, devicePixelRatio: 1 },
  requestAnimationFrame(fn) { frames.push(fn); return frames.length; }
});
function load(f) { vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', f + '.js'), 'utf8'), sb, { filename: f }); }
load('core/namespace'); sb.Y = sb.window.Y;
['core/units', 'core/elements', 'core/circuit', 'core/linalg', 'core/fit', 'core/dataops', 'state', 'history'].forEach(load);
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
Y.ui = { guard: f => f, fault() {}, menu: (anchor, items) => { menuItems = items; }, toast: msg => { said.push(msg); }, log() {} };
Y.cmd = { why: () => '', labelDialog() {}, clearLabels() {} };
function openOptions() { menuItems = null; elements.get('#plot-opts').events.click(); return menuItems; }
function option(label) { return openOptions().find(it => it.label === label); }
function automatic(value) {
  const it = option('Autoscale');
  if (it.checked !== value) it.act();
  flush();
}
// the plots of the 2D views, from top to bottom
const PAIRS = { zr: ['zr', 'zrRes'], zi: ['zi', 'ziRes'], bode: ['mod', 'ph'] };
const TABS = Object.keys(PAIRS), ALL = ['nyq', ...TABS], pair = tab => (PAIRS[tab] || [tab]).map(k => Y.plots._plots[k]);
// As in a browser, only the plots of the view shown have a size, and they are told about it (resize) after the redraw
let hostSize = [600, 400];
function show(tab) {
  ALL.forEach(t => pair(t).forEach(p => { [p.host.clientWidth, p.host.clientHeight] = t === tab ? hostSize : [0, 0]; }));
  Y.plots.show(tab); frame();
  if (ALL.includes(tab)) pair(tab).forEach(p => p.resize());
  flush();
}
let checks = 0;
function test(name, fn) { fn(); checks++; console.log('PASS ' + name); }

Y.plots.init();
Y.state.setSetting('resid', 'abs');                       // the tests below start from residuals in Ω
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
test('labels of points stand beside their dot, and keep clear of each other, of the dots, the legend and the frame', () => {
  const texts = [], W = 6, FS = theme.fontSize; ctx.measureText = t => ({ width: W * String(t).length }); ctx.fillText = (t, x, y) => { if (/^#/.test(t)) texts.push({ t, x, y }); };
  try {
    const p = new Y.Plot2D(null, { width: 600, height: 400 }), line = { x: [0, 100], y: [0, 100], mode: 'lines', color: '#00f', group: 'a', name: 'a long name', legend: true };
    const put = pts => { p.notes = pts.map(([x, y], i) => ({ x, y, text: '#' + i + ': 100 kHz', color: '#00f', group: 'n' })); texts.length = 0; p.draw(); return texts.slice(); };
    p.setSeries([line]); p.setView ? p.setView({ x0: 0, x1: 100, y0: 0, y1: 100 }) : (p.view = { x0: 0, x1: 100, y0: 0, y1: 100 }, p.auto = false);
    const at = (x, y) => [p.px(x), p.py(y)], w = W * '#0: 100 kHz'.length, one = (x, y) => { const [l] = put([[x, y]]), [X, Yp] = at(x, y); return [l.x - X, l.y - Yp].map(v => Math.round(v * 1e6) / 1e6); };
    // alone: right of the dot and above it; at the right edge left of it; at the top edge below it
    assert.deepEqual(one(50, 50), [7, -5]); assert.deepEqual(one(99, 50), [-7 - w, -5]); assert.deepEqual(one(20, 99.9), [7, FS + 6]);
    const boxes = l => l.map(q => [q.x, q.y - FS - 1, q.x + w, q.y]), hit = (a, b) => Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > 0 && Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > 0;
    const clear = (pts, what) => {
      const l = put(pts), bx = boxes(l), b = p.box, dots = pts.map(q => at(...q)).map(([X, Yp]) => [X - 3.2, Yp - 3.2, X + 3.2, Yp + 3.2]); assert.equal(l.length, pts.length, what);
      bx.forEach((q, i) => { assert(q[0] >= b.x0 && q[2] <= b.x1 && q[1] >= b.y0 && q[3] <= b.y1, what + ': in the frame, ' + i); bx.slice(0, i).forEach((r, j) => assert(!hit(q, r), what + ': labels ' + i + ' and ' + j)); dots.forEach((d, j) => assert(j === i || !hit(q, d), what + ': label ' + i + ' on dot ' + j)); });
      assert.deepEqual(put(pts), l, what + ': the same at the next drawing'); return bx;
    };
    clear([[99, 3], [90, 2]], 'two peaks at the right edge'); clear([[50, 50], [51, 50], [52, 50], [53, 51], [54, 50]], 'a row'); clear([[50, 50], [50, 50], [50, 50]], 'the same point in three datasets'); clear([[1, 1], [2, 2], [1, 3]], 'the lower left corner');
    // the legend, in the top left corner as the line ends in the right one: a label that would go under it goes elsewhere
    const g = p._legendPlace(ctx, theme), box = [g.x, g.y, g.x + g.w, g.y + g.h], x = p.ix(g.x + g.w / 2), y = p.iy(g.y + g.h + 8); assert(g.w > 0);
    clear([[x, y]], 'by the legend').forEach(q => assert(!hit(q, box), 'under the legend'));
    // more than there is room for: every label is still drawn, inside the frame
    const many = put(Array.from({ length: 60 }, (_, i) => [50 + i / 100, 50])); assert.equal(many.length, 60); boxes(many).forEach(q => assert(q[0] >= p.box.x0 && q[2] <= p.box.x1 && q[1] >= p.box.y0 && q[3] <= p.box.y1));
    p.hidden.add('n'); assert.equal(put([[50, 50]]).length, 0, 'hidden with its series');
  } finally { delete ctx.measureText; delete ctx.fillText; }
});
test('the views and the 3D view have a plot to save as PNG, the tabs without plots have none', () => {
  assert.deepStrictEqual(['nyq', 'zr', 'zi', 'bode', 'd3', 'model', 'params', 'log', 'about'].filter(t => Y.plots.hasPlot(t)), ['nyq', 'zr', 'zi', 'bode', 'd3']);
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
  for (const zoomed of [false, true]) {                      // limits taken from the points, then a view the user has chosen
    if (zoomed) p.canvas.events.wheel({ clientX: 200, clientY: 100, deltaY: -300, preventDefault() {} });
    const v0 = { ...p.view };
    for (let k = 0; k < 3; k++) { host.clientWidth = 300; p.resize(); host.clientWidth = 600; p.resize(); }
    for (const key of ['x0', 'x1', 'y0', 'y1']) assert(Math.abs(p.view[key] - v0[key]) < 1e-9 * (v0.x1 - v0.x0), key + ' ' + p.view[key] + ' vs ' + v0[key]);
  }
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
test('touch: one finger pans, two zoom around themselves, a tap shows a point or clicks, a double tap autoscales', () => {
  const seen = [], p = new Y.Plot2D(element(), { onPointClick: () => {}, pointClickActive: () => false, onClick: (x, y) => seen.push([x, y]), tooltip: () => 'x', onView: () => seen.push('view') });
  p.setSeries([{ name: 's', group: 's', x: [0, 5, 10], y: [0, 5, 10], hover: true, legend: true, mode: 'markers' }]); flush();
  let stopped = 0; const ev = p.canvas.events, send = (type, pts, more) => ev[type](Object.assign({ type, cancelable: true, targetTouches: pts.map(([x, y]) => ({ clientX: x, clientY: y })), preventDefault() { stopped++; } }, more));
  const at = (x, y) => [p.px(x), p.py(y)], view = () => ({ ...p.view }), near = (a, b, what) => assert(Math.abs(a - b) < 1e-9 * 100, what + ': ' + a + ' / ' + b), all = view();
  const go = (from, to) => { send('touchstart', from); send('touchmove', from.map((q, k) => [(q[0] + to[k][0]) / 2, (q[1] + to[k][1]) / 2])); send('touchmove', to); send('touchend', []); flush(); };
  // one finger: what was under it stays under it
  let a = at(4, 4), b = [a[0] + 60, a[1] - 40]; go([a], [b]); near(p.ix(b[0]), 4, 'x'); near(p.iy(b[1]), 4, 'y'); near(p.view.x1 - p.view.x0, all.x1 - all.x0, 'the scale stays'); assert(!p.auto); assert.deepStrictEqual(seen, ['view']); assert(stopped >= 4);
  // two fingers on a slant: both axes by the same factor; side by side only x, one above the other only y
  let c = [at(4, 4), at(6, 6)], m = view(); go(c, [[c[0][0] - 20, c[0][1] + 20], [c[1][0] + 20, c[1][1] - 20]]);
  const kx = (p.view.x1 - p.view.x0) / (m.x1 - m.x0), ky = (p.view.y1 - p.view.y0) / (m.y1 - m.y0); near(kx, ky, 'the same factor'); assert(kx < 1); near(p.ix((c[0][0] + c[1][0]) / 2), 5, 'the middle');
  m = view(); c = [[200, 200], [260, 200]]; go(c, [[170, 200], [290, 200]]); near((p.view.x1 - p.view.x0) / (m.x1 - m.x0), .5, 'x'); near(p.view.y0, m.y0, 'y stays');
  m = view(); c = [[200, 150], [200, 210]]; go(c, [[200, 120], [200, 240]]); near((p.view.y1 - p.view.y0) / (m.y1 - m.y0), .5, 'y'); near(p.view.x0, m.x0, 'x stays');
  // a double tap shows everything again; a tap beside a point its tooltip, on nothing none, on the legend hides the series
  const tap = (q, off) => { send('touchstart', [q]); send('touchmove', [[q[0] + 3, q[1] + 2]]); send('touchend', []); flush(); };
  tap([200, 200]); tap([204, 201]); assert(p.auto); near(p.view.x0, all.x0, 'autoscaled'); assert.equal(seen.filter(s => s !== 'view').length, 1, 'the first tap clicked, the second did not');
  a = at(5, 5); tap([a[0] + 14, a[1] + 12]); assert(!p.tip.hidden && p._hov.i === 1); tap([a[0] + 80, a[1] + 60]); assert(p.tip.hidden && !p._hov);
  const h = p.legendHits[0]; tap([(h.x0 + h.x1) / 2, (h.y0 + h.y1) / 2]); assert(p.hidden.has('s')); tap([(h.x0 + h.x1) / 2, (h.y0 + h.y1) / 2]); assert(!p.hidden.has('s'), 'shown again, not taken for a double tap');
  // a page that scrolls: one finger scrolls it while the plot shows everything, and two zoom the plot
  const root = sb.document.documentElement, high = sb.window.innerHeight; sb.document.documentElement = { scrollHeight: 2000 }; sb.window.innerHeight = 800;
  p.autoscale(true); m = view(); stopped = 0; send('touchstart', [[200, 200]]); send('touchmove', [[200, 150]]); send('touchmove', [[200, 100]]); assert.equal(stopped, 0); assert.deepStrictEqual(view(), m); send('touchcancel', []);
  go([[200, 200], [260, 260]], [[180, 180], [280, 280]]); assert(!p.auto && stopped > 0); m = view(); go([[200, 200]], [[240, 200]]); assert(p.view.x0 < m.x0, 'zoomed: one finger pans');
  sb.document.documentElement = root; sb.window.innerHeight = high; p.destroy();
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
test('Zr and Zi: axes in Ω, measured σ as error bars, contributions that add up', () => {
  const R = 1e4, C = 1e-9, f = Array.from({ length: 121 }, (_, i) => Math.pow(10, 2 + i / 20)), w = f.map(v => 2 * Math.PI * v);
  const zr = w.map(v => R / (1 + (v * R * C) ** 2)), zi = w.map(v => -v * R * R * C / (1 + (v * R * C) ** 2));
  Y.state.setModel(Y.circuit.parse('R(RC)'));
  const d = Y.state.addDatasets([{ name: 'rc', f, zr, zi, sr: f.map(() => 2), si: f.map(() => 3) }])[0];
  Y.state.selectIds([d.id]); Object.assign(d.p, { R1: 50, R2: R, C1: C }); Y.state.setSetting('contrib', true); choose('data');
  const data = p => p.series.find(s => s.scaleRole === 'data');
  for (const [tab, p, res, sigma, title] of [['zr', P.zr, P.zrRes, 2, 'Zr /Ω'], ['zi', P.zi, P.ziRes, 3, 'Zi /Ω']]) {
    show(tab); assert.equal(p.o.ylabel, title); assert.equal(res.o.ylabel, title.replace(' /', ' − calc /')); assert.equal(data(p).ey[0], sigma);
    const parts = p.series.filter(s => String(s.group).startsWith('part')), fit = p.series.find(s => s.group === 'fit');
    assert.equal(parts.length, 2);
    fit.y.forEach((v, k) => assert(Math.abs(parts[0].y[k] + parts[1].y[k] - v) <= 1e-9 * Math.abs(v), 'the parts add up to the fit'));
    assert(option('Contributions') && !option('Stacked contributions'));
  }
  Y.state.setSetting('contrib', false);
});
test('the |Z|, θ view keeps a zoom or pan through redraws, frames new data when Autoscale is off; masked points place both plots', () => {
  const f = [1, 10, 100, 1e3, 1e4], zr = [5, 4, 3, 2, 1], zi = [-1, -1, -1, 1, 1];
  const close = (a, b, what) => assert(Math.abs(a - b) < 1e-9, what + ': ' + a + ' for ' + b);
  const lined = what => { close(P.mod.view.x0, P.ph.view.x0, what); close(P.mod.view.x1, P.ph.view.x1, what); };
  Y.state.setModel(null);
  const d = Y.state.addDatasets([{ name: 'part inductive', f, zr, zi }])[0];
  Y.state.selectIds([d.id]); choose('data'); show('bode');
  const press = (p, key) => p.canvas.events.keydown({ key, preventDefault() {} });
  const wheel = p => p.canvas.events.wheel({ clientX: 300, clientY: 200, deltaY: -100, preventDefault() {} });
  for (const p of [P.ph, P.mod]) for (const [what, act] of [['x key', () => press(p, 'x')], ['pan key', () => press(p, 'ArrowRight')], ['wheel', () => wheel(p)]]) {
    automatic(true); lined('automatic'); const full = { ...p.view };
    act(); const want = { ...p.view };                       // as the action left it, before the redraw of the next frame
    assert(Math.abs(want.x0 - full.x0) > 0.01, what + ' moves the x axis');
    flush(); close(p.view.x0, want.x0, what); close(p.view.x1, want.x1, what); lined(what);
    act(); const more = { ...p.view }; Y.plots.refresh(false); flush();   // a redraw (parameter edit, fit) right after a later one
    close(p.view.x0, more.x0, what + ', again'); close(p.view.x1, more.x1, what + ', again'); lined(what + ', again');
  }
  // Autoscale off and nothing drawn before: both plots start with the range of all points
  automatic(false); Y.state.selectIds([]); flush(); Y.state.selectIds([d.id]); flush();
  assert.equal(S.settings.plotAuto, false); lined('first view'); assert(P.mod.view.x1 > 4 && P.mod.view.x0 < 0, 'first view spans all points');
  // every point masked, no circuit: the masked points place both plots
  automatic(true); d.mask.fill(1); Y.bus.emit('data'); flush();
  lined('all masked'); assert(P.mod.view.x1 > 4 && P.mod.view.x0 < 0, 'the view spans the masked points');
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
const views = tab => pair(tab).map(p => ({ ...p.view })), label = p => p.canvas.attrs['aria-label'];
const equal = (a, b, what) => assert(Math.abs(a - b) < 1e-9 * Math.max(1, Math.abs(b)), what + ': ' + a + ' for ' + b);
// the plots of a view have these limits (up to round-off: the Nyquist plot computes its own again when it is shown)
const limitsAre = (tab, want, what) => views(tab).forEach((v, i) => ['x0', 'x1', 'y0', 'y1'].forEach(k => {
  assert(Math.abs(v[k] - want[i][k]) <= 1e-9 * (want[i][k[0] + '1'] - want[i][k[0] + '0']), tab + ', plot ' + i + ', ' + k + ', ' + what + ': ' + v[k] + ' for ' + want[i][k]);
}));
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
// the y limits of a plot of residuals are those of its points in the frequency range shown
const fitted = (p, what) => {
  const s = p.series[0], y = Array.from(s.y).filter((v, k) => p.tx(s.x[k]) >= p.view.x0 && p.tx(s.x[k]) <= p.view.x1), lo = Math.min(...y), hi = Math.max(...y);
  assert(y.length > 10, what); equal(p.view.y0, lo - 0.04 * (hi - lo), what); equal(p.view.y1, hi + 0.04 * (hi - lo), what);
};
// Zooms on every plot of the view tab, then turns Autoscale on for a moment in the view other (a double-click, then a
// zoom), with a change while it is on, and comes back. Returns the limits zoomed to.
const away = (tab, other, change = () => {}) => {
  show(tab); automatic(true); pair(tab).forEach(p => wheel(p)); flush(); const held = views(tab), p = pair(other)[0];
  show(other); p.canvas.events.dblclick(); flush(); assert.equal(S.settings.plotAuto, true);
  change(); flush(); wheel(p); flush(); assert.equal(S.settings.plotAuto, false); show(tab);
  return held;
};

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
    flush(); lined(tab, want, 'zoom on the empty residual plot'); assert.equal(S.settings.plotAuto, false); assert.deepStrictEqual({ ...low.view }, want);
    for (const unit of ['rel', 'abs']) { Y.state.setSetting('resid', unit); flush(); assert.deepStrictEqual({ ...low.view }, want, 'empty residual plot, ' + unit); }
  }
});
test('a corrected unit of Z changes the numbers in Ω, not the titles, and the frame follows them, also after a zoom', () => {
  const d = Y.state.addDatasets([{ name: 'arc', f: F, zr: F.map((v, k) => 100 - k), zi: F.map((v, k) => -1 - k), sr: F.map(() => 2), si: F.map(() => 3) }])[0], top = d.zr[0];
  Y.state.selectIds([d.id]); flush();
  for (const [unit, o, r] of [['kOhm.cm2', { A: 0.5 }, 2000], ['Ohm', {}, 1]]) for (const tab of ['nyq', 'zi']) {
    show(tab); automatic(true); wheel(pair(tab)[0]); flush(); const old = views(tab), was = d.zr[0];
    Y.state.correctReadUnit(d, Y.units.parse(unit), o); Y.plots.reframe(); Y.bus.emit('data'); flush();
    equal(d.zr[0] / top, r, unit); equal(d.sr[0], 2 * r, unit); assert.equal(pair(tab)[0].o.ylabel, tab === 'nyq' ? '−Zi /Ω' : 'Zi /Ω');
    if (d.zr[0] !== was) { assert.notDeepStrictEqual(views(tab), old); inFrame(tab, unit); }
  }
  const s = P.zi.series.find(q => q.ds && !q.masked), t = P.zi.o.tooltip(s, 5);
  assert(/<br>Zr = 95 Ω, Zi = -6 Ω<br>\|Z\| = [\d.]+ Ω, θ = /.test(t), t); automatic(true); Y.state.removeDatasets([d.id]);
});
test('a plot without points neither widens the frequency range of its view nor undoes a zoom', () => {
  const [d] = Y.state.addDatasets([{ name: 'inductive, 100 kHz to 10 GHz', f: F.map(f => 1e6 * f), zr: F.map(() => 5), zi: F.map((f, k) => 1 + k) }]);
  Y.state.selectIds([d.id]); flush();
  for (const [tab, i] of [['zr', 0], ['zi', 0]]) {                // the plot that has points
    show(tab); automatic(true); const p = pair(tab)[i]; assert.deepStrictEqual(pair(tab).map(q => q.hasPoints()), [i === 0, i === 1]);
    lined(tab, { x0: 5 - 0.2, x1: 10 + 0.2 }, 'automatic');
    wheel(p); const want = { ...p.view }; flush(); lined(tab, want, 'zoomed'); Y.bus.emit('stats'); flush(); lined(tab, want, 'zoomed, and a redraw');
  }
});
// a project as Save project writes it: default limits, start values, nothing masked, and what a test gives for its datasets and for the rest
function project(cdc, list, more) {
  const params = Y.circuit.compile(Y.circuit.parse(cdc)).params, each = fn => Object.fromEntries(params.map(p => [p.name, fn(Y.paramDefault(p.kind, p.pi))]));
  return { format: 'yappari-js-project', version: 4, units: { f: 'Hz', Z: 'Ohm' }, settings: {}, elements: {}, model: { cdc, limits: each(d => ({ min: d.min, max: d.max })), shared: each(() => true) },
           datasets: list.map(d => ({ read: null, mask: Array.from(d.f, () => 0), sr: null, si: null, p: each(v => v.def), fit: each(v => v.fit), stats: null, ...d })), ...more };
}
test('a view opens on the data selected: Autoscale turned off in another view, project opened and undone', () => {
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
  // a zoom just before a redraw that would take new limits is kept (during a fit, the residuals change)
  show('zr'); for (const p of pair('zr')) {
    automatic(true); const old = P.zrRes.view.y1; Y.state.setParam('R1', 1e8); wheel(p); const kept = views('zr'); flush(); assert.deepStrictEqual(views('zr'), kept);
    automatic(true); assert(Math.abs(P.zrRes.view.y1 - old) > 1e6, 'other residuals'); Y.state.setParam('R1', 1e6); flush();
  }
  // every dataset replaced while Autoscale is off, and back
  const c = add('tiny', 1e-4), doc = project('R(RC)', [{ name: 'from a file', f: F, zr: Array.from(c.zr), zi: Array.from(c.zi), p: { ...c.p } }], { settings: { plotAuto: false } });
  Y.state.removeDatasets([c.id]); Y.state.selectIds([b.id]); flush(); automatic(false); TABS.forEach(show);
  Y.history.take('open project', { settings: true }); Y.state.loadProject(doc); flush();
  assert.equal(S.settings.plotAuto, false); assert.equal(Y.state.first().name, 'from a file');
  for (const tab of TABS) { show(tab); inFrame(tab, 'project opened'); }
  Y.history.undo(); flush(); assert.equal(Y.state.first().name, 'large');
  for (const tab of TABS) { show(tab); inFrame(tab, 'project undone'); }
});
test('Undo and Restore bring back the datasets, the selection and the dataset shown together: no event finds the ids of datasets that are gone', () => {
  const file = add('p');
  const names = () => Y.state.selected().map(d => d.name).join(); let steps = null;
  for (const ev of ['settings', 'elements', 'model', 'datasets', 'selection', 'data', 'params', 'stats']) Y.bus.on(ev, () => {
    if (steps) steps.push({ ev, gone: [...S.sel].filter(id => !Y.state.byId(id)).length, sel: names(), shown: (Y.state.first() || {}).name || '', r1: (S.model.limits.R1 || {}).max });
  });
  for (const code of ['R(RC)', 'R(RQ)']) for (const [before, shown] of [[[], ''], [['a'], 'a'], [['a', 'c'], 'a'], [['a', 'c'], 'c']]) for (const then of [0, 1, 4]) for (const how of ['undo', 'restore']) {
    const what = how + ', ' + before.length + ' selected before a project with ' + code + ' was opened (' + (shown || 'none') + ' shown), ' + then + ' when it was undone';
    const doc = project(code, [1, 2, 3, 4].map(n => ({ name: 'p' + n, f: F, zr: [...file.zr], zi: [...file.zi] })));      // the same circuit, with other limits, or another one
    Y.state.clearAll(); circuit('R(RC)'); ['c', 'b', 'a'].forEach(n => add(n)); Y.state.setLimit('R1', 'max', 20);
    Y.state.selectIds(S.datasets.filter(d => before.includes(d.name)).map(d => d.id)); assert.equal(names(), before.join());
    if (shown === 'c') Y.state.setFocus(S.datasets[2].id);                       // → in Parameters
    const start = S.anchor = S.datasets[1].id;                                   // the row clicked last, not the first one selected
    const id = Y.history.take('opening a project', { settings: true }); Y.state.loadProject(doc); Y.state.selectIds(S.datasets.slice(0, then).map(d => d.id));
    steps = []; if (how === 'undo') Y.history.undo(); else Y.history.restore(id); const seen = steps; steps = null;
    assert.equal(seen.filter(s => s.gone).map(s => s.ev).join(), '', what);
    // from the event that tells of the circuit on, everything is as it was, for every listener
    const back = seen.slice(seen.findIndex(s => s.ev === 'model')); assert(['model', 'datasets', 'selection', 'data', 'params', 'stats'].every(ev => back.some(s => s.ev === ev)), what);
    for (const s of back) assert.deepStrictEqual([s.sel, s.shown, s.r1], [before.join(), shown, 20], what + ', at ' + s.ev);
    assert.equal(S.anchor, start, what + ': where Shift+click starts');
  }
  flush();
});
test('Restore also brings back the settings and the start values that later actions replaced, as repeated Undo does', () => {
  const now = () => [S.settings.method, S.settings.phase, 'R ' + Y.paramDefault('R', 0).def, S.model.cdc, S.datasets.map(d => d.name).join('+')].join(', ');
  const p = add('p'), doc = project('R(RQ)', [{ name: 'p', f: F, zr: [...p.zr], zi: [...p.zi] }], { settings: { method: 'NM', phase: 'rad' }, elements: { R: [{ def: 5 }] } });
  const own = { settings: JSON.stringify(S.settings), elements: Y.elementOverrides }, was = [], ids = [];
  Y.state.clearAll(); circuit('R(RC)'); add('a'); Y.state.setSetting('method', 'LMB');
  for (const [label, opts, act] of [['noise', {}, () => add('n')], ['start values of R', { elements: true }, () => { Y.elementOverrides = { R: [{ def: 150 }] }; }],
    ['opening a project', { settings: true }, () => Y.state.loadProject(doc)], ['smooth', {}, () => add('s')], ['reset settings', { settings: true }, () => Y.state.resetSettings()], ['average', {}, () => add('m')]]) {
    was.push(now()); ids.push(Y.history.take(label, opts)); act();
  }
  const last = now(); assert.deepStrictEqual([...was, last], ['LMB, deg, R 100, R1(R2C1), a', 'LMB, deg, R 100, R1(R2C1), n+a', 'LMB, deg, R 150, R1(R2C1), n+a', 'NM, rad, R 5, R1(R2Q1), p',
    'NM, rad, R 5, R1(R2Q1), s+p', 'TRDL, deg, R 5, R1(R2Q1), s+p', 'TRDL, deg, R 5, R1(R2Q1), m+s+p']);
  was.forEach((want, k) => { Y.history.restore(ids[k]); assert.equal(now(), want, 'restore before action ' + k); Y.history.undo(); assert.equal(now(), last, 'that restore undone'); });
  const seven = [0, 3, 5, 2, 1, 4, 0]; seven.forEach(k => { Y.history.restore(ids[k]); assert.equal(now(), was[k], 'restore after restore, before action ' + k); });
  for (const k of [4, 1, 2, 5, 3, 0]) { Y.history.undo(); assert.equal(now(), was[k], 'and back, to before action ' + k); }
  Y.history.undo(); assert.equal(now(), last); for (const k of [5, 4, 3, 2, 1, 0]) { Y.history.undo(); assert.equal(now(), was[k], 'undo of action ' + k); }
  // a setting changed by hand has no restore point: the settings come back as the later action found them, with repeated Undo too
  const noise = Y.history.take('noise', {}), units = []; add('n'); Y.state.setSetting('phase', 'rad'); Y.history.take('reset settings', { settings: true }); Y.state.resetSettings();
  for (const act of [() => {}, () => Y.history.restore(noise), () => Y.history.undo(), () => Y.history.undo(), () => Y.history.undo()]) { act(); units.push(S.settings.phase + ' ' + S.datasets.length); }
  assert.deepStrictEqual(units, ['deg 2', 'rad 1', 'deg 2', 'rad 2', 'rad 1'], 'reset, Restore on the line of the noise, and three times Undo');
  Y.elementOverrides = own.elements; Y.state.replaceSettings(JSON.parse(own.settings)); flush();
});
test('Restore works on the oldest restore point kept, which the point of that restore pushes out', () => {
  circuit('R(RC)'); const d = add('old'), own = Y.ui.logEntries, back = Y.ui.logRestore; let lines = 'now', put = null;
  Y.ui.logEntries = () => [lines]; Y.ui.logRestore = l => { put = l; };
  try {
    const ids = []; for (let k = 0; k < 230; k++) { ids.push(Y.history.take('step ' + k, k === 100 ? { project: true, settings: true } : {})); Y.state.setParam('R1', 1 + k, [d]); }
    const n = Y.history.count(), oldest = ids[230 - n]; assert(n < 230);
    lines = 'later'; Y.history.restore(oldest); assert.equal(Y.state.byId(d.id).p.R1, 230 - n); assert.deepEqual(put, ['now'], 'with the lines of the Log that a later project replaced');
    assert.equal(Y.history.count(), n); Y.history.undo(); assert.equal(Y.state.byId(d.id).p.R1, 230); assert.deepEqual(put, ['later']);
    while (Y.history.count()) Y.history.undo();           // room for the restore points that later tests count
  } finally { Y.ui.logEntries = own; Y.ui.logRestore = back; }
  flush();
});
test('with Autoscale off, another unit converts the limits of θ and fits those of the residuals again', () => {
  circuit('R(RC)'); const d = add('units'); Y.state.selectIds([d.id]); flush();
  show('bode'); automatic(true); press(P.ph, 'y'); press(P.ph, 'ArrowUp'); flush();
  const deg = { ...P.ph.view }, mod = { ...P.mod.view }, q = Math.PI / 180;
  const theta = (c, what) => {
    equal(P.ph.view.y0, deg.y0 * c, what); equal(P.ph.view.y1, deg.y1 * c, what); lined('bode', deg, what); assert.deepStrictEqual({ ...P.mod.view }, mod);
    // masking takes the rectangle of θ, zoomed last with the keys, in degrees whatever the unit of the plot
    const { kind, v } = Y.plots.viewFor('bode'); assert.equal(kind, 'phase', what);
    equal(v.x0, 10 ** deg.x0, what); equal(v.x1, 10 ** deg.x1, what); equal(v.y0, deg.y0, what); equal(v.y1, deg.y1, what);
  };
  Y.state.setSetting('phase', 'rad'); flush(); theta(q, 'radians'); assert.equal(P.ph.o.ylabel, 'θ /rad');
  Y.state.setSetting('phase', 'deg'); flush(); theta(1, 'degrees'); assert.equal(P.ph.o.ylabel, 'θ /°');
  show('nyq'); Y.state.setSetting('phase', 'rad'); flush(); show('bode'); theta(q, 'changed while another view was shown'); Y.state.setSetting('phase', 'deg'); flush();
  for (const tab of ['zr', 'zi']) for (const hide of [false, true]) {          // hide: every curve hidden while the unit changes
    const [up, low] = pair(tab); show(tab); automatic(true); wheel(up); flush(); const held = { ...up.view };
    const toggle = () => { if (hide) [d.id, 'fit'].forEach(g => click(up, ...legend(up, g))); flush(); };
    for (const unit of ['rel', 'abs']) {
      toggle(); assert.equal(low.hasPoints(), !hide); Y.state.setSetting('resid', unit); flush(); toggle(); assert(low.hasPoints());
      const calc = Y.state.calcFor(d), at = k => tab === 'zr' ? d.zr[k] - calc.re[k] : d.zi[k] - calc.im[k], what = tab + ' residuals, ' + unit + (hide ? ', hidden' : '');
      low.series[0].y.forEach((v, k) => equal(v, unit === 'rel' ? 100 * at(k) / Math.hypot(d.zr[k], d.zi[k]) : at(k), what));
      assert.equal(low.o.ylabel, (tab === 'zr' ? 'Zr' : 'Zi') + ' − calc /' + (unit === 'rel' ? '%|Z|' : 'Ω'));
      fitted(low, what); lined(tab, held, what); assert.deepStrictEqual({ ...up.view }, held, what);
    }
  }
  // zoomed between two points: the residuals get the limits of all their points, in the new unit
  show('zr'); automatic(true); const all = { ...P.zrRes.view }; P.zr.view = { x0: 1.02, x1: 1.1, y0: 0, y1: 100 }; P.zr.o.onManualView(); flush();
  Y.state.setSetting('resid', 'rel'); flush(); const rel = { ...P.zrRes.view }; Y.state.setSetting('resid', 'abs'); flush();
  for (const [v, y] of [[P.zrRes.view, all], [rel, null]]) { equal(v.x0, 1.02, 'between two points'); if (y) { equal(v.y0, y.y0, 'between two points'); equal(v.y1, y.y1, 'between two points'); } else assert(Math.abs(v.y1 / all.y1 - 1) > 0.1); }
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
    assert(label(p).includes(p === plots[0] ? ' plot. Select one or more datasets. ' : ' plot. No data. '), label(p));
  }
  show('nyq'); for (const act of [() => wheel(P.nyq), () => press(P.nyq, 'x'), () => drag(P.nyq, 150, 100, 300, 250)]) { act(); assert.equal(P.nyq.view, P.nyq._limView, 'limits that are fitted to a frame of another size'); }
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
    click(low, 200, 200); flush(); assert.equal(taken(tab)[0], tab + (unit === 'rel' ? 'Rel' : 'Res'), 'a click counts'); click(up, 200, 200); flush(); assert.equal(taken(tab)[0], tab, 'a click counts');
    wheel(low, 1); circuit(null); assert.equal(taken(tab)[0], tab, 'no residuals without a circuit'); circuit('R(RC)');
  }
  Y.state.setSetting('resid', 'abs'); flush();
  {
    const tab = 'bode', [up, low] = pair(tab), kinds = ['mod', 'phase'];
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
test('the list of the 3D view follows the setting, and an empty view says why', () => {
  const list = elements.get('#view3d'); list.value = 'zr'; list.events.change(); flush(); assert.equal(S.settings.view3d, 'zr');
  Y.state.resetSettings(); flush(); assert.equal(S.settings.view3d, 'nyq'); assert.equal(list.value, 'nyq');
  const d = Y.state.first(), label = (p = P.d3) => p.canvas.attrs['aria-label'];
  show('d3'); assert(/, 41 points, /.test(label()), label()); d.mask.fill(1, 1); Y.bus.emit('data'); flush(); assert(/, 1 point, /.test(label()), label());
  d.mask.fill(1); Y.bus.emit('data'); flush(); assert(/no unmasked points\. Unmask them in the Data menu\./.test(label()), label());
  d.mask.fill(0); Y.bus.emit('data'); flush(); Y.state.selectIds([]); flush(); assert(/Select datasets/.test(label()), label());
  const none = add('emptied'); Y.dataops.removePoints(none, none.f.map(() => 1)); assert.equal(none.f.length, 0);
  Y.state.selectIds([none.id]); flush(); assert(/The selected datasets have no points\. Select other datasets\./.test(label()), label());
  circuit('R(RC)'); for (const tab of ALL) { show(tab); const t = pair(tab)[0].canvas.attrs['aria-label']; assert(/ plot\. The selected datasets have no points\. Select other datasets\. /.test(t), t); }
  said.length = 0; press(pair('bode')[0], 'l'); assert.deepStrictEqual(said, ['The selected datasets have no points. Select other datasets.'], 'no series to list');
  // a dataset with points that "Datasets drawn at most" leaves out
  const left = 'The datasets drawn have no points to show. Raise “Datasets drawn at most” (Settings tab, Plots), or select other datasets.';
  Y.state.selectIds([none.id, d.id]); Y.state.setSetting('maxPlots', 1); flush(); assert.deepStrictEqual([...Y.plots.plotted()].map(q => q.name), ['emptied']);
  show('nyq'); assert(label(P.nyq).includes(' plot. ' + left + ' '), label(P.nyq)); show('d3'); assert(label().includes(' plot. ' + left + ' '), label());
  // to raise it would not help when the one left out has nothing to show either: masked points, which 3D does not draw, or none
  d.mask.fill(1); Y.bus.emit('data'); flush(); assert(/ plot\. The selected datasets have no unmasked points\. Unmask them in the Data menu\. /.test(label()), label());
  show('nyq'); assert(label(P.nyq).includes(' plot. ' + left + ' '), label(P.nyq)); d.mask.fill(0);
  const two = add('emptied, too'); Y.dataops.removePoints(two, two.f.map(() => 1)); Y.state.selectIds([none.id, two.id]); flush(); assert.equal(Y.plots.plotted().length, 1);
  for (const [tab, p] of [['nyq', P.nyq], ['d3', P.d3]]) { show(tab); assert(/ plot\. The selected datasets have no points\. Select other datasets\. /.test(label(p)), label(p)); }
  Y.state.selectIds([none.id, d.id]); Y.state.setSetting('maxPlots', 60); flush(); assert(/, 41 points, /.test(label()), label()); Y.state.removeDatasets([none.id, two.id]);
});
test('the text of an empty plot is wrapped to a narrow plot, also in the 3D view', () => {
  const texts = []; ctx.measureText = t => ({ width: 7 * t.length }); ctx.fillText = (t, x, y) => texts.push([t, x, y]); Y.state.selectIds([]); flush();
  for (const [tab, p, text, edges] of [['nyq', P.nyq, 'Select one or more datasets.', q => q.box], ['d3', P.d3, 'Select datasets to see them in 3D.', q => ({ x0: 0, x1: q.W, y0: 0, y1: q.H })]]) {
    show(tab); const size = [p.host.clientWidth, p.host.clientHeight];
    for (const [w, one] of [[600, true], [180, false]]) {
      p.host.clientWidth = w; texts.length = 0; p.resize(); const all = texts.map(t => t[0]).join(' '); assert(all.includes(text), tab + ' ' + all);      // whole, in its order
      const b = edges(p), lines = texts.filter(t => /[a-z]{3}/i.test(t[0]) && text.includes(t[0])); assert.equal(lines.length === 1, one, tab + ' ' + w + ': ' + all);
      lines.forEach(([t, x]) => assert(x - 3.5 * t.length > b.x0 && x + 3.5 * t.length < b.x1, tab + ' ' + w + ': ' + t));
      equal(lines.reduce((s, t) => s + t[2], 0) / lines.length, (b.y0 + b.y1) / 2, tab + ' ' + w + ', the middle'); lines.slice(1).forEach((t, i) => assert(t[2] - lines[i][2] > 10, 'one below the other'));
    }
    [p.host.clientWidth, p.host.clientHeight] = size; p.resize();
  }
  delete ctx.measureText; delete ctx.fillText;
});
test('markers that are not squares are drawn in paths of at most 200, each point once', () => {
  // one path with all points of a long spectrum took many times longer, and closed the browser tab for the longest ones
  const a = add('long'); Y.state.selectIds([a.id]); show('nyq');
  for (const shape of [1, 2, 3, 4]) for (const [n, paths] of [[0, [0]], [1, [1]], [200, [200]], [201, [200, 1]], [450, [200, 200, 50]]]) {
    const got = []; let open = 0;
    const c = { beginPath() { open = 0; }, moveTo() { open++; }, lineTo() {}, arc() {}, closePath() {}, fill() { got.push(open); } };
    const at = Array.from({ length: n + 1 }, (_, i) => i ? 50 + i / 10 : NaN);        // the first point has no place in the plot
    P.nyq._marks(c, { x: at, y: at }, shape, 3, 'fill'); assert.deepStrictEqual(got, paths, 'shape ' + shape + ', ' + n + ' points');
  }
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
  for (const tab of TABS) {                                                   // on both plots of a view
    const off = () => pair(tab).map(p => p.hidden.size), up = pair(tab)[0]; Y.state.selectIds([a.id]); flush(); show(tab);
    click(up, ...legend(up, 'fit')); flush(); assert.deepStrictEqual(off(), [1, 1], tab); Y.state.selectIds([b.id]); flush(); assert.deepStrictEqual(off(), [0, 0], tab);
  }
});
test('a view left with Autoscale on, and not zoomed, takes the limits of what it shows then, also when Autoscale is off by then', () => {
  circuit('R(RC)'); const a = add('first'), b = add('second', 1e5); choose('data');
  // the view tab is left as Autoscale drew it, a zoom in the view other turns Autoscale off, and only then something changes
  const later = (tab, other, what, change) => {
    show(tab); automatic(true); const old = views(tab); show(other); wheel(pair(other)[0]); flush(); assert.equal(S.settings.plotAuto, false); change(); flush();
    show(tab); assert.equal(S.settings.plotAuto, false); const v = views(tab); assert.notDeepStrictEqual(v, old, tab + ', ' + what); automatic(true); limitsAre(tab, v, what);
  };
  for (const tab of ALL) for (const other of ALL) if (other !== tab) {
    Y.state.selectIds([a.id]); flush(); later(tab, other, 'other data, chosen in ' + other, () => Y.state.selectIds([b.id])); inFrame(tab, 'other data, chosen in ' + other);
  }
  for (const tab of ['zr', 'zi']) { Y.state.selectIds([a.id]); flush(); later(tab, 'nyq', 'another model', () => Y.state.setParam('R2', 200)); Y.state.setParam('R2', 100); }
  // a scale source chosen in the view, held until then
  circuit('R(RC)'); Y.state.selectIds([b.id]); Y.state.setParam('R2', 1e9); flush();
  for (const tab of ALL) {
    choose('data'); show(tab); automatic(true); automatic(false); const old = views(tab); choose('both'); limitsAre(tab, old, 'another scale source, held');
    show(tab === 'zr' ? 'nyq' : 'zr'); automatic(true); automatic(false); show(tab); const v = views(tab); assert.notDeepStrictEqual(v, old, tab); automatic(true); limitsAre(tab, v, 'another scale source');
  }
  choose('data');
});
test('a zoom outlasts Autoscale turned on and off again in another view, unless the view has other data by then', () => {
  circuit('R(RC)'); const a = add('zoomed on'), b = add('large', 1e5), c = add('zoomed on, again'); Y.state.selectIds([a.id]); flush(); choose('data');
  const data = () => Y.bus.emit('data'), whole = { ...a }, back = () => { Object.assign(a, whole); a.mask.fill(0); Y.state.invalidate(a); data(); flush(); };
  const cut = (i, j) => () => { Y.dataops.removePoints(a, F.map((f, k) => k >= i && k < j ? 1 : 0)); Y.state.invalidate(a); data(); };
  const far = () => { a.zr = Float64Array.from(a.zr); a.zi = Float64Array.from(a.zi); a.zr[0] = 1e9; a.zi[0] = -1e-3; Y.state.invalidate(a); data(); };      // one point beyond all others
  for (const tab of ALL) for (const other of ALL) if (other !== tab) {
    const held = away(tab, other); limitsAre(tab, held, 'a double-click and a zoom in ' + other);
    show(other); automatic(true); automatic(false); show(tab); limitsAre(tab, held, 'Autoscale ticked and unticked in ' + other);
    Y.state.selectIds([b.id]); flush(); limitsAre(tab, held, 'other data later on'); Y.state.selectIds([a.id]); flush();
  }
  const next = tab => tab === 'zr' ? 'nyq' : 'zr', nothing = {               // these leave the data as they are
    'a name': () => Y.state.rename(a.id, 'renamed'), theme: () => Y.bus.emit('theme'), 'the legend': () => { Y.state.setSetting('legendMax', 5); flush(); Y.state.setSetting('legendMax', 24); },
    'another dataset, and back': () => { Y.state.selectIds([b.id]); flush(); Y.state.selectIds([a.id]); }, 'another scale source': () => choose('both'),
    'the first points masked': () => { a.mask.fill(1, 0, 8); data(); }, 'every point masked': () => { a.mask.fill(1); data(); } };
  for (const tab of ALL) for (const [what, change] of Object.entries(nothing)) { limitsAre(tab, away(tab, next(tab), change), what); back(); choose('data'); }
  Y.state.selectIds([a.id, b.id]); for (const tab of ALL) limitsAre(tab, away(tab, next(tab), () => { const [x, y] = S.datasets.filter(d => d === a || d === b); Y.state.move(y.id, x.id); }), 'the order');
  // other data: the limits are those Autoscale gives
  const taken = (tab, what, change) => { const held = away(tab, next(tab), change), v = views(tab); assert.notDeepStrictEqual(v, held, tab + ', ' + what); automatic(true); limitsAre(tab, v, what); back(); };
  // a curve hidden in the legend counts as before, also when it is shown again meanwhile
  for (const tab of ALL) for (const shown of [false, true]) {
    show(tab); automatic(true); pair(tab).forEach(p => wheel(p)); flush(); const was = views(tab), up = pair(tab)[0]; click(up, ...legend(up, b.id)); assert(up.hidden.has(b.id));
    show(next(tab)); automatic(true); if (shown) { Y.state.selectIds([a.id]); flush(); Y.state.selectIds([a.id, b.id]); flush(); } automatic(false);
    show(tab); limitsAre(tab, was, 'a curve hidden before'); assert.equal(up.hidden.has(b.id), !shown); if (!shown) click(up, ...legend(up, b.id));
    if (!shown) { show(tab); automatic(true); click(up, ...legend(up, a.id)); taken(tab, 'the data of a hidden curve', far); click(up, ...legend(up, a.id)); }
  }
  for (const tab of ALL) for (const [what, change] of Object.entries({ 'another dataset': () => Y.state.selectIds([b.id]), 'another dataset in the same range': () => Y.state.selectIds([c.id]),
    'the first points deleted': cut(0, 8), 'the last points deleted': cut(33, 41), 'a value changed': far })) { Y.state.selectIds([a.id]); flush(); taken(tab, what, change); }
  circuit(null); b.mask.fill(1); for (const tab of ALL) { Y.state.selectIds([a.id]); flush(); taken(tab, 'another dataset, every point masked', () => Y.state.selectIds([b.id])); } b.mask.fill(0); circuit('R(RC)');
  // another model: only the residuals have another range, and only they are fitted again, whatever the scale source
  Y.state.selectIds([a.id]); flush();
  for (const source of ['data', 'both']) for (const tab of ALL) {
    choose(source); const held = away(tab, next(tab), () => Y.state.setParam('R2', 200)), [up, low] = pair(tab), what = 'another model, scale to ' + source;
    if (tab !== 'zr' && tab !== 'zi') limitsAre(tab, held, what);
    else { assert.deepStrictEqual({ ...up.view }, held[0], tab + ', ' + what); lined(tab, held[0], what); fitted(low, tab + ' residuals, ' + what); }
    Y.state.setParam('R2', 100); flush();
  }
  choose('data');
  // other data chosen with the zoomed view on screen: the zoom stays while something of them is in the frame. On the data it was made on, it stays anyway
  for (const tab of ALL) {
    const p = pair(tab)[0], zoom = () => { Y.state.selectIds([a.id]); show(tab); automatic(true); wheel(p); flush(); return views(tab); }, again = () => { show(next(tab)); automatic(true); automatic(false); show(tab); };
    let held = zoom(); Y.state.selectIds([c.id]); flush(); again(); limitsAre(tab, held, 'another dataset, seen in the frame');
    held = zoom(); Y.state.selectIds([b.id]); flush(); limitsAre(tab, held, 'another dataset, held'); again(); const v = views(tab); automatic(true); limitsAre(tab, v, 'another dataset, out of the frame'); inFrame(tab, 'another dataset');
    zoom(); Y.state.selectIds([b.id, c.id]); flush(); click(p, ...legend(p, c.id)); again(); const w = views(tab); automatic(true); limitsAre(tab, w, 'only a hidden dataset and the model curve in the frame');
    zoom(); for (let i = 0; i < 40; i++) press(p, 'ArrowRight'); flush(); assert(!p.inFrame(), tab); held = views(tab); again(); limitsAre(tab, held, 'moved away from the data');
  }
  Y.state.selectIds([a.id]); flush();
  // another unit: θ is converted, the residuals are fitted again
  const q = Math.PI / 180, ends = d => { const y = F.map((f, k) => Math.atan2(d.zi[k], d.zr[k]) * 180 / Math.PI); return [Math.min(...y), Math.max(...y)]; };
  let d = a, n = 0; while (ends(d).every(v => v * q * (180 / Math.PI) === v)) d = add('round-off ' + ++n, 1, () => [n / 7, 0]);       // converted there and back it is not quite the same
  Y.state.selectIds([d.id]); flush();
  for (const [unit, c] of [['rad', q], ['deg', 180 / Math.PI]]) {
    const held = away('bode', 'zr', () => Y.state.setSetting('phase', unit)); assert.deepStrictEqual({ ...P.mod.view }, held[0], unit); lined('bode', held[0], unit);
    equal(P.ph.view.y0, held[1].y0 * c, unit); equal(P.ph.view.y1, held[1].y1 * c, unit);
  }
  Y.state.selectIds([a.id]); flush();
  for (const tab of ['zr', 'zi']) {
    const was = away(tab, 'nyq', () => Y.state.setSetting('resid', 'rel')), [up, low] = pair(tab);
    assert.deepStrictEqual({ ...up.view }, was[0], tab); lined(tab, was[0], 'residuals in %'); fitted(low, tab + ' residuals in %'); Y.state.setSetting('resid', 'abs'); flush();
  }
  circuit('R(RC)');
});
test('after an empty selection each view shows the datasets selected next, and keeps its zoom when they are the same', () => {
  circuit('R(RC)'); const a = add('before'), b = add('after', 1e5), none = add('without points'), zoomed = {}; Y.dataops.removePoints(none, none.f.map(() => 1));
  for (const on of [...ALL, 'd3', 'drt']) for (const next of [b, a]) {          // on: the view shown meanwhile
    Y.state.selectIds([a.id]); flush(); automatic(true); ALL.forEach(show); automatic(false);
    for (const tab of ALL) { show(tab); pair(tab).forEach(p => wheel(p)); flush(); zoomed[tab] = views(tab); }
    // a dataset added and that undone: nothing is selected for a moment, but not in a drawing
    show(on); Y.history.take('simulate'); add('in between'); flush(); Y.history.undo(); flush();
    for (const tab of ALL) { show(tab); limitsAre(tab, zoomed[tab], 'a dataset added and that undone, in ' + on); }
    // nothing to see, from the drawing that shows this view on: no dataset, or one without points
    Y.bus.emit('theme'); flush(); Y.plots.show(on); Y.state.selectIds(on === 'zr' ? [none.id] : []); show(on); if (ALL.includes(on)) limitsAre(on, zoomed[on], 'nothing to see');
    Y.state.selectIds([next.id]); flush();
    for (const tab of ALL) {
      show(tab); const what = next.name + ' ' + a.name + ', with ' + on + ' on screen';
      if (next === b || tab === on) inFrame(tab, what); else limitsAre(tab, zoomed[tab], what);
    }
  }
});
test('Nyquist with Autoscale off: limits taken from the data fit a frame of another size, a view of the user keeps its scale and centre', () => {
  const size = (w, h) => { hostSize = [w, h]; if (Y.plots.current() === 'nyq') show('nyq'); };
  circuit(null); const a = add('arc'), b = add('large arc', 1e5); Y.state.selectIds([a.id]); flush(); show('nyq'); automatic(true); automatic(false); const full = { ...P.nyq.view };
  const r = P.nyq.measured(); equal(full.x0, r.x0 - 0.04 * (r.x1 - r.x0), 'left edge'); equal(full.y0, r.y0 - 0.04 * (r.y1 - r.y0), 'lower edge');      // the frame is filled up to the right or above
  for (const [w, h] of [[250, 400], [600, 150], [1200, 400], [600, 400]]) { size(w, h); inFrame('nyq', w + ' × ' + h); }
  assert.deepStrictEqual({ ...P.nyq.view }, full);
  // the same scale on both axes turned off, and on, in another view
  show('zr'); Y.state.setSetting('nyqEqual', false); flush(); show('nyq'); ['x', 'y'].forEach(k => { const d = 0.04 * (r[k + 1] - r[k + 0]); equal(P.nyq.view[k + 0], r[k + 0] - d, 'own scale'); equal(P.nyq.view[k + 1], r[k + 1] + d, 'own scale'); });
  show('zr'); Y.state.setSetting('nyqEqual', true); flush(); show('nyq'); assert.deepStrictEqual({ ...P.nyq.view }, full);
  // taken when the plot is shown again, in the frame it had: only then the browser tells it that the window is narrower
  show('zr'); Y.state.selectIds([]); flush(); Y.state.selectIds([b.id]); flush(); size(250, 400); show('nyq'); assert.equal(P.nyq.W, 250); inFrame('nyq', 'narrower since it was shown last');
  Y.state.setSetting('nyqSquare', true); flush(); inFrame('nyq', 'square'); Y.state.setSetting('nyqSquare', false); flush(); size(600, 400); Y.state.selectIds([a.id]); flush();
  const middle = p => [(p.view.x0 + p.view.x1) / 2, (p.view.y0 + p.view.y1) / 2], scale = p => (p.view.x1 - p.view.x0) / (p.box.x1 - p.box.x0);
  for (const act of [p => wheel(p), p => press(p, 'ArrowRight'), p => drag(p, 150, 100, 300, 250), p => drag(p, 150, 100, 250, 150, 2)]) {
    automatic(true); act(P.nyq); flush(); assert.equal(S.settings.plotAuto, false); const v = { ...P.nyq.view }, at = middle(P.nyq), k = scale(P.nyq);
    size(250, 300); equal(scale(P.nyq) / k, 1, 'scale'); middle(P.nyq).forEach((m, i) => equal(m, at[i], 'centre')); size(600, 400);
    for (const key of ['x0', 'x1', 'y0', 'y1']) equal(P.nyq.view[key], v[key], key + ' at the first size again');
  }
  circuit('R(RC)');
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
    pair(tab).forEach(q => assert(label(q).includes(' plot. Every series is hidden. '), label(q)));
    groups.forEach(g => click(up, ...legend(up, g))); flush(); assert.deepStrictEqual(views(tab), held, tab + ', every curve shown again');
    pair(tab).forEach(q => assert(!/hidden/.test(label(q)), label(q)));
  }
  // masked points on screen set the limits before curves that are hidden do
  circuit(null); a.mask.fill(1); Y.state.selectIds([a.id]); flush(); show('nyq'); automatic(true); const own = views('nyq');
  Y.state.selectIds([a.id, b.id]); flush(); click(P.nyq, ...legend(P.nyq, b.id)); limitsAre('nyq', own, 'masked points, and a curve hidden');
  // with every curve hidden, the limits are those of the curves when they are shown: without the masked points, unless there are no others
  for (const n of [41, 20]) { a.mask.fill(0); a.mask.fill(1, 0, n); Y.state.selectIds([a.id]); Y.bus.emit('data'); flush(); const shown = views('nyq'); click(P.nyq, ...legend(P.nyq, a.id)); assert(!P.nyq.hasPoints()); limitsAre('nyq', shown, n + ' points masked, the curve hidden'); click(P.nyq, ...legend(P.nyq, a.id)); }
  a.mask.fill(0); circuit('R(RC)');
});
test('a redraw, a resize and a click on the legend draw each plot once, and the point under the mouse keeps its tooltip', () => {
  const d = add('hovered'), n = fn => { draws = 0; fn(); return draws; };
  for (let k = 33; k < 41; k++) d.zi[k] = 5;                                  // inductive at the end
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

// Masking and deleting with the real commands (js/ui/commands.js). A command that never ends would end this file without
// an error, so the exit code says that something failed until the last check has passed
process.exitCode = 1;
// the texts written on a plot, with their places
function texts(draw) { const out = [], was = ctx.fillText; ctx.fillText = (t, x, y) => { out.push([String(t), x, y]); }; try { draw(); } finally { ctx.fillText = was; } return out; }
test('the curves are called Fit only when each of them comes from a fit, else Model', () => {
  Y.state.setModel(Y.circuit.parse('R(RC)')); show('nyq');
  const [a, b] = Y.state.addDatasets(['a', 'b'].map(name => ({ name, f: [1, 10, 100], zr: [3, 2, 1], zi: [-1, -1.5, -1] })));
  const name = () => { flush(); return P.nyq.series.filter(s => s.group === 'fit').map(s => s.name); };
  Y.state.selectIds([a.id, b.id]); assert.deepStrictEqual([...name()], ['Model', 'Model']);
  a.stats = { ok: true, chi2w: 1 }; Y.bus.emit('stats'); assert.deepStrictEqual([...name()], ['Model', 'Model'], 'one of the two is not fitted');
  b.stats = { ok: true, chi2w: 1 }; Y.bus.emit('stats'); assert.deepStrictEqual([...name()], ['Fit', 'Fit']);
  Y.state.selectIds([a.id]); Y.state.setParam('C1', 1e-3); assert.deepStrictEqual([...name()], ['Model'], 'a value changed since the fit');
  a.stats = { ok: false, msg: 'no' }; Y.bus.emit('stats'); assert.deepStrictEqual([...name()], ['Model'], 'a fit that failed');
  Y.state.removeDatasets([a.id, b.id]); Y.state.selectIds([ds.id]); flush();
});
test('contributions and the ±10 % band are those of the dataset shown in Parameters, the first drawn when it is not drawn', () => {
  Y.state.setSetting('contrib', true);
  const [a, b, c] = Y.state.addDatasets([1, 2, 3].map(k => ({ name: 'd' + k, f: [1, 10, 100], zr: [3, 2, 1], zi: [-1, -1.5, -1], p: { R1: k } })));
  Y.state.selectIds([a.id, b.id, c.id]); Y.plots.ghost('R1');
  const r1 = () => { flush(); return P.nyq.series.find(s => /^part/.test(s.group)).x[1]; };
  const band = () => P.nyq.series.filter(s => s.group === 'ghost0.9').map(s => s.color);
  assert.equal(r1(), 1); Y.state.setFocus(b.id); assert.equal(r1(), 2); assert.equal(band().length, 1);
  Y.state.setSetting('maxPlots', 2); assert.equal(r1(), 1, 'the second is not drawn: the first one drawn');       // the first and the last are drawn
  Y.state.setSetting('maxPlots', 60); Y.plots.ghost(null); Y.state.setSetting('contrib', false);
  Y.state.removeDatasets([a.id, b.id, c.id]); Y.state.selectIds([ds.id]); flush();
});
test('the legend names as many series as fit and counts the others', () => {
  const p = new Y.Plot2D(null, { width: 400, height: 300, legendMax: 24 });
  const set = n => p.setSeries(Array.from({ length: n }, (_, i) => ({ name: 's' + i, group: i, legend: true, x: [1, 2], y: [1, 2] })));
  const more = () => texts(() => p.draw()).map(t => t[0]).filter(t => /more/.test(t));
  const low = new Y.Plot2D(null, { width: 400, height: 110 });
  set(3); assert.equal(more().length, 0); assert.equal(p.legendHits.length, 3);
  set(60); const n = p.legendHits.length; assert(n > 5 && n < 24, n + ' names'); assert.deepStrictEqual([...more()], ['+' + (60 - n) + ' more']);
  assert(p.legendHits[n - 1].y1 <= p.box.y1 - 10, 'inside the frame');
  p.o.height = 900; p.resize(); set(60); assert.equal(p.legendHits.length, 24); assert.deepStrictEqual([...more()], ['+36 more']);
  p.o.legendMax = 0; set(60); assert.equal(p.legendHits.length, 0); assert.equal(more().length, 0);
  low.setSeries(p.series); assert(low.legendHits.length >= 1, 'a low plot has a legend too');
});
test('the legend goes where it covers no point, with fewer names when there is no such place, and stays while it is used', () => {
  const p = new Y.Plot2D(null, { width: 500, height: 400, legendMax: 24 }), place = () => (p._leg.right ? 'right ' : 'left ') + (p._leg.top ? 'top' : 'bottom');
  const many = (n, x, y) => Array.from({ length: n }, (_, i) => ({ name: 'name ' + i, group: i, legend: true, x, y: y.map(v => v + i * .01) })), x = Array.from({ length: 101 }, (_, k) => k / 100);
  const covered = () => { const h = p.legendHits, y0 = h[0].y0 - 4, y1 = h[h.length - 1].y1 + 4; let n = 0; p.series.forEach(s => s.x.forEach((_, i) => { const q = p._xy(s, i); if (q[0] > h[0].x0 && q[0] < h[0].x1 && q[1] > y0 && q[1] < y1) n++; })); return n; };
  for (const [y, where] of [[x.map(v => 1 - v), 'right top'], [x, 'left top'], [x.map(v => -4 * (v - .5) ** 2 + 1), 'right top'], [x.map(v => v > .7 ? 1 : v < .3 ? 1 : 0), 'right bottom'], [x.map(v => v > .7 ? .5 + .5 * Math.sin(99 * v) : 1), 'left bottom']]) {
    p._leg = null; p.setSeries(many(6, x, y)); assert.equal(place(), where); assert.equal(covered(), 0, where); assert.equal(p.legendHits.length, 6);
  }
  // curves over the whole height at both sides: fewer names, but at least four of them
  p._leg = null; p.setSeries(many(20, x, x.map(v => .8 * (1 - v)))); assert.equal(covered(), 0); const n = p.legendHits.length; assert(n >= 4 && n < 20, n + ' names');
  p._leg = null; p.setSeries(many(20, x, x.map((v, k) => k % 2))); assert.equal(p.legendHits.length, 4);
  // a zoom, or a click on it, does not move it; the double-click places it again
  p._leg = null; p.setSeries(many(6, x, x)); assert.equal(place(), 'left top'); p.auto = false; p.view = { x0: .5, x1: 1.5, y0: -.5, y1: .5 }; p.draw(); assert.equal(place(), 'left top');
  p._leg.kept = true; p.autoscale(true); p.series.forEach(s => { s.y = x.map(v => 1 - v); }); p.autoscale(true); assert.equal(place(), 'left top'); p._showAll(); assert.equal(place(), 'right top');
});
test('the power of ten of a frequency axis without a title is inside the plot', () => {
  for (const [xlabel, inside] of [['f /Hz', false], ['', true]]) {
    const p = new Y.Plot2D(null, { width: 400, height: 300, xlog: true, xlabel });
    p.setSeries([{ name: 's', group: 1, x: [21000, 48000], y: [1, 2] }]);
    const t = texts(() => p.draw()).find(t => /^×10/.test(t[0]));
    assert(t, 'a power of ten'); assert.equal(t[2] < p.box.y1, inside); assert(t[2] <= p.H, 'on the canvas');
  }
});
test('the 3D view: whole dataset numbers from 1, decimals by the step, one power of ten for an axis, decades of frequency', () => {
  const p = new Y.Plot3D(element()), one = (d) => texts(() => p.setData(d)).map(t => t[0]);
  const f = [1e-2, 1, 1e2, 1e4, 1e6], lab = { x: 'f /Hz', y: 'dataset', z: 'Zr /Ω' };
  let t = one({ x: f, y: [1, 1, 2, 2, 3], z: [10000.1, 10000.4, 10000.7, 10001, 10001.2], xlog: true, labels: lab });
  ['1', '2', '3', '10⁰', '10⁶'].forEach(v => assert(t.includes(v), v + ' in ' + t)); assert(!t.includes('1.5') && !t.includes('0'));
  assert(t.includes('Zr /Ω  ×10⁴')); assert(t.includes('×10⁴'), 'the colour bar has it too');
  const z = t.filter(v => /^1\.0/.test(v)); assert(z.length >= 5 && new Set(z).size >= 5, 'labels that differ: ' + z);
  t = one({ x: [0, 100, 200], y: [1, 1, 1], z: [-20, 0, 20.4], labels: lab });
  assert(t.includes('100') && t.includes('−Zi') === false && t.includes('20.4') && t.includes('0.2'), String(t)); assert(!t.some(v => /^-0(\.0+)?$/.test(v)), String(t));
  const [a, b] = Y.state.addDatasets(['a', 'b'].map(name => ({ name, f: [1, 10], zr: [2, 1], zi: [-1, -1] }))); Y.state.selectIds([a.id, b.id]);
  Y.state.setSetting('view3d', 'zr'); show('d3'); assert.deepStrictEqual([...P.d3.data.y], [1, 1, 2, 2]);
  Y.state.setSetting('view3d', 'nyq'); Y.state.removeDatasets([a.id, b.id]); Y.state.selectIds([ds.id]); show('nyq');
});
(async () => {
  const asked = []; let answer = true;
  Y.ui.confirm = async (text, ok, danger, title) => { asked.push(text); assert.equal(title, /delet/i.test(text) ? 'Delete points' : 'Mask points', text); return answer; };
  Y.app = { tab: () => Y.plots.current() };
  load('ui/commands');
  circuit('R(RC)'); const a = add('drawn'), b = add('hidden in the legend'), c = add('elsewhere', 1e5);
  const masked = d => [...d.mask].reduce((n, v) => n + v, 0), last = () => said[said.length - 1];
  const rule = n => ' The command acts on every selected dataset, here also on ' + n + ' points of 1 dataset not drawn on the plot.';
  // Zr shown and zoomed: log f from x0 to x1, Zr up to 200
  const box = (x0 = 0.9, x1 = 2.1) => { show('zr'); automatic(true); P.zr.view = { x0, x1, y0: 0, y1: 200 }; P.zr.o.onInteract(); P.zr.auto = false; P.zr.o.onManualView(); flush(); };
  Y.state.selectIds([a.id, b.id, c.id]); flush(); c.stats = { ok: true }; show('zr'); click(P.zr, ...legend(P.zr, b.id)); flush(); box();
  await Y.cmd.inView(false);
  const n = masked(a);
  assert(n > 5 && n < 15 && masked(b) === n && masked(c) === 0, 'the hidden dataset is masked too'); assert.equal(asked.length, 0);
  assert.equal(last(), 'Masked ' + 2 * n + ' points in 2 datasets.' + rule(n));
  assert(c.stats, 'the fit results of a dataset without a point in the view stay'); assert.equal(Y.cmd.why('inView'), 'No unmasked point of the selected datasets is in the current view. Zoom or pan to the points first.');
  Y.state.selectIds([a.id, b.id]); flush(); a.mask.fill(0); b.mask.fill(0); Y.bus.emit('data'); flush(); box();
  await Y.cmd.inView(false); assert.equal(last(), 'Masked ' + 2 * n + ' points in 2 datasets.', 'all drawn: nothing to add');
  // left out by "Datasets drawn at most": the question before deleting says it. The third dataset has no point in the view
  Y.state.selectIds([a.id, b.id, c.id]); Y.state.setSetting('maxPlots', 2); flush(); box(); answer = false; await Y.cmd.inView(true);
  const forGood = ' Unlike masked points, deleted points are removed from the dataset (Undo brings them back).';
  assert.equal(asked.pop(), 'Delete ' + 2 * n + ' masked points from 2 datasets?' + rule(n) + forGood);
  assert.equal(a.f.length + b.f.length, 82); answer = true; await Y.cmd.inView(true); assert.equal(a.f.length + b.f.length, 82 - 2 * n); assert.equal(last(), 'Deleted ' + 2 * n + ' points in 2 datasets.' + rule(n));
  assert.equal(c.f.length, 41); Y.state.selectIds([a.id, b.id]); Y.state.setSetting('maxPlots', 1); flush();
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

  // ---- the fit results that go. A, B and C were fitted together, C is not selected and loses its result as well; D in another global fit, E alone. Only A has a point in the view
  const run = async line => { Y.cmd.runCommand(line); await new Promise(done => setImmediate(done)); };
  Y.ui.parseNum = parseFloat; asked.length = 0;
  const five = ['A', 'B', 'C', 'D', 'E'].map(name => add(name, name === 'A' || name === 'C' ? 1 : 1e5)), [A, B, C, D, E] = five;
  // numbers: the same one for datasets fitted together, 0 for one fitted alone
  const fits = numbers => five.forEach((d, i) => {
    d.mask.fill(0); d.stats = { ok: true, chi2w: 1 };
    if (numbers[i]) Object.assign(d.stats, { global: true, globalIds: five.filter((e, j) => numbers[j] === numbers[i]).map(e => e.id) });
  });
  const results = () => five.filter(d => d.stats).map(d => d.name).join('');
  Y.state.selectIds([A.id, B.id, D.id, E.id]); flush(); box();
  const others = [B, D, E], mask = () => run('mask'), cleared = n => ' in 1 dataset.' + (n ? ' The global fit results of ' + n + ' other dataset' + (n > 1 ? 's' : '') + ' were cleared, too.' : '');
  for (const [what, numbers, want, before, act] of [
    ['mask', [1, 1, 1, 2, 0], 'DE', () => {}, mask],
    ['mask, A fitted alone', [0, 1, 1, 2, 0], 'BCDE', () => {}, mask],
    ['mask>>f1&f2', [1, 1, 1, 2, 0], 'DE', () => others.forEach(d => d.mask.fill(1)), () => run('mask>>10&100')],
    ['unmask', [1, 1, 1, 2, 0], 'DE', () => { A.mask[3] = 1; }, () => run('unmask')],
    ['delete', [1, 1, 1, 2, 0], 'DE', () => {}, () => Y.cmd.inView(true)],
    ['noise', [1, 1, 1, 2, 0], 'DE', () => Y.state.selectIds([A.id]), () => run('rndz>>1')],
    ['negate', [1, 1, 1, 2, 0], 'DE', () => Y.state.selectIds([A.id]), () => run('negate_zi')]]) {
    fits(numbers); before(); A.drt = { r: 1 }; Y.bus.emit('data'); flush(); assert.equal(results(), 'ABCDE'); const steps = Y.history.count();
    await act(); flush(); assert.equal(results(), want, what); assert.equal(!!A.drt, !/delete|noise|negate/.test(what), what + ': the DRT uses masked points too'); assert.equal(Y.history.count(), steps + 1, what + ': one restore point'); assert(last().endsWith(cleared(want === 'DE' ? 2 : 0).replace(' in 1 dataset.', /noise|negate/.test(what) ? '.' : ' in 1 dataset.')), what + ': ' + last());
  }
  assert.equal(asked.length, 1, 'only delete asks'); asked.length = 0;
  fits([1, 1, 1, 2, 0]); Y.bus.emit('data'); const kept = Y.history.count(); await run('unmask'); assert.equal(results(), 'ABCDE'); assert.equal(Y.history.count(), kept);
  assert.equal(last(), 'No masked points in the selected datasets, so nothing was unmasked.');
  // real global fits. The three datasets cover different frequencies, so that mask>>f1&f2 takes the points of one of them
  load('core/globalfit'); load('io/writers'); Y.ui.progress = () => {}; Y.ui.sentence = s => s; Y.ui.able = () => {};
  S.thorough = false;                                      // one global fit from the values given, which this pool makes (the Thorough search: run_search_tests.js)
  Y.pool = { globalFit: job => ({ promise: Promise.resolve(Y.globalFit.run(job)) }) }; S.model.prog.names.forEach(name => Y.state.setShared(name, false));
  const shifted = (k, change) => { const d = add('at ' + k, 1, change); d.f.forEach((f, i) => { d.f[i] = k * F[i]; }); d.p.C1 /= k; Y.state.invalidate(d); return d; }, g = [1, 1e5, 1e-6].map(k => shifted(k)), [g1, g2, g3] = g;
  const together = async list => { Y.state.selectIds(list.map(d => d.id)); await new Promise(done => setTimeout(done, 5)); await Y.cmd.globalFit(); list.forEach(d => assert(d.stats && d.stats.global && d.stats.se.R1 > 0, last())); return list.map(d => d.stats.globalIds); };
  const has = () => g.map(d => Y.state.byId(d.id).stats ? 1 : 0).join(''), all = () => Y.state.selectIds(g.map(d => d.id)), only1 = async line => { all(); await run(line); return has(); };
  for (const list of [[g1, g2], g]) { const ids = await together(list); assert(ids.every(v => v === ids[0]), 'one array for a fit'); assert.deepStrictEqual([...ids[0]].sort(), list.map(d => d.id).sort()); }
  const iterations = S.settings.maxIter; Y.state.setSetting('maxIter', 1); Y.state.setParam('R1', 1); await together([g1, g2]); assert(/, 1 iteration, /.test(last()), last()); Y.state.setSetting('maxIter', iterations);
  await together(g); assert.equal(await only1('mask>>10&12'), '000', 'three datasets of one global fit'); assert.equal(masked(g1), 1); assert(last().endsWith(cleared(2)), last());
  await together(g); Y.state.setParam('R1', 11, [g1]); assert.equal(has(), '011'); assert.equal(await only1('mask>>13&14'), '000', 'the dataset masked was edited since');
  await together(g); g1.stats = { ok: true, chi2w: 1 }; assert.equal(await only1('unmask'), '000', 'fitted alone since');
  await together(g); await together([g1, g2]); assert.equal(await only1('mask>>10&12'), '000', 'fitted with another selection since');
  await together([g1, g2]); g3.stats = { ok: true, chi2w: 1 }; assert.equal(await only1('mask>>1u&2u'), '110', 'a dataset that was not in the fit');
  await together([g1, g2]); Y.state.selectIds([g1.id]); await run('unmask'); assert.equal(has(), '000', 'the other dataset is not selected'); assert(last().endsWith(cleared(1)), last());
  const pool = Y.pool; Y.pool = { globalFit: job => { Y.state.selectIds([g3.id]); return pool.globalFit(job); } }; await together([g1, g2]); Y.pool = pool;
  assert.deepStrictEqual([...g1.stats.globalIds].sort(), [g1.id, g2.id].sort(), 'another selection made while the fit runs');
  await together(g); assert.equal(await only1('mask>>10&12'), '000'); Y.history.undo(); assert.equal(has(), '111', 'undone'); assert.equal(await only1('mask>>10&12'), '000', 'undone, then masked again');
  // saved in a project and opened again. H1 and H2 were fitted together, H3 and H4 too; H1 is edited later on
  Y.state.removeDatasets(S.datasets.map(d => d.id)); const [h1, h2, h3, h4] = [shifted(1), shifted(1e5), shifted(1e-6), shifted(1e-3, k => [Math.cos(3 * k), 0])];
  const save = () => JSON.parse(Y.writers.projectJSON(S)), of1 = 'mask>>1k&1200', of4 = 'mask>>20m&30m';
  const open = async (doc, line) => { Y.state.loadProject(JSON.parse(JSON.stringify(doc))); Y.state.selectAll(); await run(line); return [...S.datasets].reverse().map(d => d.stats ? 1 : 0).join(''); };
  await together([h1, h2]); await together([h3, h4]); const before = save(); Y.state.setParam('R1', 11, [h1]); const doc = save();
  assert.deepStrictEqual(doc.globalFits, [[0, 1], [2, 3]]); assert.deepStrictEqual(doc.datasets.map(d => d.stats && [d.stats.globalFit, d.stats.globalIds]), [[0, undefined], [0, undefined], [1, undefined], null]);
  assert.equal(await open(doc, of1), '0011', 'a project opened'); assert.equal(await open(doc, of4), '0100', 'the other fit'); assert.equal(await open(save(), of1), '0000', 'saved and opened once more');
  Y.state.loadProject(doc); Y.state.removeDatasets([S.datasets[2].id]); assert.deepStrictEqual(save().globalFits, [[0, 1]], 'no result left of the fit of H1 and H2'); Y.state.loadProject(before); Y.state.removeDatasets([S.datasets[2].id]); assert.deepStrictEqual(save().globalFits, [[0, 1], [2]], 'H2 deleted');
  // a damaged file whose result of a global fit does not say which datasets were fitted together is refused; entries that name no dataset are left out
  const other = change => { const o = JSON.parse(JSON.stringify(before)); change(o); return o; }, kept0 = S.datasets.map(d => d.id).join();
  for (const list of [undefined, 'x', { 0: [0] }, [[7]], [['0', 9, -1, 0.5, null, 3, 2]], [[0, 1]]]) assert.throws(() => Y.state.loadProject(other(o => { o.globalFits = list; })), /invalid project: dataset \d: the datasets of its global fit/, JSON.stringify(list));
  assert.throws(() => Y.state.loadProject(other(o => { delete o.datasets[2].stats.globalFit; })), /dataset 3: the datasets of its global fit/); assert.equal(S.datasets.map(d => d.id).join(), kept0, 'nothing was opened');
  assert.equal(await open(other(o => { o.globalFits = [[0, 1, '0', 9, -1, 0.5, null], [2, 3]]; }), of1), '0011', 'entries that name no dataset');
  assert.deepStrictEqual({ ...Y.state.cleanStats({ globalFit: 'x', globalIds: [1] }) }, {}); Y.state.loadProject(before); S.datasets.forEach((d, i) => { assert(!('globalFit' in d.stats)); assert.deepStrictEqual([...d.stats.globalIds], S.datasets.slice(i < 2 ? 0 : 2, i < 2 ? 2 : 4).map(e => e.id)); });
  checks++; console.log('PASS mask, unmask and delete clear the fit results of the datasets whose points change, and of the others selected of the same global fit');

  // ---- questions and messages: one point, one dataset, points from f1 to f2
  const o1 = add('single'), o2 = add('beside'), only = (d, ...ks) => { d.mask.fill(1); ks.forEach(k => { d.mask[k] = 0; }); Y.bus.emit('data'); flush(); };
  const points = (i, j) => box(-1 + (i - 0.5) / 8, -1 + (j + 0.5) / 8), question = () => { assert.equal(asked.length, 1, asked.join(' | ')); return asked.pop(); };
  const same = async (act, what) => { const m = S.datasets.map(d => [...d.mask].join('')).join(), k = Y.history.count(); await act(); assert.equal(S.datasets.map(d => [...d.mask].join('')).join(), m, what); assert.equal(Y.history.count(), k, what); };
  answer = false; Y.state.selectIds([o1.id]); only(o1, 20); points(15, 25);
  await same(() => run('mask'), 'refused'); assert.equal(question(), 'The only unmasked point of single is inside the view. Zoom on the points to mask first, or continue to mask it.');
  await same(() => Y.cmd.inView(true), 'refused'); assert.equal(question(), 'Every unmasked point of single is inside the view, so deleting would leave none. Zoom on the points to delete first, or continue to delete all of them.');
  points(0, 40); await same(() => Y.cmd.inView(true), 'refused'); assert.equal(question(), 'Every point of single is inside the view, so deleting would leave none. Zoom on the points to delete first, or continue to delete all of them.');
  Y.state.selectIds([o1.id, o2.id]); flush(); points(15, 25); o2.mask.fill(0); Y.bus.emit('data'); flush();
  await same(() => run('mask'), 'refused'); assert.equal(question(), 'Every unmasked point of single is inside the view. Zoom on the points to mask first, or continue to mask all of them.');
  points(0, 40); await same(() => run('mask'), 'refused'); assert.equal(question(), 'All 42 unmasked points are inside the view. Zoom on the points to mask first, or continue to mask all of them.');
  await same(() => Y.cmd.inView(true), 'refused'); assert.equal(question(), 'Every point of the selected datasets is inside the view, so deleting would leave none. Zoom on the points to delete first, or continue to delete all of them.');
  // Continue: the command goes on, unless the selection changed or a fit started while one of its questions was open
  const ask0 = Y.ui.confirm, meanwhile = (n, change) => { Y.ui.confirm = async (...q) => { const yes = await ask0(...q); if (asked.length === n) change(); return yes; }; };
  answer = true;
  for (const [remove, n] of [[false, 1], [true, 1], [true, 2]]) {                // n: the question during which it happens
    meanwhile(n, () => Y.state.selectIds([o2.id])); await same(() => Y.cmd.inView(remove), 'another selection'); assert.equal(asked.length, n); asked.length = 0;
    assert.equal(last(), 'The selected datasets changed while the question was open. Nothing was ' + (n === 2 ? 'deleted' : 'changed') + '; run the command again.'); Y.state.selectIds([o1.id, o2.id]); flush();
    meanwhile(n, () => Y.state.setBusy(true)); await same(() => Y.cmd.inView(remove), 'a fit started'); assert.equal(asked.length, n); asked.length = 0; assert.equal(last(), Y.state.busyText()); Y.state.setBusy(false);
  }
  Y.ui.confirm = ask0; await run('mask'); question(); assert.equal(last(), 'Masked 42 points in 2 datasets.'); assert.equal(masked(o1) + masked(o2), 82); only(o1, 20); o2.mask.fill(0); answer = false;
  // nothing to mask, or to delete, in the view
  Y.state.selectIds([o1.id]); flush(); points(0, 10); const none = ' in the current view. Zoom or pan to the points first.';
  await same(() => run('mask'), 'masked points only'); assert.equal(last(), 'No unmasked point of the selected datasets is' + none);
  box(5, 6); await same(() => Y.cmd.inView(true), 'no point'); assert.equal(last(), 'No point of the selected datasets is' + none); assert.equal(asked.length, 0);
  for (const [i, j, what] of [[10, 10, '1 masked point'], [10, 12, '3 masked points'], [30, 30, '1 point'], [19, 21, '3 points (2 of them masked)']]) {
    only(o1, 20, 30, 31); points(i, j); await same(() => Y.cmd.inView(true), 'refused'); assert.equal(question(), 'Delete ' + what + ' from 1 dataset?' + forGood);
  }
  // nothing that a zoom, or another range, would find: every point masked, or no point at all
  const bare = add('bare'), noFree = 'The selected datasets have no unmasked points. Unmask them in the Data menu.', noPoint = 'The selected datasets have no points. Select other datasets.', wide = 'mask>>10m&1M';
  Y.dataops.removePoints(bare, bare.f.map(() => 1)); only(o1); Y.state.selectIds([o1.id, bare.id]); flush();
  for (const line of ['mask', wide]) { await same(() => run(line), line); assert.equal(last(), noFree); } assert.equal(Y.cmd.why('inView'), noFree); assert.equal(Y.cmd.why('deleteInView'), '');
  box(5, 6); await same(() => Y.cmd.inView(true), 'masked points out of view'); assert.equal(last(), 'No point of the selected datasets is' + none);
  Y.state.selectIds([o1.id, o2.id]); flush(); await same(() => run('mask'), 'unmasked points of one dataset, out of view'); assert.equal(last(), 'No unmasked point of the selected datasets is' + none); points(0, 40);
  Y.state.selectIds([bare.id]); flush(); for (const act of [() => run('mask'), () => run(wide), () => Y.cmd.inView(true)]) { said.length = 0; await same(act, 'no points'); assert.equal(last(), noPoint); } assert.equal(Y.cmd.why('inView'), noPoint); assert.equal(Y.cmd.why('deleteInView'), noPoint);
  assert.equal(asked.length, 0); only(o1, 20, 30, 31);
  Y.state.selectIds([o1.id, o2.id]); o2.mask.fill(0); await run('unmask'); assert.equal(last(), 'Unmasked 38 points in 1 dataset.'); o1.mask[4] = 1; await run('unmask'); assert.equal(last(), 'Unmasked 1 point in 1 dataset.');
  // from f1 to f2
  const at = d => [...d.mask].reduce((l, v, k) => v ? [...l, k] : l, []); Y.state.selectIds([o1.id]); flush();
  await run('mask>>1k&2k'); assert.deepStrictEqual(at(o1), [32, 33, 34]); assert.equal(last(), 'Masked 3 points from 1 kHz to 2 kHz in 1 dataset.');
  await same(() => run('mask>>2k&1k'), 'nothing left'); assert.equal(last(), 'No unmasked point of the selected datasets is in the range from 1 kHz to 2 kHz. Give another range.');
  await run('mask>>1&1'); assert.deepStrictEqual(at(o1), [8, 32, 33, 34]); assert.equal(last(), 'Masked 1 point from 1 Hz to 1 Hz in 1 dataset.');
  await same(() => run('mask>>1k'), 'one frequency'); assert(/^mask>>f1&f2 needs two positive frequencies in Hz, /.test(last())); assert.equal(asked.length, 0);
  const keeps = ' Narrow the range, or continue to mask ', range = ' in the range from 10 mHz to 1 MHz.';
  await same(() => run(wide), 'refused'); assert.equal(question(), 'All 37 unmasked points are' + range + ' Fits of this dataset would have no points left.' + keeps + 'them all.');
  Y.state.setSetting('analysisMasked', true); await same(() => run(wide), 'refused'); assert.equal(question(), 'All 37 unmasked points are' + range + ' Fits and analyses of this dataset would have no points left.' + keeps + 'them all.'); Y.state.setSetting('analysisMasked', false);
  only(o1, 20); await same(() => run(wide), 'refused'); assert.equal(question(), 'The only unmasked point of single is' + range + ' Fits of this dataset would have no points left.' + keeps + 'it.');
  Y.state.selectIds([o1.id, o2.id]); await same(() => run(wide), 'refused'); assert.equal(question(), 'All 42 unmasked points are' + range + ' Fits of these 2 datasets would have no points left.' + keeps + 'them all.');
  await same(() => run('mask>>1&100'), 'refused'); assert.equal(question(), 'Every unmasked point of single is in the range from 1 Hz to 100 Hz. Fits of this dataset would have no points left.' + keeps + 'them all.');
  const ask = Y.ui.confirm; Y.ui.confirm = async (...q) => { o2.mask[10] = 1; return ask(...q); }; answer = true; await run('mask>>1&100'); question(); Y.ui.confirm = ask;
  assert.equal(last(), 'The selected datasets changed while the question was open. Nothing was masked; run the command again.'); assert.deepStrictEqual(at(o2), [10]);
  Y.ui.confirm = async (...q) => { Y.state.setBusy(true); return ask(...q); }; await same(() => run('mask>>1&100'), 'busy'); question(); assert.equal(last(), Y.state.busyText()); Y.ui.confirm = ask;
  for (const act of [() => run('mask'), () => run('mask>>1&100'), () => run('unmask'), () => Y.cmd.inView(true)]) { said.length = 0; await same(act, 'a fit runs'); assert.equal(last(), Y.state.busyText()); } assert.equal(asked.length, 0); Y.state.setBusy(false);
  await run('mask>>1&100'); question(); assert.equal(last(), 'Masked 17 points from 1 Hz to 100 Hz in 2 datasets.'); assert.equal(masked(o1), 41); assert.deepStrictEqual(at(o2), Array.from({ length: 17 }, (_, k) => 8 + k));
  checks++; console.log('PASS the questions and messages of mask, unmask, delete and mask>>f1&f2 fit one point, one dataset, and what would be left');

  // ---- the report (without its images)
  Y.ui.esc = Y.ui.sup = String; Y.schematic = { svgString: () => '' }; Y.theme.exportCSS = () => ''; const images = Y.plots.imagesFor; Y.plots.imagesFor = () => ({}); load('ui/report');
  for (const [n, text] of [[1, '1 iteration'], [2, '2 iterations']]) {
    o1.stats = { ok: true, chi2w: 1, chi2red: 1, r2: 1, method: 'LM', maxIter: n, tol: 1e-9, iter: n, msg: 'iteration limit reached' }; const html = Y.report.build([o1]);
    assert(/<h2>Conversion to Ω·cm² or Ω·cm<\/h2>.*<td>Zr, Zi, \|Z\|, σ, R1[^<]*<\/td><td>value × A, in Ω·cm\^2<\/td><td>value × A \/ L, in Ω·cm<\/td>/.test(html), 'the conversion of the report');
    assert(html.includes(', at most ' + text + ', tolerance 1e-9. ') && html.includes('iteration limit reached, ' + text + '.</p>'), html);
  }
  // the misfit, and a note when the result cannot be used as it is; units with superscripts
  const fit = more => { o1.stats = Object.assign({ ok: true, chi2w: 25e-6 * o1.f.length, chi2red: 1, r2: 1, method: 'LM', weight: 'mod2', n: o1.f.length, maxIter: 9, tol: 1e-9, iter: 9, msg: 'converged: χ² stable', se: {} }, more); return Y.report.build([o1]); };
  assert(fit().includes('<th>Misfit</th><td>0.5 % of |Z|</td>') && !fit().includes('Note:')); assert(fit({ chi2w: .04 * o1.f.length }).includes('<td>20 % of |Z|</td>'));
  assert(fit({ chi2w: .04 * o1.f.length }).includes('<b>Note:</b> the curve is far from the points.')); assert(fit({ msg: 'iteration limit reached' }).includes('<b>Note:</b> iteration limit reached.'));
  const remarks = () => [...Y.state.fitRemarks(o1)]; assert.deepStrictEqual(remarks(), ['iteration limit reached']); o1.stats = { ok: false, msg: 'no way' }; assert.deepStrictEqual(remarks(), ['fit failed: no way']);
  o1.stats = null; assert(Y.report.build([o1]).includes('No fit result for these values and points.')); assert.deepStrictEqual(remarks(), ['no fit result']);
  checks++; console.log('PASS the report counts one iteration, gives the misfit and a note, and says when there is no fit result');
  // the noise of the points beside the misfit; what the message of the fit says against its values, but not the second try, is in the note
  const shown = (msg, more) => { const h = fit(Object.assign({ msg }, more)), m = /<b>Note:<\/b> ([^<]*)\.<\/p>/.exec(h); assert(h.includes(msg + ', 9 iterations.</p>'), h); return m && m[1]; }, c0 = 'converged: zero gradient', tried = '; no better fit from 17 other starts'; o1.mask.fill(0);
  assert(/^(below 0\.01|about [\d.]+) %$/.test((fit(), Y.state.noiseText(o1)))); assert(fit().includes(' of |Z|</td><th>Noise of the points</th><td>' + Y.state.noiseText(o1) + ' of |Z|</td><th>χ²w</th>'));
  assert.deepStrictEqual([shown(c0), shown(c0 + tried), shown(c0 + '; at a limit: R1; not determined by the data: C1' + tried), shown('singular system' + tried), shown(c0 + '; not determined by the data: C1', { chi2w: .04 * o1.f.length })],
    [null, null, 'at a limit: R1; not determined by the data: C1', 'singular system', 'not determined by the data: C1; the curve is far from the points']);
  // C and the peak frequency of an R‖Q after the parameters, with their errors after a fit, and in the table of the conversion
  const arcRows = () => [...Y.report.build([o1]).matchAll(/<tr><td>((?:C|Peak frequency) of R2‖Q1)<\/td><td>([^<]*)<\/td><td>([^<]*)<\/td><\/tr>/g)].map(m => m.slice(1)); o1.stats = null; assert.deepStrictEqual(arcRows(), []); assert(!Y.report.build([o1]).includes('peak frequency'));
  Y.state.setModel(Y.circuit.parse('R(RQ)')); const v1 = [10, 100, 1e-5, .8], z1 = Y.circuit.impedance(S.model.prog, o1.f, Float64Array.from(v1)); Y.state.names().forEach((n, j) => { o1.p[n] = v1[j]; }); o1.f.forEach((_, k) => { o1.zr[k] = z1.re[k] * (1 + .003 * Math.sin(k * k)); o1.zi[k] = z1.im[k] * (1 + .003 * Math.cos(k * k)); });
  assert.deepStrictEqual(arcRows(), [['C of R2‖Q1', '1.7783E-6 F', ''], ['Peak frequency of R2‖Q1', '894.994 Hz', '']]);
  const job1 = Y.state.jobFor(o1, Y.state.bounds()); Y.state.applyResult(o1, Y.fit.run(job1), Y.state.jobMeta(job1)); const got1 = arcRows(); got1.forEach(r => assert(/^± 0?\.?\d[\d.]* %$/.test(r[2]) && parseFloat(r[2].slice(2)) < 3, r.join())); assert(Math.abs(parseFloat(got1[1][1]) / 895 - 1) < .02);
  assert(/<tr><td>C of R‖Q<\/td><td>value \/ A, in F·cm\^−2<\/td><td>value × L \/ A, in F·cm\^−1<\/td><\/tr>/.test(Y.report.build([o1]))); assert(/<td>f, phase, [^<]*peak frequency, misfit, R²[^<]*<\/td><td>no change<\/td>/.test(Y.report.build([o1]))); Y.plots.imagesFor = images;
  checks++; console.log('PASS the report gives the noise of the points, the notes of the fit, and C and the peak frequency of an R‖Q with their errors and conversion');
  console.log(checks + ' plot scaling checks passed.'); process.exitCode = 0;
})().catch(e => { console.error(e); process.exit(1); });
