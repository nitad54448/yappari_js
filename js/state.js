/*  Application state and event bus.
 *  Events: 'datasets' (list changed), 'selection', 'params' (values / fit flags), 'model', 'settings', 'shared' (one shared flag),
 *          'elements' (start values of new elements, by Undo), 'history' (restore points: Undo and Redo),
 *          'data' (points changed: mask, delete, noise ...), 'stats' (fit results), 'busy',
 *          'labels' (frequency labels added or removed), 'fitmode' (Individual, Series or Global chosen, or the thorough search switched), 'limits' (a limit of a parameter),
 *          'saved' (the project was saved, or opened from its file), 'theme' (light or dark switched)
 *
 *  Dataset: { id, name, f, zr, zi (Float64Array), mask (Uint8Array, 1 = left out of fits only, drawn hollow),
 *             p: {name: value}, fit: {name: bool}, stats: null | {...}, calc/curve: cached model values,
 *             read: { unit, k, hand, from, A, L, factor }, null when the data came from no file. unit: the unit in which the numbers of the
 *             file count ('kΩ·cm²'), '' when it names none (they were taken as Ω); k: by how much they were multiplied to give Zr and Zi in Ω,
 *             all included, [2000, 2000]; hand: the user chose this unit (Correct unit of Z); from: what named the unit when the file did not,
 *             'definition' or 'format'; A: the electrode area in cm² (Ω·cm² ÷ A), and L: the thickness in cm (Ω·cm × L / A), only for these units;
 *             factor: the correction factor, when there is one. The object is replaced, never changed: restore points share it,
 *             look: the number that gives its colour and marker }
 *  f is in Hz; zr, zi and their standard deviations are in Ω, and the parameters in the units of elements.js (Ω, F, H, s ...), always.
 *  stats: the result of the last fit. After a global fit it has globalIds, the ids of all the datasets of that fit (one
 *  array for all its results); a project file lists them once per fit (globalFits), as positions among its datasets.
 *  Every dataset holds its own parameter values for the one circuit; limits and the global-fit
 *  "shared" flags are per parameter name, for all datasets (as in Yappari). A limit is { min, max }.
 */
Y.bus = (function () {
  'use strict';
  var handlers = {};
  return {
    on: function (ev, fn) { (handlers[ev] = handlers[ev] || []).push(fn); },
    emit: function (ev, data) {
      (handlers[ev] || []).slice().forEach(function (fn) {
        try { fn(data); } catch (e) { console.error('[' + ev + ']', e); if (Y.ui && Y.ui.fault) Y.ui.fault(e); }      // the other listeners still get it
      });
    }
  };
})();

