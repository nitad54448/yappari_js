/*  Commands behind the File / Data / Analysis menus, the Fit buttons and the command line. */
Y.cmd = (function () {
  'use strict';
  var S = Y.state.S, ui = Y.ui, running = null;

  function fmt(v) {
    if (typeof v !== 'number' || !isFinite(v)) return '—';
    var a = Math.abs(v);
    return a >= 1e-3 && a < 1e5 ? String(+v.toPrecision(4)) : v.toExponential(2);
  }
  function plural(n, w) { return n + ' ' + w + (n === 1 ? '' : 's'); }
  function need(ok, msg) { if (!ok) ui.toast(msg, 'warn'); return !!ok; }
  function haveModel() { return need(S.model.prog, 'Build a circuit first, in the Model tab.'); }
  function haveSel(n) { n = n || 1; return need(S.sel.size >= n, n > 1 ? 'Select at least ' + n + ' datasets.' : 'Select one or more datasets first.'); }
  function idle() { return need(!S.busy, Y.state.busyText()); }
  function sel() { return Y.state.selected(); }
  // keepDrt: the points themselves did not change (mask, unmask; the DRT uses masked points too). Otherwise the DRT kept
  // with the dataset is dropped, so Save data cannot write a distribution computed from the earlier values.
  // With "analyses leave out masked points" the DRT depends on the masks as well, also a DRT computed so before this setting was turned off.
  // The datasets lose their fit results, and so do all the others in memory, selected or not, with results of a global fit that one of them
  // took part in: its standard errors and χ²red come from the points of all its datasets. Returns what the message adds about the others.
  function changed(list, keepDrt) {
    var ids = new Set(list.map(function (ds) { return ds.id; })), others = S.datasets.filter(function (ds) {
      return !ids.has(ds.id) && ds.stats && ds.stats.globalIds && ds.stats.globalIds.some(function (id) { return ids.has(id); });
    });
    others.forEach(function (ds) { ds.stats = null; });
    list.forEach(function (ds) { ds.stats = null; if (!keepDrt || S.settings.analysisMasked || (ds.drt && ds.drt.skipMasked)) ds.drt = null; Y.state.invalidate(ds); });
    Y.bus.emit('data');
    return others.length ? ' The global fit results of ' + plural(others.length, 'other dataset') + ' were cleared, too.' : '';
  }
  // What the message of a fit begins with, as the status bar shows only its start: curves far from the points, exponents of a CPE above 1.
  // list: the datasets fitted
  function fitNotes(list) { return poorNote(list) + overNote(list); }
  function overNote(list) {
    var names = [], n = 0;
    list.forEach(function (ds) { var o = Y.state.overOne(ds); if (o.length) n++; o.forEach(function (x) { if (names.indexOf(x) < 0) names.push(x); }); });
    return !n ? '' : names.join(', ') + (names.length > 1 ? ' are' : ' is') + ' above 1' + (list.length > 1 ? ' in ' + plural(n, 'dataset') : '') +
      ', which no passive element can have: set the upper limit to 1 in Settings, or try another circuit. ';
  }
  // when curves are far from the points although the fit converged
  function poorNote(list) {
    var bad = list.filter(function (ds) { return ds.stats && Y.state.poorFit(ds); });
    if (!bad.length) return '';
    return (list.length === 1 ? 'The curve is far from the points (' + Y.state.misfitText(bad[0]) + ' of |Z|)' :
      plural(bad.length, 'curve') + (bad.length === 1 ? ' is' : ' are') + ' far from the points, by more than 5 % of |Z| (' + bad.slice(0, 3).map(function (ds) { return ds.name; }).join(', ') + (bad.length > 3 ? ' …' : '') + ')') +
      ': look at the residuals, then try other start values or another circuit. ';
  }
  // Fitted parameters whose value lies outside its limits: a bounded fit starts them from the limit. isFit(ds, name).
  // '' when there are none, otherwise their names with the number of datasets.
  function outsideLimits(list, isFit) {
    var out = [];
    Y.state.names().forEach(function (n) {
      var L = S.model.limits[n], c = list.filter(function (ds) { return isFit(ds, n) && L && (ds.p[n] < L.min || ds.p[n] > L.max); }).length;
      if (c) out.push(n + (list.length > 1 ? ' (' + plural(c, 'dataset') + ')' : ''));
    });
    return out.join(', ');
  }
  function warnOutside(list, isFit) {
    var moved = S.settings.method === 'LM' ? '' : outsideLimits(list, isFit);
    if (moved) ui.toast('Start values outside their limits: ' + moved + '. The fit starts them from the limit (limits: Settings tab).', 'warn');
  }

  // ---------------------------------------------------------------- reading files
  var READ = {
    three: function (t, n) { return Y.readers.threeColumns(t, n, S.settings.sep); },
    table: function (t, n) { return Y.readers.headerTable(t, n); },
    gamry: function (t, n) { return Y.readers.gamryDTA(t, n); },
    biologic: function (t, n) { return Y.readers.biologicMPT(t, n); },
    zview: function (t, n) { return Y.readers.zview(t, n); },
    versa: function (t, n) { return Y.readers.versa(t, n); },
    auto: function (t, n, defs) { return Y.readers.autoRead(t, n, defs || [], S.settings.sep); }      // defs: detectionList()
  };

  // ---------------------------------------------------------------- preset definitions (config/definitions)
  async function getText(url) {
    var response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) throw new Error('HTTP ' + response.status + ' for ' + url);
    return response.text();
  }
  async function presetNames() {
    var index = JSON.parse(await getText('config/definitions/index.json'));
    if (!index || !Array.isArray(index.definitions)) throw new Error('index.json must contain a definitions array.');
    var names = index.definitions;
    if (names.some(function (n) { return typeof n !== 'string' || !/^[^/\\\x00-\x1f]+\.xml$/i.test(n) || n.indexOf('..') >= 0; })) throw new Error('Use XML filenames only, without directory paths.');
    return Array.from(new Set(names)).sort(function (a, b) { return a.localeCompare(b); });
  }
  async function presetDefinition(name) {
    return Y.readers.parseDefinition(await getText('config/definitions/' + encodeURIComponent(name)));
  }
  // Presets with <detect> rules, for File, Auto and dropped files: loaded once per session. Without HTTP(S)
  // (index.html opened from disk) the list stays empty and only the built-in recognisers are used.
  var presetCache = null;
  async function detectionPresets() {
    if (presetCache) return presetCache;
    var list = [];
    try {
      var names = await presetNames();
      await Promise.all(names.map(async function (name) {
        try { var d = await presetDefinition(name); if (d.detect) list.push({ label: d.description || name, name: name, def: d }); }
        catch (e) { ui.toast('Preset ' + name + ': ' + e.message, 'warn'); }
      }));
      list.sort(function (a, b) { return a.name.localeCompare(b.name); });
      presetCache = list;
    } catch (e) { /* no index (file://): built-in detection only, retried next time */ }
    return list;
  }

  // ---------------------------------------------------------------- my definitions (kept by this browser)
  // The definitions that the user keeps with Keep in My definitions (Custom format): { version: MINE_VERSION, list: [definition ...] } in the storage of the
  // browser, each one as Y.readers.normalizeModern gives it and named by its description. The dialog offers them with the presets, and File, Auto and
  // dropped files use those with <detect> rules, also where the presets cannot be loaded (the program opened from disk). No project and no settings file
  // holds them: Save definition makes the file to keep or to pass on. A stored list of another version, or a definition that this version of the program
  // cannot use, is told once in the Log and removed.
  var MINE_VERSION = 1, MINE_MAX = 100;
  function described(list, name) { return list.filter(function (d) { return d.description === name; })[0] || null; }
  // false when the browser did not keep the list (its storage is full or switched off)
  function storeMine(list) {
    var doc = { version: MINE_VERSION, list: list };
    Y.state.store('mydefs', doc);
    return JSON.stringify(Y.state.load('mydefs')) === JSON.stringify(doc);
  }
  // the list as the browser holds it now, sorted by name: another window of the program may have changed it
  function myDefinitions() {
    var st = Y.state.load('mydefs'), out = [], left = [], other = false;
    if (st == null) return out;
    if (!st || st.version !== MINE_VERSION || !Array.isArray(st.list)) other = true;
    else st.list.slice(0, MINE_MAX).forEach(function (d, i) {
      try {
        var def = Y.readers.normalizeModern(d);
        def.description = def.description.trim();
        if (!def.description) throw new Error('It has no description.');
        if (described(out, def.description)) throw new Error('Its description is there twice.');
        out.push(def);
      } catch (e) { left.push('Definition ' + (i + 1) + (d && typeof d.description === 'string' && d.description.trim() ? ' (' + d.description.trim().slice(0, 60) + ')' : '') + ': ' + ui.sentence((e && e.message) || e)); }
    });
    if (other || left.length) {
      var n = left.length, total = other ? 0 : Math.min(st.list.length, MINE_MAX);
      storeMine(out);
      ui.log('My definitions, kept by this browser: ' + (other ? 'the list is not one that this version of the program writes, and was emptied. Load the XML files of your definitions again (File, Custom format) and keep them anew.' :
        (n < total ? n + ' of its ' + total + ' definitions cannot be used' : total > 1 ? 'none of its ' + total + ' definitions can be used' : 'its definition cannot be used') + ', and ' + (n > 1 ? 'they were' : 'it was') +
        ' removed from the list. ' + left.join(' ') + ' Load the XML file of such a definition again (File, Custom format) and keep it anew.'), 'warn');
    }
    return out.sort(function (a, b) { return a.description.localeCompare(b.description); });
  }
  // The definitions with <detect> rules for File, Auto and dropped files: the user's own before the presets, so that of two that match equally well
  // (Y.readers.autoRead) the user's own is tried first
  function detectionList() {
    return myDefinitions().filter(function (d) { return d.detect; }).map(function (d) { return { label: d.description + ' (My definitions)', def: d }; }).concat(presetCache || []);
  }

  function listNames(list) {
    var s = list.slice(0, 3).map(function (d) { return d.name; }).join(', ');
    return list.length > 3 ? s + ' …' : s;
  }

  // The numbers of a dialog (v: area A, thickness L, factor k) must also be usable by how much they multiply Z (by, a list): 1e200, or an area of
  // 1e300, would make Z or a parameter 0 or infinite. null, or what is wrong, for ui.prompt: told at the number farthest from 1.
  function factorProblem(v, by) {
    var wrong = by.filter(function (x) { return !(x > 1e-60 && x < 1e60); });
    function size(k) { return Math.abs(Math.log(v[k])); }
    return !wrong.length ? null : { key: ['k', 'L', 'A'].filter(function (k) { return v[k] !== undefined; }).sort(function (a, b) { return size(b) - size(a); })[0] || 'unit',
                                    text: 'Z would be multiplied by ' + wrong[0].toExponential(1) + '. Check the exponents of the numbers.' };
  }
  // Z of datasets from the readers in Ω·cm² or Ω·cm becomes Ω: one question for all datasets in the same unit. Gives the datasets left as they
  // were, because the question was cancelled.
  async function toOhm(raws) {
    var left = [], units = Y.units.Z.filter(function (u) { return Y.state.geometry(u).length && raws.some(function (d) { return d.unit === u; }); });
    for (var i = 0; i < units.length; i++) {
      var unit = units[i], long = unit === 'Ω·cm', list = raws.filter(function (d) { return d.unit === unit; }), names = list.map(function (d) { return d.given.z; });
      var name = names.every(function (u) { return u === names[0]; }) ? names[0] : unit;       // kΩ·cm² beside Ω·cm²: Ω·cm²
      var v = await ui.prompt('Convert Z to Ω', [{ key: 'A', label: 'Electrode area A /cm²', type: 'number', positive: true, hint: long ? 'Z in Ω = Z in Ω·cm × L / A' : 'Z in Ω = Z in Ω·cm² / A' }].concat(
        long ? [{ key: 'L', label: 'Thickness L /cm', type: 'number', positive: true, hint: 'Sample thickness between the electrodes' }] : []), 'Convert',
        'Z of ' + (list.length > 1 ? plural(list.length, 'dataset') + ' (' + ui.esc(listNames(list)) + ')' : ui.esc(list[0].name)) + ' is in ' + ui.esc(name) +
        ', and the program works in Ω. Give the electrode area' + (long ? ' and the thickness' : '') + '. Cancel leaves out what is in this unit.', function (v) { return factorProblem(v, [(v.L || 1) / v.A]); });
      if (!v) left = left.concat(list);
      else list.forEach(function (d) { Y.state.toOhm(d, v); });
    }
    return left;
  }
  // "a, b, c were not read, as ..." for the datasets that toOhm left
  function leftText(list) {
    var long = list.some(function (d) { return d.unit === 'Ω·cm'; }), units = Y.units.Z.filter(function (u) { return list.some(function (d) { return d.unit === u; }); });
    return listNames(list) + ' ' + (list.length > 1 ? 'were' : 'was') + ' not read, as Z is in ' + units.join(' and ') + ' and no electrode area' + (long ? ' and thickness were' : ' was') +
      ' given to convert it to Ω. Read the file again to give ' + (long ? 'them' : 'it') + '.';
  }
  // What the message about a reading says of the units: that of Z, and of f when it is not Hz, with the unit named in the file when it is
  // another one, or that the file names none that can be used (Z then counts as Ω, f as Hz) and, when only some do not, for which datasets.
  // list: datasets from the readers (unit, given), in Ω (toOhm), or, in the preview of a definition, as read.
  function unitsRead(list) {
    var z = [], f = [], noF = list.filter(function (d) { return !d.given.f; }), noP = list.filter(function (d) { return d.degrees; }), rad = list.filter(function (d) { return d.radians; }), why = ', as ' + (list.length > 1 ? 'no usable unit is named' : 'the file names no usable unit');
    function forSome(l, named) {
      if (l.length === list.length) return '';
      return ' for ' + plural(l.length, 'dataset') + (named ? ' (' + l.slice(0, 12).map(function (d) { return d.name; }).join(', ') + (l.length > 12 ? ' and ' + (l.length - 12) + ' more' : '') + ')' : '');
    }
    list.forEach(function (d) {
      var g = d.given.z, t = !g ? '' : 'in ' + d.unit + (g !== d.unit ? ' (' + g + ' in the ' + (d.from || 'file') + ')' : d.from ? ' by the ' + d.from : ''), e = z.filter(function (x) { return x.t === t; })[0];
      if (e) e.l.push(d); else z.push({ t: t, l: [d] });
      if (d.given.f && d.given.f !== 'Hz' && f.indexOf(d.given.f) < 0) f.push(d.given.f);
    });
    var phase = (noP.length ? ' The phase names no unit and was read in degrees' + forSome(noP, true) + '.' : '') +
      (rad.length ? ' The phase was read in radians, as LabOne writes it' + forSome(rad, true) + '.' : '');
    if (noF.length === list.length && z.length === 1 && !z[0].t)
      return noP.length === list.length ? ' Z read as Ω, f as Hz and the phase in degrees' + why + '.' : ' Z read as Ω and f as Hz' + why + '.' + phase;
    z.forEach(function (x) {                               // the area and the thickness that made it Ω
      var geo = x.l.map(function (d) { return Y.state.geoText(d.read); });
      if (geo[0]) x.t = x.t.replace(/\)$/, ',' + (geo.every(function (t) { return t === geo[0]; }) ? geo[0] : ' each with its own area') + ')');
    });
    return ' Z ' + z.map(function (x) { return x.t ? x.t + forSome(x.l) : 'read as Ω' + forSome(x.l, true) + why + ' for it'; }).join('; ') + '.' +
      (f.length ? ' f converted from ' + f.join(', ') + '.' : '') + (noF.length ? ' f read as Hz' + forSome(noF, true) + why + ' for it.' : '') + phase;
  }
  // the warnings of the readers, one message per text with all the files it is about: [[text, 'warn'] ...]
  function warningLines(found) {
    var by = new Map(), out = [];
    found.forEach(function (w) { if (!by.has(w.text)) by.set(w.text, []); if (by.get(w.text).indexOf(w.file) < 0) by.get(w.text).push(w.file); });
    by.forEach(function (files, text) { out.push([files.length > 3 ? text + ' Files: ' + files.join(', ') + '.' : files.join(', ') + ': ' + text, 'warn']); });
    return out;
  }
  // The messages about one reading, [[text, kind, restore point] ...]. All are in the Log; the status bar has room for the start of one, the last, so it first tells how many there are.
  function tell(lines) {
    var last = lines[lines.length - 1];
    lines.forEach(function (m) { ui.toast(m[0], m[1], false, m[2]); });
    if (lines.length > 1) ui.status(lines.length + ' messages about this reading, see Log. The last: ' + last[0], last[1]);
  }

  // kind: three | table | zview | gamry | biologic | versa | custom (with def) | project | auto (File, Auto and files dropped on the window).
  // With auto, an XML definition dropped together with data files is used to read them; otherwise the format of each
  // file is detected from the <detect> rules of My definitions and of the presets, then from the built-in recognisers.
  async function readFiles(files, kind, def) {
    if (!idle()) return;
    var items = [], refused = [], defs = null;
    function refuse(name, e) { refused.push([name + ': ' + ui.sentence((e && e.message) || e), 'err']); }
    for (var i = 0; i < files.length; i++) {
      try { items.push({ name: files[i].name, text: await ui.readText(files[i]) }); }
      catch (e) { refuse(files[i].name, e); }
    }
    if (kind === 'project') {
      if (items.length) { try { await openProject(items[0].text); } catch (e) { refuse(items[0].name, e); } }
      tell(refused);
      return;
    }
    if (kind === 'auto') {
      var data = [];
      for (var k = 0; k < items.length; k++) {
        var it = items[k], head = it.text.slice(0, 400);
        if (/^\s*\{/.test(head) && it.text.indexOf('"yappari-js-project"') >= 0) {      // anywhere: another program may have sorted the keys
          try { await openProject(it.text); } catch (e) { refuse(it.name, e); }
          continue;
        }
        if (/\.xml$/i.test(it.name) && /<impedanceFormat[\s>]/.test(head)) {
          try { def = Y.readers.parseDefinition(it.text); Y.state.store('customdef', def); }
          catch (e) { refuse(it.name, e); }
          continue;
        }
        data.push(it);
      }
      if (def) {
        kind = 'custom';
        if (!data.length) { tell([['Definition ' + (def.description || '') + ' read. Drop it together with the data files, or use File, Custom format: its settings are there now, and Keep in My definitions keeps them in this browser.', 'info']].concat(refused)); return; }
      } else if (data.length) { await detectionPresets(); defs = detectionList(); }
      items = data;
    }
    var all = [], reads = [], skipped = [], warnings = [], formats = [], lines = [];
    items.forEach(function (it) {
      try {
        var got = kind === 'custom' ? Y.readers.custom(it.text, it.name, def) : READ[kind](it.text, it.name, defs);
        reads.push({ name: it.name, got: got });
        got.forEach(function (d) { all.push(d); });
      } catch (e) {                                        // the readers begin with the name of the file, without its extension
        var own = Y.readers.baseName(it.name) + ': ', m = String((e && e.message) || e);
        refuse(it.name, m.indexOf(own) === 0 ? m.slice(own.length) : m);
      }
    });
    var left = await toOhm(all);
    all = all.filter(function (d) { return left.indexOf(d) < 0; });
    reads = reads.filter(function (r) { return r.got.some(function (d) { return left.indexOf(d) < 0; }); });      // nothing is told of a file left out as a whole
    reads.forEach(function (r) {
      var got = r.got, w = got.warnings || [];
      if (got.format && formats.indexOf(got.format) < 0) formats.push(got.format);
      // a custom definition says itself which lines it skipped
      if (got.skipped && !w.some(function (t) { return /^Skipped \d/.test(t); })) skipped.push(r.name + ' (' + got.skipped + ')');
      w.forEach(function (t) { warnings.push({ file: r.name, text: t }); });
    });
    if (all.length && S.busy) {                            // a fit was started while the files were read
      tell([[plural(all.length, 'dataset') + ' of ' + reads.map(function (r) { return r.name; }).join(', ') + (all.length > 1 ? ' were' : ' was') + ' read but not added. ' + Y.state.busyText() + ' Then read ' + (reads.length > 1 ? 'the files' : 'the file') + ' again.', 'warn']].concat(refused));
      return;
    }
    if (all.length) {
      var snap = snapshot('reading ' + plural(reads.length, 'file'));
      Y.history.takePending();                             // a name being typed in the list is taken now, with a restore point of its own
      Y.state.addDatasets(all);
      var pts = all.reduce(function (a, d) { return a + d.f.length; }, 0);
      lines.push(['Read ' + plural(all.length, 'dataset') + ' (' + plural(pts, 'point') + ') from ' + plural(reads.length, 'file') + ': ' + listNames(all) + '.' + unitsRead(all) +
        (formats.length ? ' Format: ' + formats.join(', ') + '.' : ''), 'ok', snap]);             // the first message: it takes the Restore button
    }
    if (left.length) lines.push([leftText(left), 'warn']);
    if (skipped.length) lines.push(['Rows without a frequency above 0, or with a missing or non-numeric value, were skipped: ' + skipped.join(', ') + '.', 'warn']);
    tell(lines.concat(warningLines(warnings), refused));
  }

  // The types of file that the dialog shows. A browser is told which types to show, not which to hide (pdf, doc, exe ...):
  // those usual for text tables, and those of the instruments read here. The dialog also offers all files, and a dropped
  // file is read whatever its extension. Auto takes an XML definition and a project file, too (see readFiles).
  var DATA_TYPES = '.txt,.csv,.tsv,.tab,.dat,.data,.asc,.prn,.lvm,.z,.mpt,.dta,.par';
  var FILE_TYPES = { auto: DATA_TYPES + ',.xml,.json', project: '.json,application/json' };
  async function read(kind) {
    var files = await ui.pickFiles({ multiple: kind !== 'project', accept: FILE_TYPES[kind] || DATA_TYPES });
    if (files.length) await readFiles(files, kind);
  }

  // copyOf: the time of a recovery copy (Y.recovery), which is still to be saved as a project; none for a project file
  async function openProject(text, copyOf) {
    if (S.busy) throw new Error('the project was not opened. ' + Y.state.busyText() + ' Then open it again');
    var doc;
    try { doc = JSON.parse(text); }
    catch (e) {
      throw new Error(/^\s*[^{\s]/.test(text) ? 'this is not a project file. Read data files with File, Auto: detect the format' : 'the project file is incomplete or damaged. Copy it again, or open an earlier one');
    }
    var pj = Y.state.prepareProject(doc);                 // throws on a bad file; nothing has changed yet
    // asks before datasets are replaced, and again when they are others by then: a file can finish reading while the question is open
    function ids() { return S.datasets.map(function (d) { return d.id; }).join(); }
    for (var asked = ''; S.datasets.length && ids() !== asked;) {
      asked = ids();
      if (!(await ui.confirm('Opening a project replaces the ' + plural(S.datasets.length, 'dataset') + ' in memory, the circuit with its limits, the settings and the start values of new elements.', 'Open project', false, 'Open project'))) return;
    }
    if (S.busy) throw new Error('the project was not opened. ' + Y.state.busyText() + ' Then open it again');
    snapshot('opening a project', { settings: true, project: true });
    Y.state.commitProject(pj);
    ui.logLoad(pj.log, 'Log saved with the project, ' + plural(pj.log.length, 'line') + ' (newest first):');
    if (pj.left) ui.log('Settings of the project that were not used, as this program does not know them or their values are not valid: ' + pj.left + '.', 'warn');
    if (!copyOf) Y.bus.emit('saved');
    ui.toast((copyOf ? 'Restored the recovery copy of ' + copyOf + ' with ' : 'Opened a project with ') + plural(S.datasets.length, 'dataset') + (S.model.cdc ? ', the circuit ' + S.model.cdc : '') + ' and its settings' +
      (copyOf ? '. Save the project to keep it' : pj.saved ? '. Saved ' + pj.saved + (pj.program ? ' by Yappari JS ' + pj.program.split(',')[0] : '') : '') + '.', 'ok');
  }

  // the units offered for a column of f or Z, by the name written in definitions; any other unit that Y.units reads is kept when a definition has it
  function unitOptions(names) { return names.map(function (n) { return [n, Y.units.parse(n).name]; }); }
  var Z_UNITS = ['Ohm', 'kOhm', 'MOhm', 'mOhm', 'uOhm', 'Ohm.cm2', 'kOhm.cm2', 'MOhm.cm2', 'mOhm.cm2', 'Ohm.m2', 'Ohm.cm', 'kOhm.cm', 'MOhm.cm', 'mOhm.cm', 'Ohm.m'];

  // Native XML version 3. Keep every supported setting visible and round-trippable.
  var DEF_FIELDS = [
    { key: 'reader', label: 'File layout', type: 'select', options: [['table', 'Custom table'], ['columnHeaders', 'Table with column headers'], ['mfliCsv', 'MFLI CSV (LabOne)'],
      ['zview', 'MFLI ZView / ZView'], ['gamryDTA', 'Gamry DTA'], ['biologicMPT', 'BioLogic MPT'], ['versaPar', 'VersaStudio .par'], ['yappariJS', 'Yappari JS Save data']] },
    { key: 'data_source', label: 'Impedance to load', type: 'select', options: [['auto', 'Measured if present, otherwise model'], ['measured', 'Measured Zr, Zi'], ['model', 'Model Zr, Zi']] },
    { key: 'group_column', label: 'Group rows by column', type: 'text', hint: 'Optional column heading. Rows with the same value in it form one dataset, e.g. outer_index.' },
    { key: 'group_label', label: 'Name datasets by column', type: 'text', hint: 'Optional column heading. Its value in the first row of each dataset is added to the file name, e.g. bias_v. When empty, the group value is used.' },
    { key: 'group_suffix', label: 'Name suffix', type: 'text', hint: 'Optional text after that value, e.g. V gives file_0V, file_1.5V.' },
    { key: 'description', label: 'Description', type: 'text' },
    { key: 'detect_file_names', label: 'Detect: file names', type: 'textarea', hint: 'File, Auto. Optional: one pattern per line, with * for any text and ? for one character, e.g. *.txt or run 1 *.dat. One must match.' },
    { key: 'detect_contains', label: 'Detect: text contains', type: 'textarea', hint: 'One literal per line; all must occur in the first 64 kB. Spaces are significant.' },
    { key: 'detect_matches', label: 'Detect: patterns', type: 'textarea', hint: 'One regular expression per line (multiline; prefix (?i) to ignore case); all must match.' },
    { key: 'detect_excludes', label: 'Detect: text excludes', type: 'textarea', hint: 'One literal per line; none may occur.' },
    { key: 'detect_priority', label: 'Detect: priority', type: 'number', hint: 'When several definitions match, the highest priority is tried first.' },
    { key: 'mode', label: 'Dataset separation', type: 'select', options: [['repeatedHeader', 'Repeated header'], ['single', 'One dataset per file'], ['blankLines', 'Blank lines']] },
    { key: 'header', label: 'Header text', type: 'text', hint: 'Literal text; spaces are significant. Used in repeated-header mode.' },
    { key: 'header_match', label: 'Header matching', type: 'select', options: [['contains', 'Contains'], ['startsWith', 'Starts with'], ['exact', 'Exact line']] },
    { key: 'label_source', label: 'Dataset label', type: 'select', options: [['afterHeader', 'Text after header'], ['index', 'Dataset number']] },
    { key: 'label_length', label: 'Label length', type: 'number', hint: '0 keeps the full text after the header; otherwise maximum character count.' },
    { key: 'end_marker', label: 'End marker', type: 'text', hint: 'Optional literal text ending a dataset. The marker line is excluded.' },
    { key: 'ignore_first', label: 'Skip first lines', type: 'number', hint: 'Per dataset, after its header; from the beginning in single/blank-line mode.' },
    { key: 'ignore_last', label: 'Skip last lines', type: 'number' },
    { key: 'footer_policy', label: 'Footer policy', type: 'select', options: [['keepNumeric', 'Keep trailing lines if all are valid data'], ['always', 'Always skip the specified lines']] },
    { key: 'separator', label: 'Delimiter', type: 'select', options: [['auto', 'Detect automatically'], ['tab', 'TAB'], ['space', 'Whitespace'], ['comma', 'Comma'], ['semicolon', 'Semicolon']] },
    { key: 'decimal_separator', label: 'Decimal separator', type: 'select', options: [['auto', 'Automatic'], ['.', 'Point'], [',', 'Comma']] },
    { key: 'comment_prefix', label: 'Comment prefix', type: 'text', hint: 'Optional prefix for whole comment lines, e.g. #.' },
    { key: 'missing_values', label: 'Missing values', type: 'text', hint: 'Semicolon-separated markers, e.g. NA;NaN;N/A. Empty fields are always missing.' },
    { key: 'representation', label: 'Impedance representation', type: 'select', options: [['cartesian', 'Real and imaginary'], ['polar', 'Magnitude and phase']] },
    { key: 'column_freq', label: 'Frequency column', type: 'number', hint: 'All column numbers start at 1.' },
    { key: 'column_zr', label: 'Real / magnitude column', type: 'number' },
    { key: 'column_zi', label: 'Imaginary / phase column', type: 'number' },
    { key: 'frequency_unit', label: 'Frequency unit', type: 'select', options: unitOptions(['Hz', 'kHz', 'MHz', 'mHz', 'rad/s']) },
    { key: 'impedance_unit', label: 'Impedance unit', type: 'select', options: unitOptions(Z_UNITS) },
    { key: 'phase_unit', label: 'Phase unit (polar)', type: 'select', options: [['deg', 'Degrees'], ['rad', 'Radians']] },
    { key: 'negate_zi', label: 'Imaginary column contains −Zi', type: 'checkbox', hint: 'Cartesian only. Convert the stored −Zi to Zi.' },
    { key: 'invalid_rows', label: 'Invalid data rows', type: 'select', options: [['skipAndReport', 'Skip and report'], ['error', 'Stop with an error']] }
  ];

  // Detection rules <-> flat dialog fields
  function detectFields(d) {
    var t = d.detect || {}, j = function (a) { return (a || []).join('\n'); };
    return { detect_file_names: j(t.file_names), detect_contains: j(t.contains), detect_matches: j(t.matches),
             detect_excludes: j(t.excludes), detect_priority: t.priority || 0 };
  }
  function detectFromFields(v) {
    var lines = function (s) { return String(s || '').split(/\r?\n/).filter(function (x) { return x !== ''; }); };
    v.detect = { priority: v.detect_priority, file_names: lines(v.detect_file_names).map(function (x) { return x.trim(); }).filter(Boolean),
                 contains: lines(v.detect_contains), matches: lines(v.detect_matches), excludes: lines(v.detect_excludes) };
    Object.keys(v).forEach(function (k) { if (k.indexOf('detect_') === 0) delete v[k]; });
    return v;
  }

  function customDialog() {
    if (!idle()) return;
    var def, chosen = null, request = 0, busy = false;
    try { def = Y.readers.normalizeModern(Y.state.load('customdef')); }
    catch (e) { def = Object.assign({}, Y.readers.modernDefaults, { mode: 'single' }); }      // none stored, or not usable
    def = Object.assign({}, def, detectFields(def));
    var body = document.createElement('div');
    body.innerHTML = '<p class="intro">XML definitions (version 3). Choose one of your own definitions or a preset of the program, load an XML file, or edit the settings below. ' +
      'Keep in My definitions keeps the settings in this browser, under their description: they are in this list from then on, and File, Auto and dropped files use their detection rules.</p>' +
      '<div class="form-grid"><label for="f_preset">Definition</label><div><div class="def-pick"><select id="f_preset"></select>' +
      '<button type="button" id="def-keep" title="Keeps these settings in this browser, under their description">Keep in My definitions</button>' +
      '<button type="button" id="def-remove" title="Removes the definition chosen in the list from My definitions">Remove</button></div><small id="preset-status" role="status"></small></div>' +
      DEF_FIELDS.map(ui.fieldHTML).join('') + '</div>' +
      '<div id="definition-preview" role="status" style="margin-top:1em;white-space:pre-wrap"></div>';
    var select = body.querySelector('#f_preset'), status = body.querySelector('#preset-status'), preview = body.querySelector('#definition-preview');
    var keep = body.querySelector('#def-keep'), remove = body.querySelector('#def-remove'), presets = null, presetsWhy = '';      // presets: the file names, null while they load or when they cannot
    function setBusy(value) { busy = value; body.querySelectorAll('[data-key]').forEach(function (e) { e.disabled = value; }); }
    // what the list has chosen: { kind: 'my' | 'preset' | '', name }
    function picked() { var m = /^(my|preset):([^]*)$/.exec(select.value); return m ? { kind: m[1], name: m[2] } : { kind: '', name: '' }; }
    // the list: manual settings, My definitions as the browser holds them now, the presets. choose: the value to show, when it is still there
    function options(choose) {
      var mine = myDefinitions();
      function group(label, entries) {
        var g = document.createElement('optgroup');
        g.label = label;
        entries.forEach(function (e) { var o = new Option(e[1], e[0]); if (!e[0]) o.disabled = true; g.appendChild(o); });
        select.appendChild(g);
      }
      select.innerHTML = '';
      select.add(new Option('None (manual settings)', ''));
      if (mine.length) group('My definitions, kept by this browser', mine.map(function (d) { return ['my:' + d.description, d.description]; }));
      group('Presets of the program', presets ? presets.map(function (n) { return ['preset:' + n, n]; }) : [['', presetsWhy ? 'Not available' : 'Loading…']]);
      select.value = choose && Array.from(select.options).some(function (o) { return o.value === choose; }) ? choose : '';
      ui.able(remove, picked().kind === 'my' ? '' : 'Choose one of My definitions in the list first.');
      return mine;
    }
    function count(mine) {
      return (mine.length ? plural(mine.length, 'definition') + ' of your own' : 'No definition of your own yet') + (presets ? ' and ' + plural(presets.length, 'preset') + '.' :
        presetsWhy ? '. The presets could not be loaded (' + presetsWhy + '): they need the program served over HTTP(S). Your own definitions, Load definition and manual settings work without.' : '.');
    }
    function showLayout() {
      var kind = body.querySelector('[data-key="reader"]').value;
      DEF_FIELDS.forEach(function (f) {
        var visible = f.key === 'reader' || f.key === 'description' || f.key.indexOf('detect_') === 0 ||
          (f.key === 'data_source' ? kind === 'yappariJS' : f.key.indexOf('group_') === 0 ? kind === 'columnHeaders' : kind === 'table');
        var e = body.querySelector('[data-key="' + f.key + '"]');
        e.parentElement.hidden = !visible;
        body.querySelector('label[for="f_' + f.key + '"]').hidden = !visible;
      });
    }
    function fill(d) {
      d = Object.assign({}, d, detectFields(d));
      DEF_FIELDS.forEach(function (f) {
        var e = body.querySelector('[data-key="' + f.key + '"]');
        var v = d[f.key] == null ? Y.readers.modernDefaults[f.key] : d[f.key];
        // a unit of the definition that is not among those offered
        if (/_unit$/.test(f.key) && !Array.from(e.options).some(function (o) { return o.value === v; })) e.add(new Option(Y.units.parse(v).name, v));
        if (f.type === 'checkbox') e.checked = v || false; else e.value = v;
        e.classList.remove('invalid');
      });
      showLayout(); preview.textContent = '';
    }
    function grab() {
      if (busy) { ui.toast('Wait for the definition to finish loading.', 'info'); return null; }
      var v = ui.collect(body, DEF_FIELDS); if (!v) return null;
      try { return Y.readers.normalizeModern(detectFromFields(Object.assign(v, { format_version: 3 }))); }
      catch (e) { ui.toast(e.message, 'warn'); return null; }
    }
    async function loadIndex() {
      try { presets = await presetNames(); }
      catch (e) { presetsWhy = e.message; }
      var edited = /edited/.test(status.textContent), mine = options(select.value);
      if (!busy && !edited && !picked().kind) status.textContent = count(mine);
    }
    select.addEventListener('change', async function () {
      var id = ++request, c = picked();
      ui.able(remove, c.kind === 'my' ? '' : 'Choose one of My definitions in the list first.');
      if (!c.kind) { setBusy(false); return; }
      if (c.kind === 'my') {                               // as the browser holds it now
        var own = described(myDefinitions(), c.name);
        setBusy(false);
        if (own) { fill(own); status.textContent = c.name + ' loaded from My definitions.'; }
        else { options(''); status.textContent = c.name + ' is not in My definitions any more: another window of the program removed it. Previous settings retained.'; }
        return;
      }
      setBusy(true); status.textContent = 'Loading ' + c.name + '…';
      try {
        var d = await presetDefinition(c.name);
        if (id !== request) return;
        fill(d); status.textContent = c.name + ' loaded.';
      } catch (e) {
        if (id !== request) return;
        options(''); status.textContent = 'Could not load ' + c.name + ': ' + e.message + '. Previous settings retained.';
      } finally { if (id === request) setBusy(false); }
    });
    body.addEventListener('input', function (e) {
      if (e.target.hasAttribute('data-key')) { if (select.value) options(''); status.textContent = 'Manual settings (edited).'; preview.textContent = ''; }
    });
    // Keep in My definitions: the settings as they are, under their description. One of that name with other settings is replaced after a question
    keep.addEventListener('click', ui.guard(async function () {
      var v = grab(), field = body.querySelector('[data-key="description"]');
      if (!v) return;
      var name = String(v.description).trim(), was = described(myDefinitions(), name);
      ui.fieldError(field, name ? '' : 'Give the definition a description: it is its name in My definitions.');
      if (!name) { field.focus(); return; }
      v.description = name;
      if (was && JSON.stringify(was) === JSON.stringify(v)) {      // nothing to keep anew
        options('my:' + name); status.textContent = name + ' is in My definitions.';
        ui.status('“' + name + '” is in My definitions already, with these settings.', 'info');
        return;
      }
      if (was && !(await ui.ask('My definitions has a definition “' + name + '” with other settings. Replace it with the settings of this dialog?', 'Replace', 'Cancel'))) return;
      var list = myDefinitions().filter(function (d) { return d.description !== name; });      // read again: the question was open for a while
      if (list.length >= MINE_MAX) { ui.status('My definitions holds ' + MINE_MAX + ' definitions, the most it can. Remove one that you do not need, then keep this one.', 'warn'); return; }
      if (!storeMine(list.concat([v]))) { ui.status('The browser did not keep the definition: its storage is full or switched off. Use Save definition… to keep it as a file.', 'err'); return; }
      options('my:' + name); status.textContent = name + ' is in My definitions.';
      ui.toast((was ? 'Replaced “' : 'Kept “') + name + '” in My definitions of this browser. ' + (v.detect ? 'File, Auto and dropped files use its detection rules.' :
        'It has no detection rules, so File, Auto does not use it: choose it in this dialog, or give it rules (Detect) and keep it again.') + ' Save definition… makes a file of it, which does not depend on this browser.', 'ok');
    }));
    remove.addEventListener('click', ui.guard(async function () {
      var c = picked();
      if (c.kind !== 'my') return;
      if (!(await ui.ask('Remove “' + c.name + '” from My definitions? The browser keeps no copy of it. Its settings stay in this dialog.', 'Remove', 'Cancel'))) return;
      if (!storeMine(myDefinitions().filter(function (d) { return d.description !== c.name; }))) { ui.status('The browser did not change My definitions: its storage is switched off.', 'err'); return; }
      options(''); status.textContent = 'Manual settings (those of ' + c.name + ').';
      ui.toast('Removed “' + c.name + '” from My definitions. Its settings are still in this dialog: Keep in My definitions puts it back.', 'ok');
    }));
    fill(def);
    body.addEventListener('change', showLayout);
    status.textContent = count(options(''));
    loadIndex();
    return ui.modal({
      title: 'Custom format, xml', body: body, wide: true,
      onOpen: function () { body.closest('dialog').classList.add('custom-format-dialog'); },
      buttons: [
        { label: 'Load definition…', left: true, close: false, onClick: function () {
          ui.pickFiles({ accept: '.xml' }).then(async function (fs) {
            if (!fs.length) return;
            var id = ++request; setBusy(true);
            try {
              var d = Y.readers.parseDefinition(await ui.readText(fs[0]));
              if (id !== request) return;
              fill(d); options(''); status.textContent = fs[0].name + ' loaded.';
            } finally { if (id === request) setBusy(false); }
          }).catch(function (e) { ui.toast('Not a usable definition: ' + e.message, 'err'); });
        } },
        { label: 'Save definition…', left: true, close: false, onClick: function () {
          var v = grab(); if (!v) return;
          var c = picked(), name = c.kind === 'preset' ? c.name : 'custom_' + ((v.description || v.header || v.reader).replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'definition') + '.xml';
          Y.writers.download(name, Y.writers.definitionXML(v), 'application/xml');
          ui.toast('Downloaded ' + name + '. Load it with Load definition…, or drop it on the window together with the data files. To make it a preset of the program, place it in config/definitions/ and add its filename to index.json.', 'ok');
        } },
        { label: 'Preview data…', close: false, onClick: function () {
          var v = grab(); if (!v) return;
          ui.pickFiles({ multiple: false }).then(async function (fs) {
            if (!fs.length) return;
            var text = await ui.readText(fs[0]), got = Y.readers.custom(text, fs[0].name, v);
            preview.textContent = (v.detect ? 'Detection rules: ' + (Y.readers.detects(text, fs[0].name, v) ? 'match' : 'NO match') + ' for ' + fs[0].name + '.\n' : 'No detection rules: File, Auto will not use this definition.\n') + plural(got.length, 'dataset') + ', ' + plural(got.reduce(function (n, d) { return n + d.f.length; }, 0), 'point') + ', ' + plural(got.skipped || 0, 'invalid row') + ' skipped.\n' +
              got.slice(0, 5).map(function (d) { return d.name + ': ' + plural(d.f.length, 'point') + '; first point: f=' + d.f[0] + ' Hz, Zr=' + d.zr[0] + ' ' + d.unit + ', Zi=' + d.zi[0] + ' ' + d.unit; }).concat(unitsRead(got).trim(), got.warnings || []).join('\n');
          }).catch(function (e) { preview.textContent = ui.sentence(e.message); }).then(function () { preview.scrollIntoView({ block: 'nearest' }); });      // it is below the fields
        } },
        { label: 'Cancel', value: null },
        { label: 'Choose data files…', primary: true, onClick: function () { chosen = grab(); return !!chosen; }, value: function () { return chosen; } }
      ]
    }).then(function (v) {
      ++request;
      if (!v) return;
      Y.state.store('customdef', v);
      return ui.pickFiles({ multiple: true }).then(function (fs) { if (fs.length) return readFiles(fs, 'custom', v); });
    });
  }

  // ---------------------------------------------------------------- fitting
  // a fit starts from the circuit typed in the Model tab, also when it was not applied yet (Y.modelEditor)
  function codeTaken() { return !Y.modelEditor || Y.modelEditor.takeTyped(); }
  // after a fit, the way to its values when the side panel shows something else
  function offerValues() {
    if (Y.app && Y.app.side && Y.app.side() !== 'params') ui.offer('Show parameters', 'Show parameters and errors of the fit in the side panel', function () { Y.app.showSide('params', true); });
  }
  // The order and the start values of a series: the dataset shown in Parameters is fitted first, from its own values, then two chains go up and
  // down the list from there, each dataset starting from the result of its neighbour. Only fitted parameters are handed on; those held fixed keep
  // the value of each dataset. A result far from the points, or one that did not converge well, is not handed on: the last good one goes further.
  // A dataset whose own values were nearer to its points than the result, or whose result is not good, is fitted once more from its own
  // values, and the better result stays: a series never replaces a good fit by a worse one.
  // A result that looks like a wrong minimum gets a second try from other start values (Y.fit), that of the first dataset before the chains begin (with Thorough
  // search it is tried so whatever it looks like: its job has again: 'always'), the others on the workers that the chains leave free. Where it finds a better minimum, the neighbours are fitted once more from there, down the list and then up,
  // for as long as they get better too. Without this, a wrong minimum at one end of a series, where the data hardly tell the arcs apart, went on to
  // the other end. What a fit starts from never depends on which worker is ready first, so the same series gives the same results again.
  // jobs: those of the individual fits; take(r, i): keeps a result, a better one can follow; progress(n): n datasets are ready; poor(r, i): is the result r
  // of dataset i, the one kept last, far from its points? Gives next and onResult of Y.pool.fitQueue, and results: the one of each dataset that stays.
  function seriesOf(jobs, start, take, progress, poor) {
    var chains = [{ i: start, job: jobs[start] }], seconds = [], results = new Array(jobs.length), better = [], ready = 0, open = 0, dir = 1, at = 0;
    function jobFrom(i, p, more) { var own = jobs[i]; return Object.assign({}, own, { again: false, p: Float64Array.from(own.p, function (v, j) { return own.fit[j] ? p[j] : v; }) }, more); }
    // from: the result the next one starts from; sure: it is a good one
    function chain(i, dir, from, sure) {
      var to = i + dir;
      if (to >= 0 && to < jobs.length) chains.push({ i: to, dir: dir, from: from, sure: sure, job: jobFrom(to, from) });
    }
    function isGood(r, i) { return r.ok && Y.fit.status(r.msg) === 'ok' && !poor(r, i); }
    function isBetter(r, was) { return r.ok && (!was.ok || r.chi2w < was.chi2w * (1 - 1e-6)); }
    function keep(r, i) { results[i] = r; take(r, i); }
    // the chains go on from the result of a dataset
    function goOn(t) {
      var i = t.i, r = results[i], well = isGood(r, i) && !/^no free/.test(r.msg), from = well ? r.p : !t.from ? r.ok ? r.p : jobs[i].p : t.sure || !r.ok ? t.from : r.p, sure = well || !!t.sure;
      if (i === start) { chain(start, -1, from, sure); chain(start, 1, from, sure); } else chain(i, t.dir, from, sure);
      if (i !== start && Y.fit.suspect(jobs[i], r)) seconds.push({ i: i, second: true, job: jobFrom(i, t.from, { again: true, first: r }) }); else progress(++ready);
    }
    // when all this is done: the next neighbour of a dataset with a better minimum
    function neighbour() {
      for (; dir; dir = dir > 0 ? -1 : 0, at = jobs.length - 1)
        for (; at + dir >= 0 && at + dir < jobs.length; at += dir) if (better[at]) { at += dir; return { i: at, near: true, job: jobFrom(at, results[at - dir].p) }; }
      return null;
    }
    return {
      results: results,
      next: function () { var t = chains.shift() || seconds.shift() || (open ? null : neighbour()); if (!t) return null; open++; return [t]; },
      onResult: function (r, t) {
        var i = t.i, was = results[i];
        open--;
        if (t.second || t.near) {
          if (isBetter(r, was)) { better[i] = true; keep(r, i); } else if (r.again) keep(r, i);      // the same result, with a message that tells of the second try
          if (t.second) progress(++ready);
          return;
        }
        if (!t.own || isBetter(r, was)) keep(r, i);
        if (!t.own && i !== start) {
          var own = Y.fit.run(Object.assign({}, jobs[i], { fit: new Uint8Array(jobs[i].fit.length) }));      // χ² of its own values
          if (!isGood(r, i) || isBetter(own, r)) { chains.unshift(Object.assign({}, t, { own: true, job: Object.assign({}, jobs[i], { again: false }) })); return; }
        }
        goOn(t);
      }
    };
  }

  // series: each dataset starts from the result of its neighbour in the list (seriesOf), instead of all from their own values
  async function fitSelected(series) {
    if (!idle() || !codeTaken() || !haveModel() || !haveSel()) return;
    var list = sel(), names = Y.state.names();
    if (!list.some(function (ds) { return names.some(function (n) { return ds.fit[n]; }); })) {
      ui.toast('Tick "fit" next to at least one parameter.', 'warn'); return;
    }
    series = series === true && list.length > 1;
    // again: a second try from other start values when a result looks like a wrong minimum, or with Thorough search whatever it looks like (Y.fit); in a series
    // that is the fit of the first dataset (seriesOf)
    var b = Y.state.bounds(), cdc = S.model.cdc, start = list.indexOf(Y.state.first()), thorough = Y.state.thoroughNow();
    var jobs = list.map(function (ds) { return Object.assign(Y.state.jobFor(ds, b), { again: thorough ? 'always' : true }); });
    var nSig = jobs.filter(function (j) { return j.sr; }).length, sigmaOn = S.settings.useSigma;      // the setting may change while the fit runs
    warnOutside(series ? [list[start]] : list, function (ds, n) { return ds.fit[n]; });
    var snapId = snapshot((series ? 'series fit of ' : 'fit of ') + plural(list.length, 'dataset'));
    Y.history.takePending();
    var t0 = performance.now(), last = 0, nOk = 0, nMax = 0, nStall = 0, nOther = 0, nBad = 0, nLim = 0, nOpen = 0, nNone = 0, nBetter = 0, results, job = null;
    // a result goes to its dataset
    function take(r, ji) {
      var ds = Y.state.byId(r.id);
      if (S.model.cdc !== cdc || !ds) return;
      var meta = Y.state.jobMeta(jobs[ji]);
      if (jobs[ji].sr) { meta.weight = 'sigma'; meta.sigma = jobs[ji].sigma; }
      if (r.ok && r.p) Y.state.applyResult(ds, r, meta); else ds.stats = { ok: false, msg: r.msg };
      var now = performance.now();
      if (now - last > 300) { last = now; Y.bus.emit('stats'); }
    }
    // and is counted for the message, when all fits have ended
    function count(r) {
      if (S.model.cdc !== cdc || !Y.state.byId(r.id)) return;
      if (!r.ok && list.length > 1) ui.log(Y.state.byId(r.id).name + ': fit failed (' + (r.msg || 'unknown error') + ').', 'err');
      if (!r.ok) nBad++; else if (/iteration limit/.test(r.msg)) nMax++; else if (/^stopped/.test(r.msg)) nStall++;
      else if (r.msg.indexOf(Y.fit.LIMIT_NOTE) >= 0) nLim++;
      else if (r.msg.indexOf(Y.fit.OPEN_NOTE) >= 0) nOpen++;
      else if (/^no free parameters/.test(r.msg)) nNone++;
      else if (Y.fit.status(r.msg) === 'warn') nOther++; else nOk++;
      if (r.again === 'better') nBetter++;
    }
    Y.state.setBusy(true);
    ui.progress(0, jobs.length);
    try {
      var sr = series && seriesOf(jobs, start, take, function (done) { ui.progress(done, jobs.length); }, function (r, i) { return Y.state.poorFit(list[i]); });
      running = job = series ? Y.pool.fitQueue(sr.next, sr.onResult) : Y.pool.fitMany(jobs, take, function (done, total) { ui.progress(done, total); });
      syncButtons();                                     // Stop can stop it now
      var got = await running.promise;
      results = series ? sr.results : got;
      results.filter(Boolean).forEach(count);            // after a Stop some datasets have no result
    } finally {
      running = null;
      Y.state.setBusy(false);
      ui.progress(0, 0);
      Y.bus.emit('stats');
    }
    var n = results.filter(Boolean).length, dt = ((performance.now() - t0) / 1000).toFixed(2), stopped = job.stopped();
    if (list.length === 1 && results[0]) {
      var r = results[0];
      if (r.ok) {
        var far = fitNotes(list), noise = Y.state.noiseText(list[0]);
        ui.toast(far + 'Fit of ' + list[0].name + ': misfit ' + Y.state.misfitText(list[0]) + ' of |Z|' + (noise ? ' (noise of the points ' + noise + ')' : '') + ', χ²red ' + fmt(r.chi2red) + Y.state.chiUnit(list[0]) + ', R² ' + (Number.isFinite(r.r2) ? r.r2.toFixed(6) : '—') + ', ' +
          plural(r.iter, 'iteration') + ', ' + r.msg + (nSig ? ', weights 1/σ² (' + jobs[0].sigma + ')' : '') + '.', far ? 'warn' : Y.fit.status(r.msg), false, snapId);
      } else {
        ui.toast('Fit of ' + list[0].name + ' failed: ' + (r.msg || 'unknown error') + '.', 'err', false, snapId);
      }
    } else {
      var farOf = fitNotes(list.filter(function (ds, i) { return results[i]; }));      // not those that Stop left out
      ui.toast(farOf + (stopped ? 'Stopped. ' : '') + 'Fitted ' + (n - nNone) + ' of ' + plural(list.length, 'dataset') + ' in ' + dt + ' s' + (series ? ', from neighbour to neighbour, beginning at "' + list[start].name + '"' : thorough ? ', with the thorough search' : '') + ': ' + nOk + ' converged' +
        (nLim ? ', ' + nLim + ' converged with a parameter at a limit (the minimum lies outside the limits, or the fit went to a wrong one)' : '') +
        (nOpen ? ', ' + nOpen + ' converged with parameters that the data do not determine (their values mean nothing: hold them fixed, or use a simpler circuit)' : '') +
        (nMax ? ', ' + nMax + ' stopped at the iteration limit' : '') + (nStall ? ', ' + nStall + ' stalled before a minimum' : '') +
        (nOther ? ', ' + nOther + ' ended otherwise (singular system, all fitted parameters at their limits, or parameters without effect on the curve)' : '') +
        (nBad ? ', ' + nBad + ' failed' : '') +
        (nBetter ? '; for ' + nBetter + ' of them other start values than those given led to a better minimum' : '') +
        (sigmaOn ? '; measured σ used for ' + nSig + ' of them' : '') + '.' +
        (stopped && n < list.length ? (list.length - n > 1 ? ' The ' + (list.length - n) + ' not fitted keep their values.' : ' The one not fitted keeps its values.') : '') +
        (nNone ? ' ' + nNone + (nNone > 1 ? ' have' : ' has') + ' no parameter ticked, so only χ² and R² of ' + (nNone > 1 ? 'their' : 'its') + ' values were calculated.' : ''),
        farOf || stopped || nBad || nMax || nStall || nOther || nLim || nOpen || nNone ? 'warn' : 'ok', false, snapId);
    }
    if (n > nBad) offerValues();
  }

  function stop() {
    if (S.busyStop) { S.busyStop(); return; }              // Z-HIT, the KK test, the DRT of many datasets
    if (!running) return;
    if (running.global) {
      if (!running.cancel()) ui.toast('This global fit runs on the main thread (no worker could be made), so it cannot be stopped. Wait for it to finish.', 'warn');
    } else running.cancel();                           // fitSelected reports what was fitted before the stop
  }

  // The global fit with Thorough search (Y.globalFit, other starts). The datasets are first fitted one by one as a series (seriesOf), in the order of the list and
  // beginning at the one shown, with the fit ticks and the points of the global fit. Nothing of these fits is kept but the values that the other global fits
  // start from. Then the global fits run side by side in the workers, as many at once as stay below GLOBAL_BYTES: each one holds the derivatives of all the
  // datasets, 16 bytes for a point and a fitted parameter. The others are candidates, which stop sooner than the fit from the values given: one that takes its
  // place is fitted to the end afterwards. order: the places in job.sets of the datasets in the order of the list; start: the one shown, in it.
  // Gives the result that stays (Y.globalFit.best and ended), or { cancelled: true } after Stop.
  var GLOBAL_BYTES = 1e9;
  // the steps of its progress: the datasets of the series, the global fits, and the fit to the end
  function globalSteps(n) { return n + Y.globalFit.STARTS + 3; }
  async function searchedGlobal(job, order, start) {
    var n = order.length, total = globalSteps(n), stopped = false, part = null;
    var single = order.map(function (k) {
      var s = job.sets[k], one = { id: s.id, cdc: job.cdc, f: s.f, zr: s.zr, zi: s.zi, p: s.p, fit: job.fit, lo: job.lo, hi: job.hi, method: job.method === 'LM' ? 'LM' : 'TRDL',
                                   weight: job.weight, maxIter: job.maxIter, tol: job.tol, again: 'always' };
      if (s.sr) { one.sr = s.sr; one.si = s.si; }
      return one;
    });
    running = { global: true, cancel: function () { stopped = true; if (part) part.cancel(); return true; } };
    syncButtons();
    var sr = seriesOf(single, start, function () {}, function (done) { ui.progress(done, total); }, function (r, i) { return Y.state.poorResult(single[i], r); });
    part = Y.pool.fitQueue(sr.next, sr.onResult);
    await part.promise;
    if (stopped) return { ok: false, cancelled: true };
    var ps = new Array(n);
    order.forEach(function (k, i) { var r = sr.results[i]; ps[k] = r && r.ok && r.p ? r.p : null; });
    var jobs = [job].concat(Y.globalFit.others(job, ps)), nFit = job.fit.reduce(function (a, v) { return a + v; }, 0);
    var bytes = 16 * (nFit + 6) * job.sets.reduce(function (a, s) { return a + s.f.length; }, 0);
    part = Y.pool.fitMany(jobs, null, function (done) { ui.progress(n + done, total); }, { module: 'globalFit', workerCount: Math.max(1, Math.min(Y.pool.size(), Math.floor(GLOBAL_BYTES / bytes))) });
    var got = await part.promise;
    if (stopped) return { ok: false, cancelled: true };
    var first = got[0] || { ok: false, msg: 'the fit gave no result' }, top = Y.globalFit.best(job, first, got.slice(1));
    if (top === first) return first;
    part = Y.pool.fitMany([Y.globalFit.toEnd(job, top)], null, function (done) { ui.progress(total - 1 + done, total); }, { module: 'globalFit' });
    var end = await part.promise;
    if (stopped) return { ok: false, cancelled: true };
    return Y.globalFit.ended(job, first, top, end[0]);
  }

  async function globalFit() {
    if (!idle() || !codeTaken() || !haveModel() || !haveSel(2)) return;
    // the dataset shown in the Parameters panel gives the fit ticks and the start values of the shared parameters
    var first = Y.state.first(), list = [first].concat(sel().filter(function (ds) { return ds !== first; })), names = Y.state.names(), b = Y.state.bounds();
    var fit = Uint8Array.from(names, function (n) { return first.fit[n] ? 1 : 0; });
    var shared = Uint8Array.from(names, function (n) { return S.model.shared[n] ? 1 : 0; });
    if (!fit.some(function (v) { return v; })) { ui.toast('Tick "fit" next to at least one parameter of ' + first.name + '.', 'warn'); return; }
    // the global fit fits the parameters ticked in the first dataset: say so when the others disagree
    var mixed = names.filter(function (n) { return list.some(function (ds) { return !!ds.fit[n] !== !!first.fit[n]; }); });
    if (mixed.length) {
      if (!(await ui.confirm('The fit ticks differ between the selected datasets for ' + mixed.join(', ') + '. The global fit uses the ticks of ' +
        first.name + ' for all of them: ' + mixed.map(function (n) { return n + (first.fit[n] ? ' fitted' : ' held fixed'); }).join(', ') + '.',
        'Continue', false, 'Global fit'))) return;
      if (!idle() || !haveModel() || !haveSel(2)) return;
      first = Y.state.first(); list = [first].concat(sel().filter(function (ds) { return ds !== first; })); names = Y.state.names(); b = Y.state.bounds();
      fit = Uint8Array.from(names, function (n) { return first.fit[n] ? 1 : 0; });
      shared = Uint8Array.from(names, function (n) { return S.model.shared[n] ? 1 : 0; });
      if (!fit.some(function (v) { return v; })) { ui.toast('Tick "fit" next to at least one parameter of ' + first.name + '.', 'warn'); return; }
    }
    var sets = list.map(function (ds) { return Object.assign({ id: ds.id, p: Y.state.vector(ds) }, Y.state.unmasked(ds)); });
    var none = list.filter(function (ds, i) { return !sets[i].f.length; });
    if (none.length) {
      ui.toast('The global fit was not started: ' + listNames(none) + (none.length > 1 ? ' have' : ' has') + ' no unmasked point. Unmask points there (Data menu), or leave ' + (none.length > 1 ? 'them' : 'it') + ' out of the selection.', 'warn');
      return;
    }
    // One χ² for all datasets: measured σ are used only when every dataset has them. With some datasets weighted by
    // 1/σ² and the others by the weight of Settings, terms in different units would be summed.
    var nSig = sets.filter(function (s) { return s.sr; }).length, mixedSigma = nSig > 0 && nSig < sets.length;
    if (mixedSigma) sets.forEach(function (s) { delete s.sr; delete s.si; delete s.sigma; });
    var job = { cdc: S.model.cdc, fit: fit, shared: shared, lo: b.lo, hi: b.hi, weight: S.settings.weight,
                method: S.settings.method === 'LM' ? 'LM' : 'LMB', maxIter: S.settings.maxIter, tol: S.settings.tol,
                sets: sets };
    warnOutside(list, function (ds, n) { return first.fit[n]; });                    // those of the dataset shown, for all
    var thorough = Y.state.thoroughNow(), order = sel().map(function (ds) { return list.indexOf(ds); });
    Y.state.setBusy(true);
    ui.progress(0, thorough ? globalSteps(list.length) : -1);
    ui.toast('Global fit of ' + plural(list.length, 'dataset') + (S.settings.method !== job.method ? ' by ' + Y.fit.methods[job.method] : '') + (thorough ? ', with the thorough search,' : '') + ' running…', 'info');
    var res;
    try {
      if (thorough) res = await searchedGlobal(job, order, order.indexOf(0));
      else {
        running = Y.pool.globalFit(job);
        syncButtons();
        res = await running.promise;
      }
    } finally {
      running = null;
      Y.state.setBusy(false);
      ui.progress(0, 0);
    }
    if (res.cancelled) { ui.toast('Global fit stopped; the parameters are unchanged.', 'info'); return; }
    if (!res.ok) { ui.toast('Global fit failed: ' + ui.sentence(res.msg), 'err'); return; }
    snapshot('global fit');
    var ids = res.sets.map(function (r) { return r.id; }), atLimit = new Uint8Array(names.length), se = new Float64Array(names.length);      // of each parameter over all datasets: at a limit in one of them, its worst error (NaN: none)
    var tried = res.tried ? '; ' + res.tried : '';        // what the thorough search gave: the last part of the message, as in a single fit (Y.fit.parts)
    res.sets.forEach(function (r) {
      var ds = Y.state.byId(r.id);
      if (!ds) return;
      names.forEach(function (n, j) { if (r.atBound[j]) atLimit[j] = 1; else if (!isNaN(se[j]) && !(r.se[j] <= se[j])) se[j] = r.se[j]; });
      r = Object.assign({}, r, { msg: Y.fit.noted(res.msg, names, job.fit, r.se, r.atBound) + tried });
      names.forEach(function (n, j) { ds.fit[n] = !!job.fit[j]; });   // the flags that were fitted, not later edits
      var set = job.sets.filter(function (x) { return x.id === r.id; })[0];
      var meta = Object.assign(Y.state.jobMeta(job), { global: true, globalIds: ids, globalChi2red: res.chi2red });
      if (set && set.sr) { meta.weight = 'sigma'; meta.sigma = set.sigma; }
      Y.state.applyResult(ds, Object.assign({ iter: res.iter, msg: res.msg, ok: true }, r), meta);
    });
    Y.bus.emit('stats'); Y.bus.emit('params', {});
    var notes = fitNotes(list), msg = Y.fit.noted(res.msg, names, job.fit, se, atLimit);
    ui.toast(notes + 'Global fit of ' + plural(list.length, 'dataset') + ': ' + res.nShared + ' shared and ' + res.nLocal + ' local parameters, χ²red ' +
      fmt(res.chi2red) + Y.state.chiUnit(first) + ', ' + plural(res.iter, 'iteration') + ', ' + msg + tried + '. Fit flags of ' + first.name + ' used for all.' +
      (mixedSigma ? ' Measured σ were not used: only ' + nSig + ' of the ' + sets.length + ' datasets have them, so the weight of Settings applied to all.' : ''),
      mixedSigma || notes ? 'warn' : Y.fit.status(msg));
    offerValues();
  }

  function cloneTo(all) {
    if (!idle() || !haveModel() || !haveSel()) return;
    var from = Y.state.first(), others = (all ? S.datasets : sel()).filter(function (ds) { return ds !== from; });
    if (!others.length) { ui.toast('There is no other ' + (all ? '' : 'selected ') + 'dataset to copy the parameters of ' + from.name + ' to.', 'warn'); return; }
    snapshot('clone parameters');
    Y.state.copyParams(from, [from].concat(others));
    ui.toast('Copied the parameters of ' + from.name + ' to ' + plural(others.length, 'other dataset') + '.', 'ok');
  }

  // ---------------------------------------------------------------- points and datasets
  // the points of a dataset inside the view vf (Y.plots.viewFor), as flags with their count
  function flagsInView(ds, vf, withMasked) { return Y.dataops.inView(ds, vf.kind, vf.v, withMasked, vf.resid ? Y.state.calcFor(ds) : null); }
  // the datasets of a scan that have points in it: only these change
  function touched(sc) { return sc.list.filter(function (ds, i) { return sc.flags[i].count > 0; }); }
  // Mask or delete the points in the view of the plot on screen. The rule: every selected dataset counts, also one the
  // plot does not draw (hidden in the legend, or left out by "Datasets drawn at most"); the questions and the message
  // say so when such a dataset has points in the view.
  async function inView(remove) {
    if (!idle() || !haveSel()) return;
    var vf = Y.plots.viewFor(Y.app.tab());                 // the plot on screen, not one left zoomed in another tab
    if (!vf) { ui.toast('Open one of the 2D plots of the Spectra tab, zoom on the points, then run this again.', 'warn'); return; }
    // mask: the unmasked points in view; delete: every point in view, masked or not
    function scan() {
      var list = sel(), total = 0, nMasked = 0, emptied = [], whole = true, drawn = Y.plots.plotted(), unseen = 0, nUnseen = 0;
      // emptied: datasets the action leaves with no unmasked point (every point deleted, or every unmasked one
      // deleted or masked while masked points stay); whole: all of them have every point, masked or not, in the view;
      // unseen: points of nUnseen datasets the plot does not draw
      var flags = list.map(function (ds) {
        var fl = flagsInView(ds, vf, remove), free = 0, freeIn = 0;
        total += fl.count;
        if (fl.count && (drawn.indexOf(ds) < 0 || (vf.hidden && vf.hidden.has(ds.id)))) { unseen += fl.count; nUnseen++; }
        for (var k = 0; k < ds.mask.length; k++) {
          if (!ds.mask[k]) { free++; if (fl[k]) freeIn++; }
          if (fl[k] && ds.mask[k]) nMasked++;
        }
        if (remove ? fl.count && (fl.count === ds.f.length || (free && freeIn === free)) : (fl.count && fl.count === free)) { emptied.push(ds); if (fl.count < ds.f.length) whole = false; }
        return fl;
      });
      return { list: list, flags: flags, total: total, nMasked: nMasked, emptied: emptied, whole: whole,
               rule: unseen ? ' The command acts on every selected dataset, here also on ' + plural(unseen, 'point') + ' of ' + plural(nUnseen, 'dataset') + ' not drawn on the plot.' : '',
               key: list.map(function (ds, i) { return ds.id + ':' + ds.f.length + ':' + flags[i].join(''); }).join('|') };
    }
    var sc = scan();
    if (!sc.total) { ui.toast(inViewWhy(remove), 'warn'); return; }
    if (sc.emptied.length) {
      var all = sc.emptied.length === sc.list.length, whose = all && sc.list.length > 1 ? 'the selected datasets' : listNames(sc.emptied), one = sc.total === 1;
      var msg = remove ? (sc.whole ? 'Every point of ' : 'Every unmasked point of ') + whose + ' is inside the view, so deleting would leave none.' :
        one ? 'The only unmasked point of ' + whose + ' is inside the view.' :
        all ? 'All ' + sc.total + ' unmasked points are inside the view.' : 'Every unmasked point of ' + whose + ' is inside the view.';
      if (!(await ui.confirm(msg + sc.rule + ' Zoom on the points to ' + (remove ? 'delete' : 'mask') + ' first, or continue to ' + (remove ? 'delete ' : 'mask ') + (one ? 'it.' : 'all of them.'), 'Continue', true, remove ? 'Delete points' : 'Mask points'))) return;
      if (!idle()) return;
      var now = scan();
      if (now.key !== sc.key) { ui.toast('The selected datasets changed while the question was open. Nothing was changed; run the command again.', 'warn'); return; }
      sc = now;
    }
    if (remove) {
      if (!(await ui.confirm('Delete ' + (sc.nMasked === sc.total ? plural(sc.total, 'masked point') : plural(sc.total, 'point') + (sc.nMasked ? ' (' + sc.nMasked + ' of them masked)' : '')) + ' from ' + plural(touched(sc).length, 'dataset') + '?' + sc.rule + ' Unlike masked points, deleted points are removed from the dataset (Undo brings them back).', 'Delete points', true, 'Delete points'))) return;
      if (!idle()) return;
      var now2 = scan();
      if (now2.key !== sc.key) { ui.toast('The selected datasets changed while the question was open. Nothing was deleted; run the command again.', 'warn'); return; }
      sc = now2;
      snapshot('delete points');
      sc.list.forEach(function (ds, i) { Y.dataops.removePoints(ds, sc.flags[i]); });
    } else { snapshot('mask'); sc.list.forEach(function (ds, i) { for (var k = 0; k < ds.mask.length; k++) if (sc.flags[i][k]) ds.mask[k] = 1; }); }
    var also = changed(touched(sc), !remove);
    ui.toast((remove ? 'Deleted ' : 'Masked ') + plural(sc.total, 'point') + ' in ' + plural(touched(sc).length, 'dataset') + '.' + sc.rule + also, 'ok');
  }

  // mask>>f1&f2: the unmasked points between two frequencies, whatever the plot shows. The way to mask points without
  // zooming on them with the mouse (the plots can also be zoomed with the keys, see js/ui/plot2d.js).
  async function maskRange(f0, f1) {
    if (!idle() || !haveSel()) return;
    if (!(f0 > 0) || !(f1 > 0)) { ui.toast('mask>>f1&f2 needs two positive frequencies in Hz, for example mask>>1e5&1e6 or mask>>100k&1M; mask alone uses the plot view.', 'err'); return; }
    var lo = Math.min(f0, f1), hi = Math.max(f0, f1), range = Y.plots.fmtF(lo, 4) + ' to ' + Y.plots.fmtF(hi, 4);
    // the points to mask, and the datasets that would have no unmasked point left
    function scan() {
      var list = sel(), total = 0, emptied = [];
      var flags = list.map(function (ds) {
        var fl = new Uint8Array(ds.f.length), n = 0, free = 0;
        for (var k = 0; k < ds.f.length; k++) if (!ds.mask[k]) { free++; if (ds.f[k] >= lo && ds.f[k] <= hi) { fl[k] = 1; n++; } }
        total += n; fl.count = n;
        if (n && n === free) emptied.push(ds);
        return fl;
      });
      return { list: list, flags: flags, total: total, emptied: emptied,
               key: list.map(function (ds, i) { return ds.id + ':' + ds.f.length + ':' + flags[i].join(''); }).join('|') };
    }
    var sc = scan();
    if (!sc.total) { ui.toast(Y.state.noPoints(sc.list) || 'No unmasked point of the selected datasets is in the range from ' + range + '. Give another range.', 'warn'); return; }
    if (sc.emptied.length) {
      var n = sc.emptied.length, all = n === sc.list.length, whose = listNames(sc.emptied), one = sc.total === 1;
      var msg = (one ? 'The only unmasked point of ' + whose + ' is' : all ? 'All ' + sc.total + ' unmasked points are' : 'Every unmasked point of ' + whose + ' is') + ' in the range from ' + range + '.';
      // the analyses use masked points, unless Settings says otherwise
      if (!(await ui.confirm(msg + ' Fits' + (S.settings.analysisMasked ? ' and analyses' : '') + ' of ' + (n === 1 ? 'this dataset' : 'these ' + n + ' datasets') +
                             ' would have no points left. Narrow the range, or continue to mask ' + (one ? 'it.' : 'them all.'), 'Continue', true, 'Mask points'))) return;
      // the datasets, the selection or a fit may have changed while the question was open
      if (!idle()) return;
      var now = scan();
      if (now.key !== sc.key) { ui.toast('The selected datasets changed while the question was open. Nothing was masked; run the command again.', 'warn'); return; }
      sc = now;
    }
    snapshot('mask');
    sc.list.forEach(function (ds, i) { for (var k = 0; k < ds.mask.length; k++) if (sc.flags[i][k]) ds.mask[k] = 1; });
    var also = changed(touched(sc), true);
    ui.toast('Masked ' + plural(sc.total, 'point') + ' from ' + range + ' in ' + plural(touched(sc).length, 'dataset') + '.' + also, 'ok');
  }

  function unmask() {
    if (!idle() || !haveSel()) return;
    var list = sel().filter(function (ds) { return anyMasked([ds]); }), n = 0;
    // nothing masked: no restore point; a dataset without a masked point does not change
    if (!list.length) { ui.toast('No masked points in the selected datasets, so nothing was unmasked.', 'info'); return; }
    snapshot('unmask');
    list.forEach(function (ds) { for (var k = 0; k < ds.mask.length; k++) { n += ds.mask[k]; ds.mask[k] = 0; } });
    var also = changed(list, true);
    ui.toast('Unmasked ' + plural(n, 'point') + ' in ' + plural(list.length, 'dataset') + '.' + also, 'info');
  }

  // No question first: the status bar offers Undo for a few seconds (and Data, Undo or the Log restore it later). When no restore point can be kept (the datasets take more than the
  // memory for them), there is no Undo, so it asks.
  async function deleteDatasets() {
    if (!idle() || !haveSel()) return;
    var ids = Array.from(S.sel), n = ids.length, snap = snapshot('delete datasets');
    if (snap == null) {
      if (!(await ui.confirm('Delete ' + plural(n, 'selected dataset') + '? No restore point can be kept (the datasets take more than 256 MB), so this cannot be undone.', 'Delete', true, 'Delete datasets'))) { Y.history.unchanged(); return; }
      if (!idle()) { Y.history.unchanged(); return; }
      if (S.sel.size !== n || ids.some(function (id) { return !S.sel.has(id); })) { Y.history.unchanged(); ui.toast('The selection changed while the question was open. Nothing was deleted; run the command again.', 'warn'); return; }
    }
    Y.state.removeDatasets(ids);
    ui.toast('Deleted ' + plural(n, 'dataset') + '.', 'info');
    if (snap != null) ui.offerUndo(snap, 'deleting ' + plural(n, 'dataset'));
  }

  // A dialog about the selected datasets. The page stays live while it is open (a file that finishes reading selects its datasets), so the
  // selection must still be the one the dialog was opened for; if not, nothing is done, and that is said. null: cancelled, or refused so.
  var CHANGED = 'The selected datasets changed while the dialog was open, so nothing was done. Run the command again.';
  async function ask() {
    function ids() { return sel().map(function (d) { return d.id; }).join(); }
    var was = ids(), v = await ui.prompt.apply(null, arguments);
    if (v && ids() !== was) { ui.toast(CHANGED, 'warn'); return null; }
    return v;
  }

  // The datasets in memory, selected or not, whose global fit no longer holds after Z of the datasets of list was multiplied by the factors by[i] =
  // [of Zr, of Zi]: the parameters that its datasets share stay the same in all of them only when all were multiplied by the same factors.
  function splitFits(list, by) {
    var factors = new Map(), fits = new Map();             // the factors by the id of the dataset; whether a fit is split, by its globalIds
    S.datasets.forEach(function (d) { factors.set(d.id, [1, 1]); });
    list.forEach(function (d, i) { factors.set(d.id, by[i]); });
    function split(ids) {
      var f = ids.map(function (id) { return factors.get(id); }).filter(Boolean);       // without the datasets deleted since
      return f.some(function (x) { return x.some(function (k, j) { return Math.abs(k / f[0][j] - 1) > 1e-12; }); });
    }
    return S.datasets.filter(function (d) {
      var ids = d.stats && d.stats.globalIds;
      if (!ids) return false;
      if (!fits.has(ids)) fits.set(ids, split(ids));
      return fits.get(ids);
    });
  }

  // The unit of Z, per dataset. Z is in Ω whatever is chosen here: this is the unit in which the numbers of the file count (a file that names none is
  // read as Ω), with the electrode area and the thickness when that is Ω·cm² or Ω·cm, and a correction factor. It can be done any number of times, as
  // ds.read remembers how the values were read. A part in which the datasets differ can stay as it is in each.
  async function correctUnit() {
    if (!idle() || !haveSel()) return;
    function key() { return sel().map(function (d) { return d.id + ' ' + JSON.stringify(d.read); }).join('|'); }
    var list = sel(), was = key(), reads = list.map(function (d) { return (d.read && d.read.unit) || 'Ω'; }).filter(function (u, i, a) { return a.indexOf(u) === i; });
    // what all these datasets have in common, null when they differ
    function common(k, none) { var v = list.map(function (d) { return (d.read && d.read[k]) || none; }); return v.every(function (x) { return x === v[0]; }) ? v[0] : null; }
    function units(needs) { return Z_UNITS.filter(function (n) { return Y.state.geometry(Y.units.parse(n).unit).indexOf(needs) >= 0; }).join(); }
    var k = common('factor', 1), differ = k == null, KEEP = [['keep', 'Keep that of each dataset (they differ)'], ['one', 'The same for all']];
    // the area and the thickness, for the units that need them; when every dataset has its own, first whether it keeps it
    function sizeFields(key, name, label, hint) {
      var v = common(key, ''), own = v == null && list.every(function (d) { return d.read && d.read[key]; }), when = 'unit:' + units(key) + (v || own ? ',keep' : '');
      return (own ? [{ key: 'how' + key, label: name, type: 'select', value: 'keep', options: KEEP, when: when }] : []).concat(
        [{ key: key, label: label, type: 'number', positive: true, value: v, when: when + (own ? '&how' + key + ':one' : ''), hint: hint }]);
    }
    var v = await ui.prompt('Correct unit of Z', [
      { key: 'unit', label: 'Unit of the values read', type: 'select', value: 'keep', options: [['keep', (reads.length > 3 ? reads.slice(0, 3).join(', ') + ' …' : reads.join(', ')) + ' (no change)']].concat(unitOptions(Z_UNITS)),
        hint: 'The unit in which the numbers stand in the file. Change it only when it is wrong or was missing (a file that names no unit is read as Ω).' }].concat(
      sizeFields('A', 'Electrode area', 'Electrode area A /cm²', 'Z in Ω = Z in Ω·cm² / A, or Z in Ω·cm × L / A'), sizeFields('L', 'Thickness', 'Thickness L /cm', 'Sample thickness between the electrodes'),
      differ ? [{ key: 'how', label: 'Correction factor', type: 'select', value: 'keep', options: KEEP }] : [],
      [{ key: 'k', label: differ ? 'Factor k' : 'Correction factor k', type: 'number', positive: true, value: k || 1, when: differ ? 'how:one' : '', hint: 'Z = value in Ω × k. 1: no correction' }]),
      'Apply', 'For the ' + plural(list.length, 'selected dataset') + '. Z is converted to Ω again from the values read, and the parameters follow, so the fit still matches.',
      function (v) { return factorProblem(v, plan(v).by.reduce(function (a, r) { return a.concat(r); }, [])); });
    // what the answer does: as, o for Y.state.correctReadUnit, ds.read of each dataset after it, and by how much its Zr and Zi are multiplied
    function plan(v) {
      var as = v.unit === 'keep' ? null : Y.units.parse(v.unit), o = { A: v.A, L: v.L, factor: v.k }, to = list.map(function (d) { return Y.state.readAs(d, as, o); });
      return { as: as, o: o, to: to, by: list.map(function (d, i) { return Y.state.ratio(d, to[i]); }) };
    }
    if (!v || !idle() || !haveSel()) return;
    if (key() !== was) { ui.toast(CHANGED, 'warn'); return; }
    var p = plan(v);
    function flat(r) { return ['unit', 'A', 'L', 'factor'].map(function (x) { return r && r[x]; }).join('|'); }
    var moved = p.by.some(function (r) { return r[0] !== 1 || r[1] !== 1; });              // some values change
    if (!moved && list.every(function (d, i) { return flat(d.read) === flat(p.to[i]); })) {
      ui.toast('The selected datasets are already read this way, so nothing changed.', 'info'); return;
    }
    snapshot('correcting the unit of Z');
    list.forEach(function (ds) { Y.state.correctReadUnit(ds, p.as, p.o); });
    var apart = splitFits(list, p.by);
    apart.forEach(function (ds) { ds.stats = null; });
    if (moved) Y.plots.reframe();
    Y.bus.emit('data'); Y.bus.emit('params', {}); Y.bus.emit('stats');
    var out = list.filter(function (ds) { return outsideLimits([ds], function () { return true; }); }).length, note = Y.state.unitNote(list[0]);
    ui.toast('Corrected the unit of ' + plural(list.length, 'dataset') + '.' + (list.every(function (d) { return Y.state.unitNote(d) === note; }) ? ' ' + note + '.' : '') +
      (!moved ? ' The values stay the same.' : S.model.prog ? ' The parameters were converted as well.' : '') +
      (apart.length ? ' The global fit results of ' + plural(apart.length, 'dataset') + ' were cleared, as not all datasets of the fit were corrected by the same factor.' : '') +
      (out ? ' Parameters of ' + plural(out, 'dataset') + ' are now outside their limits: adjust the limits in Settings, or a fit with limits starts those parameters from the limit.' : ''), out ? 'warn' : 'ok');
  }

  function simulate() {
    if (!idle() || !haveModel()) return;
    var st = S.settings;
    if (st.simStart === st.simEnd) { ui.toast('The start and the end frequency of the simulation are both ' + Y.plots.fmtF(st.simStart) + ', which gives no spectrum. Change one of them in Settings, Simulation.', 'warn'); return; }
    var f = Y.dataops.logspace(st.simStart, st.simEnd, Math.min(Y.state.LIMITS.points, Math.max(2, st.simPoints | 0))), src = Y.state.first();
    var pv = src ? Y.state.vector(src) : Float64Array.from(S.model.prog.params, function (pp) { return Y.paramDefault(pp.kind, pp.pi).def; });
    var z = Y.circuit.impedance(S.model.prog, f, pv);
    for (var k = 0; k < f.length; k++) {
      if (!(f[k] > 0) || !Number.isFinite(f[k]) || !Number.isFinite(z.re[k]) || !Number.isFinite(z.im[k])) {
        ui.toast('Simulation failed: non-finite impedance or invalid frequency at point ' + (k + 1) + '. Check the parameters and frequency range.', 'err');
        return;
      }
    }
    snapshot('simulate');
    S.simCount++;
    // the parameters that made the spectrum, also when they are the start values: the others would come from its data (Y.dataStarts)
    var from = { p: {}, fit: {} };
    S.model.prog.params.forEach(function (pp, j) { from.p[pp.name] = pv[j]; from.fit[pp.name] = src ? src.fit[pp.name] : Y.paramDefault(pp.kind, pp.pi).fit; });
    Y.state.addDatasets([{ name: 'sim_' + S.simCount, f: f, zr: z.re, zi: z.im,
                           p: from.p, fit: from.fit }]);
    ui.toast('Simulated sim_' + S.simCount + ': ' + f.length + ' points from ' + Y.plots.fmtF(st.simStart) + ' to ' + Y.plots.fmtF(st.simEnd) +
      (src ? ', parameters of ' + src.name : ', default parameters') + '.', 'ok');
  }

  // ---------------------------------------------------------------- data operations
  function applyNoise(pct, target) {
    if (!idle() || !haveSel()) return;
    if (target === 'f' && !(Math.abs(pct) < 100)) { ui.toast('Noise on the frequencies must stay below 100 %, so that they remain positive.', 'warn'); return; }
    if (!(pct !== 0 && isFinite(pct))) { ui.toast('A noise amplitude of 0 changes nothing. Give a percentage, for example rndz>>1.', 'warn'); return; }
    var list = sel();
    snapshot('noise');
    list.forEach(function (ds) { Y.dataops.addNoise(ds, pct, target); });
    var also = changed(list);
    ui.toast('Added noise up to ±' + Math.abs(pct) + (target === 'f' ? ' % of each frequency' : ' % of |Z| to ' + { z: 'Zr and Zi', zr: 'Zr', zi: 'Zi' }[target]) +
      ' of ' + plural(list.length, 'dataset') + '.' + also, 'ok');
  }
  async function noise() {
    if (!haveSel()) return;
    var v = await ask('Add random noise', [
      { key: 'pct', label: 'Amplitude, %', type: 'number', value: 1, hint: '% of |Z| for Zr and Zi; % of the frequency itself for the frequencies' },
      { key: 'target', label: 'Applied to', type: 'select', value: 'z', options: [['z', 'Zr and Zi'], ['zr', 'Zr only'], ['zi', 'Zi only'], ['f', 'Frequency (tests)']] }
    ], 'Add noise', 'Uniform noise, changes the selected datasets in place. The measured standard deviations of Z, where a dataset has them, grow by those of the noise.');
    if (v) applyNoise(v.pct, v.target);
  }
  function negateZi() {
    if (!idle() || !haveSel()) return;
    var list = sel();
    snapshot('negate Zi');
    list.forEach(Y.dataops.negateZi);
    var also = changed(list);
    ui.toast('Changed the sign of Zi in ' + plural(list.length, 'dataset') + '.' + also, 'ok');
  }
  // fn(points, dataset) makes the values of a new dataset; note(), when given, tells what must be said about the datasets made ('' for nothing): a warning
  function derive(prefix, fn, label, note) {
    if (!idle() || !haveSel()) return;
    var out = [], left = [], why = '';                       // left: datasets for which it cannot be done; the others are made
    sel().forEach(function (ds) {
      var r;
      try { r = fn(Y.state.analysisData(ds), ds); } catch (e) { left.push(ds); why = why || e.message; return; }
      out.push({ name: prefix + ds.name, f: r.f, zr: r.zr, zi: r.zi, p: Object.assign({}, ds.p), fit: Object.assign({}, ds.fit), read: ds.read });
    });
    var no = left.length ? 'Not made for ' + listNames(left) + (left.length > 3 ? ' (' + plural(left.length, 'dataset') + ')' : '') + ': ' + ui.sentence(why).replace(/^S/, 's') : '';
    if (!out.length) { ui.toast(label + '. ' + no, 'err'); return; }
    snapshot(label);
    Y.state.addDatasets(out, { selectAll: true });
    var more = note ? note() : '';
    ui.toast(label + ': ' + plural(out.length, 'new dataset') + ' named ' + prefix + '….' + (more ? ' ' + more : '') + (no ? ' ' + no : ''), no || more ? 'warn' : 'ok');
  }
  // a spline gets 3 to LIMITS.points frequencies; smoothing 1 to 1000 points on each side and a degree from 0 to 10
  // (larger values only cost time: a window wider than the data is narrowed to it)
  function splineN(n) {
    var m = Math.round(n), L = Y.state.LIMITS.points;
    if (!(m >= 3 && m <= L)) { ui.toast('Spline: enter a whole number of frequencies from 3 to ' + L + '.', 'warn'); return; }
    derive('sp_', function (ds) { return Y.dataops.spline(ds, m); }, 'Spline on ' + m + ' log-spaced frequencies');
  }
  // Smoothing that takes away noise alone moves the points by less than their own noise (Y.dataops.noise). When they moved by more than BENT times that noise, and by
  // more than SMALL, it is the curve that was moved: the window is too wide for these data, and the message says so. On 3060 simulated spectra (3 to 20 points per
  // decade, noise of 0 to 3 %, windows of 0.2 to 4 decades) this told 1736 of the 1840 in which smoothing left the points farther from the true curve than they were (in
  // the other 104 by little), with 2 false alarms. The defaults (SIDE, DEGREE) brought the points nearer to the true curve for 7 to 20 points per decade at every noise
  // (their distance: 0.7 times); 5 points on each side, the default before, did so only with 20 points per decade, or with 10 and a noise of 1 % or more.
  var BENT = 1.5, SMALL = 1e-3, SIDE = 2, DEGREE = 2;
  function smoothN(side, deg) {
    var sd = Math.round(side), dg = Math.round(deg), bent = [], most = 0;
    if (!(sd >= 1 && sd <= 1000 && dg >= 0 && dg <= 10)) { ui.toast('Smoothing: 1 to 1000 points on each side, and a polynomial degree from 0 to 10.', 'warn'); return; }
    derive('sm_', function (points, ds) {
      var r = Y.dataops.smooth(points, sd, dg), noise = Y.dataops.noise(points.f, points.zr, points.zi);
      if (r.shift > BENT * noise && r.shift > SMALL) { bent.push({ ds: ds, noise: noise }); most = Math.max(most, r.shift); }
      return r;
    }, 'Savitzky–Golay smoothing', function () {
      if (!bent.length) return '';
      var pct = function (v) { return +(100 * v).toPrecision(2) + ' %'; }, one = bent.length === 1;
      return (one ? 'The smoothed curve of ' + bent[0].ds.name + ' lies ' + pct(most) + ' (rms) from its points, whose noise is about ' + pct(bent[0].noise)
        : 'The smoothed curves of ' + listNames(bent.map(function (b) { return b.ds; })) + (bent.length > 3 ? ' (' + plural(bent.length, 'dataset') + ')' : '') + ' lie up to ' + pct(most) +
          ' (rms) from their points, more than ' + BENT + ' times the noise of these') +
        ': the window is too wide for these data and flattens the curve' + (one ? '' : 's') + '. Take fewer points on each side, or a higher degree.';
    });
  }
  // the points per decade of the selected datasets, for the smoothing dialog: 'about 10', 'about 5 to 10'; '' when none spans a range of frequencies
  function density() {
    var least = Infinity, most = 0;
    sel().forEach(function (ds) {
      var f = Y.state.analysisData(ds).f, lo = Infinity, hi = 0, n = 0;
      for (var k = 0; k < f.length; k++) if (f[k] > 0 && f[k] < Infinity) { n++; lo = Math.min(lo, f[k]); hi = Math.max(hi, f[k]); }
      if (!(n > 1 && hi > lo)) return;
      var per = +((n - 1) / Math.log10(hi / lo)).toPrecision(2);
      least = Math.min(least, per); most = Math.max(most, per);
    });
    return most ? 'about ' + least + (most > least ? ' to ' + most : '') : '';
  }
  async function spline() {
    if (!haveSel()) return;
    var v = await ask('Spline to a log frequency grid', [{ key: 'n', label: 'Number of frequencies', type: 'number', value: 128 }], 'Create datasets',
      'Cubic spline of Zr and Zi versus log f. Avoid it on noisy data, and do not add many more points than measured.');
    if (v) splineN(v.n);
  }
  async function smooth() {
    if (!haveSel()) return;
    var per = density(), v = await ask('Smooth (Savitzky–Golay)', [
      { key: 'side', label: 'Points on each side', type: 'number', value: SIDE },
      { key: 'deg', label: 'Polynomial degree', type: 'number', value: DEGREE }], 'Create datasets', 'A polynomial in ln f through each point and its neighbours, so the frequencies can be unevenly spaced. ' +
      'With p points per decade' + (per ? ' (the selected data have ' + per + ')' : '') + ', s points on each side span 2s/p decades. A window much wider than half a decade flattens the arcs, and pays ' +
      'only for noisy data. A message tells when the points were moved by more than their noise.');
    if (v) smoothN(v.side, v.deg);
  }
  function average() {
    if (!idle() || !haveSel(2)) return;
    var list = sel(), read = JSON.stringify(list[0].read);
    try {
      // the average keeps the record of how its values were read only when it is the same for all
      var alike = list.every(function (d) { return JSON.stringify(d.read) === read; });
      var r = Y.dataops.average(list, S.settings.analysisMasked);
      snapshot('average');
      Y.state.addDatasets([{ name: 'average', f: r.f, zr: r.zr, zi: r.zi, mask: r.mask, sr: r.sr, si: r.si, p: Object.assign({}, list[0].p), fit: Object.assign({}, list[0].fit), read: alike ? list[0].read : null }]);
      ui.toast('Averaged ' + plural(list.length, 'dataset') + ' into "average"' + (r.sr ? ', with the standard deviations of the mean, from their scatter (its error bars). ' + (S.settings.useSigma ?
        'Fits use them as weights (Settings tab).' : 'To weight fits by them, tick "Use measured standard deviations as weights" in the Settings tab.') : '.'), 'ok');
    } catch (e) { ui.toast(ui.sentence(e.message), 'err'); }
  }

  // ---------------------------------------------------------------- saving
  function savePNG() { return Y.plots.exportPNG(Y.app.tab()); }          // the plot on screen, like the button Save PNG above it
  function saveParams() {
    if (!haveModel() || !haveSel()) return;
    var units = {};
    Y.state.names().forEach(function (n) { units[n] = Y.state.baseUnit(n); });
    var txt = Y.writers.paramsText(sel(), Y.state.names(), Object.assign({ cdc: S.model.cdc, units: units, dec: Y.writers.decimalMark(S.settings.decimal) }, Y.state.fitSummary(sel())));
    Y.writers.download('yappari_parameters_' + Y.writers.fileStamp() + '.txt', txt);
    ui.toast('Saved the parameters of ' + plural(S.sel.size, 'dataset') + ', with their units (Z in Ω).', 'ok');
  }
  async function saveData() {
    if (!haveSel()) return;
    var hasDrt = sel().some(function (d) { return !!d.drt; });
    var v = await ask('Save data', [
      { key: 'exp', label: 'Measured Zr, Zi', type: 'checkbox', value: true },
      { key: 'calc', label: 'Model Zr, Zi', type: 'checkbox', value: !!S.model.prog },
      { key: 'contrib', label: 'Contributions', type: 'checkbox', value: false,
        hint: 'Zr, Zi of each part in series of the circuit (partK_ columns); negligible values written as 0.' },
      { key: 'drt', label: 'DRT', type: 'checkbox', value: hasDrt,
        hint: 'Appends the DRT distribution and spectrum (#drt block) with the current DRT settings.' },
      { key: 'sep', label: 'Separator', type: 'select', value: S.settings.sep === 'auto' ? 'tab' : S.settings.sep,
        options: [['tab', 'TAB'], ['semicolon', 'Semicolon'], ['comma', 'Comma'], ['space', 'Space']] },
      { key: 'decimal', label: 'Decimal mark', type: 'select', value: S.settings.decimal,
        options: [['local', 'Local (' + (Y.writers.decimalMark('local') === ',' ? 'comma' : 'point') + ')'], ['point', 'Point'], ['comma', 'Comma']],
        hint: 'Excel reads numbers written with the decimal mark of your computer. A comma separator always gets points.' }
    ], 'Save', 'One block per dataset, with Z in Ω. File, Auto reads the file back.');
    if (!v) return;
    if (!v.exp && !(v.calc && S.model.prog)) { ui.toast('Nothing to save: tick the measured or the model values (a model needs a circuit).', 'warn'); return; }
    if (v.contrib && !S.model.prog) { ui.toast('Contributions need a circuit; saved without them.', 'warn'); v.contrib = false; }
    var list = sel();
    if (!list.length) return;
    if (v.drt && S.busy) { ui.toast(Y.state.busyText().replace(/ Wait for .*$/, '') + ' The data are saved without the DRT; save again once it has finished to include it.', 'warn'); v.drt = false; }
    var drtCount = 0, drtBad = 0, drts = new Map();        // the results by dataset: those kept with the datasets may be computed again with another λ meanwhile
    if (v.drt) {
      var made = await Y.drtTab.computeAll(list);
      if (made.error || made.stopped) { ui.toast('The data were not saved: ' + (made.error ? ui.sentence(made.error.message || String(made.error)) : 'you stopped the DRT. Save again without the DRT, or wait for it.'), made.error ? 'err' : 'warn'); return; }
      drtCount = made.items.length; drtBad = made.bad;
      made.items.forEach(function (it) { drts.set(it.id, it.r); });
    }
    var dec = Y.writers.decimalMark(v.decimal, v.sep);
    if (dec !== Y.writers.decimalMark(v.decimal)) ui.log('Saved with decimal points: decimal commas cannot be used with the comma separator. Choose TAB or Semicolon to have commas.', 'warn');
    try {
      var txt = Y.writers.dataText(list, { dec: dec, sep: v.sep, exp: v.exp, calc: v.calc && !!S.model.prog, contrib: v.contrib, drt: v.drt, drtOf: function (ds) { return drts.get(ds.id); } },
        function (ds) { return Y.state.calcFor(ds); }, function (ds) { return Y.state.partsFor(ds); });
      Y.writers.download('yappari_data_' + Y.writers.fileStamp() + '.txt', txt);
    } catch (e) {                                          // a RangeError: longer than the longest text of the browser
      ui.toast('The data were not saved: ' + (e instanceof RangeError ? 'the text is longer than 512 MB, the longest that Chrome and Edge can hold. Save fewer datasets or columns at a time.' : ui.sentence(e.message)), 'err');
      return;
    }
    ui.toast('Saved the data of ' + plural(list.length, 'dataset') + ', Z in Ω' + (v.contrib ? ', with contributions' : '') +
      (drtCount ? ', with DRT' + (drtBad ? ' (' + drtBad + ' skipped, see Log)' : '') : (v.drt && drtBad ? ' (DRT failed, see Log)' : '')) + '.', drtBad ? 'warn' : 'ok');
  }
  function saveProject() {
    if (!need(S.datasets.length || S.model.prog, 'Nothing to save yet.')) return;
    var lines = ui.logEntries(), txt;
    try { txt = Y.writers.projectJSON(S, { log: lines, fitMode: S.fitMode }); }
    catch (e) { ui.toast('The project was not saved: ' + ui.sentence(e.message), 'err'); return; }
    Y.writers.download('yappari_project_' + Y.writers.fileStamp() + '.json', txt, 'application/json');
    Y.bus.emit('saved');
    ui.toast('Saved the project (' + (txt.length < 1e6 ? Math.ceil(txt.length / 1024) + ' kB' : (txt.length / 1048576).toFixed(1) + ' MB') + '): circuit, settings, ' + plural(S.datasets.length, 'dataset') + ' and the Log (' + plural(lines.length, 'line') + ').', 'ok');
  }
  function report() { if (haveModel() && haveSel()) Y.report.open(sel()); }

  // ---------------------------------------------------------------- demo data
  // 24 simulated spectra of an anode-supported solid oxide fuel cell from 650 to 880 °C, with the circuit that made
  // them and its values in each dataset. The circuit is of the kind the Karlsruhe group of E. Ivers-Tiffée uses for
  // such cells (Leonide, Sonn, Weber, Ivers-Tiffée, J. Electrochem. Soc. 155 (2008) B36): ohmic R0; two R‖Q of the
  // anode (P3A near 20 kHz, P2A near 2.5 kHz at 800 °C); a Gerischer element of the cathode (P2C near 150 Hz); a finite
  // Warburg for gas diffusion in the anode substrate (P1A near 4 Hz). The values are typical ones chosen for the demo,
  // not taken from the paper; the lead inductance is left out so that the DRT sees no inductive points. The
  // resistances follow Arrhenius laws (activation energies in eV, reference 800 °C); the CPE Q stay fixed, so the
  // arcs move in frequency with temperature, as in a measurement. Noise: 0.3 % of |Z|.
  var DEMO_CDC = 'R(RQ)(RQ)GWs';
  function demoValues(tc) {
    var T = tc + 273.15, act = function (ea) { return Math.exp(ea / 8.617e-5 * (1 / T - 1 / 1073.15)); };
    function rq(R, f, n, ea) { return [R * act(ea), Math.pow(1 / (2 * Math.PI * f), n) / R, n]; }   // Q from τ = (RQ)^(1/n)
    var B = Math.sqrt(2.5 / (2 * Math.PI * 4)), Rd = 0.022 * act(-0.1);                          // Ws: peak near 2.5/B² rad/s
    return [0.06 * act(0.75)].concat(rq(0.012, 2e4, 0.95, 1.0), rq(0.035, 2.5e3, 0.85, 1.0),
      [0.045 * act(1.3), act(0.9) / (2 * Math.PI * 150), Rd / B, B]);
  }
  async function demo() {
    if (!idle()) return;
    var tree = Y.circuit.parse(DEMO_CDC), prog = Y.circuit.compile(tree), f = Y.dataops.logspace(1e6, 0.1, 71), raws = [];
    if (S.model.prog && S.datasets.length && S.model.cdc !== prog.cdc) {   // datasets of one's own: say what changes
      var ok = await ui.confirm('The demo uses its own circuit, ' + prog.cdc + ', which replaces ' + S.model.cdc +
        ' for all datasets. Undo brings the current circuit back.', 'Load the demo', false, 'Load the demo');
      if (!ok || !idle()) return;                       // the page stayed live during the question
    }
    for (var i = 0; i < 24; i++) {
      var tc = 650 + 10 * i, v = demoValues(tc), z = Y.circuit.impedance(prog, f, Float64Array.from(v)), p = {}, fit = {};
      prog.params.forEach(function (pp, j) { p[pp.name] = v[j]; fit[pp.name] = Y.paramDefault(pp.kind, pp.pi).fit; });   // ticks as for a new element
      var d = { name: 'sofc_' + tc + 'C', f: f, zr: z.re, zi: z.im, p: p, fit: fit };
      Y.dataops.addNoise(d, 0.3, 'z');
      raws.push(d);
    }
    snapshot('demo spectra');                           // before the circuit is set: undo removes it again
    if (S.model.cdc !== prog.cdc) Y.state.setModel(tree);
    Y.state.addDatasets(raws);                          // at the top of the list, 650 °C first and selected
    ui.toast('Added 24 simulated spectra of an anode-supported SOFC from 650 to 880 °C, with the circuit ' + prog.cdc +
      ' and the values that made them. Fit them to see how well the values come back. The DRT tab shows the processes as peaks (at 650 °C, the one selected now, the small ones lie under the large one: compare with 800 °C).', 'ok');
  }

  // ---------------------------------------------------------------- history (js/history.js)
  // A restore point is taken before every command or action that changes datasets: "undo" goes back one step,
  // and the Log has a "Restore" button on the line of each action still kept in memory.
  function snapshot(label, opts) { return Y.history.take(label, opts); }
  function undo() { if (idle()) Y.history.undo(); }
  function redo() { if (idle()) Y.history.redo(); }

  // ---------------------------------------------------------------- frequency labels, DRT, Z-HIT, Kramers–Kronig test
  function parseFreq(t) {
    // the prefix is case-sensitive (m milli, M mega; U is not a prefix), the unit Hz is not; micro is u, the micro
    // sign µ (U+00B5) or the Greek mu μ (U+03BC), as in the file readers
    var m = /^\s*([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)\s*([kKMmuµμ]?)\s*(?:[hH][zZ])?\s*$/.exec(String(t).replace(',', '.'));
    if (!m) return NaN;
    return Number(m[1]) * ({ k: 1e3, K: 1e3, M: 1e6, m: 1e-3, u: 1e-6, 'µ': 1e-6, 'μ': 1e-6 }[m[2]] || 1);
  }
  function addLabels(fv) {
    if (!idle() || !haveSel()) return;
    if (!(fv > 0)) { ui.toast('Not a frequency. Examples: 1000, 1k, 2.5M, 10m.', 'warn'); return; }
    var add = [], had = 0, n;                                // [dataset, frequency]; had: datasets whose nearest point has its label already
    sel().forEach(function (ds) {
      var k = Y.plots.nearestPoint(ds, fv);
      if (k < 0) return;
      if ((ds.notes || []).some(function (v) { return Math.abs(v / ds.f[k] - 1) < 1e-9; })) had++; else add.push([ds, ds.f[k]]);
    });
    n = add.length;
    if (!n && !had) { ui.toast('The selected datasets have no point to label.', 'warn'); return; }
    if ((n || had) && !S.settings.showLabels) Y.state.setSetting('showLabels', true);   // the labels are meant to be seen
    if (!n) { ui.toast('The point nearest to ' + Y.plots.fmtF(fv, 4) + ' already has its label' + (had > 1 ? ' in the ' + had + ' selected datasets.' : '.'), 'info'); return; }
    snapshot('labels');
    add.forEach(function (a) { a[0].notes = (a[0].notes || []).concat([a[1]]); });
    Y.plots.refresh(false);
    Y.bus.emit('labels');
    ui.toast('Labelled the point nearest to ' + Y.plots.fmtF(fv, 4) + ' in ' + plural(n, 'dataset') + '.', 'ok');
  }
  async function labelDialog() {
    if (!idle() || !haveSel()) return;
    var v = await ask('Label a frequency on the Nyquist plot', [{ key: 'f', label: 'Frequency /Hz', type: 'text', value: '1k',
      hint: 'The nearest measured point of each selected dataset gets a label. 1k = 1000, 2.5M = 2.5e6, 10m = 0.01.' }], 'Add labels');
    if (v) addLabels(parseFreq(v.f));
  }
  function clearLabels() {
    if (!idle() || !haveSel()) return;
    if (!anyLabels(sel())) { ui.toast('The selected datasets have no frequency labels to clear.', 'info'); return; }
    snapshot('clear labels');
    sel().forEach(function (ds) { ds.notes = []; });
    Y.plots.refresh(false);
    Y.bus.emit('labels');
    ui.toast('Labels removed from the selected datasets.', 'info');
  }
  function showTab(t) { Y.app.showTab(t); }
  function drtSelected() { if (haveSel()) showTab('drt'); }
  function drtSave() { if (haveSel()) Y.drtTab.saveSelected(); }
  // Z-HIT of the selected datasets, computed in slices with the progress bar and Stop (Y.ui.slices), as the Kramers–Kronig test
  function zhitSelected() {
    if (!idle() || !haveSel()) return;
    var src = sel(), out = [], lines = [], warnings = [], failed = 0;
    function one(ds) {
      try {
        var r = Y.drt.zhit(Y.state.analysisData(ds));
        var idx = [];
        for (var k = 0; k < r.f.length; k++) if (isFinite(r.dev[k])) idx.push(k);
        out.push({ name: 'zh_' + ds.name,
          f: Float64Array.from(idx, function (j) { return r.f[j]; }),
          zr: Float64Array.from(idx, function (j) { return r.zr[j]; }),
          zi: Float64Array.from(idx, function (j) { return r.zi[j]; }),
          p: Object.assign({}, ds.p), fit: Object.assign({}, ds.fit), read: ds.read });
        function most(x, where) { return x ? ', at most ' + (100 * x.dev).toFixed(1) + ' % at ' + Y.plots.fmtF(x.f, 3) + where : ''; }
        lines.push(ds.name + ': ' + (100 * r.rms).toFixed(2) + ' % rms' + most(r.inner, '') + most(r.ends, r.inner ? ' in the first and last decade' : ' (all points lie within a decade of an end)') +
          ', ' + r.checked + ' of ' + r.f.length + ' distinct-frequency points checked' +
          (r.gap ? ', gaps split the data into ' + r.ranges + ' independently normalized ranges' : ''));
        r.skippedRanges.forEach(function (sg) {
          warnings.push(ds.name + ': NOT checked, ' + plural(sg.n, 'point') + ' from ' + Y.plots.fmtF(sg.f0, 3) + ' to ' + Y.plots.fmtF(sg.f1, 3) +
            ' (' + sg.reason + '); omitted from zh_ output.');
        });
        (r.shortRanges || []).forEach(function (sg) {
          warnings.push(ds.name + ': the range from ' + Y.plots.fmtF(sg.f0, 3) + ' to ' + Y.plots.fmtF(sg.f1, 3) + ' spans only ' +
            sg.decades.toFixed(1) + ' decades, so most of its points are near an end, where the reconstruction is approximate: ' +
            'deviations of a few % there can come from the method rather than from the data.');
        });
      } catch (e) { failed++; ui.toast(ds.name + ': ' + ui.sentence(e.message), 'err'); }
    }
    function finish(err, stopped) {
      if (err) { ui.toast('Z-HIT stopped: ' + ui.sentence((err && err.message) || String(err)) + ' No dataset was added.', 'err'); return; }
      if (stopped) { ui.toast('Z-HIT stopped. No dataset was added.', 'warn'); return; }
      if (!out.length) return;
      snapshot('Z-HIT');
      var made = Y.state.addDatasets(out, { select: false });
      Y.state.selectIds(made.map(function (d) { return d.id; }).concat(src.map(function (d) { return d.id; })));
      lines.forEach(function (l) { ui.log('Z-HIT ' + l, 'info'); });
      warnings.forEach(function (l) { ui.log('Z-HIT ' + l, 'warn'); });
      ui.toast('Z-HIT, measured |Z| against |Z| rebuilt from the phase. ' + lines.slice(0, 2).join('; ') + (lines.length > 2 ? ' …' : '') +
        '. New datasets zh_… contain only checked points and are selected with the originals.' +
        (warnings.length ? ' ' + plural(warnings.length, 'note') + ' on unchecked or short ranges; see Log.' : '') +
        (failed ? ' ' + plural(failed, 'dataset') + ' failed; see Log.' : '') +
        ' Within a decade of the ends the method itself is less exact. Deviations can also reflect noise or sharp resonances; this is not a pass/fail test.', warnings.length || failed ? 'warn' : 'info');
    }
    ui.slices('Z-HIT', src, one, finish);
  }

  // Kramers–Kronig test (Lin-KK, js/core/kk.js). New datasets kk_… hold the fit that obeys the Kramers–Kronig relations,
  // at the distinct measured frequencies. o.M fixes the number of RC elements (kk>>M); otherwise M is where more elements
  // stop improving the fit.
  function kkSelected(o) {
    if (!idle() || !haveSel()) return;
    o = o || {};
    var src = sel(), out = [], lines = [], notes = [], failed = 0;
    function finish(err, stopped) {
      if (err) { ui.toast('Kramers–Kronig test stopped: ' + ui.sentence((err && err.message) || String(err)) + ' No dataset was added.', 'err'); return; }
      if (stopped) { ui.toast('Kramers–Kronig test stopped. No dataset was added.', 'warn'); return; }
      if (!out.length) return;
      snapshot('Kramers–Kronig test');
      var made = Y.state.addDatasets(out, { select: false });
      Y.state.selectIds(made.map(function (d) { return d.id; }).concat(src.map(function (d) { return d.id; })));
      lines.forEach(function (l) { ui.log('KK ' + l, 'info'); });
      notes.forEach(function (l) { ui.log('KK ' + l, 'warn'); });
      ui.toast('Kramers–Kronig test (Lin-KK), measured Z against a fit that obeys the Kramers–Kronig relations. ' + lines.slice(0, 2).join('; ') +
        (lines.length > 2 ? ' …' : '') + '. New datasets kk_… hold that fit and are selected with the originals.' +
        (notes.length ? ' ' + plural(notes.length, 'dataset') + ' with too few points for a clear result, see Log.' : '') +
        (failed ? ' ' + plural(failed, 'dataset') + ' failed, see Log.' : '') +
        ' Residuals above the noise, or with a trend, point to drift, non-linearity or artefacts; this is not a pass/fail test.', failed || notes.length ? 'warn' : 'info');
    }
    ui.slices('the Kramers–Kronig test', src, function (ds) {
      try {
        var r = Y.kk.run(Y.state.analysisData(ds), o);
        out.push({ name: 'kk_' + ds.name, f: r.f, zr: r.zr, zi: r.zi, p: Object.assign({}, ds.p), fit: Object.assign({}, ds.fit), read: ds.read });
        lines.push(ds.name + ': ' + plural(r.M, 'RC element') + (r.auto ? '' : ' (fixed)') + ', residuals Zr ' +
          (100 * r.rmsRe).toFixed(2) + ' %, Zi ' + (100 * r.rmsIm).toFixed(2) + ' % rms, at most ' + (100 * r.max).toFixed(1) + ' % of |Z| at ' +
          Y.plots.fmtF(r.fmax, 3) + ', ' + r.n + ' distinct-frequency points');
        if (r.perDecade < 2.95) notes.push(ds.name + ': ' + r.perDecade.toFixed(1) + ' points per decade are too few for this test. With fewer than 3, good data leave residuals of 1 % to more than 10 %, from the test itself.');
        else if (r.capped && r.rms > 0.01) notes.push(ds.name + ': the test used the most RC elements that it can (' + r.M + ') and residuals remain. With more points per decade they may be smaller.');
      } catch (e) { failed++; ui.toast(ds.name + ': ' + ui.sentence(e.message), 'err'); }
    }, finish);
  }

  // ---------------------------------------------------------------- availability
  // why(id): why a command cannot run now, '' when it can. Menus grey such items out and the buttons that run the same
  // commands are disabled, with the reason as tooltip. The commands keep their own checks for the command line and keys.
  var NO_DATA = 'No data loaded yet. Use File, or drop files on the window.', NO_SEL = 'Select one or more datasets first.',
      NO_MODEL = 'No circuit yet. Build one in the Model tab.';
  function busyWhy() { return Y.state.busyText(); }
  function noSel() { return !S.datasets.length ? NO_DATA : !S.sel.size ? NO_SEL : ''; }
  function idleSel() { return S.busy ? busyWhy() : noSel(); }
  function withModel() { return noSel() || (S.model.prog ? '' : NO_MODEL); }
  function anyMasked(list) { return list.some(function (ds) { for (var k = 0; k < ds.mask.length; k++) if (ds.mask[k]) return true; return false; }); }
  function anyLabels(list) { return list.some(function (ds) { return !!(ds.notes && ds.notes.length); }); }
  function anyInView(list, vf, withMasked) { return list.some(function (ds) { return flagsInView(ds, vf, withMasked).count > 0; }); }
  function inViewWhy(withMasked) {
    var r = idleSel();
    if (r) return r;
    var vf = Y.plots.viewFor(Y.app.tab());
    if (!vf) return 'Open one of the 2D plots of the Spectra tab first.';
    return anyInView(sel(), vf, withMasked) ? '' : Y.state.noPoints(sel(), withMasked) ||
      (withMasked ? 'No point' : 'No unmasked point') + ' of the selected datasets is in the current view. Zoom or pan to the points first.';
  }
  function fitWhy() {
    if (S.busy) return busyWhy();
    // a code typed in the Model tab and not applied yet: the fit applies it first, and says when it cannot be used
    var typed = !!(Y.modelEditor && Y.modelEditor.typed && Y.modelEditor.typed()), r = typed ? noSel() : withModel();
    if (r) return r;
    // the mode Global is in force only with two selected datasets or more (js/app.js): with fewer the fit is an individual one
    var g = !!(Y.app && Y.app.fitMode && Y.app.fitMode() === 'global'), list = sel(), names = Y.state.names();
    if (typed) return '';
    var ticked = g ? names.some(function (n) { return Y.state.first().fit[n]; })
                   : list.some(function (ds) { return names.some(function (n) { return ds.fit[n]; }); });
    return ticked ? '' : 'Tick “fit” next to at least one parameter (Parameters tab).';
  }
  var WHY = {
    searchModels: function () { return Y.modelSearch.why(); },
    read: function () { return S.busy ? busyWhy() : ''; },                           // reading files, opening a project, demo
    saveProject: function () { return S.datasets.length || S.model.prog ? '' : 'Nothing to save yet.'; },
    recovery: function () { return S.busy ? busyWhy() : Y.recovery.why(); },
    withModel: withModel,                                                       // save parameters, report
    selection: noSel,                                                           // save data, DRT view and search, the buttons Save PNG
    plot: function () { return noSel() || (Y.plots.hasPlot(Y.app.tab()) ? '' : 'Open the Spectra or DRT tab first. The tab shown has no plot to save.'); },     // save plot as PNG
    edit: idleSel,                                                              // commands that change the selected datasets, labels
    undo: function () { return S.busy ? busyWhy() : Y.history.why(); },
    redo: function () { return S.busy ? busyWhy() : Y.history.whyRedo(); },
    inView: function () { return inViewWhy(false); },                         // mask: unmasked points in view
    deleteInView: function () { return inViewWhy(true); },                    // delete: any point in view
    unmask: function () { return idleSel() || (anyMasked(sel()) ? '' : 'No masked points in the selected datasets.'); },
    average: function () { return S.busy ? busyWhy() : !S.datasets.length ? NO_DATA : S.sel.size < 2 ? 'Select at least two datasets.' : ''; },
    simulate: function () { return S.busy ? busyWhy() : S.model.prog ? '' : NO_MODEL; },
    unlabel: function () { return idleSel() || (anyLabels(sel()) ? '' : 'No frequency labels on the selected datasets.'); },
    fit: fitWhy,
    cloneAll: function () { return S.busy ? busyWhy() : withModel() || (S.datasets.length > 1 ? '' : 'There is only one dataset.'); },
    cloneSel: function () { return S.busy ? busyWhy() : withModel() || (S.sel.size > 1 ? '' : 'Select the datasets to copy to as well.'); },
    stop: function () { return running || S.busyStop ? '' : 'Nothing that can be stopped is running.'; }
  };
  function why(id) { var f = WHY[id]; return f ? f() || '' : ''; }

  // buttons that run the same commands as menu items, kept in step with the state
  var BUTTONS = [['#btn-fit', 'fit'], ['#btn-stop', 'stop'], ['#clone-all', 'cloneAll'], ['#clone-sel', 'cloneSel'],
                 ['[data-plot-action="png"]', 'selection'], ['#drt-search', 'selection'], ['#drt-all', 'edit']];
  var syncRaf = 0;
  function syncButtons() {
    if (syncRaf) { cancelAnimationFrame(syncRaf); syncRaf = 0; }
    BUTTONS.forEach(function (b) {
      var r = why(b[1]);
      document.querySelectorAll(b[0]).forEach(function (el) { ui.able(el, r); });
    });
    // Copy these values to: nothing to copy to with fewer than two datasets, so the block is left out, not greyed
    var cb = document.querySelector('.clone-bar');
    if (cb) cb.hidden = S.datasets.length < 2;
  }
  function scheduleSync() { if (!syncRaf) syncRaf = requestAnimationFrame(function () { syncRaf = 0; syncButtons(); }); }

  // ---------------------------------------------------------------- command line
  var HELP = [
    ['rndz>>x', 'noise up to ±x % of |Z| on Zr and Zi of the selected datasets (1 % when x is left out)'],
    ['rndzr>>x, rndzi>>x', 'noise on Zr only, or on Zi only'],
    ['rndf>>x', 'noise of ±x % of each frequency (x below 100), for tests'],
    ['negate_zi', 'change the sign of Zi'],
    ['spline>>n', 'new datasets on n log-spaced frequencies (128 when n is left out)'],
    ['smooth>>s&d', 'Savitzky–Golay, s points on each side, degree d (2 and 2 when left out)'],
    ['average', 'mean of the selected datasets, with its standard deviations'],
    ['fit, globalfit', 'fit the selected datasets one by one, or together'],
    ['seriesfit', 'fit the selected datasets as a series: each one starts from the result of its neighbour in the list, beginning at the dataset shown in Parameters'],
    ['thorough', 'turn the thorough search of the fits on or off (Fit options): on, every fit is also made from many other start values'],
    ['clone_all, clone_active', 'copy the parameters of the dataset shown in Parameters to all, or to the selected datasets'],
    ['mask, unmask', 'mask the points of the selected datasets inside the current plot view, also of datasets hidden in the legend, or show them all again'],
    ['mask>>f1&f2', 'mask the points from frequency f1 to f2 (Hz; 1k, 2.5M, 10m allowed), whatever the plot shows'],
    ['simulate', 'new dataset from the circuit and the parameters of the dataset shown'],
    ['select>>text', 'select the datasets whose name contains text (regular expressions work)'],
    ['demo', 'add 24 simulated SOFC spectra (650 to 880 °C) with their circuit and values'],
    ['undo', 'go back one step, repeat to go further; the Log has a Restore button on each action still kept (Ctrl+Z)'],
    ['redo', 'do the step undone last again (Ctrl+Y or Ctrl+Shift+Z)'],
    ['label>>f', 'label the point nearest to f on the Nyquist plot (1k, 2.5M, 10m allowed)'],
    ['unlabel', 'remove the labels of the selected datasets'],
    ['contrib', 'show or hide the contributions of the parts in series'],
    ['drt, drt_save', 'show the DRT of the selected datasets, or save it to a file'],
    ['drt_search', 'search the regularisation of the DRT'],
    ['zhit', 'Z-HIT check of the selected datasets'],
    ['kk, kk>>M', 'Kramers–Kronig test (Lin-KK) of the selected datasets, with M RC elements (chosen automatically when omitted)'],
    ['help', 'this list']
  ];
  function showHelp() {
    ui.modal({ title: 'Commands', wide: true, body: '<p class="intro">Type them in the command line at the bottom of the window. They act on the selected datasets.</p><table class="grid">' +
      HELP.map(function (h) { return '<tr><td><code>' + ui.esc(h[0]) + '</code></td><td>' + ui.esc(h[1]) + '</td></tr>'; }).join('') + '</table>' });
  }

  // the manual (help.html) in a window of its own; the same window is reused when it is still open. False when the browser
  // blocks it: the link Help at the top of the window then opens the manual itself
  function openHelp() {
    var w = window.open('help.html', 'yappari-help', 'popup=yes,width=1120,height=880');
    if (!w) return false;
    try { w.focus(); } catch (e) { /* */ }
    return true;
  }

  function runCommand(line) {
    var s = String(line).trim();
    if (!s) return;
    ui.log('› ' + s, 'cmd');
    // spaces before >> are left out as in every other command (select >> 800); the text after it is taken as typed, since a pattern can hold spaces
    if (/^select\s*(>>)?$/i.test(s)) { ui.toast('select>> needs a text: select>>800 selects the datasets whose name contains 800.', 'warn'); return; }
    if (/^label\s*(>>)?$/i.test(s)) { ui.toast('label>> needs a frequency: label>>1k labels the point nearest to 1 kHz.', 'warn'); return; }
    var lm = /^label\s*>>(.+)$/i.exec(s);
    if (lm) { addLabels(parseFreq(lm[1])); return; }
    var m = /^select\s*>>(.+)$/i.exec(s);
    if (m) {
      if (!idle()) return;
      var rx;
      try { rx = new RegExp(m[1].trim(), 'i'); } catch (e) { ui.toast('Not a valid pattern: ' + e.message, 'err'); return; }
      var ids = S.datasets.filter(function (d) { return rx.test(d.name); }).map(function (d) { return d.id; });
      // the same selection again: no restore point (it would only push older ones out)
      if (ids.length !== S.sel.size || ids.some(function (id) { return !S.sel.has(id); })) snapshot('select');
      Y.state.selectIds(ids);
      ui.toast('Selected ' + plural(ids.length, 'dataset') + ' matching ' + m[1].trim() + '.', ids.length ? 'ok' : 'warn');
      return;
    }
    m = /^([a-z_]+)(?:>>(.*))?$/i.exec(s.replace(/\s+/g, ''));
    if (!m) { ui.toast('Unknown command: ' + s + '. Type help for the list.', 'err'); return; }
    var cmd = m[1].toLowerCase(), rawArgs = (m[2] || '').split('&').filter(Boolean), a = rawArgs.map(function (x) { return ui.parseNum(x); });
    var noiseT = { rndz: 'z', rndzr: 'zr', rndzi: 'zi', rndf: 'f' };
    if (cmd in noiseT) {
      if (rawArgs.length && !isFinite(a[0])) { ui.toast('Give a number, for example ' + cmd + '>>1.', 'err'); return; }
      applyNoise(rawArgs.length ? a[0] : 1, noiseT[cmd]);
      return;
    }
    switch (cmd) {
      case 'negate_zi': negateZi(); break;
      case 'spline':
        if (rawArgs.length && !isFinite(a[0])) { ui.toast('spline>>n needs a number of points.', 'err'); break; }
        if (haveSel()) splineN(rawArgs.length ? a[0] : 128);
        break;
      case 'smooth':
        if ((rawArgs.length >= 1 && !isFinite(a[0])) || (rawArgs.length >= 2 && !isFinite(a[1]))) { ui.toast('smooth>>points&order needs numeric arguments.', 'err'); break; }
        if (haveSel()) smoothN(rawArgs.length >= 1 ? a[0] : SIDE, rawArgs.length >= 2 ? a[1] : DEGREE);
        break;
      case 'average': average(); break;
      case 'fit': fitSelected(); break;
      case 'seriesfit': fitSelected(true); break;
      case 'globalfit': globalFit(); break;
      case 'thorough':
        Y.state.setThorough(!S.thorough);
        ui.toast('Thorough search ' + (!S.thorough ? 'off: only a fit that looks like a wrong minimum is tried again from other start values.' :
          Y.state.thoroughNow() ? 'on: every fit is also made from many other start values, and a clearly better result takes its place.' :
          'on, but not made now: Max iterations is ' + Y.fit.SHORT + ' or fewer, which is the way to follow a fit step by step. Raise it in the Fit options to use the search.'), 'info');
        break;
      case 'clone_all': cloneTo(true); break;
      case 'clone_active': cloneTo(false); break;
      case 'mask': if (m[2]) { var fr = m[2].split('&').filter(Boolean).map(parseFreq); maskRange(fr[0], fr[1]); } else inView(false); break;
      case 'unmask': unmask(); break;
      case 'simulate': simulate(); break;
      case 'demo': demo(); break;
      case 'undo': undo(); break;
      case 'redo': redo(); break;
      case 'unlabel': clearLabels(); break;
      case 'contrib': Y.state.setSetting('contrib', !S.settings.contrib); ui.toast('Contributions ' + (S.settings.contrib ? 'shown' : 'hidden') + '.', 'info'); break;
      case 'drt': drtSelected(); break;
      case 'drt_save': drtSave(); break;
      case 'drt_search': Y.drtTab.searchDialog(); break;
      case 'zhit': zhitSelected(); break;
      case 'kk':
        if (m[2] && !(Number.isInteger(a[0]) && a[0] >= 1)) { ui.toast('kk>>M needs a whole number of RC elements, at least 1; kk alone chooses it.', 'err'); break; }
        kkSelected(m[2] ? { M: a[0] } : {}); break;
      case 'help': showHelp(); break;
      default: ui.toast('Unknown command: ' + cmd + '. Type help for the list.', 'err');
    }
  }

  // ---------------------------------------------------------------- menus
  function init() {
    var M = {                                  // label, command, availability rule (see WHY)
      file: [['Auto: detect the format…', function () { read('auto'); }, 'read'], null,
             ['3 columns: f, Zr, Zi…', function () { read('three'); }, 'read'],
             ['Table with column headers…', function () { read('table'); }, 'read'],
             ['ZView .z / .txt…', function () { read('zview'); }, 'read'], null,
             ['BioLogic MPT…', function () { read('biologic'); }, 'read'],
             ['Gamry DTA…', function () { read('gamry'); }, 'read'],
             ['VersaStudio .par…', function () { read('versa'); }, 'read'],
             ['Custom format, xml', customDialog, 'read'], null,
             ['Open project…', function () { read('project'); }, 'read'], ['Save project', saveProject, 'saveProject'],
             ['Recovery copies…', function () { Y.recovery.open(); }, 'recovery'], null,
             ['Save data of selected…', saveData, 'selection'], ['Save parameters of selected', saveParams, 'withModel'],
             ['Save plot as PNG', savePNG, 'plot'], null,
             ['Load the demo: 24 SOFC spectra and their circuit', demo, 'read']],
      data: [['Undo the last command', undo, 'undo'], ['Redo', redo, 'redo'], null,
             ['Mask points in the current view', function () { inView(false); }, 'inView'], ['Unmask selected datasets', unmask, 'unmask'],
             ['Delete points in the current view…', function () { inView(true); }, 'deleteInView'], ['Delete selected datasets', deleteDatasets, 'edit'], null,
             ['Correct unit of Z…', correctUnit, 'edit'], ['Negate Zi', negateZi, 'edit'], null,
             ['Add random noise…', noise, 'edit'], ['Spline to a log frequency grid…', spline, 'edit'],
             ['Smooth (Savitzky–Golay)…', smooth, 'edit'], ['Average selected datasets', average, 'average'], null,
             ['Simulate spectrum', simulate, 'simulate']],
      analysis: [['Report of selected datasets', report, 'withModel'], null,
                 ['Show the DRT of selected datasets', drtSelected, 'selection'], ['Save the DRT of selected datasets…', drtSave, 'edit'],
                 ['DRT λ search…', function () { Y.drtTab.searchDialog(); }, 'selection'], null,
                 ['Z-HIT of selected datasets', zhitSelected, 'edit'],
                 ['Kramers–Kronig test of selected datasets', function () { kkSelected(); }, 'edit'], null,
                 ['Label a frequency on the Nyquist plot…', labelDialog, 'edit'], ['Clear Nyquist labels', clearLabels, 'unlabel'], null,
                 ['Search models', function () { Y.modelSearch.open(); }, 'searchModels']]
    };
    document.querySelectorAll('[data-menu]').forEach(function (b) {
      b.addEventListener('click', function () {
        ui.menu(b, M[b.getAttribute('data-menu')].map(function (it) { return it ? { label: it[0], act: it[1], off: why(it[2]) } : { sep: true }; }));
      });
    });
    ['datasets', 'selection', 'model', 'params', 'data', 'labels', 'shared', 'settings'].forEach(function (ev) { Y.bus.on(ev, scheduleSync); });
    Y.bus.on('busy', syncButtons);
    syncButtons();
    myDefinitions();                                      // tells now of definitions that the browser kept and that cannot be used
  }

  // An error inside the program ends a command with a message, from wherever the command was started (Y.ui.guard)
  var g = ui.guard;
  read = g(read); readFiles = g(readFiles); customDialog = g(customDialog); saveProject = g(saveProject); saveData = g(saveData); saveParams = g(saveParams); savePNG = g(savePNG); demo = g(demo);
  undo = g(undo); redo = g(redo); inView = g(inView); maskRange = g(maskRange); unmask = g(unmask); deleteDatasets = g(deleteDatasets); correctUnit = g(correctUnit);
  negateZi = g(negateZi); noise = g(noise); applyNoise = g(applyNoise); spline = g(spline); splineN = g(splineN); smooth = g(smooth); smoothN = g(smoothN); average = g(average); simulate = g(simulate);
  fitSelected = g(fitSelected); globalFit = g(globalFit); stop = g(stop); cloneTo = g(cloneTo); report = g(report); drtSelected = g(drtSelected); drtSave = g(drtSave);
  zhitSelected = g(zhitSelected); kkSelected = g(kkSelected); labelDialog = g(labelDialog); addLabels = g(addLabels); clearLabels = g(clearLabels); runCommand = g(runCommand);

  return { init: init, readFiles: readFiles, fitSelected: fitSelected, globalFit: globalFit, stop: stop, cloneTo: cloneTo, undo: undo, redo: redo,
           labelDialog: labelDialog, clearLabels: clearLabels, addLabels: addLabels, zhitSelected: zhitSelected, kkSelected: kkSelected, drtSelected: drtSelected,
           inView: inView, unmask: unmask, deleteDatasets: deleteDatasets, simulate: simulate, demo: demo,
           runCommand: runCommand, saveProject: saveProject, openProject: openProject, saveParams: saveParams, showHelp: showHelp, openHelp: openHelp,
           why: why, syncButtons: syncButtons, parseFreq: parseFreq };
})();
