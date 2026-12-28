/*  Dataset list: click selects, Ctrl+click toggles, Shift+click selects a range, Ctrl+A all,
 *  arrows, Home and End move, Delete removes, double-click or F2 renames, drag a row to reorder.
 *  Keys only: Shift+arrows extend the selection, Ctrl+arrows move the cursor without selecting and Space (or
 *  Ctrl+Space) then adds or removes the row under it, Alt+arrows move that row up or down the list.
 *  ← → above the list (with two datasets or more) select one dataset after the other, to watch a spectrum change along a series.
 *  The mark on the right shows the fit state by colour and shape (green dot fitted, amber triangle fitted but not to be
 *  used as it is: iteration limit, stalled, a parameter at a limit or not determined by the data, a misfit above 5 %; red square failed).
 *  The list is an ARIA listbox: the row under the cursor is its active descendant.
 */
Y.datasetsPanel = (function () {
  'use strict';
  var S = Y.state.S, esc = Y.ui.esc, list = null, dragId = null, cursor = null;
  function $(s) { return document.querySelector(s); }
  function fmt(v) { return (typeof v === 'number' && isFinite(v)) ? v.toExponential(3) : '—'; }
  function nameTip(d) { return d.name + ', ' + d.f.length + (d.f.length === 1 ? ' point' : ' points') + '. ' + Y.state.unitNote(d) + '.'; }
  // the mark after the name: the correction factor by which Z was multiplied (Data, Correct unit of Z)
  function factorMark(d) {
    var k = d.read && d.read.factor;
    return k ? '<small class="du" title="' + esc(Y.state.unitNote(d)) + '">×' + (+k.toPrecision(4)) + '</small>' : '';
  }

  function statusInfo(d) {
    var st = d.stats, ok = Y.state.fitted(d), poor = ok && Y.state.poorFit(d), notes = ok && !/^no free/.test(st.msg || '') ? Y.state.endNotes(st) : [];
    return {
      cls: st ? (ok ? (poor ? 'warn' : Y.fit.status(st.msg)) : 'bad') : '',
      tip: st ? (!ok ? 'fit failed: ' + (st.msg || '') : (/^no free/.test(st.msg || '') ? 'not fitted, as no parameter is ticked; ' : '') + 'misfit ' + Y.state.misfitText(d) + (poor ? ' of |Z|, the curve is far from the points' : ' of |Z|') + ', χ²red ' + fmt(st.chi2red) + Y.state.chiUnit(d) + ', R² ' + (Number.isFinite(st.r2) ? st.r2.toFixed(5) : '—') + (notes.length ? '; ' + notes.join('; ') : '')) : 'not fitted'
    };
  }
  function rowHTML(d) {
    var on = S.sel.has(d.id), s = statusInfo(d);
    return '<div class="ds' + (on ? ' on' : '') + '" id="ds-row-' + d.id + '" data-id="' + d.id + '" draggable="true" role="option" aria-selected="' + on + '">' +
      '<i class="sw" style="--dataset-color:' + Y.plots.colorVar(d) + '"></i><span class="nm" title="' + esc(nameTip(d)) + '">' + esc(d.name) + '</span>' +
      factorMark(d) +
      '<span class="st ' + s.cls + '" role="img" aria-label="' + esc(s.tip) + '" title="' + esc(s.tip) + '"></span></div>';
  }
  function render() {
    if (renaming) renaming();                              // a name being typed is taken before the list is built again
    if (!S.datasets.length) {
      list.innerHTML = '<div class="empty-list"><p>No datasets yet.</p><p>Use File, drop files on this window, or ' +
        '<button type="button" class="link" data-act="demo">load the demo (24 SOFC spectra and their circuit)</button>.</p></div>';
    } else list.innerHTML = S.datasets.map(rowHTML).join('');
    list.setAttribute('role', S.datasets.length ? 'listbox' : 'group');     // the empty list holds a text and a button, not options
    if (S.datasets.length) list.setAttribute('aria-multiselectable', 'true'); else list.removeAttribute('aria-multiselectable');
    count();
    syncCursor();
  }
  // the row the keys act on: the cursor when it still exists, else the dataset shown in Parameters
  function syncCursor() {
    if (cursor != null && !Y.state.byId(cursor)) cursor = null;
    var f = Y.state.first(), id = cursor != null ? cursor : (f ? f.id : null), row = id != null ? rowOf(id) : null;
    list.querySelectorAll('.ds.cur').forEach(function (r) { if (r !== row) r.classList.remove('cur'); });
    if (row) { row.classList.add('cur'); list.setAttribute('aria-activedescendant', row.id); } else list.removeAttribute('aria-activedescendant');
  }
  function count() { $('#ds-count').textContent = S.datasets.length ? S.sel.size + ' of ' + S.datasets.length + ' selected' : ''; syncStep(); }

  // ← → above the list: the previous or next dataset alone. With several selected, → starts at the first of them and ← at the last;
  // with none, at the top and at the bottom of the list. -1: there is no further one
  function stepTo(dir) {
    var arr = S.datasets, sel = Y.state.selected(), n = arr.length, i;
    if (sel.length > 1) return arr.indexOf(sel[dir > 0 ? 0 : sel.length - 1]);
    i = sel.length ? arr.indexOf(sel[0]) + dir : dir > 0 ? 0 : n - 1;
    return i < n ? i : -1;
  }
  function syncStep() {
    var box = $('#ds-step'), few = S.datasets.length < 2;
    if (!box) return;
    if (few && box.contains(document.activeElement)) list.focus();         // the buttons go away: the focus stays in the panel
    box.hidden = few;
    if (few) return;
    [['#ds-prev', -1, 'Previous'], ['#ds-next', 1, 'Next']].forEach(function (b) {
      var el = $(b[0]), j = stepTo(b[1]);
      if (j >= 0) el.dataset.tip = (S.sel.size > 1 ? 'Show only ' : b[2] + ' dataset: ') + S.datasets[j].name + ' (' + (j + 1) + ' of ' + S.datasets.length + ')';
      Y.ui.able(el, j >= 0 ? '' : b[1] < 0 ? 'This is the first dataset of the list.' : 'This is the last dataset of the list.');
    });
  }
  function step(dir) {
    var j = stepTo(dir);
    if (j < 0) return;
    cursor = S.datasets[j].id; free = false;
    Y.state.selectIds([cursor]);
    var r = rowOf(cursor);
    if (r) r.scrollIntoView({ block: 'nearest' });
  }
  function updateSel() {
    var rows = list.children;
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i], id = +r.getAttribute('data-id');
      if (!id) continue;
      var on = S.sel.has(id);
      if (r.classList.contains('on') !== on) { r.classList.toggle('on', on); r.setAttribute('aria-selected', String(on)); }
    }
    count();
    if (!own) free = false;                                                  // the selection was changed elsewhere (← → in Parameters, select>>):
    if (cursor != null && !S.sel.has(cursor) && !free) cursor = null;       // the keys follow it again
    syncCursor();
  }
  function rowOf(id) { return list.querySelector('.ds[data-id="' + id + '"]'); }

  var renaming = null;
  function rename(id) {
    var row = rowOf(id), d = Y.state.byId(id);
    if (!row || !d) return;
    if (S.busy) { Y.ui.toast(Y.state.busyText(), 'warn'); return; }   // datasets are not edited during a fit
    var nm = row.querySelector('.nm'), inp = document.createElement('input'), done = false;
    inp.className = 'rename'; inp.value = d.name; inp.setAttribute('aria-label', 'New name');
    nm.replaceWith(inp); inp.focus(); inp.select();
    row.draggable = false;                                 // the mouse selects text in the field; the row is drawn again at the end
    // refocus: the list gets the focus back (Enter, Escape, or a blur that leaves the focus nowhere). A click on
    // another control (command line, a parameter) keeps the focus there: keys typed next must not reach the list,
    // where Space, the arrows and Delete act on the datasets.
    function end(save, refocus) {
      if (done) return;
      done = true; renaming = null;
      var nm2 = Y.state.cleanName(inp.value);
      if (save && nm2 && nm2 !== d.name) {
        var was = d.name;
        Y.history.take('rename ' + was);
        Y.state.rename(id, nm2);
        Y.ui.toast('Renamed ' + was + ' to ' + nm2 + '.', 'info');
      } else render();
      if (refocus) list.focus();
    }
    // a dataset that Undo or a project replaced meanwhile keeps its name
    renaming = function () { end(Y.state.byId(id) === d, false); };
    // the keys of the list do not act while a name is typed (see init); F9 and Ctrl+S do
    inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') end(true, true); else if (e.key === 'Escape') end(false, true); });
    inp.addEventListener('blur', function (e) { end(true, !e.relatedTarget || list.contains(e.relatedTarget)); });
    inp.addEventListener('click', function (e) { e.stopPropagation(); });
    inp.addEventListener('dblclick', function (e) { e.stopPropagation(); });
  }

  // free: the cursor was moved with Ctrl+arrows and may sit on a row that is not selected. own: the list itself is
  // changing the selection (the bus is synchronous), so updateSel keeps a free cursor
  var free = false, own = false;
  function mine(fn) { own = true; try { fn(); } finally { own = false; } }
  // the row F2, Space and Alt+arrows act on: the cursor while it is free or selected, else the dataset shown in Parameters
  function curId() {
    var f = Y.state.first();
    return cursor != null && Y.state.byId(cursor) && (free || S.sel.has(cursor)) ? cursor : (f ? f.id : null);
  }
  function moveSel(dir, extend, only) {
    var arr = S.datasets;
    if (!arr.length) return;
    // from the row with the cursor ring (curId: the cursor, else the dataset shown in Parameters, which ← → in
    // Parameters can change), as the ring is drawn; Shift still extends from the anchor (Y.state.range)
    var ref = curId();
    var i = arr.findIndex(function (d) { return d.id === ref; });
    var j = dir === 'first' ? 0 : dir === 'last' ? arr.length - 1 : Math.max(0, Math.min(arr.length - 1, i < 0 ? 0 : i + dir));
    cursor = arr[j].id; free = !!only;
    if (only) syncCursor(); else mine(function () { if (extend) Y.state.range(cursor); else Y.state.selectIds([cursor]); });
    var r = rowOf(cursor);
    if (r) r.scrollIntoView({ block: 'nearest' });
  }
  // Alt+arrows: the row under the cursor moves one place up or down (as dragging it there)
  function moveRow(dir) {
    var arr = S.datasets, id = curId();
    var i = arr.findIndex(function (d) { return d.id === id; }), j = i + dir;
    if (i < 0 || j < 0 || j >= arr.length) return;
    if (S.busy) { Y.ui.toast(Y.state.busyText(), 'warn'); return; }
    var before = dir < 0 ? arr[j].id : (arr[j + 1] ? arr[j + 1].id : null), name = arr[i].name;
    Y.history.take('reorder datasets', { merge: 'reorder' + id });  // one restore point for a burst of Alt+arrow presses on one row
    cursor = id;
    Y.state.move(id, before);
    var r = rowOf(id);
    if (r) r.scrollIntoView({ block: 'nearest' });
    Y.ui.toast('Moved ' + name + ' to place ' + (j + 1) + ' of ' + arr.length + '.', 'info', 'reorder' + id);   // one log line per row, as the restore point
  }

  function init() {
    list = $('#ds-list');
    if ($('#ds-step')) { $('#ds-prev').addEventListener('click', function () { step(-1); }); $('#ds-next').addEventListener('click', function () { step(1); }); }
    list.addEventListener('click', function (e) {
      if (e.target.closest('[data-act="demo"]')) { Y.cmd.demo(); return; }
      var row = e.target.closest('.ds');
      if (!row) return;
      var id = +row.getAttribute('data-id');
      cursor = id; free = false;
      if (e.shiftKey) Y.state.range(id);
      else if (e.ctrlKey || e.metaKey) Y.state.toggle(id);
      else Y.state.selectIds([id]);
    });
    list.addEventListener('dblclick', function (e) { var row = e.target.closest('.ds'); if (row) rename(+row.getAttribute('data-id')); });
    list.addEventListener('keydown', function (e) {
      if (e.target.tagName === 'INPUT') return;                              // the name being typed (rename)
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); mine(Y.state.selectAll); }
      else if (e.key === 'Delete') { e.preventDefault(); if (!e.repeat) Y.cmd.deleteDatasets(); }      // a key held down deletes once
      else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && e.altKey) { e.preventDefault(); moveRow(e.key === 'ArrowDown' ? 1 : -1); }
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); moveSel(e.key === 'ArrowDown' ? 1 : -1, e.shiftKey, (e.ctrlKey || e.metaKey) && !e.shiftKey); }
      else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); moveSel(e.key === 'Home' ? 'first' : 'last', e.shiftKey, (e.ctrlKey || e.metaKey) && !e.shiftKey); }
      else if (e.key === ' ' && e.target === list) {                         // adds or removes the row under the cursor
        e.preventDefault();
        var cid = curId();
        if (cid == null && S.datasets[0]) cid = S.datasets[0].id;
        if (cid != null) { cursor = cid; free = true; mine(function () { Y.state.toggle(cid); }); }
      }
      else if (e.key === 'F2') {                                             // renames the row under the cursor
        e.preventDefault();
        var rid = curId();
        if (rid != null) rename(rid);
      }
    });
    list.addEventListener('dragstart', function (e) {
      var row = e.target.closest && e.target.closest('.ds');
      if (!row || row.querySelector('.rename')) return;                     // text dragged in the name field moves no dataset
      if (S.busy) { e.preventDefault(); return; }
      dragId = +row.getAttribute('data-id');
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('application/x-yappari-dataset', String(dragId));
    });
    list.addEventListener('dragover', function (e) {
      if (dragId == null) return;
      e.preventDefault();
      var row = e.target.closest('.ds');
      list.querySelectorAll('.drop').forEach(function (r) { if (r !== row) r.classList.remove('drop'); });
      if (row) row.classList.add('drop');
    });
    list.addEventListener('drop', function (e) {
      if (dragId == null) return;
      e.preventDefault(); e.stopPropagation();
      if (!S.busy) {
        var row = e.target.closest('.ds'), toId = row ? +row.getAttribute('data-id') : null;
        var cur = S.datasets.findIndex(function (d) { return d.id === dragId; });
        var nxt = toId == null ? S.datasets.length : S.datasets.findIndex(function (d) { return d.id === toId; });
        if (cur >= 0 && toId !== dragId && nxt !== cur && nxt !== cur + 1) {
          Y.history.take('reorder datasets');
          Y.state.move(dragId, toId);
          Y.ui.toast('Reordered datasets.', 'info');
        }
      }
      dragId = null;
    });
    list.addEventListener('dragend', function () {
      dragId = null;
      list.querySelectorAll('.drop').forEach(function (r) { r.classList.remove('drop'); });
    });
    function syncStatus() {
      // the rows in the order of the datasets (looking each one up in the list would take minutes with thousands of them)
      var rows = new Map();
      list.querySelectorAll('.ds').forEach(function (r) { rows.set(+r.getAttribute('data-id'), r); });
      S.datasets.forEach(function (d) {
        var row = rows.get(d.id);
        if (!row) return;
        var s = statusInfo(d), dot = row.querySelector('.st'), nm = row.querySelector('.nm');
        if (dot) { dot.className = 'st' + (s.cls ? ' ' + s.cls : ''); dot.setAttribute('aria-label', s.tip); dot.title = s.tip; }
        if (nm) nm.title = nameTip(d);
      });
    }
    Y.bus.on('datasets', render);
    Y.bus.on('selection', updateSel);
    Y.bus.on('stats', syncStatus);
    Y.bus.on('model', syncStatus);
    Y.bus.on('params', syncStatus);
    Y.bus.on('data', render);
    render();
  }

  return { init: init };
})();
