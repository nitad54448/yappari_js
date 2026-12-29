/*  Model tab: circuit code field, element palette, templates, schematic with selection, undo.
 *  Insert modes: in series with the selection, in parallel with it, or replacing it.
 *  Without a selection, the whole circuit counts as selected: in series is at its end, in parallel is beside all of it; replacing needs a selection.
 *  The code in the field is checked while it is typed: an error is shown at once, a valid code that differs from the
 *  circuit in use is announced as not applied yet (with its parameter count) and Apply becomes the primary button.
 *  It is not lost: a fit, or an element clicked, applies it first. It gives way only when another circuit comes (a project, Undo).
 *  Show values (setting schematicValues) writes the parameters of the dataset shown under each element of the drawing.
 *  Templates list: a mouse pick inserts the template; from the keyboard ↑ ↓ choose one and Enter inserts it.
 *  Keys of the circuit drawing, when it has the focus (Tab): → and ← = the next and the previous element or group, ↑ = the group
 *  around the selection, ↓ = its first part, Delete or Backspace = remove the selection, Esc = deselect, Ctrl+Z = undo. Ctrl+Y and
 *  Ctrl+Shift+Z (redo) are those of the whole page (js/app.js). A click selects as well.
 */
Y.modelEditor = (function () {
  'use strict';
  var S = Y.state.S, selKey = null, mode = 's';
  var TEMPLATES = [
    ['R‖C', '(RC)'], ['Zarc, R‖Q', '(RQ)'], ['R and Q in series', 'RQ'],
    ['Randles: Rs + Q‖(Rct + W)', 'R(Q[RW])'], ['Randles with short Warburg', 'R(Q[RWs])'], ['Randles with open Warburg', 'R(Q[RWo])'],
    ['Two Zarcs', '(RQ)(RQ)'], ['Rs + two Zarcs', 'R(RQ)(RQ)'], ['Rs + three Zarcs', 'R(RQ)(RQ)(RQ)'],
    ['Q‖(R + R‖Q)', '(Q[R(RQ)])'], ['Leads: L + R', 'LR'], ['R‖L', '(RL)'], ['R‖W', '(RW)'], ['R + Gerischer', 'RG'],
    ['Three RC in series (Voigt)', '(RC)(RC)(RC)']
  ];
  function $(s) { return document.querySelector(s); }
  function esc(s) { return Y.ui.esc(s); }
  function sup(t) { return Y.ui.sup(t); }
  function keyToPath(k) { return k === '' ? [] : k.split('.').map(Number); }
  function nodeFromKey(k) {
    if (k == null || !S.model.tree) return null;
    var nd = S.model.tree, p = keyToPath(k);
    for (var i = 0; i < p.length; i++) { if (!nd.c || !nd.c[p[i]]) return null; nd = nd.c[p[i]]; }
    return nd;
  }
  function msg(text, kind) { var m = $('#cdc-msg'); m.textContent = text || ''; m.className = 'cdc-msg ' + (kind || ''); }
  function sentence(t) { t = String(t || '').trim(); return /[.!?]$/.test(t) ? t : t + '.'; }
  // the code typed, against the circuit in use: an error, a change waiting for Apply, or nothing to say. The parameter
  // count next to the field is that of the circuit in use, so it is hidden while the field holds something else.
  var typeTimer = 0;
  function checkTyped() {
    clearTimeout(typeTimer); typeTimer = 0;
    var inp = $('#cdc'), src = inp.value.trim(), bad = false, pending = false, text = '';
    if (src && src !== S.model.cdc) {
      try {
        var tree = Y.circuit.parse(src);
        if (Y.circuit.toCDC(tree) !== S.model.cdc) {
          var n = Y.circuit.compile(tree).names.length;
          pending = true; text = 'Not applied yet: ' + n + (n === 1 ? ' parameter' : ' parameters') + '. Press Enter or Apply.';
        }
      } catch (e) { bad = true; text = sentence(e.message) + (S.model.cdc ? ' The circuit in use is still ' + S.model.cdc + '.' : ''); }
    } else if (!src && S.model.cdc) { pending = true; text = 'Empty: Apply clears the circuit.'; }
    inp.classList.toggle('invalid', bad);
    if (bad) inp.setAttribute('aria-invalid', 'true'); else inp.removeAttribute('aria-invalid');
    $('#cdc-apply').classList.toggle('primary', pending);
    $('#cdc-led').hidden = bad || pending;
    if (text) msg(text, bad ? 'err' : 'pending');
    else if (/\b(err|pending)\b/.test($('#cdc-msg').className)) msg('', '');     // other messages (Circuit set.) stay
  }
  function describe(nd) {
    return nd.t === 'e' ? nd.k + nd.n : (nd.t === 's' ? 'the series group ' : 'the parallel group ') + Y.circuit.toCDC(nd, true);
  }
  function hint() {
    var h = $('#model-hint'), nd = nodeFromKey(selKey), t;
    if (!S.model.tree) t = 'Pick an element to start, or type a code such as R(RQ)(Q[RW]) and press Enter.';
    else if (!nd) t = 'Click an element or a group in the drawing (or use the arrow keys there) to choose where the next element goes. ' + { s: 'With nothing selected, it goes at the end of the circuit.',
      p: 'With nothing selected, it goes in parallel with the whole circuit.', r: 'Replace needs a selected element or group.' }[mode];
    else t = 'Selected ' + describe(nd) + '. The next element goes ' + { s: 'in series with it', p: 'in parallel with it', r: 'in its place' }[mode] + '.';
    if (h.textContent !== t) h.textContent = t;            // a status line: read out when it changes, and only then
    $('#schematic-box').setAttribute('aria-label', 'Circuit drawing' + (S.model.cdc ? ' of ' + S.model.cdc + (nd ? ', selected ' + describe(nd) : ', nothing selected') : ', empty'));
  }
  // every element and group of the circuit, as the keys of the drawing, in reading order (a group before its parts)
  function allKeys() {
    var out = [];
    (function walk(nd, path) { out.push(path.join('.')); if (nd.c) nd.c.forEach(function (k, i) { walk(k, path.concat(i)); }); })(S.model.tree, []);
    return out;
  }
  // arrow keys in the drawing: → ← the next or previous element or group, ↑ the group around the selection, ↓ its first part
  function moveSelection(key) {
    if (!S.model.tree) return;
    var keys = allKeys(), i = selKey == null ? -1 : keys.indexOf(selKey), nd = nodeFromKey(selKey);
    if (key === 'ArrowRight') selKey = keys[(i + 1) % keys.length];
    else if (key === 'ArrowLeft') selKey = keys[(i <= 0 ? keys.length : i) - 1];
    else if (key === 'ArrowUp') { if (selKey == null || selKey === '') return; selKey = selKey.split('.').slice(0, -1).join('.'); }
    else if (key === 'ArrowDown') { if (selKey == null) selKey = keys[0]; else if (nd && nd.c && nd.c.length) selKey = selKey === '' ? '0' : selKey + '.0'; else return; }
    draw();
    var el = $('#schematic').querySelector('.sel');
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  // ---- parameter values under the elements (Show values): those of the dataset shown, compact, 4 significant digits
  var PREFIX = { '-15': 'f', '-12': 'p', '-9': 'n', '-6': 'µ', '-3': 'm', '0': '', '3': 'k', '6': 'M', '9': 'G', '12': 'T' };
  var SUPS = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '-': '⁻', '−': '⁻', 'n': 'ⁿ' };
  function supText(t) { return t.split('').map(function (c) { return SUPS[c] || c; }).join(''); }
  function num4(v) { return String(+v.toPrecision(4)); }
  // a unit as written in elements.js, on one line: s^−½ is 1/√s, s^½ is √s, other powers in superscript
  function unitText(u) {
    return u.replace(/·s\^−½/g, '/√s').replace(/s\^½/g, '√s').replace(/\^\(([^)]*)\)/g, function (m, p) { return supText(p); })
            .replace(/\^([−\-]?\d+)/g, function (m, p) { return supText(p); });
  }
  function valueText(v, unit) {
    if (typeof v !== 'number' || !isFinite(v)) return '—';
    var u = unit ? unitText(unit) : '', sp = u ? ' ' : '';
    if (v === 0) return '0' + sp + u;
    // an SI prefix when the unit starts with a plain Ω, F, H or s (not one raised to a power such as s^½)
    if (unit && /^(Ω|F|H|s)(?!\^)/.test(unit)) {
      var e = Math.max(-15, Math.min(12, 3 * Math.floor(Math.log10(Math.abs(v)) / 3))), m = +(v / Math.pow(10, e)).toPrecision(4);
      if (Math.abs(m) >= 1000 && e < 12) { e += 3; m = +(m / 1000).toPrecision(4); }
      return String(m) + ' ' + PREFIX[e] + u;
    }
    var a = Math.abs(v);
    if (a >= 1e-3 && a < 1e4) return num4(v) + sp + u;
    var x = Math.floor(Math.log10(a)), mm = +(v / Math.pow(10, x)).toPrecision(4);
    if (Math.abs(mm) >= 10) { x += 1; mm = +(mm / 10).toPrecision(4); }
    return String(mm) + '·10' + supText(String(x)) + sp + u;
  }
  // lines under element e: the first parameter as a value, the others as label = value; null if the dataset lacks them
  function valuesOf(ds) {
    return function (e) {
      var E = Y.elements[e.k];
      if (!E) return null;
      var lines = [];
      for (var i = 0; i < E.params.length; i++) {
        var p = E.params[i], v = ds.p[e.k + e.n + p.suffix];
        if (typeof v !== 'number') return null;
        var t = valueText(v, p.unit);
        lines.push(i ? p.label + ' = ' + t : t);
      }
      return lines;
    };
  }
  function draw() {
    if (!nodeFromKey(selKey)) selKey = null;
    var ds = S.settings.schematicValues && S.model.prog ? Y.state.first() : null;
    Y.schematic.render($('#schematic'), S.model.tree, selKey, S.settings.contrib ? Y.theme.partVars() : null, ds ? valuesOf(ds) : null);
    $('#schematic-src').textContent = ds ? 'Values of ' + ds.name + (S.sel.size > 1 ? ', one of ' + S.sel.size + ' selected datasets' : '') + '.' : '';
    hint();
    syncButtons();
  }
  // Delete, Undo and Clear only when they have something to act on; Apply, the palette and the templates not during a fit
  function syncButtons() {
    var busy = S.busy ? Y.state.busyText() : '';
    Y.ui.able($('#node-del'), busy || (selKey != null ? '' : 'Click an element or a group in the drawing first.'));
    Y.ui.able($('#node-undo'), busy || Y.history.why());
    Y.ui.able($('#node-clear'), busy || (S.model.tree ? '' : 'No circuit to clear.'));
    Y.ui.able($('#cdc-apply'), busy); Y.ui.able($('#templates'), busy);
    document.querySelectorAll('#palette button').forEach(function (b) { Y.ui.able(b, busy); });
  }
  // The code that the program last put in the field. Another text there was typed and is not applied yet: it stays while the circuit
  // is the same (Undo of something else), and gives way when another circuit comes, also with the cursor in the field: else the
  // next fit would replace the circuit of a project just opened by the old one.
  var written = '';
  function write() { written = $('#cdc').value = S.model.cdc; }
  function typed() { var src = $('#cdc').value.trim(); return !!src && src !== S.model.cdc; }
  function sync() {
    if (written !== S.model.cdc) write();
    // the state of the circuit in words, next to the code (it was a coloured dot with the words in a tooltip)
    var state = $('#cdc-led'), n = S.model.prog ? S.model.prog.names.length : 0;
    state.className = 'cdc-state' + (S.model.prog ? '' : ' none');
    state.textContent = S.model.prog ? n + (n === 1 ? ' parameter' : ' parameters') : 'No circuit';
    checkTyped();
    draw();
  }
  function guard() {
    if (S.busy) { Y.ui.toast('The circuit cannot change now. ' + Y.state.busyText(), 'warn'); return false; }
    return true;
  }
  function commit(tree, focus) {
    Y.history.take('circuit edit');
    Y.state.setModel(tree);
    var p = focus ? Y.circuit.findPath(S.model.tree, focus) : null;
    selKey = p ? p.join('.') : null;
    sync();
    Y.ui.toast('Circuit ' + (S.model.cdc ? 'set to ' + S.model.cdc : 'cleared') + '.', 'info');
  }
  function applyCode() {
    if (!guard()) return;
    var inp = $('#cdc'), src = inp.value.trim(), lead = inp.value.length - inp.value.trimStart().length;     // positions are those in src
    if (!src) { if (S.model.tree) commit(null, null); msg('', ''); return; }
    try {
      var tree = Y.circuit.parse(src);
      if (Y.circuit.toCDC(tree) === S.model.cdc) { write(); checkTyped(); msg('No change.', ''); return; }
      commit(tree, null);
      write();
      msg('Circuit set.', 'ok');
    } catch (e) {
      checkTyped(); msg(sentence(e.message), 'err');
      if (e.pos >= 0) { inp.focus(); inp.setSelectionRange(lead + e.pos, lead + Math.min(src.length, e.pos + 1)); }
    }
  }
  // Before a fit: a code typed and not applied yet is applied, so that the fit is not one of the earlier circuit. false when it
  // cannot be used, with the reason in the status bar; the fit then waits. then: what to do after correcting it
  function takeTyped(then) {
    var inp = $('#cdc'), src = inp.value.trim();
    if (S.busy || src === S.model.cdc) return true;
    var bad = src ? '' : 'The circuit code is empty.';
    if (src) try { if (Y.circuit.toCDC(Y.circuit.parse(src)) === S.model.cdc) return true; } catch (e) { bad = 'The circuit code “' + src + '” cannot be used: ' + sentence(e.message); }
    if (!bad) { applyCode(); return true; }
    Y.ui.toast(bad + ' Correct it in the Model tab' + (S.model.cdc ? ', or type ' + S.model.cdc + ', the circuit in use,' : '') + ' and ' + (then || 'fit again') + '.', 'warn');
    return false;
  }
  // Before a change made in the drawing: the same, so that a typed code is not lost (an empty field clears the circuit, as Apply does).
  // The place selected belongs to the circuit before it: false then, as it has to be selected again.
  function typedFirst(then) {
    var was = S.model.cdc, had = selKey != null;
    if (was && !$('#cdc').value.trim()) { commit(null, null); return true; }
    if (!takeTyped(then)) return false;
    if (S.model.cdc === was || !had) return true;
    Y.ui.toast('The code typed was applied first: the circuit is now ' + S.model.cdc + '. Select the place in its drawing, then ' + then + '.', 'warn');
    return false;
  }
  function insert(sub) {
    if (!guard() || !typedFirst('choose the element again')) return;
    var tree = S.model.tree ? Y.circuit.clone(S.model.tree) : null, path = selKey != null ? keyToPath(selKey) : [];
    var focus = Y.circuit.elements(sub)[0], out;
    if (mode === 'r') {
      if (tree && selKey == null) { Y.ui.toast('Select the element or group to replace first.', 'warn'); return; }
      out = Y.circuit.replace(tree, path, sub);
    } else out = Y.circuit.insert(tree, path, sub, mode);
    commit(out, focus);
    msg('', '');
  }
  function del() {
    if (!guard() || !typedFirst('press Delete again') || !S.model.tree) return;
    if (selKey == null) { Y.ui.toast('Select an element or group in the drawing first (click it, or use the arrow keys in the drawing).', 'warn'); return; }
    commit(Y.circuit.remove(Y.circuit.clone(S.model.tree), keyToPath(selKey)), null);
    msg('', '');
  }
  function undo() {
    if (!guard()) return;
    var no = Y.history.why();
    Y.history.undo();                                      // says so when it cannot
    if (!no) msg('Undone.', '');
  }
  function clear() {
    if (!guard() || !S.model.tree) return;
    commit(null, null);
    msg('Circuit cleared. Undo brings it back.', '');
  }

  function init() {
    $('#palette').innerHTML = Y.elementKinds.map(function (k) {
      var E = Y.elements[k];
      return '<button type="button" data-kind="' + k + '" title="' + E.title + ': ' + E.formula + '" aria-label="' + k + ', ' + E.title + '">' + Y.schematic.icon(k) + '<span>' + k + '</span></button>';
    }).join('');
    $('#palette').addEventListener('click', function (e) {
      var b = e.target.closest('[data-kind]');
      if (b) insert({ t: 'e', k: b.getAttribute('data-kind'), n: null });
    });
    var tp = $('#templates');
    tp.innerHTML = '<option value="">Insert a template…</option>' + TEMPLATES.map(function (t, i) {
      return '<option value="' + i + '">' + t[0] + ':  ' + t[1] + '</option>';
    }).join('');
    // A pick with the mouse inserts at once. From the keyboard, the arrow keys only move through the list (some browsers
    // send "change" for every arrow on a closed list) and Enter inserts the template shown (WCAG 3.2.2).
    var tpKey = false;
    function insertTemplate() {
      if (tp.value === '') return;
      var t = TEMPLATES[+tp.value];
      tp.value = '';
      insert(Y.circuit.parse(t[1], { number: false }));
    }
    tp.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { if (tp.value !== '') { e.preventDefault(); tpKey = false; insertTemplate(); } return; }
      tpKey = !e.altKey && e.key !== ' ' && (/^(Arrow(Up|Down|Left|Right)|Home|End|PageUp|PageDown)$/.test(e.key) || e.key.length === 1);
    });
    tp.addEventListener('mousedown', function () { tpKey = false; });
    tp.addEventListener('change', function () { if (tpKey) { tpKey = false; return; } insertTemplate(); });
    tp.addEventListener('blur', function () { tpKey = false; tp.value = ''; });
    var seg = document.querySelectorAll('#mode-seg [data-mode]');
    seg.forEach(function (b) {
      b.addEventListener('click', function () {
        mode = b.getAttribute('data-mode');
        seg.forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
        hint();
      });
    });
    $('#cdc').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); applyCode(); } });
    $('#cdc').addEventListener('input', function () { clearTimeout(typeTimer); typeTimer = setTimeout(checkTyped, 300); Y.cmd.syncButtons(); });
    $('#cdc-apply').addEventListener('click', applyCode);
    $('#node-del').addEventListener('click', del);
    $('#node-undo').addEventListener('click', undo);
    $('#node-clear').addEventListener('click', clear);
    var box = $('#schematic-box');
    box.addEventListener('click', function (e) {
      var t = e.target.closest('[data-path]');
      selKey = t ? t.getAttribute('data-path') : null;
      draw();
      box.focus({ preventScroll: true });
    });
    if (window.ResizeObserver) {
      var last = '';
      new ResizeObserver(function () {
        var k = box.clientWidth + 'x' + box.clientHeight;
        // 0 × 0 while the tab is hidden: a drawing made then is not scaled to the box, so it is drawn again when the tab opens
        if (k !== last) { last = k; if (box.clientWidth) draw(); }
      }).observe(box);
    }
    box.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        e.preventDefault(); moveSelection(e.key);
      }
      else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); if (!e.repeat) del(); }
      else if (e.key === 'Escape') { selKey = null; draw(); }
      // Ctrl+Y and Ctrl+Shift+Z are those of the whole page (js/app.js)
      else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
    });
    $('#eq-table').innerHTML = '<table class="grid eq"><thead><tr><th>Code</th><th>Element</th><th>Impedance</th><th>Parameters, for element number 1</th></tr></thead><tbody>' +
      Y.elementKinds.map(function (k) {
        var E = Y.elements[k];
        return '<tr><td><b>' + k + '</b></td><td>' + esc(E.title) + '</td><td class="f">' + sup(E.formula) + '</td><td>' +
          E.params.map(function (p) { return '<span class="pname">' + k + '1' + p.suffix + '</span> ' + esc(p.label) + (p.unit ? ' /' + sup(p.unit) : ''); }).join(', ') +
          '</td></tr>';
      }).join('') + '</tbody></table>' +
      '<p class="note">Equations as in Yappari 5.1; see <a href="help.html#elements" target="_blank" rel="noopener">Elements</a> in the manual. For large B, Wo and Ws become a W whose Aw is their own Aw divided by √2, because W is written with √ω and Wo, Ws with √(jω).</p>';
    // another circuit (Undo, a project, the model search ...): the element or group selected, a place in the tree, and the
    // message belong to the earlier one. commit() sets those of an edit made here afterwards
    var shown = S.model.cdc;
    Y.bus.on('model', function () {
      if (S.model.cdc !== shown) { shown = S.model.cdc; selKey = null; msg('', ''); }
      sync();
    });
    Y.bus.on('history', syncButtons);
    Y.bus.on('settings', function (k) { if (k === 'contrib' || k === 'schematicValues' || k === '*') draw(); });
    // the values follow the dataset shown and its parameters (a fit sends many updates: one redraw per frame)
    var valTimer = 0;
    function redrawValues() {
      if (!S.settings.schematicValues || valTimer) return;
      valTimer = requestAnimationFrame(function () { valTimer = 0; draw(); });
    }
    ['params', 'stats', 'selection', 'datasets', 'data'].forEach(function (ev) { Y.bus.on(ev, redrawValues); });
    Y.bus.on('busy', syncButtons);
    sync();
  }

  return { init: init, takeTyped: takeTyped, typed: typed, valueText: valueText };
})();
