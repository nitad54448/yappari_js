/*  Start-up: restore the last settings and circuit, wire tabs, buttons, command line, drag and drop. */
(function () {
  'use strict';
  var S = Y.state.S;
  function $(s) { return document.querySelector(s); }
  var VIEWS = { nyq: 1, zr: 1, zi: 1, bode: 1, d3: 1 };      // plot views inside the EIS tab
  var lastView = 'nyq', curTab = 'nyq';

  // tab: a plot view (nyq, zr, zi, bode, d3), 'eis' (the last plot view), or a workspace (model, drt, params, log, about)
  function showTab(tab) {
    if (tab === 'eis') tab = lastView;
    if (!document.getElementById('pane-' + tab)) tab = 'nyq';
    if (VIEWS[tab]) lastView = tab;
    curTab = tab;
    var top = VIEWS[tab] ? 'eis' : tab;
    document.querySelectorAll('[data-tab]').forEach(function (b) {
      var on = b.getAttribute('data-tab') === top;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
      if (b.getAttribute('data-tab') === 'eis') b.setAttribute('aria-controls', 'pane-' + lastView);
    });
    // plot views: one Tab stop (the view shown last), ← → move between them
    document.querySelectorAll('[data-view]').forEach(function (b) {
      var v = b.getAttribute('data-view');
      b.setAttribute('aria-selected', String(v === tab)); b.tabIndex = v === lastView ? 0 : -1;
    });
    document.querySelectorAll('.pane').forEach(function (p) { p.classList.toggle('on', p.id === 'pane-' + tab); });
    $('#ptools').hidden = !VIEWS[tab];            // the DRT tab has its own toolbar
    $('#view-seg').hidden = !VIEWS[tab];
    $('#ptools .tool-sep').hidden = !VIEWS[tab];
    $('#v3d-wrap').hidden = tab !== 'd3';
    $('#plot-scale-controls').hidden = tab === 'd3';
    $('#plot-reset3d').hidden = tab !== 'd3';
    Y.plots.show(tab);
    if (tab === 'drt') Y.drtTab.show();
    Y.state.store('tab', tab);
  }
  Y.app = { showTab: showTab, tab: function () { return curTab; }, fitMode: fitMode };

  // tabs and their panes name each other, for screen readers: a plot pane belongs to its view button (Nyquist, Zr ...),
  // the other panes to their tab in the header
  function linkTabs() {
    document.querySelectorAll('[data-tab]').forEach(function (b) {
      var n = b.getAttribute('data-tab');
      if (!b.id) b.id = 'tab-' + n;
      if (n !== 'eis') b.setAttribute('aria-controls', 'pane-' + n);
    });
    document.querySelectorAll('[data-view]').forEach(function (b) {
      var v = b.getAttribute('data-view');
      b.id = 'view-' + v; b.setAttribute('aria-controls', 'pane-' + v);
    });
    document.querySelectorAll('.pane').forEach(function (p) {
      var n = p.id.replace(/^pane-/, '');
      p.setAttribute('role', 'tabpanel');
      p.setAttribute('aria-labelledby', VIEWS[n] ? 'view-' + n : 'tab-' + n);
    });
  }

  // Fit mode; the controls in the Fit options tab share the Settings form binding.
  // Series and Global need two selected datasets or more. With fewer, the mode in force is Individual whatever was chosen: the list shows it and offers
  // nothing else. The mode chosen (S.fitMode) stays, and is in force again as soon as two datasets are selected.
  function fitMode() {
    if (S.sel.size < 2) return 'single';
    return S.fitMode;
  }
  // The explanation of a row of the Fit options is its tooltip, so that it takes no room in the panel; the same text is the description of its control
  // for a screen reader (a paragraph that is not shown, named by aria-describedby). shown: a line under the row instead, for what must be seen.
  function explain(row, hint, text, shown) {
    row.title = text;
    hint.textContent = shown || text;
    hint.className = shown ? 'hint fit-mode-hint' : 'vh';
  }
  function syncFitbar() {
    var multi = S.datasets.length > 1, few = S.sel.size < 2, list = $('#fit-mode'), row = $('#fit-mode-row');
    row.hidden = !multi;
    var mode = fitMode(), g = mode === 'global', chosen = S.fitMode === 'series' ? 'Series' : S.fitMode === 'global' ? 'Global' : '';
    Array.prototype.forEach.call(list.options, function (o) { o.disabled = few && o.value !== 'single'; });
    list.value = mode;
    explain(row, $('#fit-mode-hint'),
      few ? 'Series and Global need two or more selected datasets: with fewer, a fit is an individual one.' + (chosen ? ' ' + chosen + ', the mode chosen, is in force again as soon as two are selected.' : '')
      : g ? 'One fit of all selected datasets. Parameters ticked “shared” in Settings get one value for all, the others one value per dataset.'
      : mode === 'series' ? 'For spectra that change step by step (temperature, bias, time), in this order in the list. The dataset shown in Parameters is fitted first, with its values. Each of the others starts from the result of its neighbour, up and down the list.'
                          : 'Each selected dataset is fitted on its own, in parallel.');
    $('#fit-thorough').checked = !!S.thorough;
    // what the box does in this mode (Y.fit, Y.globalFit). A box that is ticked and does nothing now says so under it, where it is seen.
    var off = S.thorough && !Y.state.thoroughNow();
    explain($('#fit-thorough-row'), $('#fit-thorough-hint'),
      off ? 'Not made now: Max iterations is ' + Y.fit.SHORT + ' or fewer, which is the way to follow a fit step by step from its own values. Raise it to use the search.'
      : g ? 'The datasets are fitted as a series first, and the global fit is made from their results and from ' + Y.globalFit.STARTS + ' more sets of start values as well. A clearly better result takes the place of the one from your values. Not ticked: one global fit, from your values.'
      : mode === 'series' ? 'The dataset fitted first, the one shown in Parameters, is also fitted from ' + Y.fit.MORE_TRIES + ' or more other sets of start values, and a clearly better result takes the place of the one from your values. For the other datasets see the Help, “Other start values”.'
                          : 'Every fit is also made from ' + Y.fit.MORE_TRIES + ' or more other sets of start values, and a clearly better result takes the place of the one from your values. This takes up to a few tenths of a second per spectrum. Not ticked: only a fit that looks like a wrong minimum is tried again, from ' + Y.fit.TRIES + ' or more.',
      off ? 'Not made now: Max iterations is ' + Y.fit.SHORT + ' or fewer.' : '');
    var button = $('#btn-fit');
    button.dataset.tip = g ? 'Global fit of selected datasets (F9)' : mode === 'series' ? 'Fit selected datasets as a series (F9)' : 'Fit selected datasets (F9)';
    Y.ui.able(button, Y.cmd.why('fit'));
    $('#fit-method-hint').hidden = !g || S.settings.method === 'LM' || S.settings.method === 'LMB';
  }
  function syncTarget() {
    var n = S.sel.size, f = Y.state.first(), why = n && S.model.prog && !S.busy ? Y.cmd.why('fit') : '';   // reasons not shown otherwise
    $('#fit-target').innerHTML = !S.datasets.length ? 'No datasets yet.' :
      (n ? '<b>' + n + '</b> of ' + S.datasets.length + (S.datasets.length === 1 ? ' dataset' : ' datasets') + ' selected' + (n === 1 && f ? ': ' + esc(f.name) : '') : 'No dataset selected. Choose some in Datasets.') +
      (S.model.cdc ? '<br>Circuit <code>' + esc(S.model.cdc) + '</code>' : '<br>No circuit yet, build one in Model.') +
      (why ? '<br><span class="why-not">' + esc(why) + '</span>' : '');
  }
  function esc(t) { return String(t).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  // side panel tabs: Datasets, Parameters, Fit options
  // focus: also move the keyboard focus to its tab
  function showSide(name, focus) {
    if (!document.getElementById('sp-' + name)) name = 'datasets';
    document.querySelectorAll('[data-side]').forEach(function (b) {
      var on = b.getAttribute('data-side') === name;
      b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1;
      if (on && focus) toTab(b);
    });
    document.querySelectorAll('.side-panel').forEach(function (p) { p.classList.toggle('on', p.id === 'sp-' + name); });
    Y.state.store('side', name);
    if (name === 'params') Y.ui.endOffer('Show parameters');      // they are shown now
  }
  Y.app.showSide = showSide;
  Y.app.side = function () { var p = $('.side-panel.on'); return p ? p.id.slice(3) : ''; };
  // side panel width: drag the left edge, arrow keys when focused, double-click to reset; remembered
  // widths from style.css: --side-w (default), --side-min, --side-max (share of the window), read before a stored width applies
  var SIDE_MIN = 0, SIDE_DEF = 0, SIDE_MAX = 1;
  function sideVars() {
    var cs = getComputedStyle(document.documentElement), v = function (n) { return parseFloat(cs.getPropertyValue(n)); };
    SIDE_DEF = v('--side-w') || 0; SIDE_MIN = v('--side-min') || 0; SIDE_MAX = (v('--side-max') || 100) / 100;
  }
  // the widest the panel may be: --side-max of the grid, as the min() of the grid column in style.css
  function sideMax() { var wk = $('.work'); return (wk && wk.clientWidth ? wk.clientWidth : window.innerWidth) * SIDE_MAX; }
  function sideAria(w) {                          // a focusable separator states its position
    var g = $('#side-grip');
    if (!g) return;
    var mx = Math.round(sideMax());
    w = Math.min(Math.round(w), mx);
    g.setAttribute('aria-valuemin', Math.round(SIDE_MIN)); g.setAttribute('aria-valuemax', mx);
    g.setAttribute('aria-valuenow', w); g.setAttribute('aria-valuetext', 'Side panel ' + w + ' pixels wide');
  }
  function sideWidth() { var sd = $('.side'); return sd ? sd.getBoundingClientRect().width : 0; }
  function setSide(w, save) {
    w = Math.round(Math.max(SIDE_MIN, Math.min(w, sideMax())));
    document.documentElement.style.setProperty('--side-w', w + 'px');
    sideAria(w);
    if (save) Y.state.store('sidew', w);
  }
  function initGrip() {
    sideVars();
    var g = $('#side-grip'), w0 = Y.state.load('sidew');
    // A stored width is written as it is; the grid column caps it at --side-max of the window (style.css), so it
    // comes back when the window grows. With none stored the CSS default applies. The ARIA values follow the drawn
    // width, once per frame while the window is resized.
    if (w0 != null && isFinite(+w0) && +w0 > 0) document.documentElement.style.setProperty('--side-w', Math.max(SIDE_MIN, +w0) + 'px');  // a bad stored value keeps the CSS default
    sideAria(sideWidth());
    var ariaRaf = 0;
    window.addEventListener('resize', function () {
      if (!ariaRaf) ariaRaf = requestAnimationFrame(function () { ariaRaf = 0; sideAria(sideWidth()); });
    });
    g.addEventListener('pointerdown', function (e) {
      e.preventDefault(); g.setPointerCapture(e.pointerId); document.body.classList.add('resizing');
      var moved = false;                          // a click without a drag keeps the stored width
      function mv(ev) { moved = true; setSide(window.innerWidth - ev.clientX, false); }
      function up() {
        g.removeEventListener('pointermove', mv); g.removeEventListener('pointerup', up); g.removeEventListener('pointercancel', up);
        document.body.classList.remove('resizing');
        if (moved) setSide(sideWidth(), true);
      }
      g.addEventListener('pointermove', mv); g.addEventListener('pointerup', up); g.addEventListener('pointercancel', up);
    });
    g.addEventListener('dblclick', function () { if (SIDE_DEF) setSide(SIDE_DEF, true); });
    g.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      var w = sideWidth(), d = e.shiftKey ? 50 : 10;
      setSide(w + (e.key === 'ArrowLeft' ? d : -d), true);
    });
  }

  // DRT: one view at a time (g, spectrum, residuals or peaks), chosen in the toolbar, given the full height
  function initDrtView() {
    var sel = $('#drt-view'), views = document.querySelectorAll('#drt-views .drt-view');
    function open(name) {
      // compared with the views, never put in a selector: a stored value may be anything (a quote would throw)
      var known = Array.prototype.some.call(views, function (v) { return v.getAttribute('data-sec') === name; });
      if (!known) name = 'g';
      views.forEach(function (v) { v.classList.toggle('on', v.getAttribute('data-sec') === name); });
      sel.value = name;
      Y.state.store('drtsec', name);
    }
    sel.addEventListener('change', function () { open(sel.value); });
    open(Y.state.load('drtsec') || 'g');
  }

  // Focus to a tab, all of it in view: in a row that scrolls (narrow windows), the focus alone leaves a tab cut off that is partly visible
  function toTab(b) { b.focus(); b.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
  // the tab that a key moves to in a row of tabs: ← → the next one, Home and End the first and the last; -1: not such a key
  function tabKey(e, list) {
    var i = list.indexOf(document.activeElement), n = list.length, k = e.key;
    if (i < 0) return -1;
    return k === 'ArrowRight' ? (i + 1) % n : k === 'ArrowLeft' ? (i + n - 1) % n : k === 'Home' ? 0 : k === 'End' ? n - 1 : -1;
  }
  // F9 and Ctrl+S take what is still being typed in a field (a value, a limit, a fit option), as leaving the field does; a circuit
  // code typed is applied by the fit itself (Y.cmd.fitSelected). The name of the parameter whose text is not a number, else ''
  function endEdit() {
    var a = document.activeElement, bad = Y.paramsPanel.commitEditing();                       // the value of a parameter
    if (a && /^(INPUT|TEXTAREA)$/.test(a.tagName) && !a.classList.contains('pv')) { a.blur(); a.focus(); }
    return bad;
  }
  // a field with a text that is not in use yet: a value, a limit, a circuit, a command or another text being typed
  function typing(el) {
    if (!/^(INPUT|TEXTAREA)$/.test(el.tagName) || /^(checkbox|radio|range|button)$/.test(el.type)) return false;
    return el.id === 'cdc' ? el.value !== S.model.cdc : el.id === 'cmdline' ? !!el.value : Y.paramsPanel.typed(el);
  }
  // a number that was refused is not in use: the fit would start from another one than the screen shows, so it waits
  function runFit() {
    var bad = endEdit(), field = bad ? '' : Y.paramsPanel.refusedField();
    if (bad) { Y.ui.toast('The fit was not started: the text typed for ' + bad + ' is not a number. The value before it is in the field again: type another one, or fit again to start from it.', 'warn'); return; }
    if (field) { Y.ui.toast('The fit was not started: the text in the field ' + field + ' cannot be used. Correct it, or press Esc in it for the value in use, then fit again.', 'warn'); return; }
    if (fitMode() === 'global') Y.cmd.globalFit(); else Y.cmd.fitSelected(fitMode() === 'series');
  }
  runFit = Y.ui.guard(runFit);

  // Errors that no command caught, in the listener of a button or of the mouse, are told as well (Y.ui.fault). The browser says only "Script error."
  // for a program opened from disk; its console has the whole text. The ResizeObserver line is a note of the browser, not an error.
  window.addEventListener('error', function (e) { if (e.message && !/ResizeObserver/.test(e.message)) Y.ui.fault(e.error || e.message); });
  window.addEventListener('unhandledrejection', function (e) { Y.ui.fault(e.reason); });

  function init() {
    var lost = Y.state.restore();
    Y.plots.init();
    Y.drtTab.init();
    Y.datasetsPanel.init();
    Y.paramsPanel.init();
    Y.modelEditor.init();
    Y.cmd.init();
    Y.history.init();

    linkTabs();
    var tabs = Array.prototype.slice.call(document.querySelectorAll('[data-tab]'));
    tabs.forEach(function (b) { b.addEventListener('click', function () { showTab(b.getAttribute('data-tab')); }); });
    $('.top').addEventListener('keydown', function (e) {
      var j = tabKey(e, tabs);
      if (j < 0) return;
      e.preventDefault();
      showTab(tabs[j].getAttribute('data-tab')); toTab(tabs[j]);
    });

    $('#btn-fit').addEventListener('click', runFit);
    // a click on Fit leaves the keyboard focus in the field being typed in, so that it does the same as F9
    $('#btn-fit').addEventListener('mousedown', function (e) { var a = document.activeElement; if (a && /^(INPUT|TEXTAREA)$/.test(a.tagName)) e.preventDefault(); });
    $('#fit-mode').addEventListener('change', function () { Y.state.setFitMode(this.value); });
    $('#fit-thorough').addEventListener('change', function () { Y.state.setThorough(this.checked); });
    Y.bus.on('fitmode', function () { syncFitbar(); syncTarget(); Y.cmd.syncButtons(); });      // also after a project was opened, and when the thorough search is switched
    Y.bus.on('selection', syncFitbar);      // the mode in force follows the number of selected datasets
    Y.bus.on('selection', syncTarget); Y.bus.on('datasets', syncTarget); Y.bus.on('datasets', syncFitbar); Y.bus.on('model', syncTarget);
    Y.bus.on('params', syncTarget); Y.bus.on('busy', syncTarget); Y.bus.on('shared', syncTarget); Y.bus.on('settings', syncTarget); Y.bus.on('settings', syncFitbar);
    var sideTabs = Array.prototype.slice.call(document.querySelectorAll('[data-side]'));
    sideTabs.forEach(function (b) { b.addEventListener('click', function () { showSide(b.getAttribute('data-side')); }); });
    $('.side-tabs').addEventListener('keydown', function (e) {
      var j = tabKey(e, sideTabs);
      if (j < 0) return;
      e.preventDefault();
      showSide(sideTabs[j].getAttribute('data-side'), true);
    });
    $('#clone-all').addEventListener('click', function () { Y.cmd.cloneTo(true); });
    $('#clone-sel').addEventListener('click', function () { Y.cmd.cloneTo(false); });
    var viewTabs = Array.prototype.slice.call(document.querySelectorAll('[data-view]'));
    viewTabs.forEach(function (b) { b.addEventListener('click', function () { showTab(b.getAttribute('data-view')); }); });
    $('#view-seg').addEventListener('keydown', function (e) {
      var j = tabKey(e, viewTabs);
      if (j < 0) return;
      e.preventDefault();
      showTab(viewTabs[j].getAttribute('data-view')); toTab(viewTabs[j]);
    });
    initGrip();
    initDrtView();
    $('#cmd-help').addEventListener('click', function () { Y.cmd.showHelp(); });
    // Help: the manual in a window of its own. The link itself opens it when the browser blocks that window, and with Ctrl or Shift (a new tab, a new window)
    $('#help-link').addEventListener('click', function (e) {
      if (!e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && Y.cmd.openHelp()) e.preventDefault();
    });
    $('#btn-stop').addEventListener('click', function () { Y.cmd.stop(); });
    Y.bus.on('busy', function (b) {
      document.body.classList.toggle('busy', !!b);
      // Stop: fits, the DRT of many datasets, and the tasks in slices (Z-HIT, the KK test); the model search has its own Stop
      var stop = $('#btn-stop'), had = document.activeElement === stop;
      stop.hidden = !b || Y.state.S.busyWhat !== 'fit' && !Y.state.S.busyStop;               // the Fit button follows Y.cmd.why('fit')
      if (had && stop.hidden) $('#btn-fit').focus();
    });

    var hist = Y.state.load('history'), cl = $('#cmdline');
    hist = Array.isArray(hist) ? hist.filter(function (v) { return typeof v === 'string'; }).slice(-50) : [];   // as stored by the browser
    var hi = hist.length;
    cl.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') {
        e.preventDefault();                    // the Enter key must not also activate the button of a dialog the command opens
        var v = cl.value.trim();
        if (!v) return;
        hist.push(v); if (hist.length > 50) hist.shift();
        Y.state.store('history', hist); hi = hist.length; cl.value = '';
        Y.cmd.runCommand(v);
      } else if (e.key === 'ArrowUp') { if (hi > 0) { hi--; cl.value = hist[hi]; e.preventDefault(); } }
      else if (e.key === 'ArrowDown') { if (hi < hist.length) { hi++; cl.value = hist[hi] || ''; e.preventDefault(); } }
    });

    var depth = 0;
    function hasFiles(e) { return e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], 'Files') >= 0; }
    function dlgOpen() { var d = $('#dlg'); return !!(d && d.open); }
    window.addEventListener('dragenter', function (e) { if (hasFiles(e) && !dlgOpen()) { depth++; document.body.classList.add('dropping'); } });
    window.addEventListener('dragleave', function (e) { if (hasFiles(e) && --depth <= 0) { depth = 0; document.body.classList.remove('dropping'); } });
    window.addEventListener('dragover', function (e) { if (hasFiles(e)) e.preventDefault(); });
    window.addEventListener('drop', function (e) {
      if (!hasFiles(e)) return;
      e.preventDefault(); depth = 0;
      document.body.classList.remove('dropping');
      if (!dlgOpen()) Y.cmd.readFiles(Array.prototype.slice.call(e.dataTransfer.files), 'auto');
      else Y.ui.toast('Files dropped while a dialog is open are not read. Close the dialog, then drop them again.', 'warn');
    });

    document.addEventListener('keydown', function (e) {
      // not under an open dialog: a fit started there would run while the dialog's action (correct the unit of Z, delete points,
      // open project ...) changes the datasets being fitted
      // a key held down acts once
      var ctrl = (e.ctrlKey || e.metaKey) && !e.altKey, key = e.key.toLowerCase();
      if (e.key === 'F9') { e.preventDefault(); if (!e.repeat && !$('#dlg').open) runFit(); }
      else if (ctrl && !e.shiftKey && key === 's') { e.preventDefault(); if (!e.repeat) { endEdit(); Y.cmd.saveProject(); } }
      else if (ctrl && (key === 'z' || key === 'y' && !e.shiftKey)) {
        if (e.defaultPrevented || $('#dlg').open || typing(e.target)) return;      // in a text being typed, the browser takes back the typing
        e.preventDefault();
        if (key === 'y' || e.shiftKey) Y.cmd.redo(); else Y.cmd.undo();
      }
    });
    // the browser asks before the page is closed, only when something would be lost
    window.addEventListener('beforeunload', function (e) { if (Y.recovery.unsaved()) { e.preventDefault(); e.returnValue = ''; } });

    // dark mode: the switch sets light or dark; the first choice follows the system
    function isDark() { var t = S.settings.theme; return t === 'dark' || (t !== 'light' && !!window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches); }
    function applyTheme() {
      var dark = isDark();
      // "follow the system" is resolved here, so the page always carries data-theme and style.css has one dark block
      document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
      var btn = $('#theme-toggle');
      btn.setAttribute('aria-pressed', String(dark));
      btn.title = dark ? 'Switch to light mode' : 'Switch to dark mode';
      Y.theme.refresh(); Y.bus.emit('theme');
      Y.plots.redrawAll();
    }
    $('#theme-toggle').addEventListener('click', function () { Y.state.setSetting('theme', isDark() ? 'light' : 'dark'); });
    if (window.matchMedia) matchMedia('(prefers-color-scheme: dark)').addEventListener('change', function () { if (S.settings.theme !== 'dark' && S.settings.theme !== 'light') applyTheme(); });
    // contributions: the checkbox of the Model tab and the plot Options menu (built when it opens) show one setting;
    // data, Fit and each contribution are hidden from the legend
    var cm = $('#contrib-model'), vm = $('#values-model');
    function syncToggles() { cm.checked = !!S.settings.contrib; vm.checked = !!S.settings.schematicValues; }
    cm.addEventListener('change', function () { Y.state.setSetting('contrib', cm.checked); });
    vm.addEventListener('change', function () { Y.state.setSetting('schematicValues', vm.checked); });
    Y.bus.on('settings', function (k) { if (k === '*' || k === 'theme') applyTheme(); if (k === '*' || k === 'contrib' || k === 'schematicValues') syncToggles(); });
    applyTheme(); syncToggles();

    $('#about-version').textContent = Y.version;
    syncFitbar();
    showSide(Y.state.load('side') || 'datasets');
    showTab(Y.state.load('tab') || 'nyq');
    Y.bus.emit('model'); Y.bus.emit('datasets'); Y.bus.emit('selection'); Y.bus.emit('settings', '*');
    if (lost) Y.ui.log(lost, 'warn');
    var w = Y.pool.usingWorkers();
    Y.ui.toast('Ready. ' + (w ? 'Fits run in ' + Y.pool.size() + ' parallel workers.' : 'Web Workers are unavailable, fits run in this window.'), 'info');
    Y.recovery.init();                                     // last: what the start itself sends is no change; it may tell of a session that was not saved
  }

  init();
})();
