/*  Parameters: the list in the side panel (values of the dataset shown, the first selected one or the one browsed to with ← →; edits apply to all
 *  selected datasets) and the Settings tab (fit, data, plot settings, limits, element defaults).
 *  Mouse wheel over a parameter: x1.02 per step (log parameters) or +-0.005 (linear ones);
 *  Shift = larger steps, Alt or Ctrl = finer steps. Arrow keys do the same in the value field. One step is a notch of the
 *  wheel or 100 px on a trackpad. When the list is longer than the panel, the wheel changes a value only over its field and
 *  scrolls the list elsewhere.
 *  Under the list: the fit result (misfit, noise of the points, χ², R², the end of the fit in its parts, notes, what the fits from other start values
 *  gave, correlated parameters), and C and the peak frequency of each R‖Q, these without a fit too.
 */
Y.paramsPanel = (function () {
  'use strict';
  var S = Y.state.S, esc = Y.ui.esc, editing = null;
  function $(s) { return document.querySelector(s); }

  function fmtVal(v) {
    if (typeof v !== 'number' || !isFinite(v)) return String(v);
    var a = Math.abs(v);
    if (a === 0) return '0';
    if (a >= 1e-2 && a < 1e5) return String(+v.toPrecision(6));
    return v.toExponential(4).replace('e', 'E');
  }
  function fmtStat(v) {
    if (typeof v !== 'number' || !isFinite(v)) return '—';
    var a = Math.abs(v);
    return a >= 1e-3 && a < 1e4 ? String(+v.toPrecision(5)) : v.toExponential(3).replace('e', 'E');
  }
  // above 100 %: the data do not determine the parameter. The same rule as in the message of the fit (Y.fit.noted), which names the parameters whose error is not
  // at most 100 %: an error of exactly 100 % is not marked here and not named there
  function fmtPct(v) { return v > 100 ? '>100%' : (v >= 10 ? v.toFixed(0) : v >= 1 ? v.toFixed(1) : v.toFixed(2)) + '%'; }
  function info(name) {
    var ps = S.model.prog ? S.model.prog.params : [];
    for (var i = 0; i < ps.length; i++) if (ps[i].name === name) return ps[i];
    return null;
  }
  function bounded() { return S.settings.method !== 'LM'; }
  function clampVal(n, v) { var L = S.model.limits[n]; return bounded() && L ? Math.min(L.max, Math.max(L.min, v)) : v; }

  // Global fit mode: a padlock before the fit tick, closed = shared (one value for all datasets), open = local. The mode in force counts (Y.app.fitMode),
  // so the padlocks show only while two datasets or more are selected.
  var LOCK_SVG = {
    shared: '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="1.5" fill="currentColor"/><path d="M5 7V5a3 3 0 0 1 6 0v2" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>',
    local: '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="1.5" fill="currentColor"/><path d="M5 7V5a3 3 0 0 1 5.8-1" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>'
  };
  function globalMode() { return !!(Y.app && Y.app.fitMode && Y.app.fitMode() === 'global'); }

  // host gets new content. A field in it that has the keyboard focus sends "change" and "focusout" while it is removed: they must not
  // write its text, which belongs to the values of before (Undo, a project). The id of that field, for refocus
  var rebuilding = false;
  function rebuild(host, html) {
    var a = document.activeElement, id = a && host.contains(a) ? a.id : '';
    rebuilding = true;
    try { host.innerHTML = html; } finally { rebuilding = false; }
    return id;
  }
  // the new field of the same name gets the focus back, unless the focus went elsewhere
  function refocus(id) {
    var a = document.activeElement, el = id && (!a || a === document.body) ? document.getElementById(id) : null;
    if (!el || !el.offsetParent) return null;
    el.focus();
    if (el.select && el.type !== 'checkbox') el.select();
    return el;
  }

  // ---------------------------------------------------------------- side panel list
  var editDs = null;                                       // the dataset whose value is being edited
  function renderList() {
    var host = $('#param-list'), ds = Y.state.first(), prog = S.model.prog, head = $('#param-ds'), more = S.sel.size > 1 ? S.sel.size - 1 : 0;
    head.textContent = ds ? ds.name : '';                  // cut with … when long (style.css); the whole name is in the tooltip
    $('#param-more').textContent = ds && more ? 'and ' + more + ' more' : '';
    head.title = !ds ? '' : more ? ds.name + ' (' + (Y.state.selected().indexOf(ds) + 1) + ' of ' + S.sel.size + ' selected; ← → show the others). Changes apply to all ' + S.sel.size + ' selected datasets.' : ds.name;
    syncStep();
    var was = editing && document.getElementById('pv_' + editing), text = was && ds && editDs === ds && was.value !== was.dataset.shown ? was.value : null;
    editing = null;                                        // the value fields are rebuilt
    if (!prog) { rebuild(host, '<p class="hint">No circuit yet. Build one in the Model tab.</p>'); renderStats(); return; }
    var id = rebuild(host, prog.params.map(function (pp) {
      var E = Y.elements[pp.kind];
      return '<div class="prow" data-name="' + pp.name + '"><span class="pn" title="' + esc(E.title + ', ' + pp.label) + '">' + pp.name + '</span>' +
        '<input class="pv" id="pv_' + pp.name + '" aria-label="' + pp.name + '" spellcheck="false" autocomplete="off"' + (ds && !S.busy ? '' : ' disabled') + '>' +
        '<span class="pu" title="' + esc(pp.unit) + '">' + Y.ui.sup(pp.unit) + '</span><span class="ps"></span>' +
        '<button type="button" class="pl" id="pl_' + pp.name + '" aria-label="' + pp.name + ' shared in the global fit" aria-pressed="false"></button>' +
        '<input class="pf" id="pf_' + pp.name + '" type="checkbox" title="Fit ' + pp.name + '" aria-label="Fit ' + pp.name + '"></div>';
    }).join('') + (ds ? '' : '<p class="hint">Start values for new datasets. Select a dataset to edit its values.</p>'));
    renderValues();
    var el = refocus(id);
    if (el && text != null) el.value = text;               // the same dataset: what was being typed stays
  }

  // a padlock or a Fit tick that cannot change now: still in the Tab order, with the reason as its tooltip (as Y.ui.able; its
  // own tooltip changes with the flag, so renderValues sets it again)
  function lockAble(el) {
    var why = S.busy ? Y.state.busyText() : el.classList.contains('pf') && !Y.state.first() ? 'Select a dataset to choose which parameters are fitted.' : '';
    if (why) { el.setAttribute('aria-disabled', 'true'); el.title = why; } else el.removeAttribute('aria-disabled');
  }
  function renderValues() {
    var ds = Y.state.first(), list = Y.state.selected(), g = globalMode();
    if (!S.model.prog) return;
    $('#param-list').classList.toggle('global', g);
    document.querySelectorAll('#param-list .prow').forEach(function (row) {
      var n = row.getAttribute('data-name'), pp = info(n);
      if (!pp) return;
      var d = Y.paramDefault(pp.kind, pp.pi), v = ds ? ds.p[n] : d.def, fit = ds ? ds.fit[n] : d.fit;
      var inp = row.querySelector('.pv');
      // the field being edited keeps the text typed; when nothing was typed in it, it shows the new value as the others
      if (editing !== n || inp.value === inp.dataset.shown) { if (inp.value !== fmtVal(v)) inp.value = fmtVal(v); inp.dataset.shown = inp.value; }
      // several selected datasets that disagree on the fit flag: mixed state; a click fits the parameter in all of them
      var nFit = list.filter(function (x) { return x.fit[n]; }).length, mixed = list.length > 1 && nFit > 0 && nFit < list.length;
      var pf = row.querySelector('.pf');
      pf.checked = !!fit && !mixed; pf.indeterminate = mixed;
      pf.title = mixed ? 'Fitted in ' + nFit + ' of ' + list.length + ' selected datasets' + (g ? '; the global fit uses the ticks of ' + ds.name : '') +
        '. Click to fit ' + n + ' in all of them.' : (fit ? 'Fitted' : 'Held fixed') + (list.length > 1 ? ' in all ' + list.length + ' selected datasets' : '') + '. Click to ' + (fit ? 'hold ' + n + ' fixed.' : 'fit ' + n + '.');
      lockAble(pf);
      row.classList.toggle('fixed', !fit && !mixed);
      row.classList.toggle('mixed', mixed);
      var pl = row.querySelector('.pl'), sh = !!S.model.shared[n];
      pl.hidden = !g;
      if (g) {
        pl.innerHTML = LOCK_SVG[sh ? 'shared' : 'local'];
        pl.className = 'pl ' + (sh ? 'shared' : 'local');
        pl.title = (sh ? 'Shared: one value of ' + n + ' for all selected datasets in the global fit.' : 'Local: each dataset gets its own value of ' + n + ' in the global fit.') +
          ' Click to make it ' + (sh ? 'local.' : 'shared.');
        pl.setAttribute('aria-label', n + ' shared in the global fit'); pl.setAttribute('aria-pressed', String(sh));   // a toggle: pressed = shared
        lockAble(pl);
      }
      var se = row.querySelector('.ps'), st = ds && ds.stats;
      if (st && st.bound && st.bound[n]) { se.textContent = 'limit'; se.title = 'At its limit, no standard error'; se.className = 'ps lim'; }
      else if (st && st.se && Number.isFinite(st.se[n])) {
        se.textContent = st.se[n] > 100 ? '>100%' : '±' + fmtPct(st.se[n]);
        se.title = 'Standard error, % of the value' + (st.se[n] > 100 ? '. The data do not determine this parameter: the error is larger than the value. Fix it, or use a simpler circuit' : st.se[n] > 30 ? '. Above about 30 % the parameter is poorly determined by the data and ± is only indicative' : '');
        se.className = st.se[n] > 100 ? 'ps lim' : 'ps';
      }
      else { se.textContent = ''; se.title = ''; se.className = 'ps'; }
    });
    renderStats();
  }

  // C and the peak frequency of each R‖Q: a row of the statistics, without a fit too, as they follow from the values
  function arcRows(ds) {
    function error(se) { return !(se >= 0) ? '' : se > 100 ? ' (>100%)' : ' ±' + fmtPct(se); }
    return Y.state.arcs(ds).map(function (a) {
      return '<dt>' + a.r + '‖' + a.q + '</dt><dd class="arc" title="Capacitance and peak frequency of this arc, from its values: C = (R^(1−n)·Q)^(1/n), f = 1/(2π·(R·Q)^(1/n)). ' +
        'After a fit with their standard errors, in which the errors of R, Q and n, which go together, are taken into account.">C ' + esc(Y.modelEditor.valueText(a.C, 'F') + error(a.seC) + ', peak at ' + Y.modelEditor.valueText(a.f, 'Hz') + error(a.seF)) + '</dd>';
    }).join('');
  }
  function renderStats() {
    var ds = Y.state.first(), st = ds && ds.stats, host = $('#param-stats');
    if (!ds || !S.model.prog) { host.innerHTML = ''; return; }
    var arcs = arcRows(ds), alone = arcs && '<dl>' + arcs + '</dl>';
    if (!st) { host.innerHTML = '<p class="hint">No fit result for these values and points.</p>' + alone; return; }
    if (st.ok === false || st.chi2w == null || !isFinite(st.chi2w)) { host.innerHTML = '<p class="hint err">Fit failed: ' + esc(st.msg || '') + '</p>' + alone; return; }
    var msg = st.msg || '', q = Y.fit.parts(msg), short = /^converged/.test(msg) ? 'converged' : /iteration limit/.test(msg) ? 'iteration limit' : /^stopped/.test(msg) ? 'stalled, not a minimum' : /^zero sensitivity/.test(msg) ? 'no effect on the curve' : q.end;
    var wname = { mod: '1/|Z|', mod2: '1/|Z|²', unit: '1', sigma: '1/σ², ' + (st.sigma || 'measured') }[st.weight] || st.weight || '';
    var poor = Y.state.poorFit(ds), over = Y.state.overOne(ds), pairs = Y.state.correlatedText(ds, 3), noise = Y.state.noiseText(ds);
    host.innerHTML = '<dl><dt>Misfit</dt><dd' + (poor ? ' class="poor"' : '') + ' title="Distance of the curve from the unmasked points: rms of |Z − Z model| / |Z|">' + Y.state.misfitText(ds) + ' of |Z|' + (poor ? ', far from the points' : '') +
      (noise ? '</dd><dt>Noise</dt><dd title="Scatter of the points themselves, found without a circuit: how far each one lies from the smooth curve through its neighbours, in the same measure as the misfit. ' +
        'With the right circuit and the right minimum the misfit is near it. With fewer than about 7 points per decade it can be too large, by several times with 2 or 3.">' + noise + ' of |Z|' : '') +
      '</dd><dt>χ²<sub>w</sub></dt><dd>' + fmtStat(st.chi2w) + esc(Y.state.chiUnit(ds)) + '</dd><dt>χ²<sub>red</sub></dt><dd>' + fmtStat(st.chi2red) + esc(Y.state.chiUnit(ds)) +
      '</dd><dt>R²</dt><dd>' + (Number.isFinite(st.r2) ? st.r2.toFixed(6) : '—') + '</dd><dt>Weights</dt><dd>' + esc(wname) +
      '</dd><dt>Fit</dt><dd title="' + esc(msg) + '">' + (st.global ? 'global, ' : '') + (st.iter != null ? esc(st.iter) + ' it, ' : '') + esc(short) +
      (short === 'converged' ? ' <span class="why">(' + esc(q.end.replace(/^converged: /, '')) + ')</span>' : '') +
      q.notes.map(function (t) {
        return '</dd><dt>Note</dt><dd class="poor note" title="' + (/^at a limit/.test(t) ? 'The minimum lies outside the limits of these parameters: widen them in Settings if the values can be real, or try other start values or another circuit.' :
          'Their standard error is above 100 %, or there is none: their values mean nothing, although the curve may be good. Hold them fixed at known values, use a simpler circuit, or measure a wider range of frequencies.') + '">' + esc(t);
      }).join('') +
      (q.tried ? '</dd><dt>Other starts</dt><dd class="note" title="' + (st.global ? 'With Thorough search (Fit options) the datasets are fitted as a series first, and the global fit is made from their results and from ' + Y.globalFit.STARTS + ' more sets of start values as well. ' :
        'With Thorough search (Fit options) a fit is also made from ' + Y.fit.MORE_TRIES + ' or more other sets of start values: those taken from the data, and these changed at random inside the limits. Without it, only a fit that looks like a wrong minimum ' +
        '(an end that is not a plain converged, such as a parameter at a limit or not determined by the data or a stop at the iteration limit, or a misfit of more than 1.1 times the noise) is tried again, from ' + Y.fit.TRIES + ' or more. ') +
        'Another result takes the place of the one from your values only when its χ² is clearly lower.">' + esc(q.tried) : '') +
      (over.length ? '</dd><dt>Note</dt><dd class="poor note" title="A constant phase element with n above 1 has a phase beyond −90° and a negative real part, which no passive element has. Set the upper limit of n to 1 in Settings, or try another circuit.">' +
        esc(over.join(', ')) + ' above 1, not physical' : '') +
      (pairs ? '</dd><dt>Correlated</dt><dd class="pairs" title="The data hardly tell these parameters apart: a change of one is almost made up for by a change of the other, so their errors are large although the curve may be good. ' +
        'Hold one of them fixed at a known value, measure a wider frequency range, or use a simpler circuit. r is the correlation coefficient.">' + esc(pairs) : '') + '</dd>' + arcs + '</dl>';
  }

  // ← → next to the dataset name. Several datasets selected: the panel shows the previous or next of them, in a cycle;
  // the selection is kept, so edits still apply to all of them. One or none selected: the previous or next dataset of
  // the list becomes the selection (without a selection, → starts at the top of the list and ← at the bottom).
  function neighbour(dir) {
    var f = Y.state.first();
    if (S.sel.size > 1) {
      var sl = Y.state.selected(), k = (sl.indexOf(f) + dir + sl.length) % sl.length;
      return { ds: sl[k], k: k, n: sl.length, cycle: true };
    }
    var list = S.datasets, i = f ? list.indexOf(f) : -1, j = i < 0 ? (dir > 0 ? 0 : list.length - 1) : i + dir;
    return j >= 0 && j < list.length ? { ds: list[j], k: j, n: list.length } : null;
  }
  function syncStep() {
    [['#param-prev', -1, 'Previous'], ['#param-next', 1, 'Next']].forEach(function (b) {
      var el = $(b[0]), nb = neighbour(b[1]);
      if (nb) el.dataset.tip = b[2] + (nb.cycle ? ' selected dataset: ' : ' dataset: ') + nb.ds.name + ' (' + (nb.k + 1) + ' of ' + nb.n + (nb.cycle ? ' selected; the selection is kept)' : ')');
      Y.ui.able(el, !S.datasets.length ? 'No data loaded yet.' : nb ? '' : b[1] < 0 ? 'This is the first dataset of the list.' : 'This is the last dataset of the list.');
    });
  }
  function stepDataset(dir) {
    var nb = neighbour(dir);
    if (!nb) return;
    if (nb.cycle) { editing = null; Y.state.setFocus(nb.ds.id); } else Y.state.selectIds([nb.ds.id]);
  }

  // Snapshot only real changes, including edits applied to several selected datasets. burst: the change is one step
  // of the mouse wheel or of an arrow key; the steps that follow each other on one parameter (and the same selection)
  // share one restore point and one line of the Log, so undo goes back to before them.
  function withUnit(n, text) { var u = Y.state.baseUnit(n); return text + (u ? ' ' + u : ''); }
  // note: what else the message says, a warning (a value outside the limits)
  function changeValue(n, v, burst, note) {
    var list = Y.state.selected();
    if (!list.some(function (ds) { return ds.p[n] !== v; })) {
      if (note) Y.ui.toast(n + ' stays at ' + withUnit(n, fmtVal(v)) + note + '.', 'warn');
      return;
    }
    var merge = burst ? 'step ' + n + ' ' + list.map(function (ds) { return ds.id; }).join(',') : null;
    Y.history.take('parameter ' + n, { merge: merge });
    Y.state.setParam(n, v, list);
    Y.ui.toast(n + ' set to ' + withUnit(n, fmtVal(v)) + (note || '') + '.', note ? 'warn' : 'info', merge);
  }

  // enter: the Enter key, the only way an unchanged text acts (see below); leaving the field, Esc and F9 do not copy it.
  // false when the text is not a number (told, and the value in use is back in the field)
  function commitInput(inp, enter) {
    var row = inp.closest('.prow'), n = row.getAttribute('data-name'), ds = Y.state.first();
    if (!ds) return true;
    function inUse() { inp.value = inp.dataset.shown = fmtVal(ds.p[n]); }      // no longer a text being typed: Ctrl+Z is that of the program
    if (S.busy) { inUse(); return true; }                  // a running fit owns the values
    // the text of the value shown: nothing was typed, so nothing changes (the fit statistics stay). Only Enter gives
    // that exact value (not the rounded text) to the other selected datasets, when some of them have another one
    var shown = inp.value === fmtVal(ds.p[n]);
    if (shown && (!enter || Y.state.selected().every(function (d) { return d.p[n] === ds.p[n]; }))) return true;
    var v = shown ? ds.p[n] : Y.ui.parseNum(inp.value);
    if (!isFinite(v)) { inUse(); Y.ui.toast('Not a number: ' + n + ' unchanged.', 'warn'); return false; }
    var c = clampVal(n, v), L = S.model.limits[n];
    changeValue(n, c, false, c === v ? '' : ': ' + fmtVal(v) + ' is outside its limits, ' + fmtVal(L.min) + ' to ' + withUnit(n, fmtVal(L.max)) + ' (see Settings)');
    inUse();                                               // the value set, so that leaving the field does not warn again
    return true;
  }

  function step(n, dir, e) {
    var ds = Y.state.first(), pp = info(n);
    if (!ds || !pp || S.busy) return;
    // a value typed in this field and not entered yet: the step goes on from it
    var inp = editing === n && document.getElementById('pv_' + n);
    if (inp && !commitInput(inp)) return;
    var v = ds.p[n], big = e.shiftKey, fine = e.altKey || e.ctrlKey;
    if (pp.scale === 'log' && v > 0) v *= Math.pow(big ? 1.1 : fine ? 1.002 : 1.02, dir);
    else v += dir * (big ? 0.05 : fine ? 0.001 : 0.005);
    // the field of n shows the new value, also while it has the focus; a value being typed in another field stays
    var was = editing;
    if (was === n) editing = null;
    changeValue(n, clampVal(n, +v.toPrecision(12)), true);
    editing = was;
  }

  // steps of one turn of the wheel: -1, 0 or 1. A notch of a mouse wheel is one event of 100 px or so, of some lines (deltaMode), or on a Mac of a
  // few pixels, told as a multiple of 120 in wheelDelta. A trackpad sends many events of a few pixels: 100 px of them are one step. The rest is
  // kept for the next event, unless it comes from another parameter, in the other direction, or after a pause
  var turn = { n: null, sum: 0, t: 0 };
  function notch(e, n) {
    // with Shift, browsers turn the wheel into a horizontal scroll (deltaY 0, deltaX set): take that one then.
    // Without Shift, a mostly sideways movement is a swipe on a trackpad and changes nothing
    var lines = e.deltaMode, side = e.shiftKey && !e.deltaY, d = side ? e.deltaX : !e.shiftKey && Math.abs(e.deltaX) > Math.abs(e.deltaY) ? 0 : e.deltaY;
    if (!d) return 0;
    var told = side ? e.wheelDeltaX : e.wheelDeltaY, dir = d < 0 ? 1 : -1, now = Date.now();
    var part = lines || Math.abs(d) >= 60 || (told && told % 120 === 0) ? 1 : Math.abs(d) / 100;
    if (turn.n !== n || turn.sum * dir < 0 || now - turn.t > 400) turn.sum = 0;
    turn.n = n; turn.t = now; turn.sum += dir * part;
    if (Math.abs(turn.sum) < 0.999) return 0;
    turn.sum = part === 1 ? 0 : turn.sum - dir;
    return dir;
  }
  // whether the wheel can scroll this element or one that holds it (the list, the panel, the page on a narrow window)
  function scrolls(el) {
    for (; el && el.nodeType === 1; el = el.parentNode) {
      if (el.scrollHeight > el.clientHeight + 1 && (el === document.scrollingElement ? getComputedStyle(el).overflowY !== 'hidden' : /auto|scroll/.test(getComputedStyle(el).overflowY))) return true;
    }
    return false;
  }

  function bindList() {
    var host = $('#param-list'), scrolled = 0;             // scrolled: when the wheel last scrolled the list
    // the ±10 % band of the parameter whose row the mouse is on, else the row with the keyboard focus (Y.plots.ghost)
    function rowName(el) { var r = el && el.closest ? el.closest('.prow') : null; return r ? r.getAttribute('data-name') : null; }
    host.addEventListener('mouseover', function (e) { Y.plots.ghost(rowName(e.target)); });
    host.addEventListener('mouseleave', function () { Y.plots.ghost(host.contains(document.activeElement) ? rowName(document.activeElement) : null); });
    host.addEventListener('focusin', function (e) { Y.plots.ghost(rowName(e.target)); });
    host.addEventListener('focusout', function (e) { if (!host.contains(e.relatedTarget) && !host.matches(':hover')) Y.plots.ghost(null); });
    host.addEventListener('focusin', function (e) { if (e.target.classList.contains('pv')) { editing = e.target.closest('.prow').getAttribute('data-name'); editDs = Y.state.first(); } });
    host.addEventListener('focusout', function (e) { if (e.target.classList.contains('pv') && !rebuilding) { commitInput(e.target); editing = null; renderValues(); } });
    host.addEventListener('keydown', function (e) {
      if (!e.target.classList.contains('pv')) return;
      var n = e.target.closest('.prow').getAttribute('data-name');
      if (e.key === 'Enter') { e.preventDefault(); commitInput(e.target, true); e.target.select(); }
      else if (e.key === 'Escape') { editing = null; renderValues(); e.target.blur(); }
      else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); step(n, e.key === 'ArrowUp' ? 1 : -1, e); }
    });
    host.addEventListener('wheel', function (e) {
      var row = e.target.closest('.prow');
      if (!row || !Y.state.first()) return;
      // a list that can scroll: only the wheel over a value changes it, and not a value that comes under the pointer while the list scrolls
      if ((!e.target.classList.contains('pv') || Date.now() - scrolled < 300) && scrolls(host)) { scrolled = Date.now(); return; }
      e.preventDefault();
      var n = row.getAttribute('data-name'), dir = notch(e, n);
      if (dir) step(n, dir, e);
    }, { passive: false });
    host.addEventListener('click', function (e) {
      if (e.target.classList.contains('pf') && Y.ui.isOff(e.target)) { e.preventDefault(); Y.ui.status(e.target.title, 'warn'); return; }     // the tick stays as it is
      var pl = e.target.closest('.pl');
      if (!pl || S.busy) return;                         // aria-disabled: the click shows the reason (Y.ui)
      var n = pl.closest('.prow').getAttribute('data-name'), sh = !S.model.shared[n];
      Y.history.take('shared flag ' + n);
      Y.state.setShared(n, sh);
      Y.ui.toast(n + (sh ? ' shared: one value for all datasets in the global fit.' : ' local: one value per dataset in the global fit.'), 'info');
    });
    host.addEventListener('change', function (e) {
      if (!e.target.classList.contains('pf')) return;
      var n = e.target.closest('.prow').getAttribute('data-name'), ds = Y.state.first();
      if (S.busy) { e.target.checked = !!(ds && ds.fit[n]); Y.ui.toast(Y.state.busyText(), 'warn'); return; }
      var on = e.target.checked;
      e.target.indeterminate = false;
      if (!Y.state.selected().some(function (d) { return !!d.fit[n] !== on; })) return;
      Y.history.take('fit flag ' + n);
      Y.state.setFit(n, on);
      Y.ui.toast(n + (on ? ' will be fitted.' : ' held fixed.'), 'info');
    });
  }

  // ---------------------------------------------------------------- Settings tab
  var GROUPS = [
    { legend: 'Fit', fields: [
      { key: 'method', label: 'Method', type: 'select', options: [['TRDL', 'Trust-region dogleg, bounded'], ['LMB', 'Levenberg–Marquardt, bounded'], ['LM', 'Levenberg–Marquardt, no bounds'], ['NM', 'Nelder–Mead, bounded']],
        hint: 'For individual fits. A global fit uses Levenberg–Marquardt, bounded, or without bounds when that is chosen here.' },
      { key: 'weight', label: 'Weights', type: 'select', options: [['mod', '1/|Z|'], ['mod2', '1/|Z|²'], ['unit', '1 (no weighting)']],
        hint: 'χ²w = Σ w·[(Zr − Zr calc)² + (Zi − Zi calc)²]. With the weight 1/|Z| it is in Ω, with 1 in Ω²; otherwise it has no unit.' },
      { key: 'maxIter', label: 'Max iterations', type: 'int', min: 1, max: 65535, strict: true, hint: 'Whole number from 1 to 65535 (unsigned 16-bit).' },
      { key: 'tol', label: 'Min χ² step', type: 'num', positive: true, hint: 'The fit stops when χ² changes by less than this fraction in two iterations in a row (Nelder–Mead: when the values of χ² in its simplex differ by less).' }] },
    { legend: 'Data files', fields: [
      { key: 'sep', label: 'Column separator, 3-column files and saved data', type: 'select',
        options: [['auto', 'Detect automatically'], ['tab', 'TAB'], ['space', 'Space'], ['comma', 'Comma'], ['semicolon', 'Semicolon']],
        hint: 'Decimal commas are accepted whenever the separator is not a comma.' },
      { key: 'decimal', label: 'Decimal mark of saved text files', type: 'select',
        options: [['local', 'Local (as this browser writes numbers)'], ['point', 'Point'], ['comma', 'Comma']],
        hint: 'Parameters, data and DRT files. With the comma separator they are always written with points.' },
      { key: 'useSigma', label: 'Use measured standard deviations as weights, w = 1/σ²', type: 'check',
        hint: 'When a dataset has them: columns of standard deviations in its file, or an average of repeated measurements. Points without one get the median relative error of the others.' }] },
    { legend: 'Analysis', fields: [
      { key: 'analysisMasked', label: 'Analyses leave out masked points', type: 'check',
        hint: 'DRT, Kramers–Kronig test, Z-HIT, spline, smooth and average. Off: masks apply to circuit fits only, and the analyses use every point.' }] },
    { legend: 'Simulation', fields: [
      { key: 'simStart', label: 'Start frequency /Hz', type: 'num', positive: true, freq: true },
      { key: 'simEnd', label: 'End frequency /Hz', type: 'num', positive: true, freq: true },
      { key: 'simPoints', label: 'Points, log spaced', type: 'int', min: 2, max: Y.state.LIMITS.points }] },
    { legend: 'Plots', fields: [
      { key: 'plotScale', label: 'Scale axes to', type: 'select', options: [['data', 'Scale to data'], ['model', 'Scale to model'], ['both', 'Scale to both']], hint: 'Uses the other source if the chosen one has no visible, usable points. Also in the plot toolbar.' },
      { key: 'plotAuto', label: 'Autoscale', type: 'check', hint: 'Update axis limits automatically. Zoom or pan to turn off; double-click a plot to turn on.' },
      { key: 'maxPlots', label: 'Datasets drawn at most', type: 'int', min: 1, hint: 'Larger selections are thinned out evenly for drawing; fits use all of them.' },
      { key: 'nyqEqual', label: 'Same scale on both Nyquist axes', type: 'check' },
      { key: 'nyqSquare', label: 'Square Nyquist plot', type: 'check', hint: 'Square frame and saved image, also in the plot Options menu. With the same scale on both axes, both axes span the same range.' },
      { key: 'resid', label: 'Residuals', type: 'select', options: [['rel', 'Relative, % of |Z|'], ['abs', 'Absolute, in Ω']] },
      { key: 'phase', label: 'Phase unit', type: 'select', options: [['deg', 'Degrees'], ['rad', 'Radians']] }] }
  ];
  // what a numeric field accepts, for the message shown when a value is refused
  function rangeText(f) {
    if (f.freq) return 'enter a positive frequency, for example 1000, 1k or 2.5M';
    if (f.type === 'int') return 'enter a whole number' + (f.min != null && f.max != null ? ' from ' + f.min + ' to ' + f.max : f.min != null ? ' of at least ' + f.min : '');
    return f.positive ? 'enter a positive number' : 'enter a valid number';
  }
  function spec(k) { for (var i = 0; i < GROUPS.length; i++) for (var j = 0; j < GROUPS[i].fields.length; j++) if (GROUPS[i].fields[j].key === k) return GROUPS[i].fields[j]; return {}; }

  function renderSettings() {
    $('#settings-form').innerHTML = GROUPS.map(function (g) {
      return '<fieldset><legend>' + g.legend + '</legend><div class="form-grid">' + g.fields.map(function (f) {
        var id = 'set_' + f.key, v = S.settings[f.key], ctl;
        if (f.type === 'select') ctl = '<select id="' + id + '" data-set="' + f.key + '">' + f.options.map(function (o) {
          return '<option value="' + o[0] + '"' + (String(o[0]) === String(v) ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
        }).join('') + '</select>';
        else if (f.type === 'check') ctl = '<input type="checkbox" id="' + id + '" data-set="' + f.key + '"' + (v ? ' checked' : '') + '>';
        else ctl = '<input id="' + id + '" data-set="' + f.key + '" value="' + esc(v) + '" inputmode="decimal" spellcheck="false" autocomplete="off">';
        return '<label for="' + id + '">' + esc(f.label) + '</label><div>' + ctl + (f.hint ? '<small>' + esc(f.hint) + '</small>' : '') + '</div>';
      }).join('') + '</div></fieldset>';
    }).join('');
  }
  // all: every setting may be another one (a project, Undo), so a text being typed gives way, too
  function syncSettings(all) {
    document.querySelectorAll('[data-set]').forEach(function (e) {
      var v = S.settings[e.getAttribute('data-set')];
      if (e.type === 'checkbox') e.checked = !!v;
      else if (all || document.activeElement !== e) {
        e.value = v;
        e.classList.remove('invalid');
        e.removeAttribute('aria-invalid');
      }
    });
  }
  function onSetting(e) {
    var el = e.target, k = el.getAttribute('data-set');
    if (!k) return;
    var f = spec(k), v;
    if (el.type === 'checkbox') v = el.checked;
    else if (f.type === 'int' || f.type === 'num') {
      v = f.freq ? Y.cmd.parseFreq(el.value) : Y.ui.parseNum(el.value);   // frequencies take SI prefixes (1k, 2.5M)
      if (f.type === 'int' && !f.strict) v = Math.round(v);
      // true or false, never undefined: classList.toggle with undefined would switch the mark, so that a number in range looked refused every second time
      var bad = !isFinite(v) || (f.min != null && v < f.min) || (f.max != null && v > f.max) || (!!f.strict && !Number.isInteger(v)) || (!!f.positive && !(v > 0));
      el.classList.toggle('invalid', bad);
      if (bad) el.setAttribute('aria-invalid', 'true'); else el.removeAttribute('aria-invalid');
      if (bad) { Y.ui.toast(f.label + ': ' + rangeText(f) + '.', 'warn'); return; }
    } else v = el.value;
    if (f.type === 'int' || f.type === 'num') el.value = v;
    Y.state.setSetting(k, v);
    if (k === 'method') renderValues();
  }

  function renderLimits() {
    var host = $('#limits'), prog = S.model.prog;
    if (!prog) { rebuild(host, '<p class="hint">No circuit yet.</p>'); return; }
    refocus(rebuild(host, '<table class="grid"><thead><tr><th scope="col">Parameter</th><th scope="col">Min</th><th scope="col">Max</th>' +
      '<th scope="col" title="Global fit: one value for all datasets (ticked) or one value per dataset">Shared in global fit</th></tr></thead><tbody>' +
      prog.params.map(function (pp) {
        var L = S.model.limits[pp.name];
        return '<tr data-name="' + pp.name + '"><th scope="row">' + pp.name + ' <small>' + Y.ui.sup(pp.unit) + '</small></th>' +
          '<td><input id="lim_' + pp.name + '_min" data-lim="min" aria-label="' + pp.name + ' minimum" value="' + fmtVal(L.min) + '" inputmode="decimal" spellcheck="false" autocomplete="off"></td>' +
          '<td><input id="lim_' + pp.name + '_max" data-lim="max" aria-label="' + pp.name + ' maximum" value="' + fmtVal(L.max) + '" inputmode="decimal" spellcheck="false" autocomplete="off"></td>' +
          '<td><input type="checkbox" id="lim_' + pp.name + '_shared" data-shared aria-label="' + pp.name + ' shared in the global fit"' + (S.model.shared[pp.name] ? ' checked' : '') + '></td></tr>';
      }).join('') + '</tbody></table>'));
  }
  // the field of a limit, a start value or a tick shows the one in use (v) again, without an error
  function showUsed(el, v) { if (el.type === 'checkbox') el.checked = !!v; else { el.value = fmtVal(v); Y.ui.fieldError(el, ''); } }
  // a value or tick refused because a fit runs. The table is not built again, so the field keeps the keyboard focus, and a
  // value refused in another field stays with its error
  function refused(el, v) { showUsed(el, v); Y.ui.toast(Y.state.busyText(), 'warn'); }
  // a number of the row tr is accepted: one refused before in another field of that row is not in use, and its error may no
  // longer be true. used(el) is the number in use for the field el
  function dropRefused(tr, used) { tr.querySelectorAll('[aria-invalid]').forEach(function (x) { showUsed(x, used(x)); }); }
  function onLimit(e) {
    var tr = e.target.closest('tr');
    if (!tr || rebuilding) return;
    var n = tr.getAttribute('data-name'), which = e.target.getAttribute('data-lim');
    if (S.busy) { refused(e.target, which ? S.model.limits[n][which] : S.model.shared[n]); return; }   // the running fit has its limits
    if (e.target.hasAttribute('data-shared')) {
      Y.history.take('shared flag ' + n);
      Y.state.setShared(n, e.target.checked);
      Y.ui.toast(n + (e.target.checked ? ' shared in the global fit.' : ' local in the global fit.'), 'info');
      return;
    }
    if (!which) return;
    // a text that was not changed stands for the number in use, of which it may show fewer digits
    var L = S.model.limits[n], v = e.target.value === fmtVal(L[which]) ? L[which] : Y.ui.parseNum(e.target.value);
    var bad = !isFinite(v) || (which === 'min' ? v >= L.max : v <= L.min);
    Y.ui.fieldError(e.target, !bad ? '' : !isFinite(v) ? 'Not a number.' : which === 'min' ? 'Must be below the maximum, ' + fmtVal(L.max) + '.' : 'Must be above the minimum, ' + fmtVal(L.min) + '.');
    if (bad) { Y.ui.toast('Limits of ' + n + ': min must be below max.', 'warn'); return; }
    // the number is in use from here on, so the field shows it as the program writes it (1e6 becomes 1.0000E+6): left as typed, the
    // text would still count as one being typed (typed), and Ctrl+Z would take back the typing and not this change
    showUsed(e.target, v);
    if (v === L[which]) return;
    Y.history.take('limits of ' + n);
    Y.state.setLimit(n, which, v);
    dropRefused(tr, function (x) { return L[x.getAttribute('data-lim')]; });
    Y.ui.toast('Limits of ' + n + ': ' + fmtVal(L.min) + ' to ' + withUnit(n, fmtVal(L.max)) + '.', 'info');
  }

  function renderElementDefaults() {
    refocus(rebuild($('#elem-defaults'), '<table class="grid"><thead><tr><th scope="col">Element</th><th scope="col">Parameter</th><th scope="col">Start value</th><th scope="col">Min</th><th scope="col">Max</th><th scope="col">Fit</th></tr></thead><tbody>' +
      Y.elementKinds.map(function (k) {
        return Y.elements[k].params.map(function (p, i) {
          var d = Y.paramDefault(k, i), nm = esc(k + ' ' + p.label), id = 'ef_' + k + '_' + i;      // the names say element and parameter: Q n, start value
          function fld(f, what) { return '<td><input id="' + id + '_' + f + '" data-ef="' + f + '" aria-label="' + nm + ', ' + what + '" value="' + fmtVal(d[f]) + '" inputmode="decimal" spellcheck="false" autocomplete="off"></td>'; }
          return '<tr data-kind="' + k + '" data-i="' + i + '"><td>' + (i ? '' : '<b>' + k + '</b>') + '</td><th scope="row">' + p.label + (p.unit ? ' <small>' + Y.ui.sup(p.unit) + '</small>' : '') + '</th>' +
            fld('def', 'start value') + fld('min', 'minimum') + fld('max', 'maximum') +
            '<td><input type="checkbox" id="' + id + '_fit" data-ef="fit" aria-label="' + nm + ', fitted by default"' + (d.fit ? ' checked' : '') + '></td></tr>';
        }).join('');
      }).join('') + '</tbody></table>'));
    renderValues();                                        // without a selected dataset, the parameter list shows these values
  }
  // start value, min and max must fit together (min < max, min <= start value <= max); otherwise nothing is saved
  function onElem(e) {
    var tr = e.target.closest('tr'), f = e.target.getAttribute('data-ef');
    if (!tr || !f || rebuilding) return;
    var k = tr.getAttribute('data-kind'), i = +tr.getAttribute('data-i');
    if (S.busy) { refused(e.target, Y.paramDefault(k, i)[f]); return; }
    var next = Object.assign({}, (Y.elementOverrides[k] || [])[i] || {});
    if (f === 'fit') next.fit = e.target.checked;
    else {
      next[f] = Y.ui.parseNum(e.target.value);
      var why = isFinite(next[f]) ? Y.state.elementDefaultProblem(k, i, next) : 'not a number';
      Y.ui.fieldError(e.target, why ? why.charAt(0).toUpperCase() + why.slice(1) + '.' : '');
      if (why) { Y.ui.toast('Start values of ' + k + (Y.elements[k].params.length > 1 ? ' ' + Y.elements[k].params[i].label : '') + ': ' + why + '. Not saved.', 'warn'); return; }
    }
    // a restore point with the element values (Undo, Log), without the other settings; edits of one field in a row share one
    Y.history.take('start values of ' + k, { elements: true, merge: 'element ' + k + ' ' + i + ' ' + f });
    var ov = Y.elementOverrides[k] = Y.elementOverrides[k] || [];
    ov[i] = next;
    // the number as the program writes it, as for a limit (onLimit); a tick leaves the numbers: a refused one keeps its error
    if (f !== 'fit') { showUsed(e.target, next[f]); dropRefused(tr, function (x) { return Y.paramDefault(k, i)[x.getAttribute('data-ef')]; }); }
    Y.state.saveElementOverrides();
    renderValues();                                        // the parameter list, as above
    Y.ui.toast('Saved: new ' + k + ' elements start with these values.', 'info');
  }

  // Esc in a field of the settings, the limits or the start values: the number in use again, also for one that was refused
  function onEsc(e) {
    var el = e.target, tr = el.closest('tr'), k = el.getAttribute('data-set');
    if (e.key !== 'Escape' || el.tagName !== 'INPUT' || el.type === 'checkbox') return;
    if (k) { el.value = S.settings[k]; el.classList.remove('invalid'); el.removeAttribute('aria-invalid'); }
    else if (el.hasAttribute('data-lim')) showUsed(el, S.model.limits[tr.getAttribute('data-name')][el.getAttribute('data-lim')]);
    else if (el.hasAttribute('data-ef')) showUsed(el, Y.paramDefault(tr.getAttribute('data-kind'), +tr.getAttribute('data-i'))[el.getAttribute('data-ef')]);
  }
  // Before a fit: the first field with a number that was refused, among those that the fit uses; its name and place, or ''.
  function refusedField() {
    var el = document.querySelector('#sp-fit [aria-invalid="true"], #limits [aria-invalid="true"], #settings-form [data-set="maxIter"][aria-invalid="true"], #settings-form [data-set="tol"][aria-invalid="true"]');
    if (!el) return '';
    var name = el.getAttribute('aria-label') || (el.labels && el.labels[0] ? el.labels[0].textContent.trim() : '');
    return '“' + name + '” (' + (el.closest('#sp-fit') ? 'Fit options' : 'Settings tab') + ')';
  }

  function bindTab() {
    ['#settings-form', '#sp-fit', '#limits', '#elem-defaults'].forEach(function (s) { $(s).addEventListener('keydown', onEsc); });
    $('#settings-form').addEventListener('change', onSetting);
    $('#sp-fit').addEventListener('change', onSetting);
    $('#limits').addEventListener('change', onLimit);
    $('#elem-defaults').addEventListener('change', onElem);
    $('#set-save').addEventListener('click', function () {
      Y.writers.download('yappari_settings.json', Y.writers.settingsJSON(S.settings, Y.elementOverrides), 'application/json');
    });
    $('#set-load').addEventListener('click', function () {
      if (S.busy) { Y.ui.toast(Y.state.busyText(), 'warn'); return; }
      Y.ui.pickFiles({ accept: '.json' }).then(function (fs) {
        if (!fs.length) return;
        return Y.ui.readText(fs[0]).then(function (t) {
          if (S.busy) throw new Error(Y.state.busyText());      // the page stayed live while the file was chosen and read
          var doc;
          try { doc = JSON.parse(t); }
          catch (e) { throw new Error(/^\s*[^{\s]/.test(t) ? 'this is not a file written by Save settings' : 'the file is incomplete or damaged. Copy it again, or save the settings again'); }
          var file = Y.state.prepareSettings(doc);         // throws on another file; nothing has changed yet
          Y.history.take('load settings', { settings: true });
          Object.keys(file.settings).forEach(function (k) { S.settings[k] = file.settings[k]; });
          Y.state.store('settings', S.settings);
          Y.elementOverrides = file.elements;
          Y.state.saveElementOverrides();
          renderElementDefaults();
          Y.bus.emit('settings', '*');
          Y.ui.toast('Settings loaded from ' + fs[0].name + '.' + (file.left ? ' Not used, as this program does not know them or their values are not valid: ' + file.left + '.' : ''), file.left ? 'warn' : 'ok');
        });
      }).catch(function (e) { Y.ui.toast('Settings not loaded: ' + Y.ui.sentence(e.message), 'err'); });
    });
    $('#set-reset').addEventListener('click', function () {
      if (S.busy) { Y.ui.toast(Y.state.busyText(), 'warn'); return; }
      Y.ui.confirm('Reset the settings for fits, data files, analyses (also the method and λ of the DRT), simulation and plots to their original values? The start values of new elements stay (they have a button of their own), and Undo brings the settings back.', 'Reset settings', false, 'Reset settings').then(function (ok) {
        if (ok && !S.busy) { Y.history.take('reset settings', { settings: true }); Y.state.resetSettings(); Y.ui.toast('Settings reset.', 'info'); }
      });
    });
    $('#elem-reset').addEventListener('click', function () {
      if (S.busy) { Y.ui.toast(Y.state.busyText(), 'warn'); return; }
      if (!Object.keys(Y.elementOverrides || {}).length) { Y.ui.toast('The element start values and limits are already the built-in ones.', 'info'); return; }
      Y.ui.confirm('Reset the start values and limits of new elements to the built-in ones? Your changes to them are lost (Undo brings them back).', 'Reset', false, 'Reset element start values').then(function (ok) {
        if (!ok) return;
        if (S.busy) { Y.ui.toast(Y.state.busyText(), 'warn'); return; }   // the page stayed live while the question was open
        Y.history.take('reset element start values', { elements: true });
        Y.elementOverrides = {};
        Y.state.saveElementOverrides();
        renderElementDefaults();
        Y.ui.toast('Element start values and limits reset.', 'info');
      });
    });
  }

  function init() {
    bindList();
    $('#param-prev').addEventListener('click', function () { stepDataset(-1); });
    $('#param-next').addEventListener('click', function () { stepDataset(1); });
    renderSettings();
    renderElementDefaults();
    bindTab();
    Y.bus.on('model', function () { renderList(); renderLimits(); });
    Y.bus.on('selection', renderList);
    Y.bus.on('datasets', renderList);
    Y.bus.on('params', renderValues);
    Y.bus.on('stats', renderValues);
    Y.bus.on('data', renderValues);
    Y.bus.on('settings', function (k) { syncSettings(k === '*'); if (k === '*') renderElementDefaults(); });   // '*': a project or undo may bring other element values
    Y.bus.on('elements', renderElementDefaults);          // undo of a change of the element values alone
    Y.bus.on('fitmode', renderValues);
    // in the limits table, only the tick of that parameter: the focus stays on it, and a refused value in its field
    Y.bus.on('shared', function (s) {
      var box = document.querySelector('#limits tr[data-name="' + s.name + '"] [data-shared]');
      renderValues();
      if (box) box.checked = !!S.model.shared[s.name];
    });
    // values and fit flags are locked while a fit runs: results would overwrite edits made meanwhile
    // the field or tick that had the keyboard focus when they were locked gets it back, unless the focus went elsewhere meanwhile
    var back = '';
    Y.bus.on('busy', function (b) {
      var a = document.activeElement, row = b && a && a.closest ? a.closest('#param-list .prow') : null;
      if (b) back = row ? a.id : '';
      if (b && editing && a && a.blur) a.blur();
      var on = !!Y.state.first() && !b;
      document.querySelectorAll('#param-list .pv').forEach(function (el) { el.disabled = !on; });
      document.querySelectorAll('#param-list .pl, #param-list .pf').forEach(lockAble);
      if (b) return;
      renderValues();                                      // the tooltips of the padlocks and ticks again
      refocus(back); back = '';
    });
    renderList(); renderLimits();
  }

  // A value typed in a field and not yet committed (Enter or Tab) is committed now: F9 starts a fit from it rather
  // than from the old value (the fit blurs the field, and a running fit would then throw the text away). The name of the parameter
  // when the text is not a number, else ''.
  function commitEditing() {
    var a = document.activeElement;
    return a && a.classList && a.classList.contains('pv') && a.closest('#param-list') && !commitInput(a) ? a.closest('.prow').getAttribute('data-name') : '';
  }

  // Whether the field el holds a text that is not in use yet. A value, a limit or a start value that was entered is written again as the program
  // writes it (commitInput, onLimit, onElem), so its text is the same as that of the number in use. A setting always counts as a text not in
  // use: a change of one has no restore point, so in its field Ctrl+Z must stay with the text and not undo something else.
  function typed(el) {
    var tr = el.closest('tr');
    if (el.classList.contains('pv')) return el.value !== el.dataset.shown;
    if (tr && el.hasAttribute('data-lim')) return el.value !== fmtVal(S.model.limits[tr.getAttribute('data-name')][el.getAttribute('data-lim')]);
    if (tr && el.hasAttribute('data-ef')) return el.value !== fmtVal(Y.paramDefault(tr.getAttribute('data-kind'), +tr.getAttribute('data-i'))[el.getAttribute('data-ef')]);
    return true;
  }

  return { init: init, fmtVal: fmtVal, commitEditing: commitEditing, refusedField: refusedField, typed: typed };
})();
