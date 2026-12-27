/*  Parameters: the list in the side panel (values of the dataset shown, the first selected one or the one browsed to with ← →; edits apply to all
 *  selected datasets, a value of R, C, L, Q or Aw only to those in the same unit of Z) and the Parameters tab (fit, data, plot settings, limits, element defaults).
 *  Mouse wheel over a parameter: x1.02 per step (log parameters) or +-0.005 (linear ones);
 *  Shift = larger steps, Alt or Ctrl = finer steps. Arrow keys do the same in the value field.
 *  Table of limits: Enter or Tab takes the number typed; Enter on a number that stays keeps it for the unit of Z shown, when it was set for another.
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
  function fmtPct(v) { return v >= 100 ? '>100%' : (v >= 10 ? v.toFixed(0) : v >= 1 ? v.toFixed(1) : v.toFixed(2)) + '%'; }
  function info(name) {
    var ps = S.model.prog ? S.model.prog.params : [];
    for (var i = 0; i < ps.length; i++) if (ps[i].name === name) return ps[i];
    return null;
  }
  function bounded() { return S.settings.method !== 'LM'; }
  function clampVal(n, v) { var L = S.model.limits[n]; return bounded() && L ? Math.min(L.max, Math.max(L.min, v)) : v; }

  // Global fit mode: a padlock before the fit tick, closed = shared (one value for all datasets), open = local.
  var LOCK_SVG = {
    shared: '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="1.5" fill="currentColor"/><path d="M5 7V5a3 3 0 0 1 6 0v2" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>',
    local: '<svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="1.5" fill="currentColor"/><path d="M5 7V5a3 3 0 0 1 5.8-1" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>'
  };
  function globalMode() { return !!(Y.app && Y.app.fitMode && Y.app.fitMode() === 'global'); }

  // ---------------------------------------------------------------- side panel list
  function renderList() {
    var host = $('#param-list'), ds = Y.state.first(), prog = S.model.prog, head = $('#param-ds'), more = S.sel.size > 1 ? S.sel.size - 1 : 0;
    head.textContent = ds ? ds.name : '';                  // cut with … when long (style.css); the whole name is in the tooltip
    $('#param-more').textContent = ds && more ? 'and ' + more + ' more' : '';
    head.title = !ds ? '' : more ? ds.name + ' (' + (Y.state.selected().indexOf(ds) + 1) + ' of ' + S.sel.size + ' selected; ← → show the others). Changes apply to all ' + S.sel.size + ' selected datasets' +
      (Y.state.zUnitOf(Y.state.selected()) ? '.' : ', but those of R, C, L, Q and Aw only to datasets with the same unit of Z.') : ds.name;
    syncStep();
    editing = null;                                        // the value fields are rebuilt: a field removed while focused sends no focusout
    if (!prog) { host.innerHTML = '<p class="hint">No circuit yet. Build one in the Model tab.</p>'; renderStats(); return; }
    host.innerHTML = prog.params.map(function (pp) {
      var E = Y.elements[pp.kind], dis = ds && !S.busy ? '' : ' disabled';
      return '<div class="prow" data-name="' + pp.name + '"><span class="pn" title="' + esc(E.title + ', ' + pp.label) + '">' + pp.name + '</span>' +
        '<input class="pv" aria-label="' + pp.name + '" spellcheck="false" autocomplete="off"' + dis + '>' +
        '<span class="pu" title="' + esc(pp.unit) + '">' + esc(pp.unit) + '</span><span class="ps"></span>' +
        '<button type="button" class="pl" aria-label="' + pp.name + ' shared in the global fit" aria-pressed="false"></button>' +
        '<input class="pf" type="checkbox" title="Fit ' + pp.name + '" aria-label="Fit ' + pp.name + '"' + dis + '></div>';
    }).join('') + (ds ? '' : '<p class="hint">Start values for new datasets: plain numbers, used in the unit of Z of each. Select a dataset to edit its values.</p>');
    renderValues();
  }

  // a padlock during a fit: unavailable but still in the Tab order, with the reason as its tooltip (as Y.ui.able; its
  // own tooltip changes with the shared flag, so renderValues sets it again)
  function lockAble(pl) {
    if (S.busy) { pl.setAttribute('aria-disabled', 'true'); pl.title = Y.state.busyText(); }
    else pl.removeAttribute('aria-disabled');
  }
  function renderValues() {
    var ds = Y.state.first(), list = Y.state.selected(), g = globalMode();
    if (!S.model.prog) return;
    $('#param-list').classList.toggle('global', g);
    document.querySelectorAll('#param-list .prow').forEach(function (row) {
      var n = row.getAttribute('data-name'), pp = info(n);
      if (!pp) return;
      var d = Y.paramDefault(pp.kind, pp.pi), v = ds ? ds.p[n] : d.def, fit = ds ? ds.fit[n] : d.fit;
      var inp = row.querySelector('.pv'), pu = row.querySelector('.pu'), uu = Y.state.unitFor(pp.unit, ds);
      if (pu.textContent !== uu) { pu.textContent = uu; pu.title = uu; }
      if (editing !== n) inp.value = fmtVal(v);
      // several selected datasets that disagree on the fit flag: mixed state; a click fits the parameter in all of them
      var nFit = list.filter(function (x) { return x.fit[n]; }).length, mixed = list.length > 1 && nFit > 0 && nFit < list.length;
      var pf = row.querySelector('.pf');
      pf.checked = !!fit && !mixed; pf.indeterminate = mixed;
      pf.title = mixed ? 'Fitted in ' + nFit + ' of ' + list.length + ' selected datasets' + (g ? '; the global fit uses the ticks of ' + ds.name : '') +
        '. Click to fit ' + n + ' in all of them.' : (fit ? 'Fitted' : 'Held fixed') + (list.length > 1 ? ' in all ' + list.length + ' selected datasets' : '') + '. Click to ' + (fit ? 'hold ' + n + ' fixed.' : 'fit ' + n + '.');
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
        se.textContent = st.se[n] >= 100 ? '>100%' : '±' + fmtPct(st.se[n]);
        se.title = 'Standard error, % of the value' + (st.se[n] > 30 ? '. Above about 30 % the parameter is poorly determined by the data and ± is only indicative' : '');
        se.className = 'ps';
      }
      else { se.textContent = ''; se.title = ''; se.className = 'ps'; }
    });
    limitUnits();
    renderStats();
  }

  function renderStats() {
    var ds = Y.state.first(), st = ds && ds.stats, host = $('#param-stats');
    if (!ds || !S.model.prog) { host.innerHTML = ''; return; }
    if (!st) { host.innerHTML = '<p class="hint">No fit result for these values and points.</p>'; return; }
    if (st.ok === false || st.chi2w == null || !isFinite(st.chi2w)) { host.innerHTML = '<p class="hint err">Fit failed: ' + esc(st.msg || '') + '</p>'; return; }
    var msg = st.msg || '', short = /^converged/.test(msg) ? 'converged' : /iteration limit/.test(msg) ? 'iteration limit' : /^stopped/.test(msg) ? 'stalled, not a minimum' : msg;
    var wname = { mod: '1/|Z|', mod2: '1/|Z|²', unit: '1', sigma: '1/σ², ' + (st.sigma || 'measured') }[st.weight] || st.weight || '';
    host.innerHTML = '<dl><dt>χ²<sub>w</sub></dt><dd>' + fmtStat(st.chi2w) + esc(Y.state.chiUnit(ds)) + '</dd><dt>χ²<sub>red</sub></dt><dd>' + fmtStat(st.chi2red) + esc(Y.state.chiUnit(ds)) +
      '</dd><dt>R²</dt><dd>' + (Number.isFinite(st.r2) ? st.r2.toFixed(6) : '—') + '</dd><dt>Weights</dt><dd>' + esc(wname) +
      '</dd><dt>Fit</dt><dd title="' + esc(msg) + '">' + (st.global ? 'global, ' : '') + (st.iter != null ? esc(st.iter) + ' it, ' : '') + esc(short) +
      (short === 'converged' ? ' <span class="why">(' + esc(msg.replace(/^converged: /, '')) + ')</span>' : '') + '</dd></dl>';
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
  // the selected datasets that take a value typed for the dataset shown: a value in Ω·cm² means something else in a dataset in
  // Ω, so R, C, L ... are set only where Z has the same unit (n and τ in all)
  function takers(n) {
    var ds = Y.state.first(), pp = info(n), list = Y.state.selected();
    return !pp || !Y.units.dependsOnZ(pp.unit) ? list : list.filter(function (d) { return Y.state.zUnit(d) === Y.state.zUnit(ds); });
  }
  function withUnit(n, text) { var u = Y.state.paramUnit(n, Y.state.first()); return text + (u ? ' ' + u : ''); }
  // the other selected datasets that did not take the value of n, as their Z has another unit: '' when there are none
  function notTaken(n) {
    var left = Y.state.selected().length - takers(n).length;
    return left ? ' Not changed in ' + left + ' selected dataset' + (left === 1 ? '' : 's') + ' with another unit of Z.' : '';
  }
  // the value typed, or given with Enter, is already there: said only when it could not go to other selected datasets
  function already(n) { var left = notTaken(n); if (left) Y.ui.toast(n + ' is already ' + withUnit(n, fmtVal(Y.state.first().p[n])) + '.' + left, 'warn'); }
  function changeValue(n, v, burst) {
    var list = takers(n), left = notTaken(n);
    if (!list.some(function (ds) { return ds.p[n] !== v; })) { if (!burst) already(n); return; }
    var merge = burst ? 'step ' + n + ' ' + list.map(function (ds) { return ds.id; }).join(',') : null;
    Y.history.take('parameter ' + n, { merge: merge });
    Y.state.setParam(n, v, list);
    Y.ui.toast(n + ' set to ' + withUnit(n, fmtVal(v)) + '.' + left, left ? 'warn' : 'info', merge);
  }

  // enter: the Enter key, the only way an unchanged text acts (see below); leaving the field, Esc and F9 do not copy it
  function commitInput(inp, enter) {
    var row = inp.closest('.prow'), n = row.getAttribute('data-name'), ds = Y.state.first();
    if (!ds) return;
    if (S.busy) { inp.value = fmtVal(ds.p[n]); return; }  // a running fit owns the values
    // the text of the value shown: nothing was typed, so nothing changes (the fit statistics stay). Only Enter gives
    // that exact value (not the rounded text) to the other selected datasets, when some of them have another one
    var shown = inp.value === fmtVal(ds.p[n]);
    if (shown && (!enter || takers(n).every(function (d) { return d.p[n] === ds.p[n]; }))) { if (enter) already(n); return; }
    var v = shown ? ds.p[n] : Y.ui.parseNum(inp.value);
    if (!isFinite(v)) { inp.value = fmtVal(ds.p[n]); Y.ui.toast('Not a number: ' + n + ' unchanged.', 'warn'); return; }
    var c = clampVal(n, v);
    var L = S.model.limits[n];
    if (c !== v) Y.ui.toast(n + ' kept within its limits, ' + fmtVal(L.min) + ' to ' + (fmtVal(L.max) + ' ' + Y.state.paramUnit(n, ds)).trim() + ' (see Settings).' +
      (setForOther(n) ? ' You set these numbers for Z in ' + L.unit + '.' : ''), 'warn');
    changeValue(n, c);
    inp.value = fmtVal(ds.p[n]);                          // the value set, so that leaving the field does not warn again
  }

  function step(n, dir, e) {
    var ds = Y.state.first(), pp = info(n);
    if (!ds || !pp || S.busy) return;
    var v = ds.p[n], big = e.shiftKey, fine = e.altKey || e.ctrlKey;
    if (pp.scale === 'log' && v > 0) v *= Math.pow(big ? 1.1 : fine ? 1.002 : 1.02, dir);
    else v += dir * (big ? 0.05 : fine ? 0.001 : 0.005);
    // the field of n shows the new value, also while it has the focus; a value being typed in another field stays
    var was = editing;
    if (was === n) editing = null;
    changeValue(n, clampVal(n, +v.toPrecision(12)), true);
    editing = was;
  }

  function bindList() {
    var host = $('#param-list');
    // the ±10 % band of the parameter whose row the mouse is on, else the row with the keyboard focus (Y.plots.ghost)
    function rowName(el) { var r = el && el.closest ? el.closest('.prow') : null; return r ? r.getAttribute('data-name') : null; }
    host.addEventListener('mouseover', function (e) { Y.plots.ghost(rowName(e.target)); });
    host.addEventListener('mouseleave', function () { Y.plots.ghost(host.contains(document.activeElement) ? rowName(document.activeElement) : null); });
    host.addEventListener('focusin', function (e) { Y.plots.ghost(rowName(e.target)); });
    host.addEventListener('focusout', function (e) { if (!host.contains(e.relatedTarget) && !host.matches(':hover')) Y.plots.ghost(null); });
    host.addEventListener('focusin', function (e) { if (e.target.classList.contains('pv')) editing = e.target.closest('.prow').getAttribute('data-name'); });
    host.addEventListener('focusout', function (e) { if (e.target.classList.contains('pv')) { commitInput(e.target); editing = null; renderValues(); } });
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
      e.preventDefault();
      // with Shift, browsers turn the wheel into a horizontal scroll (deltaY 0, deltaX set): take that one then.
      // Without Shift, a mostly sideways movement is a swipe on a trackpad and changes nothing
      var d = e.shiftKey ? e.deltaY || e.deltaX : Math.abs(e.deltaX) > Math.abs(e.deltaY) ? 0 : e.deltaY;
      if (!d) return;
      step(row.getAttribute('data-name'), d < 0 ? 1 : -1, e);
    }, { passive: false });
    host.addEventListener('click', function (e) {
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

  // ---------------------------------------------------------------- Parameters tab
  var GROUPS = [
    { legend: 'Fit', fields: [
      { key: 'method', label: 'Method', type: 'select', options: [['TRDL', 'Trust-region dogleg, bounded'], ['LMB', 'Levenberg–Marquardt, bounded'], ['LM', 'Levenberg–Marquardt, no bounds'], ['NM', 'Nelder–Mead, bounded']] },
      { key: 'weight', label: 'Weight of each point', type: 'select', options: [['mod', '1/|Z|'], ['mod2', '1/|Z|²'], ['unit', '1 (no weighting)']],
        hint: 'χ²w = Σ w·[(Zr − Zr calc)² + (Zi − Zi calc)²]. With the weights 1 and 1/|Z| its value depends on the unit of Z.' },
      { key: 'maxIter', label: 'Maximum iterations', type: 'int', min: 1, max: 65535, strict: true, hint: 'Whole number from 1 to 65535 (unsigned 16-bit).' },
      { key: 'tol', label: 'Stop when χ² changes less than', type: 'num', positive: true, hint: 'Relative change between two iterations.' }] },
    { legend: 'Data files', fields: [
      { key: 'sep', label: 'Column separator, 3-column files and saved data', type: 'select',
        options: [['auto', 'Detect automatically'], ['tab', 'TAB'], ['space', 'Space'], ['comma', 'Comma'], ['semicolon', 'Semicolon']],
        hint: 'Decimal commas are accepted whenever the separator is not a comma.' },
      { key: 'decimal', label: 'Decimal mark of saved text files', type: 'select',
        options: [['local', 'Local (as this browser writes numbers)'], ['point', 'Point'], ['comma', 'Comma']],
        hint: 'Parameters, data and DRT files. With the comma separator they are always written with points.' },
      { key: 'useSigma', label: 'Use measured standard deviations as weights, w = 1/σ²', type: 'check',
        hint: 'When the file has them (columns of standard deviations). Points without one get the median relative error of the others.' }] },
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
      { key: 'resid', label: 'Residuals', type: 'select', options: [['abs', 'Absolute, in the unit of Z'], ['rel', 'Relative, % of |Z|']] },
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
  function syncSettings() {
    document.querySelectorAll('[data-set]').forEach(function (e) {
      var v = S.settings[e.getAttribute('data-set')];
      if (e.type === 'checkbox') e.checked = !!v;
      else if (document.activeElement !== e) {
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
      var bad = !isFinite(v) || (f.min != null && v < f.min) || (f.max != null && v > f.max) || (f.strict && !Number.isInteger(v)) || (f.positive && !(v > 0));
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
    if (!prog) { host.innerHTML = '<p class="hint">No circuit yet.</p>'; limitUnits(); return; }
    host.innerHTML = '<table class="grid"><thead><tr><th scope="col">Parameter</th><th scope="col">Min</th><th scope="col">Max</th>' +
      '<th scope="col" title="Global fit: one value for all datasets (ticked) or one value per dataset">Shared in global fit</th></tr></thead><tbody>' +
      prog.params.map(function (pp) {
        var L = S.model.limits[pp.name];
        return '<tr data-name="' + pp.name + '"><th scope="row">' + pp.name + ' <small></small></th>' +
          '<td><input id="lim_' + pp.name + '_min" data-lim="min" aria-label="' + pp.name + ' minimum" value="' + fmtVal(L.min) + '" inputmode="decimal" spellcheck="false" autocomplete="off"></td>' +
          '<td><input id="lim_' + pp.name + '_max" data-lim="max" aria-label="' + pp.name + ' maximum" value="' + fmtVal(L.max) + '" inputmode="decimal" spellcheck="false" autocomplete="off"></td>' +
          '<td><input type="checkbox" data-shared aria-label="' + pp.name + ' shared in the global fit"' + (S.model.shared[pp.name] ? ' checked' : '') + '></td></tr>';
      }).join('') + '</tbody></table>';
    limitUnits();
  }
  // the unit of a limit: that of the dataset shown, as in the parameter list, or with none selected the one in Y.state.limitUnit.
  // Another dataset, or a normalization, can change it while the limits stay: they are plain numbers for all datasets. The note under the
  // table says so when the units of Z differ, and names the limits that the user set for another unit than the one shown
  function limitText(n) { var pp = info(n); return pp ? Y.units.param(pp.unit, Y.state.limitUnit(n)) : ''; }
  function setForOther(n) { var L = S.model.limits[n]; return !!L && !!L.unit && L.unit !== Y.state.limitUnit(n); }
  function limitUnits() {
    document.querySelectorAll('#limits tbody tr').forEach(function (tr) {
      var el = tr.querySelector('small'), u = limitText(tr.getAttribute('data-name'));
      if (el.textContent !== u) el.textContent = u;
    });
    var note = $('#limits-units'), others = Y.state.names().filter(setForOther), text = [];
    if (!note) return;
    if (S.model.prog && !Y.state.zUnitOf(S.datasets) && S.datasets.length) text.push('The datasets have different units of Z. A limit is one number for all of them, used in the unit of each.');
    Y.units.Z.forEach(function (u) {
      var list = others.filter(function (n) { return S.model.limits[n].unit === u; });
      if (list.length) text.push('The limits of ' + list.join(', ') + ' were set for Z in ' + u + ', and the same numbers are used for Z in ' + Y.state.limitUnit(list[0]) +
        '. Correct them, or press Enter in the field of a limit that is right.');
    });
    text = text.join(' ');
    if (note.textContent !== text) note.textContent = text;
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
    if (!tr) return;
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
    var L = S.model.limits[n], v = e.target.value === fmtVal(L[which]) ? L[which] : Y.ui.parseNum(e.target.value), before = L.unit;
    var bad = !isFinite(v) || (which === 'min' ? v >= L.max : v <= L.min);
    Y.ui.fieldError(e.target, !bad ? '' : !isFinite(v) ? 'Not a number.' : which === 'min' ? 'Must be below the maximum, ' + fmtVal(L.max) + '.' : 'Must be above the minimum, ' + fmtVal(L.min) + '.');
    if (bad) { Y.ui.toast('Limits of ' + n + ': min must be below max.', 'warn'); return; }
    if (v === L[which] && !setForOther(n)) return;
    Y.history.take('limits of ' + n);
    Y.state.setLimit(n, which, v);
    dropRefused(tr, function (x) { return L[x.getAttribute('data-lim')]; });
    limitUnits();
    Y.ui.toast('Limits of ' + n + ': ' + fmtVal(L.min) + ' to ' + (fmtVal(L.max) + ' ' + limitText(n)).trim() + (before && before !== L.unit ? ' (set for ' + before + ' before)' : '') + '.', 'info');
  }
  // Enter in a limit that was set for another unit of Z than the one shown: its number is right for this one, too. The browser tells no
  // change for a number that stays; for another one, onLimit follows from the change
  function onLimitKey(e) {
    var which = e.target.getAttribute('data-lim'), n = which && e.target.closest('tr').getAttribute('data-name');
    if (e.key !== 'Enter' || !which || !setForOther(n)) return;
    var used = S.model.limits[n][which];
    if (e.target.value === fmtVal(used) || Y.ui.parseNum(e.target.value) === used) onLimit(e);
  }

  function renderElementDefaults() {
    $('#elem-defaults').innerHTML = '<table class="grid"><thead><tr><th scope="col">Element</th><th scope="col">Parameter</th><th scope="col">Start value</th><th scope="col">Min</th><th scope="col">Max</th><th scope="col">Fit</th></tr></thead><tbody>' +
      Y.elementKinds.map(function (k) {
        return Y.elements[k].params.map(function (p, i) {
          var d = Y.paramDefault(k, i), nm = esc(k + ' ' + p.label), id = 'ef_' + k + '_' + i;      // the names say element and parameter: R resistance start value
          function fld(f, what) { return '<td><input id="' + id + '_' + f + '" data-ef="' + f + '" aria-label="' + nm + ', ' + what + '" value="' + fmtVal(d[f]) + '" inputmode="decimal" spellcheck="false" autocomplete="off"></td>'; }
          return '<tr data-kind="' + k + '" data-i="' + i + '"><td>' + (i ? '' : '<b>' + k + '</b>') + '</td><th scope="row">' + p.label + (p.unit ? ' <small>' + esc(p.unit) + '</small>' : '') + '</th>' +
            fld('def', 'start value') + fld('min', 'minimum') + fld('max', 'maximum') +
            '<td><input type="checkbox" data-ef="fit" aria-label="' + nm + ', fitted by default"' + (d.fit ? ' checked' : '') + '></td></tr>';
        }).join('');
      }).join('') + '</tbody></table>';
    renderValues();                                        // without a selected dataset, the parameter list shows these values
  }
  // start value, min and max must fit together (min < max, min <= start value <= max); otherwise nothing is saved
  function onElem(e) {
    var tr = e.target.closest('tr'), f = e.target.getAttribute('data-ef');
    if (!tr || !f) return;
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
    if (f !== 'fit') dropRefused(tr, function (x) { return Y.paramDefault(k, i)[x.getAttribute('data-ef')]; });   // a tick leaves the numbers: a refused one keeps its error
    Y.state.saveElementOverrides();
    renderValues();                                        // the parameter list, as above
    Y.ui.toast('Saved: new ' + k + ' elements start with these values.', 'info');
  }

  function bindTab() {
    $('#settings-form').addEventListener('change', onSetting);
    $('#sp-fit').addEventListener('change', onSetting);
    $('#limits').addEventListener('change', onLimit);
    $('#limits').addEventListener('keydown', onLimitKey);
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
      Y.ui.confirm('Reset fit, data, simulation and plot settings to their original values?', 'Reset settings', false, 'Reset settings').then(function (ok) {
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
    Y.bus.on('settings', function (k) { syncSettings(); if (k === '*') renderElementDefaults(); });   // '*': a project or undo may bring other element values
    Y.bus.on('elements', renderElementDefaults);          // undo of a change of the element values alone
    Y.bus.on('fitmode', renderValues);
    // in the limits table, only the tick of that parameter: the focus stays on it, and a refused value in its field
    Y.bus.on('shared', function (s) {
      var box = document.querySelector('#limits tr[data-name="' + s.name + '"] [data-shared]');
      renderValues();
      if (box) box.checked = !!S.model.shared[s.name];
    });
    Y.bus.on('limits', renderLimits);
    // values and fit flags are locked while a fit runs: results would overwrite edits made meanwhile
    Y.bus.on('busy', function (b) {
      if (b && editing) { var a = document.activeElement; if (a && a.blur) a.blur(); }
      var on = !!Y.state.first() && !b;
      document.querySelectorAll('#param-list .pv, #param-list .pf').forEach(function (el) { el.disabled = !on; });
      document.querySelectorAll('#param-list .pl').forEach(lockAble);
      if (!b) renderValues();                            // the padlock tooltips again
    });
    renderList(); renderLimits();
  }

  // A value typed in a field and not yet committed (Enter or Tab) is committed now: F9 starts a fit from it rather
  // than from the old value (the fit blurs the field, and a running fit would then throw the text away).
  function commitEditing() {
    var a = document.activeElement;
    if (a && a.classList && a.classList.contains('pv') && a.closest('#param-list')) commitInput(a);
  }

  return { init: init, fmtVal: fmtVal, commitEditing: commitEditing };
})();
