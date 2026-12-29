/* Run with:  node tests/run_search_tests.js
 * The fits from other start values: the second try of a fit that looks wrong and the Thorough search of a fit and of a global fit (Y.fit, Y.globalFit, and
 * the commands with the pool of js/workers.js on the main thread), the switch of the search, which only the browser remembers, and My definitions of data
 * files, which the browser keeps as well. What needs a real page (the box in the Fit options, the dialog Custom format) is in tests/browser_panels.py. */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
const root = path.join(__dirname, '..');
const run = f => vm.runInThisContext(fs.readFileSync(path.join(root, f), 'utf8'), { filename: f });
const stored = new Map();                                  // what the browser keeps
Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: { getItem: k => stored.has(k) ? stored.get(k) : null, setItem: (k, v) => { stored.set(k, String(v)); }, removeItem: k => { stored.delete(k); } } });
['js/core/namespace.js', 'js/core/units.js', 'js/core/elements.js', 'js/core/circuit.js', 'js/core/linalg.js', 'js/core/fit.js',
 'js/core/globalfit.js', 'js/core/dataops.js', 'js/core/drt.js', 'js/core/kk.js', 'js/core/modelrank.js', 'js/io/readers.js', 'js/io/writers.js', 'js/state.js'].forEach(run);
const Y = globalThis.Y;
let passed = 0, failed = 0;
async function test(name, fn) { try { await fn(); passed++; console.log('ok ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n  ' + (e && e.stack || e).toString().slice(0, 1200)); } }
const arr = Array.from, grid = (a, b, n) => arr({ length: n }, (_, k) => 10 ** (Math.log10(a) + (Math.log10(b) - Math.log10(a)) * k / (n - 1)));
let seed = 7; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return (seed + .5) / 4294967296; }, gauss = () => Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());
// a spectrum of the circuit with the values v, with a noise of so many % of |Z|
function make(cdc, v, f, noise) {
  const z = Y.circuit.impedance(Y.circuit.compile(Y.circuit.parse(cdc)), f, Float64Array.from(v)), s = f.map((_, k) => Math.hypot(z.re[k], z.im[k]) * (noise || 0) / 100);
  return { name: 'a', f, zr: f.map((_, k) => z.re[k] + s[k] * gauss()), zi: f.map((_, k) => z.im[k] + s[k] * gauss()), mask: new Uint8Array(f.length) };
}
// a circuit with the limits and the start values of its elements, all parameters fitted
function setup(code) {
  const prog = Y.fit.getProg(Y.circuit.compile(Y.circuit.parse(code)).cdc), np = prog.names.length, lo = new Float64Array(np), hi = new Float64Array(np), def = new Float64Array(np);
  prog.params.forEach((pp, j) => { const d = Y.paramDefault(pp.kind, pp.pi); lo[j] = d.min; hi[j] = d.max; def[j] = d.def; });
  return { cdc: prog.cdc, prog, np, lo, hi, def, fit: new Uint8Array(np).fill(1) };
}
const job = (s, d, p, more) => Object.assign({ id: 0, cdc: s.cdc, f: Float64Array.from(d.f), zr: Float64Array.from(d.zr), zi: Float64Array.from(d.zi), p: Float64Array.from(p), fit: s.fit, lo: s.lo, hi: s.hi,
                                               method: 'TRDL', weight: 'mod2', maxIter: 2500, tol: 1e-12 }, more);
const ARCS = 'R(RQ)(RQ)', TRUE = [10, 60, 1e-4, .9, 90, 3e-3, .88];

