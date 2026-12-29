"""Drives index.html in headless Chromium (file://, the model search over http). Usage: python3 tests/browser_test.py [screenshot dir]"""
import json, os, sys, time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
import browser_panels
from browser_fixtures import write_fixtures
from playwright.sync_api import sync_playwright
sys.stdout.reconfigure(encoding='utf-8')   # the texts of the program hold Ω, χ², −: the code page of a Windows console cannot print them
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.path.join(ROOT, 'test-output', 'browser')
os.makedirs(OUT, exist_ok=True)
logs = []
def watch(pg):
    """Keeps the console errors and warnings of a page and its uncaught errors, for the end of the test."""
    pg.on('console', lambda m: logs.append(m.type + ': ' + m.text) if m.type in ('error', 'warning') else None)
    pg.on('pageerror', lambda e: logs.append('PAGEERROR: ' + str(e)))
def shot(pg, name): pg.screenshot(path=os.path.join(OUT, name + '.png'))
def status(pg): return pg.inner_text('#status-msg')
def plot_options():
    """The items of the plot Options menu: [text, ticked (None for a command), greyed]; the menu is closed again."""
    pg.click('#plot-opts')
    r = pg.eval_on_selector_all('#menu-pop button', 'bs => bs.map(b => [b.textContent, b.hasAttribute("aria-checked") ? b.getAttribute("aria-checked") === "true" : null, b.getAttribute("aria-disabled") === "true"])')
    pg.keyboard.press('Escape')
    return r
def plot_option(label):
    """Choose an item of the plot Options menu."""
    pg.click('#plot-opts')
    pg.locator('#menu-pop button', has_text=label).first.click()
def contrib(pg, on):
    """Show contributions on or off with the checkbox of the Model tab, where it lives (#contrib-model)."""
    pg.evaluate("Y.app.showTab('model')")
    (pg.check if on else pg.uncheck)('#contrib-model')
