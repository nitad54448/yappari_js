/*  Small UI toolkit: modal dialogs (prompt, confirm), drop-down menus, status messages and log,
 *  file picking, progress bar, long tasks in slices, errors inside the program (fault, guard).
 */
Y.ui = (function () {
  'use strict';
  function $(s, r) { return (r || document).querySelector(s); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  // powers are written with a caret in the element table (and so in saved files): on screen they are superscripts,
  // (jω)^n, F·s^(n−1), Ω·s^−½
  function sup(t) { return esc(t).replace(/\^\(([^)]*)\)/g, '<sup>$1</sup>').replace(/\^([^\s·,/()^]+)/g, '<sup>$1</sup>'); }
  function h(tag, attrs, html) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'class') e.className = attrs[k]; else if (k === 'text') e.textContent = attrs[k]; else e.setAttribute(k, attrs[k]);
    });
    if (html != null) e.innerHTML = html;
    return e;
  }
  // accepts 1,5 as well as 1.5
  function parseNum(s) {
    s = String(s == null ? '' : s).trim().replace(/\s+/g, '');
    if (/^[-+]?\d*,\d+([eE][-+]?\d+)?$/.test(s)) s = s.replace(',', '.');
    return s === '' ? NaN : Number(s);
  }

  // ---------------------------------------------------------------- modal
  // o: {title, body (html | Node), wide, buttons: [{label, value | fn(body), primary, danger, left, close:false, onClick(body) -> false keeps it open}]}
  // One dialog at a time: one asked for while another is open (a second file that finishes reading and needs the electrode area)
  // waits until that one is closed. What the code of the closed dialog opens at once goes first, so its questions stay together.
  var isOpen = false, waiting = [], inside = null;       // inside: asks a question in the dialog that is open (see show)
  function modal(o) {
    return new Promise(function (resolve) {
      if (isOpen) waiting.push(function () { show(o, resolve); }); else show(o, resolve);
    });
  }
  function nextDialog() { if (!isOpen && waiting.length) waiting.shift()(); }
  function show(o, resolve) {
    var dlg = $('#dlg'), done = false;
    closeMenu();                                          // a menu left open would stay over the dialog and take its Escape
    isOpen = true;
    function finish(v) {
      if (done) return;
      done = true; isOpen = false; inside = null;
      document.removeEventListener('keydown', escape, true);
      if (answer) { var f = answer; answer = null; f(false); }      // a question still open is answered no
      dlg.close(); resolve(v); setTimeout(nextDialog, 0);
    }
    dlg.innerHTML = '';
    dlg.className = o.size === 'xl' ? 'xl' : (o.wide ? 'wide' : '');
    var box = h('div', { class: 'dlg' });
    box.appendChild(h('h2', { id: 'dlg-title', text: o.title || '' }));
    dlg.setAttribute('aria-labelledby', 'dlg-title');
    var body = h('div', { class: 'body' });
    if (typeof o.body === 'string') body.innerHTML = o.body; else if (o.body) body.appendChild(o.body);
    box.appendChild(body);
    // what the status bar says while the dialog covers it (status): a value refused, a file that could not be read
    box.appendChild(h('p', { id: 'dlg-msg', class: 'dlg-msg', role: 'alert' }));
    var row = h('div', { class: 'btns' });
    box.appendChild(row);
    dlg.appendChild(box);
    (o.buttons || [{ label: 'Close', value: null, primary: true }]).forEach(function (b) {
      var bt = h('button', { type: 'button', class: [b.primary ? 'primary' : '', b.danger ? 'danger' : '', b.left ? 'left' : ''].join(' ').trim(), text: b.label });
      bt.addEventListener('click', function () {
        dialogMsg('');                                     // the message about the click before
        if (b.onClick && b.onClick(body) === false) return;
        if (b.close === false) return;
        var v = typeof b.value === 'function' ? b.value(body) : (b.value === undefined ? null : b.value);
        if (v === null) leave(); else finish(v);
      });
      row.appendChild(bt);
    });
    // A question in this dialog, { text, yes, no }: it stands in place of its buttons, as another dialog would wait until this one is closed.
    // then(true or false) gets the answer; Escape there is the answer no. Closing without a value (Escape, Cancel) asks so first when o.leave gives
    // a question (null for none); the code of an open dialog asks so with Y.ui.ask.
    var ask = null, askedFrom = null, answer = null;
    function back() {
      ask.remove(); ask = null; body.inert = false; row.hidden = false;
      (askedFrom && dlg.contains(askedFrom) ? askedFrom : row.querySelector('button:not([hidden])')).focus();
    }
    function reply(v) { var f = answer; answer = null; back(); f(v); }
    function question(q, then) {
      if (ask) reply(false);                               // one question at a time
      askedFrom = document.activeElement; answer = then;
      ask = h('div', { class: 'btns ask', role: 'alertdialog', 'aria-labelledby': 'dlg-ask' });
      ask.appendChild(h('p', { id: 'dlg-ask', text: q.text }));
      var no = h('button', { type: 'button', class: 'primary', text: q.no }), yes = h('button', { type: 'button', class: 'danger', text: q.yes });
      no.addEventListener('click', function () { reply(false); }); yes.addEventListener('click', function () { reply(true); });
      ask.appendChild(yes); ask.appendChild(no);
      dialogMsg('');
      body.inert = true; row.hidden = true; box.appendChild(ask); no.focus();
      if (!o.leave) document.addEventListener('keydown', escape, true);      // Escape answers no, and does not close the dialog (finish takes the listener away)
    }
    inside = question;
    function leave() {
      if (ask) { reply(false); return; }
      var q = o.leave ? o.leave() : null;
      if (!q) { finish(null); return; }
      question(q, function (yes) { if (yes) finish(null); });
    }
    // the key itself, wherever the focus is, as browsers close a dialog at a second Escape whatever the cancel event says
    function escape(e) { if (e.key === 'Escape' && (o.leave || ask)) { e.preventDefault(); e.stopPropagation(); if (!e.repeat) leave(); } }
    if (o.leave) document.addEventListener('keydown', escape, true);
    dlg.oncancel = function (e) { e.preventDefault(); leave(); };
    dlg.onclose = function () {                                      // closed by the browser itself, which may do so without a cancel event
      if (dlg.open || done) return;
      if (!ask && o.leave && o.leave()) { dlg.showModal(); leave(); } else if (ask) dlg.showModal(); else finish(null);
    };
    body.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type !== 'checkbox') {
        var prim = row.querySelector('.primary');
        if (prim) { e.preventDefault(); prim.click(); }
      }
    });
    dlg.showModal();
    // first field that can take input; else the safe button: Cancel when the action is destructive, so a stray
    // Enter does not delete, otherwise the primary button
    var first = body.querySelector('input:not([type=checkbox]):not(:disabled), select:not(:disabled), textarea:not(:disabled)') ||
      (row.querySelector('.danger') ? row.querySelector('button:not(.danger)') : row.querySelector('.primary')) || row.querySelector('button');
    if (first) { first.focus(); if (first.select) first.select(); }
    if (o.onOpen) o.onOpen(body);
  }

  // fields: [{key, label, type: number|text|select|checkbox, value, options [[v, label]], hint, boxFirst, positive, when}]
  // when: 'unit:kOhm,Ohm' shows the field only while the field unit has one of these values; several conditions are joined by &
  // positive (number): 0 and negative numbers are refused at the field
  // boxFirst (checkbox): the box, then its label, on one row across both columns (a list of things to tick)
  function fieldHTML(f) {
    var id = 'f_' + f.key, v = f.value == null ? '' : f.value, ctl, w = f.when ? ' data-when="' + esc(f.when) + '"' : '';
    if (f.type === 'checkbox' && f.boxFirst) {
      return '<label class="box-first" for="' + id + '"' + w + '><input type="checkbox" id="' + id + '" data-key="' + f.key + '"' + (v ? ' checked' : '') + '> ' + esc(f.label) + '</label>';
    }
    if (f.type === 'select') {
      ctl = '<select id="' + id + '" data-key="' + f.key + '">' + f.options.map(function (o) {
        return '<option value="' + esc(o[0]) + '"' + (String(o[0]) === String(v) ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
      }).join('') + '</select>';
    } else if (f.type === 'textarea') {
      ctl = '<textarea id="' + id + '" data-key="' + f.key + '" rows="' + (f.rows || 2) + '" autocomplete="off" spellcheck="false">' + esc(v) + '</textarea>';
    } else if (f.type === 'checkbox') {
      ctl = '<input type="checkbox" id="' + id + '" data-key="' + f.key + '"' + (v ? ' checked' : '') + '>';
    } else {
      ctl = '<input id="' + id + '" data-key="' + f.key + '" value="' + esc(v) + '"' + (f.type === 'number' ? ' inputmode="decimal"' : '') + ' autocomplete="off" spellcheck="false">';
    }
    // a checkbox keeps its hint on its right, so the label lines up with the box
    var cls = f.type === 'checkbox' && f.hint ? ' class="check-hint"' : '';
    if (f.hint) ctl = ctl.replace(' id="' + id + '"', ' id="' + id + '" aria-describedby="' + id + '_hint"');
    return '<label for="' + id + '"' + w + '>' + esc(f.label) + '</label><div' + w + cls + '>' + ctl + (f.hint ? '<small id="' + id + '_hint">' + esc(f.hint) + '</small>' : '') + '</div>';
  }
  function collect(body, fields) {
    var out = {}, bad = false;
    fields.forEach(function (f) {
      var e = body.querySelector('[data-key="' + f.key + '"]');
      if (!e || e.closest('[hidden]')) return;
      if (f.type === 'checkbox') out[f.key] = e.checked;
      else if (f.type === 'number') {
        var v = parseNum(e.value), err = !isFinite(v) ? (e.value.trim() ? 'Not a number: ' + e.value.trim() + '.' : 'Enter a number.') : f.positive && !(v > 0) ? 'Enter a positive number.' : '';
        fieldError(e, err);
        if (err) { if (!bad) { e.focus(); if (e.select) e.select(); } bad = true; }
        out[f.key] = v;
      } else out[f.key] = e.value;
    });
    return bad ? null : out;
  }
  // An error line that comes, goes or changes moves the rows below it. When the press of a mouse button (or a tap) takes the
  // focus from the field, that has to wait for the release: the click would end on another element and be lost.
  // afterRelease(fn) runs fn at once; while a button is down, as soon as no element is pressed (:active) any more
  var pressed = false;
  ['mousedown', 'mouseup', 'keydown'].forEach(function (t) { document.addEventListener(t, function () { pressed = t === 'mousedown'; }, true); });
  function afterRelease(fn) {
    if (!pressed) { fn(); return; }
    var t = setInterval(function () { if (!document.querySelector(':active')) { clearInterval(t); fn(); } }, 50);
  }
  function dropLine(line) { line.removeAttribute('id'); line.classList.add('going'); afterRelease(function () { line.remove(); }); }   // hidden, it keeps its room until then
  // marks a field as wrong and says why in a line under it (msg ''  clears it). The line is read by screen readers
  // with the field (aria-describedby) and when it appears (role alert); the red border is not the only sign.
  function fieldError(e, msg) {
    var id = (e.id || 'f') + '_err', line = document.getElementById(id), base = (e.getAttribute('aria-describedby') || '').split(' ').filter(function (x) { return x && x !== id; });
    e.classList.toggle('invalid', !!msg);
    if (line && line.textContent !== msg) { dropLine(line); line = null; }            // it goes, or gives way to one with another text
    if (!msg) {
      e.removeAttribute('aria-invalid');
      if (base.length) e.setAttribute('aria-describedby', base.join(' ')); else e.removeAttribute('aria-describedby');
      return;
    }
    if (!line) {
      line = h('small', { id: id, class: 'field-err coming', role: 'alert' }); e.insertAdjacentElement('afterend', line);
      afterRelease(function () { line.classList.remove('coming'); });                 // it takes no room until then
    }
    line.textContent = msg;
    e.setAttribute('aria-invalid', 'true'); e.setAttribute('aria-describedby', base.concat(id).join(' '));
  }
  function showWhen(body) {
    body.querySelectorAll('[data-when]').forEach(function (el) {
      el.hidden = el.getAttribute('data-when').split('&').some(function (c) {
        var w = c.split(':'), ctl = body.querySelector('[data-key="' + w[0] + '"]');
        return !!ctl && w[1].split(',').indexOf(ctl.value) < 0;
      });
    });
  }
  // check(values), optional: what is wrong with the values together, { key, text }, told at the field key and keeping the dialog open;
  // null when they can be used
  function prompt(title, fields, okLabel, intro, check) {
    var result = null, marked = null;
    function accept(body) {
      if (marked) { fieldError(marked, ''); marked = null; }
      result = collect(body, fields);
      var wrong = result && check && check(result);
      if (!wrong) return !!result;
      marked = body.querySelector('[data-key="' + wrong.key + '"]');
      fieldError(marked, wrong.text); marked.focus(); if (marked.select) marked.select();
      return false;
    }
    return modal({
      title: title,
      body: (intro ? '<p class="intro">' + intro + '</p>' : '') + '<div class="form-grid">' + fields.map(fieldHTML).join('') + '</div>',
      onOpen: function (body) { showWhen(body); body.addEventListener('change', function () { showWhen(body); }); },
      buttons: [{ label: 'Cancel', value: null },
                { label: okLabel || 'OK', primary: true, onClick: accept, value: function () { return result; } }]
    });
  }
  function confirm(msg, okLabel, danger, title) {
    return modal({
      title: title || 'Please confirm', body: '<p>' + esc(msg) + '</p>',
      buttons: [{ label: 'Cancel', value: false }, { label: okLabel || 'OK', value: true, primary: !danger, danger: !!danger }]
    }).then(function (v) { return v === true; });
  }
  // A question of a dialog that is open, asked inside it and answered true (yes) or false (no, Escape, or the dialog was closed): confirm() would wait
  // until that dialog is closed. With no dialog open it is confirm().
  function ask(msg, yes, no) {
    if (!isOpen || !inside) return confirm(msg, yes, true);
    return new Promise(function (resolve) { inside({ text: msg, yes: yes || 'OK', no: no || 'Cancel' }, resolve); });
  }

  // ---------------------------------------------------------------- status line and log
  // snap: id of the restore point taken before the action this line reports (Restore button, js/history.js).
  // merge: key of a burst of small edits (see Y.history.take); with no new restore point, the newest line of the same
  // burst is updated in place instead of a new line being added
  // The lines kept for the project file ({ t: ISO time, kind, msg }, oldest first): from the start of the page, or from
  // the log of the project opened last (logLoad). Restore buttons are not part of them.
  var entries = [], MAX_ENTRIES = 5000;
  function log(msg, kind, snap, merge) {
    var list = $('#log-list');
    if (!list) return;
    var top = list.firstChild, now = new Date();
    if (merge && !snap && top && top.getAttribute('data-merge') === merge) {
      top.querySelector('time').textContent = now.toLocaleTimeString();
      top.querySelector('span').textContent = msg;
      var last = entries[entries.length - 1];
      if (last) { last.t = now.toISOString(); last.msg = String(msg); }
      return;
    }
    entries.push({ t: now.toISOString(), kind: kind || 'info', msg: String(msg) });
    if (entries.length > MAX_ENTRIES) entries.splice(0, entries.length - MAX_ENTRIES);
    var li = h('li', { class: kind || 'info' });
    if (merge) li.setAttribute('data-merge', merge);
    li.innerHTML = '<time>' + new Date().toLocaleTimeString() + '</time><span>' + esc(msg) + '</span>' +
      (snap ? '<button type="button" class="restore" data-restore="' + snap + '" title="Bring back the datasets, the selection (with the dataset shown in Parameters) and the circuit (with its limits and shared flags) as they were just before this action, and the settings, the mode and the start values of new elements if it or a later action replaced them">Restore</button>' : '');
    list.insertBefore(li, list.firstChild);
    while (list.children.length > 500) list.removeChild(list.lastChild);
  }
  function copyLines(list) { return list.map(function (e) { return { t: e.t, kind: e.kind, msg: e.msg }; }); }
  function logEntries() { return copyLines(entries); }
  // Undo of opening a project: the lines kept for the project file are those from before again. The list on the screen shows them anyway.
  function logRestore(list) { entries = copyLines(list); }
  // the log saved with a project being opened (checked by Y.state.prepareProject): shown with its dates under a heading,
  // and the log kept for the project starts again from it. The lines shown before stay below it, under a heading of
  // their own, with their Restore buttons: those restore points are still kept (and Undo reaches them).
  function logLoad(saved, title) {
    var list = $('#log-list');
    entries = copyLines(saved || []);
    if (!list) return;
    if (list.firstChild && !list.firstChild.classList.contains('earlier-head')) {
      var before = h('li', { class: 'info earlier-head' });
      before.innerHTML = '<time>' + new Date().toLocaleTimeString() + '</time><span>Before the project was opened (not saved with it):</span>';
      list.insertBefore(before, list.firstChild);
    }
    if (!entries.length) return;
    entries.forEach(function (e) {
      var li = h('li', { class: e.kind + ' saved' });
      li.innerHTML = '<time>' + esc(Y.writers.stamp(new Date(e.t)).slice(0, 16)) + '</time><span>' + esc(e.msg) + '</span>';
      list.insertBefore(li, list.firstChild);
    });
    var head = h('li', { class: 'info saved-head' });
    head.innerHTML = '<time>' + new Date().toLocaleTimeString() + '</time><span>' + esc(title) + '</span>';
    list.insertBefore(head, list.firstChild);
    while (list.children.length > 500) list.removeChild(list.lastChild);
  }
  function dialogMsg(msg, kind) { var el = $('#dlg-msg'); if (el) { el.textContent = msg; el.className = 'dlg-msg ' + (kind || ''); } }
  // the status line alone; toast writes the message in the Log as well. A dialog that is open covers the status line, so it shows the message, too
  function status(msg, kind) {
    if (isOpen) dialogMsg(msg, kind || 'info');
    var el = $('#status-msg');
    if (el) { el.textContent = msg; el.className = 'msg ' + (kind || 'info'); el.title = msg; }
  }
  function toast(msg, kind, merge, snap) {
    hideUndo();                                          // a newer message: the Undo offered for an older action goes
    status(msg, kind);
    log(msg, kind, snap !== undefined ? snap : (Y.history ? Y.history.takePending() : null), merge);
  }

  // An error inside the program, that no command expected: told in the status bar and the Log, as nobody looks at the console of the browser.
  // guard(fn): fn with its errors told so, also those of the promise it returns. The browser reports none of a program opened from disk by itself.
  var telling = false;
  function fault(e) {
    console.error(e);
    if (telling) return;                                 // an error while telling one
    telling = true;
    try {
      toast('An error inside the program stopped this action (' + String((e && e.message) || e || 'unknown') + '). Save the project, then reload the page. If it comes back, report it with the last lines of the Log.', 'err', 'internal error');
    } catch (_) { /* told in the console */ } finally { telling = false; }
  }
  function guard(fn) {
    return function () {
      var r;
      try { r = fn.apply(this, arguments); } catch (e) { fault(e); return; }
      return r && typeof r.then === 'function' ? r.then(null, fault) : r;
    };
  }

  // A button next to the status message, for UNDO_MS: Undo, after an action that is undone in one step (deleting datasets,
  // instead of asking first), or the way to a result (Show parameters, after a fit). Undo restores the restore point snap, so it is
  // exact even after later edits that took no restore point. Any newer status message removes the button. It stays while it has the focus.
  var UNDO_MS = 10000, undoTimer = null;
  function hideUndo() {
    var b = $('#status-undo');
    clearTimeout(undoTimer); undoTimer = null;
    if (!b || b.hidden) return;
    var had = document.activeElement === b;
    b.hidden = true; b.onclick = null;
    if (had) { var c = $('#cmdline'); if (c) c.focus(); }
  }
  // name: the accessible name, which starts with the label
  function offer(label, name, act) {
    var b = $('#status-undo');
    if (!b) return;
    b.hidden = false; b.textContent = label; b.setAttribute('aria-label', name);
    b.onclick = function () { hideUndo(); act(); };
    clearTimeout(undoTimer);
    (function arm() { undoTimer = setTimeout(function () { if (document.activeElement === b) arm(); else hideUndo(); }, UNDO_MS); })();
  }
  // the button is of no use any more: what it leads to is shown
  function endOffer(label) { var b = $('#status-undo'); if (b && !b.hidden && b.textContent === label) hideUndo(); }
  function offerUndo(snap, what) { if (snap != null) offer('Undo', 'Undo ' + what, function () {
    if (Y.history.newest() === snap && !Y.history.why()) Y.history.undo(); else Y.history.restore(snap);      // a step back as Undo makes it, so that the next Undo goes on from there
  }); }

  // ---------------------------------------------------------------- drop-down menus
  var openFor = null;
  function closeMenu() {
    var pop = $('#menu-pop');
    if (pop) { pop.hidden = true; pop.innerHTML = ''; }
    if (openFor) openFor.setAttribute('aria-expanded', 'false');
    openFor = null;
  }
  // items: [{label, act, off, checked, tip}] or {sep: true}. off: why the item cannot run now. It is then greyed out with
  // the reason as tooltip, stays reachable with the arrow keys (aria-disabled, as in the WAI-ARIA menu pattern) and does
  // nothing. checked (true or false): an on/off item (menuitemcheckbox) with a tick while on. tip: its tooltip.
  function menu(anchor, items) {
    var pop = $('#menu-pop');
    if (openFor === anchor) { closeMenu(); return; }
    closeMenu();
    pop.classList.toggle('checks', items.some(function (it) { return it && it.checked != null; }));
    items.forEach(function (it) {
      if (it.sep) { pop.appendChild(h('hr')); return; }
      var b = h('button', { type: 'button', role: it.checked != null ? 'menuitemcheckbox' : 'menuitem', text: it.label });
      if (it.checked != null) b.setAttribute('aria-checked', String(!!it.checked));
      if (it.tip) b.title = it.tip;
      if (it.off) { b.setAttribute('aria-disabled', 'true'); b.title = it.off; }
      // the item disappears with the menu: the focus goes back to the menu button first, so that it is not lost
      // (a dialog opened by the command returns it there when it closes)
      b.addEventListener('click', function () { if (it.off) { toastOnly(it.off); return; } var a = openFor; closeMenu(); if (a) a.focus(); guard(it.act)(); });
      pop.appendChild(b);
    });
    pop.hidden = false;
    var r = anchor.getBoundingClientRect(), pw = pop.offsetWidth;
    pop.style.top = Math.round(r.bottom + 4) + 'px';
    pop.style.maxHeight = Math.max(120, Math.round(window.innerHeight - r.bottom - 12)) + 'px';      // a low window: the menu scrolls (style.css)
    pop.style.left = Math.round(Math.max(8, Math.min(window.innerWidth - pw - 8, r.left))) + 'px';
    openFor = anchor;
    anchor.setAttribute('aria-expanded', 'true');
    pop.setAttribute('aria-label', anchor.textContent.trim() + ' commands');
    var first = pop.querySelector('button:not([aria-disabled="true"])') || pop.querySelector('button');
    if (first) first.focus();
  }
  // a press outside closes it. pointerdown, in the capture phase: a finger on a plot sends no mouse event
  document.addEventListener('pointerdown', function (e) {
    if (openFor && !(e.target.closest && e.target.closest('#menu-pop')) && !openFor.contains(e.target)) closeMenu();
  }, true);
  document.addEventListener('keydown', function (e) {
    if (!openFor) return;
    var a = openFor, bs = Array.prototype.slice.call($('#menu-pop').querySelectorAll('button'));
    if (e.key === 'Escape') { e.preventDefault(); closeMenu(); a.focus(); }
    else if (e.key === 'Tab') { closeMenu(); a.focus(); }                 // Tab then goes on from the menu button
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      var i = bs.indexOf(document.activeElement);
      bs[(i + (e.key === 'ArrowDown' ? 1 : -1) + bs.length) % bs.length].focus();
    } else if (e.key === 'Home' || e.key === 'End') { e.preventDefault(); if (bs.length) bs[e.key === 'Home' ? 0 : bs.length - 1].focus(); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {            // the menu of the next or previous menu button
      var ms = Array.prototype.slice.call(document.querySelectorAll('[data-menu]')), k = ms.indexOf(a);
      if (k < 0 || ms.length < 2) return;
      e.preventDefault();
      var nx = ms[(k + (e.key === 'ArrowRight' ? 1 : -1) + ms.length) % ms.length];
      closeMenu(); nx.focus(); nx.click();
    }
  });

  // a button that runs a command: enabled, or disabled with the reason as tooltip (its own tooltip comes back later)
  // The button stays in the Tab order (aria-disabled, not disabled), so that keyboard and screen-reader users can reach
  // it and learn the reason: activating it shows the reason in the status line and does nothing else.
  function able(el, reason) {
    if (!el) return;
    if (el.dataset.tip == null) el.dataset.tip = el.getAttribute('title') || '';
    if (reason) el.setAttribute('aria-disabled', 'true'); else el.removeAttribute('aria-disabled');
    if (reason) el.title = reason; else if (el.dataset.tip) el.title = el.dataset.tip; else el.removeAttribute('title');
  }
  function isOff(el) { return !!el && (el.disabled || el.getAttribute('aria-disabled') === 'true'); }
  // the status line (and the dialog that covers it) only: these lines are reminders, not actions, and stay out of the log
  function toastOnly(msg) { if (isOpen) dialogMsg(msg, 'warn'); var el = $('#status-msg'); if (el) { el.textContent = ''; el.textContent = msg; el.className = 'msg warn'; el.title = msg; } }
  document.addEventListener('click', function (e) {
    var b = e.target && e.target.closest ? e.target.closest('button[aria-disabled="true"]') : null;
    if (!b || b.getAttribute('role') === 'menuitem') return;                 // menu items answer for themselves
    e.preventDefault(); e.stopImmediatePropagation();
    toastOnly(b.title || 'Not available now.');
  }, true);

  // ---------------------------------------------------------------- files
  function pickFiles(o) {
    o = o || {};
    return new Promise(function (resolve) {
      var inp = document.createElement('input');
      inp.type = 'file'; inp.multiple = !!o.multiple; if (o.accept) inp.accept = o.accept;
      inp.hidden = true;
      document.body.appendChild(inp);
      inp.addEventListener('change', function () { var f = Array.prototype.slice.call(inp.files || []); inp.remove(); resolve(f); });
      inp.addEventListener('cancel', function () { inp.remove(); resolve([]); });
      inp.click();
    });
  }
  // text of a file (Y.readers.decode). A file longer than the longest text of the browser would come out empty.
  function textOf(buf) {
    var t = Y.readers.decode(new Uint8Array(buf));
    if (!t && buf.byteLength > 4) throw new Error('The file is too large: Chrome and Edge can hold at most 512 MB of text.');
    return t;
  }
  function readText(file) {
    if (file.arrayBuffer) return file.arrayBuffer().then(textOf);
    return new Promise(function (res, rej) {
      var r = new FileReader();
      r.onload = function () { try { res(textOf(r.result)); } catch (e) { rej(e); } }; r.onerror = rej; r.readAsArrayBuffer(file);
    });
  }

  // ---------------------------------------------------------------- progress (total < 0: indeterminate)
  function progress(done, total) {
    var p = $('#fit-progress');
    if (!p) return;
    var bar = p.querySelector('i'), lab = p.querySelector('span');
    p.hidden = !total;                       // shown only while something runs
    p.classList.toggle('indet', total < 0);
    bar.style.width = total > 0 ? (100 * done / total).toFixed(1) + '%' : (total < 0 ? '' : '0');
    lab.textContent = total > 0 ? done + ' / ' + total : (total < 0 ? 'working' : '');
    if (total > 0) { p.setAttribute('aria-valuemax', total); p.setAttribute('aria-valuenow', done); p.setAttribute('aria-valuetext', done + ' of ' + total); }
    else { p.removeAttribute('aria-valuemax'); p.removeAttribute('aria-valuenow'); p.setAttribute('aria-valuetext', total < 0 ? 'working' : ''); }
  }

  // Runs work(item) for each item of a list in slices of about 40 ms, so that the page stays live, with the busy state set (what: the name of the task, see
  // Y.state.setBusy), the progress bar and the Stop button. done(error or null, stopped) runs once at the end, with the busy state cleared,
  // also when work throws something unexpected: the program cannot stay busy.
  function slices(what, list, work, done) {
    var i = 0, stopped = false;
    function end(err) { Y.state.setBusy(false); progress(0, 0); done(err, stopped); }
    progress(0, list.length);
    Y.state.setBusy(true, what, function () { stopped = true; });
    (function slice() {
      try {
        var t = performance.now();
        while (!stopped && i < list.length && performance.now() - t < 40) work(list[i++]);
        progress(i, list.length);
      } catch (e) { end(e); return; }
      if (stopped || i >= list.length) end(null); else setTimeout(slice, 0);
    })();
  }

  // an error message of the core modules ("the DRT needs at least 6 points") as a sentence for the UI: a capital
  // first letter and a final period
  function sentence(msg) {
    var t = String(msg == null ? '' : msg).trim();
    if (!t) return t;
    t = t.charAt(0).toUpperCase() + t.slice(1);
    return /[.!?…]$/.test(t) ? t : t + '.';
  }

  return { fault: fault, guard: guard, modal: modal, prompt: prompt, confirm: confirm, ask: ask, fieldHTML: fieldHTML, collect: collect, toast: toast, status: status, offerUndo: offerUndo, offer: offer, endOffer: endOffer, log: log, logEntries: logEntries, logLoad: logLoad, logRestore: logRestore,
           menu: menu, closeMenu: closeMenu, able: able, isOff: isOff, fieldError: fieldError, pickFiles: pickFiles, readText: readText, progress: progress, slices: slices,
           esc: esc, sup: sup, h: h, parseNum: parseNum, sentence: sentence };
})();