Y.state = (function () {
  'use strict';
  var LS = 'yappari.';

  function defaults() {
    return { sep: 'auto', decimal: 'local', method: 'TRDL', weight: 'mod2', maxIter: 2500, tol: 1e-12,
             simStart: 1e-3, simEnd: 1e6, simPoints: 128, maxPlots: 60, legendMax: 24,
             nyqEqual: true, nyqSquare: false, plotScale: 'data', plotAuto: true, resid: 'rel', phase: 'deg', view3d: 'nyq', useSigma: false, analysisMasked: false, theme: 'system', contrib: false, contribStacked: false, nyqLegend: true, showLabels: true, schematicValues: true,
             drtMethod: 'tikhonov', drtSource: 'both', drtAuto: true, drtLambda: -1.4, drtIter: Math.log10(5e4), drtX: 'f' };   // drtAuto: λ from the data of each dataset; Gold: 50 000 iterations
  }

  var S = {
    datasets: [], sel: new Set(), anchor: null, focus: null, nextId: 1, simCount: 0, busy: false, fitMode: 'single', thorough: true,
    model: { tree: null, prog: null, cdc: '', limits: {}, shared: {}, version: 0 },
    settings: defaults()
  };

  // ---------------------------------------------------------------- persistence (localStorage)
  function store(key, val) { try { localStorage.setItem(LS + key, JSON.stringify(val)); } catch (e) { /* private mode */ } }
  function load(key) { try { var v = localStorage.getItem(LS + key); return v ? JSON.parse(v) : null; } catch (e) { return null; } }

  function knownMode(v) { return v === 'global' || v === 'series' ? v : 'single'; }
  // The mode of the fit, 'single' (Individual), 'series' or 'global': that of this window, which other windows of the program do not change; the browser
  // remembers the last one chosen for the next start. It is the mode chosen: the one in force is Individual for as long as fewer than two datasets are
  // selected (Y.app.fitMode in js/app.js)
  function setFitMode(mode) {
    S.fitMode = knownMode(mode);
    store('fitmode', S.fitMode); Y.bus.emit('fitmode');
  }
  // Thorough search (Fit options): every fit is also tried from many other start values, whatever it looks like (Y.fit, Y.globalFit). As the mode, it is that of
  // this window, and the browser remembers the last choice for the next start; no project and no settings file holds it. On, unless it was switched off.
  function setThorough(on) {
    S.thorough = !!on;
    store('thorough', S.thorough); Y.bus.emit('fitmode');
  }
  // Is it made in the fits of now? Not with an iteration limit of Y.fit.SHORT or fewer: so low a limit is the way to follow a fit from its own values step
  // by step, and the fits from other values would not come further in so few iterations either (Y.fit, open)
  function thoroughNow() { return S.thorough && S.settings.maxIter > Y.fit.SHORT; }

  // What the browser remembers of the last start. Gives a message for the Log, or ''.
  function restore() {
    var st = load('settings'), lost = [];
    if (st) S.settings = cleanSettings(st);
    S.fitMode = knownMode(load('fitmode'));
    S.thorough = load('thorough') !== false;                 // anything else than a stored "off" is on
    S.settings.plotScale = 'data'; // Always frame newly loaded measurements on startup.
    // The start values and limits of new elements and the limits of the circuit are for Z in Ω. Those kept by another version of the program
    // could be for another unit, and are not used
    var ov = load('elements'), m = load('model');
    if (isObj(ov) && ov.version === ELEMENTS_VERSION) Y.elementOverrides = cleanElementOverrides(ov.elements);
    else if (isObj(ov) && Object.keys(ov).length) { lost.push('start values of new elements'); saveElementOverrides(); }
    if (m && m.cdc) {
      var known = m.version === 3;
      try {
        setModel(Y.circuit.parse(m.cdc), { limits: known ? m.limits : {}, shared: m.shared, quiet: true });
        if (!known) lost.push('parameter limits');
      } catch (e) { /* ignore */ }
    }
    return lost.length ? 'The ' + lost.join(' and the ') + ' that this browser kept are from another version of the program and are not used. If you had changed them, set them again in Settings.' : '';
  }

  // ---------------------------------------------------------------- settings
  // Largest number of points of a simulated or splined spectrum, largest number of Gold iterations (the top of the DRT
  // slider) and range of log10 λ of the DRT. Settings from files and from the browser outside these are not used.
  var LIMITS = { points: 100000, goldIter: 100000, lambdaLog: [-12, 3] };
  function validMaxIter(v) { return Number.isInteger(v) && v >= 1 && v <= 65535; }
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function oneOf() { var a = Array.prototype.slice.call(arguments); return function (v) { return a.indexOf(v) >= 0; }; }
  function intIn(lo, hi) { return function (v) { return Number.isInteger(v) && v >= lo && v <= hi; }; }
  function numIn(lo, hi) { return function (v) { return typeof v === 'number' && v >= lo && v <= hi; }; }
  function positive(v) { return typeof v === 'number' && v > 0 && v < Infinity; }
  // the values each setting may take (the type is checked against the default as well)
  var VALID = {
    sep: oneOf('auto', 'tab', 'space', 'comma', 'semicolon'),
    decimal: oneOf('local', 'point', 'comma'),
    method: function (v) { return own(Y.fit.methods, v); },
    weight: function (v) { return own(Y.fit.weightModes, v); },
    maxIter: validMaxIter, tol: positive, simStart: positive, simEnd: positive,
    simPoints: intIn(2, LIMITS.points), maxPlots: intIn(1, Infinity), legendMax: intIn(0, Infinity),
    plotScale: oneOf('data', 'model', 'both'),
    resid: oneOf('abs', 'rel'), phase: oneOf('deg', 'rad'), theme: oneOf('system', 'light', 'dark'),
    view3d: oneOf('nyq', 'nyqcalc', 'zr', 'zi', 'zrdiff', 'zidiff'),
    drtMethod: oneOf('tikhonov', 'gold'), drtSource: oneOf('both', 're', 'im'), drtX: oneOf('f', 'tau'),
    drtLambda: numIn(LIMITS.lambdaLog[0], LIMITS.lambdaLog[1]), drtIter: numIn(0, Math.log10(LIMITS.goldIter))
  };
  function validSetting(key, v) {
    var d0 = defaults();
    return own(d0, key) && typeof v === typeof d0[key] && !(typeof v === 'number' && !isFinite(v)) && (!own(VALID, key) || VALID[key](v));
  }
  function setSetting(key, val) {
    if (!validSetting(key, val)) return;
    S.settings[key] = val;
    store('settings', S.settings);
    Y.bus.emit('settings', key);
  }
  function replaceSettings(st) { S.settings = cleanSettings(st); store('settings', S.settings); Y.bus.emit('settings', '*'); }
  // light or dark is not one of the settings of that tab: it stays
  function resetSettings() { S.settings = Object.assign(defaults(), { theme: S.settings.theme }); store('settings', S.settings); Y.bus.emit('settings', '*'); }
  function saveElementOverrides() { store('elements', { version: ELEMENTS_VERSION, elements: Y.elementOverrides }); }

  // start value and limits of new elements (Settings): ov = {def, min, max, fit} for parameter i of an element kind,
  // missing values taken from the built-in ones. '' when usable, otherwise what is wrong.
  function elementDefaultProblem(kind, i, ov) {
    var b = Y.elements[kind].params[i], o = ov || {};
    var def = o.def != null ? o.def : b.def, min = o.min != null ? o.min : b.min, max = o.max != null ? o.max : b.max;
    if (!(min < max)) return 'min must be below max';
    if (!(def >= min && def <= max)) return 'the start value must lie between min and max';
    return '';
  }
  // overrides from a settings file or the browser: known kinds, finite numbers, true or false for fit; the numbers of
  // a parameter whose start value and limits do not fit together are dropped (its built-in values apply)
  function cleanElementOverrides(o) {
    var out = {};
    if (!o || typeof o !== 'object' || Array.isArray(o)) return out;
    Object.keys(o).forEach(function (k) {
      if (Y.elementKinds.indexOf(k) < 0 || !Array.isArray(o[k])) return;
      out[k] = o[k].slice(0, Y.elements[k].params.length).map(function (e, i) {
        var r = {};
        if (e && typeof e === 'object') {
          ['def', 'min', 'max'].forEach(function (f) { if (typeof e[f] === 'number' && isFinite(e[f])) r[f] = e[f]; });
          if (elementDefaultProblem(k, i, r)) { delete r.def; delete r.min; delete r.max; }
          if (typeof e.fit === 'boolean') r.fit = e.fit;
        }
        return r;
      });
    });
    return out;
  }
  // settings from a file or from the browser: known keys with the type of their default and a valid value (see
  // VALID) replace those of base (the defaults when omitted); the others are ignored. A value of base that is not valid
  // falls back to the default.
  function cleanSettings(src, base) {
    var st = Object.assign(defaults(), base || {}), d0 = defaults();
    if (src && typeof src === 'object' && !Array.isArray(src)) Object.keys(src).forEach(function (k) {
      if (validSetting(k, src[k])) st[k] = src[k];
    });
    Object.keys(d0).forEach(function (k) { if (!validSetting(k, st[k])) st[k] = d0[k]; });
    return st;
  }

  // ---------------------------------------------------------------- model
  function names() { return S.model.prog ? S.model.prog.names : []; }

  function defaultsFor(pp) { return Y.paramDefault(pp.kind, pp.pi); }

  function remap(ds) {
    var np = {}, nf = {}, prog = S.model.prog, starts = null;
    ds.mem = ds.mem || {};                      // values of parameters that left the circuit
    Object.keys(ds.p).forEach(function (n) { ds.mem[n] = [ds.p[n], ds.fit[n]]; });
    if (prog) prog.params.forEach(function (pp, j) {
      if (pp.name in ds.p) { np[pp.name] = ds.p[pp.name]; nf[pp.name] = ds.fit[pp.name]; }
      else if (ds.mem[pp.name]) { np[pp.name] = ds.mem[pp.name][0]; nf[pp.name] = ds.mem[pp.name][1]; }
      else {                                   // a new element starts from the data of this dataset (Y.dataStarts)
        var d = defaultsFor(pp);
        starts = starts || Y.dataStarts(prog, ds.f, ds.zr, ds.zi, ds.mask);
        np[pp.name] = starts[j] != null ? starts[j] : d.def; nf[pp.name] = d.fit;
      }
    });
    ds.p = np; ds.fit = nf;
  }

  // limits of one parameter that can be used: finite numbers, min below max
  function validLimit(L) { return !!L && typeof L === 'object' && typeof L.min === 'number' && typeof L.max === 'number' && isFinite(L.min) && isFinite(L.max) && L.min < L.max; }

  // the circuit with its limits and shared flags is remembered by the browser for the next start (version 3: the limits are for Z in Ω)
  function storeModel() { store('model', { version: 3, cdc: S.model.cdc, limits: S.model.limits, shared: S.model.shared }); }

  // opts: {limits, shared} to restore, quiet: no event. Limits that cannot be used (from the browser ...) are
  // replaced by the defaults of the element.
  function setModel(tree, opts) {
    opts = opts || {};
    var prog = tree ? Y.circuit.compile(tree) : null, old = S.model, limits = {}, shared = {};
    var oldL = isObj(opts.limits) ? opts.limits : old.limits, oldS = isObj(opts.shared) ? opts.shared : old.shared;
    if (prog) prog.params.forEach(function (pp) {
      var d = defaultsFor(pp), L = own(oldL, pp.name) ? oldL[pp.name] : null;
      limits[pp.name] = validLimit(L) ? { min: L.min, max: L.max } : { min: d.min, max: d.max };
      shared[pp.name] = own(oldS, pp.name) && oldS[pp.name] != null ? !!oldS[pp.name] : true;
    });
    var same = old.prog && prog && old.prog.cdc === prog.cdc;
    S.model = { tree: tree, prog: prog, cdc: prog ? prog.cdc : '', limits: limits, shared: shared, version: old.version + 1 };
    S.datasets.forEach(function (ds) { remap(ds); if (!same) ds.stats = null; invalidate(ds); });
    storeModel();
    if (!opts.quiet) Y.bus.emit('model');
  }

  function setLimit(name, which, val) {
    var L = S.model.limits[name];
    if (!L) return;
    L[which] = val;
    storeModel();
    Y.bus.emit('limits');
  }
  function setShared(name, val) {
    S.model.shared[name] = !!val;
    storeModel();
    Y.bus.emit('shared', { name: name });
  }

  // ---------------------------------------------------------------- datasets
  function nanIfNull(v) { return v == null ? NaN : v; }
  // a dataset name is one line of text: line breaks and tabs (from a project file, a pasted name ...) would break the
  // blocks of Save data and the columns of Save parameters, so control characters become spaces
  function cleanName(s) { return String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').trim(); }      // one line
  // raw: from a reader (Y.readers), a project or another dataset, with Z in Ω: one in Ω·cm² or Ω·cm goes through toOhm first
  function inOhm(raw) { if (raw.unit && raw.unit !== 'Ω') throw new Error('Z of ' + raw.name + ' is in ' + raw.unit + ' and was not converted to Ω'); }
  function makeDataset(raw) {
    inOhm(raw);
    var n = raw.f.length, id = S.nextId++;
    var ds = { id: id, name: cleanName(raw.name) || 'data', f: Float64Array.from(raw.f), zr: Float64Array.from(raw.zr),
               zi: Float64Array.from(raw.zi), mask: raw.mask ? Uint8Array.from(raw.mask) : new Uint8Array(n),
               sr: raw.sr ? Float64Array.from(raw.sr, nanIfNull) : null, si: raw.si ? Float64Array.from(raw.si, nanIfNull) : null,
               notes: raw.notes ? raw.notes.slice() : [], read: readOf(raw), look: raw.look > 0 ? raw.look : id,
               p: raw.p ? Object.assign({}, raw.p) : {}, fit: raw.fit ? Object.assign({}, raw.fit) : {}, mem: raw.mem ? Object.assign({}, raw.mem) : undefined,
               stats: raw.stats || null, calc: null, curve: null, ver: -1 };
    remap(ds);
    return ds;
  }

  // new datasets go to the top of the list (as in Yappari), or just below the dataset opts.after (to the top when it is
  // not in the list); the first new one is selected (opts.selectAll: all of them; opts.select false: selection unchanged)
  function addDatasets(raws, opts) {
    opts = opts || {};
    var made = raws.map(makeDataset);
    if (opts.after) {
      var at = S.datasets.indexOf(opts.after);
      S.datasets = S.datasets.slice(0, at + 1).concat(made, S.datasets.slice(at + 1));
    } else S.datasets = made.concat(S.datasets);
    Y.bus.emit('datasets');
    if (made.length && opts.select !== false) {
      if (opts.selectAll) selectIds(made.map(function (d) { return d.id; }));
      else selectIds([made[0].id]);
    }
    return made;
  }

  function byId(id) { for (var i = 0; i < S.datasets.length; i++) if (S.datasets[i].id === id) return S.datasets[i]; return null; }

  function removeDatasets(ids) {
    var set = new Set(ids);
    S.datasets = S.datasets.filter(function (d) { return !set.has(d.id); });
    ids.forEach(function (id) { S.sel.delete(id); });
    Y.bus.emit('datasets'); Y.bus.emit('selection');
  }
  function clearAll() { S.datasets = []; S.sel.clear(); S.anchor = null; S.focus = null; Y.bus.emit('datasets'); Y.bus.emit('selection'); }

  function rename(id, name) { var d = byId(id), nm = cleanName(name); if (d && nm) { d.name = nm; Y.bus.emit('datasets'); } }

  function move(id, beforeId) {
    var d = byId(id);
    if (!d || id === beforeId) return;
    S.datasets.splice(S.datasets.indexOf(d), 1);
    var at = beforeId == null ? S.datasets.length : S.datasets.indexOf(byId(beforeId));
    S.datasets.splice(at < 0 ? S.datasets.length : at, 0, d);
    Y.bus.emit('datasets');
  }

  // ---------------------------------------------------------------- selection
  function selectIds(ids, keepAnchor) {
    S.sel = new Set(ids); S.focus = null;
    if (!keepAnchor) S.anchor = ids.length ? ids[0] : null;
    Y.bus.emit('selection');
  }
  function toggle(id) { if (S.sel.has(id)) S.sel.delete(id); else S.sel.add(id); S.anchor = id; S.focus = null; Y.bus.emit('selection'); }
  // The dataset shown in the Parameters panel when several are selected (browsed with ← →); the selection is kept.
  // Any other change of the selection goes back to the first selected dataset of the list; Undo, to the one shown then.
  function setFocus(id) { if (S.sel.has(id) && S.focus !== id) { S.focus = id; Y.bus.emit('selection'); } }
  function range(id) {
    var a = S.datasets.findIndex(function (d) { return d.id === S.anchor; }), b = S.datasets.findIndex(function (d) { return d.id === id; });
    if (a < 0) a = b;
    var lo = Math.min(a, b), hi = Math.max(a, b);
    selectIds(S.datasets.slice(lo, hi + 1).map(function (d) { return d.id; }), true);
  }
  function selectAll() { selectIds(S.datasets.map(function (d) { return d.id; }), true); }
  function selected() { return S.datasets.filter(function (d) { return S.sel.has(d.id); }); }
  function first() {
    if (S.focus != null && S.sel.has(S.focus)) { var f = byId(S.focus); if (f) return f; }
    for (var i = 0; i < S.datasets.length; i++) if (S.sel.has(S.datasets[i].id)) return S.datasets[i];
    return null;
  }

  // ---------------------------------------------------------------- parameters
  function vector(ds) { return Float64Array.from(names(), function (n) { return ds.p[n]; }); }

  function setParam(name, value, list) {
    // a dataset that has this very value already keeps its fit result
    (list || selected()).forEach(function (ds) { if (ds.p[name] === value) return; ds.p[name] = value; ds.stats = null; invalidate(ds); });
    Y.bus.emit('params', { name: name });
  }
  function setFit(name, on, list) {
    (list || selected()).forEach(function (ds) {
      // The old covariance and degrees of freedom describe a different set of fitted parameters.
      if (!!ds.fit[name] !== !!on) ds.stats = null;
      ds.fit[name] = !!on;
    });
    Y.bus.emit('params', { name: name, flag: true });
  }
  function copyParams(from, list) {
    list.forEach(function (ds) {
      if (ds === from || names().every(function (n) { return ds.p[n] === from.p[n] && !!ds.fit[n] === !!from.fit[n]; })) return;      // nothing changes: the fit result stays
      names().forEach(function (n) { ds.p[n] = from.p[n]; ds.fit[n] = from.fit[n]; });
      ds.stats = null; invalidate(ds);
    });
    Y.bus.emit('params', {});
  }

  // fit result from Y.fit.run / Y.globalFit (p, se, atBound arrays in circuit order).
  // extra should hold the settings of the submitted job (method, weight, maxIter, tol), so the stored result
  // describes the calculation that was actually run; the current settings are only a fallback.
  function applyResult(ds, res, extra) {
    var nm = names(), se = {}, bound = {};
    nm.forEach(function (n, j) {
      ds.p[n] = res.p[j];
      if (res.se && isFinite(res.se[j])) se[n] = res.se[j];
      if (res.atBound && res.atBound[j]) bound[n] = true;
    });
    ds.stats = Object.assign({ chi2w: res.chi2w, chi2red: res.chi2red, r2: res.r2, n: res.n, iter: res.iter,
                               msg: res.msg, ok: res.ok, se: se, bound: bound,
                               method: S.settings.method, weight: S.settings.weight,
                               maxIter: S.settings.maxIter, tol: S.settings.tol }, extra || {});
    invalidate(ds);
  }

  // How far the fitted curve is from the unmasked points: rms of |Z − Z model| / |Z|, as the misfit of the DRT; null without a fit
  // result. Kept by result (stats), not in it: it is not part of a project.
  var misfits = new WeakMap(), POOR = 0.05;
  function misfit(ds) {
    var st = ds.stats, s = 0, n = 0;
    if (!st || st.ok === false || !isFinite(st.chi2w) || st.chi2w == null || !S.model.prog) return null;
    if (st.weight === 'mod2' && st.n > 0) return Math.sqrt(st.chi2w / st.n);
    if (!misfits.has(st)) {
      var z = Y.circuit.impedance(S.model.prog, ds.f, vector(ds));
      for (var k = 0; k < ds.f.length; k++) {
        var m = Math.hypot(ds.zr[k], ds.zi[k]);
        if (ds.mask[k] || !(m > 0)) continue;
        s += Math.pow(Math.hypot(z.re[k] - ds.zr[k], z.im[k] - ds.zi[k]) / m, 2); n++;
      }
      misfits.set(st, n ? Math.sqrt(s / n) : null);
    }
    return misfits.get(st);
  }
  // a fit result that holds for the parameters of now (a changed parameter clears it)
  function fitted(ds) { var st = ds.stats; return !!st && st.ok !== false && st.chi2w != null && isFinite(st.chi2w); }
  // is the curve far from the points, whatever the message of the fit says? With measured σ, only when they do not explain it
  function poorFit(ds) { return misfit(ds) > POOR && !(ds.stats.weight === 'sigma' && ds.stats.chi2red < 4); }
  // the same of the result r of a job (jobFor) that no dataset holds: the fits one by one before a global fit
  function poorResult(job, r) { return Y.fit.misfit(job, r.p) > POOR && !(job.sr && r.chi2red < 4); }
  function misfitText(ds) { var m = misfit(ds); return m == null ? '—' : +(100 * m).toPrecision(3) + ' %'; }
  // the scatter of the unmasked points themselves, to compare the misfit with (Y.dataops.noise, the same measure): '' when they are too few to tell
  var noises = new WeakMap();
  function noiseText(ds) {
    var st = ds.stats;
    if (!fitted(ds)) return '';
    if (!noises.has(st)) { var u = fitData(ds); noises.set(st, Y.dataops.noise(u.f, u.zr, u.zi)); }
    var e = noises.get(st);
    return !isFinite(e) ? '' : e < 1e-4 ? 'below 0.01 %' : 'about ' + +(100 * e).toPrecision(2) + ' %';
  }

  // the exponents n of a CPE that a fit put above 1 by more than twice their standard error (its limit is 1.2): the phase would go
  // beyond −90° and the real part below 0, which no passive element does
  function overOne(ds) {
    if (!S.model.prog || !fitted(ds)) return [];
    return S.model.prog.params.filter(function (pp) {
      var v = ds.p[pp.name], se = ds.stats.se && ds.stats.se[pp.name];
      return pp.kind === 'Q' && pp.pi === 1 && ds.fit[pp.name] && v * (1 - (se > 0 ? 2 * se / 100 : 0)) > 1;
    }).map(function (pp) { return pp.name; });
  }
  // what the message of a fit says against its result: another end than a minimum, parameters at a limit or not determined by the data; [] for nothing
  function endNotes(st) {
    var q = Y.fit.parts(st.msg);
    return /^converged/.test(q.end) ? q.notes : q.end ? [q.end] : [];
  }
  // what the result of a fit must be read with, in the report and in the file of parameters: [] for a good fit
  function fitRemarks(ds) {
    var st = ds.stats, over = overOne(ds), msg = (st && st.msg) || '';
    if (!st) return ['no fit result'];
    if (!fitted(ds)) return ['fit failed' + (msg ? ': ' + msg : '')];
    return endNotes(st).concat(poorFit(ds) ? ['the curve is far from the points'] : [], over.length ? [over.join(', ') + ' above 1, which no passive element has'] : []);
  }

  // The job of a result at its end, for what the covariance of the parameters tells (kept by result, as the misfit): with the weights of the result, whatever
  // the settings are now. None for a global fit, whose parameters depend on all its datasets, nor for very long spectra.
  // The limits can have been changed since the fit, and a result does not hold those it was made with. For the covariance they matter in one way: which fitted
  // parameters ended on a limit, and that the result tells (st.bound). So such a parameter is put on a limit (the one it is on or beyond, else the nearer one), and a
  // limit that one of the others touches or lies beyond is opened. With the limits of now alone, a parameter that ended on a limit moved since would count as free, and
  // a value outside a limit set since would be moved onto it: the pairs and the errors of C and of the peak would not go with the standard errors shown.
  function ended(ds) {
    var st = ds.stats;
    if (!fitted(ds) || st.global || !S.model.prog || ds.f.length > 20000) return null;
    var b = bounds(), u = fitData(ds, st.weight === 'sigma'), p = vector(ds), on = st.bound || {}, kinds = S.model.prog.params;
    function far(v, L) { return v > 0 && L > 0 ? Math.abs(Math.log(v / L)) : Math.abs(v - L); }
    function near(v, L) { return isFinite(L) && far(v, L) <= 1e-6 * (v > 0 && L > 0 ? 1 : 1 + Math.abs(v) + Math.abs(L)); }
    names().forEach(function (n, j) {
      var v = p[j], lo = Math.min(b.lo[j], b.hi[j]), hi = Math.max(b.lo[j], b.hi[j]);
      if (!ds.fit[n] || !isFinite(v)) return;
      if (on[n]) { if (v <= lo || (v < hi && far(v, lo) <= far(v, hi))) lo = v; else hi = v; }
      else {
        if (v < lo || near(v, lo)) lo = kinds[j].scale === 'log' && v > 0 ? 0 : -Infinity;      // 0: no lower limit for a value fitted as its logarithm (Y.fit)
        if (v > hi || near(v, hi)) hi = Infinity;
      }
      b.lo[j] = lo; b.hi[j] = hi;
    });
    return { cdc: S.model.cdc, f: u.f, zr: u.zr, zi: u.zi, sr: u.sr, si: u.si, p: p, lo: b.lo, hi: b.hi, method: st.method,
             weight: st.weight === 'sigma' ? 'mod2' : st.weight, fit: Uint8Array.from(names(), function (n) { return ds.fit[n] ? 1 : 0; }) };
  }
  // the pairs of fitted parameters that the data hardly tell apart (Y.fit.correlated)
  var pairs = new WeakMap();
  function correlated(ds) {
    var st = ds.stats;
    if (!st) return [];
    if (!pairs.has(st)) {
      var job = ended(ds), out = [];
      try { if (job) out = Y.fit.correlated(job); } catch (e) { /* a result of a project that does not go with its data: nothing to say */ }
      pairs.set(st, out);
    }
    return pairs.get(st);
  }
  // C and the peak frequency of each R‖Q of the circuit (Y.fit.arcs), from the values of now; with errors after a fit, except a global one
  var arcErrors = new WeakMap();
  function arcs(ds) {
    var st = ds.stats, job;
    if (!S.model.prog) return [];
    if (st && arcErrors.has(st)) return arcErrors.get(st);
    try { job = ended(ds); if (job) { arcErrors.set(st, Y.fit.arcs(job, true)); return arcErrors.get(st); } } catch (e) { /* as above: the values alone */ }
    return Y.fit.arcs({ cdc: S.model.cdc, p: vector(ds) });
  }
  // as a text: 'R2 and R3 (r = −0.9998)', the most pairs given, then how many more
  function correlatedText(ds, most) {
    var list = correlated(ds);
    return list.slice(0, most).map(function (c) { return c[0] + ' and ' + c[1] + ' (r = ' + c[2].toFixed(4).replace('-', '−') + ')'; }).join(', ') + (list.length > most ? ' and ' + (list.length - most) + ' more' : '');
  }

  // settings of a job, recorded with its result
  function jobMeta(job) { return { method: job.method, weight: job.weight, maxIter: job.maxIter, tol: job.tol }; }

  // how the fitted datasets of a list were fitted, from the settings stored with each result:
  // { method, weight, iter: text, mixed: bool, fitted: count }; texts say 'mixed' when they differ
  var WEIGHT_TEXT = { mod: '|Z|  (w = 1/|Z|)', mod2: '|Z|²  (w = 1/|Z|²)', unit: 'equal  (w = 1)', sigma: '1/σ² (measured)' };
  function fitSummary(list) {
    var done = list.filter(fitted);
    function one(fn) {
      var v = done.map(fn).filter(function (x, i, a) { return a.indexOf(x) === i; });
      return !done.length ? 'not fitted' : v.length === 1 ? v[0] : 'mixed (' + v.join('; ') + ')';
    }
    var method = one(function (d) { return (Y.fit.methods[d.stats.method] || d.stats.method || '?') + (d.stats.global ? ', global fit' : ''); });
    var weight = one(function (d) { return d.stats.weight === 'sigma' ? '1/σ² (' + (d.stats.sigma || 'measured') + ')' : (WEIGHT_TEXT[d.stats.weight] || d.stats.weight || '?'); });
    var iter = one(function (d) { return (d.stats.maxIter != null ? d.stats.maxIter : '?') + ', ' + (d.stats.tol != null ? d.stats.tol : '?'); });
    return { method: method, weight: weight, iter: iter, fitted: done.length };
  }

  // ---------------------------------------------------------------- model values (cached)
  function invalidate(ds) { ds.calc = null; ds.curve = null; ds.parts = null; }

  function calcFor(ds) {
    if (!S.model.prog) return null;
    if (!ds.calc || ds.ver !== S.model.version) {
      ds.calc = Y.circuit.impedance(S.model.prog, ds.f, vector(ds));
      ds.curve = null; ds.ver = S.model.version;
    }
    return ds.calc;
  }
  // Contributions of the parts of the top-level series chain (they add up to the model): one { label, i, re, im }
  // per part at the frequencies f (default: the measured ones). [] without a circuit.
  function partsFor(ds, f) {
    var tree = S.model.tree;
    if (!tree || !S.model.prog) return [];
    if (!S.model.parts) {
      S.model.parts = (tree.t === 's' ? tree.c : [tree]).map(function (node, i) {
        return { prog: Y.circuit.compile(node), label: Y.circuit.toCDC(node, true).replace(/^\[(.*)\]$/, '$1'), i: i };
      });
    }
    var useDsF = !f || f === ds.f;
    f = f || ds.f;
    if (useDsF && ds.parts && ds.partsVer === S.model.version) return ds.parts;
    var res = S.model.parts.map(function (pt) {
      var z = Y.circuit.impedance(pt.prog, f, Float64Array.from(pt.prog.names, function (nm) { return ds.p[nm]; }));
      return { label: pt.label, i: pt.i, re: z.re, im: z.im };
    });
    if (useDsF) { ds.parts = res; ds.partsVer = S.model.version; }
    return res;
  }
  // smooth model curve over the measured frequency range (for plotting lines)
  function curveFor(ds) {
    if (!S.model.prog || !ds.f.length) return null;
    if (!ds.curve || ds.ver !== S.model.version) {
      var lo = Infinity, hi = 0;
      for (var k = 0; k < ds.f.length; k++) if (ds.f[k] > 0) { lo = Math.min(lo, ds.f[k]); hi = Math.max(hi, ds.f[k]); }
      if (!(hi > 0)) return null;
      var f = Y.dataops.logspace(lo, hi, Math.max(240, 3 * ds.f.length));
      var z = Y.circuit.impedance(S.model.prog, f, vector(ds));
      ds.curve = { f: f, re: z.re, im: z.im };
      if (!ds.calc || ds.ver !== S.model.version) { ds.calc = Y.circuit.impedance(S.model.prog, ds.f, vector(ds)); ds.ver = S.model.version; }
    }
    return ds.curve;
  }

  // ---------------------------------------------------------------- fit jobs
  function bounds() {
    var nm = names(), lo = new Float64Array(nm.length), hi = new Float64Array(nm.length);
    nm.forEach(function (n, j) { lo[j] = S.model.limits[n].min; hi[j] = S.model.limits[n].max; });
    return { lo: lo, hi: hi };
  }
  function median(a) { var s = a.slice().sort(function (x, y) { return x - y; }), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }

  // Measured standard deviations of Zr and Zi at the points idx. Points without one get the median relative
  // error (sigma/|Z|) of the others. null when fewer than 3 points have a value.
  function sigmaFor(ds, idx) {
    if (!ds.sr || !ds.si) return null;
    var n = idx.length, sr = new Float64Array(n), si = new Float64Array(n), rr = [], ri = [], both = 0;
    idx.forEach(function (k, i) {
      var m = Math.hypot(ds.zr[k], ds.zi[k]), a = ds.sr[k], b = ds.si[k];
      sr[i] = a > 0 && a < Infinity ? a : NaN; si[i] = b > 0 && b < Infinity ? b : NaN;
      if (sr[i] === sr[i] && m > 0) rr.push(sr[i] / m);
      if (si[i] === si[i] && m > 0) ri.push(si[i] / m);
      if (sr[i] === sr[i] && si[i] === si[i]) both++;
    });
    if (rr.length < 3 || ri.length < 3) return null;
    var mr = median(rr), mi = median(ri);
    idx.forEach(function (k, i) {
      var m = Math.hypot(ds.zr[k], ds.zi[k]) || 1;
      if (!(sr[i] === sr[i])) sr[i] = mr * m;
      if (!(si[i] === si[i])) si[i] = mi * m;
      sr[i] = Math.max(sr[i], 1e-9 * m); si[i] = Math.max(si[i], 1e-9 * m);
    });
    return { sr: sr, si: si, measured: both, n: n };
  }

  // unmasked points for a fit, with measured standard deviations when the setting asks for them (or as sigma says: true or false)
  function fitData(ds, sigma) {
    var idx = [];
    for (var k = 0; k < ds.f.length; k++) if (!ds.mask[k]) idx.push(k);
    var d = { f: Float64Array.from(idx, function (k) { return ds.f[k]; }), zr: Float64Array.from(idx, function (k) { return ds.zr[k]; }),
              zi: Float64Array.from(idx, function (k) { return ds.zi[k]; }) };
    if (sigma == null ? S.settings.useSigma : sigma) {
      var sg = sigmaFor(ds, idx);
      if (sg) { d.sr = sg.sr; d.si = sg.si; d.sigma = sg.measured === sg.n ? 'measured' : 'measured at ' + sg.measured + ' of ' + sg.n + ' points'; }
    }
    return d;
  }
  function unmasked(ds) { return fitData(ds); }
  // The points an analysis works on (DRT, Kramers–Kronig test, Z-HIT, spline, smooth): the dataset itself, or, with
  // the setting "analyses leave out masked points", a copy without them (f, Zr, Zi; nothing masked).
  function analysisData(ds) {
    if (!S.settings.analysisMasked || !ds.mask || !ds.mask.some(function (m) { return m; })) return ds;
    var idx = [];
    for (var k = 0; k < ds.f.length; k++) if (!ds.mask[k]) idx.push(k);
    var pick = function (a) { return Float64Array.from(idx, function (j) { return a[j]; }); };
    return { id: ds.id, name: ds.name, f: pick(ds.f), zr: pick(ds.zr), zi: pick(ds.zi), mask: new Uint8Array(idx.length) };
  }
  function jobFor(ds, b) {
    var u = fitData(ds), st = S.settings;
    var job = { id: ds.id, cdc: S.model.cdc, f: u.f, zr: u.zr, zi: u.zi, p: vector(ds),
                fit: Uint8Array.from(names(), function (n) { return ds.fit[n] ? 1 : 0; }),
                lo: b.lo, hi: b.hi, method: st.method, weight: st.weight, maxIter: st.maxIter, tol: st.tol };
    if (u.sr) { job.sr = u.sr; job.si = u.si; job.sigma = u.sigma; }
    return job;
  }

  // ---------------------------------------------------------------- project
  // Everything is checked and built before anything in memory changes, so a bad file leaves the
  // current circuit, datasets and settings as they were. Returns the prepared project for commitProject.
  // f is in Hz and every Z in Ω. Projects of other versions are refused.
  // A new setting raises both versions, as a file without it would open with a start value in its place. ELEMENTS_VERSION: the start values of
  // new elements that the browser keeps
  var PROJECT_VERSION = 4, SETTINGS_VERSION = 3, ELEMENTS_VERSION = 2;
  var STAT_NUM = ['chi2w', 'chi2red', 'r2', 'globalChi2red'];
  // Fit statistics read from a project: only the fields a fit writes, each with its type (numbers, texts, flags, and
  // the standard errors and limit marks per parameter); anything else is dropped, so that no text from a file reaches
  // the page as HTML. JSON writes NaN as null: those statistics come back as NaN, never mistaken for numbers.
  function cleanStats(st) {
    var out = {}, isNum = function (v) { return typeof v === 'number' && isFinite(v); };
    STAT_NUM.forEach(function (k) { if (k in st) out[k] = isNum(st[k]) ? st[k] : NaN; });
    ['n', 'iter', 'maxIter', 'tol', 'globalFit'].forEach(function (k) { if (isNum(st[k])) out[k] = st[k]; });
    ['msg', 'method', 'weight', 'sigma'].forEach(function (k) { if (typeof st[k] === 'string') out[k] = st[k].slice(0, 2000); });
    ['ok', 'global'].forEach(function (k) { if (typeof st[k] === 'boolean') out[k] = st[k]; });
    [['se', isNum], ['bound', function (v) { return v === true; }]].forEach(function (e) {
      var src = st[e[0]];
      if (!src || typeof src !== 'object' || Array.isArray(src)) return;
      out[e[0]] = {};
      Object.keys(src).forEach(function (n) { if (e[1](src[n])) out[e[0]][n] = src[n]; });
    });
    return out;
  }
  // The values of settings and elements in a file that cleanSettings and cleanElementOverrides did not take: unknown ones, and those of a wrong type
  // or outside their range. Their names, as a text ('': all were taken). null in the list of an element: a parameter that was not changed.
  function notUsed(doc, settings, elements) {
    var given = doc.elements || {}, out = Object.keys(doc.settings || {}).filter(function (k) { return settings[k] !== doc.settings[k]; });
    Object.keys(given).forEach(function (k) {
      var was = given[k], now = elements[k] || [];
      if (!Array.isArray(was) || was.some(function (e, i) { return e !== null && (typeof e !== 'object' || Object.keys(e).some(function (f) { return !now[i] || now[i][f] !== e[f]; })); })) out.push('start values of ' + k);
    });
    return out.slice(0, 8).map(function (n) { return n.slice(0, 40); }).join(', ') + (out.length > 8 ? ' and ' + (out.length - 8) + ' more' : '');
  }
  function isObj(v) { return v != null && typeof v === 'object' && !Array.isArray(v); }
  // A file of Save settings, checked before anything changes: { settings, elements, left }, left naming the values that were not used.
  // f is in Hz, in the range of Simulate; the start values and limits of new elements are plain numbers.
  function prepareSettings(doc) {
    if (!isObj(doc) || doc.format !== 'yappari-js-settings')
      throw new Error(isObj(doc) && doc.format === 'yappari-js-project' ? 'this is a project, not a file of settings. Open it with File, Open project' : 'this is not a file written by Save settings');
    if (doc.version !== SETTINGS_VERSION)
      throw new Error((doc.version == null ? 'it names no settings version' : 'it has the settings version ' + String(doc.version).slice(0, 20)) + ', and this program reads version ' + SETTINGS_VERSION +
        ' only. Load it in the version of the program that saved it to see its values, enter them here in Settings, and save the settings again');
    if (!isObj(doc.units) || doc.units.f !== 'Hz') throw new Error('the unit of the frequencies (units.f) is not Hz');
    ['settings', 'elements'].forEach(function (k) { if (!isObj(doc[k])) throw new Error('the part "' + k + '" is missing, so the file is incomplete or damaged. Save the settings again'); });
    var settings = cleanSettings(doc.settings, S.settings), elements = cleanElementOverrides(doc.elements);
    return { settings: settings, elements: elements, left: notUsed(doc, settings, elements) };
  }
  function prepareProject(doc) {
    if (!doc || typeof doc !== 'object' || doc.format !== 'yappari-js-project')
      throw new Error(doc && doc.format === 'yappari-js-settings' ? 'this is a file of settings, not a project. Open it with Load settings, in Settings' : 'not a Yappari JS project file');
    if (doc.version !== PROJECT_VERSION)
      throw new Error((doc.version == null ? 'it names no project version' : 'it has the project version ' + String(doc.version).slice(0, 20)) + ', and this program reads version ' + PROJECT_VERSION +
        ' only. Open it in the version of the program that saved it. To go on here, save its data there (Save data, in the menu File or Data) and read that file. If its headings give Z in Ohm.cm2 or Ohm.cm, ' +
        'read it with File, Table with column headers, which asks for the electrode area');
    function bad(what) { throw new Error('invalid project: ' + what); }
    // the parts that Save project always writes: a file without one was changed or damaged, and no start value may stand in for what is missing
    function need(o, keys, what) { keys.forEach(function (k) { if (!own(o, k)) bad(what + 'the part "' + k + '" is missing'); }); }
    // a part that must be an object
    function part(o, k, what) { if (!isObj(o[k])) bad(what); return o[k]; }
    // a plain copy of the own keys of o, without "__proto__" (assigning that key would change the prototype)
    function ownCopy(o) {
      if (o == null) return o;
      var c = {};
      Object.keys(o).forEach(function (k) { if (k !== '__proto__') c[k] = o[k]; });
      return c;
    }
    function nums(a, n, what, nullOK) {
      if (!Array.isArray(a) || (n != null && a.length !== n)) bad(what + (Array.isArray(a) ? ' has ' + a.length + ' values instead of ' + n : ' is missing'));
      for (var k = 0; k < a.length; k++) {
        var v = a[k];
        if (!(typeof v === 'number' && isFinite(v)) && !(nullOK && v == null)) bad(what + ' value ' + (k + 1) + ' is not a number');
      }
      return a;
    }
    if (!isObj(doc.units) || doc.units.f !== 'Hz') bad('the unit of the frequencies (units.f) is not Hz');
    if (doc.units.Z !== 'Ohm') bad('the unit of Z (units.Z) is not Ohm');
    need(doc, ['settings', 'elements', 'model', 'datasets'], '');
    // settings: known keys with the type of the default; anything else keeps the default value, and its name is told
    var settings = cleanSettings(part(doc, 'settings', 'settings'));
    // start values and limits of new elements (Settings): those changed by the user; the others are the built-in values
    var elements = cleanElementOverrides(part(doc, 'elements', 'element start values'));
    // circuit
    var m = part(doc, 'model', 'model'), tree = null, prog = null;
    need(m, ['cdc', 'limits', 'shared'], 'model: ');
    if (typeof m.cdc !== 'string') bad('circuit');
    if (m.cdc) {
      try { tree = Y.circuit.parse(m.cdc); prog = Y.circuit.compile(tree); }
      catch (e) { throw new Error('invalid circuit "' + m.cdc + '": ' + ((e && e.message) || e)); }
    }
    var shared = part(m, 'shared', 'limits or shared flags'), limits = {}, given = ownCopy(part(m, 'limits', 'limits or shared flags'));
    var params = prog ? prog.names : [];                    // the parameters of the circuit
    Object.keys(given).forEach(function (n) {
      if (!validLimit(given[n])) bad('limits of ' + n + ': min and max must be numbers, min below max');
      limits[n] = { min: given[n].min, max: given[n].max };
    });
    params.forEach(function (n) {
      if (!limits[n]) bad('the limits of ' + n + ' are missing');
      if (typeof shared[n] !== 'boolean') bad('the shared flag of ' + n + ' is missing or not true or false');
    });
    // datasets
    if (!Array.isArray(doc.datasets)) bad('datasets');
    var raws = doc.datasets.map(function (r, i) {
      var what = 'dataset ' + (i + 1);
      if (!isObj(r)) bad(what);
      var n = nums(r.f, null, what + ': frequencies').length;  // 0 is fine: Delete points can empty a dataset
      r.f.forEach(function (v, k) { if (!(v > 0)) bad(what + ': frequency ' + (k + 1) + ' is not positive'); });
      nums(r.zr, n, what + ': Zr'); nums(r.zi, n, what + ': Zi');
      need(r, ['name', 'read', 'sr', 'si', 'p', 'fit', 'stats'], what + ': ');
      nums(r.mask, n, what + ': mask').forEach(function (v, k) { if (v !== 0 && v !== 1) bad(what + ': mask value ' + (k + 1) + ' is not 0 or 1'); });
      if ((r.sr == null) !== (r.si == null)) bad(what + ': only one of the standard-deviation columns');
      if (r.sr != null) { nums(r.sr, n, what + ': sigma Zr', true); nums(r.si, n, what + ': sigma Zi', true); }
      if (r.notes != null) nums(r.notes, null, what + ': labels');
      if (r.name != null && typeof r.name !== 'string') bad(what + ': name');
      var p = part(r, 'p', what + ': p'), fit = ownCopy(part(r, 'fit', what + ': fit'));
      params.forEach(function (pn) { if (!own(p, pn) || !own(fit, pn)) bad(what + ': the ' + (own(p, pn) ? 'fit flag' : 'value') + ' of ' + pn + ' is missing'); });
      Object.keys(p).forEach(function (pn) { if (!(typeof p[pn] === 'number' && isFinite(p[pn]))) bad(what + ': parameter ' + pn); });
      // fit flags: true/false (or 1/0); a string such as "no" would count as fitted
      Object.keys(fit).forEach(function (pn) { var v = fit[pn]; if (!(typeof v === 'boolean' || v === 0 || v === 1)) bad(what + ': fit flag of ' + pn); });
      var read = r.read == null ? null : readFrom(r.read, function (t) { bad(what + ': ' + t); });
      if (r.stats != null && !isObj(r.stats)) bad(what + ': fit statistics');
      // values of parameters that left the circuit: [value, fitted]
      if (r.mem != null && !isObj(r.mem)) bad(what + ': values of removed elements');
      Object.keys(r.mem || {}).forEach(function (pn) { var v = r.mem[pn]; if (!(Array.isArray(v) && typeof v[0] === 'number' && isFinite(v[0]))) bad(what + ': value of the removed parameter ' + pn); });
      // only the fields checked above, as own values: a "__proto__" key of the file (an own key after JSON.parse)
      // copied with Object.assign would become the prototype, and makeDataset would read unchecked values through it
      return { name: r.name, f: r.f, zr: r.zr, zi: r.zi, mask: r.mask, sr: r.sr ? r.sr.map(nanIfNull) : null, si: r.si ? r.si.map(nanIfNull) : null, notes: r.notes,
               p: ownCopy(p), fit: fit, mem: ownCopy(r.mem), read: read,
               look: Number.isInteger(r.look) && r.look > 0 && r.look < 1e9 ? r.look : null, stats: r.stats ? cleanStats(r.stats) : null };
    });
    // positions in the list of datasets: those of each global fit, the selection, the dataset shown
    function at(i) { return Number.isInteger(i) && i >= 0 && i < raws.length; }
    var fits = (Array.isArray(doc.globalFits) ? doc.globalFits : []).map(function (a) { return Array.isArray(a) ? a.filter(at) : []; });
    raws.forEach(function (r, i) { if (r.stats && r.stats.global && (fits[r.stats.globalFit] || []).indexOf(i) < 0) bad('dataset ' + (i + 1) + ': the datasets of its global fit'); });
    var selected = (Array.isArray(doc.selected) ? doc.selected : []).filter(at), shown = at(doc.shown) ? doc.shown : null;
    // the Log saved with the project ({ t, kind, msg }); it only informs, so unreadable lines are left out
    var KINDS = ['info', 'ok', 'warn', 'err', 'cmd'];
    var log = (Array.isArray(doc.log) ? doc.log : []).filter(function (e) {
      return isObj(e) && typeof e.msg === 'string' && typeof e.t === 'string' && !isNaN(Date.parse(e.t));
    }).slice(-5000).map(function (e) { return { t: e.t, kind: KINDS.indexOf(e.kind) >= 0 ? e.kind : 'info', msg: e.msg.length > 100000 ? e.msg.slice(0, 100000) + ' …' : e.msg }; });
    return { settings: settings, elements: elements, left: notUsed(doc, settings, elements), tree: tree, limits: limits, shared: shared, raws: raws, globalFits: fits, log: log,
             selected: selected, shown: shown, fitMode: knownMode(doc.fitMode),
             simulated: Number.isSafeInteger(doc.simulated) && doc.simulated > 0 ? doc.simulated : 0,
             saved: typeof doc.saved === 'string' ? doc.saved.slice(0, 40) : '', program: typeof doc.program === 'string' ? doc.program.slice(0, 40) : '' };
  }

  // replaces the circuit, datasets and settings with a project from prepareProject; nothing here throws
  function commitProject(pj) {
    S.settings = pj.settings;
    store('settings', S.settings);
    Y.elementOverrides = pj.elements;
    saveElementOverrides();
    S.datasets = []; S.sel.clear(); S.focus = null;
    setModel(pj.tree, { limits: pj.limits, shared: pj.shared, quiet: true });
    S.datasets = pj.raws.map(makeDataset);
    S.datasets.forEach(function (d) { if (d.look >= S.nextId) S.nextId = d.look + 1; });     // new datasets take their id as look: another one than these
    S.simCount = pj.simulated;
    S.fitMode = pj.fitMode; store('fitmode', pj.fitMode);      // told with the other events below
    var fits = pj.globalFits.map(function (at) { return at.map(function (i) { return S.datasets[i].id; }); });
    S.datasets.forEach(function (ds) {
      if (!ds.stats || !ds.stats.global) return;
      ds.stats = Object.assign({}, ds.stats, { globalIds: fits[ds.stats.globalFit] });
      delete ds.stats.globalFit;
    });
    Y.bus.emit('settings', '*'); Y.bus.emit('datasets'); Y.bus.emit('model'); Y.bus.emit('fitmode');
    var ids = pj.selected.map(function (i) { return S.datasets[i].id; });
    selectIds(ids.length ? ids : S.datasets.length ? [S.datasets[0].id] : []);
    if (pj.shown != null) setFocus(S.datasets[pj.shown].id);
  }

  function loadProject(doc) { commitProject(prepareProject(doc)); }

  // ---------------------------------------------------------------- Z in Ω
  // Z is in Ω, whatever the file gives. A dataset remembers in ds.read (see the top) how its values became Ω, so that Correct unit of Z can take the
  // unit, the area, the thickness and the correction factor again, any number of times.
  // what a quantity needs to become Ω: Ω·cm² the electrode area A in cm², Ω·cm (a resistivity) also the thickness L in cm
  function geometry(unit) { return unit === 'Ω·cm²' ? ['A'] : unit === 'Ω·cm' ? ['A', 'L'] : []; }
  // the factor from Ω·cm² or Ω·cm to Ω; g: { A } or { A, L }, or something without them (1)
  function perOhm(g) { return g.A ? (g.L || 1) / g.A : 1; }
  // ds.read of a raw dataset. A reader gives instead the unit named in the file (given.z), the factors to raw.unit (scale), what named the
  // unit (from) and the correction factor that a file of Save data names (factor)
  function readOf(raw) {
    if (raw.read || !raw.given) return raw.read || null;
    var c = raw.factor || 1, r = { unit: raw.given.z, k: (raw.scale || [1, 1]).map(function (x) { return x * c; }), hand: false };
    if (raw.from) r.from = raw.from;
    if (c !== 1) r.factor = c;
    return r;
  }
  // Zr × r and Zi × i, with their standard deviations. The parameters (and the remembered values of removed elements) follow, so the model still
  // matches: Ω and H × r, F ÷ r, the others unchanged.
  function zPower(unit) { return /Ω|^H/.test(unit) ? 1 : /^F/.test(unit) ? -1 : 0; }                  // the power of Z that a quantity follows
  function chiPower(weight) { return weight === 'unit' ? 2 : weight === 'mod' ? 1 : 0; }              // the same for χ²: 1/|Z|² and 1/σ² weights leave it unchanged
  function rescale(ds, r, i) {
    function scaled(n, v) { var p = zPower(baseUnit(n)); return p > 0 ? v * r : p < 0 ? v / r : v; }
    Y.dataops.scaleZ(ds, r, i);
    Object.keys(ds.p).forEach(function (n) { ds.p[n] = scaled(n, ds.p[n]); });
    if (ds.mem) {                       // remembered entries are [value, fit flag]; new pairs, so undo records stay intact
      var mem = {};
      Object.keys(ds.mem).forEach(function (n) { var e = ds.mem[n]; mem[n] = e ? [scaled(n, e[0]), e[1]] : e; });
      ds.mem = mem;
    }
    if (i !== r) ds.stats = null;                           // the shape of the spectrum changed: the fit is of other data
    else if (ds.stats && ds.stats.chi2w != null) {
      var c = Math.pow(r, chiPower(ds.stats.weight));
      ds.stats = Object.assign({}, ds.stats, { chi2w: ds.stats.chi2w * c, chi2red: ds.stats.chi2red * c },
                               ds.stats.globalChi2red != null ? { globalChi2red: ds.stats.globalChi2red * c } : {});
    }
  }
  // How the values of a list of datasets become values per area (Ω·cm²) or resistivities (Ω·cm), for the report and Save parameters: the program itself
  // works in Ω alone. A: electrode area in cm², L: thickness in cm. { rows: [{ names, area: { how, unit }, bulk: { how, unit } }], same: [names without change] },
  // the parameters with one unit together. weight: that of the fits whose χ² the row is about. Powers in the units are written with ^ (Y.ui.sup, Y.units.ascii)
  // withArcs: also C and the peak frequency of the R‖Q (arcs)
  function conversions(params, list, withArcs) {
    var rows = [], same = ['f', 'phase'], chi = [], by = { '1': ['value × A', 'value × A / L', '·cm^2', '·cm'], '-1': ['value / A', 'value × L / A', '·cm^−2', '·cm^−1'], '2': ['value × A^2', 'value × (A / L)^2', '·cm^4', '·cm^2'] };
    function add(name, power, unit, weight) {
      if (!power) { same.push(name); return; }
      var row = weight ? null : rows.filter(function (r) { return r.of === unit; })[0], t = by[power];
      if (row) row.names.push(name);
      else rows.push({ of: unit, weight: weight, names: [name], area: { how: t[0], unit: unit + t[2] }, bulk: { how: t[1], unit: unit + t[3] } });
    }
    ['Zr', 'Zi', '|Z|', 'σ'].forEach(function (n) { add(n, 1, 'Ω'); });
    params.forEach(function (n) { var u = baseUnit(n); add(n, zPower(u), u); });
    if (withArcs) { add('C of R‖Q', zPower('F'), 'F'); same.push('peak frequency'); }
    same.push('misfit', 'R²');
    list.forEach(function (d) { if (fitted(d) && chi.indexOf(d.stats.weight) < 0) chi.push(d.stats.weight); });
    chi.filter(chiPower).forEach(function (w) { add('χ²', chiPower(w), w === 'unit' ? 'Ω^2' : 'Ω', w === 'unit' ? '1' : '1/|Z|'); });
    if (chi.length && chi.every(function (w) { return !chiPower(w); })) same.push('χ²');
    return { rows: rows, same: same };
  }
  function given(v) { if (!positive(v)) throw new Error('the electrode area and the thickness must be positive'); return v; }
  // a dataset from a reader in Ω·cm² or Ω·cm becomes one in Ω; geo: { A } or { A, L }, more is ignored
  function toOhm(raw, geo) {
    var keys = geometry(raw.unit), g = {}, was = readOf(raw), by;
    if (!keys.length) return raw;
    keys.forEach(function (k) { g[k] = given(geo[k]); });
    by = perOhm(g);
    Y.dataops.scaleZ(raw, by, by);
    raw.read = Object.assign(was, { k: was.k.map(function (x) { return x * by; }) }, g);
    raw.unit = 'Ω';
    return raw;
  }
  // What ds.read becomes when the user corrects it. as: the unit in which the numbers of the file count, from Y.units.parse (null: as before);
  // o: { A, L, factor }, each as before when missing.
  function readAs(ds, as, o) {
    var was = ds.read || { unit: null, k: [1, 1], hand: false }, to = { unit: as ? as.name : was.unit, k: null, hand: !!as || was.hand };
    var c = o.factor != null ? o.factor : was.factor || 1;
    if (!as && was.from) to.from = was.from;
    (as ? geometry(as.unit) : ['A', 'L'].filter(function (k) { return was[k]; })).forEach(function (k) { to[k] = given(o[k] || was[k]); });
    to.k = was.k.map(function (x) { return (as ? as.k : x / (perOhm(was) * (was.factor || 1))) * perOhm(to) * c; });
    if (c !== 1) to.factor = c;
    return to.unit == null && c === 1 ? null : to;
  }
  // by how much Zr and Zi are multiplied when ds.read becomes to; they differ when the file gave Zr and Zi in different units (kΩ and Ω)
  function ratio(ds, to) {
    var was = ds.read ? ds.read.k : [1, 1];
    return (to ? to.k : [1, 1]).map(function (k, j) { var r = k / was[j]; return Math.abs(r - 1) < 1e-12 ? 1 : r; });
  }
  function correctReadUnit(ds, as, o) {
    var to = readAs(ds, as, o), by = ratio(ds, to);
    if (!by.every(positive)) throw new Error('the correction factor must be positive');
    if (by[0] !== 1 || by[1] !== 1) { rescale(ds, by[0], by[1]); ds.drt = null; }      // the DRT was computed from the earlier values
    ds.read = to;
    invalidate(ds);
  }
  // changes whenever Z of a dataset gets another scale
  function scaleKey(ds) { return (ds.read ? ds.read.k : [1, 1]).join(' '); }
  // the unit of a parameter, from its name (R1, Q1_n): Ω, F·s^(n−1), s ..., '' for one without
  function baseUnit(name) {
    var m = /^([A-Za-z]+?)(\d+)(_\w+)?$/.exec(name), E = m && Y.elements[m[1]];
    var q = E && E.params.filter(function (x) { return x.suffix === (m[3] || ''); })[0];
    return q ? q.unit : '';
  }
  function num4(v) { return String(+(+v).toPrecision(4)); }
  // ' with A = 0.5 cm² and L = 0.1 cm', '' for values read in Ω
  function geoText(g) { return g && g.A ? ' with A = ' + num4(g.A) + ' cm²' + (g.L ? ' and L = ' + num4(g.L) + ' cm' : '') : ''; }
  // how the values of a dataset became Ω, for tooltips and the report
  function unitNote(ds) {
    var g = ds.read, geo = geoText(g);
    if (!g) return 'Z in Ω';
    return 'Z in Ω' + (g.unit == null ? '' : g.hand ? '; unit set by hand, the values read are in ' + g.unit + (geo && ', converted' + geo) :
      g.unit === '' ? '; the file names no usable unit, so the values were read as Ω' :
      g.unit !== 'Ω' ? '; converted from ' + g.unit + (g.from === 'definition' ? ', the unit of the definition' + (geo && ',') : '') + geo :
      g.from === 'definition' ? '; as the definition says' : g.from === 'format' ? '; fixed by the format of the file' : '; as named in the file') +
      (g.factor ? '; multiplied by the correction factor ' + num4(g.factor) : '');
  }
  // the unit of χ² of the last fit of a dataset, after a space: none ('') with the weights 1/|Z|² and 1/σ², Ω with 1/|Z|, its square with 1
  function chiUnit(ds) { return ['', ' Ω', ' Ω²'][chiPower(ds.stats && ds.stats.weight)]; }

  // ---------------------------------------------------------------- units in projects
  // ds.read of a project file, checked; bad(text) refuses the file
  function readFrom(r, bad) {
    var names = null, out, need;
    if (isObj(r) && (typeof r.unit === 'string' || r.unit === null)) names = r.unit ? r.unit.split(' and ').map(Y.units.parse) : [];
    if (!names || names.length > 2 || !names.every(function (u) { return u && u.q === 'z' && u.unit === names[0].unit; }) ||
        !Array.isArray(r.k) || r.k.length !== 2 || !r.k.every(positive)) bad('the unit of the values read (read) is not a unit of impedance, or its factors are not two positive numbers');
    if (!(r.from == null || r.from === 'definition' || r.from === 'format')) bad('where the unit of the values read comes from (read.from) is not "definition" or "format"');
    out = { unit: r.unit === null ? null : names.map(function (u) { return u.name; }).join(' and '), k: r.k.slice(), hand: r.hand === true };
    if (r.from) out.from = r.from;
    need = names.length ? geometry(names[0].unit) : [];
    if (['A', 'L'].some(function (k) { return need.indexOf(k) >= 0 ? !positive(r[k]) : r[k] != null; }) || !(r.factor == null || positive(r.factor)))
      bad('the area, the thickness or the correction factor of the values read (read) is missing, not positive, or does not belong to their unit');
    need.forEach(function (k) { out[k] = r[k]; });
    if (r.factor != null && r.factor !== 1) out.factor = r.factor;
    return out;
  }

  // dataset rebuilt from a history record (arrays copied, so the record stays intact)
  function fromRecord(r) {
    return { id: r.id, name: r.name, read: r.read, look: r.look, f: Float64Array.from(r.f), zr: Float64Array.from(r.zr), zi: Float64Array.from(r.zi), mask: Uint8Array.from(r.mask),
             sr: r.sr ? Float64Array.from(r.sr) : null, si: r.si ? Float64Array.from(r.si) : null, notes: r.notes.slice(),
             p: Object.assign({}, r.p), fit: Object.assign({}, r.fit), mem: r.mem ? Object.assign({}, r.mem) : undefined,
             stats: r.stats, calc: null, curve: null, ver: -1 };
  }

  // what: the task that makes the program busy, as a noun phrase ('fit', default; 'Z-HIT', 'the Kramers–Kronig test',
  // 'the DRT', 'the model search'). It names the task in refusals (busyText).
  // stop: function that ends the task, for the Stop button (Y.cmd.stop); fits have their own, and the model search has a Stop in its window
  function setBusy(b, what, stop) { S.busy = b; S.busyWhat = b ? what || 'fit' : null; S.busyStop = b && stop || null; Y.bus.emit('busy', b); }
  // the refusal while busy: what runs and what to do instead
  function busyText() {
    var w = S.busyWhat || 'fit';
    if (w === 'fit') return 'A fit is running. Wait for it to finish or press Stop.';
    return w.charAt(0).toUpperCase() + w.slice(1) + ' is running. Wait for it to finish' + (w === 'the model search' ? ', or press Stop in its window.' : S.busyStop ? ' or press Stop.' : '.');
  }

  // why there is nothing to see, or to mask, in these selected datasets, and what to do instead; '' when there is.
  // masked: masked points count too
  function noPoints(list, masked) {
    if (!list.some(function (ds) { return ds.f.length; })) return 'The selected datasets have no points. Select other datasets.';
    return masked || list.some(function (ds) { return ds.mask.indexOf(0) >= 0; }) ? '' :
      'The selected datasets have no unmasked points. Unmask them in the Data menu.';
  }

  return {
    partsFor: partsFor, setFocus: setFocus, S: S, defaults: defaults, cleanSettings: cleanSettings, validSetting: validSetting, LIMITS: LIMITS, restore: restore, store: store, load: load, setFitMode: setFitMode, setThorough: setThorough, thoroughNow: thoroughNow,
    setSetting: setSetting, resetSettings: resetSettings, replaceSettings: replaceSettings, saveElementOverrides: saveElementOverrides,
    elementDefaultProblem: elementDefaultProblem, cleanElementOverrides: cleanElementOverrides,
    names: names, setModel: setModel, storeModel: storeModel, setLimit: setLimit, setShared: setShared, analysisData: analysisData,
    makeDataset: makeDataset, addDatasets: addDatasets, byId: byId, removeDatasets: removeDatasets, clearAll: clearAll,
    rename: rename, move: move,
    selectIds: selectIds, toggle: toggle, range: range, selectAll: selectAll, selected: selected, first: first,
    vector: vector, setParam: setParam, setFit: setFit, copyParams: copyParams, applyResult: applyResult,
    invalidate: invalidate, calcFor: calcFor, curveFor: curveFor,
    bounds: bounds, unmasked: unmasked, fitData: fitData, sigmaFor: sigmaFor, jobFor: jobFor, jobMeta: jobMeta, misfit: misfit, misfitText: misfitText, noiseText: noiseText, poorFit: poorFit, poorResult: poorResult, fitted: fitted, overOne: overOne, correlated: correlated, correlatedText: correlatedText, arcs: arcs, fitRemarks: fitRemarks, endNotes: endNotes, fitSummary: fitSummary, loadProject: loadProject, prepareProject: prepareProject, prepareSettings: prepareSettings, commitProject: commitProject, setBusy: setBusy, busyText: busyText, noPoints: noPoints, fromRecord: fromRecord,
    toOhm: toOhm, geometry: geometry, readAs: readAs, ratio: ratio, correctReadUnit: correctReadUnit, scaleKey: scaleKey, geoText: geoText, unitNote: unitNote, conversions: conversions, chiUnit: chiUnit, baseUnit: baseUnit,
    cleanName: cleanName, cleanStats: cleanStats
  };
})();