with TemporaryDirectory(prefix="fixtures-", dir=OUT) as fixture_dir, sync_playwright() as p:
    fixtures = write_fixtures(fixture_dir)
    b = p.chromium.launch()
    pg = b.new_page(viewport={'width': 1440, 'height': 900}); watch(pg)
    pg.goto('file://' + os.path.join(ROOT, 'index.html'))
    pg.wait_for_timeout(500)
    print('workers:', pg.evaluate('Y.pool.usingWorkers()'), pg.evaluate('Y.pool.size()'), '|', status(pg))
    shot(pg, '0_start')
    # menus follow the situation: with no data and no circuit only reading, the demo and help are available
    def menu_state(name):
        pg.click('[data-menu="%s"]' % name)
        r = pg.eval_on_selector_all('#menu-pop button', 'bs => bs.map(b => [b.textContent, b.getAttribute("aria-disabled") === "true", b.title])')
        pg.keyboard.press('Escape')
        return r
    items = [m for n in ('file', 'data', 'analysis') for m in menu_state(n)]
    print('no data: available', [m[0] for m in items if not m[1]], '| greyed out: %d' % sum(1 for m in items if m[1]))
    print('  Fit button disabled:', pg.evaluate("Y.ui.isOff(document.getElementById('btn-fit'))"), '|', pg.get_attribute('#btn-fit', 'title'))
    # Use current menu labels, the samples included in this project, and local
    # generated fixtures. Imports must add data (or report the expected error).
    FILES = os.path.join(ROOT, 'files')
    DEFS = os.path.join(ROOT, 'config', 'definitions')

    def choose_file_item(label):
        pg.click('[data-menu="file"]')
        pg.locator('#menu-pop').get_by_role('menuitem', name=label, exact=True).click()

    def read_menu(label, path, error=None):
        assert os.path.isfile(path), 'Missing fixture: ' + path
        before = pg.evaluate('Y.state.S.datasets.length')
        with pg.expect_file_chooser() as fc:
            choose_file_item(label)
        # the dialog shows the types of data files, this one among them, and not every file
        types = (fc.value.element.get_attribute('accept') or '').split(',')
        assert Path(path).suffix.lower() in types and not {'', '.pdf', '.doc', '.docx', '.exe'} & set(types), (label, types)
        fc.value.set_files(path)
        if error:
            pg.wait_for_function('(s) => document.getElementById("status-msg").textContent.includes(s)', arg=error)
            assert pg.evaluate('Y.state.S.datasets.length') == before, status(pg)
        else:
            pg.wait_for_function('(n) => Y.state.S.datasets.length > n', arg=before)
        return status(pg)

    print('3 columns:', read_menu('3 columns: f, Zr, Zi…', fixtures['cell']))
    assert pg.text_content('#fit-target').startswith('1 of 1 dataset selected: '), pg.text_content('#fit-target')
    print('ZView:', read_menu('ZView .z / .txt…', os.path.join(FILES, 'Zview_txt_sample_00000.txt')))
    print('table:', read_menu('Table with column headers…', os.path.join(FILES, '3_columns_datafile.dat')))
    print('VersaStudio:', read_menu('VersaStudio .par…', os.path.join(FILES, 'type_VersaStudio.par')))
    print('MFLI CSV, Auto:', read_menu('Auto: detect the format…', fixtures['mfli']))
    print('MFLI CSV, incomplete:', read_menu('Auto: detect the format…', fixtures['incomplete'], error='frequency'))
    choose_file_item('Custom format, xml')
    with pg.expect_file_chooser() as fc:
        pg.locator('#dlg').get_by_role('button', name='Load definition…', exact=True).click()
    fc.value.set_files(os.path.join(DEFS, 'SP2M_HP4192a.xml'))
    pg.wait_for_function('document.getElementById("f_group_column").value === "outer_index"')
    print('custom definition, group by:', pg.input_value('#f_group_column'), pg.input_value('#f_group_label'), pg.input_value('#f_group_suffix'))
    shot(pg, '0_custom_dialog')
    hp_csv = os.path.join(FILES, 'sp2m_hp4192a-20261201.csv')
    before = pg.evaluate('Y.state.S.datasets.length')
    with pg.expect_file_chooser() as fc:
        pg.locator('#dlg').get_by_role('button', name='Choose data files…', exact=True).click()
    fc.value.set_files(hp_csv)
    pg.wait_for_function('(n) => Y.state.S.datasets.length >= n + 3', arg=before)
    print('custom HP 4192A:', status(pg))
    assert pg.evaluate('Y.state.S.datasets.slice(0, 3).map(d => d.name).join()') == \
        'sp2m_hp4192a-20261201_0V,sp2m_hp4192a-20261201_1.5V,sp2m_hp4192a-20261201_3V', status(pg)
    before = pg.evaluate('Y.state.S.datasets.length')
    print('drop XML + data:', pg.evaluate('''async (t) => {
        await Y.cmd.readFiles([new File([t.x], 'SP2M_HP4192a.xml'), new File([t.d], 'sp2m_hp4192a-20261201.csv')], 'auto');
        return document.getElementById('status-msg').textContent;
    }''', {'x': Path(DEFS, 'SP2M_HP4192a.xml').read_text(), 'd': Path(hp_csv).read_text()}))
    assert pg.evaluate('Y.state.S.datasets.length') > before, status(pg)
    print('HP 4192A, Auto:', read_menu('Auto: detect the format…', hp_csv))
    for pattern, view, name in [('^3_columns', 'nyq', '0_table_nyq'),
                                 ('^sp2m_hp4192a', 'zr', '0_hp_zr'),
                                 ('^Zview', 'nyq', '0_zview_nyq')]:
        pg.evaluate('(s) => Y.cmd.runCommand("select>>" + s)', pattern)
        assert pg.evaluate('Y.state.S.sel.size') > 0, 'No datasets match ' + pattern
        pg.evaluate('(s) => Y.app.showTab(s)', view)
        pg.wait_for_timeout(200)
        shot(pg, name)
    # Later fit checks use only the demo data, not these unrelated import fixtures.
    pg.evaluate('Y.state.clearAll()')
    # demo spectra through the command line
    pg.fill('#cmdline', 'demo'); pg.press('#cmdline', 'Enter'); pg.wait_for_timeout(400)
    print('datasets:', pg.evaluate('Y.state.S.datasets.length'), 'circuit:', pg.evaluate('Y.state.S.model.cdc'))
    # the demo brings its circuit and the values that made each spectrum: start the fit away from them
    assert pg.evaluate('Y.state.S.model.cdc') == 'R1(R2Q1)(R3Q2)G1Ws1' and pg.evaluate('Y.state.S.datasets[0].name') == 'sofc_650C'
    pg.evaluate("""() => { const S = Y.state.S; Y.state.selectIds([S.datasets[0].id]); const d = Y.state.first();
      Object.keys(d.p).forEach(n => Y.state.setParam(n, d.p[n] * (n.endsWith('_n') ? 0.97 : 1.3))); }""")
    pg.evaluate("Y.app.showSide('fit')"); pg.click('#btn-fit'); pg.wait_for_timeout(100)
    pg.wait_for_function('!Y.state.S.busy', timeout=30000)
    print('single fit:', status(pg))
    print('  values:', pg.evaluate("(() => { const d = Y.state.first(); return Object.keys(d.p).map(n => n + '=' + d.p[n].toPrecision(4) + ' ±' + (d.stats.se[n] || 0).toFixed(2) + '%').join(', '); })()"))
    shot(pg, '1_single_nyq')
    # wheel over a parameter changes it
    before = pg.evaluate('Y.state.first().p.R2')
    pg.evaluate("Y.app.showSide('params')"); pg.hover('#param-list .prow[data-name="R2"] .pv'); pg.mouse.wheel(0, -100); pg.wait_for_timeout(100)
    print('wheel R2: %.4g -> %.4g' % (before, pg.evaluate('Y.state.first().p.R2')))
    # leaving an unchanged value field, Esc and F9's commit keep the values of the other selected datasets; Enter copies
    r2 = "Y.state.selected().map(d => d.p.R2)"
    pg.evaluate("Y.state.selectIds(Y.state.S.datasets.slice(0, 3).map(d => d.id))")
    old = pg.evaluate(r2); field = '#param-list .prow[data-name="R2"] .pv'
    assert len(set(old)) == 3, old
    pg.focus(field); pg.keyboard.press('Tab'); assert pg.evaluate(r2) == old, 'Tab'
    pg.focus(field); pg.keyboard.press('Escape'); assert pg.evaluate(r2) == old, 'Esc'
    pg.focus(field); pg.evaluate('Y.paramsPanel.commitEditing()'); assert pg.evaluate(r2) == old, 'F9'
    pg.hover(field); pg.mouse.wheel(40, 0); pg.mouse.wheel(40, 5); pg.wait_for_timeout(100)
    assert pg.evaluate(r2) == old, 'sideways swipe'
    pg.focus(field); pg.keyboard.press('Enter'); assert pg.evaluate(r2) == [old[0]] * 3, 'Enter'
    pg.keyboard.press('Tab'); pg.evaluate('Y.history.undo()'); assert pg.evaluate(r2) == old, 'undo of Enter'
    pg.hover(field); pg.keyboard.down('Shift'); pg.mouse.wheel(0, -100); pg.wait_for_timeout(100); pg.keyboard.up('Shift')
    assert pg.evaluate(r2)[0] > old[0], 'Shift+wheel'
    pg.evaluate('Y.history.undo()')
    # a value typed after a wheel step is kept: by F9's commit, and while the wheel turns over another row
    pg.focus(field); pg.hover(field); pg.mouse.wheel(0, -100); pg.wait_for_timeout(100)
    pg.fill(field, '777'); pg.evaluate('Y.paramsPanel.commitEditing()'); assert pg.evaluate(r2) == [777] * 3, 'typed after a wheel step'
    pg.fill(field, '555'); pg.hover('#param-list .prow[data-name="R1"] .pv'); pg.mouse.wheel(0, -100); pg.wait_for_timeout(100)
    assert pg.input_value(field) == '555', 'wheel over another row'
    pg.focus(field); pg.keyboard.press('Tab'); assert pg.evaluate(r2) == [555] * 3, 'Tab after that'
    for _ in range(4): pg.evaluate('Y.history.undo()')
    assert pg.evaluate(r2) == old, pg.evaluate(r2)
    # undo of an element start value leaves the other settings alone
    undone = pg.evaluate("""() => { const S = Y.state.S, el = document.querySelector('#ef_R_0_def'), was = el.value, w = S.settings.weight;
      el.value = '123'; el.dispatchEvent(new Event('change', { bubbles: true }));
      const set = Y.paramDefault('R', 0).def; Y.state.setSetting('weight', 'unit'); Y.history.undo();
      const r = [set, document.querySelector('#ef_R_0_def').value === was, Y.paramDefault('R', 0).def !== 123, S.settings.weight];
      Y.state.setSetting('weight', w); return r; }""")
    assert undone == [123, True, True, 'unit'], undone
    pg.evaluate("Y.state.selectIds([Y.state.S.datasets[0].id])")
    print('parameter fields, wheel and element undo: ok')
    pg.evaluate('Y.cmd.cloneTo(true)')
    pg.evaluate("Y.app.showSide('datasets')"); pg.focus('#ds-list'); pg.keyboard.press('Control+a'); pg.wait_for_timeout(100)
    t0 = time.time(); pg.evaluate("Y.app.showSide('fit')"); pg.click('#btn-fit'); pg.wait_for_timeout(100)
    pg.wait_for_function('!Y.state.S.busy', timeout=60000)
    print('batch fit (%.2f s wall):' % (time.time() - t0), status(pg))
    shot(pg, '2_all_nyq')
    for tab in ['zr', 'bode', 'd3']:
        pg.evaluate("Y.app.showTab('%s')" % tab); pg.wait_for_timeout(400); shot(pg, '3_' + tab)
    # Model tab: select R3, add a capacitor in parallel, undo, bad code
    pg.click('[data-tab="model"]'); pg.wait_for_timeout(200)
    pg.click('#schematic .el[data-path="2.0"]')
    pg.click('[data-mode="p"]'); pg.click('#palette [data-kind="C"]')
    print('after palette:', pg.evaluate('Y.state.S.model.cdc'), '|', pg.inner_text('#model-hint'))
    shot(pg, '4_model')
    pg.click('#node-undo'); print('after undo:', pg.evaluate('Y.state.S.model.cdc'))
    pg.fill('#cdc', 'R(RQ'); pg.press('#cdc', 'Enter'); print('bad code message:', pg.inner_text('#cdc-msg'))
    pg.fill('#cdc', 'R(RQ)(RQ)GWs'); pg.press('#cdc', 'Enter')
    pg.click('[data-tab="params"]'); pg.wait_for_timeout(200); shot(pg, '5_params')
    print('limits header:', pg.inner_text('#limits thead').replace('\t', ' | '))
    # limit edits, shared flags and renames take a restore point: undo brings them back
    lim0 = pg.evaluate("Y.state.S.model.limits.R2.max")
    pg.fill('#limits tr[data-name="R2"] [data-lim="max"]', '5e5'); pg.press('#limits tr[data-name="R2"] [data-lim="max"]', 'Tab'); pg.wait_for_timeout(100)
    lim1 = pg.evaluate("Y.state.S.model.limits.R2.max"); pg.evaluate('Y.cmd.undo()'); lim2 = pg.evaluate("Y.state.S.model.limits.R2.max")
    pg.click('#limits tr[data-name="Q1"] [data-shared]'); sh1 = pg.evaluate("Y.state.S.model.shared.Q1"); pg.evaluate('Y.cmd.undo()'); sh2 = pg.evaluate("Y.state.S.model.shared.Q1")
    pg.evaluate("Y.app.showSide('datasets')"); nm0 = pg.evaluate("Y.state.S.datasets[0].name")
    pg.dblclick('#ds-list .ds:first-child .nm'); pg.fill('#ds-list input.rename', 'renamed_x'); pg.press('#ds-list input.rename', 'Enter')
    nm1 = pg.evaluate("Y.state.S.datasets[0].name"); pg.evaluate('Y.cmd.undo()'); nm2 = pg.evaluate("Y.state.S.datasets[0].name")
    print('undo of limit %s -> %s -> %s, shared %s -> %s, rename %s -> %s -> %s' % (lim0, lim1, lim2, sh1, sh2, nm0, nm1, nm2))
    assert lim1 == 5e5 and lim2 == lim0 and sh1 is False and sh2 is True and nm1 == 'renamed_x' and nm2 == nm0
    pg.click('[data-tab="params"]'); pg.wait_for_timeout(100)
    # global fit: first 6 datasets, R local, Q shared
    pg.evaluate("""() => { const S = Y.state.S; Y.state.selectIds(S.datasets.slice(0, 6).map(d => d.id));
      ['R1', 'R2', 'R3'].forEach(n => Y.state.setShared(n, false)); }""")
    pg.evaluate('void Y.cmd.globalFit()'); pg.wait_for_timeout(200); pg.wait_for_function('!Y.state.S.busy', timeout=60000)
    print('global:', status(pg))
    # mask by zooming the Nyquist plot
    pg.evaluate("Y.app.showTab('nyq')"); pg.evaluate('Y.state.selectIds([Y.state.S.datasets[0].id])'); pg.wait_for_timeout(300)
    bb = pg.locator('#nyq-host canvas').bounding_box()
    pg.mouse.move(bb['x'] + bb['width'] * 0.55, bb['y'] + bb['height'] * 0.15); pg.mouse.down()
    pg.mouse.move(bb['x'] + bb['width'] * 0.95, bb['y'] + bb['height'] * 0.9, steps=6); pg.mouse.up(); pg.wait_for_timeout(200)
    pg.evaluate('void Y.cmd.inView(false)'); pg.wait_for_timeout(300)
    if pg.evaluate('document.getElementById("dlg").open'): pg.keyboard.press('Escape')
    print('mask:', status(pg))
    shot(pg, '6_masked')
    print('masked points drawn (hollow):', pg.evaluate("Y.plots._plots.nyq.series.filter(s => s.masked).map(s => s.x.length)"))
    print('params file:', pg.evaluate("Y.writers.paramsText(Y.state.selected(), Y.state.names(), {cdc: Y.state.S.model.cdc, method: 'm', weight: 'w'}).split('\\n').find(l => /^Dataset/.test(l)).slice(0, 120)"))
    assert pg.evaluate("Y.writers.paramsText(Y.state.selected(), Y.state.names(), {cdc: Y.state.S.model.cdc}).split('\\n').find(l => /^Dataset/.test(l)).split('\\t').filter(h => h === 'R2').length") == 1
    print('report html length:', pg.evaluate('Y.report.build(Y.state.selected()).length'))
    pg.click('[data-menu="data"]'); pg.wait_for_timeout(150); shot(pg, '7_menu'); pg.keyboard.press('Escape')
    pg.evaluate("Y.cmd.runCommand('help')"); pg.wait_for_timeout(150); shot(pg, '8_help'); pg.keyboard.press('Escape')
    # Help, in the top bar before About: one click, or Tab and Enter, opens the manual in a window of its own; the arrow keys go from tab to tab and pass it
    assert pg.eval_on_selector_all('.tabs a, .tabs button', 'es => es.map(e => e.textContent)') == ['Spectra', 'Model', 'DRT', 'Log', 'Help', 'About'] and 'Help' not in [m[0] for m in menu_state('analysis')]
    shown = pg.evaluate('Y.app.tab()'); manuals = []
    with pg.expect_popup() as w: pg.click('#help-link')
    w.value.wait_for_load_state(); manuals.append(w.value.inner_text('h1')); w.value.close(); assert pg.evaluate('Y.app.tab()') == shown
    pg.focus('.tabs [aria-selected="true"]'); pg.keyboard.press('Tab')
    with pg.expect_popup() as w: pg.keyboard.press('Enter')
    w.value.wait_for_load_state(); manuals.append(w.value.inner_text('h1')); w.value.close()
    pg.evaluate("window.open = (o => function () { window.open = o; return null; })(window.open)")            # a browser that blocks the window: the link opens the manual
    with pg.expect_popup() as w: pg.click('#help-link')
    w.value.wait_for_load_state(); manuals.append(w.value.inner_text('h1')); w.value.close()
    print('Help opens:', manuals); assert manuals == ['Yappari JS help'] * 3
    pg.click('[data-tab="log"]'); pg.keyboard.press('ArrowRight'); assert pg.evaluate('[Y.app.tab(), document.activeElement.textContent]') == ['about', 'About']
    pg.keyboard.press('ArrowLeft'); assert pg.evaluate('Y.app.tab()') == 'log'; pg.evaluate('t => Y.app.showTab(t)', shown)
    proj = pg.evaluate('Y.writers.projectJSON(Y.state.S)')
    pg.evaluate('(t) => Y.state.loadProject(JSON.parse(t))', proj)
    print('project reload:', pg.evaluate('Y.state.S.datasets.length'), pg.evaluate('Y.state.S.model.cdc'), 'stats kept:', pg.evaluate('Y.state.S.datasets.filter(d => d.stats).length'))
    # ---- help, undo, contributions, labels, fit status, measured sigma, DRT, Z-HIT, dark mode
    pg.fill('#cmdline', 'help'); pg.press('#cmdline', 'Enter'); pg.wait_for_timeout(300)
    print('help from the command line opens a dialog:', pg.evaluate('document.getElementById("dlg").open')); pg.keyboard.press('Escape'); pg.wait_for_timeout(100)
    pg.evaluate("Y.cmd.runCommand('select>>^sofc_650C$')"); pg.wait_for_timeout(100)
    z0 = pg.evaluate('Y.state.first().zr[5]')
    pg.fill('#cmdline', 'rndz>>5'); pg.press('#cmdline', 'Enter'); pg.wait_for_timeout(100)
    z1 = pg.evaluate('Y.state.first().zr[5]')
    pg.fill('#cmdline', 'undo'); pg.press('#cmdline', 'Enter'); pg.wait_for_timeout(100)
    print('undo: %.7g -> %.7g -> %.7g |' % (z0, z1, pg.evaluate('Y.state.first().zr[5]')), status(pg))
    contrib(pg, True); pg.evaluate("Y.app.showTab('nyq')")
    pg.fill('#cmdline', 'label>>1k'); pg.press('#cmdline', 'Enter'); pg.fill('#cmdline', 'label>>10'); pg.press('#cmdline', 'Enter'); pg.wait_for_timeout(300)
    print('labels:', status(pg)); shot(pg, 'a_contrib_nyq')
    print('plot Options on the Nyquist plot, contributions on (text, ticked, greyed):', plot_options())
    pg.evaluate("Y.app.showTab('zi')"); pg.wait_for_timeout(300); shot(pg, 'a_contrib_zi')
    assert pg.eval_on_selector_all('[data-view]', 'l => l.map(e => e.dataset.view)') == ['nyq', 'zr', 'zi', 'bode', 'd3'], 'the plot views'
    pg.click('[data-tab="model"]'); pg.wait_for_timeout(300); shot(pg, 'a_contrib_model')
    pg.uncheck('#contrib-model')
    print('fit status:', pg.inner_text('#param-stats').replace('\n', ' | '))
    assert pg.inner_text('#param-stats .hint') == 'No fit result for these values and points.' and [x[:4] for x in pg.locator('#param-stats dt').all_inner_texts()] == ['R2‖Q', 'R3‖Q']      # C and the peak frequency follow from the values
    pg.evaluate("""() => { const d = Y.state.first(); const sr = Array.from(d.zr, (v, k) => 0.01 * Math.hypot(d.zr[k], d.zi[k]) * (k < 30 ? NaN : 1));
        Y.state.addDatasets([{ name: 'with_sigma', f: d.f, zr: d.zr, zi: d.zi, sr: sr, si: sr, p: d.p, fit: d.fit }]); Y.state.setSetting('useSigma', true); }""")
    pg.evaluate("Y.app.showSide('fit')"); pg.click('#btn-fit'); pg.wait_for_timeout(100); pg.wait_for_function('!Y.state.S.busy', timeout=30000)
    print('sigma fit:', status(pg))
    print('  stats:', pg.inner_text('#param-stats').replace('\n', ' | '))
    pg.evaluate("Y.app.showTab('zr')"); pg.wait_for_timeout(300); shot(pg, 'a_sigma_zr')
    pg.evaluate("Y.state.setSetting('useSigma', false)")
    pg.evaluate("Y.cmd.runCommand('select>>^sofc_650C$')"); pg.click('[data-tab="drt"]'); pg.wait_for_timeout(600)
    print('DRT:', pg.inner_text('#drt-peaks').replace('\n', ' | ')[:420])
    shot(pg, 'b_drt')
    pg.click('#drt-search'); pg.wait_for_function('document.getElementById("scan-msg") && !/Computing/.test(document.getElementById("scan-msg").textContent)', timeout=60000); pg.wait_for_timeout(200)
    print('search:', pg.inner_text('#scan-msg')); shot(pg, 'b_search')
    pg.click('#dlg button:has-text("Use this value")'); pg.wait_for_timeout(400); print('after search:', status(pg))
    pg.select_option('#drt-method', 'gold'); pg.wait_for_timeout(3000); print('gold:', pg.inner_text('#drt-peaks').split('\n')[-1][:160])
    pg.select_option('#drt-method', 'tikhonov'); pg.wait_for_timeout(300)
    pg.set_viewport_size({'width': 1100, 'height': 650})
    pg.evaluate("Y.cmd.runCommand('select>>^sofc_6[5-8]0C$')"); pg.click('[data-tab="drt"]'); pg.wait_for_timeout(800)
    print('DRT curves drawn for 4 selected:', pg.evaluate("Y.drtTab.plots()[1].series.length"))
    with pg.expect_download() as dl:
        pg.click('#drt-all')
    lines = open(dl.value.path()).read().split('\n')
    print('Save DRT:', dl.value.suggested_filename, '|', status(pg)); print('  file:', ' / '.join(lines[:6])[:300])
    lay = pg.evaluate("""() => { const st = document.querySelector('.stage').getBoundingClientRect(), ft = document.querySelector('.status').getBoundingClientRect(),
        pk = document.querySelector('.drt-peaks').getBoundingClientRect();
        return { pageScrolls: document.scrollingElement.scrollHeight > innerHeight, stageBottom: Math.round(st.bottom), peaksBottom: Math.round(pk.bottom), statusTop: Math.round(ft.top) }; }""")
    print('layout at 1100x650:', lay)
    shot(pg, 'c_drt_small')
    pg.select_option('#drt-x', 'tau'); pg.wait_for_timeout(300)
    print('tau axis (spectrum x, 1/(2 pi f), residuals share x, label):', pg.evaluate("(() => { const p = Y.drtTab.plots(), z = p[2].series[0]; return [z.x[0], 1 / (2 * Math.PI * z.fq[0]), p[0].series[0].x[0] === z.x[0], p[2].o.xlabel]; })()"))
    print('zoom on g moves the others:', pg.evaluate("(() => { const p = Y.drtTab.plots(); p[1].o.onView({ x0: -4, x1: -2 }); return [p[0].view.x0, p[2].view.x0]; })()"))
    pg.dblclick('#drt-g canvas'); pg.wait_for_timeout(200); shot(pg, 'c_drt_tau')
    pg.select_option('#drt-x', 'f'); pg.wait_for_timeout(200)
    pg.set_viewport_size({'width': 1440, 'height': 900})
    pg.fill('#cmdline', 'zhit'); pg.press('#cmdline', 'Enter'); pg.wait_for_timeout(400); print('zhit:', status(pg))
    # history: restore from the Log, then undo the restore
    pg.evaluate("Y.cmd.runCommand('select>>^sofc_660C$')"); pg.wait_for_timeout(100)
    v0 = pg.evaluate('[Y.state.first().zr[3], Y.state.first().zi[3]]')
    for c in ['rndz>>4', 'negate_zi']:
        pg.fill('#cmdline', c); pg.press('#cmdline', 'Enter'); pg.wait_for_timeout(150)
    v1 = pg.evaluate('[Y.state.first().zr[3], Y.state.first().zi[3]]')
    pg.click('[data-tab="log"]'); pg.wait_for_timeout(200)
    nbtn = pg.evaluate("document.querySelectorAll('#log-list [data-restore]').length")
    pg.locator("#log-list li:has-text('Added noise') [data-restore]").first.click(); pg.wait_for_timeout(300)
    v2 = pg.evaluate('[Y.state.first().zr[3], Y.state.first().zi[3]]')
    pg.fill('#cmdline', 'undo'); pg.press('#cmdline', 'Enter'); pg.wait_for_timeout(200)
    v3 = pg.evaluate('[Y.state.first().zr[3], Y.state.first().zi[3]]')
    print('history: %d restore buttons; before noise %s, after noise+negate %s, restored %s, undo of the restore %s' % (nbtn, v0, v1, v2, v3))
    print('  restored == before noise:', v2 == v0, '| undo brings back the later state:', v3 == v1)
    print('  info:', pg.inner_text('#history-info')[:120])
    shot(pg, 'd_log')
    # the text on the restore points takes the width of the panel, as the lines below it do, in windows of any width
    for w in (1920, 1440, 800, 480):
        pg.set_viewport_size({'width': w, 'height': 900}); pg.wait_for_timeout(100)
        text, line, over = pg.evaluate("""() => { const x = e => { const r = e.getBoundingClientRect(); return [r.left, r.right]; }, p = document.getElementById('pane-log');
            return [x(document.getElementById('history-info')), x(document.querySelector('#log-list li')), p.scrollWidth - p.clientWidth]; }""")
        assert text == line and over == 0, (w, text, line, over)
    print('  text of the Log as wide as its lines: yes, %.0f px in a window of %d px' % (text[1] - text[0], w))
    # on a phone the page (its body, which scrolls there) is not wider than the window: the row of tabs scrolls by itself, and its last tab is reached with the keyboard
    for w in (920, 409, 390, 360, 320):
        pg.set_viewport_size({'width': w, 'height': 900}); pg.wait_for_timeout(100); pg.evaluate("document.querySelector('.tabs').scrollLeft = 0")
        pg.focus('[data-tab="log"]'); pg.keyboard.press('ArrowRight'); pg.wait_for_timeout(100)
        page, tab, end = pg.evaluate("[Math.max(document.documentElement.scrollWidth, document.body.scrollWidth), document.activeElement.id, document.activeElement.getBoundingClientRect().right]")
        assert page <= w and tab == 'tab-about' and end <= w, (w, page, tab, end)
    pg.click('[data-tab="log"]'); print('  windows of 920 to 320 px: the page is as wide as the window, About is in view when it has the focus')
    pg.set_viewport_size({'width': 1440, 'height': 900}); pg.wait_for_timeout(100)
    # contributions follow the legend; the unit of Z corrected to Ω·cm² with an electrode area, and back
    pg.evaluate("Y.cmd.runCommand('select>>^sofc_670C$')"); pg.evaluate("Y.app.showTab('nyq')"); pg.wait_for_timeout(100)
    pg.keyboard.press('F9'); pg.wait_for_timeout(1500)
    contrib(pg, True); pg.evaluate("Y.app.showTab('nyq')"); pg.wait_for_timeout(300)
    cvis = pg.evaluate("""() => { const n = Y.plots._plots.nyq, id = Y.state.first().id, parts = () => n.visibleSeries().filter(s => String(s.group).startsWith('part')).length;
        const a = parts(); n.hidden.add('part1'); n.draw(); const b = parts(); n.hidden.delete('part1'); n.hidden.add(id); n.draw(); const c = parts(); n.hidden.clear(); n.draw(); return [a, b, c]; }""")
    print('contribution curves visible: all %d, part 1 hidden %d, dataset hidden %d' % tuple(cvis))
    contrib(pg, False); pg.evaluate("Y.app.showTab('nyq')"); pg.wait_for_timeout(200)
    get = "(() => { const d = Y.state.first(); return [d.zr[5], d.p.R2, d.p.Q1, d.p.Q1_n, d.stats && d.stats.chi2red]; })()"
    before = pg.evaluate(get)
    fields = lambda: pg.evaluate("[...document.querySelectorAll('dialog [data-when] [data-key]')].filter(e => !e.closest('[hidden]')).map(e => e.dataset.key).join()")
    pg.click('[data-menu="data"]'); pg.click('#menu-pop >> text=Correct unit of Z'); pg.wait_for_timeout(200); shown = [fields()]
    for unit in ('Ohm.cm', 'Ohm', 'Ohm.cm2'): pg.select_option('[data-key="unit"]', unit); shown.append(fields())
    pg.fill('[data-key="A"]', '0.5'); pg.fill('[data-key="k"]', '3'); pg.click('dialog button:has-text("Apply")'); pg.wait_for_timeout(400)
    after = pg.evaluate(get); ratios = [round(a / b, 6) for a, b in zip(after, before)]
    print('Correct unit of Z: fields shown for no change, Ω·cm, Ω and Ω·cm²: %s | %s' % (shown, status(pg)))
    print('  ratios after/before (Zr, R2, Q1, n, chi2red):', ratios)
    assert shown == ['', 'A,L', '', 'A'] and ratios == [6, 6, 0.166667, 1, 1], (shown, ratios)
    units = pg.evaluate("[Y.plots._plots.nyq.o.xlabel || Y.plots._plots.nyq.o.xname, ...['R2', 'Q1'].map(n => document.querySelector('#param-list .prow[data-name=\"' + n + '\"] .pu').textContent), document.querySelector('.ds.on .du').textContent, Y.state.first().stats ? 'stats kept' : 'stats lost']")
    print('  units:', units); assert 'Ω' in units[0] and units[1:] == ['Ω', 'F·sn−1', '×3', 'stats kept'], units
    rt = pg.evaluate("(() => { const t = Y.writers.dataText([Y.state.first()], { sep: 'tab' }, () => null); const r = Y.readers.headerTable(t, 'x.txt')[0]; return [t.split('\\n')[1], r.unit, r.factor]; })()")
    print('  saved and read back:', rt); assert rt == ['#normalization factor k=3.00000000E+0', 'Ω', 3], rt
    shot(pg, 'e_unit')
    pg.click('[data-menu="data"]'); pg.click('#menu-pop >> text=Correct unit of Z'); pg.wait_for_timeout(200)
    pg.select_option('[data-key="unit"]', 'Ohm'); pg.fill('[data-key="k"]', '1'); pg.click('dialog button:has-text("Apply")'); pg.wait_for_timeout(300)
    back = pg.evaluate(get); change = max(abs(a / b - 1) for a, b in zip(back, before))
    print('  back to Ω, relative change from the start:', change, '|', status(pg)); assert change < 1e-12, change
    pg.click('#theme-toggle'); pg.wait_for_timeout(200); print('theme after the switch:', pg.evaluate('document.documentElement.dataset.theme'))
    pg.click('[data-tab="drt"]'); pg.wait_for_timeout(500); shot(pg, 'b_drt_dark')
    pg.click('#theme-toggle'); pg.wait_for_timeout(100)
    pg.emulate_media(color_scheme='dark'); pg.click('[data-tab="model"]'); pg.wait_for_timeout(300); shot(pg, '9_dark_model')
    pg.evaluate("Y.app.showTab('nyq')"); pg.evaluate('Y.state.selectAll()'); pg.wait_for_timeout(300); shot(pg, '9_dark_nyq')
    # ---- menus and buttons follow the situation; square Nyquist plot
    pg.emulate_media(color_scheme='light')
    pg.evaluate("Y.cmd.runCommand('select>>^sofc_680C$')"); pg.evaluate("Y.app.showTab('nyq')"); pg.wait_for_timeout(200)
    unm = lambda: [m for m in menu_state('data') if m[0].startswith('Unmask')][0]
    a = unm(); pg.evaluate("Y.state.first().mask[2] = 1; Y.bus.emit('data')"); pg.wait_for_timeout(50); b2 = unm()
    pg.evaluate("Y.state.first().mask[2] = 0; Y.bus.emit('data')")
    print('Unmask without masked points: %s (%s); with one: %s' % ('greyed' if a[1] else 'available', a[2], 'greyed' if b2[1] else 'available'))
    lab = lambda: 'Clear labels' in [m[0] for m in plot_options()]
    l0 = lab(); pg.evaluate("Y.cmd.runCommand('label>>1k')"); pg.wait_for_timeout(100); l1 = lab()
    print('Clear labels in the plot Options menu without labels: %s, with one: %s' % (l0, l1))
    pg.evaluate("Y.app.showTab('model')")
    mk = [m for m in menu_state('data') if m[0].startswith('Mask')][0]
    pg.evaluate("void Y.cmd.inView(false)"); pg.wait_for_timeout(150)
    print('mask with the Model tab open: %s (%s) | command: %s' % ('greyed' if mk[1] else 'available', mk[2], status(pg)))
    # the mode Global chosen with one dataset selected: Individual is in force and shown, the list offers nothing else, and Fit is available
    pg.evaluate("Y.app.showTab('nyq')"); pg.evaluate("Y.app.showSide('fit')"); pg.evaluate("Y.state.setFitMode('global')"); pg.wait_for_timeout(100)
    one = pg.evaluate("(l => [Y.state.S.sel.size, Y.state.S.fitMode, Y.app.fitMode(), l.value, [...l.options].filter(o => o.disabled).map(o => o.value).join(), Y.ui.isOff(document.getElementById('btn-fit')), document.getElementById('btn-fit').title])(document.querySelector('#fit-mode'))")
    print('mode Global chosen, one dataset selected:', one); assert one == [1, 'global', 'single', 'single', 'series,global', False, 'Fit selected datasets (F9)'], one
    pg.evaluate("Y.state.setFitMode('single')")
    pg.evaluate("window._f = Object.assign({}, Y.state.first().fit); Y.state.names().forEach(n => Y.state.setFit(n, false))"); pg.wait_for_timeout(100)
    print('no parameter ticked: Fit disabled %s |' % pg.evaluate("Y.ui.isOff(document.getElementById('btn-fit'))"), pg.get_attribute('#btn-fit', 'title'))
    pg.evaluate("Object.keys(window._f).forEach(n => Y.state.setFit(n, window._f[n]))"); pg.wait_for_timeout(100)
    print('  ticked again: Fit disabled', pg.evaluate("Y.ui.isOff(document.getElementById('btn-fit'))"))
    # Plot labels: the legend off and on again, on the Nyquist plot only
    shown = lambda: pg.evaluate("[Y.plots._plots.nyq.legendHits.length, Y.plots._plots.nyq.visibleSeries().length]")
    before = shown(); plot_option('Plot labels'); pg.wait_for_timeout(200); off = shown(); shot(pg, 'nyq_no_labels')
    plot_option('Plot labels'); pg.wait_for_timeout(200)
    print('Plot labels, [legend entries, curves] on, off, on:', before, off, shown())
    assert before[0] > 0 and off == [0, before[1]] and shown() == before, 'Plot labels'
    # square Nyquist plot: square canvas and frame, centred in the pane; the saved PNG and the report image are square too
    plot_option('Square'); pg.wait_for_timeout(300)
    sq = pg.evaluate("""() => { const p = Y.plots._plots.nyq, b = p.box, h = document.getElementById('nyq-host');
        return { canvas: [p.W, p.H], frame: [Math.round(b.x1 - b.x0), Math.round(b.y1 - b.y0)], host: [h.clientWidth, h.clientHeight], left: p.canvas.offsetLeft,
                 settingsBox: document.getElementById('set_nyqSquare').checked, spans: [+(p.view.x1 - p.view.x0).toPrecision(4), +(p.view.y1 - p.view.y0).toPrecision(4)] }; }""")
    print('square Nyquist:', sq)
    # a point inside the frame: the view may be zoomed, and a point past the frame has no hover tooltip
    tip = pg.evaluate("""() => { const p = Y.plots._plots.nyq, b = p.box, s = p.visibleSeries().find(x => x.hover && x.x.length);
        if (!s) return 'no hoverable series on the Nyquist plot';
        let q = null; for (let i = 0; i < s.x.length && !q; i++) { const r = p._xy(s, i); if (r && r[0] >= b.x0 && r[0] <= b.x1 && r[1] >= b.y0 && r[1] <= b.y1) q = r; }
        if (!q) return 'no point of the first series inside the frame';
        p._hover(q);
        const off = [Math.round(parseFloat(p.tip.style.left) - p.canvas.offsetLeft - q[0]), Math.round(parseFloat(p.tip.style.top) - q[1])];
        p._mouse = null; p._leavePoint(); p.draw();          // no mouse is really there: later steps start without a hover
        return off; }""")
    assert isinstance(tip, list), 'tooltip offset check: ' + str(tip)
    print('  tooltip offset from its point (12, or -(width + 12) near the edge):', tip)
    from PIL import Image as PILImage
    with pg.expect_download() as dl:
        pg.click('#ptools [data-plot-action="png"]')
    print('  PNG size:', PILImage.open(dl.value.path()).size)
    rep = pg.evaluate("""() => new Promise(r => { const im = new Image(); im.onload = () => r([im.naturalWidth, im.naturalHeight]); im.src = Y.plots.imagesFor(Y.state.first(), 560, 360).nyq; })""")
    print('  report Nyquist image:', rep)
    shot(pg, 'f_square')
    plot_option('Square'); pg.wait_for_timeout(200)
    print('  unticked: canvas and margin', pg.evaluate("[Y.plots._plots.nyq.W, Y.plots._plots.nyq.H, Y.plots._plots.nyq.canvas.style.marginLeft || '0']"))
    # ---- the look comes from style.css only: "system" resolved, dataset colours and font sizes follow the variables,
    #      the side panel resets to --side-w, reports stay light while the page is dark
    pg.emulate_media(color_scheme='dark'); pg.evaluate("Y.state.setSetting('theme', 'system')"); pg.wait_for_timeout(150)
    t_dark = pg.evaluate("document.documentElement.dataset.theme")
    pg.emulate_media(color_scheme='light'); pg.wait_for_timeout(150)
    print('theme "system" resolved to: %s in dark, %s in light' % (t_dark, pg.evaluate("document.documentElement.dataset.theme")))
    pg.evaluate("Y.app.showTab('nyq')"); pg.wait_for_timeout(150)
    css = pg.evaluate("""() => { const r = document.documentElement, d = Y.state.S.datasets[0], n = (d.look - 1) % Y.theme.get().series.length + 1, P = Y.plots._plots.nyq;
        const m0 = P.box.x0; r.style.setProperty('--series-' + n, '#ff00ff'); r.style.setProperty('--plot-font-size', '16px'); Y.theme.refresh(); Y.bus.emit('theme'); P.resize();
        const out = { color: Y.plots.color(d), swatch: getComputedStyle(document.querySelector('.ds[data-id="' + d.id + '"] .sw')).backgroundColor, margin: [m0, P.box.x0] };
        r.style.removeProperty('--series-' + n); r.style.removeProperty('--plot-font-size'); Y.theme.refresh(); Y.bus.emit('theme'); P.resize();
        out.back = P.box.x0; return out; }""")
    print('variables decide: dataset colour %s, list square %s, left margin %s -> %s' % (css['color'], css['swatch'], css['margin'], css['back']))
    pg.dblclick('#side-grip'); pg.wait_for_timeout(100)
    print('side panel after double-click: %d px' % pg.evaluate("Math.round(document.querySelector('.side').getBoundingClientRect().width)"))
    pg.evaluate("Y.state.setSetting('theme', 'dark')"); pg.wait_for_timeout(150)
    rl = pg.evaluate("""() => new Promise(res => { const im = new Image(); im.onload = () => { const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
        const x = c.getContext('2d'); x.drawImage(im, 0, 0); res([Array.from(x.getImageData(3, 3, 1, 1).data), /color:#1f2933/.test(Y.report.build([Y.state.first()]))]); };
        im.src = Y.plots.imagesFor(Y.state.first(), 560, 360).nyq; })""")
    print('dark page: report image corner %s, report text in light ink: %s' % (rl[0], rl[1]))
    pg.evaluate("Y.state.setSetting('theme', 'light')")
    # Stop ends a batch of long fits at once (40 000-point spectra, Nelder-Mead: tens of seconds each); the datasets not
    # fitted keep their values, and the workers that were replaced fit normally afterwards
    pg.evaluate("""(() => { const prog = Y.circuit.compile(Y.circuit.parse('R(RQ)(RQ)')), f = Y.dataops.logspace(1e6, 1e-2, 40000), raws = [];
      for (let i = 0; i < 4; i++) { const z = Y.circuit.impedance(prog, f, Float64Array.from([50, 1.2e4, 2e-10, 0.93, 4e4, 6e-7, 0.82]));
        raws.push({ name: 'long_' + i, f: f, zr: z.re, zi: z.im }); }
      Y.state.addDatasets(raws, { selectAll: true }); Y.state.setSetting('method', 'NM'); Y.state.setSetting('maxIter', 65535);
      Y.state.setFitMode('single'); })()""")
    before = pg.evaluate("Y.state.selected().map(d => d.p.R2)")
    pg.evaluate("Y.app.showSide('fit')"); pg.select_option('#fit-mode', 'single'); pg.click('#btn-fit'); pg.wait_for_timeout(1500)
    t0 = time.time(); pg.click('#btn-stop'); pg.wait_for_function('!Y.state.S.busy', timeout=120000); dt = time.time() - t0
    after = pg.evaluate("Y.state.selected().map(d => d.p.R2)")
    print('stop: busy cleared %.2f s after Stop | values of the datasets not fitted unchanged: %s |' % (dt, before == after), status(pg)[:90])
    pg.evaluate("Y.state.setSetting('method', 'TRDL'); Y.state.setSetting('maxIter', 2500); Y.cmd.runCommand('select>>^sofc_6[5-7]0C$')")
    pg.click('#btn-fit'); pg.wait_for_function('!Y.state.S.busy', timeout=60000)
    print('  next fit after the stop:', status(pg)[:70])
    # a project saved with its Log, written in UTF-16 and opened through the file reader: the Log comes back with its
    # dates, without Restore buttons, and the Log kept for the project continues from it
    n_log = pg.evaluate('Y.ui.logEntries().length')
    proj = pg.evaluate('Y.writers.projectJSON(Y.state.S, { log: Y.ui.logEntries() })')
    pg.evaluate("""(t) => { const b = new Uint8Array(2 + 2 * t.length); b[0] = 0xff; b[1] = 0xfe;
        for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); b[2 + 2 * i] = c & 255; b[3 + 2 * i] = c >> 8; }
        window.__proj = new File([b], 'utf16_project.json'); Y.cmd.readFiles([window.__proj], 'project'); }""", proj)
    pg.wait_for_selector('#dlg[open] .primary'); pg.click('#dlg .primary'); pg.wait_for_timeout(300)
    lg = pg.evaluate("[document.querySelectorAll('#log-list li.saved').length, document.querySelector('#log-list li.saved-head span').textContent, "
                     "document.querySelectorAll('#log-list li.saved [data-restore]').length, Y.ui.logEntries().length]")
    print('project with its Log, UTF-16 file: %d lines shown (%s), restore buttons among them %d, Log kept %d lines (%d saved + the opening)' % (lg[0], lg[1], lg[2], lg[3], n_log))
    b.close()
    # ---- zoom, tooltips and masking on the views with two plots, with a real mouse: R(RC) with 1 % of noise, an outlier
    #      at point 20 and three inductive points at the end, so that C′ covers fewer decades than Y′
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1440, 'height': 900}); watch(pg)
    pg.goto('file://' + os.path.join(ROOT, 'index.html')); pg.wait_for_timeout(500)
    pg.evaluate("""() => { Y.state.setModel(Y.circuit.parse('R(RC)')); const f = Array.from({ length: 41 }, (_, i) => Math.pow(10, -1 + i / 8)), raws = [];
      for (const [name, off] of [['two', 0], ['one', 6]]) { const zr = [], zi = [];
        f.forEach((v, k) => { const w = 2 * Math.PI * v * 1e-3; zr.push(10 + 100 / (1 + w * w) + Math.sin(k) + (k === 20 ? off : 0)); zi.push(k > 37 ? 5 : -100 * w / (1 + w * w) - 0.5 + 0.3 * Math.cos(k)); });
        raws.push({ name, f, zr, zi }); }
      Y.state.addDatasets(raws).forEach(d => { Object.assign(d.p, { R1: 10, R2: 100, C1: 1e-5 }); Y.state.invalidate(d); }); }""")
    one, two = [pg.evaluate('n => Y.state.S.datasets.find(d => d.name === n).id', n) for n in ('one', 'two')]
    def select(*ids): pg.evaluate('ids => Y.state.selectIds(ids)', list(ids)); pg.wait_for_timeout(100)
    def open_view(tab, auto=True): pg.evaluate("([t, a]) => { Y.app.showTab(t); Y.state.setSetting('plotAuto', a); }", [tab, auto]); pg.wait_for_timeout(150)
    def xrange(k): return pg.evaluate('k => { const v = Y.plots._plots[k].view; return [v.x0, v.x1]; }', k)
    def auto(): return pg.evaluate("[Y.state.S.settings.plotAuto, JSON.parse(localStorage.getItem('yappari.settings') || '{}').plotAuto !== false]")
    def spot(k, x, y): return pg.evaluate("([k, x, y]) => { const p = Y.plots._plots[k], r = p.canvas.getBoundingClientRect(), b = p.box; return [r.left + b.x0 + x * (b.x1 - b.x0), r.top + b.y0 + y * (b.y1 - b.y0)]; }", [k, x, y])
    def point(k, i): return pg.evaluate("([k, i]) => { const p = Y.plots._plots[k], r = p.canvas.getBoundingClientRect(), s = p.series.find(s => s.ds && !s.masked), q = p._xy(s, i); return q && [r.left + q[0], r.top + q[1]]; }", [k, i])
    def wheel(k, dx, dy): pg.mouse.move(*spot(k, 0.5, 0.5)); pg.mouse.wheel(dx, dy)
    def box(a, c): pg.mouse.move(*a); pg.mouse.down(); pg.mouse.move(*c, steps=4); pg.mouse.up(); pg.wait_for_timeout(200)
    def near(u, v): return all(abs(s - t) < 0.02 for s, t in zip(u, v))      # decades: the mouse moves by whole pixels
    # a sideways swipe, and a zoom on an empty plot, change nothing
    select(one); open_view('nyq'); v = xrange('nyq'); wheel('nyq', 80, 0); wheel('nyq', 60, -10); pg.wait_for_timeout(200)
    assert xrange('nyq') == v and auto() == [True, True], 'a sideways swipe zoomed or turned Autoscale off'
    select(); wheel('nyq', 0, -100); open_view('zr'); wheel('zr', 0, -100); pg.wait_for_timeout(200)
    assert auto() == [True, True], 'a zoom on an empty plot turned Autoscale off'
    # the wheel turned while the pointer crosses from one plot to the other: ten steps count
    select(one); full = xrange('zr'); mid, k10 = sum(full) / 2, 2.718281828459045 ** -1.5
    for i in range(10): wheel('zr' if i < 4 else 'zrRes', 0, -100); pg.wait_for_timeout(30)
    pg.wait_for_timeout(250); want = [mid + (x - mid) * k10 for x in full]
    print('wheel over Zr, then over its residuals: log f %.2f to %.2f, wanted %.2f to %.2f' % tuple(xrange('zr') + want))
    assert near(xrange('zr'), want) and near(xrange('zrRes'), want) and auto() == [False, False], 'steps of the wheel were lost between two plots'
    # a press on the other plot, then a redraw, 30 ms after a step (timed in the page: the pause that ends a zoom is 120 ms);
    # with Autoscale off before, as turning it off redraws the view by itself
    open_view('zr'); open_view('zr', False)
    v, w = pg.evaluate("""async () => { const P = Y.plots._plots, x = k => [P[k].view.x0, P[k].view.x1], wait = ms => new Promise(r => setTimeout(r, ms));
      const send = (k, type, o) => { const c = P[k].canvas, r = c.getBoundingClientRect(); c.dispatchEvent(new (type === 'wheel' ? WheelEvent : MouseEvent)(type, Object.assign({ clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, bubbles: true, cancelable: true }, o))); };
      const full = x('zr'); send('zr', 'wheel', { deltaY: -100 }); const v = x('zr'); await wait(30); send('zrRes', 'mousedown'); send('zrRes', 'mouseup'); Y.bus.emit('stats'); await wait(300);
      return [v[0] > full[0] ? v : null, [x('zr'), x('zrRes')]]; }""")
    assert v and near(w[0], v) and near(w[1], v), 'a redraw right after a zoom step undid it'
    # the tooltip under a resting mouse stays through a redraw
    open_view('zr'); lost = []
    for i in range(2, 38, 5):
        pg.mouse.move(*point('zr', i)); pg.wait_for_timeout(60); s0 = pg.evaluate('!Y.plots._plots.zr.tip.hidden')
        pg.evaluate("Y.bus.emit('stats')"); pg.wait_for_timeout(60)
        if not s0 or pg.evaluate('Y.plots._plots.zr.tip.hidden'): lost.append(i)
    print('tooltips lost at a redraw of Zr:', lost)
    assert not lost, 'the tooltip of a point under the mouse disappeared at a redraw'
    # an outlier masked from the residual plot; a click on the legend of the plot above does not count
    open_view('zr'); q = point('zrRes', 20); box([q[0] + 30, q[1] + 25], [q[0] - 30, q[1] - 8])
    for _ in range(2):
        h = pg.evaluate("() => { const p = Y.plots._plots.zr, r = p.canvas.getBoundingClientRect(), h = p.legendHits.find(h => h.group === 'fit'); return [r.left + h.x0 + 10, r.top + (h.y0 + h.y1) / 2]; }")
        pg.mouse.click(*h); pg.wait_for_timeout(350)
    pg.evaluate("Y.cmd.runCommand('mask')"); pg.wait_for_timeout(200)
    print('mask from the residual plot:', status(pg)); shot(pg, 'g_mask_residuals')
    assert status(pg).startswith('Masked 1 point in 1 dataset.') and pg.evaluate('[...Y.state.first().mask].indexOf(1)') == 20, 'mask from the residual plot'
    # a dataset hidden in the legend is masked too, and the message says so
    pg.evaluate("Y.cmd.runCommand('unmask')"); select(one, two); open_view('zr')
    h = pg.evaluate("id => { const p = Y.plots._plots.zr, r = p.canvas.getBoundingClientRect(), h = p.legendHits.find(h => h.group === id); return [r.left + h.x0 + 10, r.top + (h.y0 + h.y1) / 2]; }", two)
    pg.mouse.click(*h); pg.wait_for_timeout(350); box(spot('zr', 0.3, 0.02), spot('zr', 0.5, 0.98))
    pg.evaluate("Y.cmd.runCommand('mask')"); pg.wait_for_timeout(200)
    print('mask with a dataset hidden in the legend:', status(pg)); shot(pg, 'g_mask_hidden')
    assert 'The command acts on every selected dataset, here also on ' in status(pg), 'the message does not name the hidden dataset'
    # a zoom outlasts a double-click and a new zoom in another view
    pg.evaluate("Y.cmd.runCommand('unmask')"); select(one); open_view('zr'); box(spot('zr', 0.3, 0.2), spot('zr', 0.7, 0.8)); v = xrange('zr')
    open_view('nyq', False); pg.mouse.dblclick(*spot('nyq', 0.5, 0.5)); pg.wait_for_timeout(350); on = auto(); box(spot('nyq', 0.2, 0.2), spot('nyq', 0.8, 0.8)); off = auto()
    pg.evaluate("Y.app.showTab('zr')"); pg.wait_for_timeout(150)
    print('zoom of Zr after a double-click and a zoom on Nyquist: log f %.2f to %.2f, before %.2f to %.2f' % tuple(xrange('zr') + v))
    assert on == [True, True] and off == [False, False] and xrange('zr') == v, 'Autoscale turned on for a moment in another view undid a zoom'
    # also in the view shown last, when that happens in a tab without plots
    pg.evaluate("Y.app.showTab('model')")
    for a in (True, False): pg.evaluate("a => Y.state.setSetting('plotAuto', a)", a); pg.wait_for_timeout(100)
    pg.evaluate("Y.app.showTab('zr')"); pg.wait_for_timeout(150)
    print('the same after Autoscale was on for a moment in the Model tab: log f %.2f to %.2f' % tuple(xrange('zr')))
    assert xrange('zr') == v, 'a view drawn behind the Model tab lost its zoom'
    # limits taken from other data when a view is shown again fit a window made narrower meanwhile
    open_view('nyq'); open_view('zr'); select(two); open_view('zr', False); pg.set_viewport_size({'width': 900, 'height': 900}); pg.wait_for_timeout(200); open_view('nyq', False)
    seen = pg.evaluate('''() => { const p = Y.plots._plots.nyq, b = p.box, s = p.series.find(s => s.ds), q = Array.from(s.x, (x, i) => p._xy(s, i));
      return [q.filter(([x, y]) => x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1).length, q.length]; }''')
    print('Nyquist shown again in a narrower window: %d of %d points in the frame' % tuple(seen)); shot(pg, 'g_nyq_narrower')
    assert seen[0] == seen[1] > 0, 'the Nyquist limits do not fit the window'
    pg.set_viewport_size({'width': 1440, 'height': 900}); pg.wait_for_timeout(200); open_view('zr', False)
    # a project opened with Autoscale off comes in its own limits
    pg.evaluate("""() => { const d = JSON.parse(Y.writers.projectJSON(Y.state.S)); d.datasets.forEach(s => ['zr', 'zi'].forEach(k => { s[k] = s[k].map(v => 1e4 * v); })); Y.state.loadProject(d); }"""); pg.wait_for_timeout(200)
    top = pg.evaluate('Y.plots._plots.zr.view.y1'); print('project opened with Autoscale off: %s, Zr up to %.3g' % (not auto()[0], top))
    assert not auto()[0] and top > 1e6, 'a project opened with Autoscale off kept the limits of the earlier data'
    # ---- Settings and Parameters after Undo: the limits and shared ticks in use, and the dataset shown before.
    #      Three datasets with limits of their own; a project of four is opened, some are selected, then undone
    pg = b.new_page(viewport={'width': 1440, 'height': 900}, has_touch=True); watch(pg)
    pg.goto('file://' + os.path.join(ROOT, 'index.html')); pg.wait_for_timeout(300)
    pg.evaluate("""() => { const S = Y.state.S, f = Array.from({ length: 21 }, (_, k) => 10 ** (5 - k / 4)), num = (a, b) => Math.abs(a - b) <= 1e-4 * b;
      const raw = n => ({ name: n, f, zr: f.map(x => 10 + 100 / (1 + (x / 100) ** 2)), zi: f.map(x => -100 * (x / 100) / (1 + (x / 100) ** 2)) });
      const each = v => ({ R1: v, R2: v, C1: v });
      window.file = { format: 'yappari-js-project', version: 4, units: { f: 'Hz', Z: 'Ohm' }, settings: {}, elements: {}, model: { cdc: 'R(RC)', limits: { R1: { min: 7, max: 70 }, R2: { min: 1, max: 1e6 }, C1: { min: 1e-9, max: 1 } }, shared: { R1: true, R2: false, C1: true } }, datasets: ['p1', 'p2', 'p3', 'p4'].map(n => ({ read: null, mask: f.map(() => 0), sr: null, si: null, p: { R1: 10, R2: 100, C1: 1e-3 }, fit: each(true), stats: null, ...raw(n) })) };
      Y.state.setModel(Y.circuit.parse('R(RC)')); Y.state.addDatasets(['a', 'b', 'c'].map(raw));
      Y.state.setLimit('R1', 'min', 2); Y.state.setLimit('R1', 'max', 20); Y.bus.emit('model'); Y.state.setShared('C1', false);
      // where the limits table differs from the limits, shared flags and units in use; its limits of R1 and shared ticks; the dataset shown in Parameters
      window.seen = () => { const ds = Y.state.first(), rows = [...document.querySelectorAll('#limits tbody tr')], out = [];
        S.model.prog.params.forEach((q, i) => { const L = S.model.limits[q.name], v = s => rows[i].querySelector(s), u = v('small').textContent;
          if (rows[i].dataset.name !== q.name || !num(+v('[data-lim=min]').value, L.min) || !num(+v('[data-lim=max]').value, L.max)) out.push('limits of ' + q.name);
          if (v('[data-shared]').checked !== !!S.model.shared[q.name]) out.push('shared ' + q.name);
          if (u !== q.unit || ds && u !== document.querySelector('#param-list [data-name=' + q.name + '] .pu').textContent) out.push('unit of ' + q.name + ', ' + u); });
        return [out.join('; '), [...rows[0].querySelectorAll('[data-lim]')].map(e => e.value).join(' to ') + ' ' + rows[0].querySelector('small').textContent + ', shared ' + rows.filter(r => r.querySelector('[data-shared]').checked).map(r => r.dataset.name).join('+'), document.getElementById('param-ds').textContent]; }; }""")
    n = 0
    for how in ('undo', 'restore'):
        for before, shown in (('', ''), ('a', 'a'), ('ac', 'a'), ('ac', 'c')):
            for then in (0, 1, 4):
                r = pg.evaluate("""([how, before, shown, then]) => { const S = Y.state.S, ids = l => l.map(d => d.id);
                  Y.state.selectIds(ids(S.datasets.filter(d => before.includes(d.name)))); if (shown === 'c') document.getElementById('param-next').click();
                  const r = [seen()], id = Y.history.take('opening a project', { settings: true }); Y.state.loadProject(file); r.push(seen());
                  Y.state.selectIds(ids(S.datasets.slice(0, then))); if (how === 'undo') Y.cmd.undo(); else Y.history.restore(id); return r.concat([seen()]); }""", [how, before, shown, then])
                own = ['', '2 to 20 Ω, shared R1+R2', shown]; n += 1
                assert r == [own, ['', '7 to 70 Ω, shared R1+C1', 'p1'], own], 'Settings or Parameters after %s, %r selected and %r shown before, %d when undone: %s' % (how, before, shown, then, r)
    # the table stays right when a dataset is deleted, when the unit of Z is corrected (the limits stay), and when a limit or a shared tick is changed
    table = pg.evaluate("""() => { const S = Y.state.S, r = [], pick = l => { Y.state.selectIds(l.map(d => d.id)); r.push(seen()); }, [a, b, c] = S.datasets;
      pick([]); pick([a]); Y.state.removeDatasets([a.id]); r.push(seen()); S.datasets.unshift(a); Y.bus.emit('datasets'); pick([a, b]); document.getElementById('param-next').click(); r.push(seen());
      Y.state.correctReadUnit(b, Y.units.parse('Ohm.cm'), { A: 1, L: 0.2 }); Y.bus.emit('data'); r.push(seen());
      const max = document.querySelector('#limits [data-lim=max]'); max.value = '30'; max.dispatchEvent(new Event('change', { bubbles: true })); r.push(seen());
      document.querySelector('#limits [data-shared]').click(); r.push(seen()); Y.state.setModel(S.model.tree); r.push(seen()); return r; }""")
    print('limits table right after %d Undos and restores of an opened project; with the dataset shown:' % n, [u[1:] for u in table])
    assert table == [['', '2 to 20 Ω, shared R1+R2', d] for d in ('', 'a', '', 'a', 'b', 'b')] + [['', '2 to 30 Ω, shared R1+R2', 'b']] + [['', '2 to 30 Ω, shared R2', 'b']] * 2, table
    # without a selected dataset Parameters shows the start values for new datasets: after one is changed, undone, loaded with the settings, or all are reset
    start = pg.evaluate("""() => { const r = [], el = document.querySelector('#ef_R_0_def'), look = () => r.push([+document.querySelector('#param-list [data-name=R1] .pv').value, Y.paramDefault('R', 0).def].join()); Y.state.selectIds([]); look();
      el.value = '123'; el.dispatchEvent(new Event('change', { bubbles: true })); look(); Y.cmd.undo(); look(); Y.elementOverrides = { R: [{ def: 50 }] }; Y.bus.emit('settings', '*'); look(); document.getElementById('elem-reset').click(); return r; }""")
    pg.click('#dlg .primary'); pg.wait_for_timeout(100); start.append(pg.evaluate("+document.querySelector('#param-list [data-name=R1] .pv').value + ',' + Y.paramDefault('R', 0).def"))
    assert start == ['100,100', '123,123', '100,100', '50,50', '100,100'], 'start values in Parameters and in use: %s' % start
    # with a real mouse: all selected, → to the third, one step of the wheel on R1, and Undo in the Model tab
    pg.evaluate("Y.state.S.datasets.forEach((d, i) => { d.p.R1 = 5 * (i + 1); }); Y.state.selectAll(); Y.app.showSide('params')"); pg.click('#param-next'); pg.click('#param-next')
    look = lambda: [pg.inner_text('#param-ds'), pg.input_value('#param-list [data-name="R1"] .pv')]
    was = look(); pg.hover('#param-list [data-name="R1"] .pv'); pg.mouse.wheel(0, -100); pg.wait_for_timeout(100); step = look()
    pg.click('[data-tab="model"]'); pg.click('#node-undo'); pg.wait_for_timeout(100); print('shown in Parameters: %s, after the wheel %s, after Undo %s' % (was, step, look()))
    assert was == ['c', '15'] == look() and step == ['c', '15.3'], 'Undo changed the dataset shown in Parameters'
    # the circuit drawing after an edit undone in another tab: at its full size, with nothing selected and no message about the circuit undone
    def drawing(): pg.wait_for_timeout(100); return pg.evaluate("[Math.round(document.getElementById('schematic').getBoundingClientRect().width), Y.state.S.model.cdc, (/^Selected [^.]*/.exec(document.getElementById('model-hint').textContent) || [null])[0], document.getElementById('cdc-msg').textContent]")
    pg.click('#schematic-box', position={'x': 4, 'y': 4}); full = drawing()[0]; undone = []
    for how in ('Data menu', 'command', 'Log'):
        for edit in ('#palette [data-kind="L"]', '#node-clear'):
            pg.click(edit); pg.click('[data-tab="log"]')
            if how == 'Data menu': pg.click('[data-menu="data"]'); pg.locator('#menu-pop button', has_text='Undo the last command').click()
            elif how == 'command': pg.fill('#cmdline', 'undo'); pg.press('#cmdline', 'Enter')
            else: pg.locator('#log-list [data-restore]').first.click()
            pg.click('[data-tab="model"]'); undone.append(drawing())
    print('circuit drawing, %d px wide, after edits undone in the Log tab:' % full, undone)
    assert full > 300 and undone == [[full, 'R1(R2C1)', None, '']] * 6, 'the circuit drawing after an Undo in another tab'
    # Undo in the Model tab itself: an element stays selected when the circuit does not change
    pg.click('#schematic .el[data-path="0"]'); pg.hover('#param-list [data-name="R1"] .pv'); pg.mouse.wheel(0, -100); pg.wait_for_timeout(100); pg.click('#node-undo'); kept = [drawing()]
    pg.click('#palette [data-kind="L"]'); pg.click('#node-undo'); kept.append(drawing())
    assert kept == [[full, 'R1(R2C1)', 'Selected R1', 'Undone.'], [full, 'R1(R2C1)', None, 'Undone.']], kept
    # the tables of limits and start values from the keyboard: the focus stays on a tick, and a refused value in its field with its error.
    # While a fit runs, a field shows the value in use again, and keeps the focus too
    pg.click('[data-tab="params"]'); tick = '#limits tr[data-name="R2"] [data-shared]'; keys, busy = [], []; pg.fill('#lim_R1_max', '-5'); pg.press('#lim_R1_max', 'Enter'); pg.focus(tick)
    for key in ('Space', 'Space', 'Tab'):
        pg.keyboard.press(key); keys.append(pg.evaluate("""s => { const m = document.getElementById('lim_R1_max'), e = document.getElementById('lim_R1_max_err');
          return [document.activeElement.getAttribute('aria-label'), document.querySelector(s).checked, Y.state.S.model.shared.R2, m.value, m.getAttribute('aria-invalid'), e && e.textContent]; }""", tick))
    bad = ['-5', 'true', 'Must be above the minimum, 2.']
    assert keys == [['R2 shared in the global fit', False, False] + bad, ['R2 shared in the global fit', True, True] + bad, ['C1 minimum', True, True] + bad], keys
    pg.evaluate('Y.state.setBusy(true)')
    for sel in ('#lim_R1_max', '#ef_R_0_def', tick, '#elem-defaults tr[data-kind="R"] [data-ef="fit"]'):
        if sel.startswith(('#lim_', '#ef_')): pg.fill(sel, '44'); pg.press(sel, 'Enter')
        else: pg.focus(sel); pg.keyboard.press('Space')
        busy.append(pg.evaluate("s => { const e = document.querySelector(s); return [e.type === 'checkbox' ? e.checked : e.value, e === document.activeElement, e.getAttribute('aria-invalid')]; }", sel) + [status(pg)])
        pg.evaluate("Y.ui.toast('ok', 'info')")
    pg.evaluate('Y.state.setBusy(false)')
    print('limits table from the keyboard:', keys, '\n  during a fit:', busy)
    assert busy == [[v, True, None, 'A fit is running. Wait for it to finish or press Stop.'] for v in ('30', '100', True, True)], busy
    # a minimum refused, then another value of its row accepted: the row shows what is in use, and the same minimum typed again is accepted
    rows = []
    for first, then, use in (('#lim_R1_min', '#lim_R1_max', 'Y.state.S.model.limits.R1.min'), ('#ef_R_0_min', '#ef_R_0_def', "Y.paramDefault('R', 0).min")):
        built = pg.evaluate(use)
        for sel, v in ((first, '200'), (then, '300'), (first, '200')):
            pg.fill(sel, v); pg.press(sel, 'Enter')
            rows.append(pg.evaluate("([s, t]) => { const e = document.querySelector(s), m = document.getElementById(s.slice(1) + '_err'); return [+e.value, +document.querySelector(t).value, e.getAttribute('aria-invalid'), m && m.textContent]; }", [first, then]) + [pg.evaluate(use)])
        rows[-3:] = [['minimum in use kept' if x == built else x for x in r] for r in rows[-3:]]
    print('a minimum refused, another value of the row accepted, the minimum again:', rows)
    kept = 'minimum in use kept'
    assert rows == [[200, 30, 'true', 'Must be below the maximum, 30.', kept], [kept, 300, None, None, kept], [200, 300, None, None, 200],
                    [200, 100, 'true', 'The start value must lie between min and max.', kept], [kept, 300, None, None, kept], [200, 300, None, None, 200]], rows
    # the Fit tick of the row leaves the numbers as they are, so a refused one stays with its error
    fit = '#elem-defaults tr[data-kind="R"] [data-ef="fit"]'; pg.fill('#ef_R_0_def', '1'); pg.press('#ef_R_0_def', 'Enter'); pg.focus(fit); pg.keyboard.press('Space')
    ticked = pg.evaluate("[document.querySelector('#ef_R_0_def').value, document.querySelector('#ef_R_0_def').getAttribute('aria-invalid'), document.querySelector('#ef_R_0_def_err').textContent, Y.paramDefault('R', 0).def, Y.paramDefault('R', 0).fit]")
    assert ticked == ['1', 'true', 'The start value must lie between min and max.', 300, False], ticked; pg.keyboard.press('Space')
    # a press or a tap on a tick that also ends the typing in a field: an error line that comes, goes or changes may not move the rows before the release, or the click is lost
    clicks = []
    for how in ('press', 'long press', 'tap'):
        for case, wrong, sel, v in (('refused', None, '#lim_R1_max', '1'), ('refused for another reason', 'abc', '#lim_R1_min', '1e6'), ('corrected', '1e6', '#lim_R1_min', '210'), ('the other limit accepted', '1e6', '#lim_R1_max', '400')):
            pg.evaluate("Object.assign(Y.state.S.model.limits.R1, { min: 200, max: 300 }); Y.bus.emit('model')")
            if wrong: pg.fill('#lim_R1_min', wrong); pg.press('#lim_R1_min', 'Enter')
            pg.fill(sel, v); was = pg.is_checked(tick); box = pg.locator(tick).bounding_box(); x, y = box['x'] + 7, box['y'] + 7
            if how == 'tap': pg.touchscreen.tap(x, y)
            else:
                pg.mouse.move(x, y); pg.mouse.down(); pg.wait_for_timeout(120 if how == 'long press' else 0)
                assert pg.locator(tick).bounding_box() == box and pg.get_attribute(sel, 'aria-invalid') == ('true' if case.startswith('refused') else None), 'the rows moved during a %s, or the field is not marked at once: %s' % (how, case)
                pg.mouse.up()
            pg.wait_for_function("!document.querySelector('.field-err.coming, .field-err.going')", timeout=3000)
            clicks.append([how, case, pg.is_checked(tick) != was] + pg.evaluate("[['min', 'max'].map(k => Y.state.S.model.limits.R1[k] + ' ' + document.getElementById('lim_R1_' + k).value).join(', '), [...document.querySelectorAll('#limits .field-err')].filter(e => e.offsetHeight > 9).map(e => e.id + ': ' + e.textContent).join()]"))
    print('clicks on a tick that end the typing in a field:', clicks)
    assert clicks == [[how, case, True, *shown] for how in ('press', 'long press', 'tap') for case, *shown in (('refused', '200 200, 300 1', 'lim_R1_max_err: Must be above the minimum, 200.'), ('refused for another reason', '200 1e6, 300 300', 'lim_R1_min_err: Must be below the maximum, 300.'), ('corrected', '210 210, 300 300', ''), ('the other limit accepted', '200 200, 400 400', ''))], clicks
    # after a key the line has its room at once, also when the release of a button was not seen (outside of the window)
    late = pg.evaluate("""() => { const e = document.getElementById('lim_R1_min'), key = v => { e.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); e.value = v; e.dispatchEvent(new Event('change', { bubbles: true })); return [...document.querySelectorAll('#limits .field-err')].map(l => l.className + ' ' + (l.offsetHeight > 9)).join(); };
      document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); return [key('1e6'), key('200')]; }""")
    assert late == ['field-err true', ''], late
    assert pg.eval_on_selector_all('#param-list .pn', 'l => l.map(e => e.title)') == ['Resistor, R', 'Resistor, R', 'Capacitor, C'], 'tooltips of the parameter names'
    b.close()
    # ---- units, from the file to the files written: Z always in Ω, with the question about Ω·cm² and Ω·cm, the unit corrected in the dialog, saved and read back, kept in a project
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1440, 'height': 900}); watch(pg)
    pg.goto('file://' + os.path.join(ROOT, 'index.html')); pg.wait_for_timeout(300)
    files = "l => { window.reading = Y.cmd.readFiles(l.map(([n, t]) => new File([t], n)), 'auto'); }"
    done = lambda: pg.evaluate('async () => { await window.reading; }')
    drop = lambda name, text: pg.evaluate(files, [[name, text]]) or done()
    said = lambda n: pg.evaluate("n => Y.ui.logEntries().slice(-n).map(e => e.kind + ': ' + e.msg)", n)
    sets = lambda of: pg.evaluate("l => (l === 'selected' ? Y.state.selected() : Y.state.S.datasets).map(d => [d.name, +d.zr[0].toPrecision(6), Y.state.unitNote(d)])", of)
    first = lambda: sets('selected')
    def convert(asked, button, fields={}):
        """The question Convert Z to Ω that a reading asks: check its text and its fields, fill, press a button, and wait for the end of the reading."""
        pg.wait_for_selector('#dlg[open] .primary'); dlg = pg.locator('#dlg')
        text = [pg.inner_text('#dlg .intro'), pg.eval_on_selector_all('#dlg [data-key]', 'l => l.filter(e => !e.closest("[hidden]")).map(e => e.dataset.key + "=" + e.value).join(" ")')]; assert text == asked, text
        for label, v in fields.items(): dlg.get_by_label(label).fill(v)
        shot(pg, 'units_convert_' + button.lower()); dlg.get_by_role('button', name=button, exact=True).click(); done()
    points = '1000,10,-5\n100,20,-8\n10,30,-2\n'
    drop('plain.csv', 'freq,Zr,Zi\n' + points); r = said(1)
    assert r == ['ok: Read 1 dataset (3 points) from 1 file: plain_0. Z read as Ω and f as Hz, as the file names no usable unit. Format: table with column headers.'], r
    # values in Ω·cm²: the area is asked; an empty field is refused in place
    pg.evaluate(files, [['area.csv', 'freq/Hz,Zr/mOhm.cm2,Zi/mOhm.cm2\n' + points]]); pg.wait_for_selector('#dlg[open] .primary'); pg.click('#dlg .primary')
    assert pg.inner_text('#dlg .field-err') == 'Enter a number.' and pg.evaluate('document.activeElement.dataset.key') == 'A', pg.inner_text('#dlg')
    # numbers far beyond any real ones are refused there, too, and the line goes with the next answer that is refused for another reason
    for v, why in (('1e200', 'Z would be multiplied by 1.0e-200. Check the exponents of the numbers.'), ('-1', 'Enter a positive number.'), ('1e-99', 'Z would be multiplied by 1.0e+99. Check the exponents of the numbers.')):
        pg.fill('#dlg [data-key="A"]', v); pg.click('#dlg .primary'); pg.wait_for_function("!document.querySelector('.field-err.coming, .field-err.going')")
        assert pg.locator('#dlg .field-err').all_inner_texts() == [why] and pg.evaluate('[document.activeElement.dataset.key, document.activeElement.getAttribute("aria-invalid")]') == ['A', 'true'], pg.inner_text('#dlg')
    shot(pg, 'units_convert_refused'); pg.fill('#dlg [data-key="A"]', '')
    convert(['Z of area_0 is in mΩ·cm², and the program works in Ω. Give the electrode area. Cancel leaves out what is in this unit.', 'A='], 'Convert', {'Electrode area A': '2'}); r = said(1)
    assert r == ['ok: Read 1 dataset (3 points) from 1 file: area_0. Z in Ω (mΩ·cm² in the file, with A = 2 cm²). Format: table with column headers.'] and status(pg) == r[0][4:], (r, status(pg))
    # Cancel leaves out the file in Ω·cm, and the one in Ω dropped with it is read
    pg.evaluate(files, [['rho.csv', 'freq/Hz,Zr/kOhm.cm,Zi/kOhm.cm\n' + points], ['half.csv', 'freq/Hz,Zr/kOhm,Zi\n' + points]])
    convert(['Z of rho_0 is in kΩ·cm, and the program works in Ω. Give the electrode area and the thickness. Cancel leaves out what is in this unit.', 'A= L='], 'Cancel'); r = said(3); print('question cancelled:', r)
    assert r[0].startswith('ok: Read 1 dataset (3 points) from 1 file: half_0. ') and r[1:] == ['warn: rho_0 was not read, as Z is in Ω·cm and no electrode area and thickness were given to convert it to Ω. Read the file again to give them.',
        'warn: half.csv: Only the column "Zr/kOhm" names a unit, kΩ: it was used for the column "Zi" too.'], r
    # the Log has every message, the status bar the last one and their number
    assert status(pg) == '3 messages about this reading, see Log. The last: ' + r[2][6:], status(pg)
    drop('admittance.csv', 'freq/Hz,Yr/S,Yi/S\n' + points); r = said(1); assert r[0].startswith('err: ') and 'name an admittance' in r[0], r
    assert [x[:2] for x in sets('all')] == [['half_0', 10000], ['area_0', 0.005], ['plain_0', 10]], sets('all')
    # the list says in the tooltip of the name how the values became Ω, and has a mark only for a correction factor
    pg.evaluate("Y.app.showSide('datasets')"); rows = pg.eval_on_selector_all('#ds-list [role="option"]', 'l => l.map(e => [e.textContent.trim(), e.querySelector(".nm").title])'); print('list with units:', rows)
    assert rows == [['half_0', 'half_0, 3 points. Z in Ω; converted from kΩ.'], ['area_0', 'area_0, 3 points. Z in Ω; converted from mΩ·cm² with A = 2 cm².'],
                    ['plain_0', 'plain_0, 3 points. Z in Ω; the file names no usable unit, so the values were read as Ω.']], rows
    shot(pg, 'units_list')
    def unit_dialog(unit=None, fields={}, meanwhile=None):
        """Data, Correct unit of Z: choose, apply, and return the last message."""
        pg.click('[data-menu="data"]'); pg.locator('#menu-pop button', has_text='Correct unit of Z').click(); pg.wait_for_selector('#dlg[open] .primary')
        if unit: pg.locator('#dlg').get_by_label('Unit of the values read').select_option(label=unit)
        for label, v in fields.items(): pg.locator('#dlg').get_by_label(label).fill(v)
        if unit and not meanwhile: shot(pg, 'units_dialog')
        if meanwhile: pg.evaluate(meanwhile)
        pg.click('#dlg .primary'); pg.wait_for_timeout(100); return status(pg)
    pg.evaluate("Y.state.setModel(Y.circuit.parse('R(RC)')); Y.state.selectIds([Y.state.S.datasets[2].id]); Y.state.setParam('R1', 7)")
    # the unit of the values read, corrected, and corrected again: it always refers to the numbers of the file, Z stays in Ω, and the parameters follow
    seen = []; area = {'Electrode area A': '2'}
    for unit, sizes in (('kΩ', {}), ('mΩ·cm²', area), ('Ω·cm', {'Electrode area A': '2', 'Thickness L': '0.1'}), ('Ω', {'Correction factor k': '1.5'}), ('Ω', {'Correction factor k': '1'})):
        unit_dialog(unit, sizes); seen.append(first()[0][1:] + [pg.evaluate("+Y.state.first().p.R1.toPrecision(6)")])
    print('unit set by hand:', seen); by_hand = 'Z in Ω; unit set by hand, the values read are in '
    assert seen == [[10000, by_hand + 'kΩ', 7000], [0.005, by_hand + 'mΩ·cm², converted with A = 2 cm²', 0.0035], [0.5, by_hand + 'Ω·cm, converted with A = 2 cm² and L = 0.1 cm', 0.35],
                    [15, by_hand + 'Ω; multiplied by the correction factor 1.5', 10.5], [10, by_hand + 'Ω', 7]], seen
    # the area of the file alone can be corrected, and nothing changes when the selection changed while the dialog was open
    pg.evaluate("Y.state.selectIds([Y.state.S.datasets[1].id])"); r = unit_dialog(fields={'Electrode area A': '4'}); assert first()[0][1:] == [0.0025, 'Z in Ω; converted from mΩ·cm² with A = 4 cm²'], (r, first())
    was = sets('all'); r = unit_dialog('kΩ', meanwhile="Y.state.selectAll()"); assert r == 'The selected datasets changed while the dialog was open, so nothing was done. Run the command again.' and sets('all') == was, r
    # Save data writes a file that names every unit, all in Ω, and the file read back gives the same values; a correction factor is in the file, too
    pg.evaluate("Y.state.selectIds([Y.state.S.datasets[0].id])"); unit_dialog(fields={'Correction factor k': '2'}); pg.evaluate("Y.state.selectAll()"); assert pg.inner_text('.ds .du') == '×2'
    pg.click('[data-menu="file"]'); pg.locator('#menu-pop button', has_text='Save data of selected').click(); pg.wait_for_selector('#dlg[open] .primary')
    with pg.expect_download() as d: pg.click('#dlg .primary')
    text = Path(d.value.path()).read_text(encoding='utf-8'); heads = [l for l in text.splitlines() if l.startswith('freq')]; print('headings saved:', [h[:44] for h in heads])
    assert len(heads) == 3 and all('Zr/Ohm\t' in h and 'Zi/Ohm\t' in h for h in heads) and text.count('#normalization') == 1 and '#normalization factor k=2' in text, heads
    was = sets('all'); drop('saved.txt', text); back = sets('all'); assert len(back) == 6 and [x[:2] for x in back[:3]] == [x[:2] for x in was] and back[0][2] == 'Z in Ω; as named in the file; multiplied by the correction factor 2', (was, back)
    # Enter in the field of the question converts, too
    pg.evaluate("Y.state.clearAll()"); pg.evaluate(files, [['cell.csv', 'freq/Hz,Zr/Ohm.cm2,Zi/Ohm.cm2\n' + points]]); pg.wait_for_selector('#dlg[open] .primary')
    pg.keyboard.type('2.5'); pg.keyboard.press('Enter'); done(); assert sets('all') == [['cell_0', 4, 'Z in Ω; converted from Ω·cm² with A = 2.5 cm²']], sets('all')
    # two readings with a question each, and a project behind them: the dialogs come one after the other, and none is lost; a dialog that the browser closes itself counts as cancelled
    pg.evaluate("Y.state.clearAll()"); pg.evaluate("""l => { window.reading = Promise.all(l.map(([n, t]) => Y.cmd.readFiles([new File([t], n)], 'auto'))); }""",
        [['one.csv', 'freq/Hz,Zr/Ohm.cm2,Zi/Ohm.cm2\n' + points], ['two.csv', 'freq/Hz,Zr/Ohm.cm,Zi/Ohm.cm\n' + points], ['three.csv', 'freq/Hz,Zr/Ohm.cm2,Zi/Ohm.cm2\n' + points], ['four.csv', 'freq/Hz,Zr/kOhm.cm2,Zi/kOhm.cm2\n' + points]])
    asked = []
    for close in (False, False, True, False):
        pg.wait_for_function("w => { const i = document.querySelector('#dlg[open] .intro'); return i && i.textContent !== w; }", arg=asked[-1] if asked else ''); asked.append(pg.inner_text('#dlg .intro')); assert pg.evaluate('document.activeElement.dataset.key') == 'A', asked
        if close: pg.evaluate("document.getElementById('dlg').close()"); continue
        for key in ('A', 'L'):
            if pg.locator('#dlg [data-key="%s"]' % key).count(): pg.fill('#dlg [data-key="%s"]' % key, '2')
        pg.click('#dlg .primary')
    done(); print('questions one after the other:', [a.split(',')[0] for a in asked], sets('all'))
    assert [a.split(',')[0] for a in asked] == ['Z of one_0 is in Ω·cm²', 'Z of two_0 is in Ω·cm', 'Z of three_0 is in Ω·cm²', 'Z of four_0 is in kΩ·cm²'] and sorted(x[:2] for x in sets('all')) == [['four_0', 5000], ['one_0', 5], ['two_0', 10]], sets('all')
    assert not pg.evaluate("document.getElementById('dlg').open") and any(m.startswith('warn: three_0 was not read, as Z is in Ω·cm²') for m in said(4)), said(4)
    # after a global fit, a correction of one of its datasets clears the results of all of them
    pg.evaluate("Y.state.selectAll(); Y.state.S.datasets.forEach((d, i, l) => { d.stats = { ok: true, chi2w: 1, chi2red: 1, r2: 1, iter: 3, msg: 'converged', weight: 'mod2', method: 'TRDL', se: {}, bound: {}, global: true, globalIds: l.map(x => x.id) }; }); Y.bus.emit('stats')")
    unit_dialog(fields={'Correction factor k': '2'}); kept = pg.evaluate("Y.state.S.datasets.filter(d => d.stats).length"); pg.evaluate("Y.state.selectIds([Y.state.S.datasets[0].id])"); r = unit_dialog(fields={'Correction factor k': '3'})
    assert kept == 3 and 'The global fit results of 3 datasets were cleared, as not all datasets of the fit were corrected by the same factor.' in r and pg.evaluate("Y.state.S.datasets.filter(d => d.stats).length") == 0, (kept, r)
    pg.evaluate("Y.state.clearAll()"); pg.evaluate(files, [['cell.csv', 'freq/Hz,Zr/Ohm.cm2,Zi/Ohm.cm2\n' + points]]); pg.wait_for_selector('#dlg[open] .primary'); pg.keyboard.type('2.5'); pg.keyboard.press('Enter'); done()
    drop('saved.txt', text)
    # a project keeps how the values became Ω; one of another version is refused, and nothing changes
    pg.click('[data-menu="file"]')
    with pg.expect_download() as d: pg.locator('#menu-pop').get_by_role('menuitem', name='Save project').click()
    project = Path(d.value.path()).read_text(encoding='utf-8'); was = sets('all'); doc = json.loads(project); assert [doc['version']] + [doc['units'][k] for k in ('f', 'Z')] == [4, 'Hz', 'Ohm'], (doc['version'], doc['units'])
    pg.evaluate("Y.state.clearAll()"); drop('project.json', project); assert sets('all') == was, (was, sets('all')); r = said(1); assert r[0].startswith('ok: Opened a project with 4 datasets, the circuit R1(R2C1)'), r
    for version in (3, 5):
        drop('other.json', json.dumps(dict(doc, version=version))); r = said(1); assert sets('all') == was, sets('all')
        assert r == ['err: other.json: It has the project version %d, and this program reads version 4 only. Open it in the version of the program that saved it. To go on here, save its data there (Save data, in the menu File or Data) and read that file. If its headings give Z in Ohm.cm2 or Ohm.cm, read it with File, Table with column headers, which asks for the electrode area.' % version], r
    # with Autoscale off the limits of the plots follow the values when the unit is corrected, also when Undo brings back others
    pg.evaluate("Y.state.selectAll(); Y.app.showTab('zr'); Y.state.setSetting('plotAuto', false)"); pg.wait_for_timeout(200); assert pg.evaluate('Y.state.S.settings.plotAuto') is False
    top = lambda: pg.wait_for_timeout(200) or pg.evaluate('Y.plots._plots.zr.view.y1')
    was, tops = first(), [top()]; r = unit_dialog('mΩ'); now = first(); tops.append(top()); print('unit of all corrected:', now, r); assert [x[1] for x in now] == [20, 2.5e-06, 0.01, 0.01], (was, now)      # the last one: 10 in the file, without its area
    pg.evaluate('Y.cmd.undo()'); tops.append(top()); print('top of Zr before, in mΩ, and after Undo:', tops)
    assert first() == was and abs(1000 * tops[1] / tops[0] - 1) < 1e-6 and abs(tops[2] / tops[0] - 1) < 1e-6, tops
    # a project of other datasets, with the mode Global and a Log of its own: Undo brings back the mode, the Log and the colours as well
    state = lambda: pg.evaluate("[Y.state.S.datasets.map(d => d.name + ' ' + Y.plots.color(d)), Y.state.S.fitMode, Y.ui.logEntries().length]")      # the mode chosen: the one in force depends on the selection too
    other = json.loads(project); other.update(fitMode='global', log=other['log'][:2], datasets=other['datasets'][:2])
    was = state(); pg.evaluate("t => { Y.cmd.readFiles([new File([t], 'other.json')], 'auto'); }", json.dumps(other)); pg.click('#dlg[open] .primary'); pg.wait_for_function('Y.state.S.datasets.length === 2')
    then = state(); pg.evaluate('Y.cmd.undo()'); pg.wait_for_timeout(100); back = state(); print('project undone:', was[1:], then[1:], back[1:])
    assert back[:2] == was[:2] and (was[1], then[1]) == ('single', 'global') and len(then[0]) == 2 and then[2] < was[2] <= back[2], (was, then, back)
    pg.evaluate("Y.state.setSetting('plotAuto', true)")
    # datasets read in different units go together: one limit and one value for all of them, in Ω, and the messages name it
    pg.evaluate("Y.state.clearAll(); Y.state.setModel(Y.circuit.parse('R(RQ)'))"); drop('ohm.csv', 'freq/Hz,Zr/Ohm,Zi/Ohm\n' + points)
    pg.evaluate(files, [['area.csv', 'freq/Hz,Zr/Ohm.cm2,Zi/Ohm.cm2\n' + points]]); pg.wait_for_selector('#dlg[open] .primary'); pg.locator('#dlg').get_by_label('Electrode area A').fill('2'); pg.keyboard.press('Enter'); done()
    ids = pg.evaluate("Y.state.S.datasets.map(d => d.id)"); assert len(ids) == 2, ids; pick = lambda i: pg.evaluate("id => Y.state.selectIds([id])", ids[i])
    pg.click('[data-tab="params"]'); pick(1); pg.fill('#lim_R1_max', '50'); pg.press('#lim_R1_max', 'Enter'); r = [status(pg)]; shot(pg, 'units_limits')
    pg.evaluate("Y.state.selectAll(); Y.app.showTab('nyq'); Y.app.showSide('params'); Y.state.setParam('R1', 12, [Y.state.first()])"); field = '#param-list [data-name="R1"] .pv'
    pg.focus(field); pg.press(field, 'Enter'); r += [status(pg), pg.evaluate("Y.state.S.datasets.map(d => d.p.R1)")]; pg.fill(field, '80'); pg.press(field, 'Enter'); r.append(status(pg)); print('a limit and values with two datasets selected:', r)
    assert r == ['Limits of R1: 1.0000E-7 to 50 Ω.', 'R1 set to 12 Ω.', [12, 12], 'R1 set to 50 Ω: 80 is outside its limits, 1.0000E-7 to 50 Ω (see Settings).'] and pg.evaluate("Y.state.S.datasets.map(d => d.p.R1)") == [50, 50], r
    assert pg.evaluate("Y.plots._plots.nyq.o.xlabel || Y.plots._plots.nyq.o.xname") == 'Zr /Ω', pg.evaluate("Y.plots._plots.nyq.o.xlabel || Y.plots._plots.nyq.o.xname")
    # Enter on a value that was not edited changes nothing, also when a corrected unit took it outside its limits
    pick(1); unit_dialog('kΩ'); outside = lambda: pg.evaluate("[Y.state.first().p.R1, Y.history.count()]"); was = outside(); pg.focus(field); pg.press(field, 'Enter'); assert was[0] == 50000 and outside() == was, (was, outside())
    # datasets with different areas: each keeps its own while the unit is corrected, or gets the same; the fields follow both choices
    pg.evaluate("Y.state.selectAll()"); unit_dialog('Ω·cm²', {'Electrode area A': '2'}); pick(0); unit_dialog(fields={'Electrode area A': '4'}); pg.evaluate("Y.state.selectAll()"); seen = []
    pg.click('[data-menu="data"]'); pg.locator('#menu-pop button', has_text='Correct unit of Z').click(); pg.wait_for_selector('#dlg[open] .primary')
    for key, v in (('unit', 'Ohm'), ('unit', 'mOhm.cm2'), ('howA', 'one'), ('unit', 'Ohm.cm'), ('unit', 'kOhm'), ('unit', 'mOhm.cm2'), ('howA', 'keep')): pg.select_option('#dlg [data-key="%s"]' % key, v); seen.append(fields())
    shot(pg, 'units_dialog_areas'); pg.click('#dlg .primary'); pg.wait_for_timeout(100); r = sorted(x[1] for x in sets('all')); print('two areas kept:', seen, r)
    assert seen == ['', 'howA', 'howA,A', 'howA,A,L', '', 'howA,A', 'howA'] and r == [0.0025, 0.005], (seen, r)
    # Ctrl+S and F9 take what is still being typed: a limit is in the project saved, Max iterations counts for the fit, and the field keeps the focus
    pick(0); pg.click('[data-tab="params"]'); pg.focus('#lim_R2_max'); pg.keyboard.press('Control+a'); pg.keyboard.type('4321')
    with pg.expect_download() as d: pg.keyboard.press('Control+s')
    typed = [json.loads(Path(d.value.path()).read_text(encoding='utf-8'))['model']['limits']['R2']['max'], pg.evaluate('document.activeElement.id')]
    pg.evaluate("Y.app.showTab('nyq'); Y.app.showSide('fit'); Y.state.setSetting('theme', 'light')"); pg.focus('#fit-max-iter'); pg.keyboard.press('Control+a'); pg.keyboard.type('77')
    # another window of the program chose Global meanwhile: this one stays at Individual
    pg.evaluate("localStorage.setItem('yappari.fitmode', '\"global\"')"); pg.keyboard.press('F9'); pg.wait_for_timeout(300); pg.wait_for_function('!Y.state.S.busy', timeout=60000)
    typed += [pg.evaluate('Y.state.S.settings.maxIter'), pg.evaluate('Y.state.first().stats.maxIter'), pg.evaluate('document.activeElement.id'), pg.evaluate('Y.state.S.fitMode'), pg.evaluate('!!Y.state.first().stats.global')]
    print('typed, then Ctrl+S and F9:', typed); assert typed == [4321, 'lim_R2_max', 77, 77, 'fit-max-iter', 'single', False], typed
    pg.evaluate("Y.state.setSetting('maxIter', 2500); Y.state.setLimit('R2', 'max', 1e10); Y.state.setFitMode('single')")
    # a file of settings: what it holds and the program cannot use is named, another file is refused, and Save settings writes the unit of f
    pg.click('[data-tab="params"]')
    with pg.expect_download() as d: pg.click('#set-save')
    settings = json.loads(Path(d.value.path()).read_text(encoding='utf-8')); assert settings['units']['f'] == 'Hz', settings['units']; said_now = []
    for name, change in (('same.json', {}), ('odd.json', {'settings': dict(settings['settings'], maxIter=-5, colour='red')}), ('mhz.json', {'units': {'f': 'MHz'}}), ('old.json', {'version': 1}), ('project.json', None)):
        text = project if change is None else json.dumps(dict(settings, **change))
        with pg.expect_file_chooser() as fc: pg.click('#set-load')
        was = status(pg); fc.value.set_files({'name': name, 'mimeType': 'application/json', 'buffer': text.encode('utf-8')}); pg.wait_for_function('w => document.getElementById("status-msg").textContent !== w', arg=was); said_now.append(status(pg))
    print('settings loaded:', said_now)
    assert said_now == ['Settings loaded from same.json.', 'Settings loaded from odd.json. Not used, as this program does not know them or their values are not valid: maxIter, colour.',
                        'Settings not loaded: The unit of the frequencies (units.f) is not Hz.', 'Settings not loaded: It has the settings version 1, and this program reads version 3 only. Load it in the version of the program that saved it to see its values, enter them here in Settings, and save the settings again.',
                        'Settings not loaded: This is a project, not a file of settings. Open it with File, Open project.'], said_now
    # the units of all parameters can be read in the panel, without and with the padlocks of the mode Global (in force with two selected datasets), and no value is cut
    pg.evaluate("Y.app.showTab('nyq'); Y.app.showSide('params')"); seen = {}; locks = {}
    for mode in ('single', 'global'):
        pg.evaluate('([m, l]) => { Y.state.selectIds(l); Y.state.setFitMode(m); }', [mode, ids if mode == 'global' else ids[:1]]); pg.wait_for_timeout(50)
        locks[mode] = pg.eval_on_selector_all('#param-list .prow .pl', 'l => l.filter(e => !e.hidden).length')
        seen[mode] = pg.eval_on_selector_all('#param-list .prow', "l => l.map(e => { const u = e.querySelector('.pu'), v = e.querySelector('.pv'); return [u.textContent, u.scrollWidth <= u.clientWidth && u.getBoundingClientRect().height <= e.getBoundingClientRect().height, v.scrollWidth <= v.clientWidth, Math.round(e.getBoundingClientRect().height)]; })")
    print('units in the panel:', seen, locks); shot(pg, 'units_panel'); assert locks == {'single': 0, 'global': 4}, locks
    assert all(x[1] and x[2] for l in seen.values() for x in l) and [x[0] for x in seen['single']] == ['Ω', 'Ω', 'F·sn−1', ''] and [len(set(x[3] for l in seen.values() for x in l)), seen['single'][0][3] > 20] == [1, True], seen
    pg.evaluate("Y.state.setFitMode('single'); Y.state.clearAll(); Y.state.setModel(null); Y.app.showTab('params'); Y.app.showSide('datasets')"); assert pg.inner_text('#limits') == 'No circuit yet.', pg.inner_text('#limits')
    # the manual opens at its section on units
    pg.goto('file://' + os.path.join(ROOT, 'help.html') + '#units'); pg.wait_for_timeout(200); shot(pg, 'units_help')
    wide = pg.evaluate("[document.documentElement.scrollWidth - innerWidth, ...[...document.querySelectorAll('table')].map(t => t.getBoundingClientRect().right - t.parentElement.getBoundingClientRect().right).filter(x => x > 1)]")
    links = pg.evaluate("[...document.querySelectorAll('a[href^=\"#\"]')].map(a => a.getAttribute('href').slice(1)).filter(h => !document.getElementById(h))"); print('manual: wider than the window %s, links to nowhere %s' % (wide, links))
    assert wide[0] <= 0 and len(wide) == 1 and not links, (wide, links)
    b.close()
    # ---- model search with the catalogue, which needs a web server: MeOH has an inductive loop that R(RQ), the most popular circuit, misses
    class Files(SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    class Server(ThreadingHTTPServer): request_queue_size = 64       # with the usual 5, Windows refuses some of the scripts of the page
    server = Server(('127.0.0.1', 0), partial(Files, directory=ROOT)); Thread(target=server.serve_forever, daemon=True).start()
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1440, 'height': 900}); watch(pg)
    pg.goto('http://127.0.0.1:%d/index.html' % server.server_port); pg.wait_for_timeout(300)
    pg.evaluate("t => { Y.state.addDatasets(Y.readers.autoRead(t, 'MeOH.txt', [])); Y.state.selectIds([Y.state.S.datasets[0].id]); Y.modelSearch.open(); }", open(os.path.join(ROOT, 'files', 'MeOH.txt'), encoding='utf-8', errors='replace').read())
    pg.select_option('.search-max', '4'); pg.select_option('.search-starts', '8'); pg.fill('.search-seed', '5'); pg.locator('dialog[open] .btns button').nth(1).click()
    pg.wait_for_function("/^Search (complete|stopped)/.test((document.querySelector('.search-status') || {}).textContent)", timeout=120000); found = {}
    for strength in ('full', 'weak', 'none', 'full'):
        pg.select_option('.search-strength', strength)
        rows = pg.evaluate("[...document.querySelectorAll('.search-results tbody tr')].map(r => [1, 6, 7].map(i => r.children[i].textContent))"); say = pg.inner_text('.search-status')
        assert 'L' in rows[0][0] and rows[0][1:] == ['0.0', '0.0'] and say.endswith('The top circuit is selected.'), (strength, rows[:3], say)
        assert found.setdefault(strength, rows) == rows, 'the same strength gives the same table'
        assert (strength == 'none') == all(r[1] == r[2] for r in rows), 'without a prior ln P is ln Z, with one it is not'
    shot(pg, 'g_search'); print('model search of MeOH, first circuit:', {k: v[0][0] for k, v in found.items()})
    # Escape and Close ask before the results are lost; Escape again, also pressed at once, and Back to the results go back to them
    here = "[!!document.querySelector('dialog[open] .search-results'), (document.querySelector('#dlg-ask') || {}).textContent || '', document.activeElement.textContent, Y.state.S.busy]"
    pg.keyboard.press('Escape'); asked = pg.evaluate(here); assert asked[0] and 'Close without applying a circuit?' in asked[1] and asked[2:] == ['Back to the results', True], asked
    shot(pg, 'g_search_ask'); pg.keyboard.press('Escape'); asked = pg.evaluate(here); assert asked[0] and asked[1] == '' and asked[3] and pg.evaluate("document.querySelector('#dlg').contains(document.activeElement)"), asked
    for k in range(5): pg.keyboard.press('Escape')
    asked = pg.evaluate(here); assert asked[0] and asked[1], asked; pg.click('#dlg button:has-text("Back to the results")')
    pg.click('#dlg button:has-text("Close")'); assert pg.evaluate(here)[1]; pg.click('#dlg button:has-text("Back to the results")')
    pg.click('dialog[open] button:has-text("Apply circuit")'); pg.wait_for_function('!Y.state.S.busy'); assert pg.evaluate('Y.state.S.model.cdc') == found['full'][0][0]
    # discarded: the circuit stays
    pg.evaluate('void Y.modelSearch.open()'); pg.select_option('.search-max', '2'); pg.select_option('.search-starts', '8'); pg.locator('dialog[open] .btns button').nth(1).click()
    pg.wait_for_function("/^Search (complete|stopped)/.test((document.querySelector('.search-status') || {}).textContent) && document.querySelector('.search-results tbody tr')", timeout=60000)
    pg.keyboard.press('Escape'); pg.click('#dlg button:has-text("Discard the results")'); pg.wait_for_function('!Y.state.S.busy')
    assert not pg.evaluate("document.querySelector('dialog').open") and pg.evaluate('Y.state.S.model.cdc') == found['full'][0][0]
    b.close(); server.shutdown()
    browser_panels.run(p, ROOT, watch, shot)
    # worker failures, simulated: an error event on the worker that received the last job (a wrapper records it)
    b = p.chromium.launch(); pg = b.new_page(); watch(pg)
    pg.add_init_script("""(() => { const W = window.Worker; window.__lastWorker = null;
      window.Worker = function (u, o) { const w = new W(u, o), pm = w.postMessage.bind(w);
        w.postMessage = function (m) { window.__lastWorker = w; return pm(m); }; return w; };
      window.Worker.prototype = W.prototype; })();""")
    pg.goto('file://' + os.path.join(ROOT, 'index.html')); pg.wait_for_timeout(500)
    pg.evaluate("""(() => { Y.state.setModel(Y.circuit.parse('R(RQ)(RQ)')); const prog = Y.state.S.model.prog, f = Y.dataops.logspace(1e6, 1e-2, 200), raws = [];
      for (let i = 0; i < 2; i++) { const z = Y.circuit.impedance(prog, f, Float64Array.from([50, 1.2e4, 2e-10, 0.93, 4e4, 6e-7, 0.82]));
        raws.push({ name: 'w_' + i, f: f, zr: z.re, zi: z.im }); }
      Y.state.addDatasets(raws, { selectAll: true }); })()""")
    crash = "window.__lastWorker.dispatchEvent(new ErrorEvent('error', { message: 'simulated crash' }));"
    pg.evaluate('Y.cmd.fitSelected(); ' + crash); pg.wait_for_function('!Y.state.S.busy', timeout=60000); once = status(pg)
    pg.evaluate('Y.cmd.fitSelected(); ' + crash + crash); pg.wait_for_function('!Y.state.S.busy', timeout=60000); twice = status(pg)
    pg.evaluate('Y.cmd.globalFit(); ' + crash); pg.wait_for_function('!Y.state.S.busy', timeout=60000); gonce = status(pg)
    pg.evaluate('Y.cmd.globalFit(); ' + crash + crash); pg.wait_for_function('!Y.state.S.busy', timeout=60000); gtwice = status(pg)
    print('worker stops once during a fit: %s\n  twice on the same fit: %s' % (once[:70], twice[:110]))
    print('  global fit, once: %s\n  global fit, twice: %s\n  fits still in workers: %s' % (gonce[:60], gtwice[:120], pg.evaluate('Y.pool.usingWorkers()')))
    b.close()