(async function () {
  // ---------------------------------------------------------------- Y.fit
  await test('the second try is for a fit that looks wrong, the thorough search for every fit', () => {
    const s = setup(ARCS); seed = 3; const d = make(ARCS, TRUE, grid(1e6, .01, 61), .3);
    const plain = Y.fit.run(job(s, d, TRUE)), second = Y.fit.run(job(s, d, TRUE, { again: true })), all = Y.fit.run(job(s, d, TRUE, { again: 'always' }));
    assert(plain.ok && /^converged/.test(plain.msg), plain.msg); assert.equal(Y.fit.suspect(job(s, d, TRUE), plain), false);
    assert.equal(second.again, undefined); assert.equal(second.msg, plain.msg);
    assert.equal(all.again, 'same'); const m = /^(.*); no better fit from (\d+) other starts$/.exec(all.msg); assert(m && m[1] === plain.msg && +m[2] >= Y.fit.MORE_TRIES, all.msg);
    assert.deepEqual(arr(all.p), arr(plain.p)); assert.equal(Y.fit.parts(all.msg).tried, 'no better fit from ' + m[2] + ' other starts'); assert.equal(Y.fit.status(all.msg), 'ok');
    // from the start values of the elements the fit ends in a wrong minimum, which shows: both find the right one, and say what the values given led to
    const off = Y.fit.run(job(s, d, s.def)); assert(off.ok && off.chi2w > 10 * plain.chi2w, 'the test needs a first fit that goes wrong');
    for (const again of [true, 'always']) {
      const r = Y.fit.run(job(s, d, s.def, { again })); assert.equal(r.again, 'better', String(again)); assert(r.chi2w < plain.chi2w * 1.001, String(again));
      assert.match(r.msg, /^converged[^;]*; found from other start values \(those given led to a misfit of [\d.]+ %\)$/); assert(r.p[2] < r.p[5], 'the faster arc is in the first place, as at the start');
    }
    // nothing to fit: nothing to search
    const none = Y.fit.run(job(s, d, TRUE, { again: 'always', fit: new Uint8Array(s.np) })); assert.equal(none.again, undefined); assert.match(none.msg, /^no free parameters/);
    assert.deepEqual([Y.fit.TRIES, Y.fit.MORE_TRIES, Y.fit.BETTER, Y.fit.SHORT], [16, 64, 10, 30]);
  });
  await test('a fit that stopped at the iteration limit is tried again, but not with a limit of 30 or fewer, which is the way to follow a fit step by step', () => {
    const s = setup(ARCS); seed = 102; const t = TRUE.map((v, j) => j === 3 || j === 6 ? v : v * 10 ** (2 * rnd() - 1)), d = make(ARCS, t, grid(1e6, .01, 61), .3);
    for (const again of [true, 'always']) {
      const low = Y.fit.run(job(s, d, s.def, { maxIter: Y.fit.SHORT, again })); assert.equal(low.msg, 'iteration limit reached'); assert.deepEqual([low.again, low.iter], [undefined, 30], String(again));
      const high = Y.fit.run(job(s, d, s.def, { maxIter: Y.fit.SHORT + 10, again })); assert.equal(high.again, 'better', String(again)); assert.match(high.msg, /^converged.*; found from other start values \(those given led to a misfit of [\d.]+ %\)$/);
    }
    const at = n => { const j = job(s, d, s.def, { maxIter: n }), r = Y.fit.run(j); assert.match(r.msg, /^iteration limit/); return Y.fit.suspect(j, r); };
    assert.deepEqual([at(30), at(31), at(40)], [false, true, true]);
  });
  await test('a fit in a wrong minimum that does not look wrong is found by the thorough search only', () => {
    // three arcs: spectrum 27 of the series that the numbers in js/core/fit.js were measured with. From the start values taken from the data the fit ends with
    // a misfit of 0.81 % at a noise of 0.78 %: nothing to suspect, and χ² is 1.2 times that of the best minimum
    const s = setup('R(RQ)(RQ)(RQ)'), f = arr(Y.dataops.logspace(1e6, 1e-2, 81)), lu = (a, b) => Math.exp(Math.log(a) + (Math.log(b) - Math.log(a)) * rnd()), un = (a, b) => a + (b - a) * rnd();
    const arc = tau => { const R = lu(10, 1e4), n = un(.7, 1); return [R, Math.pow(tau, n) / R, n]; }; let t, d; seed = 4242;
    for (let i = 0; i < 28; i++) {
      const t1 = lu(1e-5, 1e-4), t2 = t1 * lu(5, 100), t3 = t2 * lu(5, 100); t = [lu(1, 100)].concat(arc(t1), arc(t2), arc(t3));
      const z = Y.circuit.impedance(s.prog, Float64Array.from(f), Float64Array.from(t)); d = { f, zr: [], zi: [] };
      f.forEach((_, k) => { const m = Math.hypot(z.re[k], z.im[k]); d.zr.push(z.re[k] + .005 * m * gauss()); d.zi.push(z.im[k] + .005 * m * gauss()); });
    }
    const start = Float64Array.from(Y.dataStarts(s.prog, Float64Array.from(f), Float64Array.from(d.zr), Float64Array.from(d.zi)), (v, j) => v == null ? s.def[j] : v);
    const best = Y.fit.run(job(s, d, t)), second = Y.fit.run(job(s, d, start, { again: true })), all = Y.fit.run(job(s, d, start, { again: 'always' }));
    assert(best.ok && second.ok && all.ok); assert.equal(second.again, undefined, 'it does not look wrong'); assert(second.chi2w > 1.1 * best.chi2w, 'and is: ' + second.chi2w / best.chi2w);
    assert.equal(all.again, 'better'); assert(all.chi2w < 1.001 * best.chi2w, String(all.chi2w / best.chi2w)); assert.match(all.msg, /; found from other start values \(those given led to a misfit of 0\.8\d* %\)$/);
  });
  await test('the short fits of a Nelder–Mead fit are made by the trust-region method, and the minimum that they lead to is fitted to the end by Nelder–Mead', () => {
    // two arcs: spectrum 8 of the series that the numbers in js/core/fit.js were measured with. A Nelder–Mead fit ends at 4.6 times the best χ² from the start
    // values taken from the data and at 22 times from those of the elements, and both look wrong. With short fits by Nelder–Mead as well (30 iterations of a
    // simplex tell little about a start) neither the second try nor the thorough search came further than the 4.6 times
    const s = setup(ARCS), f = arr(Y.dataops.logspace(1e6, 1e-2, 81)), lu = (a, b) => Math.exp(Math.log(a) + (Math.log(b) - Math.log(a)) * rnd()), un = (a, b) => a + (b - a) * rnd();
    const arc = tau => { const R = lu(10, 1e4), n = un(.7, 1); return [R, Math.pow(tau, n) / R, n]; }; let t, d; seed = 4242;
    for (let i = 0; i < 9; i++) {
      const t1 = lu(1e-5, 1e-3), t2 = t1 * lu(5, 1000); t = [lu(1, 100)].concat(arc(t1), arc(t2));
      const z = Y.circuit.impedance(s.prog, Float64Array.from(f), Float64Array.from(t)); d = { f, zr: [], zi: [] };
      f.forEach((_, k) => { const m = Math.hypot(z.re[k], z.im[k]); d.zr.push(z.re[k] + .005 * m * gauss()); d.zi.push(z.im[k] + .005 * m * gauss()); });
    }
    const data = Float64Array.from(Y.dataStarts(s.prog, Float64Array.from(f), Float64Array.from(d.zr), Float64Array.from(d.zi)), (v, j) => v == null ? s.def[j] : v), best = Y.fit.run(job(s, d, t));
    assert(best.ok && /^converged/.test(best.msg), best.msg);
    for (const start of [data, s.def]) {
      const j = job(s, d, start, { method: 'NM' }), first = Y.fit.run(j);
      assert(first.ok && first.chi2w > 4 * best.chi2w && Y.fit.suspect(j, first), 'the test needs a first fit that goes wrong, and looks so');
      for (const again of [true, 'always']) {
        const r = Y.fit.run(job(s, d, start, { method: 'NM', again })); assert.equal(r.again, 'better', String(again)); assert(r.chi2w < 1.001 * best.chi2w, again + ': ' + r.chi2w / best.chi2w);
        assert.match(r.msg, /^converged: simplex collapsed; found from other start values \(those given led to a misfit of [\d.]+ %\)$/);      // the end of a Nelder–Mead fit
      }
    }
  });
  await test('equal parts of the circuit come back in the order of the start values, and places says where each value comes from', () => {
    const s = setup(ARCS), a = [10, 60, 1e-6, .9, 90, 3e-3, .88], b = [10, 90, 3e-3, .88, 60, 1e-6, .9], same = [0, 1, 2, 3, 4, 5, 6], f = Float64Array.from(grid(1e6, .01, 61));
    const j = more => Object.assign({ cdc: s.cdc, f, lo: s.lo, hi: s.hi, fit: s.fit, p: Float64Array.from(a) }, more), places = (jb, p, tag) => Y.fit.places(jb, s.prog, Float64Array.from(p), tag);
    const got = places(j(), b); assert.deepEqual(arr(got.p), a); assert.deepEqual(got.from, [0, 4, 5, 6, 1, 2, 3]); assert.deepEqual(arr(Y.fit.arrange(j(), s.prog, Float64Array.from(b))), a);
    assert.deepEqual(places(j(), a).from, same); assert.deepEqual(arr(places(j(), a).p), a);
    // parts that are not equal stay where they are: another limit, a value held fixed in one of them, another value held fixed, or what tag says
    const hi = Float64Array.from(s.hi); hi[1] = s.hi[1] / 2; assert.deepEqual(places(j({ hi }), b).from, same);
    assert.deepEqual(places(j({ fit: Uint8Array.from([1, 1, 1, 0, 1, 1, 1]) }), b).from, same); assert.deepEqual(places(j({ fit: Uint8Array.from([1, 1, 1, 0, 1, 1, 0]) }), b).from, same);
    const n = [10, 60, 1e-6, .9, 90, 3e-3, .9]; assert.deepEqual(places(j({ fit: Uint8Array.from([1, 1, 1, 0, 1, 1, 0]), p: Float64Array.from(n) }), [10, 90, 3e-3, .9, 60, 1e-6, .9]).from, [0, 4, 5, 6, 1, 2, 3]);
    assert.deepEqual(places(j(), b, k => k === 3 ? 'x' : '').from, same); assert.deepEqual(places(j(), b, () => '~').from, [0, 4, 5, 6, 1, 2, 3]);
  });

  // ---------------------------------------------------------------- Y.globalFit
  const G = Y.globalFit;
  await test('the other starts of a global fit: the results of the series, and these changed at random inside the limits, the same ones every time', () => {
    const s = setup(ARCS), own = i => [10 + i, 60, 1e-6, [.8, .95, .9][i], 90, 3e-3, .88], f = Float64Array.from(grid(1e5, 1, 5));
    const gj = (shared, fit) => ({ cdc: s.cdc, fit: Uint8Array.from(fit || [0, 1, 1, 1, 1, 1, 1]), shared: Uint8Array.from(shared), lo: s.lo, hi: s.hi, weight: 'mod2', method: 'LMB', maxIter: 99, tol: 1e-9,
                                   sets: [0, 1, 2].map(i => ({ id: 'd' + i, f, zr: f, zi: f, p: Float64Array.from(own(i)) })) });
    const values = [Float64Array.from([1, 50, 2e-6, .7, 80, 1e-3, .8]), null, Float64Array.from([2, 70, 4e-6, .75, 100, 2e-3, .9])];
    const jb = gj([0, 0, 0, 1, 0, 0, 0]), list = G.others(jb, values), ps = k => list[k].sets.map(x => arr(x.p));
    assert.equal(list.length, 1 + G.STARTS); assert.equal(G.STARTS, 8);
    // the first: the values of the series for what is fitted; what is held fixed stays, as do the values of a dataset without a result; a shared parameter starts from the median of the datasets
    assert.deepEqual(ps(0), [[10, 50, 2e-6, .75, 80, 1e-3, .8], [11, 60, 1e-6, .75, 90, 3e-3, .88], [12, 70, 4e-6, .75, 100, 2e-3, .9]]);
    assert.deepEqual(G.others(gj([0, 0, 0, 1, 0, 0, 0]), [values[0], null, null])[0].sets.map(x => x.p[3]), [.9, .9, .9], 'of .7, .95 and .9');
    assert.deepEqual(G.others(gj([0, 0, 0, 1, 0, 0, 0]), [null, null, null])[0].sets.map(x => arr(x.p)), [0, 1, 2].map(i => { const p = own(i); p[3] = .9; return p; }));
    // they are candidates: they stop at a χ² step of 1e-6, or at the tolerance of the fit when that is larger; the rest is as in the job
    assert.equal(G.COARSE, 1e-6);
    assert.deepEqual([1e-3, 1e-6, 1e-12, 0, undefined].map(tol => G.others(Object.assign(gj([0, 0, 0, 1, 0, 0, 0]), { tol }), values).map(o => o.tol)), [1e-3, 1e-6, 1e-6, 1e-6, 1e-6].map(t => new Array(9).fill(t)));
    list.forEach((o, k) => {
      assert.deepEqual([o.cdc, o.method, o.maxIter, o.tol, o.weight, o.fit, o.shared, o.lo, o.hi], [jb.cdc, 'LMB', 99, 1e-6, 'mod2', jb.fit, jb.shared, jb.lo, jb.hi]);
      o.sets.forEach((x, i) => {
        assert.deepEqual([x.id, x.f, x.zr], ['d' + i, f, f]); assert.equal(x.p[0], 10 + i, 'held fixed'); assert.equal(x.p[3], o.sets[0].p[3], 'one value of a shared parameter');
        x.p.forEach((v, q) => assert(v >= s.lo[q] && v <= s.hi[q], 'start ' + k + ', dataset ' + i + ', parameter ' + q + ': ' + v));
      });
    });
    assert.deepEqual(jb.sets.map(x => arr(x.p)), [0, 1, 2].map(own), 'the job itself stays as it is');
    // the changes: by a factor of up to e, exponents by up to 0.05; never the same twice, and the same again at the next call
    const free = gj([0, 0, 0, 0, 0, 0, 0], [1, 1, 1, 1, 1, 1, 1]), l2 = G.others(free, values), base = l2[0].sets.map(x => arr(x.p)); let moved = 0;
    l2.slice(1).forEach(o => o.sets.forEach((x, i) => x.p.forEach((v, q) => {
      if (q === 3 || q === 6) assert(Math.abs(v - base[i][q]) <= .05 + 1e-12, 'exponent ' + v + ' from ' + base[i][q]); else assert(Math.abs(Math.log(v / base[i][q])) <= 1 + 1e-12, v + ' from ' + base[i][q]);
      if (v !== base[i][q]) moved++;
    })));
    assert(moved > .9 * 8 * 3 * 7, moved + ' values changed'); assert.equal(new Set(l2.map(o => o.sets.map(x => arr(x.p)).join())).size, 9);
    assert.deepEqual(G.others(free, values).map(o => o.sets.map(x => arr(x.p))), l2.map(o => o.sets.map(x => arr(x.p))));
    // a value at its limit stays inside it
    const edge = G.others(gj([0, 0, 0, 0, 0, 0, 0], [1, 1, 1, 1, 1, 1, 1]), [0, 1, 2].map(() => Float64Array.from([s.hi[0], s.lo[1], 1e-6, s.hi[3], 90, 3e-3, s.lo[6]])));
    edge.forEach(o => o.sets.forEach(x => x.p.forEach((v, q) => assert(v >= s.lo[q] && v <= s.hi[q]))));
  });
  await test('of the global fits from other starts the one from the values given stays unless another is clearly better, and equal arcs keep their places', () => {
    const s = setup(ARCS), a = [10, 60, 1e-6, .9, 90, 3e-3, .88], b = [10, 90, 3e-3, .88, 60, 1e-6, .9], f = Float64Array.from(grid(1e6, .01, 61));
    const jb = shared => ({ cdc: s.cdc, fit: s.fit, shared: Uint8Array.from(shared || [0, 0, 0, 1, 0, 0, 1]), lo: s.lo, hi: s.hi, sets: [0, 1].map(i => ({ id: i, f, p: Float64Array.from(a) })) });
    const res = (chi2w, more) => Object.assign({ ok: true, msg: 'converged: χ² change below the tolerance', chi2w, chi2red: 1,
      sets: [0, 1].map(i => ({ id: i, p: Float64Array.from(a, v => v * (1 + i)), se: Float64Array.from([1, 2, 3, 4, 5, 6, 7]), atBound: Uint8Array.from([0, 1, 0, 0, 0, 0, 0]) })) }, more);
    const best = (first, list, shared) => G.best(jb(shared), first, list), no = { ok: false, msg: 'the fit gave no result' };
    // not better by more than 10 χ²red: the first stays, and says of how many starts
    let first = res(100), got = best(first, [null, no, res(95), res(90.5)]); assert.equal(got, first); assert.equal(got.tried, 'no better fit from 4 other starts'); assert.equal(Y.fit.parts(got.msg + '; ' + got.tried).tried, got.tried);
    first = res(100); const far = res(85, { chi2red: 2 }); assert.equal(best(first, [far]), first, 'the threshold is that of the other fit');
    // clearly better: it takes the place, with what the values given led to
    for (const [chi2w, text] of [[89, 'a χ² larger by 12 %'], [40, 'a χ² 2.5 times as large'], [1e-300, 'a χ² 1e+302 times as large'], [0, 'a larger χ²']]) {
      const other = res(chi2w, { chi2red: chi2w / 100 }); got = best(res(100), [null, other]); assert.equal(got, other); assert.equal(got.tried, 'found from other start values (those given led to ' + text + ')');
      assert.equal(Y.fit.parts(got.msg + '; ' + got.tried).tried, got.tried, 'the Parameters panel finds it in the message');
    }
    // in their order: the results of the series come before those from values changed at random, and a later one must be clearly better than the one that stays
    const l = [res(80), res(75), res(60)]; assert.equal(best(res(100), l), l[2]); assert.equal(best(res(100), l.slice(0, 2)), l[0]); assert.equal(best(res(100), [l[1], l[0]]), l[1]);
    // values that led to no end or to no result: anything better stays
    const open = res(100, { msg: 'iteration limit reached' }), near = res(99.5); assert.equal(best(open, [near]), near); assert.equal(near.tried, 'found from other start values (those given led to a χ² larger by 0.5 %)');
    const any = res(500); assert.equal(best(no, [null, any]), any); assert.equal(any.tried, 'found from other start values (those given led to no result)');
    const none = { ok: false, msg: 'x' }; assert.equal(best(none, [null, no]), none); assert.equal(none.tried, undefined);
    // the arcs of the result that takes the place: in the order of the start values of the first dataset, by the same exchange in every dataset, with their errors and marks
    const turned = res(10, { sets: [0, 1].map(i => ({ id: i, p: Float64Array.from(b, v => v * (1 + i)), se: Float64Array.from([1, 5, 6, 7, 2, 3, 4]), atBound: Uint8Array.from([0, 0, 0, 0, 1, 0, 0]) })) });
    got = best(res(100), [turned]); assert.equal(got, turned);
    got.sets.forEach((x, i) => { assert.deepEqual(arr(x.p), a.map(v => v * (1 + i))); assert.deepEqual(arr(x.se), [1, 2, 3, 4, 5, 6, 7]); assert.deepEqual(arr(x.atBound), [0, 1, 0, 0, 0, 0, 0]); });
    // not when one arc shares what the other does not, or holds fixed in some dataset what the other fits
    const kept = () => res(10, { sets: [0, 1].map(i => ({ id: i, p: Float64Array.from(b), se: Float64Array.from(b), atBound: new Uint8Array(7) })) });
    assert.deepEqual(arr(best(res(100), [kept()], [0, 0, 0, 1, 0, 0, 0]).sets[1].p), b); assert.deepEqual(arr(best(res(100), [kept()], [0, 1, 0, 0, 1, 0, 0]).sets[1].p), a);
    // the candidate that took the place is fitted to the end: from its values, with the tolerance and the limit of the fit
    const j2 = Object.assign(jb(), { tol: 1e-12, maxIter: 77 }), cand = res(40, { iter: 30 }), was = j2.sets.map(x => arr(x.p)), end = G.toEnd(j2, cand);
    assert.deepEqual([end.tol, end.maxIter, end.cdc, end.fit, end.shared], [1e-12, 77, j2.cdc, j2.fit, j2.shared]); assert.deepEqual(end.sets.map(x => [x.id, x.f, arr(x.p)]), [0, 1].map(i => [i, f, arr(cand.sets[i].p)]));
    assert.deepEqual(j2.sets.map(x => arr(x.p)), was, 'the job itself stays as it is'); assert.notEqual(end.sets[0].p, cand.sets[0].p);
    // its result stays, with the iterations of both and with what the values given led to; the arcs in the order of the start values again
    const top = () => { const t = res(40, { iter: 30 }); t.tried = 'x'; return t; };
    let done = res(32, { iter: 12, sets: turned.sets.map(x => ({ id: x.id, p: Float64Array.from(x.p), se: Float64Array.from(x.se), atBound: Uint8Array.from(x.atBound) })) }); got = G.ended(jb(), res(100), top(), done);
    assert.equal(got, done); assert.equal(got.iter, 42); assert.equal(got.tried, 'found from other start values (those given led to a χ² 3.13 times as large)');
    got.sets.forEach((x, i) => { assert.deepEqual(arr(x.p), a.map(v => v * (1 + i))); assert.deepEqual(arr(x.se), [1, 2, 3, 4, 5, 6, 7]); });
    done = res(40, { iter: 1 }); assert.equal(G.ended(jb(), res(100), top(), done), done, 'no worse: it stays');
    done = res(40 * (1 + 7e-16), { iter: 7 }); assert.equal(G.ended(jb(), res(100), top(), done), done, 'a fit that had nothing left to gain ends at the same χ² but for its last digits');
    // a fit to the end that gave nothing, or a larger χ²: the candidate stays as it is
    for (const bad of [null, undefined, no, res(40.001), res(NaN)]) { const t = top(); assert.equal(G.ended(jb(), res(100), t, bad), t); assert.deepEqual([t.tried, t.iter], ['x', 30]); }
  });

  // ---------------------------------------------------------------- commands, with a page that has only the status bar and the pool of the program, on the main thread
  const said = [], lines = [], progress = []; let stopAt = null, mode = 'single';
  globalThis.document = { getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], addEventListener() {} }; globalThis.requestAnimationFrame = () => 0; globalThis.window = { addEventListener() {} };
  Y.ui = { guard: f => f, fault(e) { throw e; }, esc: String, sup: String, able() {}, offerUndo() {}, offer() {}, status() {}, log: (t, k) => { lines.push([t, k]); }, logEntries: () => [], logRestore() {}, logLoad() {}, confirm: async () => true,
           readText: async f => f.text, sentence: t => { t = t.charAt(0).toUpperCase() + t.slice(1); return /[.!?…]$/.test(t) ? t : t + '.'; }, parseNum: Number, toast: (t, k) => { said.push([t, k]); lines.push([t, k]); },
           progress: (done, total) => { progress.push([done, total]); if (stopAt != null && done >= stopAt) { stopAt = null; Y.cmd.stop(); } } };
  Y.plots = { fmtF: f => f + ' Hz', refresh() {}, reframe() {} }; Y.app = { fitMode: () => mode, side: () => 'params', showSide() {} }; Y.modelEditor = { takeTyped: () => true, typed: () => false };
  { const warn = console.warn; console.warn = () => {}; globalThis.Worker = undefined; run('js/workers.js'); assert.equal(Y.pool.usingWorkers(), false); console.warn = warn; }
  ['js/history.js', 'js/ui/commands.js'].forEach(run);
  const S = Y.state.S, C = Y.cmd, last = () => said[said.length - 1], calls = [], fitMany = Y.pool.fitMany, fitQueue = Y.pool.fitQueue;
  // what the commands ask of the pool
  Y.pool.fitMany = (jobs, one, told, o) => { calls.push({ kind: 'many', jobs, o }); return fitMany(jobs, one, told, o); };
  Y.pool.fitQueue = (next, one, o) => { const tasks = []; calls.push({ kind: 'queue', tasks }); return fitQueue(() => { const l = next(); if (l) tasks.push(...l); return l; }, one, o); };
  Y.pool.globalFit = job => { calls.push({ kind: 'global', job }); return { global: true, promise: Promise.resolve(G.run(job)), cancel: () => false }; };
  S.settings.decimal = 'point';
  // N spectra in which two arcs move by a factor of 1000 along the list, all with the values of dataset k, which is the one shown, or each with its own (k null)
  const N = 8, values = i => { const t = 10 ** (-3 * i / (N - 1)); return [10, 60, 1e-4 * t, .9, 90, 3e-3 * t, .88]; };
  function series(k) {
    Y.state.clearAll(); Y.state.setModel(Y.circuit.parse(ARCS)); seed = 500;
    const l = Y.state.addDatasets(arr({ length: N }, (_, i) => Object.assign(make(ARCS, values(i), grid(1e6, .1, 50), .3), { name: 's' + i }))), nm = Y.state.names();
    l.forEach((d, i) => nm.forEach((p, j) => { d.p[p] = values(k == null ? i : k)[j]; d.fit[p] = true; })); Y.state.selectIds(l.map(d => d.id)); Y.state.setFocus(l[k || 0].id);
    said.length = lines.length = progress.length = calls.length = 0; return l;
  }
  const searched = l => l.filter(d => /; (no better fit from \d+ other starts|found from other start values \([^)]*\))$/.test(d.stats.msg)).map(d => d.name).join();
  await test('Individual: with the Thorough search every fit is tried from other start values and the message says so; not when it is off, nor with a limit of 30 iterations or fewer', async () => {
    assert.equal(S.thorough, true, 'on when the program starts'); assert.equal(Y.state.thoroughNow(), true); const every = 's0,s1,s2,s3,s4,s5,s6,s7';
    let l = series(null); await C.fitSelected(); assert.match(last()[0], /^Fitted 8 of 8 datasets in .* s, with the thorough search: 8 converged\.$/); assert.equal(last()[1], 'ok'); assert.equal(searched(l), every);
    assert(calls[0].jobs.every(j => j.again === 'always')); l.forEach(d => assert.match(d.stats.msg, /^converged[^;]*; no better fit from \d+ other starts$/));
    Y.state.selectIds([l[2].id]); await C.fitSelected(); assert.match(last()[0], /^Fit of s2: misfit [\d.]+ % of \|Z\| \(noise of the points [^)]+\), .*, converged[^;]*; no better fit from \d+ other starts\.$/); assert.equal(last()[1], 'ok');
    // from the values of the last dataset, which are far from the others: all end in the right minimum, and the message counts those that the values given did not lead to
    l = series(N - 1); await C.fitSelected(); assert.match(last()[0], /, with the thorough search: 8 converged; for \d of them other start values than those given led to a better minimum\.$/);
    const ref = series(null); await C.fitSelected(); l.forEach((d, i) => assert(d.stats.chi2w < ref[i].stats.chi2w * 1.001, d.name));
    // off: only a fit that looks wrong is tried again (here the one whose misfit is above 1.1 times the scatter of its points)
    const b = Y.state.bounds(), wrong = () => l.filter(d => Y.fit.suspect(Y.state.jobFor(d, b), Y.fit.run(Y.state.jobFor(d, b)))).map(d => d.name).join();
    try {
      Y.state.setThorough(false); l = series(null); const looks = wrong(); assert.notEqual(looks, every); await C.fitSelected(); assert.match(last()[0], /^Fitted 8 of 8 datasets in .* s: 8 converged\.$/); assert.equal(searched(l), looks); assert(calls[0].jobs.every(j => j.again === true));
      // on, with a limit that is for following a fit step by step: as off
      Y.state.setThorough(true); S.settings.maxIter = 30; assert.equal(Y.state.thoroughNow(), false); l = series(null); await C.fitSelected(); assert.match(last()[0], /^Fitted 8 of 8 datasets in .* s: 8 converged\.$/); assert.equal(searched(l), looks);
      S.settings.maxIter = 31; assert.equal(Y.state.thoroughNow(), true);
    } finally { Y.state.setThorough(true); S.settings.maxIter = 2500; }
  });
  await test('Series: the Thorough search is for the dataset that is fitted first; the others start from their neighbours, and are tried again only when they look wrong', async () => {
    let l = series(3); await C.fitSelected(true); assert.match(last()[0], /^Fitted 8 of 8 datasets in .* s, from neighbour to neighbour, beginning at "s3": 8 converged[.;]/); assert(searched(l).split(',').includes('s3'), searched(l));
    assert.equal(calls[0].kind, 'queue'); assert.deepEqual(calls[0].tasks.map(t => t.job.again).filter(a => a === 'always'), ['always']); assert.deepEqual([calls[0].tasks[0].i, calls[0].tasks[0].job.again], [3, 'always']);
    const ref = series(null); await C.fitSelected(); l.forEach((d, i) => assert(d.stats.chi2w < ref[i].stats.chi2w * 1.001, d.name));
    try { Y.state.setThorough(false); l = series(3); await C.fitSelected(true); assert(!searched(l).split(',').includes('s3'), 'a first fit that looks right is not tried again: ' + searched(l)); assert.deepEqual(calls[0].tasks.map(t => t.job.again).filter(a => a === 'always'), []); }
    finally { Y.state.setThorough(true); }
  });
  await test('Global: with the Thorough search the datasets are fitted as a series first, and the global fit is made from their results and from other values as well', async () => {
    const shareN = () => Y.state.names().forEach(nm => Y.state.setShared(nm, /_n$/.test(nm))), chi = l => l[0].stats.globalChi2red, total = N + G.STARTS + 3; mode = 'global';
    // the best minimum: from the true values, without the search
    Y.state.setThorough(false); let l = series(null); shareN(); await C.globalFit(); const ref = chi(l); assert.match(last()[0], /^Global fit of 8 datasets: 2 shared and 5 local parameters, χ²red /); assert(!/other start/.test(last()[0])); assert.equal(searched(l), '');
    assert.deepEqual(calls.map(c => c.kind), ['global']); assert.deepEqual(progress[0], [0, -1]);
    // all datasets with the values of the fifth: the fit from these values ends far from it
    l = series(4); shareN(); await C.globalFit(); const plain = chi(l); assert(plain > 100 * ref, 'the test needs a global fit that goes wrong: ' + plain / ref);
    // with the search it ends in the best minimum, and says what the values given led to
    Y.state.setThorough(true); l = series(4); shareN(); const given = l.map(d => JSON.stringify(d.p)), steps = Y.history.count(); await C.globalFit();
    assert(chi(l) < ref * 1.001, 'χ²red ' + chi(l) + ', the best ' + ref); assert.equal(searched(l), 's0,s1,s2,s3,s4,s5,s6,s7'); assert.equal(Y.history.count(), steps + 1, 'one restore point');
    assert.equal(said[0][0], 'Global fit of 8 datasets by Levenberg–Marquardt (bounded), with the thorough search, running…');
    assert.match(last()[0], /^Global fit of 8 datasets: 2 shared and 5 local parameters, χ²red [^,]+, \d+ iterations, converged[^;]*; found from other start values \(those given led to a χ² \d+ times as large\)\. Fit flags of s4 used for all\.$/); assert.equal(last()[1], 'ok');
    l.forEach(d => { assert(d.stats.global && d.stats.ok); assert.equal(Y.fit.parts(d.stats.msg).tried, Y.fit.parts(l[0].stats.msg).tried); assert(d.p.Q1 < d.p.Q2, 'the faster arc is in the first place, as in the values given'); assert.equal(d.p.Q1_n, l[0].p.Q1_n); });
    // what was asked of the pool: the fits one by one in the order of the list, beginning at the dataset shown, then the global fits side by side, then the
    // candidate that took the place, fitted to the end
    assert.deepEqual(calls.map(c => c.kind), ['queue', 'many', 'many']); const first = calls[0].tasks[0], many = calls[1], end = calls[2];
    assert.deepEqual([many.jobs[0].tol, many.jobs.slice(1).map(j => j.tol)], [S.settings.tol, new Array(G.STARTS + 1).fill(G.COARSE)], 'the candidates stop sooner'); assert(S.settings.tol < G.COARSE);
    assert.deepEqual([end.jobs.length, end.jobs[0].tol, end.jobs[0].maxIter, end.o.module, end.o.workerCount], [1, S.settings.tol, S.settings.maxIter, 'globalFit', undefined]);
    assert.deepEqual(end.jobs[0].sets.map(x => x.id), many.jobs[0].sets.map(x => x.id));
    assert(many.jobs.slice(1).some(j => j.sets.every((x, i) => Math.abs(Math.log(x.p[2] / end.jobs[0].sets[i].p[2])) < 3)), 'it starts from the values of a candidate');
    assert.deepEqual([first.i, first.job.id, first.job.again, first.job.method], [4, l[4].id, 'always', 'TRDL']); assert.deepEqual(calls[0].tasks.map(t => t.job.again).filter(a => a === 'always').length, 1);
    assert.equal(many.o.module, 'globalFit'); assert(many.o.workerCount >= 1 && many.o.workerCount <= Y.pool.size()); assert.equal(many.jobs.length, G.STARTS + 2);
    assert.deepEqual(many.jobs[0].sets.map(x => x.id), [l[4].id].concat(l.filter(d => d !== l[4]).map(d => d.id)), 'the dataset shown is the first of the job');
    assert.deepEqual(many.jobs[0].sets.map(x => JSON.stringify(Y.state.names().reduce((o, nm, j) => { o[nm] = x.p[j]; return o; }, {}))), [given[4]].concat(given.filter((_, i) => i !== 4)), 'the first job is the fit from the values given');
    assert(many.jobs.slice(1).every(j => j.sets.every(x => x.p[3] === j.sets[0].p[3] && x.p[6] === j.sets[0].p[6])), 'shared parameters start from one value');
    many.jobs[1].sets.forEach(x => { const i = l.findIndex(d => d.id === x.id); assert(Math.abs(Math.log(x.p[2] / values(i)[2])) < .5 && Math.abs(Math.log(x.p[5] / values(i)[5])) < .5, 'the second job starts from the results of the series: s' + i); });
    assert.deepEqual(progress[0], [0, total]); assert(progress.some(p => p[0] === total && p[1] === total)); assert.deepEqual(progress[progress.length - 1], [0, 0]);
    assert(progress.slice(0, -1).every((p, i, all) => !i || p[0] >= all[i - 1][0]), 'the bar never goes back');
    // one Undo takes the fit back
    C.undo(); assert.deepEqual(l.map(d => JSON.stringify(Y.state.byId(d.id).p)), given); assert(S.datasets.every(d => !d.stats));
    // good values: the fit from them stays, and the message says that nothing better was found
    l = series(null); shareN(); await C.globalFit(); assert(Math.abs(chi(l) / ref - 1) < 1e-6); assert.match(last()[0], /; no better fit from 9 other starts\. Fit flags of s0 used for all\.$/); assert.equal(searched(l), 's0,s1,s2,s3,s4,s5,s6,s7');
    assert.deepEqual(calls.map(c => c.kind), ['queue', 'many'], 'nothing to fit to the end'); assert(progress.some(p => p[0] === total - 1 && p[1] === total) && !progress.some(p => p[0] === total));
    // Stop while the datasets are fitted one by one, and while the global fits run: nothing is changed, and the program is free again
    // (the last: when the candidate has been fitted to the end)
    for (const at of [2, N + 1, total]) {
      l = series(4); shareN(); const was = Y.history.count(); stopAt = at; await C.globalFit(); assert.deepEqual(last(), ['Global fit stopped; the parameters are unchanged.', 'info'], 'stop at ' + at);
      assert.deepEqual(l.map(d => JSON.stringify(d.p)), given); assert(l.every(d => !d.stats)); assert.deepEqual([S.busy, Y.history.count(), C.why('stop')], [false, was, 'Nothing that can be stopped is running.']);
      assert.equal(calls.length, at === total ? 3 : at > N ? 2 : 1);
    }
    // a limit of 30 iterations or fewer: one fit from the values given, as without the search
    S.settings.maxIter = 5; l = series(4); shareN(); await C.globalFit(); assert.deepEqual(calls.map(c => c.kind), ['global']); assert.match(last()[0], /, 5 iterations, iteration limit reached\. Fit flags/); assert.equal(searched(l), ''); S.settings.maxIter = 2500;
    // the method of the fits one by one: without bounds when the global fit has none
    Y.state.setSetting('method', 'LM'); l = series(null); shareN(); await C.globalFit(); assert.deepEqual([calls[0].tasks[0].job.method, calls[1].jobs[0].method], ['LM', 'LM']); Y.state.setSetting('method', 'TRDL');
    mode = 'single'; Y.state.names().forEach(nm => Y.state.setShared(nm, false));
  });
  await test('the switch of the search: on at the start, remembered by the browser and by nothing else, and switched by the command thorough', () => {
    const told = []; Y.bus.on('fitmode', () => told.push(S.thorough));
    Y.state.setThorough(false); assert.deepEqual([S.thorough, stored.get('yappari.thorough'), told.pop()], [false, 'false', false]); assert.equal(Y.state.thoroughNow(), false);
    S.thorough = true; Y.state.restore(); assert.equal(S.thorough, false, 'off as the browser kept it');
    for (const v of [null, 'true', '"off"', '0', '{', '']) { if (v == null) stored.delete('yappari.thorough'); else stored.set('yappari.thorough', v); S.thorough = false; Y.state.restore(); assert.equal(S.thorough, true, String(v) + ': anything else than a kept off is on'); }
    Y.state.setThorough(1); assert.deepEqual([S.thorough, stored.get('yappari.thorough'), told.pop()], [true, 'true', true]);
    // not a setting, and in no file
    assert(!('thorough' in Y.state.defaults())); Y.state.clearAll(); Y.state.setModel(Y.circuit.parse('R(RC)')); const saved = []; Y.writers.download = (name, text) => saved.push(text);
    C.saveProject(); assert(saved.length === 1 && !/thorough/i.test(saved[0]), 'not in a project');
    // the command
    said.length = 0; C.runCommand('thorough'); assert.equal(S.thorough, false); assert.deepEqual(last(), ['Thorough search off: only a fit that looks like a wrong minimum is tried again from other start values.', 'info']);
    C.runCommand('thorough'); assert.equal(S.thorough, true); assert.deepEqual(last(), ['Thorough search on: every fit is also made from many other start values, and a clearly better result takes its place.', 'info']);
    S.settings.maxIter = 30; C.runCommand('thorough'); C.runCommand('thorough'); assert.equal(last()[0], 'Thorough search on, but not made now: Max iterations is 30 or fewer, which is the way to follow a fit step by step. Raise it in the Fit options to use the search.'); S.settings.maxIter = 2500;
    assert(C.why('thorough') === '' || C.why('thorough') === undefined);
  });

  // ---------------------------------------------------------------- My definitions
  await test('My definitions: File, Auto reads a file by a definition that the browser keeps, and a kept list that cannot be used is told and put right', async () => {
    const N3 = Y.readers.normalizeModern, lab = more => N3(Object.assign({ format_version: 3, reader: 'table', description: 'My lab format', mode: 'single', separator: 'semicolon', comment_prefix: '#', column_freq: 2, column_zr: 3, column_zi: 4,
                                                                       impedance_unit: 'kOhm', detect: { contains: ['#mylab'] } }, more));
    const fs5 = [1e3, 100, 10, 1, .1], file = { name: 'm1.dat', text: '#mylab\n' + fs5.map((f, k) => [k + 1, f, 1 + k / 10, -(.2 + k / 10)].join(';')).join('\n') + '\n' };
    const keep = doc => stored.set('yappari.mydefs', JSON.stringify(doc)), kept = () => JSON.parse(stored.get('yappari.mydefs')), warned = () => lines.filter(m => /^My definitions/.test(m[0]));
    const read = async () => { Y.state.clearAll(); said.length = lines.length = 0; await C.readFiles([file], 'auto'); return S.datasets[0]; }, mine = () => said.some(m => /\(My definitions\)/.test(m[0]));
    // none kept: the file is not read as the definition would
    stored.delete('yappari.mydefs'); let d = await read(); assert(!mine()); assert(!d || d.f[0] !== 1000, 'the second column is not taken for the frequency'); assert.equal(stored.has('yappari.mydefs'), false, 'nothing is written without a reason');
    // kept: read by it, Z in kΩ from the third column
    keep({ version: 1, list: [lab()] }); d = await read(); assert(d, JSON.stringify(said)); assert.deepEqual(arr(d.f), fs5); assert.equal(d.zr[0], 1000); assert(Math.abs(d.zi[4] + 600) < 1e-9, 'Z in kΩ: ' + d.zi[4]);
    assert.match(said[0][0], /^Read 1 dataset \(5 points\) from 1 file: m1\..* Format: My lab format \(My definitions\)\.$/); assert.deepEqual(warned(), []);
    // one without rules of detection is for the dialog only; the one with the higher priority, or with more rules, goes first; of two alike the first of the list
    keep({ version: 1, list: [lab({ detect: null })] }); await read(); assert(!mine());
    const ohm = more => lab(Object.assign({ description: 'In ohm', impedance_unit: 'Ohm' }, more));
    keep({ version: 1, list: [lab(), ohm({ detect: { contains: ['#mylab'], priority: 5 } })] }); d = await read(); assert.deepEqual([d.f[0], d.zr[0]], [1000, 1]); assert.match(said[0][0], /Format: In ohm \(My definitions\)\.$/);
    keep({ version: 1, list: [lab(), ohm({ detect: { contains: ['#mylab'], file_names: ['*.dat'] } })] }); d = await read(); assert.deepEqual([d.f[0], d.zr[0]], [1000, 1]);
    keep({ version: 1, list: [lab(), ohm()] }); d = await read(); assert.deepEqual([d.f[0], d.zr[0]], [1000, 1], 'in the order of their descriptions: In ohm, My lab format'); assert.deepEqual(warned(), []);
    // a list that this version does not write, or that is no list: told once, and an empty list is kept
    for (const doc of [{ version: 2, list: [lab()] }, { list: [lab()] }, { version: 1, list: 'x' }, [lab()], 'x', 7]) {
      keep(doc); await read(); assert(!mine(), JSON.stringify(doc)); const w = warned(); assert.equal(w.length, 1); assert.equal(w[0][1], 'warn');
      assert.equal(w[0][0], 'My definitions, kept by this browser: the list is not one that this version of the program writes, and was emptied. Load the XML files of your definitions again (File, Custom format) and keep them anew.');
      assert.deepEqual(kept(), { version: 1, list: [] }); await read(); assert.deepEqual(warned(), [], 'told once');
    }
    // definitions that cannot be used are named with the reason and leave the list; the others stay
    const good = lab(), old = Object.assign({}, lab({ description: 'Old one' }), { format_version: 2 }), twice = lab({ impedance_unit: 'Ohm' }), noName = lab({ description: '  ' });
    keep({ version: 1, list: [old, good, twice, noName, null, lab({ description: ' Padded ' })] }); d = await read(); assert.equal(d.zr[0], 1000); const w = warned(); assert.equal(w.length, 1);
    assert.match(w[0][0], /^My definitions, kept by this browser: 4 of its 6 definitions cannot be used, and they were removed from the list\. Definition 1 \(Old one\): It has the XML version 2, and this program reads version 3 only\..* Definition 3 \(My lab format\): Its description is there twice\. Definition 4: It has no description\. Definition 5: Not a native definition[^.]*\. Load the XML file of such a definition again \(File, Custom format\) and keep it anew\.$/);
    assert.deepEqual(kept().list.map(x => x.description), ['My lab format', 'Padded']); assert.deepEqual(kept().list[0], JSON.parse(JSON.stringify(good)));
    keep({ version: 1, list: [old] }); await read(); assert.match(warned()[0][0], /^My definitions, kept by this browser: its definition cannot be used, and it was removed from the list\. Definition 1 \(Old one\): /); assert.deepEqual(kept(), { version: 1, list: [] });
    keep({ version: 1, list: [old, noName] }); await read(); assert.match(warned()[0][0], /^My definitions, kept by this browser: none of its 2 definitions can be used, and they were removed from the list\. Definition 1 \(Old one\): /);
    keep({ version: 1, list: [old, good] }); await read(); assert.match(warned()[0][0], /^My definitions, kept by this browser: 1 of its 2 definitions cannot be used, and it was removed from the list\. Definition 1 \(Old one\): /); assert.equal(kept().list.length, 1);
    // more than the list can hold: the first 100 are used
    keep({ version: 1, list: arr({ length: 120 }, (_, i) => lab({ description: 'd' + i, detect: i === 110 ? { contains: ['#mylab'] } : null })) }); await read(); assert(!mine(), 'the 111th is beyond the list'); assert.deepEqual(warned(), []);
    stored.delete('yappari.mydefs');
  });

  console.log(passed + ' of ' + (passed + failed) + ' search checks passed.');
  process.exit(failed ? 1 : 0);
})();
