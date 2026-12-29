"""Panels, menus, dialogs and the model search of a page opened from disk, in headless Chromium. Part of tests/browser_test.py;
alone: python tests/browser_panels.py [screenshot dir [features]]  (about 45 s; features: only the last part, about 30 s)"""
import os, re, sys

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
    hint = lambda: pg.is_visible('#fit-method-hint'); pg.evaluate("Y.app.showTab('nyq'); Y.app.showSide('fit'); Y.state.setSetting('method', 'TRDL')"); r = [hint()]; pg.select_option('#fit-mode', 'global'); r.append(hint()); shot(pg, 'p_global')
    pg.evaluate("Y.state.setSetting('method', 'LMB')"); r.append(hint()); pg.evaluate("Y.state.setSetting('method', 'NM')"); r.append(hint()); pg.evaluate("Y.state.setSetting('method', 'TRDL')"); pg.select_option('#fit-mode', 'single')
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
    # a limit or a start value entered with Enter is in use: its field shows it as the program writes it, whatever was typed (1e6, 250000,
    # 0.001), so Ctrl+Z undoes the change (it took back the typing and left the number in use); the focus stays in the field
    r = []
    for box, used, text, shows in (('#lim_R1_max', 'Y.state.S.model.limits.R1.max', '250000', '2.5000E+5'), ('#lim_R1_max', 'Y.state.S.model.limits.R1.max', '1e6', '1.0000E+6'),
                                   ('#lim_R1_min', 'Y.state.S.model.limits.R1.min', '0.001', '1.0000E-3'), ('#ef_R_0_def', "Y.paramDefault('R', 0).def", '123456', '1.2346E+5'),
                                   ('#ef_R_0_max', "Y.paramDefault('R', 0).max", '2.5e7', '2.5000E+7')):
        was, shown = pg.evaluate(used), pg.input_value(box); pg.fill(box, text); pg.press(box, 'Enter'); pg.wait_for_timeout(80); got = [pg.evaluate(used) == float(text), pg.input_value(box) == shows, pg.evaluate('Y.paramsPanel.typed(document.activeElement)')]
        pg.keyboard.press('Control+z'); pg.wait_for_timeout(120); r.append(got + [pg.evaluate(used) == was, pg.input_value(box) == shown, focused() == box[1:]])
    # a text still being typed is not in use: there Ctrl+Z is that of the browser, and the limit stays
    was = pg.evaluate('Y.state.S.model.limits.R1.max'); pg.fill('#lim_R1_max', '777'); r.append([pg.evaluate('Y.paramsPanel.typed(document.activeElement)'), pg.evaluate('Y.state.S.model.limits.R1.max') == was]); pg.press('#lim_R1_max', 'Escape')
    print('undo of a limit and of a start value:', r); assert r == [[True, True, False, True, True, True]] * 5 + [[True, True]], r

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
    # circuits with a C or Q beside another C or Q are left out unless the box is unticked; it is ticked when the dialog opens, and its label names it
    beside = [pg.is_checked('.search-beside'), pg.get_by_label('Leave out circuits with a C or Q directly in series or in parallel with another C or Q').count()]
    pg.select_option('.search-max', '3'); pg.select_option('.search-starts', '8')
    pg.click('#dlg .btns button.primary'); pg.wait_for_function("/^Search (complete|stopped)/.test((document.querySelector('.search-status') || {}).textContent || '')", timeout=60000)
    # a row chosen with the keyboard keeps the focus
    pg.locator('#dlg tbody tr').nth(1).focus(); pg.keyboard.press('Enter'); pg.wait_for_timeout(100); kept = pg.evaluate("(e => [e.tagName, e.classList.contains('selected'), [...e.parentNode.children].indexOf(e)])(document.activeElement)"); assert kept == ['TR', True, 1], kept
    r += [pg.inner_text('.search-status')[:15], pg.evaluate("[...document.querySelectorAll('#dlg tbody tr')].length") > 3, 'catalog/bundle.js' in pg.evaluate("document.querySelector('#dlg').textContent")]; shot(pg, 'p_search_done')
    # of the 167 circuits of up to 3 elements 36 have such elements and are in no paper: 131 are fitted, with the 4 that papers use; no other one is in the table
    ODD = "[...document.querySelectorAll('#dlg tbody tr')].map(tr => tr._cl.members.map(m => m.cdc)).flat().filter(c => Y.modelRank.structure(Y.circuit.parse(c)).C_beside_C > 0).map(c => Y.modelRank.canon(Y.circuit.parse(c)))"
    beside += [pg.inner_text('.search-status')[:40], '36 left out (a C or Q beside another C or Q)' in pg.evaluate("document.querySelector('.search-count').textContent"), 'are left out, unless catalog/priors.txt lists them' in pg.evaluate("document.querySelector('.search-how').textContent")]
    beside.append(sorted(set(pg.evaluate(ODD)) - {'(CQR)', '[(CQ)R]', '[(QQ)R]', '(C[CQ])'}))
    pg.click('#dlg .btns button.primary'); pg.wait_for_function('!Y.state.S.busy'); r.append(status()[:8]); print('model search from disk:', r)
    assert r == ['1,2,3,4,5', True, 'Search complete', True, True, 'Applied '], r
    # without the tick all 27 circuits of up to 2 elements are fitted, also the four that have such elements, and nothing is said to be left out
    pg.evaluate("void Y.modelSearch.open()"); pg.wait_for_selector('.search-setup'); pg.uncheck('.search-beside'); pg.select_option('.search-max', '2'); pg.select_option('.search-starts', '8')
    pg.click('#dlg .btns button.primary'); pg.wait_for_function("/^Search (complete|stopped)/.test((document.querySelector('.search-status') || {}).textContent || '')", timeout=60000)
    count = pg.evaluate("document.querySelector('.search-count').textContent")
    beside += [pg.inner_text('.search-status')[:38], 'left out' in count + pg.evaluate("document.querySelector('.search-how').textContent"), count[:38]]
    pg.click('#dlg .btns button.primary'); pg.wait_for_function('!Y.state.S.busy'); print('circuits with a C or Q beside another one:', beside)
    assert beside == [True, 1, 'Search complete · 131 of 131 models done', True, True, [], 'Search complete · 27 of 27 models done', False, '27 models scanned · 27 circuits fitted'], beside
    b.close()
    features(p, root, watch, shot)