print('\n'.join(logs) if logs else 'no console errors or warnings')
# an error in a listener of Y.bus is only written to the console, as "[event] error": the rest of that listener did not run
assert not any(line.startswith(('PAGEERROR:', 'error: [')) for line in logs), 'Unhandled browser errors; see log above'
from PIL import Image
def montage(names, out):
    ims = [Image.open(os.path.join(OUT, n + '.png')) for n in names]
    w, h = ims[0].size; s = 0.5
    M = Image.new('RGB', (int(w * s) * 2, int(h * s) * ((len(ims) + 1) // 2)), 'white')
    for i, im in enumerate(ims):
        M.paste(im.resize((int(w * s), int(h * s)), Image.LANCZOS), ((i % 2) * int(w * s), (i // 2) * int(h * s)))
    M.save(os.path.join(OUT, out))
montage(['1_single_nyq', '2_all_nyq', '3_zr', '3_d3'], 'montage_a.png')
montage(['4_model', '5_params', '7_menu', '9_dark_nyq'], 'montage_b.png')
montage(['0_custom_dialog', '0_table_nyq', '0_hp_zr', '0_zview_nyq'], 'montage_c.png')
montage(['a_contrib_nyq', 'a_contrib_zi', 'a_contrib_model', 'a_sigma_zr'], 'montage_d.png')
montage(['b_drt', 'b_search', 'b_drt_dark', 'c_drt_tau'], 'montage_e.png')
montage(['6_masked', '5_params', 'd_log', 'a_sigma_zr'], 'montage_f.png')
montage(['e_unit', 'c_drt_tau'], 'montage_g.png')
