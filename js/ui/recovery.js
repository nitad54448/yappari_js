/*  Unsaved changes and recovery copies.
 *
 *  unsaved()   whether datasets, results or the circuit changed since the project was last saved or opened: the page asks before it closes
 *              only then. Settings do not count, the browser keeps them.
 *
 *  Recovery copies are for a browser or a computer that stops before the project was saved. While the program is used, the project (the same
 *  text as that of Save project) is written to the browser's own storage on this computer (IndexedDB "yappari"): some seconds after a change,
 *  and when the page is hidden or closed. There is one copy for each session, a session being one opening of the page. The last KEEP copies are
 *  kept, for DAYS days at most. The next start tells of a session that ended with unsaved changes; File, Recovery copies… brings any copy back.
 *  Whether copies are kept is a choice of this browser ("recovery" in localStorage), not a setting of the project.
 *
 *  Store meta: { id, t: time in ms, n: datasets, cdc, size: characters, saved: the project was saved after the last change, told: the start
 *  told of it already }; store text: { id, text }.
 */
Y.recovery = (function () {
  'use strict';
  var S = Y.state.S, ui = Y.ui, KEEP = 5, DAYS = 30, WAIT = 5000, MAX_POINTS = 400000;
  // changed: since the project was saved; stale: since the copy was written; cost: ms that the last copy took
  var changed = false, stale = false, timer = null, last = 0, cost = 0, opened = null, problem = '', large = false;
  var LOCK = 'yappari session ', me = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  function unsaved() { return changed && S.datasets.length > 0; }
  function on() { return Y.state.load('recovery') !== false; }
  function plural(n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); }

  // ---------------------------------------------------------------- the browser's storage
  function base() {
    if (!opened) opened = new Promise(function (resolve, reject) {
      var r = indexedDB.open('yappari', 1);
      r.onupgradeneeded = function () { r.result.createObjectStore('meta', { keyPath: 'id' }); r.result.createObjectStore('text', { keyPath: 'id' }); };
      r.onsuccess = function () { resolve(r.result); };
      r.onerror = function () { reject(r.error); };
      r.onblocked = function () { reject(new Error('another window holds the storage')); };
    });
    return opened;
  }
  // work(stores by name) in one transaction; resolves, once it is complete, to the result of the request that work returns
  async function transact(mode, work) {
    var db = await base();
    return new Promise(function (resolve, reject) {
      var tr = db.transaction(['meta', 'text'], mode), rq = work({ meta: tr.objectStore('meta'), text: tr.objectStore('text') });
      tr.oncomplete = function () { resolve(rq ? rq.result : undefined); };
      tr.onerror = tr.onabort = function () { reject(tr.error || new Error('the storage of the browser refused')); };
      if (mode === 'readwrite' && tr.commit) tr.commit();  // at once: a page that is being closed does not wait for its answers
    });
  }
  // what the copies are, the newest first
  async function list() {
    var all = await transact('readonly', function (st) { return st.meta.getAll(); });
    return all.sort(function (a, b) { return b.t - a.t; });
  }
  function drop(metas) { return transact('readwrite', function (st) { metas.forEach(function (m) { st.meta.delete(m.id); st.text.delete(m.id); }); }); }
  // The sessions still open in other windows: each one holds a lock for as long as it is open. Without locks, none is known to be open
  async function openIds() {
    try { return (await navigator.locks.query()).held.map(function (l) { return l.name; }).filter(function (n) { return n.indexOf(LOCK) === 0; }).map(function (n) { return n.slice(LOCK.length); }); }
    catch (e) { return []; }
  }

  // ---------------------------------------------------------------- writing
  function failed(e) {
    if (problem) return;
    problem = ui.sentence(String((e && e.message) || e || 'unknown'));
    ui.log('No recovery copies are kept, as the storage of the browser cannot be used (' + problem.replace(/\.$/, '') + '). Save the project from time to time.', 'warn');
  }
  function write() {
    clearTimeout(timer); timer = null;
    if (!stale || problem || !S.datasets.length || !on()) return Promise.resolve();
    var points = S.datasets.reduce(function (a, d) { return a + d.f.length; }, 0), t0 = performance.now(), text;
    if (points > MAX_POINTS) {                             // each copy would stop the page for a moment
      if (!large) ui.log('No recovery copies are kept of more than ' + MAX_POINTS / 1000 + ' 000 points in memory. Save the project from time to time.', 'warn');
      large = true; stale = false;
      return Promise.resolve();
    }
    large = false;
    try { text = Y.writers.projectJSON(S, { log: ui.logEntries(), fitMode: S.fitMode }); } catch (e) { failed(e); return Promise.resolve(); }
    var meta = { id: me, t: Date.now(), n: S.datasets.length, cdc: S.model.cdc, size: text.length, saved: !changed, told: false };
    stale = false; last = meta.t; cost = performance.now() - t0;
    return transact('readwrite', function (st) { st.meta.put(meta); st.text.put({ id: me, text: text }); }).then(prune).catch(failed);
  }
  async function prune() {
    var all = await list(), old = all.filter(function (m, i) { return m.id !== me && (i >= KEEP || Date.now() - m.t > DAYS * 864e5); });
    if (old.length) await drop(old);
  }
  // some seconds after the first change that is not in the copy; a large project, whose copy takes long, less often
  function later() {
    stale = true;
    if (timer === null) timer = setTimeout(write, Math.max(WAIT, last + 50 * cost - Date.now()));
  }

  // ---------------------------------------------------------------- the dialog
  function when(t) { return Y.writers.stamp(new Date(t)).slice(0, 16); }
  async function open() {
    if (S.busy) { ui.toast(Y.state.busyText(), 'warn'); return; }
    var metas, inUse;
    try { metas = (await list()).filter(function (m) { return m.id !== me; }); inUse = await openIds(); }
    catch (e) { ui.toast('The recovery copies cannot be read: ' + ui.sentence(String((e && e.message) || e)), 'err'); return; }
    var body = '<p class="intro">While you work, the project is copied to the storage of this browser, on this computer. Nothing is uploaded. The last ' + KEEP + ' sessions are kept, for ' + DAYS +
      ' days at most. A copy is no replacement for Save project: the browser can delete it.</p>' +
      (metas.length ? '<table class="grid copies"><thead><tr><th></th><th>Copy of</th><th>Datasets</th><th>Circuit</th><th>Project</th></tr></thead><tbody>' + metas.map(function (m, i) {
        return '<tr><td><input type="radio" name="copy" id="copy_' + i + '" value="' + i + '"' + (i ? '' : ' checked') + '></td><td><label for="copy_' + i + '">' + ui.esc(when(m.t)) + '</label></td><td>' + m.n + '</td><td>' +
          ui.esc(m.cdc || '—') + '</td><td>' + (inUse.indexOf(m.id) >= 0 ? 'open in another window' : m.saved ? 'was saved' : 'not saved') + '</td></tr>';
      }).join('') + '</tbody></table>' : '<p>There is no copy of an earlier session.</p>') +
      '<p><label class="chk"><input type="checkbox" id="copy_keep"' + (on() ? ' checked' : '') + '> Keep recovery copies in this browser</label></p>';
    var v = await ui.modal({
      title: 'Recovery copies', wide: true, body: body,
      onOpen: function (el) {
        el.querySelector('#copy_keep').addEventListener('change', function (e) { Y.state.store('recovery', e.target.checked); if (e.target.checked && changed) later(); });
      },
      buttons: (metas.length ? [{ label: 'Delete all copies…', left: true, value: 'delete' }] : []).concat([{ label: 'Close', value: null, primary: !metas.length }],
        metas.length ? [{ label: 'Restore', primary: true, value: function (el) { return metas[+el.querySelector('input[name="copy"]:checked').value]; } }] : [])
    });
    if (v === 'delete') {
      if (!(await ui.confirm('Delete ' + (metas.length === 1 ? 'the recovery copy' : 'the ' + metas.length + ' recovery copies') + ' of earlier sessions? This cannot be undone.', 'Delete', true, 'Recovery copies'))) return;
      try { await drop(metas); ui.toast('Deleted ' + (metas.length === 1 ? 'the recovery copy' : 'the ' + metas.length + ' recovery copies') + ' of earlier sessions.', 'ok'); } catch (e) { ui.toast('The recovery copies were not deleted: ' + ui.sentence(String((e && e.message) || e)), 'err'); }
    } else if (v) await restore(v);
  }
  async function restore(m) {
    try {
      var rec = await transact('readonly', function (st) { return st.text.get(m.id); });
      if (!rec) throw new Error('the browser has deleted it');
      await Y.cmd.openProject(rec.text, when(m.t));
    } catch (e) { ui.toast('The recovery copy was not restored: ' + ui.sentence(String((e && e.message) || e)), 'err'); }
  }

  // ---------------------------------------------------------------- start
  function why() { return typeof indexedDB === 'undefined' || !indexedDB ? 'This browser gives the program no storage for recovery copies.' : ''; }
  async function init() {
    changed = stale = false;                               // what the start itself has sent
    ['datasets', 'data', 'params', 'stats', 'labels', 'model', 'shared', 'limits'].forEach(function (ev) { Y.bus.on(ev, function () { changed = true; if (S.datasets.length) later(); }); });
    Y.bus.on('saved', function () { changed = false; if (S.datasets.length) later(); });
    document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden') write(); });
    window.addEventListener('beforeunload', write); window.addEventListener('pagehide', write);
    if (why()) { problem = why(); return; }
    try {
      if (navigator.locks) navigator.locks.request(LOCK + me, function () { return new Promise(function () {}); }).catch(function () { /* the copy of this session is offered in other windows, too */ });
      await prune();
      var inUse = await openIds(), left = (await list()).filter(function (m) { return m.id !== me && !m.saved && !m.told && inUse.indexOf(m.id) < 0; });
      if (!left.length || S.datasets.length) return;
      await transact('readwrite', function (st) { left.forEach(function (m) { st.meta.put(Object.assign({}, m, { told: true })); }); });
      ui.toast('The project of the last session was not saved. A recovery copy of ' + when(left[0].t) + ' holds its ' + plural(left[0].n, 'dataset') + ': see Recovery copies in the File menu.', 'warn');
      ui.offer('Restore…', 'Restore… the recovery copy of the last session', open);
    } catch (e) { failed(e); }
  }

  open = ui.guard(open);
  return { init: init, unsaved: unsaved, open: open, why: why, write: write };
})();