def features(p, root, watch, shot):
    """The wheel, errors inside the program, Series, correlated parameters, an error of 100 %, the Thorough search, Save PNG, closing the page, recovery copies and My definitions"""
    from PIL import Image
    b = p.chromium.launch(); pg = b.new_page(viewport={'width': 1440, 'height': 900}, accept_downloads=True); pg.set_default_timeout(8000); watch(pg)
    pg.goto('file://' + os.path.join(root, 'index.html')); pg.wait_for_timeout(400)
    status = lambda: pg.inner_text('#status-msg')
    idle = lambda: pg.wait_for_function('!Y.state.S.busy', timeout=60000)
    load = lambda n=2: pg.evaluate(DATA.replace('N;', str(n) + ';'))

    # the wheel over a parameter: a notch is one step, the many small events of a trackpad one step for each 100 px; a list longer than the panel
    # scrolls, and changes a value only over its field
    load(); pg.evaluate("Y.app.showSide('params'); Y.state.setParam('R2', 100)"); value = lambda n='R2': pg.evaluate('n => +Y.state.first().p[n].toPrecision(6)', n)
    turn = lambda dy, times=1, more='{}': pg.evaluate("([dy, n, more]) => { const el = document.querySelector('#param-list [data-name=\"R2\"] .pv'); for (let i = 0; i < n; i++) el.dispatchEvent(new WheelEvent('wheel', Object.assign({ deltaY: dy, bubbles: true, cancelable: true }, more))); }", [dy, times, {'deltaMode': 1} if more == 'lines' else {}])
    row = lambda n: pg.hover('#param-list [data-name="%s"]' % n, position={'x': 12, 'y': 12}); row('R2'); pg.mouse.wheel(0, -100); pg.wait_for_timeout(100); r = [value()]
    for dy, times, more in ((-4, 25, ''), (-3, 2, 'lines'), (-120, 1, ''), (-60, 0, '')): pg.evaluate("Y.state.setParam('R2', 100)"); turn(dy, times, more); r.append(value()); pg.wait_for_timeout(420)
    print('wheel over R2 = 100: a notch, 25 events of 4 px, two in lines, 120 px, none:', r); assert r == [102, 102, 104.04, 102, 100], r
    pg.evaluate("Y.state.setModel(Y.circuit.parse('R(RQ)(RQ)(RQ)(RQ)(RQ)(RQ)(RQ)(RQ)(RQ)(RQ)'))"); pg.wait_for_timeout(150); same = pg.evaluate('JSON.stringify(Y.state.first().p)'); row('R3'); pg.mouse.wheel(0, 120); pg.wait_for_timeout(450)
    r = [pg.evaluate("document.getElementById('param-list').scrollTop") > 50, same == pg.evaluate('JSON.stringify(Y.state.first().p)')]; was = value('R6'); pg.hover('#param-list [data-name="R6"] .pv'); pg.mouse.wheel(0, -100); pg.wait_for_timeout(100); r.append(round(value('R6') / was, 4))
    print('wheel over a long list: scrolled, values kept, over a value:', r); assert r == [True, True, 1.02], r

    # an error inside the program is told, and the fits do not stay busy for ever
    load(3)
    pg.evaluate("(async () => { const keep = Y.state.applyResult, say = console.error; console.error = () => {}; Y.state.applyResult = () => { throw new Error('a test'); }; try { await Y.cmd.fitSelected(); } finally { Y.state.applyResult = keep; console.error = say; } })()"); r = [pg.evaluate('Y.state.S.busy'), status()]
    pg.keyboard.press('F9'); pg.wait_for_timeout(300); idle(); r.append(status().split(' in ')[0]); print('an error inside:', r); assert r[0] is False and r[1].startswith('An error inside the program stopped this action (a test).') and r[2] == 'Fitted 3 of 3 datasets', r

    # Series in Fit options, and F9
    pg.evaluate("Y.app.showSide('fit')"); pg.select_option('#fit-mode', 'series'); r = [[pg.input_value('#fit-mode'), pg.evaluate('Y.app.fitMode()')], pg.get_attribute('#fit-mode-row', 'title')[:26]]; shot(pg, 'p_series'); pg.keyboard.press('F9'); pg.wait_for_timeout(200); idle(); r.append('from neighbour to neighbour, beginning at "p_0"' in status())
    print('Series:', r); assert r == [['series', 'series'], 'For spectra that change st', True], r
    # The explanations of the mode and of the Thorough search are the tooltips of their rows and take no room in the panel. Series and Global need two selected
    # datasets: with fewer the list shows Individual and offers nothing else, a fit is an individual one, and the mode chosen comes back with the selection.
    # The padlocks of Parameters and the model search go by the mode in force.
    tip = lambda: pg.get_attribute('#fit-mode-row', 'title'); pick = lambda n: pg.evaluate('n => Y.state.selectIds(Y.state.S.datasets.slice(0, n).map(d => d.id))', n)
    modes = lambda: pg.evaluate("(l => [l.value, [...l.options].filter(o => o.disabled).map(o => o.value).join(), Y.app.fitMode(), Y.state.S.fitMode])(document.querySelector('#fit-mode'))")
    locks = lambda: pg.evaluate("[...document.querySelectorAll('#param-list .pl')].map(e => !e.hidden)")
    r = [pg.evaluate("['#fit-mode-hint', '#fit-thorough-hint'].map(s => { const e = document.querySelector(s), b = e.getBoundingClientRect(); return [e.className, b.width <= 1 && b.height <= 1, e.textContent === e.previousElementSibling.title && e.textContent.length > 20]; })"), modes()]
    pick(1); r += [modes(), tip(), pg.get_attribute('#btn-fit', 'title')]; pg.keyboard.press('F9'); pg.wait_for_timeout(200); idle(); r.append([status()[:11], 'neighbour' in status()])
    pick(3); r.append(modes()); pg.select_option('#fit-mode', 'global'); r += [modes(), locks(), tip()[:31]]
    pick(1); pg.wait_for_timeout(100); r += [modes(), locks(), tip()[-68:], pg.evaluate("[Y.cmd.why('fit'), Y.cmd.why('searchModels')]")]; pg.keyboard.press('F9'); pg.wait_for_timeout(200); idle(); r.append([status()[:11], pg.evaluate('!!Y.state.first().stats.global')])
    pick(0); r.append(modes()); pick(2); r += [modes(), locks(), pg.evaluate("Y.cmd.why('searchModels')")]; pick(3); pg.select_option('#fit-mode', 'single'); r += [modes(), tip()]
    print('modes and the selection:', r)
    few = 'Series and Global need two or more selected datasets: with fewer, a fit is an individual one.'
    assert r == [[['vh', True, True], ['vh', True, True]], ['series', '', 'series', 'series'],
                 ['single', 'series,global', 'single', 'series'], few + ' Series, the mode chosen, is in force again as soon as two are selected.', 'Fit selected datasets (F9)', ['Fit of p_0:', False],
                 ['series', '', 'series', 'series'], ['global', '', 'global', 'global'], [True] * 4, 'One fit of all selected dataset',
                 ['single', 'series,global', 'single', 'global'], [False] * 4, ' Global, the mode chosen, is in force again as soon as two are selected.'[-68:], ['', ''], ['Fit of p_0:', False],
                 ['single', 'series,global', 'single', 'global'], ['global', '', 'global', 'global'], [True] * 4, 'Select exactly one dataset.',
                 ['single', '', 'single', 'single'], 'Each selected dataset is fitted on its own, in parallel.'], r

    # parameters that the data hardly tell apart, under the fit result
    pg.evaluate("""async () => { Y.state.clearAll(); Y.state.setModel(Y.circuit.parse('R(RQ)(RQ)')); const v = [10, 50, 1e-5, .9, 80, 2e-5, .9], f = Y.dataops.logspace(1e5, .1, 61), z = Y.circuit.impedance(Y.state.S.model.prog, f, Float64Array.from(v));
      const [d] = Y.state.addDatasets([{ name: 'near', f, zr: z.re.map((x, k) => x * (1 + .002 * Math.sin(k * k * 3.1))), zi: z.im.map((x, k) => x * (1 + .002 * Math.cos(k * k * 1.7))) }]); Y.state.names().forEach((n, j) => { d.p[n] = v[j]; }); Y.app.showSide('params'); await Y.cmd.fitSelected(); }""")
    pg.wait_for_timeout(100); r = [pg.inner_text('#param-stats .pairs'), 'hardly told apart by the data: R2 and R3' in pg.evaluate('Y.report.build(Y.state.selected())')]; shot(pg, 'p_correlated'); print('correlated:', r); assert r[0].startswith('R2 and R3 (r = −0.99') and r[1], r
    # an error of exactly 100 % is shown as it is, and only one above 100 % is marked: the rule of the message of the fit
    r = pg.evaluate("""() => { const d = Y.state.first(), n = Y.state.names()[0], was = d.stats.se[n], cell = v => { d.stats.se[n] = v; Y.bus.emit('stats'); const e = document.querySelector('#param-list .prow .ps'); return [e.textContent, e.className]; };
      const out = [cell(100), cell(100.4)]; cell(was); return out; }""")
    print('an error of 100 %:', r); assert r == [['±100%', 'ps'], ['>100%', 'ps lim']], r

    # a series in the workers, from 500 to 860 °C: the data of the first spectrum hardly tell its arcs apart, and a wrong minimum there is not handed on; twice the same result, whichever worker is ready first
    r = pg.evaluate("""async () => { Y.state.clearAll(); Y.state.setModel(Y.circuit.parse('R(RQ)(RQ)GWs')); const S = Y.state.S, f = Y.dataops.logspace(1e6, .1, 57), rnd = Y.randomStream(5, 'series'), names = Y.state.names(), true_ = [], raws = [];
      for (let i = 0; i < 25; i++) { const T = 773 + 15 * i, a = e => Math.exp(e / 8.617e-5 * (1 / T - 1 / 1073)), rq = (R, f0, x) => [R, (2 * Math.PI * f0) ** -x / R, x], v = [.06 * a(.75), ...rq(.012 * a(1), 2e4, .95), ...rq(.035 * a(1), 2.5e3, .85), .045 * a(1.3), a(.9) / 942, .07 / a(.1), .3154], z = Y.circuit.impedance(S.model.prog, f, Float64Array.from(v));
        const n = () => .006 * (rnd() - .5); true_.push(v); raws.push({ name: 'T' + T, f: f.slice(), zr: z.re.map((x, k) => x + n() * Math.hypot(x, z.im[k])), zi: z.im.map((x, k) => x + n() * Math.hypot(x, z.re[k])) }); }
      const l = Y.state.addDatasets(raws), p0 = Y.dataStarts(S.model.prog, l[0].f, l[0].zr, l[0].zi), out = [];
      for (let q = 0; q < 2; q++) { l.forEach(d => names.forEach((m, j) => { d.p[m] = p0[j]; })); Y.state.selectIds(l.map(d => d.id)); Y.state.setFocus(l[0].id); await Y.cmd.fitSelected(true); out.push(JSON.stringify(l.map(d => [d.p, d.stats.msg]))); }
      const wrong = l.filter((d, i) => { const b = Y.fit.run(Object.assign(Y.state.jobFor(d, Y.state.bounds()), { p: Float64Array.from(true_[i]) })); return !(d.stats.ok && d.stats.chi2w < b.chi2w + 10 * b.chi2red); }).map(d => d.name);
      return [Y.pool.usingWorkers(), out[0] === out[1], wrong, l.filter(d => /other start/.test(d.stats.msg)).length]; }"""); print('a series from 500 to 860 C in the workers: workers %s, twice the same %s, wrong %s, tried again %d; %s' % (*r, status()[:160]))
    assert r[0] and r[1] and len(r[2]) <= 2 and r[3] > 0 and 'Fitted 25 of 25 datasets' in status(), r
    # a fit in a worker that ends in a wrong minimum (the faster arc is the last one of the circuit) is tried again from other start values. Under the fit result: the noise of
    # the points, what the other starts gave, parameters that the data do not determine, C and the peak frequency of each R‖Q, these without a fit too
    stats = lambda: dict(pg.evaluate("[...document.querySelectorAll('#param-stats dt')].map(t => [t.textContent, t.nextElementSibling.textContent])")); r = []
    for cdc in ('R(RQ)G', 'RR(RQ)G'):
        pg.evaluate("""async cdc => { Y.state.clearAll(); Y.state.setModel(Y.circuit.parse('R(RQ)G')); const f = Y.dataops.logspace(1e6, .1, 57), z = Y.circuit.impedance(Y.state.S.model.prog, f, Float64Array.from([10, 100, 1e-3, .9, 80, 1e-4]));
          Y.state.addDatasets([{ name: 'order', f, zr: z.re.map((x, k) => x * (1 + .003 * Math.sin(k * k * 3.1))), zi: z.im.map((x, k) => x * (1 + .003 * Math.cos(k * k * 1.7))) }]); Y.state.setModel(Y.circuit.parse(cdc)); Y.app.showSide('params'); await Y.cmd.fitSelected(); }""", cdc)
        pg.wait_for_timeout(100); r.append([stats(), status()]); shot(pg, 'p_second_try_' + str(len(cdc)))
    pg.evaluate("Y.state.setParam('R2', 90)"); pg.wait_for_timeout(100); bare = stats(); print('second try:', r, bare)
    assert r[0][0]['Other starts'].startswith('found from other start values (those given led to a misfit of ') and ' it, converged (' in r[0][0]['Fit'] and 'Note' not in r[0][0] and 'found from other start values' in r[0][1], r
    assert r[0][0]['Noise'].startswith('about 0.') and r[0][0]['R2‖Q1'].startswith('C ') and ', peak at 2.0' in r[0][0]['R2‖Q1'] and r[0][0]['R2‖Q1'].count('±') == 2, r
    assert r[1][0]['Note'] == 'not determined by the data: R1, R2' and 'not determined by the data: R1, R2' in r[1][1], r
    assert list(bare) == ['R3‖Q1'] and '±' not in bare['R3‖Q1'], bare

    # Thorough search (Fit options): ticked at the start, with a hint for each mode; the fits say what the search gave; Stop ends a global fit while the datasets are fitted
    # one by one and while the global fits run, and the next fit has workers again; the keyboard, the command and a low limit of iterations
    load(3); pg.evaluate("Y.app.showSide('fit')"); box = '#fit-thorough'; hint = lambda: pg.get_attribute('#fit-thorough-row', 'title'); under = lambda: pg.evaluate("(e => [e.className, e.textContent])(document.querySelector('#fit-thorough-hint'))"); tips = {}; go = lambda: (pg.keyboard.press('F9'), pg.wait_for_timeout(200), idle(), status())[3]
    r = [pg.is_checked(box), pg.inner_text('label:has(#fit-thorough) .fit-lbl'), hint()[:28]]
    for m in ('series', 'global', 'single'): pg.select_option('#fit-mode', m); tips[m] = hint(); r.append(hint()[:28])
    shot(pg, 'p_thorough'); r.append(go().split(' s, ')[1]); pg.evaluate("Y.app.showSide('params')"); pg.wait_for_timeout(100); r.append(stats()['Other starts'][:19]); pg.evaluate("Y.app.showSide('fit')")
    pg.select_option('#fit-mode', 'global'); g = go(); r.append(['Global fit of 3 datasets: ' in g, g.split('; ')[-1], pg.evaluate("Y.state.S.datasets.every(d => d.stats.global && /; no better fit from 9 other starts$/.test(d.stats.msg))"), pg.evaluate('Y.pool.usingWorkers()')])
    for at in (2, 4):
        pg.evaluate("""async at => { const keep = Y.ui.progress; let hit = false; Y.ui.progress = (d, t) => { keep(d, t); if (!hit && t > 0 && d >= at) { hit = true; Y.cmd.stop(); } }; try { await Y.cmd.globalFit(); } finally { Y.ui.progress = keep; } }""", at); r.append(status())
    r.append('Global fit of 3 datasets: ' in go())
    pg.focus(box); pg.keyboard.press('Space'); r += [pg.is_checked(box), pg.evaluate("[Y.state.S.thorough, localStorage.getItem('yappari.thorough')]"), 'from 9 other starts' in go()]
    pg.select_option('#fit-mode', 'single'); pg.fill('#cmdline', 'thorough'); pg.press('#cmdline', 'Enter'); pg.wait_for_timeout(100); r += [pg.is_checked(box), status()[:19]]
    pg.fill('#fit-max-iter', '30'); pg.press('#fit-max-iter', 'Enter'); pg.wait_for_timeout(100); r += [hint()[:43], 'thorough' in go()]; low = under(); pg.fill('#fit-max-iter', '2500'); pg.press('#fit-max-iter', 'Enter'); pg.wait_for_timeout(100); r.append(hint()[:28])
    # in a series the tooltip says what the box does for the dataset fitted first, and where the rest is told; a box that is ticked and does nothing now says so under it, in one short line
    print('Thorough search:', r, low, under(), tips['series'])
    assert tips['series'] == 'The dataset fitted first, the one shown in Parameters, is also fitted from 64 or more other sets of start values, and a clearly better result takes the place of the one from your values. For the other datasets see the Help, “Other start values”.', tips
    assert low == ['hint fit-mode-hint', 'Not made now: Max iterations is 30 or fewer.'] and under()[0] == 'vh' and under()[1] == hint(), (low, under())
    assert r == [True, 'Thorough search', 'Every fit is also made from ', 'The dataset fitted first, th', 'The datasets are fitted as a', 'Every fit is also made from ', 'with the thorough search: 3 converged.', 'no better fit from ',
                 [True, 'no better fit from 9 other starts. Fit flags of p_0 used for all.', True, True], 'Global fit stopped; the parameters are unchanged.', 'Global fit stopped; the parameters are unchanged.', True,
                 False, [False, 'false'], False, True, 'Thorough search on:', 'Not made now: Max iterations is 30 or fewer', False, 'Every fit is also made from '], r
    # a number entered for a setting: one in range is never marked as refused, however many follow each other; one out of range is marked and named, the number
    # in use stays, and Esc shows it again. Also in the Settings tab, for a setting with other rules
    mark = lambda s: pg.evaluate("s => (e => [e.classList.contains('invalid'), e.getAttribute('aria-invalid'), e.value])(document.querySelector(s))", s)
    def enter(s, key, texts):
        out = []
        for text in texts: pg.fill(s, text); pg.press(s, 'Enter'); pg.wait_for_timeout(80); out.append(mark(s) + [pg.evaluate('k => Y.state.S.settings[k]', key)])
        return out
    r = enter('#fit-max-iter', 'maxIter', ('40', '50', '60', '0')); r.append(status()); pg.press('#fit-max-iter', 'Escape'); r.append(mark('#fit-max-iter')); r += enter('#fit-max-iter', 'maxIter', ('2500',))
    pg.evaluate("Y.app.showTab('params')"); was = pg.input_value('#set_simPoints'); r += enter('#set_simPoints', 'simPoints', ('50', '60', '1')); r.append(status()); r += enter('#set_simPoints', 'simPoints', (was,)); pg.evaluate("Y.app.showTab('nyq')")
    print('numbers entered for settings:', r)
    assert r[:4] == [[False, None, '40', 40], [False, None, '50', 50], [False, None, '60', 60], [True, 'true', '0', 60]] and r[4].startswith('Max iterations: ') and r[5:7] == [[False, None, '60'], [False, None, '2500', 2500]], r
    assert r[7:10] == [[False, None, '50', 50], [False, None, '60', 60], [True, 'true', '1', 60]] and r[10].startswith('Points, log spaced: ') and r[11] == [False, None, was, int(was)], r
    # a global fit that goes wrong from the values given (two arcs that move by a factor of 1000 along the list, all datasets with the values of the fifth): with the
    # search the workers find the best minimum; the candidates stop sooner than the fit, and the one that takes its place is fitted to the end
    r = pg.evaluate("""async () => {
      const N = 8, f = Y.dataops.logspace(1e6, .1, 50), rnd = Y.randomStream(7, 'global search'), values = i => { const t = 10 ** (-3 * i / (N - 1)); return [10, 60, 1e-4 * t, .9, 90, 3e-3 * t, .88]; };
      Y.state.clearAll(); Y.state.setModel(Y.circuit.parse('R(RQ)(RQ)')); const prog = Y.state.S.model.prog, names = Y.state.names(), e = () => .006 * (rnd() - .5);
      const l = Y.state.addDatasets(Array.from({ length: N }, (_, i) => { const z = Y.circuit.impedance(prog, f, Float64Array.from(values(i)));
        return { name: 'g' + i, f: f.slice(), zr: z.re.map((x, k) => x + e() * Math.hypot(x, z.im[k])), zi: z.im.map((x, k) => x + e() * Math.hypot(x, z.re[k])) }; }));
      names.forEach(nm => Y.state.setShared(nm, /_n$/.test(nm))); Y.state.selectIds(l.map(d => d.id));
      const many = Y.pool.fitMany, calls = []; Y.pool.fitMany = (jobs, a, b, o) => { if (o && o.module === 'globalFit') calls.push(jobs.map(j => j.tol)); return many(jobs, a, b, o); };
      const fit = async (k, thorough) => { l.forEach((d, i) => names.forEach((nm, j) => { d.p[nm] = values(k == null ? i : k)[j]; d.fit[nm] = true; d.stats = null; })); Y.state.setFocus(l[k || 0].id);
        Y.state.setThorough(thorough); await Y.cmd.globalFit(); return Y.state.S.datasets[0].stats.globalChi2red; };
      try { const ref = await fit(null, false), plain = await fit(4, false), found = await fit(4, true);
        return [plain / ref > 100, found / ref < 1.001, document.getElementById('status-msg').textContent.split('; ').pop(), calls, Y.pool.usingWorkers(), l.every(d => d.p.Q1 < d.p.Q2), Y.state.S.settings.tol]; }
      finally { Y.pool.fitMany = many; Y.state.setThorough(true); } }""")
    print('Global search:', r[:3], r[4:])
    assert r[:2] == [True, True] and re.match(r'found from other start values \(those given led to a χ² \d[\d.]* times as large\)\. Fit flags of g4 used for all\.$', r[2]), r
    assert r[3] == [[r[6]] + [1e-6] * 9, [r[6]]] and r[6] < 1e-6 and r[4:6] == [True, True], r

    # Save PNG: in light mode drawn for publication, white, 600 dpi, wide; in dark mode as on the screen. The view on the screen stays as it is
    r = []; load(); pg.evaluate("Y.app.showTab('nyq')"); pg.mouse.move(5, 5)          # not over a parameter, whose band would be on the plot
    for theme, tab in (('light', 'nyq'), ('light', 'zr'), ('light', 'd3'), ('dark', 'nyq')):
        pg.evaluate("([t, v]) => { Y.state.setSetting('theme', t); Y.app.showTab(v); }", [theme, tab]); pg.wait_for_timeout(200); before = pg.evaluate("document.querySelector('.pane.on canvas').toDataURL()")
        with pg.expect_download() as dl: pg.click('#ptools [data-plot-action="png"]')
        pg.wait_for_function("document.getElementById('status-msg').textContent.startsWith('Saved the plot')"); im = Image.open(dl.value.path()); corner = im.convert('RGB').getpixel((2, 2)); r.append([theme, tab, im.size[0], round((im.info.get('dpi') or [0])[0]), corner == (255, 255, 255), 'for publication: white background' in status(), before == pg.evaluate("document.querySelector('.pane.on canvas').toDataURL()")])
    pg.evaluate("Y.state.setSetting('theme', 'light')"); print('Save PNG:', r)
    assert [x[2:] for x in r[:3]] == [[2400, 600, True, True, True]] * 3 and r[3][3:] == [0, False, False, True], r

    # the same from the File menu, in the Spectra and the DRT tab, with the keyboard; on a tab without a plot the item is greyed and says why
    r = []; item = lambda: pg.locator('#menu-pop').get_by_role('menuitem', name='Save plot as PNG', exact=True)
    for tab in ('nyq', 'd3', 'drt'):
        pg.evaluate("v => Y.app.showTab(v)", tab); pg.wait_for_timeout(300); pg.evaluate('Y.ui.toast("-", "info")'); pg.click('[data-menu="file"]'); item().focus()
        with pg.expect_download() as dl: pg.keyboard.press('Enter')
        pg.wait_for_function("document.getElementById('status-msg').textContent.startsWith('Saved the plot')"); r.append([dl.value.suggested_filename.split('_')[1], Image.open(dl.value.path()).size[0]])
    pg.evaluate("Y.app.showTab('model')"); pg.click('[data-menu="file"]'); shot(pg, 'p_file_menu'); r.append([item().get_attribute('aria-disabled'), item().get_attribute('title')]); pg.keyboard.press('Escape'); pg.evaluate("Y.app.showTab('nyq')")
    print('Save plot as PNG, File menu:', r); assert r == [['nyq', 2400], ['d3', 2400], ['drt', 2400], ['true', 'Open the Spectra or DRT tab first. The tab shown has no plot to save.']], r

    # the DRT toolbar: Search λ, Autoscale, Save DRT and Save PNG have one size
    pg.evaluate("Y.app.showTab('drt')"); r = pg.eval_on_selector_all('#pane-drt .drt-tools button', "l => l.map(e => [e.textContent, Math.round(e.offsetWidth), Math.round(e.offsetHeight)])"); pg.evaluate("Y.app.showTab('nyq')")
    print('DRT buttons:', r); assert [x[0] for x in r] == ['Search λ…', 'Autoscale', 'Save DRT', 'Save PNG'] and len(set((x[1], x[2]) for x in r)) == 1, r

    # labels with the real font: nine frequencies on two spectra that nearly coincide, none over another
    r = pg.evaluate("""() => { const l = [], C = CanvasRenderingContext2D.prototype, f = C.fillText, S = Y.state.S; Y.state.selectIds(S.datasets.map(d => d.id)); [1e5, 3e4, 1e4, 3e3, 1e3, 300, 100, 30, 10].forEach(v => Y.cmd.addLabels(v)); Y.plots.refresh(false);
      return new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => { C.fillText = function (t, x, y) { if (this.textBaseline === 'bottom' && this.textAlign === 'left') l.push([x, y - Y.theme.get().fontSize, x + this.measureText(t).width, y]); return f.apply(this, arguments); };
        try { Y.plots._plots.nyq.draw(); } finally { C.fillText = f; }
        done([l.length, l.filter((a, i) => l.some((b, j) => j < i && Math.min(a[2], b[2]) > Math.max(a[0], b[0]) && Math.min(a[3], b[3]) > Math.max(a[1], b[1]))).length]); }))); }""")
    shot(pg, 'p_labels'); print('labels, overlaps:', r); assert r[0] >= 12 and r[1] == 0, r

    # closing the page: it asks only with unsaved changes; the last change is in the recovery copy, which the next start offers, once
    ctx = b.new_context(viewport={'width': 1440, 'height': 900}, accept_downloads=True); q = ctx.new_page(); q.set_default_timeout(8000); watch(q); asked = []; q.on('dialog', lambda d: (asked.append(d.type), d.accept()))
    q.goto('file://' + os.path.join(root, 'index.html')); q.wait_for_timeout(400); q.mouse.click(5, 5); say = lambda: q.inner_text('#status-msg'); r = [say()[:6]]
    q.evaluate(DATA.replace('N;', '2;')); q.evaluate("Y.state.setParam('R1', 123)"); q.reload(); q.wait_for_function("!document.getElementById('status-undo').hidden"); r += [len(asked), say()[:45]]; q.click('#status-undo'); q.wait_for_selector('#dlg[open] table.copies'); shot(q, 'p_recovery')
    q.click('#dlg .btns button.primary'); q.wait_for_function('Y.state.S.datasets.length === 2'); r += [q.evaluate('Y.state.first().p.R1'), say()[:30]]
    with q.expect_download(): q.keyboard.press('Control+s')
    q.evaluate("Y.app.showTab('zr'); Y.state.setSetting('plotAuto', false)"); asked.clear(); q.reload(); q.wait_for_timeout(500); r += [len(asked), say()[:6], q.is_visible('#status-undo')]
    q.click('[data-menu="file"]'); q.locator('#menu-pop button', has_text='Recovery copies').click(); q.wait_for_selector('#dlg[open] table.copies'); r.append(q.eval_on_selector_all('table.copies tbody tr', "l => l.map(e => e.lastChild.textContent)")); q.keyboard.press('Escape'); ctx.close()
    print('closing and recovery:', r); assert r == ['Ready.', 1, 'The project of the last session was not saved.'[:45], 123, 'Restored the recovery copy of ', 0, 'Ready.', False, ['was saved', 'not saved']], r

    # My definitions (File, Custom format), in a page opened from disk, where no preset can be loaded: a definition is kept by the browser under its description, replaced
    # after a question that stands in the dialog, used by File, Auto, and removed. The next start tells of a kept list that it cannot use, and the Thorough search stays off
    ctx = b.new_context(viewport={'width': 1440, 'height': 900}); q = ctx.new_page(); q.set_default_timeout(8000); watch(q); q.on('dialog', lambda d: d.accept()); q.goto('file://' + os.path.join(root, 'index.html')); q.wait_for_timeout(400)
    kept = lambda: q.evaluate("(JSON.parse(localStorage.getItem('yappari.mydefs')) || { list: [] }).list.map(d => [d.description, d.column_zi])"); msg = lambda: q.inner_text('#dlg-msg'); note = lambda: q.inner_text('#preset-status'); key = lambda k: '#dlg [data-key="%s"]' % k
    off = lambda: q.get_attribute('#def-remove', 'aria-disabled'); closed = lambda: q.wait_for_function("!document.getElementById('dlg').open")
    def dialog(): q.click('[data-menu="file"]'); q.locator('#menu-pop button', has_text='Custom format').click(); q.wait_for_selector('#dlg[open] #f_preset'); q.wait_for_function("!/Loading/.test(document.getElementById('f_preset').textContent)")
    dialog(); r = [note()[:31], q.eval_on_selector_all('#f_preset option', 'l => l.map(o => o.textContent)'), off()]; q.click('#def-remove', force=True); r.append(msg())
    q.fill(key('description'), ' '); q.click('#def-keep'); r.append([q.inner_text('#f_description_err'), q.evaluate('document.activeElement.id'), kept()])
    q.fill(key('description'), 'Lab A'); q.select_option(key('separator'), 'semicolon'); q.select_option(key('impedance_unit'), 'kOhm')
    for k, v in (('comment_prefix', '#'), ('column_freq', '2'), ('column_zr', '3'), ('column_zi', '4'), ('detect_contains', '#mylab')): q.fill(key(k), v)
    q.focus('#def-keep'); q.keyboard.press('Enter'); q.wait_for_timeout(100); r.append([note(), msg()[:44], q.input_value('#f_preset'), kept(), off()]); shot(q, 'p_my_definitions')
    q.click('#def-keep'); r.append(msg())
    q.fill(key('column_zi'), '5'); r.append([q.input_value('#f_preset'), note()]); q.click('#def-keep'); q.wait_for_selector('#dlg .ask'); shot(q, 'p_my_definitions_ask')
    r.append([q.inner_text('#dlg .ask p'), q.eval_on_selector_all('#dlg .ask button', 'l => l.map(e => e.textContent)'), q.evaluate('document.activeElement.textContent')])
    q.keyboard.press('Escape'); q.wait_for_timeout(100); r.append([q.evaluate("document.getElementById('dlg').open"), q.locator('#dlg .ask').count(), q.evaluate('document.activeElement.id'), kept()])
    q.click('#def-keep'); q.wait_for_selector('#dlg .ask'); q.keyboard.press('Shift+Tab'); q.keyboard.press('Enter'); q.wait_for_timeout(100); r.append([msg()[:16], kept(), q.input_value('#f_preset')])
    q.keyboard.press('Escape'); closed(); text = '#mylab\n' + ''.join('%d;%g;%g;7;%g\n' % (k + 1, f, 1 + k / 10, -.2 - k / 10) for k, f in enumerate((1e3, 100, 10, 1, .1)))
    q.evaluate("t => Y.cmd.readFiles([new File([t], 'm1.dat')], 'auto')", text); q.wait_for_function('Y.state.S.datasets.length === 1'); r.append([q.inner_text('#status-msg').split('. ')[-1], q.evaluate('(d => [d.f[0], d.zr[0], Math.round(d.zi[0])])(Y.state.S.datasets[0])')])
    dialog(); r.append([note()[:26], q.eval_on_selector_all('#f_preset optgroup', 'l => l.map(g => [g.label, [...g.children].map(o => o.textContent)])')])
    q.fill(key('description'), 'x'); q.select_option('#f_preset', 'my:Lab A'); r.append([note(), q.input_value(key('description')), q.input_value(key('column_zi')), q.input_value(key('detect_contains')), off()])
    q.click('#def-remove'); q.wait_for_selector('#dlg .ask'); r.append(q.inner_text('#dlg .ask p')); q.locator('#dlg .ask button', has_text='Remove').click(); q.wait_for_timeout(100); r.append([note(), msg()[:36], kept(), q.input_value('#f_preset'), off()])
    q.keyboard.press('Escape'); closed(); q.evaluate("localStorage.setItem('yappari.mydefs', JSON.stringify({ version: 0, list: [1] })); Y.state.setThorough(false)"); q.reload(); q.wait_for_timeout(500)
    r.append([q.evaluate("Y.ui.logEntries().filter(e => /^My definitions/.test(e.msg)).map(e => e.kind + ': ' + e.msg.split(' Load ')[0])"), q.evaluate("localStorage.getItem('yappari.mydefs')"), q.evaluate('Y.state.S.thorough'), q.is_checked('#fit-thorough')]); ctx.close()
    print('My definitions:', r)
    assert r == ['No definition of your own yet. ', ['None (manual settings)', 'Not available'], 'true', 'Choose one of My definitions in the list first.',
                 ['Give the definition a description: it is its name in My definitions.', 'f_description', []],
                 ['Lab A is in My definitions.', 'Kept “Lab A” in My definitions of this brows', 'my:Lab A', [['Lab A', 4]], None], '“Lab A” is in My definitions already, with these settings.', ['', 'Manual settings (edited).'],
                 ['My definitions has a definition “Lab A” with other settings. Replace it with the settings of this dialog?', ['Replace', 'Cancel'], 'Cancel'], [True, 0, 'def-keep', [['Lab A', 4]]],
                 ['Replaced “Lab A”', [['Lab A', 5]], 'my:Lab A'], ['Format: Lab A (My definitions).', [1000, 1000, -200]],
                 ['1 definition of your own. ', [['My definitions, kept by this browser', ['Lab A']], ['Presets of the program', ['Not available']]]], ['Lab A loaded from My definitions.', 'Lab A', '5', '#mylab', None],
                 'Remove “Lab A” from My definitions? The browser keeps no copy of it. Its settings stay in this dialog.', ['Manual settings (those of Lab A).', 'Removed “Lab A” from My definitions.', [], '', 'true'],
                 [['warn: My definitions, kept by this browser: the list is not one that this version of the program writes, and was emptied.'], '{"version":1,"list":[]}', False, False]], r
    b.close()


if __name__ == '__main__':
    from playwright.sync_api import sync_playwright
    sys.stdout.reconfigure(encoding='utf-8')
    here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    out = os.path.abspath(sys.argv[1]) if len(sys.argv) > 1 else os.path.join(here, 'test-output', 'browser'); os.makedirs(out, exist_ok=True); errors = []
    def watch(pg):
        pg.on('console', lambda m: errors.append(m.type + ': ' + m.text) if m.type in ('error', 'warning') else None)
        pg.on('pageerror', lambda e: errors.append('PAGEERROR: ' + str(e)))
    with sync_playwright() as p: (features if 'features' in sys.argv[2:] else run)(p, here, watch, lambda pg, name: pg.screenshot(path=os.path.join(out, name + '.png')))
    print('\n'.join(errors) or 'no console errors or warnings'); assert not any(e.startswith(('PAGEERROR:', 'error: [')) for e in errors)
