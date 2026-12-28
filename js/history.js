/*  History of restore points. Before every command or action that changes datasets, the datasets (data, the unit in which they were read,
 *  masks, standard deviations, labels, parameters, fit results), the selection (with the dataset shown in Parameters) and the
 *  circuit (with its limits and shared flags) are kept; before one that replaces the settings or the start values of new
 *  elements, these too, and before a project is opened also the mode (Individual, Series or Global) and the lines of the Log. Restore points are incremental: the data arrays of a dataset (f, Zr, Zi, mask, σ) are copied
 *  only when their content differs from the newest restore point that holds that dataset; otherwise that copy is shared
 *  (counted once). Restore points stay in memory up to 256 MB (at most 200); the oldest are dropped first, and none is
 *  kept when the datasets alone take more: that change cannot be undone, and Undo says so. The Log shows a "Restore before" button on the line of each action whose
 *  restore point is still kept; "undo" goes back one step, and "redo" takes a step undone again, until something else is changed. Both also bring back the settings, the start values, the mode and
 *  the Log that the actions undone replaced; a single setting changed by hand has no restore point, but it ends a Redo that would replace the settings.
 */
Y.history = (function () {
  'use strict';
  var S = Y.state.S, MAX_BYTES = 256 * 1024 * 1024, MAX_POINTS = 200, MERGE_MS = 1500;
  // ahead: the states that Undo left, for Redo, the last one at the end; any other change drops them
  var points = [], ahead = [], nextId = 1, pending = null, bytes = 0, warned = false;
  // the last change when no restore point could be kept for it, else ''; and what this was before that one
  var lost = '', lostBefore = '';
  // DATA: the arrays shared between restore points. latest: dataset id -> its newest record still kept (the copy to
  // compare with). refs: array -> { n: restore points holding it, size }; bytes counts each array once.
  var DATA = ['f', 'zr', 'zi', 'mask', 'sr', 'si'], latest = new Map(), refs = new Map();

  function same(a, b) {                                  // same content (NaN equals NaN)
    if (!a || !b || a.length !== b.length || a.constructor !== b.constructor) return false;
    for (var i = 0; i < a.length; i++) { var x = a[i], y = b[i]; if (x !== y && (x === x || y === y)) return false; }
    return true;
  }
  function hold(a) {
    var e = refs.get(a);
    if (e) e.n++; else { refs.set(a, { n: 1, size: a.byteLength }); bytes += a.byteLength; }
    return a;
  }
  function release(a) { var e = refs.get(a); if (e && !--e.n) { refs.delete(a); bytes -= e.size; } }
  // a record never shares an array with the live dataset (that one can be changed in place); it shares the copy of the
  // newest kept record of the same dataset when the content is the same
  function record(d) {
    var prev = latest.get(d.id), r = { id: d.id, name: d.name, read: d.read, look: d.look, notes: (d.notes || []).slice(),
      p: Object.assign({}, d.p), fit: Object.assign({}, d.fit), mem: d.mem ? Object.assign({}, d.mem) : null, stats: d.stats };
    DATA.forEach(function (k) {
      var a = d[k];
      r[k] = !a ? null : hold(prev && same(prev[k], a) ? prev[k] : a.constructor.from(a));
    });
    r.over = 400 + 80 * Object.keys(r.p).length + 8 * r.notes.length;
    bytes += r.over;
    return r;
  }
  function forget(r) {
    DATA.forEach(function (k) { if (r[k]) release(r[k]); });
    bytes -= r.over;
    if (latest.get(r.id) === r) latest.delete(r.id);
  }
  // what one restore point holds when it is the only one kept
  function fullSize(pt) {
    return pt.recs.reduce(function (a, r) { return a + r.over + DATA.reduce(function (b, k) { return b + (r[k] ? r[k].byteLength : 0); }, 0); }, 0);
  }
  function relink() {                                    // newest kept record of each dataset
    latest.clear();
    var all = ahead.concat(points);
    for (var i = all.length - 1; i >= 0; i--) all[i].recs.forEach(function (r) { if (!latest.has(r.id)) latest.set(r.id, r); });
  }
  function info() {
    Y.bus.emit('history');
    var el = document.getElementById('history-info');
    if (!el) return;
    el.textContent = points.length ?
      'Restore points: ' + points.length + ' kept in memory, ' + (bytes / 1048576).toFixed(1) + ' MB of at most 256 MB and 200 points (data that did not change are ' +
      'kept once for all of them; the oldest are dropped first). ' +
      '“Restore before” brings back the datasets, the selection (with the dataset shown in Parameters) and the circuit (with its limits and shared flags) ' +
      'as they were just before that action, and the settings, the mode (Individual, Series or Global) and the start values of new elements if it or a later action replaced ' +
      'them (a single setting changed by hand has no restore point); undo goes back one step.' :
      'A restore point is kept before every action that changes datasets; the line of that action then gets a “Restore before” button.';
  }
  function drop(pt) {
    pt.recs.forEach(forget);
    var b = document.querySelector('#log-list [data-restore="' + pt.id + '"]');
    if (b) b.remove();
    if (pending === pt.id) pending = null;
  }
  // opts.settings: also keep the settings and the start values of new elements (for actions that replace them, such as
  // opening a project). opts.elements: the start values of new elements only; the settings are left as they are.
  // opts.project: also what only opening a project replaces, the mode of the fit and the lines of the Log kept for the project.
  // opts.merge: a key for a burst of small edits (mouse wheel or arrow keys on one parameter). While the newest restore
  // point has the same key and is less than MERGE_MS old (counted from the last edit), no new one is taken, so the
  // burst is one step of undo and older restore points are not pushed out.
  function take(label, opts) {
    var last = points[points.length - 1], now = Date.now(), merge = (opts && opts.merge) || null;
    if (merge && last && last.merge === merge && !lost && now - last.at < MERGE_MS) { noRedo(); last.at = now; pending = null; return last.id; }
    noRedo();
    var pt = capture(label, opts, merge), recs = pt.recs;
    pt.lost = lost;
    if (fullSize(pt) > MAX_BYTES) {                      // the datasets alone take more than the memory for restore points
      recs.forEach(forget); relink(); pending = null; lostBefore = lost; lost = label;
      if (!warned && Y.ui) { warned = true; Y.ui.log('No restore point is kept, so changes cannot be undone: the datasets take more than 256 MB. Delete those that are not needed, or work on part of them at a time.', 'warn'); }
      info();
      return null;
    }
    recs.forEach(function (r) { latest.set(r.id, r); });
    points.push(pt); pending = pt.id; lost = ''; warned = false;
    trim();
    info();
    return pt.id;
  }
  // the state of now
  function capture(label, opts, merge) {
    var recs = S.datasets.map(record);
    return { id: nextId++, label: label, time: new Date(), cdc: S.model.cdc, limits: JSON.parse(JSON.stringify(S.model.limits)),
               settings: opts && opts.settings ? JSON.parse(JSON.stringify(S.settings)) : null,
               elements: opts && (opts.settings || opts.elements) ? JSON.parse(JSON.stringify(Y.elementOverrides || {})) : null,
               mode: opts && opts.project ? S.fitMode : null, log: opts && opts.project ? Y.ui.logEntries() : null,
               shared: Object.assign({}, S.model.shared), recs: recs, sel: Array.from(S.sel), focus: S.focus, anchor: S.anchor, simCount: S.simCount, merge: merge || null, at: Date.now(), lost: '' };
  }
  function noRedo() { if (ahead.length) { ahead.forEach(drop); ahead = []; relink(); } }
  // at most 256 MB and 200 points: what Redo could bring back goes first, the furthest step at first, then the oldest restore points
  function trim() {
    while (points.length + ahead.length > 1 && (bytes > MAX_BYTES || points.length > MAX_POINTS)) drop(bytes > MAX_BYTES && ahead.length ? ahead.shift() : points.shift());
  }
  // the change for which no restore point could be kept was not made (its question was cancelled)
  function unchanged() { lost = lostBefore; info(); }
  // why Undo cannot run now, '' when it can. Without a restore point of the last change it would undo an earlier one, too
  function why() {
    return !lost ? points.length ? '' : 'Nothing to undo.' : 'The last change (' + lost + ') cannot be undone: no restore point was kept, as the datasets take more than 256 MB.' +
      (points.length ? ' “Restore before” in the Log goes back to an earlier state.' : '');
  }
  // id of the restore point taken for the action now being reported (used once, by Y.ui.toast)
  function takePending() { var p = pending; pending = null; return p; }

  function apply(pt) { applying = true; try { put(pt); } finally { applying = false; } }
  function put(pt) {
    if (pt.elements) { Y.elementOverrides = JSON.parse(JSON.stringify(pt.elements)); Y.state.saveElementOverrides(); }
    if (pt.settings) Y.state.replaceSettings(JSON.parse(JSON.stringify(pt.settings)));
    else if (pt.elements) Y.bus.emit('elements');
    if (pt.cdc !== S.model.cdc) Y.state.setModel(pt.cdc ? Y.circuit.parse(pt.cdc) : null, { limits: pt.limits, shared: pt.shared, quiet: true });
    else {
      S.model.limits = JSON.parse(JSON.stringify(pt.limits)); S.model.shared = Object.assign({}, pt.shared);
      Y.state.storeModel();
    }
    var before = new Map(S.datasets.map(function (d) { return [d.id, Y.state.scaleKey(d)]; }));
    S.datasets = pt.recs.map(function (r) { return Y.state.fromRecord(r); });
    S.simCount = pt.simCount;
    // the values of Z of a dataset get another scale: the limits of the views, zoomed or not, are of no use for them
    if (S.datasets.some(function (d) { return before.has(d.id) && before.get(d.id) !== Y.state.scaleKey(d); })) Y.plots.reframe();
    // the selection, the dataset shown and the row where Shift+click starts change together with the datasets, before the
    // events below: the listeners read all of them, and must not find the ids of datasets that are gone
    S.sel = new Set(pt.sel.filter(function (id) { return !!Y.state.byId(id); })); S.focus = pt.focus; S.anchor = pt.anchor;
    ['model', 'datasets', 'selection', 'data'].forEach(function (ev) { Y.bus.emit(ev); });
    Y.bus.emit('params', {}); Y.bus.emit('stats');
    if (pt.mode) Y.state.setFitMode(pt.mode);
    if (pt.log) Y.ui.logRestore(pt.log);
  }
  function when(pt) { return pt.time.toLocaleTimeString(); }

  // the settings (key 'settings'), the start values of new elements ('elements'), the mode ('mode') or the lines of the Log ('log')
  // that repeated undo back to pt gives: those of the first restore point from pt on that keeps them, as only the actions that
  // replace them do (a setting changed by hand before that one stays changed); null: not replaced since
  function thoseOf(pt, key) {
    for (var i = points.indexOf(pt); i < points.length; i++) if (points[i][key]) return points[i][key];
    return null;
  }
  // from the Log: gives what repeated undo would. The restore itself gets a restore point, so it can be undone too
  function restore(id) {
    var pt = points.filter(function (p) { return p.id === id; })[0];
    if (!pt) { Y.ui.toast('That restore point is no longer kept in memory.', 'warn'); return; }
    if (S.busy) { Y.ui.toast(Y.state.busyText(), 'warn'); return; }
    // all of them before take(), which can drop the oldest restore points: also pt itself, and then thoseOf(pt) finds nothing
    var st = thoseOf(pt, 'settings'), el = thoseOf(pt, 'elements'), mode = thoseOf(pt, 'mode'), log = thoseOf(pt, 'log');
    take('restoring the state before ' + pt.label, { settings: !!st, elements: !!el, project: !!mode });
    apply(Object.assign({}, pt, { settings: st, elements: el, mode: mode, log: log }));
    if (points.indexOf(pt) >= 0) pt.recs.forEach(function (r) { latest.set(r.id, r); });   // the datasets are now those of pt
    Y.ui.toast('Restored the state before ' + pt.label + ', as it was at ' + when(pt) + '.', 'ok');
  }
  // one step back: the newest restore point is used and removed, so repeated undo goes further back
  function undo() {
    if (S.busy) { Y.ui.toast(Y.state.busyText(), 'warn'); return; }
    var no = why(), pt = no ? null : points.pop();
    if (no) { Y.ui.toast(no, lost ? 'warn' : 'info'); return; }
    var now = capture(pt.label, replaced(pt));           // for Redo
    now.time = pt.time;
    drop(pt);
    if (fullSize(now) > MAX_BYTES) { now.recs.forEach(forget); noRedo(); } else ahead.push(now);
    relink();
    apply(pt);
    lost = pt.lost;                                      // the change before this one had no restore point: Undo stops there
    trim(); info();
    Y.ui.toast('Undone: ' + pt.label + ' (back to ' + when(pt) + ').', 'ok');
  }

  // what the restore point pt keeps besides the datasets, as options of capture
  function replaced(pt) { return { settings: !!pt.settings, elements: !!pt.elements, project: !!pt.mode }; }
  function whyRedo() { return ahead.length ? '' : points.length ? 'Nothing to redo: Redo takes back an Undo, until something else is changed.' : 'Nothing to redo.'; }
  // the last step undone, done again: the state that Undo left comes back, and Undo can take it back once more
  function redo() {
    if (S.busy) { Y.ui.toast(Y.state.busyText(), 'warn'); return; }
    var no = whyRedo(), to = no ? null : ahead.pop();
    if (no) { Y.ui.toast(no, 'info'); return; }
    var pt = capture(to.label, replaced(to));
    pt.time = to.time; pt.lost = lost; lost = '';
    points.push(pt);
    drop(to); relink();
    apply(to);
    trim(); pending = pt.id; info();
    Y.ui.toast('Redone: ' + to.label + '.', 'ok');
  }

  var applying = false;                                    // Undo, Redo or a restore is setting the state
  function init() {
    // A setting changed by hand: Redo would put the one of before back. Autoscale is switched by every zoom, so it does not count
    Y.bus.on('settings', function (k) { if (k !== '*' && k !== 'plotAuto' && !applying && ahead.some(function (a) { return a.settings; })) { noRedo(); info(); } });
    document.getElementById('log-list').addEventListener('click', function (e) {
      var b = e.target.closest('[data-restore]');
      if (b) restore(+b.getAttribute('data-restore'));
    });
    info();
  }

  return { init: init, take: take, takePending: takePending, restore: restore, undo: undo, redo: redo, why: why, whyRedo: whyRedo,
           newest: function () { return points.length ? points[points.length - 1].id : null; }, unchanged: unchanged, count: function () { return points.length; },
           bytes: function () { return bytes; } };
})();
