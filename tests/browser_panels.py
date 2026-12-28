"""Panels, menus, dialogs and the model search of a page opened from disk, in headless Chromium. Part of tests/browser_test.py;
alone: python tests/browser_panels.py [screenshot dir]  (about 30 s)"""
import os, sys

DATA = """(() => { Y.state.clearAll(); Y.state.setModel(Y.circuit.parse('R(RQ)')); const prog = Y.state.S.model.prog, f = Y.dataops.logspace(1e5, 1e-1, 40), raws = [];
  for (let i = 0; i < N; i++) { const z = Y.circuit.impedance(prog, f, Float64Array.from([20, 100 + 10 * i, 1e-5, 0.9])); raws.push({ name: 'p_' + i, f, zr: z.re.map((v, k) => v * (1 + 0.004 * Math.sin(7 * k))), zi: z.im }); }
  Y.state.addDatasets(raws, { selectAll: true }); })()"""


def run(p, root, watch, shot):
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1440, 'height': 900}); pg.set_default_timeout(8000); watch(pg)
    pg.goto('file://' + os.path.join(root, 'index.html')); pg.wait_for_timeout(500)
    status = lambda: pg.inner_text('#status-msg')
    idle = lambda: pg.wait_for_function('!Y.state.S.busy', timeout=60000)
    load = lambda n=2: pg.evaluate(DATA.replace('N;', str(n) + ';'))
    focused = lambda: pg.evaluate("(e => e.id || e.dataset.tab || e.dataset.side || e.dataset.view || e.tagName)(document.activeElement)")

    # after a fit: the way to its values, which moves the focus with it; none when they are on screen
    load(); pg.evaluate("Y.app.showSide('datasets')"); pg.keyboard.press('F9'); pg.wait_for_function("!document.getElementById('status-undo').hidden"); idle()
    offer = [pg.inner_text('#status-undo'), pg.get_attribute('#status-undo', 'aria-label'), pg.evaluate("Y.plots._plots.nyq.series.filter(s => s.group === 'fit').map(s => s.name)")]
    shot(pg, 'p_show_parameters'); pg.click('#status-undo'); r = [pg.evaluate('Y.app.side()'), focused(), pg.is_visible('#status-undo')]
    pg.keyboard.press('F9'); pg.wait_for_timeout(200); idle(); r.append(pg.is_visible('#status-undo')); print('after a fit:', offer, r)
    assert offer == ['Show parameters', 'Show parameters and errors of the fit in the side panel', ['Fit', 'Fit']] and r == ['params', 'params', False, False], (offer, r)

    # a value outside the limits: one message says what was typed, the limits and the value set
    field = '#param-list [data-name="R1"] .pv'; n = lambda: pg.evaluate('Y.ui.logEntries().length'); was = n(); pg.fill(field, '1e12'); pg.press(field, 'Enter'); one = [n() - was, status()]
    was = n(); pg.fill(field, '1e12'); pg.press(field, 'Enter'); two = [n() - was, status()]; print('outside the limits:', one, two)
    assert one[0] == two[0] == 1 and one[1].startswith('R1 set to ') and two[1].startswith('R1 stays at ') and ' is outside its limits, ' in one[1] and one[1].endswith(' Ω (see Settings).'), (one, two)
    units = pg.eval_on_selector_all('#param-list .pu', 'l => l.map(e => [e.innerHTML, e.scrollWidth <= e.clientWidth])'); print('units:', units); shot(pg, 'p_units')
    assert ['F·s<sup>n−1</sup>', True] in units, units

    # the circuit typed and not applied: a fit applies it, or waits when it cannot be used; leading spaces do not move the place of an error
    pg.evaluate("Y.app.showTab('model')"); code = '#cdc'; pg.fill(code, '  R(RC)'); pg.focus(code); pg.keyboard.press('F9'); pg.wait_for_timeout(300); idle(); r = [pg.evaluate('Y.state.S.model.cdc'), pg.evaluate('!!Y.state.first().stats')]
    pg.fill(code, '   R(RX)'); pg.focus(code); pg.keyboard.press('F9'); pg.wait_for_timeout(100); r += [status(), pg.evaluate('Y.state.S.model.cdc'), pg.evaluate('Y.state.S.busy')]
    pg.press(code, 'Enter'); r.append(pg.evaluate("(e => e.value.slice(e.selectionStart, e.selectionEnd))(document.querySelector('#cdc'))")); print('circuit typed, then F9:', r)
    assert r[0] == 'R1(R2C1)' and r[1] and r[2].startswith('The circuit code “R(RX)” cannot be used: ') and 'or type R1(R2C1), the circuit in use,' in r[2] and r[3:] == ['R1(R2C1)', False, 'X'], r
    pg.fill(code, 'R1(R2C1)'); pg.press(code, 'Enter')

    # Home and End in every row of tabs
    r = []
    for first, sel in (('nyq', '[data-tab]'), ('datasets', '[data-side]'), ('nyq', '[data-view]')):
        if sel == '[data-view]': pg.evaluate("Y.app.showTab('nyq')")
        pg.locator(sel + '[aria-selected="true"], ' + sel + '[aria-pressed="true"]').first.focus()
        for key in ('End', 'ArrowRight', 'End', 'Home'): pg.keyboard.press(key); r.append(focused())
    print('Home and End on the tabs:', r); ends = [r[i:i + 4] for i in (0, 4, 8)]
    assert all(e[0] == e[2] and e[1] == e[3] and e[0] != e[1] for e in ends), r

    # Global: the method that is used is said when another one is chosen; the options have the names of Settings
    hint = lambda: pg.is_visible('#fit-method-hint'); pg.evaluate("Y.app.showTab('nyq'); Y.app.showSide('fit'); Y.state.setSetting('method', 'TRDL')"); r = [hint()]; pg.click('[data-fitmode="global"]'); r.append(hint()); shot(pg, 'p_global')
    pg.evaluate("Y.state.setSetting('method', 'LMB')"); r.append(hint()); pg.evaluate("Y.state.setSetting('method', 'NM')"); r.append(hint()); pg.evaluate("Y.state.setSetting('method', 'TRDL')"); pg.click('[data-fitmode="single"]')
    names = pg.evaluate("[...document.querySelectorAll('#sp-fit [data-set]')].map(e => [e.closest('label').querySelector('.fit-lbl').textContent, document.querySelector('label[for=\"set_' + e.dataset.set + '\"]').textContent])"); print('fit options:', r, names)
    assert r == [False, True, False, True] and len(names) == 4 and all(a == c for a, c in names), (r, names)

    # Stop beside the progress bar, whatever the side panel shows, and the focus goes to Fit when it leaves
    load(3000); pg.evaluate("Y.app.showSide('datasets'); Y.state.setSetting('method', 'NM'); void Y.cmd.fitSelected()"); pg.wait_for_function("!document.getElementById('btn-stop').hidden")
    pg.wait_for_timeout(100); shot(pg, 'p_stop'); gap = pg.evaluate("(() => { const a = document.getElementById('btn-stop').getBoundingClientRect(), b = document.getElementById('fit-progress').getBoundingClientRect(); return [a.left - b.right, Math.abs((a.top + a.bottom - b.top - b.bottom) / 2), a.right <= innerWidth]; })()")
    pg.focus('#btn-stop'); pg.keyboard.press('Enter'); idle(); pg.wait_for_timeout(100); print('Stop:', gap, status()[:60], focused())
    assert 0 <= gap[0] < 30 and gap[1] < 4 and gap[2] and status().startswith('Stopped.') and focused() == 'btn-fit', (gap, status(), focused())
    pg.evaluate("Y.state.setSetting('method', 'TRDL')"); load()

    # a menu in a low window scrolls inside it, and the keys reach its last item
    pg.set_viewport_size({'width': 900, 'height': 300}); pg.click('[data-menu="data"]'); pg.wait_for_timeout(100); shot(pg, 'p_menu_low'); pg.keyboard.press('End')
    r = pg.evaluate("(() => { const m = document.getElementById('menu-pop').getBoundingClientRect(), i = document.activeElement.getBoundingClientRect(); return [m.bottom <= innerHeight, i.top >= m.top && i.bottom <= m.bottom + 1, document.getElementById('menu-pop').scrollTop > 0]; })()")
    pg.keyboard.press('Escape'); pg.set_viewport_size({'width': 1440, 'height': 900}); print('a menu in a low window:', r); assert r == [True, True, True], r

    # renaming: text dragged in the field selects it and moves no dataset
    order = lambda: pg.evaluate('Y.state.S.datasets.map(d => d.name)'); was = order(); pg.locator('#sp-datasets .ds .nm').first.dblclick(); pg.wait_for_selector('.ds input.rename'); box = pg.locator('.ds input.rename').bounding_box()
    r = [pg.evaluate("document.querySelector('.ds input.rename').closest('.ds').draggable")]
    pg.mouse.move(box['x'] + 30, box['y'] + 8); pg.mouse.down(); pg.mouse.move(box['x'] + 3, box['y'] + 60, steps=8); pg.mouse.up(); r.append(pg.evaluate("(e => !!e && e.selectionEnd > e.selectionStart)(document.querySelector('.ds input.rename'))")); pg.keyboard.press('Escape')
    r += [order() == was, pg.evaluate("document.querySelector('.ds').draggable")]; print('renaming:', r); assert r == [False, True, True, True], r

    # the DRT search: its value cannot be taken before the search is done (each step takes 40 ms here)
    pg.evaluate("""(() => { const was = Y.drt.scanner; Y.drt.scanner = function () { const sc = was.apply(Y.drt, arguments), step = sc.step;
      sc.step = k => { const t = performance.now(); while (performance.now() - t < 40); return step.call(sc, k); }; return sc; }; })()""")
    pg.evaluate("Y.state.selectIds([Y.state.S.datasets[0].id]); void Y.drtTab.searchDialog()"); use = '#dlg .btns button.primary'; pg.wait_for_selector(use); r = [pg.get_attribute(use, 'aria-disabled'), pg.get_attribute(use, 'title')]
    pg.wait_for_function("document.querySelector('#dlg .btns button.primary').getAttribute('aria-disabled') !== 'true'", timeout=60000); r.append(pg.inner_text('#scan-msg')[:9]); pg.click(use); pg.wait_for_timeout(100); r.append(status()[:12]); print('DRT search:', r)
    assert r == ['true', 'The search is still running. Wait for it to finish.', 'Chosen: λ', 'DRT λ set to'], r

    # Search λ: a greyed button says why in the dialog; a click chooses a value once the double-click time has passed, a double-click only autoscales
    pg.evaluate("void Y.drtTab.searchDialog()"); pg.wait_for_selector(use); pg.click(use, force=True); r = [pg.inner_text('#dlg-msg')]
    pg.wait_for_function("document.querySelector('#dlg .btns button.primary').getAttribute('aria-disabled') !== 'true'", timeout=60000)
    c = pg.locator('#scan-plot canvas').bounding_box(); at = lambda q: (c['x'] + c['width'] * q, c['y'] + c['height'] * .4); msg = lambda: pg.inner_text('#scan-msg')
    pg.mouse.click(*at(.5)); pg.wait_for_timeout(450); one = msg(); pg.mouse.dblclick(*at(.9)); pg.wait_for_timeout(450); r.append(msg() == one); pg.mouse.click(*at(.9)); pg.wait_for_timeout(450); r.append(msg() != one and msg().startswith('Chosen: '))
    pg.keyboard.press('Escape'); pg.wait_for_function("!document.getElementById('dlg').open"); print('Search λ, clicks:', r); assert r == ['The search is still running. Wait for it to finish.', True, True], r

    # Ctrl+Z after a value is entered undoes it; a tick of the limits and of the start values keeps the focus through Undo
    load(); pg.evaluate("Y.app.showTab('spectra'); Y.app.showSide('params')"); R1 = lambda: pg.evaluate('Y.state.first().p.R1'); was = R1(); shown = pg.input_value(field); pg.fill(field, '33'); pg.press(field, 'Enter'); r = [R1()]; pg.keyboard.press('Control+z'); pg.wait_for_timeout(100); r += [R1() == was, pg.input_value(field) == shown]
    pg.fill(field, '44'); pg.keyboard.press('Control+z'); pg.wait_for_timeout(100); r.append(R1() == was); pg.press(field, 'Escape')
    pg.evaluate("Y.app.showTab('params')")
    for box in ('#lim_R1_shared', '#ef_R_0_fit'):
        pg.focus(box); on = pg.is_checked(box); pg.keyboard.press('Space'); pg.wait_for_timeout(80); r.append([pg.is_checked(box) != on, focused()]); pg.keyboard.press('Control+z'); pg.wait_for_timeout(100); r.append([pg.is_checked(box) == on, focused()])
    print('undo of a value and of ticks:', r); assert r == [33, True, True, True] + [[True, i] for i in ('lim_R1_shared', 'lim_R1_shared', 'ef_R_0_fit', 'ef_R_0_fit')], r

    # ← → above the list of datasets: one dataset after the other; not there with a single one
    load(4); pg.evaluate("Y.app.showTab('eis'); Y.app.showSide('datasets')"); sel = lambda: pg.evaluate("Y.state.selected().map(d => d.name).join()"); tip = lambda q: pg.get_attribute(q, 'title'); r = [tip('#ds-prev'), tip('#ds-next')]
    pg.click('#ds-next'); r += [sel(), tip('#ds-prev')]; pg.focus('#ds-next'); pg.keyboard.press('Enter'); pg.wait_for_timeout(100); r += [sel(), pg.evaluate("Y.plots._plots.nyq.series.filter(s => s.ds).map(s => s.ds.name).join()"), focused()]; pg.click('#ds-prev'); r.append(sel())
    pg.evaluate('Y.state.selectAll()'); pg.click('#ds-prev'); r.append(sel()); pg.click('#ds-next', force=True); r += [sel(), status()]; pg.evaluate('Y.state.selectIds([])'); pg.click('#ds-next'); r.append(sel()); shot(pg, 'p_datasets_step')
    load(1); r.append(pg.is_visible('#ds-next')); print('← → above the datasets:', r)
    assert r == ['Show only p_3 (4 of 4)', 'Show only p_0 (1 of 4)', 'p_0', 'This is the first dataset of the list.', 'p_1', 'p_1', 'ds-next', 'p_0', 'p_3', 'p_3', 'This is the last dataset of the list.', 'p_0', False], r
    load(); pg.evaluate("Y.app.showSide('params')")

    # while a fit runs, Apply, the palette and the Fit ticks stay in the Tab order, say why and change nothing; without a dataset the ticks say so
    pg.evaluate("Y.app.showTab('model'); Y.state.setBusy(true, 'fit')"); tick = '#pf_R1'; r = [pg.get_attribute(q, 'aria-disabled') for q in ('#cdc-apply', '#palette button', '#templates', tick)]; cdc = pg.evaluate('Y.state.S.model.cdc'); on = pg.is_checked(tick)
    pg.locator('#palette button').first.click(force=True); r.append(status()); pg.click(tick, force=True); r += [status(), pg.is_checked(tick) == on, pg.evaluate('Y.state.S.model.cdc') == cdc]; pg.evaluate('Y.state.setBusy(false)'); r += [pg.get_attribute(q, 'aria-disabled') for q in ('#cdc-apply', '#palette button', tick)]
    pg.evaluate('Y.state.selectIds([])'); r.append(pg.get_attribute(tick, 'title')); pg.evaluate('Y.state.selectIds([Y.state.S.datasets[0].id])'); busy = 'A fit is running. Wait for it to finish or press Stop.'; print('during a fit:', r)
    assert r == ['true'] * 4 + [busy, busy, True, True, None, None, None, 'Select a dataset to choose which parameters are fitted.'], r

    # with nothing selected, the hint says where the next element goes in each mode
    r = []
    for m in ('s', 'p', 'r'): pg.click(f'#mode-seg [data-mode="{m}"]'); r.append(pg.inner_text('#model-hint').split('goes. ')[1])
    pg.click('#mode-seg [data-mode="s"]'); assert r == ['With nothing selected, it goes at the end of the circuit.', 'With nothing selected, it goes in parallel with the whole circuit.', 'Replace needs a selected element or group.'], r

    # a tap on a plot closes an open menu
    ctx = b.new_context(viewport={'width': 1440, 'height': 900}, has_touch=True); t = ctx.new_page(); t.set_default_timeout(8000); watch(t); t.goto('file://' + os.path.join(root, 'index.html')); t.wait_for_timeout(400); t.evaluate(DATA.replace('N;', '1;'))
    t.locator('[data-menu="file"]').tap(); r = [t.is_visible('#menu-pop')]; c = t.locator('#nyq-host canvas').bounding_box(); t.touchscreen.tap(c['x'] + c['width'] * .4, c['y'] + c['height'] * .7); t.wait_for_timeout(200); r.append(t.is_visible('#menu-pop')); ctx.close()
    print('menu, then a tap on the plot:', r); assert r == [True, False], r

    # a definition: file names one per line, a space is part of a pattern
    pg.click('[data-menu="file"]'); pg.locator('#menu-pop button', has_text='Custom format').click(); pg.wait_for_selector('#dlg[open] [data-key="detect_file_names"]')
    r = [pg.evaluate("document.querySelector('#dlg [data-key=\"detect_file_names\"]').tagName")]; pg.fill('#dlg [data-key="detect_file_names"]', 'run 1 *.dat\n  *.txt \n\n'); shot(pg, 'p_detect')
    pg.keyboard.press('Escape'); pg.wait_for_function("!document.getElementById('dlg').open"); print('file names:', r); assert r == ['TEXTAREA'], r

    # the model search of a page opened from disk: up to 5 elements, from catalog/bundle.js
    pg.evaluate("void Y.modelSearch.open()"); pg.wait_for_selector('.search-setup'); r = [pg.eval_on_selector_all('.search-max option', 'o => o.map(x => x.textContent).join()'), 'up to 5 elements' in pg.inner_text('.search-setup')]; shot(pg, 'p_search_disk')
    pg.select_option('.search-max', '3'); pg.select_option('.search-starts', '8')
    pg.click('#dlg .btns button.primary'); pg.wait_for_function("/^Search (complete|stopped)/.test((document.querySelector('.search-status') || {}).textContent || '')", timeout=60000)
    # a row chosen with the keyboard keeps the focus
    pg.locator('#dlg tbody tr').nth(1).focus(); pg.keyboard.press('Enter'); pg.wait_for_timeout(100); kept = pg.evaluate("(e => [e.tagName, e.classList.contains('selected'), [...e.parentNode.children].indexOf(e)])(document.activeElement)"); assert kept == ['TR', True, 1], kept
    r += [pg.inner_text('.search-status')[:15], pg.evaluate("[...document.querySelectorAll('#dlg tbody tr')].length") > 3, 'catalog/bundle.js' in pg.evaluate("document.querySelector('#dlg').textContent")]; shot(pg, 'p_search_done')
    pg.click('#dlg .btns button.primary'); pg.wait_for_function('!Y.state.S.busy'); r.append(status()[:8]); print('model search from disk:', r)
    assert r == ['1,2,3,4,5', True, 'Search complete', True, True, 'Applied '], r
    b.close()


if __name__ == '__main__':
    from playwright.sync_api import sync_playwright
    sys.stdout.reconfigure(encoding='utf-8')
    here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    out = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.path.join(here, 'test-output', 'browser'); os.makedirs(out, exist_ok=True); errors = []
    def watch(pg):
        pg.on('console', lambda m: errors.append(m.type + ': ' + m.text) if m.type in ('error', 'warning') else None)
        pg.on('pageerror', lambda e: errors.append('PAGEERROR: ' + str(e)))
    with sync_playwright() as p: run(p, here, watch, lambda pg, name: pg.screenshot(path=os.path.join(out, name + '.png')))
    print('\n'.join(errors) or 'no console errors or warnings'); assert not any(e.startswith(('PAGEERROR:', 'error: [')) for e in errors)
