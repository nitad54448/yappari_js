/* Run with: node tests/run_units_tests.js. The units of data files and projects (js/core/units.js, the readers, the writers and the project):
 * every spelling of a unit, the units of the columns of a table, what is told when a unit is missing or in doubt, that the files
 * written by Yappari JS are read back with the same units, that the manual says what the program does, and the commands on units. */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), assert = require('assert');
require('./xml_shim.js');
function load(f) { vm.runInThisContext(fs.readFileSync(path.join(__dirname, '..', 'js', f + '.js'), 'utf8'), { filename: f }); }
['core/namespace', 'core/units', 'core/elements', 'core/circuit', 'core/linalg', 'core/fit', 'core/globalfit', 'core/dataops', 'core/kk', 'core/drt', 'io/readers', 'io/writers', 'state'].forEach(load);
const Y = globalThis.Y, U = Y.units, R = Y.readers, W = Y.writers;
// every warning and error of the readers in these tests, compared with the manual in section 7
const said = new Set();
['gamryDTA', 'biologicMPT', 'threeColumns', 'headerTable', 'mfliCsv', 'zview', 'versa', 'custom', 'numericBlocks', 'auto', 'autoRead'].forEach(k => {
  const fn = R[k];
  R[k] = function () { try { const out = fn.apply(R, arguments); out.warnings.forEach(w => said.add(w)); return out; } catch (e) { said.add(e.message); throw e; } };
});
let checks = 0, failed = 0;
function test(name, fn) {
  checks++;
  try { fn(); } catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + String(e.message).split('\n').join('\n     ').slice(0, 1200)); }
}
const near = (a, b) => a === b || Math.abs(a - b) <= 1e-4 * Math.max(Math.abs(a), Math.abs(b)) || (Math.abs(a) < 1e-9 && Math.abs(b) < 1e-9);
const close = (a, b, what) => assert(near(a, b), what + ': ' + a + ' instead of ' + b), all = a => Array.from(a);
const show = v => Array.from(v || [], x => Number(x.toPrecision(6))).join(',');

// Reads a text as File, Auto does and compares: f, zr, zi, sr, si (the first values, or fewer), unit, given (the units named in the file), format,
// sets (the number of datasets, 1 without it) and doubt: a pattern that one warning has to match, null for no warning at all.
function reads(name, text, want, read) {
  test(name + ': ' + JSON.stringify(text.slice(0, 90)), () => {
    let d;
    try { d = (read || (t => R.autoRead(t, 'x.txt', [])))(text); }
    catch (e) { if (want.error) { assert.match(e.message, want.error); return; } throw e; }
    assert(!want.error, 'read, but it should be refused: f ' + show(d[0].f) + '; Zr ' + show(d[0].zr) + '; Zi ' + show(d[0].zi));
    const got = 'f ' + show(d[0].f) + '; Zr ' + show(d[0].zr) + '; Zi ' + show(d[0].zi) + (d[0].sr ? '; σ ' + show(d[0].sr) + ' | ' + show(d[0].si) : '') + '; ' + d[0].unit +
      ' (' + JSON.stringify(d[0].given) + '); ' + d.format + '\n' + d.warnings.join('\n');
    ['f', 'zr', 'zi', 'sr', 'si'].forEach(k => { if (want[k]) assert(d[0][k] && want[k].every((v, i) => Number.isNaN(v) ? Number.isNaN(d[0][k][i]) : near(d[0][k][i], v)), k + ' should be ' + want[k] + '; got ' + got); });
    if (want.sr === null) assert(!d[0].sr, 'no standard deviations expected; got ' + got);
    assert.equal(d[0].unit, want.unit || 'Ω', 'unit; got ' + got);
    assert.equal(d.length, want.sets || 1, 'datasets; got ' + got);
    if (want.given) assert.deepEqual(d[0].given, want.given, got);
    if (want.from !== undefined) assert.equal(d[0].from || null, want.from, 'origin of the unit; got ' + got);
    if (want.degrees !== undefined) assert.equal(!!d[0].degrees, want.degrees, 'phase read in degrees without a unit; got ' + got);
    if (want.format) assert.match(d.format, want.format, got);
    if (want.doubt === null) assert.deepEqual(d.warnings, [], got);
    else if (want.doubt) [].concat(want.doubt).forEach(rx => assert(d.warnings.some(w => rx.test(w)), 'no warning matches ' + rx + '; got ' + got));
    d.warnings.forEach(w => assert(/^[A-Z"].*\.$/s.test(w), 'a warning is a full sentence: ' + w));
  });
}
module.exports = { reads, test };

// ---------------------------------------------------------------- 1. tables with column headings
// two rows that most cases use: f 1000 and 100, Zr 10 and 20, Zi -5 and -8, all in the units of the headings
const rows = '1000,10,-5\n100,20,-8\n', kRows = '1,10,-5\n0.1,20,-8\n';
const F = [1000, 100], ZR = [10, 20], ZI = [-5, -8], K = v => v.map(x => x * 1000);
const plain = (o) => Object.assign({ f: F, zr: ZR, zi: ZI }, o), kilo = o => Object.assign({ f: F, zr: K(ZR), zi: K(ZI) }, o);
const tab = s => s.replace(/,/g, '\t');

// headings and columns
reads('comment mark alone, spaces, 5 columns', '# freq(Hz) Zr(kOhm) Zi(kOhm) Zmod(kOhm) phase(deg)\n1000 10 -5 11.18 -26.57\n100 20 -8 21.54 -21.8\n', kilo({ doubt: null }));
reads('comment mark alone, spaces, 4 columns', '# freq(Hz) Zr(kOhm) Zi(kOhm) T(K)\n1000 10 -5 300\n100 20 -8 300\n', kilo({ doubt: null }));
reads('comment mark %', '% freq Zr Zi err1 err2\n1000 10 -5 1 1\n100 20 -8 1 1\n', plain());
reads('comment mark, |Z| and phase', '# freq(Hz) |Z|(kOhm) phase(deg) T(K)\n1000 10 -40 300\n100 20 -75 300\n', { f: F, zr: [7660.44, 5176.38], zi: [-6427.88, -19318.5], doubt: null });
reads('units after a space count as columns', "Freq Hz Z' kOhm Z'' kOhm |Z| kOhm Phase deg\n1000 10 -5 11.18 -26.57\n100 20 -8 21.54 -21.8\n", kilo());
reads('units with a space after a slash', "Freq/Hz Z'/kOhm cm2 Z''/kOhm cm2 T/K\n1000 10 -5 300\n100 20 -8 300\n", kilo({ unit: 'Ω·cm²' }));
reads('headings padded with an empty column', 'freq (Hz)\t\tZr (kOhm)\tZi (kOhm)\tT (K)\n1000\t10\t-5\t300\n100\t20\t-8\t300\n', kilo({ doubt: /^The line of the headings has empty fields, 1 in all, and the rows have a value for each of the other 4 headings, so the empty fields were left out\. Check the plots\.$/ }));
reads('row names without a heading (write.table of R)', 'freq Zr Zi\n1 1000 10 -5\n2 100 20 -8\n', plain());
reads('real and imaginary part of E before Z', 'freq (Hz),E Real (V),E Imag (V),Z Real (kOhm),Z Imag (kOhm)\n1000,0.01,0.002,10,-5\n100,0.01,0.003,20,-8\n', kilo({ doubt: null }));
reads('real and imaginary part of eps before Z', 'freq (Hz),eps real,eps imag,Z Real (kOhm),Z Imag (kOhm)\n1000,0.01,0.002,10,-5\n100,0.01,0.003,20,-8\n', kilo());
reads('imaginary part of Y between', 'freq (Hz),Zreal (kOhm),Y imag (S),Zimag (kOhm),x\n1000,10,0.002,-5,1\n100,20,0.003,-8,1\n', kilo());
reads('Real Time is no Zr', "Real Time (s)\tFrequency (Hz)\tZ' (kOhm)\tZ'' (kOhm)\n12.5\t1000\t10\t-5\n13.5\t100\t20\t-8\n", kilo({ doubt: null }));
reads('T real is no Zr', 'T set (K),T real (K),freq (Hz),Zr (kOhm),Zi (kOhm)\n300,299.8,1000,10,-5\n300,299.9,100,20,-8\n', kilo());
reads('areal capacitance is no Zr', 'freq (Hz),areal capacitance (F/cm2),Zr (kOhm),Zi (kOhm)\n1000,0.1,10,-5\n100,0.1,20,-8\n', kilo());
reads('image is no Zi', 'freq (Hz),image,Zr (kOhm),Zi (kOhm)\n1000,1,10,-5\n100,2,20,-8\n', kilo());
reads('Zref is no Zr', 'freq (Hz),Zref (Ohm),Zr (kOhm),Zi (kOhm)\n1000,50,10,-5\n100,50,20,-8\n', kilo());
reads('Zimp is no Zi', 'freq (Hz),Zimp (kOhm),Zr (kOhm),Zi (kOhm)\n1000,11.18,10,-5\n100,21.54,20,-8\n', kilo());
reads('|Z| and phase beside Y', 'freq (Hz),|Z| (kOhm),phase (deg),Y real (mS),Y imag (mS)\n1000,10,-30,0.0866,0.05\n100,20,-60,0.025,0.0433\n', { f: F, zr: [8660.25, 10000], zi: [-5000, -17320.5] });
['Zr: kOhm', 'Zr in kOhm', 'Zr kOhm', 'Zr = kOhm', 'Zreal: kOhm', 'Re: kOhm', "Z' in kOhm"].forEach(h => reads('a unit without a bracket or a slash', 'f in Hz\t' + h + '\t' + h.replace(/^Zreal/, 'Zimag').replace(/^Zr/, 'Zi').replace(/^Re/, 'Im').replace("Z'", "Z''") + '\n' + tab(rows), kilo({ doubt: null, format: /headers/ })));
reads('|Z| and phase, units without a bracket', 'f in kHz\t|Z| in kOhm\tphase: deg\n1\t10\t-30\n0.1\t20\t-60\n', { f: F, zr: [8660.25, 10000], zi: [-5000, -17320.5], doubt: null });
reads('Zr in two units, written in two ways', 'freq/Hz,Re(Z)/kOhm,Im(Z)/kOhm,Zr/kOhm.cm2,Zi/kOhm.cm2\n1000,10,-5,1,-0.5\n100,20,-8,2,-0.8\n', kilo({ doubt: /^Zr is in the columns "Re\(Z\)\/kOhm" and "Zr\/kOhm\.cm2": "Re\(Z\)\/kOhm" was read\.$/ }));
reads('the same heading twice', 'freq/Hz,Zr/kOhm,Zi/kOhm,Zr/kOhm\n1000,10,-5,1\n100,20,-8,2\n', kilo({ doubt: /^The heading "Zr\/kOhm" occurs 2 times: the first of these columns was read\.$/ }));
reads('the impedance of two electrodes', 'freq/Hz,Re(Z)/Ohm,-Im(Z)/Ohm,Re(Zce)/Ohm,-Im(Zce)/Ohm\n1000,10,5,1,0.5\n100,20,8,2,0.8\n', plain({ doubt: null }));
reads('more values than headings', 'freq/Hz,Zr/kOhm,Zi/kOhm\n1000,10,-5,1\n100,20,-8,2\n', kilo({ doubt: /^There are 3 headings but 4 values in a row\./ }));
reads('headings that do not fit the rows', 'a\tfreq/Hz\tZr (kOhm)\tZi (kOhm)\tT\tU\n' + tab(rows), plain({ doubt: [/^The headings "a\tfreq.*" do not fit the columns below, so columns 1, 2 and 3 were read as f, Zr and Zi, without the units of these headings\. Check the plots\. If Z is in kΩ, set this unit in Data, Correct unit of Z\.$/] }));
reads('headings that do not fit the rows, f in kHz and Z in Ω', 'a\tf (kHz)\tZr (Ohm)\tZi (Ohm)\tT\tU\n' + tab(kRows), { f: [1, 0.1], zr: ZR, zi: ZI, doubt: /Check the plots\. If f is in kHz, write one heading for each column and read the file again\.$/ });
reads('headings of two words with one space between the columns', 'Frequency Z real (kOhm) Z imag (kOhm)\n1000 10 -5\n100 20 -8\n', plain({ doubt: /^The headings "Frequency Z real \(kOhm\) Z imag \(kOhm\)" do not fit .* If Z is in kΩ, set this unit in Data, Correct unit of Z\.$/ }));
test('the units of headings that do not fit are told once', () => assert.equal(R.autoRead('Frequency Z real (kOhm) Z imag (kOhm)\n1000 10 -5\n100 20 -8\n', 'x.txt', []).warnings.length, 1));
test('headings of several words with two spaces or more between them are counted against the values of a row', () => {
  const lines = (h, more, tail) => [h].concat([1000, 100, 10].map((f, i) => (more ? more + ' ' : '') + f + '  ' + (i + 1) + '   ' + (-i - 1) + (tail ? '  ' + tail : ''))).join('\n') + '\n';
  const good = (t, unit, k, f1) => ['autoRead', 'headerTable', 'threeColumns'].forEach(e => {
    const by3 = e === 'threeColumns'; if (by3 && !/^\W*Freq/.test(t)) return;
    const d = by3 ? [].concat(R.threeColumns(t, 'x.txt', 'auto')) : e === 'autoRead' ? R.autoRead(t, 'x.txt', []) : R.headerTable(t, 'x.txt'), w = by3 ? d[0].warnings || [] : d.warnings;
    assert.deepEqual([d[0].f[0], d[0].zr[0], d[0].zi[2], d[0].unit].map(v => typeof v === 'number' ? Number(v.toPrecision(9)) : v), [f1 || 1000, k, -3 * k, unit], e + ': ' + t); assert.deepEqual(w || [], [], e + ': ' + t);
  });
  good(lines('Frequency (Hz)  Z real (kOhm)  Z imag (kOhm)'), 'Ω', 1000);
  good(lines('# Frequency (Hz)   Z real (Ohm cm2)   Z imag (Ohm cm2)'), 'Ω·cm²', 1);
  good(lines('Freq <kHz>  Zr <kOhm>  Zi <kOhm>'), 'Ω', 1000, 1e6);
  good(lines('Freq <rad s-1>  Zr <mOhm cm2>  Zi <mOhm cm2>'), 'Ω·cm²', 1e-3, Number((1000 / 2 / Math.PI).toPrecision(9)));
  good(lines('Point no  Frequency (Hz)  Z real (kOhm)  Z imag (kOhm)  Range', '7', '5'), 'Ω', 1000);
  good(lines('Start Freq   f   Z re   Impedance imaginary part   Remark', '5', 'x'), 'Ω', 1); good(lines('Start Freq   Freq   Zr   Zi', '5'), 'Ω', 1); good(lines('Real time  Freq Hz  Zr Ohm  Zi Ohm  I DC', '5', '0'), 'Ω', 1);
  good(lines('Sample name  Freq  Z real  Z imag  Bias', 'A1', '0'), 'Ω', 1); good(lines('Sample  ν <Hz>  Zre <kOhm>  Zim <kOhm>  Range  pO2 <bar>', 'LSCF', '3 0.21'), 'Ω', 1000);
  good('Frequency  Z real  Z imag\nkHz   kOhm cm2   kOhm cm2\n1000  1  -1\n100  2  -2\n10  3  -3\n', 'Ω·cm²', 1000, 1e6);
});
test('headings that do not fit are told also when the rows begin with a text', () => {
  const d = R.autoRead('Sample name f Zr Zi Range\nA1 1000 10 -1 3\nA1 100 20 -2 3\nA1 10 30 -3 3\n', 'x.txt', []);
  assert(d.warnings.some(w => /^There are 6 headings but 5 values in a row\. The columns were counted from the left: check the plots\.$/.test(w)), String(d.warnings));
  const good = R.autoRead('Sample\tf\tZr\tZi\tRemark\nA1\t1000\t10\t-1\nA1\t100\t20\t-2\n', 'x.txt', []); assert.equal(good[0].f[0], 1000); assert.deepEqual(good.warnings, []);
});
reads('admittance only', 'freq (Hz),Yreal (S),Yimag (S)\n1000,0.08,0.04\n100,0.043,0.017\n', { error: /admittance/ });
['E Real (V),E Imag (V)', 'Epsilon real,Epsilon imag', 'Permittivity (real),Permittivity (imag)', 'M real,M imag', 'Creal (F),Cimag (F)', 'I Real (A),I Imag (A)'].forEach(h =>
  reads('another quantity', 'freq (Hz),' + h + '\n' + rows, { error: /no f, Zr and Zi .*were found/ }));
reads('two tables, the second in S', "Freq (Hz)\tZ' (kOhm)\tZ'' (kOhm)\n1000\t10\t-5\n100\t20\t-8\n\nFreq (Hz)\tY' (S)\tY'' (S)\n1000\t0.08\t0.04\n100\t0.043\t0.017\n", kilo({ doubt: /Y'/ }));
reads('two tables, the second without f', "Freq (Hz)\tZ' (kOhm)\tZ'' (kOhm)\n1000\t10\t-5\n100\t20\t-8\n\ntau (s)\tg (Ohm)\terr\n0.001\t3\t0.1\n0.01\t4\t0.1\n", kilo({ doubt: /tau/ }));

// spellings of the unit of Z in both headings
function both(u, want, note) { reads('unit ' + (note || u), 'freq (Hz),Zr (' + u + '),Zi (' + u + ')\n' + rows, want); }
both('Ohm cm2', plain({ unit: 'Ω·cm²', doubt: null }));
both('Ohm m2', { f: F, zr: [1e5, 2e5], zi: [-5e4, -8e4], unit: 'Ω·cm²', doubt: null });
both('Ohm.m', { f: F, zr: [1000, 2000], zi: [-500, -800], unit: 'Ω·cm', doubt: null });
['kOhm-cm2', 'kOhm_cm2', 'kOhm×cm2', 'kOhm•cm2', 'kOhm∙cm2', 'kOhm–cm2', 'kOhm cm^{2}', 'kOhm cm**2', 'kOhm cm 2', 'kOhm cm ^2', 'kΩ·cm²', 'cm²·kΩ', 'cm2 kOhm'].forEach(u => both(u, kilo({ unit: 'Ω·cm²', doubt: null })));
both('kΩ·mm²', { f: F, zr: [100, 200], zi: [-50, -80], unit: 'Ω·cm²', doubt: null });
both('kΩ·mm', { f: F, zr: [1000, 2000], zi: [-500, -800], unit: 'Ω·cm', doubt: null });
reads('area outside the brackets', 'freq (Hz),Zr (kOhm) cm2,Zi (kOhm) cm2\n' + rows, kilo({ unit: 'Ω·cm²' }));
reads('names with underscores', 'freq_hz,z_re_kohm_cm2,z_im_kohm_cm2\n' + rows, kilo({ unit: 'Ω·cm²', doubt: null }));
reads('names with underscores, a length', 'freq_hz,z_re_kohm_cm,z_im_kohm_cm\n' + rows, kilo({ unit: 'Ω·cm', doubt: null }));
both('megohm', { f: F, zr: [1e7, 2e7], zi: [-5e6, -8e6], doubt: null });
['kilohm', 'kilohms', 'kilo-ohm', 'k-ohm', 'k.ohm', 'k·Ω', 'V/mA', 'kV/A'].forEach(u => both(u, kilo()));
['10^3 Ohm', '1e3 Ohm', 'x1000 Ohm', '10³ Ω', '1000 Ohm', 'Ohm x 10^3'].forEach(u => reads('power of ten', 'freq (Hz),Zr (' + u + '),Zi (' + u + ')\n' + rows, { f: F, zi: ZI.map(v => v), doubt: /power of ten|cannot|could not|can read/ }));
['(kOhm) raw', '(kOhm):', '(kOhm)*', '(kOhm) #1', '(kOhm)_1', '(kOhm, raw)', '(kOhm) [avg]', '((kOhm))', ':kOhm', '-kOhm', '.kOhm', '=kOhm', ' {kOhm}'].forEach(u =>
  reads('unit not at the end', "Freq (Hz)\tZreal" + (/^[(]/.test(u) ? ' ' : '') + u + "\tZimag" + (/^[(]/.test(u) ? ' ' : '') + u + '\n' + tab(rows), kilo()));
reads('names changed by MATLAB', 'freq_kHz_,Zr_kOhm_,Zi_kOhm_\n' + kRows, kilo());
reads('names changed by R', '"freq..kHz.","Zreal..kOhm.","Zimag..kOhm."\n' + kRows, kilo());
["k\\Omega", '$k\\Omega$', 'k\\g(W)', 'k\\g(W)', '㏀'].forEach(u => both(u, kilo()));
both('kΩ·cm\\+(2)', kilo({ unit: 'Ω·cm²' }));
both('k&Omega;', kilo({ doubt: null }));
['kW', '欧姆'].forEach(u => reads('unit that cannot be read', 'freq (Hz),Zr (' + u + '),Zi (' + u + ')\n' + rows, { f: F, doubt: /Zr/ }));
['mS', 'S', 'S/cm', 'V', 'mV', 'A', 'F', 'nF', 's', 'dB', '%', 'a.u.', 'mho', 'Ohm^-1', '1/kOhm', 'Ohm/sq'].forEach(u => reads('not a unit of Z', 'freq (Hz),Zr (' + u + '),Zi (' + u + ')\n' + rows, plain({ doubt: /not (a|one)/ })));
reads('1/kOhm on the line of units', 'freq,Zr,Zi\nkHz,1/kOhm,1/kOhm\n' + kRows, plain({ doubt: /1\/kOhm/ }));

// a unit for one part, two units, capitals
reads('unit for Zr only', 'freq (Hz),Zr (kOhm),Zi\n' + rows, kilo({ doubt: /Only the column "Zr \(kOhm\)" names a unit/ }));
reads('unit for Zi only', 'freq (Hz),Zr,Zi (kOhm)\n' + rows, kilo({ doubt: /Only the column "Zi \(kOhm\)" names a unit/ }));
reads('two quantities', 'freq (Hz),Zr (kOhm cm2),Zi (Ohm)\n' + rows, { f: F, zr: K(ZR), zi: ZI, doubt: /two quantities/ });
reads('Zi in S', 'freq (Hz),Zr (kOhm),Zi (S)\n' + rows, kilo({ doubt: [/"S"/, /Only the column/] }));
reads('two quantities, line of units', 'freq,Zr,Zi\nHz,Ohm.cm2,Ohm\n' + rows, plain({ doubt: /two quantities/ }));
reads('two prefixes of one unit', 'freq (Hz),Zr (kOhm),Zi (Ohm)\n' + rows, { f: F, zr: K(ZR), zi: ZI, doubt: null });
reads('small letters: milli', 'freq (mhz),zreal (mohm),zimag (mohm)\n10,10,-5\n1,20,-8\n', { f: [0.01, 0.001], zr: [0.01, 0.02], zi: [-0.005, -0.008], doubt: /mhz/ });
reads('capitals: mega', 'FREQ (HZ),ZREAL (MOHM),ZIMAG (MOHM)\n' + rows, { f: F, zr: [1e7, 2e7], zi: [-5e6, -8e6], doubt: /MOHM/ });
["Z'(ω)\tZ''(ω)", "Z'(ω) kOhm\tZ''(ω)"].forEach((h, k) => reads('ω is no unit of Z', 'freq (Hz)\t' + h + '\n' + (k ? '\tkOhm\t\n' : '') + tab(rows), k ? kilo() : plain()));
reads('a value in the heading', 'freq (Hz),Zreal (Rs = 5 kOhm),Zimag (Rs = 5 kOhm)\n' + rows, plain());
reads('unit of |Z| only', 'freq (Hz),Zr,Zi,|Z| (kOhm)\n1000,10,-5,11.18\n100,20,-8,21.54\n', plain({ doubt: /\|Z\|/ }));

// the line of units
reads('commented line of units', '#freq\tZr\tZi\n#kHz\tkOhm\tkOhm\n' + tab(kRows), kilo({ doubt: null }));
reads('commented line of units, %', '% freq,Zr,Zi\n% kHz,kOhm,kOhm\n' + kRows, kilo({ doubt: null }));
reads('commented headings and units with spaces (numpy)', '# freq Zr Zi\n# kHz kOhm kOhm\n1 10 -5\n0.1 20 -8\n', kilo({ doubt: null }));
reads('Gamry in kHz and kohm', 'ZCURVE\tTABLE\n\tPt\tTime\tFreq\tZreal\tZimag\tZsig\n\t#\ts\tkHz\tkohm\tkohm\tV\n\t0\t1\t1\t10\t-5\t1\n\t1\t2\t0.1\t20\t-8\t1\n', kilo({ doubt: null }));
['1/K', '10^3 s', '1e-6 F', 'microfarad per cm2', 'degrees centigrade'].forEach(u => reads('unit of another column', 'freq,Zr,Zi,X\nkHz,kOhm,kOhm,' + u + '\n1,10,-5,3.3\n0.1,20,-8,3.3\n', kilo({ doubt: null })));
reads('line of units with a tab more', 'freq\tZr\tZi\nkHz\tkOhm\tkOhm\t\n' + tab(kRows), kilo({ doubt: null }));
reads('headings with a comma more', 'freq,Zr,Zi,T,\nkHz,kOhm,kOhm,K\n1,10,-5,300,\n0.1,20,-8,300,\n', kilo({ doubt: null }));
reads('line of units one field short', 'No\tfreq\tZr\tZi\nkHz\tkOhm\tkOhm\n1\t1\t10\t-5\n2\t0.1\t20\t-8\n', { zi: ZI, doubt: /kHz/ });
reads('line of units with another separator', "Frequency, Z', Z''\nkHz\tkOhm\tkOhm\n" + tab(kRows), kilo());
reads('line of units with another separator (semicolons)', 'freq,Zr,Zi\nkHz;kOhm;kOhm\n' + kRows, kilo());
reads('line of units with spaces in the units', "Freq Z' Z''\n(kHz) (kOhm cm2) (kOhm cm2)\n1 10 -5\n0.1 20 -8\n", kilo({ unit: 'Ω·cm²', doubt: null }));
reads('1/s on the line of units', 'freq,Zr,Zi\n1/s,kOhm,kOhm\n' + rows, kilo({ doubt: null }));
reads('comments of Origin above the units', "Frequency\tZ'\tZ''\nsample A\tsample A\tsample A\nkHz\tkOhm\tkOhm\n" + tab(kRows), kilo({ doubt: null }));
reads('a rule above the units', "Frequency\tZ'\tZ''\n---\t---\t---\nkHz\tkOhm\tkOhm\n" + tab(kRows), kilo({ doubt: null }));
reads('words that are no unit', 'freq,Zr (kOhm),Zi (kOhm)\nHz,n/a,n/a\n' + rows, kilo());
reads('words that are no unit, f', 'freq (kHz),Zr (kOhm),Zi (kOhm)\nn/a,Ohm,Ohm\n' + kRows, plain());
reads('in Hz, in Ohm', 'freq,Zr (kOhm),Zi (kOhm)\nin Hz,in Ohm,in Ohm\n' + rows, plain({ doubt: /kΩ/ }));
reads('/Hz, /Ohm', 'freq,Zr (kOhm),Zi (kOhm)\n/Hz,/Ohm,/Ohm\n' + rows, plain({ doubt: /kΩ/ }));
reads('% for one part, line', 'freq,Zr,Zi\nHz,kOhm,%\n' + rows, kilo({ doubt: /"%"/ }));
reads('% for one part, headings', 'freq (Hz),Zr (kOhm),Zi (%)\n' + rows, kilo({ doubt: /%/ }));
reads('heading and line of units disagree', 'freq (kHz),Zr (kOhm),Zi (kOhm)\nHz,MOhm,MOhm\n' + rows, { f: F, zr: [1e7, 2e7], zi: [-5e6, -8e6], doubt: [/kHz/, /kΩ/] });
reads('two lines of headings', "Frequency (kHz)\tZreal (kOhm)\tZimag (kOhm)\nf\tZ'\tZ''\n" + tab(kRows), kilo());
reads('two lines of headings with the units between', 'Frequency\tReal\tImaginary\nkHz\tkOhm\tkOhm\nf\tZr\tZi\n' + tab(kRows), kilo());
reads('units in a comment', '# f in kHz, Z in kOhm cm2\nfreq\tZr\tZi\n' + tab(kRows), { f: [1, 0.1], zr: ZR, zi: ZI, doubt: /kΩ·cm²/ });
reads('units in a comment, one for each column', '# units: kHz, kOhm, kOhm\nfreq\tZr\tZi\n' + tab(kRows), kilo({ doubt: null }));
reads('units above the headings', 'kHz\tkOhm\tkOhm\nfreq\tZr\tZi\n' + tab(kRows), kilo({ doubt: null }));

// names of f; columns read by their position
['f kHz', 'f, kHz', 'f in kHz', '# f (kHz)', 'ν (kHz)', 'nu (kHz)', 'Fréquence (kHz)', 'Frequenz (kHz)'].forEach(h => reads('names of f', h + "\tZ' kOhm\tZ'' kOhm\n" + tab(kRows), kilo()));
['w (rad/s)', 'Pulsation (rad/s)', '# omega (rad/s)', 'Kreisfrequenz (1/s)', 'Kreisfrequenz', 'circular frequency (1/s)', 'ang. freq. (s-1)', 'Frequency ω', 'omega (s-1)', 'ω'].forEach(h =>
  reads('names of ω', h + '\tZr (Ohm)\tZi (Ohm)\n' + tab(rows), { f: [159.155, 15.9155], zr: ZR, zi: ZI }));
reads('#f/kHz', '#f/kHz;Zr/kOhm;Zi/kOhm\n1;10;-5\n0.1;20;-8\n', kilo({ doubt: null }));
reads('only a line of units', 'kHz\tkOhm\tkOhm\n' + tab(kRows), kilo());
reads('X Y Z', 'X (kHz)\tY (kOhm)\tZ (kOhm)\n' + tab(kRows), kilo({ doubt: /headings/ }));
reads('Name after a semicolon', 'Freq /kHz, Zr /kOhm, Zi /kOhm ; Name: sim_\n' + tab(kRows), kilo({ doubt: null }));
reads('a name after a comma', "Freq (kHz) Z' (kOhm) Z'' (kOhm), sample A\n1 10 -5\n0.1 20 -8\n", kilo());
reads('numpy heading with spaces', '# freq(kHz) Zr(kOhm) Zi(kOhm)\n1 10 -5\n0.1 20 -8\n', kilo({ doubt: null }));
["Freq kHz\tZr kOhm\tZi kOhm", 'Freq, kHz\tZr, kOhm\tZi, kOhm', 'freq {kHz}\tZr {kOhm}\tZi {kOhm}', 'freq (kHz)\tRe (kOhm)\tIm (kOhm)', 'freq (kHz)\tR (kOhm)\tX (kOhm)', 'freq (kHz)\tZ1 (kOhm)\tZ2 (kOhm)',
 'freq (kHz)\tZ´ (kOhm)\tZ´´ (kOhm)', 'freq (kHz)\tZ` (kOhm)\tZ`` (kOhm)', 'freq (kHz)\tZ’ (kOhm)\tZ” (kOhm)'].forEach(h => reads('other names of Zr and Zi', h + '\n' + tab(kRows), kilo()));
reads('headings that do not fit the columns', "Freq Hz Z' Ohm Z'' Ohm\n1000 10 -5\n100 20 -8\n", plain());

// f and ω
reads('krad/s', 'freq (krad/s),Zr (Ohm),Zi (Ohm)\n' + rows, { f: [159155, 15915.5], zr: ZR, doubt: null });
['rad·s⁻¹', 'rad·s-1', 'rad.s-1', 'rad s⁻¹', 'radian/s', 'radians/s', 'rads/s'].forEach(u => reads('spellings of rad/s', 'freq (' + u + '),Zr (Ohm),Zi (Ohm)\n' + rows, { f: [159.155, 15.9155], zr: ZR, doubt: null }));
['radians per minute', 'rad', 'rad/ms', 'deg/s'].forEach(u => reads('unit of f in doubt', 'freq (' + u + '),Zr (Ohm),Zi (Ohm)\n' + rows, { zr: ZR, doubt: /freq/ }));
['s-1', 's^-1', 's⁻¹', 'rad s-1', 'rad·s-1', 'rad·s⁻¹', 'radian/s', 'rad/s', ''].forEach(u => reads('ω on the line of units', 'omega,Zr,Zi\n' + u + ',Ohm,Ohm\n' + rows, { f: [159.155, 15.9155], zr: ZR, doubt: null }));
reads('omega (Hz)', 'omega (Hz),Zr (Ohm),Zi (Ohm)\n' + rows, plain({ doubt: /angular/ }));
reads('omega, Hz on the line', 'omega,Zr,Zi\nHz,Ohm,Ohm\n' + rows, plain({ doubt: /angular/ }));
['ω/2π (Hz)', 'omega/2pi (Hz)', 'ω/(2π) (Hz)', 'omega/(2*pi) (Hz)'].forEach(h => reads('ω/2π is f', h + ',Zr (Ohm),Zi (Ohm)\n' + rows, plain()));
reads('log(freq) beside freq', 'log(freq),freq (Hz),Zr (Ohm),Zi (Ohm)\n3,1000,10,-5\n2,100,20,-8\n', plain({ doubt: null }));
reads('Frequency index beside Frequency', 'Frequency index,Frequency (Hz),Zr (Ohm),Zi (Ohm)\n1,1000,10,-5\n2,100,20,-8\n', plain({ doubt: null }));
reads('log(freq) alone', 'log(freq),Zr (Ohm),Zi (Ohm)\n3,10,-5\n2,20,-8\n0,30,-9\n-1,40,-9\n', { error: /log/ });
['1/ms', 'kcps', 'kc/s'].forEach(u => reads('other units of f', 'freq (' + u + '),Zr (Ohm),Zi (Ohm)\n' + rows, { f: K(F), zr: ZR, doubt: null }));
['rpm', 's'].forEach(u => reads('other units of f', 'freq (' + u + '),Zr (Ohm),Zi (Ohm)\n' + rows, plain({ doubt: /freq/ })));

// phase and |Z|
const pol = o => Object.assign({ f: F, zr: [7.66044, 5.17638], zi: [-6.42788, -19.3185] }, o), pRows = '1000,10,-40\n100,20,-75\n';
reads('phase in Grad', 'freq (Hz),|Z| (Ohm),Phase (Grad)\n' + pRows, pol());
reads('phase in Grad, line of units', 'freq,|Z|,Phase\nHz,Ohm,Grad\n' + pRows, pol());
reads('phase in mrad', 'freq (Hz),|Z| (Ohm),Phase (mrad)\n1000,10,-700\n100,20,-1300\n', { f: F, zr: [7.64842, 5.34998], zi: [-6.44218, -19.2712], doubt: null });
['Phase Z', 'PhaseZ', 'Phase_Z', 'Phase(Z)', 'Phase Z (deg)', 'Phase'].forEach(h => reads('phase in degrees', 'freq (Hz),|Z| (Ohm),' + h + '\n' + pRows, pol({ degrees: !/deg/.test(h) })));
reads('a phase without a unit that looks like radians', 'freq (Hz),|Z| (Ohm),Phase\n1000,10,-0.7\n100,20,-1.3\n', { f: F, zr: [9.99925, 19.9949], doubt: /radians/ });
['dBOhm', 'dB', 'log Ohm'].forEach(u => reads('|Z| in dB', 'freq (Hz),|Z| (' + u + '),Phase (deg)\n' + pRows, pol({ doubt: /\|Z\|/ })));
reads('mod(Y)', 'freq (Hz),mod(Y) (S),phase (deg)\n1000,0.1,40\n100,0.05,75\n', { error: /mod\(Y\)/ });
reads('phase of E and I before that of Z', 'freq (Hz),Phase E (deg),Phase I (deg),|Z| (Ohm),Phase Z (deg)\n1000,10,50,10,-40\n100,10,85,20,-75\n', pol({ doubt: null }));
reads('phase of Y before that of Z', 'freq (Hz),Phase Y (deg),|Z| (Ohm),Phase Z (deg)\n1000,40,10,-40\n100,75,20,-75\n', pol({ doubt: null }));

// standard deviations
const sRows = '1000,10,-5,1,2\n100,20,-8,1,2\n';
reads('σ without a unit is in the unit of Z', 'freq (Hz),Zr (kOhm),Zi (kOhm),Zr std,Zi std\n' + sRows, kilo({ sr: [1000, 1000], si: [2000, 2000], doubt: /^The standard deviations in the columns "Zr std" and "Zi std" have no unit: they were read in that of Z, kΩ\.$/ }));
reads('σ without a unit beside Ω', 'freq (Hz),Zr (Ohm),Zi (Ohm),Zr std,Zi std\n' + sRows, plain({ sr: [1, 1], si: [2, 2], doubt: null }));
reads('σ with a unit beside Z without one', 'freq (Hz),Zr,Zi,sigma_Zr (mOhm),sigma_Zi (mOhm)\n' + sRows, plain({ sr: [0.001], si: [0.002], doubt: /^The column "sigma_Zr \(mOhm\)" is in mΩ, but the columns of Zr and Zi name no unit, so Z was read as Ω\. If Z is in mΩ too, write this unit in the headings of Zr and Zi and read the file again\.$/ }));
reads('σ without a unit, line of units', 'freq,Zr,Zi,Zr std,Zi std\nHz,kOhm,kOhm,,\n' + sRows, kilo({ sr: [1000], si: [2000], doubt: /have no unit: they were read in that of Z, kΩ/ }));
reads('one σ with a unit', 'freq (Hz),Zr (kOhm),Zi (kOhm),Zr std (kOhm),Zi std\n' + sRows, kilo({ sr: [1000], si: [2000] }));
reads('one σ with a unit, line', 'freq,Zr,Zi,Zr std,Zi std\nHz,kOhm,kOhm,kOhm,\n' + sRows, kilo({ sr: [1000], si: [2000] }));
reads('σ with a suffix after the unit', 'freq_hz,z_re_kohm,z_im_kohm,u_z_re_kohm_k2,u_z_im_kohm_k2\n' + sRows, kilo({ sr: [500], si: [1000], doubt: null }));
['sd', 'std'].forEach(s => reads('σ with _' + s, 'freq_hz,z_re_kohm,z_im_kohm,z_re_kohm_' + s + ',z_im_kohm_' + s + '\n' + sRows, kilo({ sr: [1000], si: [2000], doubt: null })));
reads('conductivity is no σ', 'freq (Hz),Sigma real (S/cm),Sigma imag (S/cm),Z real (Ohm),Z imag (Ohm)\n1000,0.001,0.002,10,-5\n100,0.001,0.002,20,-8\n', plain({ sr: null }));
['V', 'S', 'ppm', 'rel.', 'fraction', 'Ohm^2'].forEach(u => reads('σ in another unit', 'freq (Hz),Zr (Ohm),Zi (Ohm),Zr std (' + u + '),Zi std (' + u + ')\n' + sRows, plain({ sr: null, doubt: /standard deviation|Zr std/ })));
reads('σ in Ω beside Z in Ω·cm²', 'freq (Hz),Zr (Ohm cm2),Zi (Ohm cm2),Zr std (Ohm),Zi std (Ohm)\n' + sRows, plain({ unit: 'Ω·cm²', sr: null, doubt: /left out/ }));
reads('σ in %', 'freq (Hz),Zr (Ohm),Zi (Ohm),Zr std (%),Zi std (%)\n' + sRows, plain({ sr: null, doubt: /%/ }));
reads('expanded uncertainty of |Z|', 'freq_hz,z_re_ohm,z_im_ohm,u_z_abs_ohm_k2\n1000,10,-5,2\n100,20,-8,2\n', plain({ sr: [1, 1], si: [1, 1] }));

// ---------------------------------------------------------------- 2. the spellings of a unit, one by one
// [text, quantity or unit of Z, factor]; null: not a unit that can be read
const O = 'Ω', A = 'Ω·cm²', L = 'Ω·cm', deg = Math.PI / 180;
[['Ohm', O, 1], ['ohms', O, 1], ['OHM', O, 1], ['Ω', O, 1], ['\u2126', O, 1], ['kOhm', O, 1e3], ['KOhm', O, 1e3], ['KOHM', O, 1e3], ['kΩ', O, 1e3], ['k Ω', O, 1e3], ['MOhm', O, 1e6], ['Mohm', O, 1e6], ['mOhm', O, 1e-3], ['mohm', O, 1e-3],
 ['µΩ', O, 1e-6], ['μΩ', O, 1e-6], ['uOhm', O, 1e-6], ['nOhm', O, 1e-9], ['pΩ', O, 1e-12], ['GOhm', O, 1e9], ['TΩ', O, 1e12], ['megohm', O, 1e6], ['MegaOhm', O, 1e6], ['kilohm', O, 1e3], ['kiloohm', O, 1e3], ['kilo-ohm', O, 1e3], ['microhm', O, 1e-6], ['milliohms', O, 1e-3], ['㏀', O, 1e3], ['㏁', O, 1e6],
 ['Ohm cm2', A, 1], ['Ohm.cm2', A, 1], ['Ohm*cm2', A, 1], ['Ohm*cm^2', A, 1], ['Ohm·cm²', A, 1], ['Ω·cm²', A, 1], ['Ω cm²', A, 1], ['Ωcm²', A, 1], ['Ωcm2', A, 1], ['ohm-cm2', A, 1], ['ohm_cm2', A, 1], ['OHM CM2', A, 1], ['kOhm cm2', A, 1e3], ['mΩ cm²', A, 1e-3], ['MΩ.cm2', A, 1e6],
 ['Ohm m2', A, 1e4], ['Ω·m²', A, 1e4], ['Ohm.mm2', A, 0.01], ['Ω·µm²', A, 1e-8], ['cm2 Ohm', A, 1], ['cm² Ω', A, 1], ['cm2.kOhm', A, 1e3], ['Ohm x cm2', A, 1], ['Ohm cm**2', A, 1], ['Ohm.cm^(2)', A, 1],
 ['Ohm cm', L, 1], ['Ω·cm', L, 1], ['ohm-cm', L, 1], ['Ohm.m', L, 100], ['Ω·m', L, 100], ['ohmm', L, 100], ['Ohm-m', L, 100], ['kOhm.cm', L, 1e3], ['Ω mm', L, 0.1], ['cm Ω', L, 1], ['m Ω', O, 1e-3],
 ['V/A', O, 1], ['mV/mA', O, 1], ['V/mA', O, 1e3], ['mV/A', O, 1e-3], ['\\g(W)', O, 1], ['k\\g(W)', O, 1e3], ['\\g(W) cm\\+(2)', A, 1], ['$\\Omega$', O, 1], ['k$\\Omega$ cm$^2$', A, 1e3], ['\\Omega\\cdot cm^{2}', A, 1],
 ['m-ohm', null], ['Ohm/cm2', null], ['Ω/cm²', null], ['Ohm/sq', null], ['Ohm per cm2', null], ['Ohm.cm-2', null], ['Ohm cm3', null], ['Ohm**1', null], ['Zr', null], ['Z', null], ['a', null], ['b', null], ['', null], ['-', null], ['1', null], ['measured', null],
 ['Hz', 'f', 1], ['hz', 'f', 1], ['HZ', 'f', 1], ['kHz', 'f', 1e3], ['KHz', 'f', 1e3], ['khz', 'f', 1e3], ['KHZ', 'f', 1e3], ['MHz', 'f', 1e6], ['mHz', 'f', 1e-3], ['µHz', 'f', 1e-6], ['GHz', 'f', 1e9], ['Hertz', 'f', 1], ['kilohertz', 'f', 1e3], ['cps', 'f', 1], ['c/s', 'f', 1], ['cycles/s', 'f', 1],
 ['1/s', 'f', 1], ['s-1', 'f', 1], ['s^-1', 'f', 1], ['s⁻¹', 'f', 1], ['1/ms', 'f', 1e3], ['㎑', 'f', 1e3], ['rad/s', 'w', 1], ['rad/sec', 'w', 1], ['rad s-1', 'w', 1], ['rad·s⁻¹', 'w', 1], ['krad/s', 'w', 1e3], ['Rad/s', 'w', 1],
 ['deg', 'phase', deg], ['°', 'phase', deg], ['degrees', 'phase', deg], ['mdeg', 'phase', deg / 1e3], ['Grad', 'phase', deg], ['rad', 'phase', 1], ['mrad', 'phase', 1e-3], ['radians', 'phase', 1],
 ['S', 'y'], ['mS', 'y'], ['S/cm', 'y'], ['S cm-1', 'y'], ['1/Ohm', 'y'], ['Ohm-1', 'y'], ['Ω⁻¹', 'y'], ['Siemens', 'y'], ['mho', 'y'],
 ['V', 'V', 1], ['mA', 'A', 1e-3], ['F', 'other'], ['µF', 'other'], ['W', 'other'], ['kW', 'other'], ['a.u.', 'other'], ['%', 'other'], ['dB', 'other'], ['s', 'other'], ['°C', 'other'], ['K', 'other'], ['F/cm2', 'other'], ['mA/cm2', 'other']
].forEach(([text, want, k]) => test('the unit ' + JSON.stringify(text), () => {
  const u = U.parse(text);
  if (want == null) { assert.equal(u && u.name, null); return; }
  assert(u, 'not read');
  assert.equal(u.unit || u.q, want);
  if (k) assert(Math.abs(u.k / k - 1) < 1e-12, 'factor ' + u.k + ' instead of ' + k);
}));

// [heading, name of the unit ('?...': a text that seems to be a unit but cannot be read, '-': none), the heading without it]
[['Freq (kHz)', 'kHz', 'Freq'], ['freq/Hz', 'Hz', 'freq'], ['Re(Z)/Ohm', 'Ω', 'Re(Z)'], ['-Im(Z)/Ohm', 'Ω', '-Im(Z)'], ['|Z|/Ohm', 'Ω', '|Z|'], ['Phase(Z)/deg', 'deg', 'Phase(Z)'], ["Z' / Ohm", 'Ω', "Z'"], ["-Z'' (Ω)", 'Ω', "-Z''"], ['−Z″ (kΩ·cm²)', 'kΩ·cm²', "-Z''"], ["Z' [kOhm cm^2]", 'kΩ·cm²', "Z'"],
 ['Zreal, Ohm', 'Ω', 'Zreal'], ['Zreal: kOhm', 'kΩ'], ['Zreal = kOhm', 'kΩ'], ['Frequency Hz', 'Hz', 'Frequency'], ['Zreal Ohm cm2', 'Ω·cm²', 'Zreal'], ['Zreal in kOhm', 'kΩ', 'Zreal'], ['z_re_ohm', 'Ω', 'z_re'], ['z_re_ohm_cm2', 'Ω·cm²', 'z_re'], ['f_Hz', 'Hz', 'f'], ['phase_deg', 'deg', 'phase'],
 ['Freq..Hz.', 'Hz', 'Freq'], ['Z.real..Ohm.', 'Ω', 'Z.real'], ['FrequencyHz', 'Hz', 'Frequency'], ['ZrealOhm', 'Ω', 'Zreal'], ['ω (rad/s)', 'rad/s', 'ω'], ['omega/rad/s', 'rad/s', 'omega'], ['f/1/s', '1/s', 'f'], ['Zr V/A', 'V/A', 'Zr'], ['Zreal (Ohm) vs Ag/AgCl', 'Ω'], ['Zr (Ohm, corrected)', 'Ω'], ['Zr (in kOhm)', 'kΩ'], ["Z'/Ohm corrected", 'Ω'],
 ['Zr (kOhm) cm2', 'kΩ·cm²'], ['"Z\' (Ohm)"', 'Ω'], ['-Z" (Ohm)', 'Ω'], ['Z\\g(W)', 'Ω'], ["Z' (k\\g(W) cm\\+(2))", 'kΩ·cm²'], ['sigma_Zr/Ohm.cm2', 'Ω·cm²', 'sigma_Zr'], ['Zr_calc/Ohm.cm', 'Ω·cm', 'Zr_calc'], ['part1_Zr/Ohm', 'Ω', 'part1_Zr'], ['Phase/°', 'deg'], ['Rs (Ohm)', 'Ω'],
 ["Z'(a)", '-', "Z'(a)"], ["Z''(b)", '-'], ['Zr', '-', 'Zr'], ['Re(Z)', '-', 'Re(Z)'], ['Z(real)', '-'], ['Zr (sample 1)', '-'], ['Z_real', '-'], ['Zr_msd', '-'], ['theta(Z)', '-'], ['Zr/1000', '-'],
 ["Z' (Ohm/cm2)", '?Ohm/cm2'], ["Z' (k?)", '?k?'], ["Z' (k\ufffd)", '?k\ufffd'], ["Z'/Ohm per cm2", '?Ohm per cm2'], ["Z' Ohm/cm2", '?Ohm/cm2'], ["Z' (kW)", 'kW'], ["Z' (a.u.)", 'a.u.'], ['Zreal (S)', 'S']
].forEach(([text, want, name]) => test('the unit of the heading ' + JSON.stringify(text), () => {
  const s = U.split(text);
  assert.equal(s.unit ? s.unit.name : s.odd ? '?' + s.odd : '-', want);
  if (name != null) assert.equal(s.name, name);
}));

test('a heading is taken apart once: its result is remembered, and nobody can change it', () => {
  const s = U.split('Zr (kOhm)'); assert(s === U.split('Zr (kOhm)')); assert(Object.isFrozen(s) && Object.isFrozen(s.unit));
  for (let i = 0; i < 2500; i++) U.split('Zr ' + i + ' (kOhm)'); assert.deepEqual(U.split('Zr (kOhm)'), s);
});

// the names in files
test('names of the units in files', () => {
  assert.deepEqual(Array.from(U.Z), [O, A, L]);
  assert.equal(U.ascii('kΩ·cm²'), 'kOhm.cm2'); assert.equal(U.ascii('F·s^(n−1)'), 'F.s^(n-1)'); assert.equal(U.ascii('Ω·s^−½'), 'Ohm.s^-0.5'); assert.equal(U.ascii(''), '');
  // every unit of a parameter is plain ASCII in files
  Y.elementKinds.forEach(kind => Y.elements[kind].params.forEach(p => assert(/^[\x20-\x7e]*$/.test(U.ascii(p.unit)), kind + ' ' + p.unit)));
});

reads('a factor in the heading', 'freq (Hz),Zr/1000,Zi/1000\n' + rows, plain({ doubt: /seems to give a factor, "\/1000", which was not used/ }));
// a title of as many words as there are columns is no line of units, above or under the headings, in the table or by position
['Range: kOhm range', 'Impedance in kOhm', 'All in Ohm.cm2', 'Frequency in kHz', 'MHz sweep data'].forEach(t => {
  const told = t === 'All in Ohm.cm2' ? 'Ω·cm²' : /kOhm/.exec(t) ? 'kΩ' : /[kM]Hz/.exec(t)[0], quoted = new RegExp('^The text above the numbers names the unit ' + told + ' \\("' + t + '"\\), but the column headings give (Z|f) no unit');
  [R.autoRead, R.threeColumns, R.headerTable].forEach((read, k) => {
    [t + '\nf,Zr,Zi\n' + rows, 'f,Zr,Zi\n' + t + '\n' + rows].concat(k < 2 ? [t + '\n' + rows] : []).forEach((text, i) => {
      reads('a title is no line of units: ' + t + ', ' + ['Auto', '3 columns', 'table'][k] + ' ' + i, text, plain({ doubt: k !== 1 && i === 1 ? new RegExp('^The line "' + t + '" under the headings seems to give units, but Yappari JS cannot read one for each column, so it was not used\\.$') : quoted }), x => k === 1 ? R.threeColumns(x, 'x.txt', 'auto') : k ? R.headerTable(x, 'x.txt') : R.autoRead(x, 'x.txt', []));
    });
  });
});
['Sample A, kOhm', 'MHz sweep data'].forEach(t => reads('a title above headings that have units: ' + t, t + '\nf/Hz,Zr/Ohm,Zi/Ohm\n' + rows, plain({ doubt: null })));
const ONLY = /^Only the column "Zr" names a unit, kΩ: it was used for the column "Zi" too\.$/;
[['Hz,kOhm,kOhm', null], ['cycles per second,kOhm,kOhm', null], ['oscillations,kOhm,kOhm', null], ['Hz,kOhm,neg', ONLY], ['-,kOhm,-', ONLY]].forEach(([line, doubt]) => reads('a line of units: ' + line, 'f,Zr,Zi\n' + line + '\n1000,0.01,-0.005\n100,0.02,-0.008\n10,0.03,-0.009\n', plain({ doubt })));
// a text above that names another kind of unit than the headings; not another prefix, nor Ω beside Ω·cm²
reads('a text above against the headings', '# Impedance times the area, in Ohm cm2\nf/Hz,Zr/Ohm,Zi/Ohm\n' + rows, plain({ doubt: /^The text above the numbers names the unit Ω·cm² \("Impedance times the area, in Ohm cm2"\), but the column headings give Z in Ω, which was used\. If the values are in Ω·cm², set the unit in Data, Correct unit of Z\.$/ }));
reads('a text above with another prefix', '# values in kOhm\nf/Hz,Zr/Ohm,Zi/Ohm\n' + rows, plain({ doubt: null }));
reads('a text above in Ω and headings in Ω·cm²', '# resistances in Ohm\nf/Hz,Zr/Ohm.cm2,Zi/Ohm.cm2\n' + rows, plain({ unit: A, doubt: null }));
// a unit times something that is not read is told, in brackets and after a slash; the area in brackets of its own is read
['Ohm in2', 'Ohm in^2', 'Ohm inch', 'Ohm ft2', 'Ohm g', 'Ohm mol', 'Ohm s', 'Ohm K', 'Ohm F'].forEach(u => ['Zr (' + u + ')', 'Zr/' + u].forEach(h => test('not read, but told: ' + h, () => { const s = U.split(h); assert.equal(s.unit, null); assert.equal(s.odd, u.replace('^', '^')); })));
['Zr/Ohm (cm2)', 'Zr/Ohm (cm²)', 'Zr (Ohm) (cm2)', 'Zr/Ohm [cm^2]'].forEach(h => test('an area in brackets: ' + h, () => assert.equal(U.split(h).unit.name, A)));
['Zr/Ohm (m)', 'Zr (Ohm in air)', 'Zr/Ohm corrected', 'Zr/Ohm (sample 2)'].forEach(h => test('other words behind the unit: ' + h, () => assert.equal(U.split(h).unit.name, O)));
[['f/rpm', 'rpm'], ['phase/gon', 'gon'], ['Zr/cm2', 'cm2'], ["Z'/Z0", ''], ['f/f0', '']].forEach(([h, odd]) => test('after a slash: ' + h, () => assert.equal(U.split(h).odd, odd)));
test('VersaStudio, Z = E/I: each of E and I has its own unit, and one that is not of V or A is told', () => {
  const par = (a, b, c, d, row) => R.versa('<Segment1>\nDefinition=Frequency (Hz), E Real (' + a + '), E Imag (' + b + '), I Real (' + c + '), I Imag (' + d + ')\n' + row + '\n</Segment1>\n', 'x.par');
  [['V', 'V', 'A', 'A', '1000,1,1,.1,.05'], ['mV', 'V', 'mA', 'mA', '1000,1000,1,100,50'], ['mV', 'mV', 'A', 'mA', '1000,1000,1000,.1,50']].forEach(x => { const d = par(...x); assert(near(d[0].zr[0], 12) && near(d[0].zi[0], 4), d[0].zr[0] + ' ' + d[0].zi[0]); assert.deepEqual(d.warnings, []); });
  assert.deepEqual(par('V', 'V', 'A/cm2', 'A', '1000,1,1,.1,.05').warnings, ['The unit "A/cm2" of the column "I Real (A/cm2)" is not a unit of current, so it was not used.']);
});
// a prefix written against the name, in any of its spellings; an m only behind a name that is complete without it
[['freqKHz', 'kHz'], ['freqGHz', 'GHz'], ['ZrealKOhm', 'kΩ'], ['ZrealGOhm', 'GΩ'], ['ZrealuOhm', 'μΩ'], ['ZrealµOhm', 'μΩ'], ["Z'KΩ", 'kΩ'], ["Z'TΩ", 'TΩ'], ["Z'KOhm.cm2", 'kΩ·cm²'], ['ZremOhm', 'mΩ'], ['ZimmOhm', 'mΩ'], ['ZimOhm', 'Ω'], ['Zim Ohm', 'Ω'], ['freqmHz', 'mHz'], ["Z'mOhm", 'mΩ']]
  .forEach(([h, name]) => test('a unit against the name: ' + h, () => assert.equal(U.split(h).unit.name, name)));
reads('units against the names', 'freqKHz\tZrealKOhm\tZimagKOhm\n' + tab(kRows), kilo({ doubt: null, given: { f: 'kHz', z: 'kΩ', phase: '' } }));
// V/A in its other spellings, and seconds, hertz, ohms and angles as words, also in other languages
[['V mA⁻¹', 'V/mA', 1e3, O], ['mV A-1', 'mV/A', 1e-3, O], ['mV·A^-1', 'mV/A', 1e-3, O], ['V cm² A⁻¹', 'V/A·cm²', 1, A], ['V A⁻¹ cm²', 'V/A·cm²', 1, A], ['V cm2/A', 'V/A·cm²', 1, A], ['mV cm² mA⁻¹', 'mV/mA·cm²', 1, A], ['mV/(mA/cm²)', 'mV/mA·cm²', 1, A],
 ['V/(A cm⁻²)', 'V/A·cm²', 1, A], ['V m A⁻¹', 'V/A·m', 100, L], ['ohmios', O, 1, O], ['kiloohmios', 'kΩ', 1e3, O]].forEach(([u, name, k, unit]) => ["Z' (" + u + ')', "Z' / " + u].forEach(h => test('volts over amperes and words: ' + h, () => {
  const s = U.split(h); assert(s.unit, 'not read: ' + JSON.stringify(s)); assert.deepEqual([s.unit.name, s.unit.unit, s.name], [name, unit, "Z'"]); assert(near(s.unit.k, k), String(s.unit.k));
})));
[['radians per second', 'rad/s'], ['rad per s', 'rad/s'], ['radians/second', 'rad/s'], ['cycles per second', 'Hz'], ['kHerz', 'kHz'], ['kilohercios', 'kHz']].forEach(([u, name]) => ['Frequency (' + u + ')', 'Frequency / ' + u, 'Frequency, ' + u, 'Frequency <' + u + '>'].forEach(h => test('a unit of f in words: ' + h, () => assert.equal(U.split(h).unit.name, name))));
[['degrés', 'deg'], ['gradi', 'deg'], ['grados', 'deg'], ['graus', 'deg'], ['radianti', 'rad'], ['radianes', 'rad'], ['Radiant', 'rad'], ['radianos', 'rad']].forEach(([u, name]) => test('a unit of a phase in other languages: ' + u, () => assert.equal(U.split('Fase (' + u + ')').unit.name, name)));
reads('a phase in radians, in Italian', 'f/Hz\t|Z|/Ohm\tFase (radianti)\n1000\t2\t-0.5\n100\t3\t-1.2\n', { f: F, zr: [1.755165, 1.087073], zi: [-0.958851, -2.796117], doubt: null, given: { f: 'Hz', z: 'Ω', phase: 'rad' } });
['Frequency / radians per minute', 'Frequency, radians per minute', 'Frequency <radians per minute>'].forEach(h => test('radians that are not per second are told: ' + h, () => { const s = U.split(h); assert.equal(s.unit, null); assert.equal(s.odd, 'radians per minute'); }));
["Z' (Ohm km)", "Z'/Ohm km^-1", "Z' (Ohm in)"].forEach(h => test('a length that is not read is told: ' + h, () => { const s = U.split(h); assert.equal(s.unit, null); assert(s.odd, JSON.stringify(s)); }));
// brackets: < >, square ones for the area, a slash in front of them
["Z' <mOhm.cm2>", "Z' [mΩ] [cm²]", "Z' (mΩ) [cm²]", "Z' [mΩ](cm²)"].forEach(h => test('brackets of other kinds: ' + h, () => { const s = U.split(h); assert.deepEqual([s.unit.name, s.name], ['mΩ·cm²', "Z'"]); }));
['R / (Ω)', 'R/(Ω)', 'R / [Ω]'].forEach(h => test('a slash in front of the brackets: ' + h, () => assert.equal(U.split(h).name, 'R')));
[['f (Hz)\tR / (Ω)\tX / (Ω)\n' + tab(rows), plain], ['f / (Hz)\tRe / (kΩ)\tIm / (kΩ)\n' + tab(rows), kilo]].forEach(([text, of]) => [R.autoRead, R.threeColumns, R.headerTable].forEach((read, k) => reads('R / (Ω), reader ' + k, text, of({ doubt: null }), t => read(t, 'x.txt', k ? 'auto' : []))));
// powers of ten, wherever they stand; a number that belongs to something else is none
["Z' (10⁻³) (Ohm)", "Z' × 10⁻³ (Ohm)", "Z' (Ohm) (10^3)", "Z' (1000) (Ohm)", "Z' (Ohm) .10^3", "Z' (Ohm).10^-3", "Z' × 0.001 (Ohm)", "Z' (Ohm) (×10³)", "Z' (Ohm) 10^3"].forEach(h => test('a factor is told: ' + h, () => { const s = U.split(h); assert.equal(s.unit.name, O); assert(s.factor, JSON.stringify(s)); }));
["Z' Pt(100) (Ohm)", "Z' (Ohm) (1000 rpm)", "Z' (Ohm) (1000 h)", "Z'.100 (Ohm)", "Z' (0.01 M) (Ohm)", "Z' 10 (Ohm)"].forEach(h => test('no factor: ' + h, () => { const s = U.split(h); assert.deepEqual([s.unit.name, s.factor], [O, '']); }));
// the column of f: not 1/f, a root or 2πf, and the one named frequency before others with this word
reads('two frequencies, none with just this name', 'Applied frequency (kHz),Measured frequency (Hz),Zr (Ohm),Zi (Ohm)\n1,1001,10,-5\n0.1,101,20,-8\n', plain({ doubt: /^The frequency is in the columns "Applied frequency \(kHz\)" and "Measured frequency \(Hz\)": "Applied frequency \(kHz\)" was read\.$/ }));
reads('the settings of the sweep are no frequency of a point (Digatron)', 'StartFreq;EndFreq;SetFreq;Zreal1;Zimg1;ActFreq\n10;1000;900;10;-5;1000\n10;1000;90;20;-8;100\n', plain({ doubt: /^The frequency is in the columns "StartFreq", "EndFreq", "SetFreq" and "ActFreq": "ActFreq" was read\.$/ }));
reads('Ω and cm² as numbers of HTML', 'f (Hz),Zr (k&#937;&#xB7;cm&#178;),Zi (k&#x3a9;&middot;cm&sup2;)\n1000,10,-5\n100,20,-8\n', kilo({ unit: A }));
['k', 'MEG', 'kilo', 'µ'].forEach(p => reads('a prefix alone, ' + p, 'f (Hz),Zr (' + p + '),Zi (' + p + ')\n1000,10,-5\n100,20,-8\n', plain({ doubt: /^The unit "(k|MEG|kilo|[µμ])" of the column "Zr \((k|MEG|kilo|[µμ])\)" is not one that Yappari JS can read, so it was not used\.$/ })));
['Zi/-Ohm', 'Zi (-Ohm)'].forEach(h => reads('a minus sign in front of the unit, ' + h, 'f/Hz,Zr/Ohm,' + h + '\n1000,10,-5\n100,20,-8\n', plain({ doubt: /^The unit "-Ohm" of the column "Zi.*" is not one that Yappari JS can read, so it was not used\.$/ })));
reads('|Z| in two units', 'f (Hz),|Z| (Ohm),|Z| (Ohm.cm2),Phase (deg)\n1000,10,50,0\n100,20,100,0\n', { f: F, zr: ZR, zi: [0, 0], doubt: /^The modulus is in the columns "\|Z\| \(Ohm\)" and "\|Z\| \(Ohm\.cm2\)": "\|Z\| \(Ohm\)" was read\.$/ });
reads('f is the same in every row', 'StartFreq (Hz),Zr (Ohm),Zi (Ohm)\n50,10,-5\n50,20,-8\n50,30,-9\n', { f: [50, 50], zr: ZR, zi: ZI, doubt: /^The frequency is the same in every row: the column may not hold the frequency of each point\. Check it in the file\.$/ });
reads('two frequencies, one with just this name', 'Applied frequency (kHz),f (Hz),Zr (Ohm),Zi (Ohm)\n9,1000,10,-5\n8,100,20,-8\n', plain());
[['1/Frequency\tFrequency (Hz)', '0.001,0.01'], ['1/sqrt(Frequency)\tFrequency (Hz)', '0.0316,0.1'], ['Frequency^-0.5\tFrequency (Hz)', '0.0316,0.1'], ['Sampling frequency (kHz)\tFrequency (Hz)', '250,250'], ['Rotation frequency (rpm)\tFrequency (Hz)', '1600,1600'], ['Freq. nr\tFrequency (Hz)', '1,2'], ['2*pi*Frequency\tFrequency (Hz)', '6283,628.3']]
  .forEach(([heads, first]) => [t => R.autoRead(t, 'x.txt', []), t => R.headerTable(t, 'x.txt')].forEach(read => reads('the column of f', heads + "\tZ' (Ohm)\tZ'' (Ohm)\n" + first.split(',').map((x, k) => [x, F[k], ZR[k], ZI[k]].join('\t')).join('\n') + '\n', plain({ doubt: null }), read)));
['1/Frequency', 'sqrt(Frequency)', '2*pi*Frequency', '1/f', 'Freq. nr', '√f', 'f^-0.5', '1/ω'].forEach(h => {
  const text = h + "\tZ' (Ohm)\tZ'' (Ohm)\n" + tab(rows);
  [undefined, t => R.zview(t, 'x.txt')].forEach(read => reads('no column of f, refused: ' + h, text, { error: /[Tt]he heading ".*" does not name the frequency itself, and Yappari JS reads frequencies\. Write the frequencies in this column, with the heading f, and read the file again\.$/ }, read));
  reads('no column of f, by position: ' + h, text, plain({ doubt: /^Columns 1, 2 and 3 were read as f, Zr and Zi, but their headings are/ }), t => R.threeColumns(t, 'x.txt', 'auto'));
});
['Frequency (s^-1)', 'Frequency (10^3 Hz)', 'ω/2π (Hz)', 'Ang. frequency (2πf)'].forEach(h => test('a column of f: ' + h, () => assert(R.parseHeader(h + "\tZ' (Ohm)\tZ'' (Ohm)"), h)));
// a unit on the line of units for only one of Zr and Zi holds for both, unless the headings name two units: told
const rule = [['Zr,Zi (Ohm)', 'kOhm,', 1e3, 1e3, /^The line of units gives kΩ only for the column "Zr": it was used for the column "Zi \(Ohm\)" too, whose heading gives Ω\.$/], ['Zr (Ohm),Zi (Ohm)', ',kOhm', 1e3, 1e3, [/^The heading "Zi \(Ohm\)" gives Ω and the line of units gives kΩ: the line of units was used\.$/, /^The line of units gives kΩ only for the column "Zi \(Ohm\)": it was used for the column "Zr \(Ohm\)" too, whose heading gives Ω\.$/]],
  ['Zr,Zi', 'kOhm,', 1e3, 1e3, ONLY], ['Zr,Zi (kOhm)', 'kOhm,', 1e3, 1e3, null], ['Zr (kOhm),Zi', 'kOhm,', 1e3, 1e3, /^Only the column "Zr \(kOhm\)" names a unit, kΩ: it was used for the column "Zi" too\.$/], ['Zr (Ohm),Zi (kOhm)', 'Ohm,', 1, 1e3, null]];
rule.forEach(([heads, line, a, b, doubt]) => [R.autoRead, R.threeColumns, R.headerTable].forEach((read, k) => reads('one unit on the line of units, reader ' + k, 'f (Hz),' + heads + '\nHz,' + line + '\n' + rows, { f: F, zr: ZR.map(x => x * a), zi: ZI.map(x => x * b), doubt }, t => read(t, 'x.txt', k ? 'auto' : []))));
// commas between the units above numbers with spaces between them
['Hz, Ohm cm2, Ohm cm2', 'units: Hz, Ohm cm2, Ohm cm2'].forEach(line => [R.autoRead, R.threeColumns].forEach((read, k) => {
  reads('units with commas above spaces, reader ' + k, '# ' + line + '\n1000 10 -5\n100 20 -8\n10 30 -9\n', plain({ unit: A, doubt: null }), t => read(t, 'x.txt', k ? 'auto' : []));
  reads('units with commas above spaces, under headings, reader ' + k, '# frequency, Z_real, Z_imag\n# ' + line + '\n1000 10 -5\n100 20 -8\n10 30 -9\n', plain({ unit: A, doubt: null }), t => read(t, 'x.txt', k ? 'auto' : []));
}));
reads('a heading line with commas above spaces stays one', 'f/Hz Zr/kOhm Zi/kOhm, cell 4, run 2\n1000 10 -5\n100 20 -8\n', kilo());
reads('a factor beside the unit', 'freq (Hz),Zr x 1000 (Ohm),Zi x 1000 (Ohm)\n' + rows, plain({ doubt: /seems to give a factor/ }));

// ---------------------------------------------------------------- 3. the other readers
const three = t => R.threeColumns(t, 'x.txt', 'auto'), table = t => R.headerTable(t, 'x.txt');
const nums = '1000 10 -5\n100 20 -8\n';
// File, 3 columns and Auto without column headings: by position, with the units and the sign of the headings above
reads('3 columns, numbers alone', nums, plain({ doubt: null, given: { f: '', z: '', phase: '' } }), three);
reads('3 columns, headings with units', 'f/kHz Zr/kOhm.cm2 Zi/kOhm.cm2\n1 10 -5\n0.1 20 -8\n', kilo({ unit: A, doubt: null, given: { f: 'kHz', z: 'kΩ·cm²', phase: '' } }), three);
reads('3 columns, line of units', 'Freq\tA\tB\nkHz\tkOhm\tkOhm\n' + tab(kRows), kilo({ doubt: /Columns 1, 2 and 3 were read as f, Zr and Zi, but their headings are "Freq", "A" and "B"/ }), three);
reads('3 columns, -Zi', "freq (Hz)\tZ' (Ohm)\t-Z'' (Ohm)\n1000\t10\t5\n100\t20\t8\n", plain({ doubt: null }), three);
[["Frequency\tZ'\t-Z''\nHz\tkΩ\tkΩ\ncell A\tcell A\tcell A\n", 'with a line of units'], ["Frequency (Hz)\tZ' (kΩ)\t-Z'' (kΩ)\nrun 1\trun 1\trun 1\n", 'units in the headings'], ["Frequency (Hz)\tZ' (kΩ)\t-Z'' (kΩ)\nfloat\tfloat\tfloat\n", 'types']].forEach(([heads, what]) =>
  [three, table, t => R.autoRead(t, 'x.txt', [])].forEach((read, k) => reads('a line of comments under the headings, ' + what + ', reader ' + k, heads + '1000\t10\t5\n100\t20\t8\n10\t30\t9\n', kilo(k ? {} : { doubt: null }), read)));
const LABONE = 'chunk;timestamp;size;fieldname;;;\n0;1;3;frequency;1000;100;10\n0;1;3;realz;10;20;30\n0;1;3;imagz;-5;-8;';
reads('3 columns with a LabOne file', LABONE + '-9\n', plain({ doubt: null, from: 'format', given: { f: 'Hz', z: 'Ω', phase: '' } }), three);
test('LabOne: the points left out are counted', () => { [['nan', 1], ['-9', 0]].forEach(([last, n]) => { const d = R.autoRead(LABONE + last + '\n', 'x.csv', []); assert.equal(d.skipped, n); assert.equal(d[0].f.length, 3 - n); }); });
reads('3 columns under headings of |Z| and phase', 'freq (Hz),|Z| (kOhm),phase (deg)\n' + rows, { f: F, zr: K(ZR), doubt: [/Columns 1, 2 and 3 were read as f, Zr and Zi, but/, /"deg" of the column "phase \(deg\)" is not a unit of impedance/] }, three);
reads('3 columns under log f', 'log(f),Zr (Ohm),Zi (Ohm)\n3,10,-5\n2,20,-8\n', { f: [3, 2], zr: ZR, zi: ZI, doubt: /Columns 1, 2 and 3/ }, three);
reads('3 columns, units only in the text above', '# Impedance times the electrode area, Ohm cm2\n' + nums, plain({ doubt: /The text above the numbers names the unit Ω·cm² \("Impedance times the electrode area, Ohm cm2"\).*set the unit in Data, Correct unit of Z\./ }), three);
reads('Auto, units only in the text above', '# Impedance times the electrode area, Ohm cm2\n' + nums, plain({ doubt: /The text above the numbers names the unit Ω·cm²/ }));
reads('Auto, numbers alone', nums + '10 30 -9\n', plain({ doubt: null, format: /numeric columns/, given: { f: '', z: '', phase: '' } }));
reads('Auto, headings by position', 'A (kHz)\tB (kOhm)\tC (kOhm)\n' + tab(kRows), kilo({ format: /numeric columns/, doubt: /Columns 1, 2 and 3 were read as f, Zr and Zi, but their headings are/ }));
reads('Auto refuses an admittance by position', "f (Hz)\tY' (S)\tY'' (S)\n" + tab(rows), { error: /name an admittance, and Yappari JS reads impedances\. Convert the values \(Z = 1\/Y\) and read the file again\./ });
reads('Zi is 0 in every row', 'freq (Hz),Zr (Ohm),Zi (Ohm)\n1000,10,0\n100,20,0\n10,30,0\n', { f: F, zr: ZR, doubt: /^Zi is 0 in every row: the columns may not hold an impedance\. Check them in the file\.$/ });
reads('a resistance in the text above is no unit of Z', '# Series resistor 50 kOhm removed\nfreq,Zr,Zi\n' + rows, plain({ doubt: null }));
reads('|Z| column that does not agree', 'freq (Hz),Zr (Ohm),Zi (Ohm),|Z| (Ohm)\n1000,10,-5,22.3607\n100,20,-8,43.0813\n10,30,-9,62.6418\n', plain({ doubt: /The column "\|Z\| \(Ohm\)" is 2 times the modulus of Zr and Zi in every row/ }));

// bytes: UTF-8 with and without a mark, UTF-16, and the one-byte code of older Windows programs
test('units of files in other text codes', () => {
  const cp = t => Uint8Array.from(t, c => c.charCodeAt(0));
  [[cp("f (Hz)\tZ' (kOhm\xb7cm\xb2)\tZ'' (kOhm\xb7cm\xb2)\n" + tab(rows)), A, 1e3], [cp("f (Hz)\tZ' (\xb5Ohm)\tZ'' (\xb5Ohm)\n" + tab(rows)), O, 1e-6],
   [new TextEncoder().encode("\ufefff (Hz)\tZ' (kΩ·cm²)\tZ'' (kΩ·cm²)\n" + tab(rows)), A, 1e3], [Uint8Array.from(Buffer.from("\ufefff (Hz)\tZ' (kΩ·cm²)\tZ'' (kΩ·cm²)\n" + tab(rows), 'utf16le')), A, 1e3]].forEach(([bytes, unit, k]) => {
    const d = R.autoRead(R.decode(bytes), 'x.txt', []);
    assert.equal(d[0].unit, unit); assert(near(d[0].zr[0], 10 * k), String(d[0].zr[0])); assert.deepEqual(d.warnings, []);
  });
});

// custom definitions: the definition decides; a file whose headings say otherwise is told
const def = o => Object.assign({ format_version: 3, reader: 'table', mode: 'single', separator: 'auto', frequency_unit: 'Hz', impedance_unit: 'Ohm' }, o), by = o => t => R.custom(t, 'x.txt', def(o));
reads('definition, ohms by default', rows, plain({ doubt: null, given: { f: 'Hz', z: 'Ω', phase: '' }, from: 'definition' }), by({}));
reads('definition in kHz and kΩ·cm²', kRows, kilo({ unit: A, doubt: null }), by({ frequency_unit: 'kHz', impedance_unit: 'kOhm cm2' }));
reads('definition in rad/s and Ω·m', rows, { f: [159.155, 15.9155], zr: [1000, 2000], zi: [-500, -800], unit: L, doubt: null }, by({ frequency_unit: 'rad/s', impedance_unit: 'Ohm.m' }));
[['f (1/s),Zr (Ohm),Zi (Ohm)', {}], ['f (Hz),Zr (V/A),Zi (V/A)', {}], ['f (Hz),Zr (mV/mA),Zi (mV/mA)', {}], ['f (Hz),Zr (mV/A),Zi (mV/A)', { impedance_unit: 'mOhm' }]].forEach(([h, o]) => reads('definition, the same unit under another name', h + '\n' + rows, { f: F, doubt: /^Skipped 1 invalid/ }, by(o)));
test('definition, the same unit under another name is no contradiction', () => assert.equal(R.custom('f (1/s),Zr (V/A),Zi (V/A)\n' + rows, 'x.txt', def({})).warnings.length, 1));
reads('definition, ω in 1/s against Hz', 'omega (1/s),Zr (Ohm),Zi (Ohm)\n' + rows, plain({ doubt: /^The file gives f in 1\/s, but the definition says Hz, which was used\.$/ }), by({}));
const polar = { representation: 'polar', phase_unit: 'deg' };
reads('definition, |Z| and -phase', 'f (Hz),|Z| (Ohm),-phase (deg)\n1000,10,30\n100,20,60\n', { f: F, zr: [8.660254, 10], zi: [5, 17.320508], doubt: /^The column of the phase is headed "-phase \(deg\)", but a definition cannot reverse a phase, so the sign of Zi is wrong\. Read the file with File, Table with column headers\.$/ }, by(polar));
test('definition, |Z| and phase: nothing on the sign', () => assert.equal(R.custom('f (Hz),|Z| (Ohm),phase (deg)\n1000,10,-30\n100,20,-60\n', 'x.txt', def(polar)).warnings.length, 1));
reads('definition, a unit in the headings that cannot be read', 'f (Hz),Zr (x1000 Ohm),Zi (x1000 Ohm)\n' + rows, plain({ doubt: /^The unit "x1000 Ohm" of the column "Zr \(x1000 Ohm\)" is not one that Yappari JS can read, so it was not used\.$/ }), by({}));
reads('definition, another unit in the text above', '# Z in mOhm cm2, f in kHz\nf,Zr,Zi\n' + rows, plain({ doubt: [/^Skipped 2 invalid row\(s\); first line numbers: 1, 2\.$/, /^The text above the numbers names the unit mΩ·cm² \(".*"\), but the definition says Ω, which was used\.$/, /^The text above the numbers names the unit kHz \(".*"\), but the definition says Hz, which was used\.$/] }), by({}));
reads('definition, the same unit in the text above', '# Z in mOhm cm2\n' + rows, { f: F, zr: [0.01, 0.02], zi: [-0.005, -0.008], unit: A, doubt: /^Skipped 1 invalid/, from: 'definition' }, by({ impedance_unit: 'mOhm.cm2' }));
test('definition: the message about skipped lines comes first', () => { const d = by({})('f/kHz Zr/mOhm Zi/mOhm\n1000 10 -5\n100 20 -8\n'); assert.equal(d.warnings.length, 3); assert.match(d.warnings[0], /^Skipped 1 invalid row/); });
[['f;Zr;Zi\n100.000;12,5;-3,5\n10.000;13,5;-4,5\n', { f: [1e5, 1e4], zr: [12.5, 13.5] }], ['f;Zr;Zi\n1000;12.5;-3.5\n100;13.5;-4.5\n', { f: F, zr: [12.5, 13.5] }]].forEach(([t, want]) => ['auto', ','].forEach(sign => reads('definition, decimal separator ' + sign, t, want, by({ decimal_separator: sign }))));
reads('definition, polar', '1000,10,-0.7\n100,20,-1.3\n', { f: F, zr: [7.64842, 5.34998], zi: [-6.44218, -19.2712], doubt: null, given: { f: 'Hz', z: 'Ω', phase: 'rad' } }, by({ representation: 'polar', phase_unit: 'rad' }));
reads('definition against the headings', "f (kHz),Z' (kOhm),-Z'' (kOhm)\n" + rows, plain({ doubt: [/^The file gives f in kHz, but the definition says Hz, which was used\.$/, /^The file gives Z in kΩ, but the definition says Ω, which was used\.$/, /^The column of Zi is headed "-Z'' \(kOhm\)", but the definition reads it as Zi\. Check the sign\.$/] }), by({}));
test('units a definition may name', () => {
  ['Hz', 'mHz', 'kHz', 'MHz', 'rad/s', '1/s'].forEach(u => assert.equal(R.normalizeModern(def({ frequency_unit: u })).frequency_unit, u));
  [['ohm', 'Ohm'], ['kohm', 'kOhm'], ['Mohm', 'MOhm'], ['kΩ·cm²', 'kOhm.cm2'], ['ohm cm', 'Ohm.cm']].forEach(([a, b]) => assert.equal(R.normalizeModern(def({ impedance_unit: a })).impedance_unit, b));
  [['frequency_unit', 'Ohm'], ['frequency_unit', 'x'], ['impedance_unit', 'S'], ['impedance_unit', ''], ['impedance_unit', 'Hz'], ['phase_unit', 'Hz']].forEach(([k, v]) => assert.throws(() => R.normalizeModern(def({ [k]: v })), new RegExp('Unsupported ' + k)));
});

// ZView: ohms and hertz by the format; a unit in the headings counts before it
const zv = (h, first) => (first || 'ZPLOT2 ASCII') + '\n' + h + '\nEnd Comments\n1000\t5\t0\t1\t10\t-5\t0\t0\t0\n100\t5\t0\t2\t20\t-8\t0\t0\t0\n';
["Freq(Hz)\tAmpl\tBias\tTime(Sec)\tZ'(a)\tZ''(b)\tGD\tErr\tRange", 'no headings'].forEach(h => ['ZPLOT2 ASCII', '"ZPLOTW Data File: Version 3.2c"', 'Z60W Data File: Version 3.1'].forEach(first =>
  reads('ZView', zv(h, first), plain({ doubt: null, format: /ZView/, given: { f: 'Hz', z: 'Ω', phase: '' }, from: 'format' }))));
reads('ZView with units in the headings', zv("Freq(Hz)\tAmpl\tBias\tTime(Sec)\tZ' (kOhm.cm2)\tZ'' (kOhm.cm2)\tGD\tErr\tRange"), kilo({ unit: A, doubt: null, given: { f: 'Hz', z: 'kΩ·cm²', phase: '' }, from: null }));
const zentry = t => R.zview(t, 'x.txt'), cell = (above, below) => 'ZPLOT2 ASCII\n' + above + 'Freq,Ampl,Bias,Time,Zr,Zi,GD,Err,Range\n' + below + 'End Comments\n1,10,0,0,10,-5,0,0,1\n0.1,10,0,1,20,-8,0,0,1\n', zu = 'kHz,mV,V,s,kOhm,kOhm,,,\n';
[undefined, three, zentry].forEach(read => {
  reads('ZView, a line of units under the headings', cell('', zu), kilo({ doubt: null }), read);
  reads('ZView, a line of units above the headings', cell(zu, ''), kilo({ doubt: null }), read);
  reads('ZView, a line of units that is not complete', cell('', 'kHz,kOhm,kOhm\n'), { f: [1, 0.1], zr: ZR, from: 'format', doubt: /^The line "kHz,kOhm,kOhm" under the headings seems to give units, but Yappari JS cannot read one for each column, so it was not used\.$/ }, read);
  reads('ZView, the same headings for two sweeps', zv("Freq(Hz)\tAmpl\tBias\tTime(Sec)\tZ'(a)\tZ''(b)\tGD\tErr\tRange") + 'sweep 2\n1000\t5\t0\t1\t11\t-5\t0\t0\t0\n100\t5\t0\t2\t21\t-8\t0\t0\t0\n', plain({ sets: 2, doubt: null, from: 'format' }), read);
});
// the entry ZView on a file that ZView did not write: the rules of Auto, but for the layout of six columns or more
reads('ZView entry, a table', 'freq,Zr,Zi\nkHz,kOhm,kOhm\n' + kRows, kilo({ doubt: null, from: null }), zentry);
reads('ZView entry, an admittance', 'freq (Hz),G (S),B (S)\n' + rows, { error: /name an admittance/ }, zentry);
reads('ZView entry, log f', 'log(f/Hz),Zr (Ohm),Zi (Ohm)\n3,10,-5\n2,20,-8\n', { error: /names a logarithm/ }, zentry);
reads('ZView entry, a unit in the text above', '# Z in kOhm cm2\nfreq,Zr,Zi\n' + rows, plain({ doubt: /The text above the numbers names the unit kΩ·cm²/ }), zentry);
reads('ZView entry, numbers that can be read in two ways', 'freq Zr Zi\n1,000 10 -5\n1,100 20 -8\n', { f: [1, 1.1], doubt: /can be read in two ways/ }, zentry);
reads('ZView entry, numbers in the layout of ZView', '1000 5 0 0 10 -5 0 0 1\n100 5 0 1 20 -8 0 0 1\n', plain({ doubt: null, given: { f: '', z: '', phase: '' }, from: null }), zentry);
reads('ZView entry, other names in that layout', 'freq (Hz),a,b,c,d,e\n1000,5,0,0,10,-5\n100,5,0,1,20,-8\n', plain({ doubt: /^Columns 1, 5 and 6 were read as f, Zr and Zi, but their headings are "freq \(Hz\)", "d" and "e"\./ }), zentry);
reads('ZView entry, S in that layout', 'freq (Hz),a,b,c,G (S),B (S)\n1000,5,0,0,10,-5\n100,5,0,1,20,-8\n', { error: /The headings "G \(S\)" and "B \(S\)" name an admittance|the headings "G \(S\)" and "B \(S\)" name an admittance/ }, zentry);

// VersaStudio: Z from E and I in V and A, or as given
const par = (d, r) => '<Application>\n</Application>\n<Segment1>\nType=2\nDefinition=' + d + '\n' + r + '</Segment1>\n';
reads('VersaStudio, E and I', par('Segment #, Frequency(Hz), E Real, E Imag, I Real, I Imag', '0,1000,1,-0.5,0.1,0\n0,100,2,-0.8,0.1,0\n'), plain({ doubt: null, format: /VersaStudio/, given: { f: 'Hz', z: 'Ω', phase: '' }, from: 'format' }));
reads('VersaStudio, E in mV and I in mA', par('Segment #, Frequency(Hz), E Real(mV), E Imag(mV), I Real(mA), I Imag(mA)', '0,1000,1,-0.5,0.1,0\n0,100,2,-0.8,0.1,0\n'), plain({ doubt: null }));
reads('VersaStudio, Zreal and Zimag', par('Segment #, Frequency(Hz), Zreal, Zimag, x', '0,1000,10,-5,0\n0,100,20,-8,0\n'), plain({ doubt: null }));

// LabOne: no units in the file, ohms and hertz by the format, the phase in radians
const lab = l => 'chunk;timestamp;size;fieldname;;\n' + l.map(x => '0;1;2;' + x).join('\n') + '\n';
reads('LabOne', lab(['frequency;1000;100', 'realz;10;20', 'imagz;-5;-8']), plain({ doubt: null, format: /MFLI CSV/, given: { f: 'Hz', z: 'Ω', phase: '' }, from: 'format' }));
reads('LabOne, |Z| and phase', lab(['frequency;1000;100', 'absz;10;20', 'phasez;-0.7;-1.3']), { f: F, zr: [7.64842, 5.34998], doubt: null, given: { f: 'Hz', z: 'Ω', phase: 'rad' } });
reads('LabOne, a phase that cannot be in radians', lab(['frequency;1000;100', 'absz;10;20', 'phasez;-40;-75']), { f: F, doubt: /The phase was read in radians but reaches 75\.0, so it may be in degrees/ });
['phasez (deg)', 'phasez/deg', 'Phasez [°]'].forEach(n => reads('LabOne, a unit written behind phasez', lab(['frequency;1000;100', 'absz;10;20', n + ';-40;-75']), { f: F, zr: [7.66044, 5.17638], zi: [-6.42788, -19.3185], doubt: null, degrees: false, given: { f: 'Hz', z: 'Ω', phase: 'deg' } }));
test('LabOne: whether the phase named a unit', () => [['phasez;-0.7;-1.3', true], ['phasez (deg);-40;-75', false], ['phasez (rad);-0.7;-1.3', false]].forEach(([l, want]) => [t => R.autoRead(t, 'x.csv', []), R.mfliCsv].forEach(read => assert.equal(!!read(lab(['frequency;1000;100', 'absz;10;20', l]), 'x.csv')[0].radians, want, l))));
// the σ of |Z| lies along Z and that of the phase across it: at 40° and 75°, σ of 0.01 Ω and 0.1° give √((0.01 cos 40°)² + (10 sin 40° · 0.1°)²) …
const pol2 = o => pol(Object.assign({ sr: [0.0135847, 0.0341122], si: [0.0148349, 0.0213267], doubt: null }, o)), deg2 = ['frequency;1000;100', 'absz;10;20', 'phasez (deg);-40;-75', 'abszstddev;0.01;0.02'];
['phasezstddev;0.1;0.1', 'phasezstddev (deg);0.1;0.1', 'phasezstddev (rad);0.00174533;0.00174533'].forEach(l => reads('LabOne, σ of |Z| and of the phase', lab(deg2.concat(l)), pol2()));
reads('LabOne, σ of |Z| alone', lab(deg2), pol({ sr: [0.01, 0.02], si: [0.01, 0.02], doubt: null }));
reads('LabOne, σ of the phase missing at a point', lab(deg2.concat('phasezstddev;nan;0.1')), pol2({ sr: [0.01, 0.0341122], si: [0.01, 0.0213267] }));
reads('LabOne, σ of Zr and Zi before those of |Z| and the phase', lab(deg2.concat('phasezstddev;0.1;0.1', 'realzstddev;1;2', 'imagzstddev;3;4')), pol({ sr: [1, 2], si: [3, 4], doubt: null }));
reads('LabOne, one column per field, with σ', 'chunk;frequency;absz;phasez;abszstddev;phasezstddev\n0;1000;10;-0.698132;0.01;0.00174533\n0;100;20;-1.309;0.02;0.00174533\n', pol2());
[['stddev |Z| (Ohm)\tstddev Phase (deg)', 1], ['abs_z_sd_ohm\tphase_sd_deg', 1], ['σ |Z| (Ohm)\tσ θ', 1], ['2σ |Z| (Ohm)\t2σ Phase (deg)', 2]].forEach(([h, k]) =>
  reads('σ of |Z| and of the phase in a table: ' + h, 'f (Hz)\t|Z| (Ohm)\tPhase (deg)\t' + h + '\n1000\t10\t-40\t' + 0.01 * k + '\t' + 0.1 * k + '\n100\t20\t-75\t' + 0.02 * k + '\t' + 0.1 * k + '\n', pol2()));
reads('σ of the phase without a unit, beside radians', 'f (Hz)\t|Z| (Ohm)\tPhase (rad)\tstd |Z| (Ohm)\tstd phase\n1000\t10\t-0.698132\t0.01\t0.00174533\n100\t20\t-1.309\t0.02\t0.00174533\n',
  pol2({ doubt: /^The standard deviations in the column "std phase" have no unit: they were read in that of the phase, rad\.$/ }));
['std phase (%)', 'std phase (V)'].forEach(h => reads('σ of the phase in another unit: ' + h, 'f (Hz)\t|Z| (Ohm)\tPhase (deg)\tstd |Z| (Ohm)\t' + h + '\n1000\t10\t-40\t0.01\t0.1\n100\t20\t-75\t0.02\t0.1\n',
  pol({ sr: [0.01, 0.02], si: [0.01, 0.02], doubt: /^The standard deviations in the column "std phase \(.*\)" were left out: they are not given in degrees or radians\.$/ })));
reads('LabOne, grid only', lab(['grid;1000;100', 'realz;10;20', 'imagz;-5;-8']), plain({ doubt: /no line "frequency"/ }));
reads('LabOne, one column per field', 'chunk;frequency;absz;phasez\n0;1000;10;-0.7\n0;100;20;-1.3\n', { f: F, zr: [7.64842, 5.34998], doubt: null });

// Gamry: the line of units; BioLogic: the headings
const dta = u => 'EXPLAIN\nTAG\tEISPOT\nZCURVE\tTABLE\n\tPt\tTime\tFreq\tZreal\tZimag\tZsig\tZmod\tZphz\n\t' + u + '\n\t0\t1\t1000\t10\t-5\t1\t11.18\t-26.57\n\t1\t2\t100\t20\t-8\t1\t21.54\t-21.8\n';
reads('Gamry', dta('#\ts\tHz\tohm\tohm\tV\tohm\t°'), plain({ doubt: null, format: /Gamry/, given: { f: 'Hz', z: 'Ω', phase: '' }, from: null }));
reads('Gamry, kohm', dta('#\ts\tHz\tkohm\tkohm\tV\tkohm\t°'), kilo({ doubt: null }));
const mpt = h => 'EC-Lab ASCII FILE\nNb header lines : 4\n\n' + h + '\tcycle number\n1000\t10\t5\t1\n100\t20\t8\t1\n';
reads('BioLogic', mpt('freq/Hz\tRe(Z)/Ohm\t-Im(Z)/Ohm'), plain({ doubt: null, format: /BioLogic/ }));
reads('BioLogic, Ohm.cm2', mpt('freq/Hz\tRe(Z)/Ohm.cm2\t-Im(Z)/Ohm.cm2'), plain({ unit: A, doubt: null }));
reads('BioLogic, no impedance', 'EC-Lab ASCII FILE\nNb header lines : 4\n\ntime/s\tEwe/V\tI/mA\n1\t2\t3\n', { error: /holds no impedance/ });

// what the text of a file may look like: read in the same way by Auto, 3 columns and Table with column headers
const every = (name, text, want) => [undefined, three, table].forEach((read, k) => reads(name + [' (Auto)', ' (3 columns)', ' (Table)'][k], text, want, read));
const F3 = [1000, 100, 10], z3 = (o) => Object.assign({ f: F3, zr: [10, 20, 30], zi: [-1, -2, -3], doubt: null }, o);

// units in Russian letters; an Ω that the program that wrote the file had no letter for
// the same words in other languages: f, Zr, Zi and f, |Z|, phase
[['Fréquence', 'Partie réelle', 'Partie imaginaire'], ['Frequenz', 'Realteil', 'Imaginärteil'], ['Frecuencia', 'Parte real', 'Parte imaginaria'], ['Frequenza', 'Parte reale', 'Parte immaginaria'], ['Frequência', 'Parte real', 'Parte imaginária']].forEach(([f, a, b]) =>
  reads('words, ' + f, f + ' (kHz);' + a + ' (kOhm);' + b + ' (kOhm);T (K)\n1;10;-5;300\n0,1;20;-8;300\n', kilo({ doubt: null })));
[['Fréquence', "Module de l'impédance", 'Phase'], ['Frequenz', 'Betrag', 'Winkel'], ['Frecuencia', 'Módulo', 'Ángulo'], ['Frequenza', 'Modulo', 'Angolo'], ['Frequenz', 'Impedanz', 'Phasenwinkel'], ['Frequenza', "Modulo dell'impedenza", 'Fase'], ['Frequency', 'Modulus of Z', 'Phase of Z'], ['Frecuencia', 'Impedancia', 'Fase']].forEach(([f, a, b]) =>
  reads('words, ' + f + ' and ' + a, f + ' (Hz);' + a + ' (kOhm);' + b + ' (°)\n1000;10;-90\n100;20;0\n', { f: F, zr: [0, 2e4], zi: [-1e4, 0], doubt: null }));
[['кОм', O, 1e3], ['кОм·см²', A, 1e3], ['Ом*см2', A, 1], ['МОм', O, 1e6], ['Ом·м', L, 100]].forEach(([u, unit, k]) => reads('Russian unit ' + u, 'f (кГц);Zr (' + u + ');Zi (' + u + ')\n1;10;-5\n0,1;20;-8\n', { f: F, zr: ZR.map(v => v * k), zi: ZI.map(v => v * k), unit: unit, doubt: null }));
['?', 'k?', 'm?.cm2', '\ufffd', 'k\ufffd', 'kO', '½'].forEach(u => reads('a lost Ω: ' + u, "f (Hz)\tZ'/" + u + "\tZ''/" + u + '\n' + tab(rows), plain({ doubt: /is not one that Yappari JS can read, so it was not used/ })));
["Z'/kΩ*\tZ''/kΩ*", "Z'/kΩ¹\tZ''/kΩ²", "Z' (kΩ) (A)\tZ'' (kΩ) (A)", "Z' (ohm meter)\tZ'' (ohm meter)"].forEach((h, k) => reads('signs and names behind a unit', 'f (Hz)\t' + h + '\n' + tab(rows), k < 3 ? kilo({ doubt: null }) : { f: F, zr: [1000, 2000], unit: L, doubt: null }));

// headings with other words around the names
[["Z'*(-1)", "Z''*(-1)"], ["Z'", "Z''*(-1)"], ["Z'", "Z'' x(-1)"], ["Z'", '-1*Zim'], ["Z'", 'Zim (neg)'], ["Z'", 'negZim'], ["Z'", '-Im_Z'], ["Z'", "Neg. Z''"]].slice(1).forEach(h => [undefined, three].forEach(read =>
  reads('the sign of Zi: ' + h[1], 'f (Hz)\t' + h.map(x => x + ' (Ohm)').join('\t') + '\n1000\t10\t5\n100\t20\t8\n', plain({ doubt: null }), read)));
['re_z,im_z', 'z_prime,z_double_prime', 'Resistance,Reactance', 'Re[Z],Im[Z]', 'impedance_re,impedance_im', 'Z(Re),Z(Im)', 'Z_real exp,Z_imag exp', 'ZrOhm,ZiOhm'].forEach(p =>
  reads('names of Zr and Zi', 'No.,Frequency (Hz),' + p + '\n0,1000,10,-5\n1,100,20,-8\n', plain({ doubt: null, format: /column headers/ })));
['f/Hz,|Z|/Ohm,Z-phase/deg', 'freq,Z_mod,Z_phase', 'Frequency,ModulusOfImpedance,PhaseAngle', 'freq,|Z|,Z_phz', 'Frequenz/Hz,Impedanz/Ohm,Phase/deg', 'Frequenz/Hz,Betrag/Ohm,Phasenwinkel/deg', 'Frecuencia (Hz),|Z| (Ohm),Fase (deg)', 'Fréquence (Hz),|Z| (Ohm),Phase (deg)',
 'Frequency (Hz),Trace 1: Impedance: Magnitude (Ω),Trace 1: Impedance: Phase (°)'].forEach(h => reads('names of |Z| and phase', h + '\n' + pRows, pol({ format: /column headers/ })));
reads('the modulus beside Zr and Zi is no Zr', 'freq_hz,z_prime_ohm,z_double_prime_ohm,z_mod_ohm,phase_deg\n1000,10,-5,11.18,-26.57\n100,20,-8,21.54,-21.8\n', plain({ doubt: null }));
['Z_ref (Ohm)', 'Z_err (Ohm)'].forEach(h => reads('no |Z|: ' + h, 'Freq (Hz),' + h + ',|Z| (Ohm),Phase (deg)\n1000,50,10,-40\n100,50,20,-75\n', pol({ doubt: null })));
['freq_log10', 'Frequency (log)', 'freq log', 'f [log Hz]', 'log(f/Hz)'].forEach(h => reads('a logarithm', h + '\tZr (Ohm)\tZi (Ohm)\n3\t10\t-5\n2\t20\t-8\n', { error: /names a logarithm, and Yappari JS reads frequencies\./ }));
reads('the values of a model before the measured ones', "f (Hz)\tZ' model (Ohm)\tZ'' model (Ohm)\tZ' (Ohm)\tZ'' (Ohm)\n1000\t11\t-6\t10\t-5\n100\t21\t-9\t20\t-8\n", plain({ doubt: null }));
reads('a pair of one unit', 'Frequency/Hz;ZRe/Ohm;x;Zre (kOhm·cm2);Zim (kOhm·cm2)\n1000;5;1;10;-5\n100;10;1;20;-8\n', kilo({ unit: A, doubt: /^Zr is in the columns/ }));
reads('two samples side by side', "Freq (Hz)\tZ' A (Ohm)\tZ'' A (Ohm)\tZ' B (Ohm)\tZ'' B (Ohm)\n1000\t10\t-5\t11\t-6\n100\t20\t-8\t21\t-9\n", plain({ doubt: /^Zr is in the columns "Z' A \(Ohm\)" and "Z' B \(Ohm\)": "Z' A \(Ohm\)" was read\.$/ }));
reads('one heading for each of 5000 columns', Array.from({ length: 5000 }, (_, i) => 'x' + i).join() + ',f (kHz),Zr (kOhm),Zi (kOhm)\n' + [[1, 10, -5], [0.1, 20, -8]].map(r => '0,'.repeat(5000) + r).join('\n'), kilo({ doubt: null }));

// σ: which part, and in which unit
[['3σ Zr (kOhm),3σ Zi (kOhm)', 3], ['2 sigma Zr (kOhm),2 sigma Zi (kOhm)', 2]].forEach(([h, k]) => reads('several σ', 'f (Hz),Zr (kOhm),Zi (kOhm),' + h + '\n' + sRows, kilo({ sr: [1000 / k], si: [2000 / k], doubt: null })));
// an expanded uncertainty is divided by its coverage factor, however it is written
['u_Zr_k2/Ohm,u_Zi_k2/Ohm', 'sigma_Zr_k2/Ohm,sigma_Zi_k2/Ohm', 'sigma_Zr_ohm_k2,sigma_Zi_ohm_k2', 'SD Zr k2,SD Zi k2', 'u_z_re_ohm_k2,u_z_im_ohm_k2', '2σ Zr (Ohm),2σ Zi (Ohm)', 'sigma Zr (Ohm) (k=2),sigma Zi (Ohm) (k=2)', 'σ Zr (k = 2) (Ohm),σ Zi (k = 2) (Ohm)'].forEach(h =>
  reads('σ with a coverage factor: ' + h, 'f (Hz),Zr (Ohm),Zi (Ohm),' + h + '\n1000,10,-5,0.1,0.2\n100,20,-8,0.3,0.4\n', plain({ sr: [0.05, 0.15], si: [0.1, 0.2], doubt: null })));
reads('σ with the coverage factor 3', 'f (Hz),Zr (Ohm),Zi (Ohm),sigma_Zr_k3,sigma_Zi_k3\n1000,10,-5,0.3,0.6\n100,20,-8,0.3,0.6\n', plain({ sr: [0.1, 0.1], si: [0.2, 0.2] }));
['Zr std %,Zi std %', 'Zr_std_pct,Zi_std_pct', '% std Zr,% std Zi', 'Zr_std_%,Zi_std_%'].forEach(h => reads('σ in %, without brackets', 'f (Hz),Zr (kOhm),Zi (kOhm),' + h + '\n' + sRows, kilo({ sr: null, doubt: /^The standard deviations in the columns .* were left out: they are not given in the unit of Z, Ω\.$/ })));
reads('two σ without a part', 'f (Hz),Zr (kOhm),Zi (kOhm),stddev,sigma_2\n' + sRows, kilo({ sr: null, doubt: /^The columns "stddev" and "sigma_2" were not used: their headings do not say whether they belong to Zr or to Zi\.$/ }));
reads('one σ without a part', 'f (Hz),Zr (kOhm),Zi (kOhm),σ,x\n' + sRows, kilo({ sr: null, doubt: /^The column "σ" was not used: its heading does not say whether it belongs to Zr or to Zi\.$/ }));

['SD Zr,SD Zi', 'SD(Zr),SD(Zi)', 'Zr SD,Zi SD', 'sigma(Re),sigma(Im)', 'σ(Re Z),σ(Im Z)', 'Stdev(Re(Z)),Stdev(Im(Z))', 'Std err Zr,Std err Zi', 'Standard error Zr,Standard error Zi', 'Standard deviation of Re(Z) (Ohm),Standard deviation of Im(Z) (Ohm)', "Std Z',Std Z''", 'std(re),std(im)'].forEach(h =>
  reads('names of σ', 'f (Hz),Zr (Ohm),Zi (Ohm),' + h + '\n' + sRows, plain({ sr: [1, 1], si: [2, 2], doubt: null })));
['Std of Z,x', 'σ_Z,x', 'SD,SD'].forEach(h => reads('σ without a part', 'f (Hz),Zr (Ohm),Zi (Ohm),' + h + '\n' + sRows, plain({ sr: null, doubt: /not say whether (it|they) belongs? to Zr or to Zi/ })));
['Std phase (deg),Std E (V)', 'Std time,Std T', "σ' (S/cm),σ'' (S/cm)", 'Zr error,Zi error', 'Deviation Zr,Deviation Zi'].forEach(h => reads('no σ of Z', 'f (Hz),Zr (Ohm),Zi (Ohm),' + h + '\n' + sRows, plain({ sr: null, doubt: null })));

// the decimal sign is one for the whole table, told by its rows alone
every('decimal commas in quotes', 'f (Hz),Zr (Ohm),Zi (Ohm)\n1000,"10,125","-1,5"\n100,"20,250","-2,25"\n10,"30,500","-3,125"\n', z3({ zr: [10.125, 20.25, 30.5], zi: [-1.5, -2.25, -3.125] }));
every('thousands in quotes', 'f (Hz)\tZr (Ohm)\tZi (Ohm)\n"1,000"\t10.25\t-1.5\n100\t20.5\t-2.25\n10\t"1,250"\t-3.125\n', z3({ zr: [10.25, 20.5, 1250], zi: [-1.5, -2.25, -3.125] }));
every('points that group thousands', 'f (Hz);Zr (Ohm);Zi (Ohm)\n1.000;10,25;-1,5\n100;20,5;-2,25\n10;1.250;-3,125\n', z3({ zr: [10.25, 20.5, 1250], zi: [-1.5, -2.25, -3.125] }));
every('spaces that group thousands', 'f (Hz);Zr (Ohm);Zi (Ohm)\n1 000;10,25;-1,5\n100;20,5;-2,25\n10;1 250;-3,125\n', z3({ zr: [10.25, 20.5, 1250], zi: [-1.5, -2.25, -3.125] }));
every('the minus sign of printed text', 'f (Hz)\tZr (Ohm)\tZi (Ohm)\n1000\t10\t−1\n100\t20\t−2\n10\t30\t–3\n', z3());
every('all fields in quotes', '"f (Hz)","Zr (Ohm)","Zi (Ohm)"\n"1000","10","-1"\n"100","20","-2"\n"10","30","-3"\n', z3());
reads('numbers that can be read in two ways, tabs', 'f\tZr\tZi\n"1,000"\t"10,125"\t"-1,500"\n"1,100"\t"20,250"\t"-2,250"\n', { f: [1, 1.1], zr: [10.125, 20.25], doubt: /^Numbers such as "1,000" can be read in two ways\. The comma was read as a decimal comma: 1\. If this is wrong, write the numbers without it \(1000\) and read the file again\.$/ });
reads('numbers that can be read in two ways, commas', 'f,Zr,Zi\n"1,000","10,125","-1,500"\n"1,100","20,250","-2,250"\n', { f: [1000, 1100], zr: [10125, 20250], doubt: /^Numbers such as "1,000" can be read in two ways\. The comma was read as a sign that groups thousands: 1000\. If this is wrong, write the numbers with a decimal point \(1\.000\) and read the file again\.$/ });
every('a text above that begins with a number', '1. Messung\nf (Hz) Zr (Ohm) Zi (Ohm)\n1000 12,601 -7,658\n100 35,34 -69,001\n', { f: F, zr: [12.601, 35.34], zi: [-7.658, -69.001], doubt: null });
every('a bias with a decimal comma above decimal points', '0,5 V Bias\nf (Hz) Zr (Ohm) Zi (Ohm)\n1000 12.601 -7.658\n100 35.346 -69.001\n', { f: F, zr: [12.601, 35.346], zi: [-7.658, -69.001], doubt: null });

// rows and lines around the numbers
every('a first row that cannot be used', 'f/kHz\tZr/kOhm\tZi/kOhm\n0\t10\t-5\n' + tab(kRows), kilo({ doubt: null }));
every('a date under the headings', 'f/kHz\tZr/kOhm\tZi/kOhm\n2026-12-26\n' + tab(kRows), kilo({ doubt: null }));
every('headings broken over two lines', '"Frequency\n(kHz)","Z\'\n(kOhm)","Z\'\'\n(kOhm)"\n' + kRows, kilo({ doubt: null }));
every('a line of units above the headings', 'kHz\tkOhm\tkOhm\nFrequency\tZreal\tZimag\n' + tab(kRows), kilo({ doubt: null }));
every('a line of units above headings with units', "Hz\tkOhm\tkOhm\nf (kHz)\tZ' (Ohm)\tZ'' (Ohm)\n" + tab(rows), kilo({ doubt: [/^The heading "f \(kHz\)" gives kHz and the line of units gives Hz/, /gives Ω and the line of units gives kΩ/] }));
every('names of samples under headings with units', "f (kHz)\tZ' (kOhm)\tZ'' (kOhm)\n\tC\tC\n" + tab(kRows), kilo({ doubt: null }));
every('names of samples under a line of units', "f\tZ'\tZ''\nkHz\tkOhm\tkOhm\n\tC\tC\n" + tab(kRows), kilo({ doubt: null }));
every('a row that numbers the columns', "f (kHz)\tZ' (kOhm)\tZ'' (kOhm)\n1\t2\t3\n" + tab(kRows), kilo({ doubt: /^The row "1\t2\t3" under the headings numbers the columns, so it was not read\.$/ }));
reads('a row that numbers the columns, names unknown', 'x (kHz)\ty (kOhm)\tz (kOhm)\n1\t2\t3\n' + tab(kRows), kilo({ doubt: /numbers the columns, so it was not read/ }));
every('1 2 3 and 4 5 6 are values', 'f,Zr,Zi\n1,2,3\n4,5,6\n7,8,9\n', { f: [1, 4, 7], zr: [2, 5, 8], zi: [3, 6, 9], doubt: null });
reads('rows from 1 Hz up, one value more than headings', 'freq,Zr,Zi\n1,10,-5,0.2\n2,9,-4,0.2\n5,8,-3,0.1\n', { f: [1, 2, 5], zr: [10, 9, 8], doubt: /^There are 3 headings but 4 values in a row\./ });
reads('numbers of the rows', 'freq Zr Zi\n1 1000 10 -5\n2 100 20 -8\n3 10 30 -9\n', { f: F3, zr: [10, 20, 30], doubt: /^The rows have one value more than the headings, so their first value was taken for the number of the row\.$/ });
reads('a name in front of each row', 'sample,f (kHz),Zr (kOhm),Zi (kOhm)\nR 100 ohm,1,10,-5\nR 100 ohm,0.1,20,-8\n', kilo({ doubt: null }));
reads('a remark with a unit after a number', '# measured at 10 Hz\nfreq\tZr\tZi\nremark at 10 Hz\n' + tab(rows), plain({ doubt: null }));
reads('the unit of f only in the text above', '# f in kHz\n1 10 -5\n0.1 20 -8\n', { f: [1, 0.1], zr: ZR, doubt: /^The text above the numbers names the unit kHz \("f in kHz"\), but the column headings give f no unit, so f was read as Hz\. If the values are in kHz, write this unit in the heading of f and read the file again\.$/ });

every('the area of the sample on the line of units', 'freq  Z_real  Z_imag  Area\nkHz  kΩ  kΩ  cm2\n1  10  -5  0.785\n0.1  20  -8  0.785\n', kilo({ doubt: null }));
every('an area that belongs to the unit', 'freq  Z_real  Z_imag\nkHz  kΩ cm2  kΩ cm2\n1  10  -5\n0.1  20  -8\n', kilo({ unit: A, doubt: null }));
every('a line of units in brackets', "Freq  Z'  Z''\n(kHz)  (kOhm)  (kOhm)\n1  10  -5\n0.1  20  -8\n", kilo({ doubt: null }));
every('headings and units in quotes behind #', '# "f","Zr","Zi"\n# "kHz","kOhm","kOhm"\n' + kRows, kilo({ doubt: null }));
every('the word Units in front', 'f,Zr,Zi\n# Units: kHz, kOhm, kOhm\n' + kRows, kilo({ doubt: null }));
reads('the word Units in a column of its own', 'Pt\tf\tZr\tZi\nUnits:\tkHz\tkOhm\tkOhm\n1\t1\t10\t-5\n2\t0.1\t20\t-8\n', kilo({ doubt: null }));
every('the word Units in front, behind a tab', 'f\tZr\tZi\nUnits:\tkHz\tkOhm\tkOhm\n' + tab(kRows), kilo({ doubt: null }));

// names of columns: the clear ones first; the parts of other quantities, errors, residuals and calculated values are never Zr and Zi
[['pH,f (Hz),|Z| (Ohm),Phase (deg)', '7'], ['Angle (°),f (Hz),|Z| (Ohm),Phase (deg)', '30'], ['z,f (Hz),|Z| (Ohm),Phase (deg)', '0.1'], ['z (mm),f (Hz),|Z| (Ohm),Phase (deg)', '0.1'], ['Magnitude (dB),f (Hz),|Z| (Ohm),Phase (deg)', '40'], ['Magnitude (dB),f (Hz),Z (Ohm),Phase (deg)', '40']].forEach(([h, v]) =>
  reads('another column in front of |Z| and phase', h + '\n' + pRows.replace(/^(?=.)/gm, v + ','), pol({ doubt: null })));
reads('pH is no phase', 'f (Hz),|Z| (Ohm),pH\n' + rows, { error: /no f, Zr and Zi .*were found/ });
["Z' error (Ohm),Z'' error (Ohm)", 'Zreal_err (Ohm),Zimag_err (Ohm)', "Z' residual (%),Z'' residual (%)", "Z' KK (Ohm),Z'' KK (Ohm)", 'Kramers-Kronig Zr,Kramers-Kronig Zi', 'uncertainty Zr,uncertainty Zi'].forEach(h =>
  reads('errors and calculated values beside Real and Imag', 'f (Hz),Real (Ohm),Imag (Ohm),' + h + '\n1000,10,-5,0.1,0.2\n100,20,-8,0.1,0.2\n', plain({ sr: null, doubt: null })));
reads('Real in two units', 'f (Hz),Real,Imag,Real (ohm cm2),Imag (ohm cm2)\n1000,10,-5,5,-2.5\n100,20,-8,10,-4\n', plain({ doubt: /^Zr is in the columns "Real" and "Real \(ohm cm2\)": "Real" was read\.$/ }));
[['Y (real)', 'Y (imag)', 1], ['Real_Y', 'Imag_Y', 1], ['Real part of Y', 'Imaginary part of Y', 1], ['Realteil Y', 'Imaginärteil Y', 1], ['Partie réelle de Y', 'Partie imaginaire de Y', 1], ['Re Y', 'Im Y', 1], ['Real part of E', 'Imaginary part of E'], ['Real_I', 'Imag_I'], ['ε (real)', 'ε (imag)'], ['Real part of permittivity', 'Imaginary part of permittivity'], ['Magnitude (S)', 'Phase (deg)', 1]].forEach(([a, b, y]) => {
  reads('the parts of another quantity', 'f (Hz),' + a + ',' + b + '\n' + rows, { error: y ? /name an admittance/ : /no f, Zr and Zi .*were found/ });
  reads('the parts of another quantity, 3 columns', 'f (Hz),' + a + ',' + b + '\n' + rows, plain({ doubt: /^Columns 1, 2 and 3 were read as f, Zr and Zi, but their headings are/ }), three);
});
['Real,Imag', 'Magnitude,Phase'].forEach(h => reads('S on the line of units', 'f,' + h + '\nHz,S,' + (h[0] === 'R' ? 'S' : 'deg') + '\n' + rows, { error: /name an admittance/ }));
reads('a table in S above one in kOhm', 'f,Real,Imag\nHz,S,S\n' + rows + '\nf,Real,Imag\nHz,kOhm,kOhm\n' + rows, kilo({ doubt: null }));
reads('Temps réel is no Zr', 'Temps réel (s);Fréquence (Hz);Réel (kOhm);Imaginaire (kOhm)\n1;1000;10;-5\n2;100;20;-8\n', kilo({ doubt: null }));
['Betrag der Impedanz', 'Impedanzbetrag', 'Magnitude of Z', 'Modulo di Z', "Module de l'impédance", 'Módulo de la impedancia', 'Absolute value of Z'].forEach(h => reads('names of |Z|', 'f (Hz),' + h + ' (Ohm),Phase (deg)\n' + pRows, pol({ doubt: null })));
['Winkelfrequenz', 'fréquence angulaire', 'frequenza angolare', 'pulsación', 'pulsazione', 'Pulsation'].forEach(h => reads('names of ω', h + ',Zr (Ohm),Zi (Ohm)\n' + rows, { f: [159.155, 15.9155], zr: ZR, doubt: null }));
['ω (rad/s)', 'Kreisfrequenz (rad/s)'].forEach(h => reads('f in column 1 and ω behind', 'f (Hz),Z1 (kOhm),Z2 (kOhm),' + h + '\n1000,10,-5,6283.2\n100,20,-8,628.32\n', kilo({ doubt: /^Columns 1, 2 and 3 were read as f, Zr and Zi, but their headings are/ })));
['Re (kOhm),Im (kOhm)', 'R (kOhm),X (kOhm)', 'Rs (kOhm),Xs (kOhm)', 'Resistance (kOhm),Reactance (kOhm)', 'Resistance in kOhm,Reactance in kOhm'].forEach(h => every('short names of Zr and Zi', 'f (Hz),' + h + '\n' + rows, kilo({ doubt: null })));
reads('a number in front of the unit', "f (Hz),Z' 1 kOhm,Z'' 1 kOhm\n" + rows, plain({ doubt: /^The unit "1 kOhm" of the column "Z' 1 kOhm" is not one that Yappari JS can read, so it was not used\.$/ }));

// other tables below a spectrum are not read as part of it, remarks between two sweeps do not end it
const spec = 'f (Hz)\tZr (Ohm)\tZi (Ohm)\n1000\t10\t-1\n100\t20\t-2\n10\t30\t-3\n', again = '1000\t11\t-1\n100\t21\t-2\n10\t31\t-3\n';
[['R1\tR2\tC1', '10.2\t100.5\t1e-5'], ['tau\tgamma\tpeak', '0.01\t5\t1\n0.1\t6\t0'], ['Potential/V\tCurrent/A\tTime/s', '0.1\t0.001\t0.01'], ['alpha\tbeta\tdelta', '5\t6\t7'], ['1000/T (1/K)\tln(sigma)\terror', '3.35\t-5.2\t0.1\n3.10\t-4.8\t0.1'], ['Rs\tRct\tCdl', '1.2\t230.7\t3.3e-6'], ['Frequency\tResidual real\tResidual imag', '1000\t0.1\t0.2\n100\t0.2\t0.1']].forEach(([h, r]) => {
  reads('another table below a spectrum', spec + '\n' + h + '\n' + r + '\n', z3({ doubt: /^The numbers under the headings ".*", ".*" and ".*" were left out: these headings do not name f, Zr and Zi\.$/ }));
  reads('another table below a spectrum, 3 columns', spec + '\n' + h + '\n' + r + '\n', z3({ doubt: /^Columns 1, 2 and 3 were read as f, Zr and Zi, but their headings are/ }), three);
});
reads('results below a spectrum, with spaces', 'f/Hz Zr/Ohm Zi/Ohm\n1000 10 -1\n100 20 -2\n10 30 -3\n\nRs  Rct  Cdl  n\n1.2  230.7  3.3e-6  0.9\n', z3({ doubt: /^The numbers under the headings "Rs", "Rct", "Cdl" and "n" were left out/ }));
// a remark of as many words as there are columns: the sweep goes on, in the same units
['Overload,range changed,autorange on', 'sweep,down,dry', '25C,dry,air'].forEach(l => every('a remark in the middle of a sweep', 'f (kHz),Zr (kOhm),Zi (kOhm)\n1,10,-5\n0.1,20,-8\n' + l + '\n0.01,30,-9\n0.001,40,-9\n', { f: [1000, 100, 10, 1], zr: [1e4, 2e4, 3e4, 4e4], doubt: null }));
reads('a remark in the middle of a sweep, by position', 'f (kHz),Z1 (kOhm),Z2 (kOhm)\n1,10,-5\n0.1,20,-8\nOverload,range changed,autorange on\n0.01,30,-9\n0.001,40,-9\n', kilo({ f: [1000, 100, 10, 1], doubt: /^Columns 1, 2 and 3 were read as f, Zr and Zi, but their headings are "f/ }));
reads('a remark after the first row, 3 columns', 'f (kHz),Zr (kOhm),Zi (kOhm)\n1,10,-5\nOverload,range changed,autorange on\n0.1,20,-8\n', kilo({ doubt: /^Columns 1, 2 and 3 were read as f, Zr and Zi, but their headings are "Overload"/ }), three);
reads('the name of the sample above each table', ['Air', 'Argon'].map((g, k) => 'Sample,LSCF,' + g + '\nf (Hz),Zr (Ohm),Zi (Ohm)\n1000,1' + k + ',-1\n100,20,-2\n').join(''), { f: F, zr: [10, 20], sets: 2, doubt: null });
// also at the same frequencies, when one heading is a name of f; with spaces, a sentence that begins with such a name is a remark
const twice = r => r.replace(/-/g, '');
[['freq\tYr\tYi', '\t'], ['f\tCp\tD', '\t'], ['Frequency,a,b', ','], ['f;G;B', ';'], ['f Yr Yi', ' '], ['freq Cp D', ' ']].forEach(([h, s]) =>
  reads('another table at the same frequencies', (spec + '\n@\n' + twice(again)).replace(/ (?=\()/g, '').replace(/\t/g, s).replace('@', h), z3({ doubt: /^The numbers under the headings ".*", ".*" and ".*" were left out: these headings do not name f, Zr and Zi\.$/ })));
['frequency sweep two', 'freq goes up'].forEach(l => reads('a remark that begins with the word frequency', (spec + '\n@\n' + again).replace(/ (?=\()/g, '').replace(/\t/g, ' ').replace('@', l), z3({ sets: 2 })));
reads('Yr and Yi name an admittance', 'freq\tYr\tYi\n' + tab(rows), { error: /The headings "Yr" and "Yi" name an admittance/ });
reads('Er and Ei are no Zr and Zi', 'freq\tEr\tEi\n' + tab(rows), { error: /no f, Zr and Zi \(or \|Z\| and phase\) were found among them/ });
['Sweep 2, frequency down, 25 C', 'Sweep b, frequency down, bias on', 'Start frequency (Hz), 1000, end frequency (Hz), 1', 'Bias (V), 0.5, Temperature (K), 300', 'a remark', 'NaN,NaN,NaN'].forEach(l =>
  reads('a remark between two sweeps', (spec + '@\n' + again).replace(/\t/g, ',').replace('@', l), z3({ sets: 2 })));
reads('another table above', 'E/V;I/A;t/s\n5;2;3\n6;3;4\n\nx (kHz);y (kOhm);z (kOhm)\n1;10;-5\n0.1;20;-8\n', kilo({ doubt: /^The numbers under the headings "E\/V", "I\/A" and "t\/s" were left out: these headings do not name f, Zr and Zi\.$/ }));
[['Cp (F)', 'D'], ['G (S)', 'B (S)'], ['Ls (H)', 'Q'], ['Cp', 'Rp']].forEach(h => reads('other quantities of an LCR meter', ['f (Hz)'].concat(h).join('\t') + '\n1000\t1e-9\t0.02\n100\t2e-9\t0.03\n', { error: /no f, Zr and Zi \(or \|Z\| and phase\) were found among them|name an admittance/ }));
// 3 columns reads one dataset: each table with its own units and sign, but not two quantities
reads('3 columns, two tables with units of their own', 'f (Hz)\tZr (kOhm)\tZi (kOhm)\n100\t0.01\t-0.001\n\nf (kHz)\tZr (Ohm)\t-Zi (Ohm)\n1\t20\t2\n', { f: [100, 1000], zr: [10, 20], zi: [-1, -2], doubt: /^The tables of the file give Z in kΩ and in Ω, but File, 3 columns reads one dataset: Z was read as Ω\. Read the file with File, Auto\.$/ }, three);
reads('3 columns, the second table alone names its unit', 'f/Hz,Zr,Zi\n1000,10,-5\n\nf/Hz,Zr/kOhm,Zi/kOhm\n100,0.02,-0.008\n', { f: [1000, 100], zr: [10, 20], zi: [-5, -8], doubt: /^The tables of the file give Z in Ω and in kΩ, but/ }, three);
reads('3 columns, two tables in the same unit', 'f/Hz,Zr/kOhm,Zi/kOhm\n1000,0.01,-0.005\n\nf/Hz,Zr/kOhm,Zi/kOhm\n100,0.02,-0.008\n', { f: [1000, 100], zr: [10, 20], zi: [-5, -8], doubt: null }, three);
reads('3 columns, two tables of two quantities', 'f (Hz)\tZr (Ohm)\tZi (Ohm)\n100\t1\t-1\n\nf (Hz)\tZr (Ohm.cm2)\tZi (Ohm.cm2)\n10\t2\t-2\n', { f: [100, 10], zr: [1, 2], doubt: /^The tables of the file give Z in Ω and in Ω·cm², but File, 3 columns reads one dataset: Z was read as Ω\. Read the file with File, Auto\.$/ }, three);

// tables as other programs write them. S3: f, Zr and Zi of three points; -Zi in P3
const S3 = [[1000, 10.5, -1.5], [100, 20.25, -8.25], [10, 31.4, -14.6]], P3 = S3.map(r => [r[0], r[1], -r[2]]), K3 = S3.map(r => r.map(v => v / 1000)), of3 = (v, k) => v.map(r => r[k]);
const s3 = o => Object.assign({ f: of3(S3, 0), zr: of3(S3, 1), zi: of3(S3, 2), doubt: null }, o), put = (h, v, s) => h + '\n' + v.map(r => r.join(s || '\t')).join('\n') + '\n';
// the numbers of the rows without a heading (pandas, R), a last column that is empty in the first row, an unnamed column in the middle
const both2 = (name, text, want) => [undefined, table].forEach((read, k) => reads(name + [' (Auto)', ' (Table)'][k], text, want, read));
both2('pandas, the note is empty in the first rows', ',f_Hz,Z_re_ohm,Z_im_ohm,note\n0,1000.0,10.5,-1.5,\n1,100.0,20.25,-8.25,\n2,10.0,31.4,-14.6,range changed\n', s3());
both2('write.csv of R, the note is empty in the first rows', '"","f","Zr","Zi","note"\n"1",1000,10.5,-1.5,""\n"2",100,20.25,-8.25,""\n"3",10,31.4,-14.6,"x"\n', s3());
both2('decimal commas, the comment is empty in the first row', ';Frequency (Hz);Zr (kOhm);Zi (kOhm);Comment\n0;1000;0,0105;-0,0015;\n1;100;0,02025;-0,00825;\n2;10;0,0314;-0,0146;ok\n', s3());
both2('a column of text second', '\tSample\tf\tZr\tZi\tsigma_Zr\n0\tA\t1000\t10.5\t-1.5\t\n1\tA\t100\t20.25\t-8.25\t0.1\n2\tA\t10\t31.4\t-14.6\t0.1\n', s3({ sr: [NaN, 0.1] }));
both2('a column without a heading in the middle', 'Frequency (Hz)\t\tZr (Ohm)\tZi (Ohm)\tComment\n1000\t0\t10.5\t-1.5\t\n100\t0\t20.25\t-8.25\t\n10\t0\t31.4\t-14.6\tok\n', s3());
both2('|Z| and phase behind the numbers of the rows', ',f_Hz,Z_abs_ohm,phase_deg,note\n0,1000,10,-90,\n1,100,20,0,\n2,10,30,0,x\n', { f: F3, zr: [0, 20, 30], zi: [-10, 0, 0], doubt: null });
both2('headings padded with tabs, over fewer columns', 'f\t\tZr\t\tZi\n' + put('', S3).slice(1), s3());
[['0.1', '0.2', '0.3'], ['OK', 'OK', 'OK'], ['start', '', '']].forEach((x, k) => both2('one value more than headings behind No.', put('No.;Frequency (Hz);Zr (Ohm);Zi (Ohm)', S3.map((r, i) => [i + 1].concat(r, x[i])), ';'), s3({ doubt: k < 2 ? /^There are 4 headings but 5 values in a row\./ : undefined })));
both2('row names of R in quotes', put('"f";"Zr";"Zi"', S3.map((r, i) => ['"' + (i + 1) + '"'].concat(r)), ';'), s3({ doubt: /^The rows have one value more than the headings, so their first value was taken for the number of the row\.$/ }));
// a line of units shorter than the rows, in Russian letters, with units of several words between spaces, with %, behind a comment sign
every('a line of units that stops after Zi', put('f\tZr\tZi\tT\nkHz\tkOhm\tkOhm', K3.map(r => r.concat(25))), s3());
every('a line of units that stops after Zi, two words', put('f;Zr;Zi;T\nHz;Ohm cm2;Ohm cm2', S3.map(r => r.concat(25)), ';'), s3({ unit: A }));
[undefined, three].forEach(read => reads('a line of units that stops after Zi, name of f unknown', put('Frekvens\tZr\tZi\tT\nkHz\tkOhm\tkOhm', K3.map(r => r.concat(25))), s3({ doubt: /^Columns 1, 2 and 3 were read as f, Zr and Zi, but their headings are "Frekvens"/ }), read));
[['кГц\tкОм\tкОм', K3, O], ['Гц\tОм·см²\tОм·см²', S3, A], ['㎑\t㏀\t㏀', K3, O]].forEach(([line, v, unit]) => every('a line of units: ' + line, put('f\tZr\tZi\n' + line, v), s3({ unit })));
[['rad s-1 Ohm cm2 Ohm cm2', 1, A], ['Hz V A-1 V A-1', 1, O], ['Hz V cm2/A V cm2/A', 1, A], ['Hz mV cm2/A mV cm2/A', 1e-3, A], ['Hz V/A cm2 V/A cm2', 1, A], ['Hz Ohm mm2 Ohm mm2', 0.01, A], ['Hz cm2 Ohm cm2 Ohm', 1, A], ['(Hz) (V/mA) (V/mA)', 1e3, O], ['Hz Ohm m Ohm m', 100, L]].forEach(([line, k, unit]) =>
  every('units of two words between spaces: ' + line, put((/^rad/.test(line) ? 'omega' : 'f') + ' Zr Zi\n' + line, S3, ' '), { f: S3.map(r => r[0] / (/^rad/.test(line) ? 2 * Math.PI : 1)), zr: S3.map(r => r[1] * k), zi: S3.map(r => r[2] * k), unit, doubt: null }));
both2('% as the unit of the first column', put("Error(%)  Fréquence  Z'(Ohm*cm^2)  Z''(Ohm*cm^2)\n%  kHz  Ohm*cm^2  Ohm*cm^2", S3.map(r => [0.2, r[0] / 1000, r[1], r[2]]), '  '), s3({ unit: A }));
[['#f Zr Zi\n#Hz kOhm kOhm', 1e3, O], ['#f Zr Zi\n#Hz Ohm cm2 Ohm cm2', 1, A], ['%f Zr Zi\n%Hz kOhm kOhm', 1e3, O]].forEach(([h, k, unit]) => every('comment signs against the words', put(h, S3, ' '), s3({ zr: S3.map(r => r[1] * k), zi: S3.map(r => r[2] * k), unit })));
[undefined, three].forEach(read => reads('only a line of units behind a comment sign', put('#Hz kOhm kOhm', S3, ' '), s3({ zr: S3.map(r => r[1] * 1e3), zi: S3.map(r => r[2] * 1e3) }), read));
[['mΩ', 1e-3, O], ['MΩ', 1e6, O], ['mΩ m', 0.1, L]].forEach(([u, k, unit]) => every('a line of units above the headings: ' + u, put('Hz\t' + u + '\t' + u + '\nf\tZr\tZi', S3), s3({ zr: S3.map(r => r[1] * k), zi: S3.map(r => r[2] * k), unit })));
// the sign of Zi: a minus directly before its name, also behind other words; with a space behind it, it is a dash
["Imaginary part -Z'' (Ohm)", "Imaginary part (-Z'') / Ohm", "Imaginary Impedance -Z'' (Ohm)", "Imaginärteil -Z'' (Ohm)", "Partie imaginaire -Z'' (Ohm)", 'Sample A -Zimag (Ohm)'].forEach(h => {
  every('the sign of Zi: ' + h, put("Frequency (Hz)\tReal part Z' (Ohm)\t" + h, P3), s3());
  test('definition, the sign of Zi: ' + h, () => [false, true].forEach(negate_zi => { const d = R.custom(put("f (Hz)\tZ' (Ohm)\t" + h, P3), 'x.txt', Object.assign(def({ separator: 'tab' }), { negate_zi })); assert.equal(d.warnings.some(w => /^The column of Zi is headed .* but the definition reads it as Zi\. Check the sign\.$/.test(w)), !negate_zi); assert(!d.warnings.some(w => /reads it as -Zi/.test(w))); }));
});
['Z (-imag)', 'Z -imag', 'Imaginary part of -Z'].forEach(h => every('the sign of Zi: ' + h, put("Frequency (Hz)\tZ' (Ohm)\t" + h, P3), s3({ doubt: /^Only the column "Z' \(Ohm\)" names a unit/ })));
["Imaginary part - Z'' (Ohm)", "Imaginary part Z'' (Ohm)", "Z'' - Ohm", 'Z_im-Ohm'].forEach(h => every('no sign: ' + h, put("Frequency (Hz)\tZ' (Ohm)\t" + h, S3), s3()));
// a minus sign before the unit is told, however it is written; names that R and MATLAB have changed may have lost one
["Z'' / -Ω", 'Zimag, -Ohm', 'Zimag: -Ohm', 'Zi -Ohm', "Z'' in -Ohm", "Z''/-Ω", "Z'' (-Ω)", "Z'' ( -Ohm )"].forEach(h => every('a minus sign before the unit: ' + h, put("f / Hz\tZ' / Ω\t" + h, P3), { zi: of3(P3, 2), doubt: /^The unit "- ?(Ω|Ohm)" of the column ".*" is not one that Yappari JS can read, so it was not used\.$/ }));
['Phase (-°)', 'Phase / -°', 'Phase / -deg', 'Phase, -deg', 'Phase (-deg)', 'Phase/-°'].forEach(h => both2('a minus sign before the unit: ' + h, put('Frequency (Hz)\t|Z| (Ohm)\t' + h, [[1000, 10, 90], [100, 20, 0], [10, 30, 0]]), { zr: [0, 20, 30], zi: [10, 0, 0], doubt: /^The unit "- ?(°|deg)" of the column "Phase.*" is not one that Yappari JS can read, so it was not used\.$/ }));
[['Frequency..Hz.,Zreal..Ohm.,X.Zimag..Ohm.', ',', O], ['Frequency_Hz_\tZreal_Ohm_cm2_\tx_Zimag_Ohm_cm2_', '\t', A]].forEach(([h, s, unit]) => every('a sign that R or MATLAB may have changed', put(h, P3, s), { f: of3(P3, 0), zr: of3(P3, 1), zi: of3(P3, 2), unit, doubt: /^The heading "[Xx].Zimag.*" may have begun with a minus sign, which R writes as X\. and MATLAB as x_\. Check the sign of Zi: Data, Negate Zi changes it\.$/ }));
reads('write.table of R after BioLogic', '"freq.Hz" "Re.Z..Ohm" "X.Im.Z..Ohm"\n"1" 1000 10.5 1.5\n"2" 100 20.25 8.25\n"3" 10 31.4 14.6\n', { f: of3(P3, 0), zr: of3(P3, 1), zi: of3(P3, 2), doubt: [/taken for the number of the row/, /^The heading "X\.Im\.Z\.\.Ohm" may have begun with a minus sign/] });
// the name of f is unknown and the last column is empty in the first row: the headings count all the same
[["Frekvens (Hz);Z' (Ohm);-Z'' (Ohm);Kommentar", ';', 1], ["频率(Hz)\tZ'(kΩ)\t-Z''(kΩ)\t备注", '\t', 1e3]].forEach(([h, s, k]) => [undefined, three].forEach(read => reads('unknown name of f, an empty note', put(h, P3.map((r, i) => r.concat(i === 2 ? 'ok' : '')), s), s3({ zr: S3.map(r => r[1] * k), zi: S3.map(r => r[2] * k), doubt: /^Columns 1, 2 and 3 were read as f, Zr and Zi, but their headings are/ }), read)));
// an Ω that became an O, with the area behind a space, and a factor 10⁻³ that became 10-3
['(mO cm²)', '[mO cm²]', '(O cm2)', '(Ocm2)', '(O m)', '(O·m)', '(mO·cm²)', '/mO cm²', '(m? cm²)'].forEach(u => every('a lost Ω: ' + u, put("f (Hz)\tZ' " + u + "\tZ'' " + u, S3), s3({ doubt: /is not one that Yappari JS can read, so it was not used\.$/ })));
["Z'/10-3 Ohm", "Z' 10-3 Ohm", "Z' x10-3 (Ohm)", "Z'×10-3/Ω", "Z' (Ohm) x10-3", "Z' (10-3 Ohm)"].forEach(h => every('a factor 10-3: ' + h, put('f (Hz)\t' + h + '\t' + h.replace("Z'", "Z''"), S3), s3({ doubt: /so it was not used\.$|, which was not used\.$/ })));
["Z' (Ohm) 2024-10-3", "Z' (Ohm) 10-30 C"].forEach(h => reads('no factor: ' + h, put('f (Hz)\t' + h + '\t' + h.replace("Z'", "Z''"), S3), s3()));
reads('a factor beside rad/s', put('omega (10^3 rad/s)\tZr\tZi', S3), { f: [159.155, 15.9155], doubt: /^The unit "10\^3 rad\/s" of the column "omega \(10\^3 rad\/s\)" is not one that Yappari JS can read, so it was not used\.$/ });
['1/ω', '√ω', 'log ω'].forEach(h => test('no angular frequency: ' + h, () => assert.equal(U.table({ f: { head: h }, a: { head: 'Zr' }, b: { head: 'Zi' } }).kf, 1)));
// the columns of σ: a conductivity is none, a factor in any spelling, uncertainties
const s5 = (h, want, o) => both2('σ or not: ' + h, put('f (Hz)\tZr (Ohm)\tZi (Ohm)\t' + h.split(' | ').join('\t'), S3.map(r => r.concat(0.2, 0.6))), s3(Object.assign({ sr: want ? [0.2 / want, 0.2 / want] : null, si: want ? [0.6 / want] : undefined }, o)));
['sigma_re_S_m | sigma_im_S_m', 'sigma_real_S_cm | sigma_imag_S_cm', 'sigma_re_mS_cm | sigma_im_mS_cm', 'sigma_re_S/m | sigma_im_S/m', 'Re(sigma) | Im(sigma)', 'Zr_fit | Zi_fit', 'Zr sim | Zi sim', 'Zr_theo | Zi_theo'].forEach(h => s5(h, 0));
['sigma_real | sigma_imag', 'σ Re | σ Im'].forEach(h => s5(h, 1, { doubt: /^The columns ".*" and ".*" were read as the standard deviations of Zr and Zi\. If they hold a conductivity, rename them and read the file again\.$/ }));
both2('one column that may be a conductivity', put('f (Hz)\tZr (Ohm)\tZi (Ohm)\tsigma_real', S3.map(r => r.concat(0.2))), s3({ sr: [0.2], doubt: /^The column "sigma_real" was read as a standard deviation\. If it holds a conductivity, rename it and read the file again\.$/ }));
['2*sigma_@', '2·σ_@', '2 × σ(@)', '2 SD @', '@ (2 SD)', '@_2sd', '2 std @', '2 stdev @', 'σ @ ×2', 'sigma @ * 2', '2σ @', '2 σ @', '±2σ @', 'u_@_k2', 'U(@) (k=2)'].forEach(h => s5(h.replace('@', 'Zr') + ' | ' + h.replace('@', 'Zi'), 2));
s5('3-sigma Zr | 3-sigma Zi', 3); ['σ Zr | σ Zi', 'Zr2 SD | Zi2 SD', '1 SD Zr | 1 SD Zi', 'u_Zr | u_Zi', 'u(Zr) | u(Zi)', 'u(Zr) (Ohm) | u(Zi) (Ohm)', 'stddev_re_ohm | stddev_im_ohm'].forEach(h => s5(h, 1));
['U(Zr) | U(Zi)', 'U_Zr | U_Zi', 'U95_Zr | U95_Zi'].forEach(h => s5(h, 0, { doubt: /^The columns "U.*Zr\)?" and "U.*Zi\)?" were not used: they seem to hold expanded uncertainties, and their headings do not give the coverage factor\. Write it there, as in U\(Zr\) \(k=2\), and read the file again\.$/ }));
both2('one expanded uncertainty', put('f (Hz)\tZr (Ohm)\tZi (Ohm)\tU(Zr)', S3.map(r => r.concat(0.2))), s3({ sr: null, doubt: /^The column "U\(Zr\)" was not used: it seems to hold an expanded uncertainty, and its heading does not give the coverage factor\. Write it there, as in U\(Zr\) \(k=2\), and read the file again\.$/ }));
// calculated values are read only when the file has no others
['Zr_fit | Zi_fit', 'Zr (fit) | Zi (fit)', "Z'_fit | Z''_fit", 'Zr_sim (Ohm) | Zi_sim (Ohm)', 'Fitted Zr | Fitted Zi', 'Zr_theo | Zi_theo', 'Zr simulated | Zi simulated', "Z' KK (Ohm) | Z'' KK (Ohm)"].forEach(h => {
  const two = h.replace(' | ', '\t');
  both2('calculated values alone: ' + h, put('f (Hz)\t' + two, S3), s3({ doubt: /^The file holds no measured values of Zr and Zi, so the values of the model were read as data\.$/ }));
  both2('calculated values first: ' + h, put('f (Hz)\t' + two + '\tZr\tZi', S3.map(r => [r[0], 7, -7, r[1], r[2]])), s3());
});
// headings of E and I are no impedance for Auto and ZView; a definition says which columns hold f, Zr and Zi, and the headings may contradict it
[['f (Hz)\tE\tI', undefined], ['f (Hz)\tE\tI', zentry], ['f (Hz)\tI (A)\tU (V)', undefined]].forEach(([h, read]) => reads('E and I are no Zr and Zi: ' + h, put(h, S3), { error: /no f, Zr and Zi \(or \|Z\| and phase\) were found among them|and Yappari JS reads impedances/ }, read));
['f (Hz)\tZi\tZr', 'f (Hz)\t|Z|\tphase', "f (Hz)\tY'\tY''", 'f (Hz)\tE\tI', 'log f\tZr\tZi', '1/f\tZr\tZi'].forEach(h => reads('definition against the names: ' + h.replace(/\t/g, ' '), put(h, S3), s3({ doubt: /^Columns 1, 2 and 3 were read as f, Zr and Zi, as the definition says, but their headings are ".*", ".*" and ".*"\. Check the numbers of the columns in the definition\.$/ }), by({})));
reads('definition of |Z| and phase against the names', put('f (Hz)\tZr\tZi', S3), { doubt: /^Columns 1, 2 and 3 were read as f, \|Z\| and the phase, as the definition says, but their headings are "f \(Hz\)", "Zr" and "Zi"\. Check the numbers of the columns in the definition\.$/ }, by({ representation: 'polar', phase_unit: 'deg' }));
['f (Hz)\tZr (Ohm)\tZi (Ohm)', 'a\tb\tc', 'X (Hz)\tY (Ohm)\tZ (Ohm)', 'Frekvens\tDel 1\tDel 2', 'Frequency\tReal\tImaginary'].forEach(h => test('definition, nothing against the names: ' + h.replace(/\t/g, ' '), () => assert.deepEqual(by({})(put(h, S3)).warnings, ['Skipped 1 invalid row(s); first line numbers: 1.'])));
// a remark in a sweep that goes on in the same steps does not end it, also without headings; a row that stands alone is no dataset
const down = [[1000, 10.5, -1.5], [100, 20.25, -8.25], [10, 31.4, -14.6], [1, 40, -20]];
[undefined, three].forEach(read => reads('a remark in a sweep without headings', put('', down.slice(0, 2)).slice(1) + 'range changed\n' + put('', down.slice(2)).slice(1), { f: of3(down, 0), zr: of3(down, 1), doubt: null }, read));
reads('a new sweep behind a remark, without headings', put('', S3).slice(1) + 'sweep 2\n' + put('', S3).slice(1), s3({ sets: 2 }));
reads('one row alone', '1000 10 -5\nremark\n' + put('', S3, ' ').slice(1), s3({ doubt: /^A row of numbers that stands alone between lines of text was left out: a dataset needs two points or more\.$/ }));
reads('two rows alone', '1000 10 -5\nremark\n1000 11 -5\nremark\n' + put('', S3, ' ').slice(1), s3({ doubt: /^Rows of numbers that stand alone between lines of text were left out, 2 in all: a dataset needs two points or more\.$/ }));
// more spellings, and what is told
[['kOmega', O, 1e3], ['Omega·cm²', A, 1], ['Ohm qcm', A, 1], ['Ohm qm', A, 1e4], ['ohm cm carré', A, 1], ['ohm cm quadrato', A, 1], ['Ohm cmsq', A, 1], ['mili-ohm', O, 1e-3], ['m-Hz', 'f', 1e-3], ['Ohm · µm²', A, 1e-8], ['Ohm dm2', A, 100], ['Ohm in2', null], ['Ohm nm', L, 1e-7]].forEach(([text, want, k]) => test('the unit ' + JSON.stringify(text), () => {
  const u = U.parse(text); if (want == null) { assert.equal(u, null); return; } assert(u, 'not read'); assert.equal(u.unit || u.q, want); assert(Math.abs(u.k / k - 1) < 1e-9, 'factor ' + u.k);
}));
['Zr/Omega', 'Zr (Omega)'].forEach(h => every('Omega for Ω: ' + h, put('f (Hz)\t' + h + '\t' + h.replace('Zr', 'Zi'), S3), s3({ given: { f: 'Hz', z: O, phase: '' } })));
['Zr (m-ohm)', 'Zr/m-ohm', 'Zr m-ohm', 'Zr, m-ohm', 'Zr/Ohm (per cm2)', 'Zr (Ohm) (per cm2)', 'Zr (Ohm) (in2)', 'Zr/Ohm (x1000)', 'Zr (Ohm) (x1000)'].forEach(h => every('told, not used: ' + h, put('f (Hz)\t' + h + '\t' + h.replace('Zr', 'Zi'), S3), s3({ doubt: /, so it was not used\.$|, which was not used\.$/ })));

// files that hold no spectrum, or are not text
[['PK\u0003\u0004xx', /this is an Excel workbook or another packed file, not a text file\. In Excel, save the sheet as CSV UTF-8 or as Unicode text, and read that file\./], ['\u00d0\u00cf\u0011\u00e0', /Excel workbook/],
 ['{ "format": "yappari-js-settings", "x": 1 }', /this file holds settings\. Load it with Load settings, in the Settings tab\./], ['{ "a": 1, "format": "yappari-js-project" }', /this file is a project\. Open it with File, Open project\./]].forEach(([t, rx]) => every('a file without a spectrum', t, { error: rx }));

// files of many rows, and text without rows, take a short time
test('time to read long files', () => {
  const n = 100000, num = s => Array.from({ length: n }, (_, i) => [1e6 / (i + 1), 10 + i, -5 - i].map(v => v.toExponential(6)).join(s)).join('\n'), h = 'f (Hz),Zr (Ohm),Zi (Ohm)\n';
  [['rows', h + num(',')], ['rows in quotes', h + num('","').replace(/^|$/gm, '"')], ['rows that start with a text', 'n,' + h + num(',').replace(/^/gm, 'R 100 ohm,')], ['no headings', num('\t')], ['one long line', 'word 12.5 Hz '.repeat(300000)], ['one line of quotes', '"'.repeat(1e6)],
   ['a quote that is not closed', '"abc\n' + num(',')]].forEach(([what, t]) => {
    const t0 = process.hrtime.bigint(); let d = null;
    try { d = R.autoRead(t, 'x.txt', []); } catch (e) { assert(/^(one|word)/.test(what), what + ': ' + e.message); }
    const ms = Number(process.hrtime.bigint() - t0) / 1e6;
    if (d) assert.equal(d[0].f.length, n, what);
    assert(ms < 4000, what + ' took ' + Math.round(ms) + ' ms');
  });
});

// ---------------------------------------------------------------- 4. files written by Yappari JS name the unit of Z, Ohm, and are read back with it
const S = Y.state;
S.setModel(Y.circuit.parse('R(RC)'), { quiet: true });
// a dataset of the program; factor: the correction factor that its values have
function made(factor) {
  return S.makeDataset({ name: 'a b', f: [1000, 100, 10], zr: [10, 20, 30], zi: [-5, -8, -3], read: factor ? { unit: O, k: [factor, factor], hand: false, factor } : null, mask: [0, 1, 0], sr: [1, 2, 3], si: [4, 5, 6] });
}
// a file of Save data whose headings were changed to another unit
const inUnit = (text, unit) => text.replace(/\/Ohm\b/g, '/' + unit);
const calcOf = ds => ({ re: ds.zr.map(v => v + 1), im: ds.zi.map(v => v - 1) }), reader8 = { format_version: 3, reader: 'yappariJS', data_source: 'measured' };
const yjs = [t => R.autoRead(t, 'x.txt', []), table, three, t => R.custom(t, 'x.txt', reader8)];
[null, 3].forEach(factor => ['tab', 'comma', 'semicolon', 'space'].forEach(sep => ['.', ','].forEach(dec => {
  if (sep === 'comma' && dec === ',') return;
  test('Save data read back: ' + (factor ? 'factor ' + factor : 'as read') + ', ' + sep + ', decimal ' + dec, () => {
    const text = W.dataText([made(factor), made()], { sep: sep, dec: dec, calc: true }, calcOf);
    assert.match(text, /^freq\/Hz.Zr\/Ohm.Zi\/Ohm.sigma_Zr\/Ohm.sigma_Zi\/Ohm.Zr_calc\/Ohm.Zi_calc\/Ohm.masked$/m); assert.equal(text.includes('#normalization factor k=3.00000000E+0\n'), !!factor);
    yjs.forEach((read, k) => {
      const d = read(text);
      assert.deepEqual(d.warnings, [], 'reader ' + k); assert.equal(d.length, 2);
      assert.equal(d[0].unit, O); assert.equal(d[1].unit, O); assert.equal(d[0].name, 'a b');
      assert.deepEqual([d[0].factor, d[1].factor], [factor || undefined, undefined]);
      ['f', 'zr', 'zi', 'sr', 'si', 'mask'].forEach(x => assert.deepEqual(Array.from(d[0][x]), Array.from(made()[x]), x + ', reader ' + k));
      assert.deepEqual(S.makeDataset(d[0]).read, factor ? { unit: O, k: [3, 3], hand: false, factor: 3 } : { unit: O, k: [1, 1], hand: false });
    });
    const m = R.custom(text, 'x.txt', { format_version: 3, reader: 'yappariJS', data_source: 'model' });
    assert.equal(m[0].unit, O); assert(near(m[0].zr[0], 11)); assert(!m[0].sr);
  });
})));
test('Save data with the model alone', () => {
  const d = R.autoRead(W.dataText([made(3)], { sep: 'tab', dec: '.', exp: false, calc: true }, calcOf), 'x.txt', []);
  assert.deepEqual([d[0].unit, d[0].factor], [O, 3]); assert(near(d[0].zr[0], 11));
  assert.deepEqual(Array.from(d.warnings), ['The file holds no measured values of Zr and Zi, so the values of the model were read as data.']);
});
test('a Save data file whose headings do not give Z in Ohm is refused by the reader of these files; Table with column headers reads it', () => {
  const now = W.dataText([made()], { sep: 'tab', dec: '.' }), old = '#dataset plain\nfreq/Hz\tZr\tZi\n' + tab(rows), both = now + '\n' + old, by = { format_version: 3, reader: 'yappariJS', data_source: 'auto' };
  [[old, 'plain'], [both, 'plain'], [inUnit(now, 'Ohm.cm2'), 'a b'], [inUnit(now, 'kOhm'), 'a b']].forEach(([text, name]) => assert.throws(() => R.custom(text, 'x.txt', by), new RegExp('x: the headings of the dataset ' + name + ' do not give Z in Ohm \\(Zr/Ohm\\)\\. Read the file with Table with column headers\\.')));
  assert.throws(() => R.autoRead(both, 'x.txt', []), /do not give Z in Ohm/); assert.deepEqual(Array.from(table(both), d => d.unit), [O, O]);
  const [d] = table(inUnit(now, 'Ohm.cm2')); assert.equal(d.unit, A); assert.throws(() => S.makeDataset(d), /^Error: Z of a b is in Ω·cm² and was not converted to Ω$/); assert.equal(S.makeDataset(S.toOhm(d, { A: 2 })).zr[0], 5);
});
// a line of the correction factor that cannot be read, or that belongs to no unit, is told and not used
const saved = (norm, h) => '#dataset a\n' + norm + '\nfreq/Hz\tZr' + h + '\tZi' + h + '\n' + tab(rows);
['area A/cm2=2', 'factor', 'factor k=0', 'factor k=-1', 'factor k=2 A=3', 'something else', ''].forEach(n =>
  reads('a correction factor that cannot be read', saved('#normalization ' + n, '/Ohm'), plain({ doubt: /^The line "#normalization.*" of the dataset a was not used: it cannot be read\.$/ })));
// headings without a unit: an ordinary table, so Z counts as Ω, and the line of the factor is told
reads('Save data without units', saved('#normalization factor k=2', ''), plain({ format: /table with column headers/, given: { f: 'Hz', z: '', phase: '' }, doubt: /^The line "#normalization factor k=2" of the dataset a was not used: the headings name no unit of Z\. Z was read as Ω\. If it is in another unit, set the unit in Data, Correct unit of Z\.$/ }));
reads('a long line is quoted whole', saved('#normalization factor k=2.00000000E+0 A=2.00000000E+0 unit=Ohm.cm2', ''), plain({ doubt: /E\+0 unit=Ohm\.cm2" of the dataset a was not used/ }));
reads('Save data without units, no factor', '#dataset a\nfreq/Hz\tZr\tZi\n' + tab(rows), plain({ doubt: null, given: { f: 'Hz', z: '', phase: '' } }));
// a table that stands above the first #dataset line: read when its headings name f, Zr and Zi, else left out with a message
const above = top => top + '\n' + saved('', '/Ohm');
test('numbers above the first #dataset line', () => {
  const none = R.autoRead(above('a\tb\tc\n' + tab(rows)), 'x.txt', []); none.warnings.forEach(m => said.add(m));
  assert.deepEqual(none.map(d => [d.name, d.unit]), [['a', O]]);
  assert.deepEqual(Array.from(none.warnings), ['The numbers above the first line "#dataset" were left out: no headings above them name f, Zr and Zi.']);
  const own = R.autoRead(above('f/Hz\tZr/kOhm\tZi/kOhm\n' + tab(rows)), 'x.txt', []);
  assert.deepEqual(own.map(d => [d.name, d.unit]), [['x_0', O], ['a', O]]); assert(near(own[0].zr[0], 1000 * own[1].zr[0]));
});

// Save parameters: the unit of every parameter
const P = list => W.paramsText(list, S.names(), { cdc: S.S.model.cdc, method: 'TRDL', weight: 'mod2', dec: '.', units: Object.fromEntries(S.names().map(n => [n, S.baseUnit(n)])) }).split('\n');
const tableOf = text => text.slice(text.findIndex(l => /^Dataset\t/.test(l)));            // without the lines above the headings
test('Save parameters names the units', () => {
  const all = P([made(), made()]), text = tableOf(all);
  assert.deepEqual(text[0].split('\t'), ['Dataset', 'misfit_rms', 'R^2', 'chi2_w', 'chi2_red', 'R1/Ohm', 'SE%_R1', 'R2/Ohm', 'SE%_R2', 'C1/F', 'SE%_C1', 'note']); assert.equal(text.length, 4); assert.equal(text[1].split('\t').length, 12); assert(all.slice(1, -4).every(l => /^# /.test(l) && !/\t/.test(l)), 'the lines above the table begin with #');
  const say = (...weights) => { const l = weights.map(weight => Object.assign(made(), { stats: { ok: true, chi2w: 1, chi2red: 1, r2: 1, se: {}, bound: {}, weight } })); return P(l).find(x => /^# chi2_w/.test(x)).replace(/.*freedom\. /, ''); };
  assert.equal(say('mod2'), 'With this weight they are without a unit.'); assert.equal(say('sigma', 'mod2'), 'With this weight they are without a unit.'); assert.equal(say('mod', 'mod'), 'With this weight they are in Ohm.'); assert.equal(say(), 'No dataset has a fit result.');
  assert.equal(say('unit', 'mod2'), 'They are in Ohm^2 for the fits with the weight 1, without a unit for the fits with the weight 1/|Z|^2 or 1/sigma^2.');
  // the values include a correction factor: a column says so, when a dataset has one
  const col = tableOf(P([made(), made(3)])).slice(0, 3).map(l => l.split('\t')); assert.deepEqual([col.map(c => c[1]), col[0].slice(0, 4), col.map(c => c.length)], [['correction_factor', '1.00000000E+0', '3.00000000E+0'], ['Dataset', 'correction_factor', 'misfit_rms', 'R^2'], [13, 13, 13]]);
  S.setModel(Y.circuit.parse('RWQ'), { quiet: true }); assert.deepEqual(tableOf(P([]))[0].split('\t').slice(5).filter(h => !/^SE/.test(h)), ['R1/Ohm', 'W1/Ohm.s^-0.5', 'Q1/F.s^(n-1)', 'Q1_n', 'note']); S.setModel(Y.circuit.parse('R(RC)'), { quiet: true });
});
// The formulas to convert to Ω·cm² and Ω·cm, in Save parameters and the report, give what the program itself gets when Z is multiplied by A or by A / L
test('the conversions to Ohm.cm^2 and Ohm.cm are those of the program', () => {
  const kinds = Y.elementKinds.join(''), A = 0.37, L = 0.12; S.setModel(Y.circuit.parse(kinds), { quiet: true });
  const value = (how, v) => Function('v', 'A', 'L', 'return ' + how.replace(/value/, 'v').replace(/×/g, '*').replace(/\^/g, '**'))(v, A, L);
  for (const weight of ['mod', 'unit', 'mod2', 'sigma']) for (const [key, k] of [['area', A], ['bulk', A / L]]) {
    const d = S.makeDataset({ name: 'c', f: [100, 10, 1], zr: [10, 20, 30], zi: [-5, -8, -3] }); d.stats = { ok: true, chi2w: 3, chi2red: 2, r2: 1, se: {}, bound: {}, weight };
    const c = S.conversions(S.names(), [d]), p = { ...d.p }, z = Array.from(d.zr), unit = n => (c.rows.find(r => r.names.includes(n)) || {})[key]; S.correctReadUnit(d, null, { factor: k });
    S.names().forEach(n => { const u = unit(n); assert.equal(!u, c.same.includes(n), n); assert(near(u ? value(u.how, p[n]) : p[n], d.p[n]), [n, key, u && u.how, p[n], d.p[n]].join(' ')); });
    assert(near(value(unit('Zr').how, z[1]), d.zr[1])); const x = unit('χ²'); assert.equal(!x, c.same.includes('χ²')); assert(near(x ? value(x.how, 3) : 3, d.stats.chi2w), weight + ' ' + key);
  }
  S.setModel(Y.circuit.parse('LR(RQ)C'), { quiet: true }); const lines = P([made()]).filter(l => /^#   /.test(l));
  assert.deepEqual(lines, ['#   Zr, Zi, |Z|, sigma, R1, R2:  value * A  in Ohm.cm^2,  or  value * A / L  in Ohm.cm', '#   L1:  value * A  in H.cm^2,  or  value * A / L  in H.cm', '#   Q1:  value / A  in F.s^(n-1).cm^-2,  or  value * L / A  in F.s^(n-1).cm^-1',
    '#   C1:  value / A  in F.cm^-2,  or  value * L / A  in F.cm^-1', '#   no change:  f, phase, Q1_n, misfit_rms, R^2', '#   absolute error = value * SE% / 100, with the converted value']);
  S.setModel(Y.circuit.parse('R(RC)'), { quiet: true });
});
[W.paramsText([made()], S.names(), { cdc: 'R1', method: 'TRDL', weight: 'mod2', dec: '.', units: {} })].forEach(t => [undefined, three, table].forEach(read =>
  reads('Save parameters is no spectrum', t, { error: /this file was written by Save parameters\. It holds parameter values, not a spectrum\./ }, read)));

// Save DRT: every table names its units; the spectrum it holds is read back
test('Save DRT names the units and is read back', () => {
  const r = { tau: [1e-3, 1e-2], g: [1, 2], f: [1000, 100, 10], zrExp: [10, 20, 30], ziExp: [-5, -8, -3], zr: [11, 21, 31], zi: [-6, -9, -4], method: 'tikhonov', lambda: 0.01, rinf: 1, rpol: 2, err: 0.01, peaks: [{ f: 10, tau: 0.0159, R: 2, C: 0.00796, share: 1 }] };
  // the λ of each dataset: with Auto they differ; with Gold, the iterations
  const t = W.drtText([{ name: 'a', r }, { name: 'b', r: { ...r, lambda: 0.25 } }], 'tab', 'Tikhonov', '.');
  assert.match(t, /\na\t1\.0*E-2\t.*\nb\t2\.50*E-1\t/); assert.match(W.drtText([{ name: 'a', r: { ...r, method: 'gold', iterations: 700 } }], 'tab', 'Gold', '.'), /\nDataset\titerations\tRinf.*\na\t700\t/);
  assert(t.includes('\nDataset\tlambda\tRinf/Ohm\tRpol/Ohm\tmisfit_rms\tpeaks\tf1/Hz\tR1/Ohm\tC1/F\n'), t.slice(0, 500));
  assert(t.includes('\nfreq/Hz\tZr/Ohm\tZi/Ohm\tdrt_Zr/Ohm\tdrt_Zi/Ohm\n')); assert(t.includes('\nf/Hz\ttau/s\tR/Ohm\tC/F\tshare_of_Rpol\n')); assert.match(t, /; g\(tau\) has no unit, its area over ln tau is 1, and Rpol x g is the distribution in Ohm;/);
  const d = R.autoRead(t, 'x.txt', []);
  assert.deepEqual(d.map(x => [x.name, x.unit]), [['a', O], ['b', O]]); assert.deepEqual(d.warnings, []); assert.deepEqual(Array.from(d[0].zr), r.zrExp); assert.deepEqual(Array.from(d[0].zi), r.ziExp);
  // with the separator Space every heading and every value is one token, also for a name with blanks
  const spaced = W.drtText([{ name: 'my cell 0', r }], 'space', 'Tikhonov', '.').split('\n'), at = spaced.indexOf('#summary');
  assert.deepEqual(spaced[at + 1].split(' ').slice(0, 3), ['Dataset', 'lambda', 'Rinf/Ohm']); assert.deepEqual(spaced[at + 2].split(' ').slice(0, 3), ['my_cell_0', '1.00000000E-2', '1.00000000E+0']);
  assert.equal(spaced[at + 1].split(' ').length, spaced[at + 2].split(' ').length); assert(spaced.includes('#drt my cell 0'));
});

test('names of datasets in the files written: a separator, a quote, the mark of another format, the end of a line', () => {
  const names = ['25 °C, dry', 'A; B', 'cell A,', 'run 1;', '<Segment1>', 'a <segment> b', 'EC-Lab ASCII FILE', '"quoted"', 'chunk;fieldname'], f = [1000, 100, 1000], every = { a: t => R.autoRead(t, 'x.txt', []), 3: t => R.threeColumns(t, 'x.txt', 'auto'), h: t => R.headerTable(t, 'x.txt'), z: t => R.zview(t, 'x.txt') };
  reset(names.map(name => ({ name, f, zr: [10, 20, 30], zi: [-5, -8, -3] })));
  ['tab', 'comma', 'semicolon', 'space'].forEach(sep => Object.keys(every).forEach(k => names.forEach((name, i) => {
    const d = every[k](W.dataText([S.S.datasets[i]], { sep })); assert.deepEqual([d.length, d[0].name, d[0].f.length, d.warnings], [1, name, 3, []], sep + ' ' + k + ' ' + name); })));
  assert.equal(S.makeDataset({ name: 'a\u2028b\u0085c\td', f: [1], zr: [1], zi: [1] }).name, 'a b c d');
  // the summary of Save DRT has as many fields as headings, also with these names
  const g = Y.dataops.logspace(1, 1e5, 31), spectrum = { f: g, zr: g.map(x => 1 + 2 / (1 + (x / 80) ** 2)), zi: g.map(x => -2 * (x / 80) / (1 + (x / 80) ** 2)), mask: new Uint8Array(31) }, r = Y.drt.compute(spectrum, { method: 'tikhonov', source: 'both', lambda: 1e-3 });
  const fields = (line, ch) => { const out = ['']; let q = false; for (const c of line) { if (c === '"') q = !q; else if (c === ch && !q) out.push(''); else out[out.length - 1] += c; } return out; };
  [['tab', '\t'], ['comma', ','], ['semicolon', ';'], ['space', ' ']].forEach(([sep, ch]) => names.forEach(name => {
    const L = W.drtText([{ name, r }], sep, 'x').split('\n'), at = L.indexOf('#summary'), [head, row] = [L[at + 1], L[at + 2]].map(l => fields(l, ch));
    assert.equal(row.length, head.length, sep + ' ' + name + ': ' + L[at + 2]); if (name === '25 °C, dry') assert.equal(row[0], sep === 'space' ? '25_°C,_dry' : name);
  }));
  const rowOf = W.paramsText([Object.assign(S.S.datasets[7], { stats: null })], ['R1'], { cdc: 'R', method: 'x', weight: 'x', units: { R1: 'Ω' } }).trim().split('\n').pop(); assert(rowOf.startsWith('"""quoted"""\t\t'), rowOf);
});

// ---------------------------------------------------------------- 5. projects hold the units and everything else that is needed to go on
function reset(ds) { S.clearAll(); S.setModel(Y.circuit.parse('R(RC)'), { limits: {}, shared: {}, quiet: true }); S.addDatasets(ds || []); return S.S.datasets; }
const save = more => JSON.parse(W.projectJSON(S.S, more));
const src = o => Object.assign({ name: 'a', f: [1000, 100, 10], zr: [10, 20, 30], zi: [-5, -8, -3] }, o);
// what the program reads from a file, as a raw dataset: the unit named, its factor, and Z in Ω·cm² or Ω·cm converted with geo
const from = (z, k, geo, o) => S.toOhm(src(Object.assign({ given: { f: 'Hz', z, phase: '' }, scale: [k, k], unit: (U.parse(z) || { unit: O }).unit }, o)), geo);
test('a project comes back whole', () => {
  reset([from('mΩ·cm²', 1e-3, { A: 2 }, { name: 'first', mask: [0, 1, 0], sr: [1, NaN, 3], si: [4, 5, 6], notes: [100] }), src({ name: 'second' }), src({ name: 'third', given: { f: '', z: '', phase: '' }, factor: 3 }), from('Ω·cm', 1, { A: 2, L: 0.1 }, { name: 'fourth' })]);
  const [a, b, c] = S.S.datasets;
  S.setModel(Y.circuit.parse('R(RC)W'), { quiet: true }); a.p.W1 = 77; S.setModel(Y.circuit.parse('R(RC)'), { quiet: true });
  S.setParam('R1', 0.1 + 0.2, [a]); S.setFit('C1', false, [b]); S.setShared('R2', false); S.setSetting('weight', 'mod');
  S.selectIds([b.id, c.id]); S.setFocus(c.id); S.setLimit('R1', 'min', 0.5); S.S.simCount = 4;
  a.stats = b.stats = { ok: true, global: true, globalIds: [a.id, b.id], chi2w: 1, chi2red: 0.1, r2: NaN, se: { R1: 0.2 }, bound: { C1: true }, weight: 'mod', method: 'TRDL', msg: 'x' };
  const doc = save({ fitMode: 'global', log: [{ t: '2026-12-26T10:00:00.000Z', kind: 'warn', msg: 'hello' }] });
  assert.equal(doc.version, 4); assert.deepEqual([doc.units.f, doc.units.Z], ['Hz', 'Ohm']); assert.deepEqual(doc.units.parameters, { R1: 'Ohm', R2: 'Ohm', C1: 'F', W1: 'Ohm.s^-0.5' });      // W1, of a removed element, too: the first dataset keeps its value
  assert.deepEqual(doc.datasets.map(d => d.read), [{ unit: 'mOhm.cm2', k: [5e-4, 5e-4], hand: false, A: 2 }, null, { unit: '', k: [3, 3], hand: false, factor: 3 }, { unit: 'Ohm.cm', k: [0.05, 0.05], hand: false, A: 2, L: 0.1 }]);
  assert(doc.datasets.every(d => !('unit' in d) && !('factor' in d))); assert.deepEqual(doc.model.limits, { R1: { min: 0.5, max: 1e10 }, R2: { min: 1e-7, max: 1e10 }, C1: { min: 1e-14, max: 1e5 } });
  const before = S.S.datasets.map(d => ({ ...d })), notes = S.S.datasets.map(S.unitNote);
  reset(); S.setSetting('weight', 'unit');
  const pj = S.prepareProject(doc); S.commitProject(pj);
  assert.deepEqual(pj.log, [{ t: '2026-12-26T10:00:00.000Z', kind: 'warn', msg: 'hello' }]); assert.equal(pj.fitMode, 'global'); assert.equal(pj.left, '');
  S.S.datasets.forEach((d, i) => {
    ['name', 'look'].forEach(k => assert.equal(d[k], before[i][k], k));
    ['f', 'zr', 'zi', 'mask'].forEach(k => assert.deepEqual(all(d[k]), all(before[i][k]), k)); ['read', 'p', 'fit', 'notes'].forEach(k => assert.deepEqual(d[k], before[i][k], k));
  });
  const [x, y, z] = S.S.datasets;
  assert.deepEqual(all(x.sr), all(before[0].sr)); assert.equal(x.p.R1, 0.1 + 0.2); assert.equal(x.mem.W1[0], 77); assert.equal(y.fit.C1, false);
  assert.deepEqual(x.stats.globalIds, [x.id, y.id]); assert.equal(x.stats.se.R1, 0.2); assert(Number.isNaN(x.stats.r2)); assert.equal(z.stats, null);
  assert.deepEqual(S.selected().map(d => d.name), ['second', 'third']); assert.equal(S.first().name, 'third'); assert.equal(S.S.simCount, 4);
  assert.deepEqual(S.S.model.limits.R1, { min: 0.5, max: 1e10 }); assert.equal(S.S.model.shared.R2, false); assert.equal(S.S.settings.weight, 'mod');
  assert.deepEqual(S.S.datasets.map(S.unitNote), notes);
  assert.deepEqual(notes, ['Z in Ω; converted from mΩ·cm² with A = 2 cm²', 'Z in Ω', 'Z in Ω; the file names no usable unit, so the values were read as Ω; multiplied by the correction factor 3', 'Z in Ω; converted from Ω·cm with A = 2 cm² and L = 0.1 cm']);
});
test('a project without a part that Save project always writes is refused, with the name of the part: no start value stands in for it', () => {
  reset([src({ name: 'first' }), src({ name: 'second' })]);
  const without = fn => { const d = save(); fn(d); return () => S.prepareProject(d); };
  ['settings', 'elements', 'model', 'datasets'].forEach(k => assert.throws(without(d => { delete d[k]; }), new RegExp('^Error: invalid project: the part "' + k + '" is missing$')));
  ['cdc', 'limits', 'shared'].forEach(k => assert.throws(without(d => { delete d.model[k]; }), new RegExp('^Error: invalid project: model: the part "' + k + '" is missing$')));
  ['name', 'read', 'sr', 'si', 'p', 'fit', 'stats'].forEach(k => assert.throws(without(d => { delete d.datasets[1][k]; }), new RegExp('^Error: invalid project: dataset 2: the part "' + k + '" is missing$')));
  assert.throws(without(d => { delete d.datasets[1].mask; }), /^Error: invalid project: dataset 2: mask is missing$/);
  assert.throws(without(d => { delete d.datasets[0].p.R2; }), /^Error: invalid project: dataset 1: the value of R2 is missing$/); assert.throws(without(d => { delete d.datasets[0].fit.C1; }), /^Error: invalid project: dataset 1: the fit flag of C1 is missing$/);
  assert.throws(without(d => { delete d.model.limits.R1; }), /^Error: invalid project: the limits of R1 are missing$/);
  [d => { delete d.model.shared.R1; }, d => { d.model.shared.R1 = 'yes'; }].forEach(fn => assert.throws(without(fn), /^Error: invalid project: the shared flag of R1 is missing or not true or false$/));
  // what only helps to go on where one stopped may be missing
  assert.doesNotThrow(without(d => { ['fitMode', 'selected', 'shown', 'simulated', 'globalFits', 'log', 'program', 'saved'].forEach(k => { delete d[k]; }); d.datasets.forEach(r => { delete r.notes; delete r.mem; delete r.look; }); }));
  // no circuit, no datasets: a project all the same
  S.clearAll(); S.setModel(null, { quiet: true }); const pj = S.prepareProject(save()); assert.deepEqual([pj.raws.length, pj.tree, pj.left], [0, null, '']);
});
test('a project of another version is refused, with what to do instead', () => {
  reset([src()]); const other = v => { const d = save(); if (v === undefined) delete d.version; else d.version = v; return () => S.prepareProject(d); };
  const say = what => new RegExp('^Error: ' + what + ', and this program reads version 4 only\\. Open it in the version of the program that saved it\\. To go on here, save its data there \\(Save data, in the menu File or Data\\) and read that file\\. If its headings give Z in Ohm\\.cm2 or Ohm\\.cm, read it with File, Table with column headers, which asks for the electrode area$');
  [1, 2, 3, 5, '4'].forEach(v => assert.throws(other(v), say('it has the project version ' + v))); [undefined, null].forEach(v => assert.throws(other(v), say('it names no project version')));
});
test('settings that cannot be used are named, those of a project and those of a settings file', () => {
  reset([src()]); const doc = save(); assert.equal(S.prepareProject(doc).left, '');
  doc.settings.maxIter = 'many'; doc.settings.oldSwitch = true; doc.elements = { R: [{ def: 5, min: 1e9, max: 1e10 }], C: [{ def: 1e-6 }], X: [{ def: 1 }], L: 'x' };
  const pj = S.prepareProject(doc); assert.equal(pj.left, 'maxIter, oldSwitch, start values of R, start values of X, start values of L'); assert.equal(pj.settings.maxIter, S.defaults().maxIter); assert.deepEqual(pj.elements.C, [{ def: 1e-6 }]);
  doc.settings = S.defaults(); doc.elements = { Q: [null, { def: 0.9 }], R: [null] }; assert.equal(S.prepareProject(doc).left, '', 'null: a parameter that was not changed');
  doc.elements.Q[0] = 7; assert.equal(S.prepareProject(doc).left, 'start values of Q');
  const file = () => JSON.parse(W.settingsJSON(Object.assign({}, S.S.settings, { maxIter: 321, simStart: 5 }), { Q: [{ def: 2e-6 }, { def: 0.9, fit: false }] }));
  const got = S.prepareSettings(file()); assert.deepEqual([got.left, got.settings.maxIter, got.settings.simStart, got.elements.Q[1].fit], ['', 321, 5, false]);
  const odd = file(); Object.keys(odd.settings).forEach(k => { odd.settings['x' + k] = 1; }); assert.match(S.prepareSettings(odd).left, /^(x\w+, ){7}x\w+ and \d+ more$/);
  const no = (fn, rx) => { const d = file(); fn(d); assert.throws(() => S.prepareSettings(d), rx); };
  const say = what => new RegExp('^Error: ' + what + ', and this program reads version 3 only\\. Load it in the version of the program that saved it to see its values, enter them here in Settings, and save the settings again$');
  [1, 2, 4, '3'].forEach(v => no(d => { d.version = v; }, say('it has the settings version ' + v))); no(d => { delete d.version; }, say('it names no settings version')); no(d => { d.units.f = 'kHz'; }, /^Error: the unit of the frequencies \(units\.f\) is not Hz$/);
  no(d => { delete d.settings; }, /^Error: the part "settings" is missing/); no(d => { delete d.elements; }, /^Error: the part "elements" is missing, so the file is incomplete or damaged\. Save the settings again$/); no(d => { d.format = 'x'; }, /^Error: this is not a file written by Save settings$/);
  assert.throws(() => S.prepareSettings(save()), /^Error: this is a project, not a file of settings\. Open it with File, Open project$/); [null, 5, []].forEach(x => assert.throws(() => S.prepareSettings(x), /not a file written by Save settings/));
  no(d => { delete d.units; }, /^Error: the unit of the frequencies \(units\.f\) is not Hz$/);
});
test('the lines of the Log come back whole from a project', () => {
  reset([src()]); const files = Array.from({ length: 120 }, (_, k) => 'cell_A_temperature_' + (600 + k) + 'C_bias_0.0V.txt').join(', '), at = '2026-12-26T10:00:00.000Z';
  const back = S.prepareProject(save({ log: [{ t: at, kind: 'warn', msg: files }, { t: at, kind: 'warn', msg: 'x'.repeat(100001) }] })).log; assert.equal(back[0].msg, files); assert.equal(back[1].msg, 'x'.repeat(100000) + ' …');
});
test('the settings file names its units, and is recognised as one', () => {
  const text = W.settingsJSON(S.S.settings, { R: [{ def: 0.02 }] }), doc = JSON.parse(text), units = doc.units.elements;
  assert.equal(doc.units.f, 'Hz'); assert.deepEqual([units.R, units.C, units.L, units.W, units.Q, units.Q_n], ['Ohm', 'F', 'H', 'Ohm.s^-0.5', 'F.s^(n-1)', '']); assert.equal(Object.keys(units).length, Y.elementKinds.reduce((n, k) => n + Y.elements[k].params.length, 0));
  assert.deepEqual(save().units.elements, units); assert.equal(doc.settings.simStart, S.S.settings.simStart); assert.deepEqual(doc.elements, { R: [{ def: 0.02 }] });
  assert.throws(() => R.autoRead(text, 'yappari_settings.json', []), /settings/);
});
test('the unit of χ² after a fit', () => {
  const [a] = reset([src()]), of = weight => { a.stats = { ok: true, chi2w: 1, weight }; return S.chiUnit(a); };
  assert.deepEqual(['mod2', 'sigma', 'mod', 'unit'].map(of), ['', '', ' Ω', ' Ω²']); a.stats = null; assert.equal(S.chiUnit(a), '');
});
test('a project whose units make no sense is refused', () => {
  reset([src({ given: { f: 'Hz', z: 'kΩ', phase: '' }, scale: [1e3, 1e3] })]);
  const change = fn => { const d = save(); fn(d, d.datasets[0]); return () => S.prepareProject(d); }, READ = /dataset 1: the unit of the values read \(read\) is not a unit of impedance, or its factors are not two positive numbers/, GEO = /dataset 1: the area, the thickness or the correction factor of the values read \(read\) is missing, not positive, or does not belong to their unit/;
  assert.doesNotThrow(change(() => {}));
  [[d => { d.format = 'x'; }, /not a Yappari JS project/], [d => { d.format = 'yappari-js-settings'; }, /this is a file of settings, not a project\. Open it with Load settings, in Settings/],
   [d => { delete d.units; }, /units\.f/], [d => { d.units.f = 'kHz'; }, /units\.f/], [d => { delete d.units.Z; }, /the unit of Z \(units\.Z\) is not Ohm/], [d => { d.units.Z = 'Ohm.cm2'; }, /units\.Z/], [(d, r) => { r.zr = [1, 2, 'x']; }, /dataset 1: Zr value 3 is not a number/],
   [d => { d.model.limits = [1]; }, /limits or shared flags/], [d => { d.model.limits.R1.max = null; }, /limits of R1: min and max must be numbers, min below max/], [d => { d.model.limits.R1 = { min: 5, max: 2 }; }, /min below max/],
   [(d, r) => { r.read = 'kOhm'; }, READ], [(d, r) => { r.read.unit = 'V'; }, READ], [(d, r) => { r.read.unit = 'kOhm and Ohm.cm2'; }, READ], [(d, r) => { r.read.k = [1000]; }, READ], [(d, r) => { r.read.k = [1000, 0]; }, READ], [(d, r) => { r.read.k = [1000, null]; }, READ], [(d, r) => { r.read.from = 'me'; }, /where the unit of the values read comes from \(read\.from\) is not "definition" or "format"/],
   [(d, r) => { r.read.unit = 'Ohm.cm2'; }, GEO], [(d, r) => { r.read.unit = 'Ohm.cm'; r.read.A = 2; }, GEO], [(d, r) => { r.read.unit = 'Ohm.cm2'; r.read.A = 0; }, GEO], [(d, r) => { r.read.A = 2; }, GEO], [(d, r) => { r.read.unit = 'Ohm.cm2'; r.read.A = 2; r.read.L = 1; }, GEO], [(d, r) => { r.read.factor = -1; }, GEO], [(d, r) => { r.read.factor = 'x'; }, GEO]
  ].forEach(([fn, rx]) => assert.throws(change(fn), rx, String(fn)));
  assert.equal(S.prepareProject(save()).raws[0].read.unit, 'kΩ');
  const two = change((d, r) => { r.read = { unit: 'kOhm and Ohm', k: [1000, 1], hand: false }; })(); assert.equal(two.raws[0].read.unit, 'kΩ and Ω');
});

test('where the unit comes from: the file, its format or a definition, also after a project', () => {
  const zfile = 'ZPLOT2 ASCII\nEnd Comments\n1000 5 0 0 10 -5\n100 5 0 1 20 -8\n', labone = 'chunk;timestamp;size;fieldname;;\n0;1;2;frequency;1000;100\n0;1;2;realz;10;20\n0;1;2;imagz;-5;-8\n';
  const list = reset([R.autoRead('f (Hz),Zr (Ohm),Zi (Ohm)\n' + rows, 'x.txt', []), R.autoRead('f (Hz),Zr (kOhm),Zi (kOhm)\n' + rows, 'x.txt', []), R.autoRead(zfile, 'x.z', []), R.autoRead(labone, 'x.csv', []), by({})(rows), by({ impedance_unit: 'kOhm' })(rows), by({ impedance_unit: 'Ohm.cm2' })(rows)].map(d => S.toOhm(d[0], { A: 2 })));
  const notes = ['Z in Ω; as named in the file', 'Z in Ω; converted from kΩ', 'Z in Ω; fixed by the format of the file', 'Z in Ω; fixed by the format of the file', 'Z in Ω; as the definition says', 'Z in Ω; converted from kΩ, the unit of the definition', 'Z in Ω; converted from Ω·cm², the unit of the definition, with A = 2 cm²'];
  assert.deepEqual(list.map(S.unitNote), notes);
  S.commitProject(S.prepareProject(save())); assert.deepEqual(S.S.datasets.map(S.unitNote), notes);
  S.correctReadUnit(S.S.datasets[4], U.parse('mOhm'), {}); assert.equal(S.unitNote(S.S.datasets[4]), 'Z in Ω; unit set by hand, the values read are in mΩ'); assert.equal(S.S.datasets[4].read.from, undefined);
});

// ---------------------------------------------------------------- 6. the unit of the values read, set by hand (Data, Correct unit of Z)
test('a unit set by hand always refers to the numbers of the file', () => {
  const [ds] = reset(R.autoRead('freq,Zr,Zi\n' + rows, 'x.txt', [])), p0 = { ...ds.p }, by = (u, o) => S.correctReadUnit(ds, u && U.parse(u), o || {});
  const is = (k, note) => { close(ds.zr[0], 10 * k, 'Zr'); close(ds.zi[1], -8 * k, 'Zi'); close(ds.p.R1, p0.R1 * k, 'R1'); close(ds.p.C1, p0.C1 / k, 'C1'); assert.equal(S.unitNote(ds), note); };
  is(1, 'Z in Ω; the file names no usable unit, so the values were read as Ω');
  by('kOhm'); is(1e3, 'Z in Ω; unit set by hand, the values read are in kΩ');
  by('kOhm'); is(1e3, 'Z in Ω; unit set by hand, the values read are in kΩ');                 // twice the same
  by('mOhm cm2', { A: 2 }); is(5e-4, 'Z in Ω; unit set by hand, the values read are in mΩ·cm², converted with A = 2 cm²');
  assert.throws(() => S.correctReadUnit(S.makeDataset(src()), U.parse('Ohm.cm2'), {}), /the electrode area and the thickness must be positive/);
  by(null, { A: 4 }); is(2.5e-4, 'Z in Ω; unit set by hand, the values read are in mΩ·cm², converted with A = 4 cm²');
  by('Ohm.cm', { A: 2, L: 0.1 }); is(0.05, 'Z in Ω; unit set by hand, the values read are in Ω·cm, converted with A = 2 cm² and L = 0.1 cm');
  by(null, { factor: 3 }); is(0.15, 'Z in Ω; unit set by hand, the values read are in Ω·cm, converted with A = 2 cm² and L = 0.1 cm; multiplied by the correction factor 3');
  by('kOhm'); is(3e3, 'Z in Ω; unit set by hand, the values read are in kΩ; multiplied by the correction factor 3'); assert.deepEqual(Object.keys(ds.read), ['unit', 'k', 'hand', 'factor'], 'no area left');
  by('Ohm', { factor: 1 }); is(1, 'Z in Ω; unit set by hand, the values read are in Ω');
});
test('a wrong unit in the headings can be corrected', () => {
  const [ds] = reset(R.autoRead('freq (Hz),Zr (kOhm),Zi (kOhm)\n' + rows, 'x.txt', []));
  close(ds.zr[0], 1e4, 'as read'); assert.equal(S.unitNote(ds), 'Z in Ω; converted from kΩ');
  S.correctReadUnit(ds, U.parse('Ohm'), {}); close(ds.zr[0], 10, 'as Ω');
  // and the area of a file in Ω·cm², whose unit stays the one named in the file
  const [a] = reset([S.toOhm(R.autoRead('freq (Hz),Zr (kOhm cm2),Zi (kOhm cm2)\n' + rows, 'x.txt', [])[0], { A: 2 })]); close(a.zr[0], 5e3, 'A = 2');
  S.correctReadUnit(a, null, { A: 0.5 }); close(a.zr[0], 2e4, 'A = 0.5'); assert.equal(S.unitNote(a), 'Z in Ω; converted from kΩ·cm² with A = 0.5 cm²');
});
test('a correction factor of a dataset that came from no file', () => {
  const [ds] = reset([src()]); S.correctReadUnit(ds, null, { factor: 2 }); assert.deepEqual([ds.zr[0], ds.read], [20, { unit: null, k: [2, 2], hand: false, factor: 2 }]); assert.equal(S.unitNote(ds), 'Z in Ω; multiplied by the correction factor 2');
  S.correctReadUnit(ds, null, { factor: 1 }); assert.deepEqual([ds.zr[0], ds.read], [10, null]); [0, -1, NaN, Infinity].forEach(k => { assert.throws(() => S.correctReadUnit(ds, null, { factor: k }), /must be positive/, String(k)); assert.deepEqual([ds.zr[0], ds.read], [10, null]); });
});
test('Zr and Zi read in two units, then set to one', () => {
  const [ds] = reset(R.autoRead('freq (Hz),Zr (kOhm),Zi (Ohm)\n' + rows, 'x.txt', []));
  assert.equal(S.unitNote(ds), 'Z in Ω; converted from kΩ and Ω'); assert.deepEqual(ds.read.k, [1e3, 1]); close(ds.zr[0], 1e4, 'Zr'); close(ds.zi[0], -5, 'Zi');
  ds.stats = { ok: true, chi2w: 1, chi2red: 1, weight: 'unit' }; ds.sr = Float64Array.from([1, 1]); ds.si = Float64Array.from([1, 1]);
  assert.deepEqual(S.ratio(ds, S.readAs(ds, U.parse('Ohm'), {})), [1e-3, 1]);
  S.correctReadUnit(ds, U.parse('Ohm'), {}); close(ds.zr[0], 10, 'Zr'); close(ds.zi[0], -5, 'Zi'); close(ds.sr[0], 1e-3, 'σ of Zr'); close(ds.si[0], 1, 'σ of Zi'); assert.equal(ds.stats, null);
});
test('statistics follow the unit', () => {
  [['unit', 1e6], ['mod', 1e3], ['mod2', 1], ['sigma', 1]].forEach(([w, c]) => {
    const [ds] = reset([src()]); ds.stats = { ok: true, chi2w: 2, chi2red: 3, weight: w }; ds.drt = {};
    S.correctReadUnit(ds, U.parse('kOhm'), {}); close(ds.stats.chi2w, 2 * c, w); close(ds.stats.chi2red, 3 * c, w); assert.equal(ds.drt, null, 'the DRT is of the values before');
  });
});
test('a circuit with every element: the model follows a correction, whatever the units of its parameters', () => {
  const cdc = 'R' + Y.elementKinds.filter(k => k !== 'R').map(k => '(R' + k + ')').join(''); S.clearAll(); S.setModel(Y.circuit.parse(cdc), { limits: {}, shared: {}, quiet: true });
  const f = Y.dataops.logspace(0.01, 1e6, 25), [ds] = S.addDatasets([{ name: 'x', f, zr: f.map(() => 1), zi: f.map(() => -1) }]), was = S.calcFor(ds), at = Array.from(was.re, (v, i) => [v, was.im[i]]);
  S.correctReadUnit(ds, U.parse('kOhm'), {}); const now = S.calcFor(ds); at.forEach(([re, im], i) => { assert(Math.abs(now.re[i] / re / 1e3 - 1) < 1e-9 && Math.abs(now.im[i] / im / 1e3 - 1) < 1e-9, cdc + ' at ' + f[i]); });
  reset();
});
test('limits kept by the browser: those of another version are not used', () => {
  const had = globalThis.localStorage, kept = {}; globalThis.localStorage = { getItem: k => k in kept ? kept[k] : null, setItem: (k, v) => { kept[k] = String(v); }, removeItem: k => { delete kept[k]; } };
  try {
    const [a] = reset([src()]); S.selectIds([a.id]); S.setLimit('R1', 'max', 50); S.setShared('R2', false);
    const key = Object.keys(kept).find(k => /model$/.test(k)), now = JSON.parse(kept[key]), start = m => { kept[key] = JSON.stringify(m); S.clearAll(); S.setModel(null, { quiet: true }); kept[key] = JSON.stringify(m); return S.restore(); };
    assert.equal(now.version, 3); assert.deepEqual(now.limits.R1, { min: 1e-7, max: 50 });
    assert.equal(start(now), ''); assert.deepEqual(S.S.model.limits.R1, { min: 1e-7, max: 50 }); assert.equal(S.S.model.shared.R2, false);
    // those of another version are not used, and this is said
    [2, undefined, 4].forEach(version => {
      assert.equal(start(Object.assign({}, now, { version })), 'The parameter limits that this browser kept are from another version of the program and are not used. If you had changed them, set them again in Settings.');
      assert.deepEqual(S.S.model.limits.R1, { min: 1e-7, max: 1e10 }); assert.equal(S.S.model.shared.R2, false); assert.equal(JSON.parse(kept[key]).version, 3);
    });
    // missing or of no use
    [undefined, null, 7, 'x', [1], { R1: null }, { R1: { min: 'a', max: 3 } }].forEach(l => { assert.equal(start({ cdc: now.cdc, limits: l, version: 3 }), ''); assert.equal(S.S.model.limits.R1.max, 1e10); });
    assert.equal(start({ cdc: '((', limits: now.limits }), ''); assert.equal(start(null), '');
    // the start values of new elements in the same way
    const els = key.replace(/model$/, 'elements'), own = { R: [{ def: 150 }] }, begin = (e, m) => { kept[els] = JSON.stringify(e); Y.elementOverrides = {}; return start(m || now); };
    const LOST = what => 'The ' + what + ' that this browser kept are from another version of the program and are not used. If you had changed them, set them again in Settings.';
    Y.elementOverrides = own; S.saveElementOverrides(); const good = JSON.parse(kept[els]); assert.deepEqual(good, { version: 2, elements: own }); assert.equal(begin(good), ''); assert.deepEqual(Y.elementOverrides, own);
    [own, { version: 1, elements: own }, { version: 3, elements: own }].forEach(e => { assert.equal(begin(e), LOST('start values of new elements')); assert.deepEqual(Y.elementOverrides, {}); assert.deepEqual(JSON.parse(kept[els]), { version: 2, elements: {} }); assert.equal(S.restore(), '', 'said once'); });
    assert.equal(begin(own, Object.assign({}, now, { version: 2 })), LOST('start values of new elements and the parameter limits')); assert.equal(S.restore(), '');
    [{}, null, 7, 'x', [own], { version: 2 }, { version: 2, elements: 'x' }].forEach(e => { assert.equal(begin(e), '', JSON.stringify(e)); assert.deepEqual(Y.elementOverrides, {}); });
  } finally { globalThis.localStorage = had; Y.elementOverrides = {}; S.setModel(Y.circuit.parse('R(RC)'), { limits: {}, shared: {}, quiet: true }); }
});
test('the colour and the marker of a dataset are its own also after a project was opened', () => {
  reset(['a', 'b', 'c'].map(name => src({ name }))); S.S.datasets.forEach((d, i) => { d.look = 40 + i; }); const doc = save(), looks = () => S.S.datasets.map(d => d.look);
  S.S.nextId = 1; S.commitProject(S.prepareProject(doc)); assert.deepEqual(looks(), [40, 41, 42]); S.addDatasets([src(), src()]); assert.equal(new Set(looks()).size, 5, 'looks ' + looks());
  doc.datasets[0].look = 9007199254740991; S.commitProject(S.prepareProject(doc)); S.addDatasets([src(), src()]); assert.equal(new Set(S.S.datasets.map(d => d.id)).size, 5); assert.equal(new Set(looks()).size, 5, 'looks ' + looks());
});
test('the scale of Z changes with the unit, the area and the correction factor', () => {
  const [d] = reset([src()]), seen = new Set(), key = () => { const n = seen.size; seen.add(S.scaleKey(d)); return seen.size > n; };
  assert(key()); d.mask[0] = 1; d.name = 'x'; assert(!key()); S.correctReadUnit(d, null, { factor: 2 }); assert(key()); S.correctReadUnit(d, U.parse('Ohm.cm2'), { A: 5 }); assert(key()); S.correctReadUnit(d, U.parse('kOhm'), {}); assert(key()); S.correctReadUnit(d, U.parse('mOhm'), {}); assert(key());
});

test('a line of units between spaces: K is kelvin beside Hz, and the sign of a comment is no field', () => {
  const read = (heads, units, first) => R.autoRead([heads, units].concat([1e5, 1e4, 1e3].map((f, i) => (first || []).concat(f, i + 1, -i - 1).join(' '))).join('\n') + '\n', 'x.txt', []);
  const is = (d, f, zr, unit, what) => { close(d[0].f[0], f, what); close(d[0].zr[0], zr, what); assert.equal(d[0].unit, unit, what); assert.deepEqual(d.warnings, [], what); };
  is(read('# T freq Zr Zi', '# K Hz Ω cm² Ω cm²', [298]), 1e5, 1, A, '# K Hz');
  is(read('T freq Zr Zi', 'K Hz Ohm cm2 Ohm cm2', [298]), 1e5, 1, A, 'K Hz');
  is(read('T freq Zr Zi', 'K k Hz Ohm Ohm', [298]), 1e8, 1, O, 'K k Hz');
  is(read('freq Zr Zi', 'Hz m Ohm m Ohm'), 1e5, 1e-3, O, 'm Ohm');
  is(read('freq Zr Zi', 'k Hz k Ohm cm2 k Ohm cm2'), 1e8, 1e3, A, 'k Hz k Ohm cm2');
  is(read('RH freq Zr Zi', '% kHz Ohm Ohm', [50]), 1e8, 1, O, '% kHz');
  is(read('Pt freq Zr Zi', '# kHz Ohm Ohm', [7]), 1e8, 1, O, '# kHz under Pt'); is(read('Pt T freq Zr Zi', '# K kHz Ohm Ohm', [7, 298]), 1e8, 1, O, '# K kHz under Pt');
  is(read('RH freq Zr Zi', '% kHz Ohm cm2 Ohm cm2', [50]), 1e8, 1, A, '% kHz, cm2');
});

test('messages about sweeps: several in one dataset, a chunk number twice, a segment without its end', () => {
  const rows = [1000, 100, 10, 1000, 100, 10].map((f, k) => f + '\t' + (k + 1) + '\t-1').join('\n');
  assert(R.threeColumns(rows, 'x.txt').warnings.some(w => /^The dataset x seems to hold several sweeps/.test(w)));
  const lab = k => ['frequency;100;10', 'realz;1;2', 'imagz;-1;-2'].map(l => '0;' + k + ';2;' + l).join('\n');
  assert(R.mfliCsv('chunk;timestamp;size;fieldname\n' + lab(1) + '\n' + lab(2), 'x.csv').warnings.some(w => /same chunk number \(0\)/.test(w)));
  assert(R.versa('<Segment1>\nDefinition=Frequency (Hz), Zreal, Zimag\n100,1,-1\n10,2,-2\n', 'x.par').warnings.some(w => /^The segment 1 has no end/.test(w)));
});

// ---------------------------------------------------------------- 6b. files that are damaged, cut off, or hold more than is read
const bytes = (...a) => R.decode(new Uint8Array(Buffer.concat(a.map(x => Buffer.from(x)))));
const lost = (what, om) => reads('kΩ written in ' + what, bytes("Frequency (Hz),Z' (k", om, "),Z'' (k", om, ')\n' + rows), plain({ doubt: /^The unit "k.+" of the column "Z' \(k.+\)" is not one that Yappari JS can read/ }));
lost('Chinese (GBK)', [0xA6, 0xB8]); lost('Japanese (Shift-JIS)', [0x83, 0xB6]); lost('Korean (EUC-KR)', [0xA5, 0xD8]); lost('Greek (1253)', [0xD9]); lost('the code of DOS (437)', [0xEA]);
reads('kΩ in UTF-8 taken for the code of Windows', "Frequency (Hz),Z' (kâ„¦),Z'' (kâ„¦)\n" + rows, kilo({ doubt: null }));
reads('kΩ·cm² taken so', "Frequency (Hz),Z' (kÎ©Â·cmÂ²),Z'' (kÎ©Â·cmÂ²)\n" + rows, kilo({ unit: 'Ω·cm²', doubt: null }));
reads('UTF-8 with one byte of another code', bytes('# caf', [0xE9], "\nFrequency (Hz),Z' (kΩ),Z'' (kΩ)\n" + rows), kilo({ doubt: null }));
reads('other letters with accents stay', "Fréquence (Hz),Partie réelle (kΩ),Partie imaginaire (kΩ)\n" + rows, kilo({ doubt: null }));

test('a file cut off in its last row: the last number is not used', () => {
  const CUT = /^The file seems to be cut off: nothing ends its last row, ".*", and (it has fewer values than the row before|its last number is shorter than those above it)\./, cut = d => d.warnings.filter(w => CUT.test(w)).length;
  const table = 'f/Hz\tZr/Ohm\tZi/Ohm\tT/K\n1000\t10.5\t-5.25\t300\n100\t20.5\t-8.25\t300\n10\t30.5\t-9.75\t300';
  for (let n = table.length; n > table.length - 16; n--) {
    const d = R.autoRead(table.slice(0, n), 'x.txt', []), whole = n > table.length - 4, k = d[0].f.length;
    assert.deepEqual([k, all(d[0].zi)], whole ? [3, [-5.25, -8.25, -9.75]] : [2, [-5.25, -8.25]], JSON.stringify(table.slice(n - 12, n)));
    assert.equal(cut(d), whole && n !== table.length - 3 ? 0 : 1, n + ' ' + d.warnings);      // that 30 or 3 was 300 cannot be told, and T is not used
  }
  const e = 'f/Hz,Zr/Ohm,Zi/Ohm\n1.00E+03,1.05E+01,-5.25E+00\n1.00E+02,2.05E+01,-8.25E+00\n1.00E+01,3.05E+01,-9.75E+00\n1.00E+00,3.15E+01,-1.25E+00';
  for (let n = e.length; n > e.length - 47; n--) { const d = R.autoRead(e.slice(0, n), 'x.csv', []), k = e.length - n; assert.equal(d[0].f.length, !k ? 4 : k < 29 ? 3 : 2, JSON.stringify(e.slice(n - 20, n))); if (n < e.length && n > e.length - 18) assert.equal(cut(d), 1, d.warnings.join()); }
  // not cut off: a last row without an end but complete, with a line end, numbers that drop their zeros, a line of text at the end
  for (const t of [table, table + '\n', 'f Zr Zi\n1000 10 -5.1\n100 20 -9.3\n10 30 -4.2\n1 31 -2', table + '\n2026-12-28 10:00', table + '\n3 rows']) assert.equal(cut(R.autoRead(t, 'x.txt', [])), 0, t.slice(-20));
  // LabOne: a line cut off, and a sweep without all its lines
  const lab = [0, 1].map(k => ['frequency;1000;100;10', 'realz;1;2;3', 'imagz;-1;-2;-3'].map(l => k + ';1;3;' + l).join('\n')).join('\n'), whole = 'chunk;timestamp;size;fieldname\n' + lab;
  assert.deepEqual(R.autoRead(whole + '\n', 'x.csv', []).warnings, []);
  const a = R.autoRead(whole.slice(0, -1), 'x.csv', []); assert.deepEqual([a.map(d => d.f.length), a.skipped], [[3, 2], 1], 'the last number is only its sign');
  const b = R.autoRead(whole.slice(0, -3), 'x.csv', []); assert.deepEqual([b.map(d => d.f.length), b.warnings.length], [[3, 1], 1]); assert.match(b.warnings[0], /its last line, imagz of the chunk 1, holds only 1 of 3 values\. The points without a value were left out\.$/);
  const c = R.autoRead(whole.slice(0, -18), 'x.csv', []); assert.equal(c.length, 1); assert.match(c.warnings.join(), /^Sweeps with lines missing were left out: chunk 1 \(without imagz\)\. The file may be cut off\.$/);
});
test('rows without their last value are counted', () => {
  for (const s of ['\t', ',', ' ', ';']) for (const head of [['f/Hz', 'Zr/Ohm', 'Zi/Ohm'].join(s) + '\n', '']) {
    const d = R.autoRead(head + [[1000, 10, -5], [100, 20], [10, 30, -9], [1, 31, -2]].map(r => r.join(s)).join('\n') + '\n', 'x.txt', []);
    assert.deepEqual([all(d[0].f), d.skipped], [[1000, 10, 1], 1], JSON.stringify([s, head]));
  }
  assert.equal(R.threeColumns('1000 10 -5\n100 20\n10 30 -9\n', 'x.txt').skipped, 1);
});
const BESIDE = /^The table holds more spectra side by side: only ".*" and ".*" were read, not ".*" and ".*"/;
['f (Hz)\tsample1 real (Ohm)\tsample1 imag (Ohm)\tsample2 real (Ohm)\tsample2 imag (Ohm)', 'f (Hz)\t25C real\t25C imag\t35C real\t35C imag', 'f/Hz\tre(Z1)\tim(Z1)\tre(Z2)\tim(Z2)', 'f/Hz\tZr1\tZi1\tZr2\tZi2', "f/Hz\tA Z'\tA Z''\tB Z'\tB Z''"].forEach(h =>
  reads('spectra side by side', h + '\n1000\t10\t-5\t110\t-50\n100\t20\t-8\t120\t-90\n10\t30\t-4\t130\t-40\n', plain({ doubt: BESIDE })));
test('columns that are no other spectrum', () => {
  for (const h of ['Re(Zce)\tIm(Zce)', 'sigma_Zr\tsigma_Zi', 'Zr_calc\tZi_calc', 'Re(Y)\tIm(Y)', 'E real\tE imag']) assert(!R.autoRead('f/Hz\tRe(Z)\tIm(Z)\t' + h + '\n1000\t10\t-5\t1\t2\n100\t20\t-8\t1\t2\n', 'x.txt', []).warnings.some(w => BESIDE.test(w)), h);
});
reads('row numbers without headings', '0,1000,10,-5\n1,100,20,-8\n2,10,30,-4\n3,1,31,-2\n', { f: [1, 2, 3], doubt: /^The first column counts 1, 2, 3 \.\.\., as row numbers do/ });
reads('three columns, f counts up', '1,10,-5\n2,20,-8\n3,30,-4\n', { f: [1, 2, 3], doubt: null });
reads('commas for the columns and the decimals', '100000,50, 283,80, -449,80\n10000,50, 293,85, -349,20\n1000,50, 383,15, -249,10\n', { doubt: /^The commas seem to separate the columns and also to be the decimal marks \("100000,50,283,80 \.\.\."\)/ });
reads('six columns of whole numbers', '100000,50,-283,80,49,80\n10000,51,-293,85,-349,20\n1000,150,-383,15,-249,10\n', { f: [100000, 10000], doubt: null });
test('up and down, the turning point measured twice', () => {
  const t = f => 'f/Hz\tZr/Ohm\tZi/Ohm\n' + f.map((x, k) => x + '\t' + (k + 1) + '\t-1').join('\n') + '\n', sets = f => R.autoRead(t(f), 'x.txt', []).map(d => all(d.f));
  assert.deepEqual(sets([1000, 100, 10, 10, 100, 1000]), [[1000, 100, 10], [10, 100, 1000]]); assert.deepEqual(sets([1, 10, 100, 100, 10, 1]), [[1, 10, 100], [100, 10, 1]]);
  assert.deepEqual(sets([1000, 1000, 100, 100, 10, 10, 1000, 1000, 100, 10]), [[1000, 1000, 100, 100, 10, 10], [1000, 1000, 100, 10]], 'every point twice');
});
test('files that are no text are refused before they are read', () => {
  const big = Buffer.alloc(400000); big.write('BIO-LOGIC MODULAR FILE\x1a'); for (let k = 64; k + 4 < big.length; k += 4) big.writeFloatLE(Math.sin(k) * 1000, k);
  const t0 = Date.now(); assert.throws(() => R.autoRead(R.decode(new Uint8Array(big)), 'x.mpr', []), /this is a binary \.mpr file of EC-Lab\. In EC-Lab, export it as text \(\.mpt\)/); assert(Date.now() - t0 < 1000);
  assert.throws(() => R.autoRead('ABC\u0000\u0001\u00005', 'x.dat', []), /this is a binary file, not a text file/);
});
test('Gamry: a curve without points does not hide the others', () => {
  const head = '\tPt\tFreq\tZreal\tZimag\n\t#\tHz\tohm\tohm\n', g = k => 'ZCURVE' + k + '\tTABLE\n' + head, points = '\t0\t1000\t10\t-5\n\t1\t100\t20\t-8\n';
  const d = R.autoRead('EXPLAIN\nTAG\tEISPOT\n' + g(1) + points + g(2), 'a.DTA', []); assert.deepEqual([d.length, d[0].name, all(d[0].f), d.warnings], [1, 'a', F, ['Without points of f, Zr and Zi, and left out: ZCURVE2.']]);
  assert.throws(() => R.autoRead('EXPLAIN\nTAG\tEISPOT\n' + g(1), 'a.DTA', []), /no usable Gamry/i);
});
test('the column separator of the Settings does not fit the file', () => {
  const t = '1000\t10,5\t-5,5\n100\t20,5\t-8,5\n10\t30,5\t-4,5\n', d = R.auto(t, 'x.txt', 'semicolon');
  assert.deepEqual([all(d[0].zr), d.warnings], [[10.5, 20.5, 30.5], ['The column separator chosen in the Settings, ;, does not fit this file, so TAB was used.']]); assert.deepEqual(R.auto(t, 'x.txt', 'tab').warnings, []);
  assert.throws(() => R.auto('nothing here\n', 'x.txt', 'tab'), /no rows with three numbers/);
});
test('Save data that a spreadsheet has saved again', () => {
  const t = '#dataset a\nfreq/Hz,Zr/Ohm,Zi/Ohm\n1.00E+05,1.23E+02,-4.57E+01\n1.00E+04,1.33E+02,-5.57E+01\n1.00E+03,1.53E+02,-3.57E+01\n';
  assert.match(R.autoRead(t, 'x.csv', []).warnings.join(), /^The numbers have only 3 digits: a spreadsheet seems to have saved this Save data file/);
  reset([src()]); assert.deepEqual(R.autoRead(W.dataText(S.S.datasets, { sep: 'comma' }), 'x.csv', []).warnings, []);
});
test('masks of a spreadsheet in another language', () => {
  for (const v of ['TRUE', 'VRAI', 'WAHR', 'VERO', 'VERDADERO', '"true"', '1']) assert.deepEqual(all(R.autoRead('freq/Hz;Zr/Ohm;Zi/Ohm;left_out\n1000;1;-1;FALSE\n100;2;-2;' + v + '\n10;3;-3;FAUX\n', 'x.csv', [])[0].mask || []), [0, 1, 0], v);
});
test('three columns that no heading names: −Zi is told, not guessed', () => {
  const t = s => [1e5, 1e4, 1e3, 100, 10].map((f, k) => f + ' ' + (10 + k) + ' ' + s * (1 + k)).join('\n') + '\n', W1 = /^Zi is above 0 at 5 of 5 points, and no heading says whether the third column holds Zi or −Zi\./;
  [R.auto, R.autoRead].forEach(read => {
    const d = read(t(1), 'x.txt', []); assert.equal(d[0].zi[0], 1); assert.equal(d.warnings.filter(w => W1.test(w)).length, 1, d.warnings.join());
    assert(!read(t(-1), 'x.txt', []).warnings.some(w => /above 0/.test(w)));
  });
});
test('a definition whose unit of the phase does not fit', () => {
  const def = unit => Object.assign({}, R.modernDefaults, { representation: 'polar', phase_unit: unit, separator: 'comma', mode: 'single' }), W1 = /^The phase was read in degrees, as the definition says, but never exceeds 1\.20, so it may be in radians\./, W2 = /^The phase was read in radians, as the definition says, but reaches 80\.0, so it may be in degrees\./;
  const read = (unit, a, b) => R.custom('1000,10,' + a + '\n100,20,' + b + '\n10,30,' + a + '\n', 'x.csv', R.normalizeModern(def(unit))).warnings.join();
  assert.match(read('deg', -0.5, -1.2), W1); assert.match(read('rad', -40, -80), W2); assert.equal(read('deg', -40, -80), ''); assert.equal(read('rad', -0.5, -1.2), '');
});

// ---------------------------------------------------------------- 7. the manual (help.html, "Units") says what the program does
const manual = fs.readFileSync(path.join(__dirname, '..', 'help.html'), 'utf8').replace(/\r/g, '');
const plainText = h => h.replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
const between = (from, to) => { const i = manual.indexOf(from), j = manual.indexOf(to, i); assert(i >= 0 && j > i, 'not in the manual: ' + from); return manual.slice(i, j); };
const codes = h => Array.from(h.matchAll(/<code>(.*?)<\/code>/g), m => plainText(m[1]));
const cells = (id) => Array.from(between('<table id="' + id + '"', '</table>').matchAll(/<tr>(<td.*?)<\/tr>/g), m => m[1].split(/<td[^>]*>/).slice(1).map(c => c.replace(/<\/td>.*$/, '')));
const messages = cells('unit-message-table').map(c => { const text = plainText(c[0]); return { text, rx: new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/[“”]/g, '"').replace('a unit of impedance', 'a unit of (impedance|frequency|phase|voltage|current)')
  .replace(/\bwere (not|now)\b/g, '(were|was) $1').replace('area was given', 'area (was|and thickness were) given').replace(/…/g, '.+?'), 'i') }; });
// these are said by the program, not by the readers: section 8 makes it say them
const byProgram = messages.filter(m => /^(The phase names no unit and|The phase was read in radians, as LabOne|Z read as Ω, as|… were not read, as|Z would be multiplied by|The global fit results|Parameters of …|It has the project version|Invalid project)/.test(m.text));
test('manual: every message of the table exists', () => {
  assert(messages.length > 30, 'rows: ' + messages.length); assert.equal(byProgram.length, 9);
  assert.deepEqual(messages.filter(m => !byProgram.includes(m) && !Array.from(said).some(s => m.rx.test(s))).map(m => m.text), []);
});
test('manual: every message of the readers about units is in the table', () => {
  // these say nothing about units: rows left out, files that hold no spectrum, faults of a definition
  const other = /^Skipped \d+ invalid row|^Left out \d+ dataset|^Matching definitions failed|no rows with three numbers|no column header with frequency|was written by Save parameters|this file is a project|is missing|every dataset in the file is empty|hold no usable rows|no column headed|not a Save data file|no valid data rows|has no (measured|values)|no dataset start found|^Unsupported|no <Segment>|not an MFLI csv|no sweep with|no Gamry ZCURVE|no usable Gamry|holds no impedance|expected an EC-Lab|number of header lines|no numeric data block|holds settings|is an Excel workbook|not recognised\. No (rows|usable Gamry)|this is a binary/;
  assert.deepEqual(Array.from(said).filter(s => !other.test(s) && !messages.some(m => m.rx.test(s))), []);
});
test('manual: the table of units', () => {
  const rowsOf = cells('unit-table'), q = { impedance: 'z', 'impedance × area': 'z', resistivity: 'z', frequency: 'f', 'angular frequency': 'w', phase: 'phase' };
  assert.deepEqual(rowsOf.map(r => plainText(r[0])), Object.keys(q));
  rowsOf.forEach(r => {
    const what = plainText(r[0]), to = plainText(r[2]);
    codes(r[1]).forEach(s => {
      const u = U.parse(s); assert(u, 'not read: ' + s);
      if (what === 'angular frequency' && s === '1/s') { assert(u.perSecond); return; }                    // ω only by the name of the column
      assert.equal(u.q, q[what], s);
      if (u.q === 'z') { assert(to.startsWith(u.unit + (to.length > u.unit.length ? ' ' : '')), s + ' gives ' + u.unit + ', the manual says ' + to); close(u.k, { 'Ohm.m2': 1e4, 'Ω·m': 100, 'Ohm-m': 100 }[s] || 1, s); }
    });
  });
  const k = (s, unit, v) => { const u = U.parse(s); assert.equal(u.unit, unit, s); close(u.k, v, s); };
  k('Ohm.m2', A, 1e4); k('Ohm.mm2', A, 0.01); k('Ohm.m', L, 100); k('Ohm.mm', L, 0.1); k('MOHM', O, 1e6); assert(U.parse('MOHM').anyCase); close(U.parse('mhz').k, 1e-3, 'mhz'); assert(U.parse('mhz').anyCase);
  const prefixed = codes(between('<p><b>Prefixes</b>', '</p>')); assert(prefixed.length >= 9); prefixed.forEach(s => assert(U.parse(s), 'not read: ' + s));
  const not = codes(between('<p><b>Units that are not used.</b>', '</p>')); assert.equal(not.length, 9);
  not.slice(0, 6).forEach(s => { const d = R.autoRead('freq (Hz),Zr (' + s + '),Zi (' + s + ')\n' + rows, 'x.txt', []); assert.equal(d[0].unit, O, s); close(d[0].zr[0], 10, s); assert(d.warnings.some(w => /so it was not used/.test(w)), s + ': ' + d.warnings); });
  not.slice(6).forEach(s => { const d = R.autoRead('freq (Hz),' + s + ',' + s.replace('Zr', 'Zi') + '\n' + rows, 'x.txt', []); assert.equal(d[0].unit, O, s); close(d[0].zr[0], 10, s); assert(d.warnings.some(w => /seems to give a factor|so it was not used/.test(w)), s + ': ' + d.warnings); });
});
test('manual: the ways to write a unit in a heading', () => {
  const ways = codes(between('<p>In the <b>column headings</b>', '</p>')); assert.equal(ways.length, 10);
  ways.forEach(s => {
    const d = R.autoRead(['freq/Hz', s, s.replace('Zr', 'Zi').replace('z_re', 'z_im')].join('\t') + '\n' + tab(rows), 'x.txt', []);
    close(d[0].zr[0], 1e4, s); close(d[0].zi[0], -5e3, s); assert.equal(d[0].unit, / cm2$/.test(s) ? A : O, s); assert.deepEqual(d.warnings, [], s);
  });
});
test('manual: the columns of a table, and the spelling Omega', () => {
  // the headings that the manual names, beside f, Zr and Zi, which must read as without them
  const list = between('<h3 id="columns">', '</ul>'), item = name => { const m = new RegExp('<li><b>' + name + '</b>(.*?)</li>').exec(list); assert(m, 'not in the manual: ' + name); return codes(m[1]); };
  const one = (heads, row, n) => R.autoRead([heads.join('\t')].concat([1000, 100, 10].slice(0, n || 3).map((f, i) => [f, i + 1, -i - 1].concat(row).join('\t'))).join('\n') + '\n', 'x.txt', []);
  item('−Zi').forEach(s => { const d = one(['f/Hz', /^[Xx]/.test(s) ? 'Zr' : 'Zr/Ohm', s], []), told = /^[Xx]/.test(s); assert.equal(d[0].zi[0], told ? -1 : 1, s); assert.equal(d.warnings.some(w => /may have begun with a minus sign/.test(w)), told, s); });
  const by = { '2*sigma_Zr': 2, 'Zr (2 SD)': 2, '3σ Zr': 3 }, sig = item('Standard deviations'); assert.equal(sig.length, 8);
  const mp = item('\\|Z\\| and the phase'), po = R.autoRead(['f/Hz', '|Z|/Ohm', 'Phase/deg'].concat(mp).join('\t') + '\n1000\t10\t-40\t0.01\t0.1\n100\t20\t-75\t0.02\t0.1\n', 'x.txt', []); assert.equal(mp.length, 2); close(po[0].sr[0], 0.0135847, 'σ of |Z| and the phase');
  sig.forEach(s => {
    const zi = /Zi/.test(s), d = one(['f/Hz', 'Zr/Ohm', 'Zi/Ohm', s], [0.6]), v = zi ? d[0].si : d[0].sr;
    if (s === 'sigma_re_S_m') { assert(!d[0].sr && !d[0].si, s); return; }
    assert(v, s); close(v[0], 0.6 / (by[s] || 1), s);
  });
  ['deviation', 'error', 'residual', 'sigma_Zr (%)', ''].forEach(s => { const d = one(['f/Hz', 'Zr/Ohm', 'Zi/Ohm', s], [0.6]); assert.equal(d[0].zr[1], 2, s); assert(!d[0].sr, s); });
  const front = R.autoRead('\tf/Hz\tZr/Ohm\tZi/Ohm\n0\t1000\t1\t-1\n1\t100\t2\t-2\n2\t10\t3\t-3\n', 'x.txt', []); assert.equal(front[0].f[0], 1000); assert.equal(front[0].zi[2], -3);
  // the word Omega, and Ω·cm² in other languages
  [['kOmega cm2', 1e3, A], ['Omega', 1, O], ['Ohm qcm', 1, A], ['Ohm cmsq', 1, A], ['Ohm cm carré', 1, A]].forEach(([u, k, unit]) => {
    const d = R.autoRead(['f/Hz', 'Zr (' + u + ')', 'Zi (' + u + ')'].join('\t') + '\n' + tab(rows), 'x.txt', []); close(d[0].zr[0], 10 * k, u); assert.equal(d[0].unit, unit, u); assert.deepEqual(d.warnings, [], u);
  });
});
test('manual: names of several words need two spaces between the headings', () => {
  assert(manual.includes('With two spaces or more between the headings, their names may have several words.'));
  const read = gap => R.autoRead(['Frequency (Hz)', 'Z real (kOhm)', 'Z imag (kOhm)'].join(gap) + '\n1000 1 -1\n100 2 -2\n', 'x.txt', []);
  assert.equal(read('  ')[0].zr[0], 1000); assert.deepEqual(read('  ').warnings, []); assert.equal(read(' ')[0].zr[0], 1); assert(/do not fit/.test(read(' ').warnings[0]));
});
test('manual: the two examples of a file give the same dataset', () => {
  const two = Array.from(manual.matchAll(/<pre class="unit-example"><code>([\s\S]*?)<\/code><\/pre>/g), m => R.autoRead(plainText(m[1]) + '\n', 'x.txt', []));
  assert.equal(two.length, 2); two.forEach(d => { assert.deepEqual(d.warnings, []); assert.equal(d[0].unit, A); assert.equal(d[0].f[0], 1e5); assert.equal(d[0].f.length, 2); });
  ['f', 'zr', 'zi'].forEach(k => two[0][0][k].forEach((v, i) => close(two[1][0][k][i], v, k)));
});

// ---------------------------------------------------------------- 8. the commands: what they say of units, and what they do with them
// js/history.js and js/ui/commands.js with a page that has only the menus. shown: the status bar; lines: the Log; ask: the answer to a dialog
const menus = {}, lines = [], asks = [], told8 = new Set(); let shown = '', ask = null, asked = null, saved8 = null, framed = 0, mode = 'single', kept = [];
globalThis.document = {
  getElementById: () => null, querySelector: () => null,
  querySelectorAll: q => q !== '[data-menu]' ? [] : ['file', 'data', 'analysis'].map(name => ({ getAttribute: () => name, addEventListener: (type, open) => { menus[name] = open; } }))
};
globalThis.requestAnimationFrame = () => 0;
const store8 = new Map(); globalThis.localStorage = { getItem: k => store8.get(k) || null, setItem: (k, v) => store8.set(k, v) };
let items = [];
Y.ui = {
  guard: f => f, fault() {}, esc: String, parseNum: Number, able() {}, progress() {}, offerUndo() {}, confirm: async () => true, readText: async f => { if (f.error) throw Error(f.error); return f.text; },
  sentence: t => { t = t.charAt(0).toUpperCase() + t.slice(1); return /[.!?…]$/.test(t) ? t : t + '.'; },
  status: text => { shown = text; }, log: (text, kind) => { told8.add(text); lines.push({ text, kind }); },
  toast: (text, kind, merge, snap) => { shown = text; told8.add(text); lines.push({ text, kind, snap: snap !== undefined ? snap : Y.history.takePending() }); },
  // like the dialog itself (js/ui/dialogs.js): a number refused at its field keeps the dialog open; here the dialog is then cancelled, and wrong tells why
  prompt: async (title, fields, ok, intro, check) => {
    asks.push(asked = { title, fields, ok, intro, wrong: null }); const v = typeof ask === 'function' ? ask(title, fields) : ask; if (!v) return v;
    const low = fields.find(f => f.type === 'number' && f.positive && v[f.key] !== undefined && !(v[f.key] > 0)); asked.wrong = low ? { key: low.key, text: 'Enter a positive number.' } : (check && check(v)) || null;
    if (asked.wrong) told8.add(asked.wrong.text); return asked.wrong ? null : v;
  }, menu: (at, list) => { items = list; },
  logEntries: () => kept.map(e => ({ ...e })), logLoad: list => { kept = list.map(e => ({ ...e })); }, logRestore: list => { kept = list.map(e => ({ ...e })); }
};
Y.plots = { reframe() { framed++; }, fmtF: f => f + ' Hz', viewFor: () => null, hasPlot: () => true, plotted: () => S.selected(), nearestPoint: (ds, f) => all(ds.f).indexOf(f), refresh() {} };
Y.app = { fitMode: () => mode, tab: () => 'nyq', showTab() {} }; Y.modelSearch = { why: () => '' }; Y.recovery = { why: () => '' };
W.download = (name, text) => { saved8 = { name, text }; };
['history', 'ui/commands'].forEach(load); Y.cmd.init();
const C = Y.cmd, file = (name, text) => ({ name, text }), begin = () => { lines.length = asks.length = 0; shown = ''; saved8 = null; framed = 0; };
const run = async (menu, start) => { begin(); menus[menu](); const it = items.find(x => x.label && x.label.startsWith(start)); assert(it, 'no menu item ' + start); await it.act(); return it; };
const set = async answer => { ask = answer; await run('data', 'Correct unit of Z'); return shown; };
async function atest(name, fn) {
  checks++;
  try { await fn(); } catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + String(e.message).split('\n').join('\n     ').slice(0, 1200)); }
}
(async () => {
await atest('several files read together: every message is in the Log, and the status bar says how many there are', async () => {
  reset(); begin();
  await C.readFiles([file('none.txt', 'some words, no table'), file('a.csv', 'freq (Hz),Zr (kOhm),Zi\n' + rows), file('b.csv', 'freq,Zr,Zi\n' + rows)], 'auto');
  assert.deepEqual(lines.map(l => l.kind), ['ok', 'warn', 'err'], lines.map(l => l.text).join('\n'));
  assert.match(lines[0].text, /^Read 2 datasets \(4 points\) from 2 files: a_0, b_0\. Z in Ω \(kΩ in the file\) for 1 dataset; read as Ω for 1 dataset \(b_0\), as no usable unit is named for it\. f read as Hz for 1 dataset \(b_0\), as no usable unit is named for it\./); assert(lines[0].snap, 'Restore stands on the line of the reading');
  assert.match(lines[1].text, /^a\.csv: /); assert.equal(lines[2].text, 'none.txt: The format was not recognised. No rows with three numbers.'); assert.equal(shown, '3 messages about this reading, see Log. The last: ' + lines[2].text);
  begin(); await C.readFiles([file('a.csv', 'freq (Hz),Zr (Ohm),Zi (Ohm)\n' + rows)], 'auto'); assert.equal(lines.length, 1); assert.equal(shown, lines[0].text);
  begin(); await C.readFiles(['p', 'q', 'r', 's'].map(n => file(n + '.csv', 'freq (Hz),Zr (kOhm),Zi\n' + rows)), 'auto'); assert.equal(lines.length, 2); assert(!/p\.csv/.test(lines[1].text.slice(0, 20))); assert.match(lines[1].text, /\. Files: p\.csv, q\.csv, r\.csv, s\.csv\.$/);
  begin(); await C.readFiles([{ name: 'big.txt', error: 'The file is too large: Chrome and Edge can hold at most 512 MB of text.' }], 'auto'); assert.deepEqual(lines.map(l => [l.text, l.kind]), [['big.txt: The file is too large: Chrome and Edge can hold at most 512 MB of text.', 'err']]);
  begin(); await C.readFiles([file('gap.csv', 'freq (Hz),Zr (Ohm),Zi (Ohm)\n' + rows + '0,1,-1\n10,x,-1\n')], 'auto'); assert(lines.some(l => l.text === 'Rows without a frequency above 0, or with a missing or non-numeric value, were skipped: gap.csv (2).'), JSON.stringify(lines));
});
await atest('what the message of a reading says of the units', async () => {
  const says = async text => { reset(); begin(); await C.readFiles([file('x.csv', text)], 'auto'); return / Z .*?\.(?= Format)/.exec(lines[0].text)[0]; };
  assert.equal(await says('freq,Zr,Zi\n' + rows), ' Z read as Ω and f as Hz, as the file names no usable unit.');
  assert.equal(await says('freq (Hz),Zr,Zi\n' + rows), ' Z read as Ω, as the file names no usable unit for it.');
  assert.equal(await says('freq,Zr (Ohm),Zi (Ohm)\n' + rows), ' Z in Ω. f read as Hz, as the file names no usable unit for it.');
  ask = { A: 0.5 }; assert.equal(await says('freq (kHz),Zr (mOhm cm2),Zi (mOhm cm2)\n' + rows), ' Z in Ω (mΩ·cm² in the file, with A = 0.5 cm²). f converted from kHz.');
  reset(); begin(); await C.readFiles([file('named.csv', 'freq (Hz),Zr (Ohm),Zi (Ohm)\n' + rows)].concat(Array.from({ length: 14 }, (_, k) => file('n' + k + '.csv', 'freq,Zr,Zi\n' + rows))), 'auto');
  assert(lines[0].text.includes(' Z in Ω for 1 dataset; read as Ω for 14 datasets (n0_0, n1_0, n2_0, n3_0, n4_0, n5_0, n6_0, n7_0, n8_0, n9_0, n10_0, n11_0 and 2 more), as no usable unit is named for it. f read as Hz for 14 datasets (n0_0,'), lines[0].text);
  reset(); begin(); await C.readFiles(['p', 'q'].map(n => file(n + '.csv', 'freq,Zr,Zi\n' + rows)), 'auto'); assert(lines[0].text.includes(' Z read as Ω and f as Hz, as no usable unit is named.'), lines[0].text);
  // the phase, the format, and a definition
  assert.equal(await says('freq/Hz,|Z|/Ohm,phase/deg\n' + pRows), ' Z in Ω.');
  assert.equal(await says('freq/Hz,|Z|/Ohm,phase\n' + pRows), ' Z in Ω. The phase names no unit and was read in degrees.');
  assert.equal(await says('freq,|Z|,phase\n' + pRows), ' Z read as Ω, f as Hz and the phase in degrees, as the file names no usable unit.');
  reset(); begin(); await C.readFiles([file('p.csv', 'freq,|Z|,phase\n' + pRows), file('q.csv', 'freq,Zr,Zi\n' + rows)], 'auto'); assert(lines[0].text.includes(' Z read as Ω and f as Hz, as no usable unit is named. The phase names no unit and was read in degrees for 1 dataset (p_0).'), lines[0].text);
  assert.equal(await says('ZPLOT2 ASCII\nEnd Comments\n1000 5 0 0 10 -5\n100 5 0 1 20 -8\n'), ' Z in Ω by the format.');
  assert.equal(await says(lab(['frequency;1000;100', 'absz;10;20', 'phasez;-0.7;-1.3'])), ' Z in Ω by the format. The phase was read in radians, as LabOne writes it.');
  assert.equal(await says('chunk;frequency;absz;phasez\n0;1000;10;-0.7\n0;100;20;-1.3\n'), ' Z read as Ω and f as Hz, as the file names no usable unit. The phase was read in radians, as LabOne writes it.');
  assert.equal(await says(lab(['frequency;1000;100', 'realz;10;20', 'imagz;-5;-8'])), ' Z in Ω by the format.');
  const told = async (o, text) => { reset(); begin(); await C.readFiles([file('x.csv', text || rows)], 'custom', def(o)); return lines.map(l => l.text); };
  assert.deepEqual(await told({}), ['Read 1 dataset (2 points) from 1 file: x. Z in Ω by the definition.']);
  assert.deepEqual(await told({ impedance_unit: 'kOhm', frequency_unit: 'kHz' }), ['Read 1 dataset (2 points) from 1 file: x. Z in Ω (kΩ in the definition). f converted from kHz.']);
  // one message for the skipped lines, that of the definition, before those on the units
  assert.deepEqual(await told({}, 'f/Hz Zr/mOhm Zi/mOhm\n' + nums), ['Read 1 dataset (2 points) from 1 file: x. Z in Ω by the definition.', 'x.csv: Skipped 1 invalid row(s); first line numbers: 1.', 'x.csv: The file gives Z in mΩ, but the definition says Ω, which was used.']);
});
// Files in Ω·cm² or Ω·cm: one question for the datasets of a reading in the same unit
const file2 = (name, unit, more) => file(name, 'freq (Hz),Zr (' + unit + '),Zi (' + unit + ')\n' + rows + (more || '')), notRead = u => 'Read the file again to give ' + (u ? 'them' : 'it') + '.';
await atest('a file in Ω·cm² asks for the electrode area, and becomes Ω', async () => {
  reset(); begin(); ask = { A: 2 }; await C.readFiles([file2('a.csv', 'Ohm cm2')], 'auto'); const [d] = S.S.datasets;
  assert.equal(asks.length, 1); assert.deepEqual([asked.title, asked.ok, asked.fields.map(f => f.key), asked.fields[0].value, asked.fields[0].positive], ['Convert Z to Ω', 'Convert', ['A'], undefined, true]);
  assert.equal(asked.intro, 'Z of a_0 is in Ω·cm², and the program works in Ω. Give the electrode area. Cancel leaves out what is in this unit.');
  assert.deepEqual([all(d.zr), all(d.zi), d.read], [[5, 10], [-2.5, -4], { unit: A, k: [0.5, 0.5], hand: false, A: 2 }]); assert.equal(S.unitNote(d), 'Z in Ω; converted from Ω·cm² with A = 2 cm²');
  assert.deepEqual(lines.map(l => l.text), ['Read 1 dataset (2 points) from 1 file: a_0. Z in Ω (Ω·cm² in the file, with A = 2 cm²). Format: table with column headers.']); assert.equal(Y.history.count() > 0, true); C.undo(); assert.equal(S.S.datasets.length, 0);
});
await atest('a file in Ω·cm asks for the area and the thickness', async () => {
  reset(); begin(); ask = { A: 2, L: 0.1 }; await C.readFiles([file2('a.csv', 'Ohm.m')], 'auto'); const [d] = S.S.datasets;
  assert.deepEqual(asked.fields.map(f => f.key), ['A', 'L']); assert.equal(asked.intro, 'Z of a_0 is in Ω·m, and the program works in Ω. Give the electrode area and the thickness. Cancel leaves out what is in this unit.');
  close(d.zr[0], 10 * 100 * 0.1 / 2, 'ρ × L / A'); assert(lines[0].text.includes(' Z in Ω (Ω·m in the file, with A = 2 cm² and L = 0.1 cm).'), lines[0].text);
});
await atest('several files: one question for each unit, none for those in Ω', async () => {
  reset(); begin(); ask = (title, fields) => fields.length === 1 ? { A: 2 } : { A: 4, L: 1 };
  await C.readFiles([file2('ohm.csv', 'kOhm'), file2('a.csv', 'Ohm cm2'), file2('r.csv', 'Ohm cm'), file2('b.csv', 'kOhm cm2')], 'auto');
  assert.deepEqual(asks.map(q => q.intro.split(',')[0] + ',' + q.intro.split(',')[1]), ['Z of 2 datasets (a_0, b_0) is in Ω·cm²', 'Z of r_0 is in Ω·cm, and the program works in Ω. Give the electrode area and the thickness. Cancel leaves out what is in this unit.'].map((t, i) => i ? t.split(',').slice(0, 2).join(',') : t));
  assert.deepEqual(S.S.datasets.map(d => [d.name, d.zr[0]]), [['ohm_0', 1e4], ['a_0', 5], ['r_0', 2.5], ['b_0', 5e3]]); assert(S.S.datasets.every(d => !('unit' in d)));
  assert.match(lines[0].text, / Z in Ω \(kΩ in the file\) for 1 dataset; in Ω \(Ω·cm² in the file, with A = 2 cm²\) for 1 dataset; in Ω \(Ω·cm in the file, with A = 4 cm² and L = 1 cm\) for 1 dataset; in Ω \(kΩ·cm² in the file, with A = 2 cm²\) for 1 dataset\./);
  reset(); begin(); await C.readFiles([file2('ohm.csv', 'kOhm')], 'auto'); assert.equal(asks.length, 0);
});
await atest('Cancel of the question leaves out the files in this unit, and reads the others', async () => {
  reset(); begin(); ask = null; await C.readFiles([file2('ohm.csv', 'Ohm'), file2('a.csv', 'Ohm cm2', '0,1,-1\n'), file2('b.csv', 'Ohm cm2')], 'auto');
  assert.deepEqual(S.S.datasets.map(d => d.name), ['ohm_0']); assert.deepEqual(lines.map(l => [l.text, l.kind]).slice(1), [['a_0, b_0 were not read, as Z is in Ω·cm² and no electrode area was given to convert it to Ω. ' + notRead(), 'warn']]);
  assert.match(lines[0].text, /^Read 1 dataset \(2 points\) from 1 file: ohm_0\. Z in Ω\./); assert.equal(shown, '2 messages about this reading, see Log. The last: ' + lines[1].text);
  // nothing else was read: nothing changes, and there is no restore point
  reset([src()]); begin(); const n = Y.history.count(); await C.readFiles([file2('r.csv', 'Ohm cm')], 'auto'); assert.equal(shown, 'r_0 was not read, as Z is in Ω·cm and no electrode area and thickness were given to convert it to Ω. ' + notRead(1)); assert.deepEqual([S.S.datasets.length, lines.length, Y.history.count()], [1, 1, n]);
  // both units, one of them given
  reset(); begin(); ask = (title, fields) => fields.length === 1 ? { A: 2 } : null; await C.readFiles([file2('a.csv', 'Ohm cm2'), file2('r.csv', 'Ohm cm')], 'auto'); assert.deepEqual(S.S.datasets.map(d => d.name), ['a_0']); assert.match(lines[1].text, /^r_0 was not read, as Z is in Ω·cm and/);
  reset(); begin(); ask = null; await C.readFiles([file2('a.csv', 'Ohm cm2'), file2('r.csv', 'Ohm cm')], 'auto'); assert.match(shown, /The last: a_0, r_0 were not read|^a_0, r_0 were not read, as Z is in Ω·cm² and Ω·cm and no electrode area and thickness were given to convert it to Ω\./);
});
await atest('numbers of no use for the area or the thickness are refused in the dialog', async () => {
  for (const [answer, by, key] of [[{ A: 1e200, L: 1e-190 }, '0.0e+0', 'A'], [{ A: 1e-190, L: 1e200 }, 'Infinity', 'L'], [{ A: 1e-61, L: 1 }, '1.0e+61', 'A']]) {
    reset(); begin(); ask = answer; await C.readFiles([file2('r.csv', 'Ohm cm')], 'auto'); assert.equal(S.S.datasets.length, 0);
    assert.deepEqual(asked.wrong, { key, text: 'Z would be multiplied by ' + by + '. Check the exponents of the numbers.' });
  }
  for (const answer of [{ A: 0, L: 1 }, { A: 1, L: -1 }]) { reset(); begin(); ask = answer; await C.readFiles([file2('r.csv', 'Ohm cm')], 'auto'); assert.equal(asked.wrong.text, 'Enter a positive number.'); assert.equal(S.S.datasets.length, 0); }
  reset(); begin(); ask = { A: 1e70 }; await C.readFiles([file2('a.csv', 'Ohm cm2')], 'auto'); assert.equal(asked.wrong.key, 'A'); begin(); ask = { A: 1e50 }; await C.readFiles([file2('a.csv', 'Ohm cm2')], 'auto'); assert.equal(asked.wrong, null); assert.equal(S.S.datasets.length, 1);
});
await atest('a definition in Ω·cm² asks as well; an unusable name of a dataset cannot become part of the page', async () => {
  reset(); begin(); ask = { A: 2 }; await C.readFiles([file('x.csv', rows)], 'custom', def({ impedance_unit: 'mOhm.cm2' })); assert.equal(asks.length, 1); assert.deepEqual(lines.map(l => l.text), ['Read 1 dataset (2 points) from 1 file: x. Z in Ω (mΩ·cm² in the definition, with A = 2 cm²).']);
  const esc = Y.ui.esc; Y.ui.esc = t => String(t).replace(/</g, '&lt;'); try { reset(); begin(); await C.readFiles([file2('<b>x.csv', 'Ohm cm2')], 'auto'); assert(asked.intro.startsWith('Z of &lt;b>x_0 is in '), asked.intro); } finally { Y.ui.esc = esc; }
});
await atest('a fit that starts while the question is open: nothing is read', async () => {
  reset([src()]); begin(); ask = () => { S.setBusy(true, 'fit'); return { A: 2 }; }; try { await C.readFiles([file2('a.csv', 'Ohm cm2')], 'auto'); } finally { S.setBusy(false); } assert.equal(S.S.datasets.length, 1); assert(lines.length > 0);
});
await atest('a dialog about the selected datasets acts on those it was opened for, and on nothing when a file read meanwhile selects others', async () => {
  const GONE = 'The selected datasets changed while the dialog was open, so nothing was done. Run the command again.', late = answer => () => { S.addDatasets([src({ name: 'late' })]); return answer; };
  const state = () => JSON.stringify(S.S.datasets.map(d => [d.name, all(d.zr), d.notes])), item = text => { for (const name of ['file', 'data', 'analysis']) { menus[name](); const it = items.find(x => x.label && x.label.startsWith(text)); if (it) return it.act(); } throw Error('no menu item ' + text); };
  for (const [text, answer] of [['Add random noise', { pct: 5, target: 'z' }], ['Spline', { n: 10 }], ['Smooth', { side: 2, deg: 1 }], ['Save data of selected', { exp: true, sep: 'tab', decimal: 'point' }], ['Label a frequency', { f: '100' }], ['Correct unit of Z', { unit: 'keep', k: 2 }]]) {
    const start = () => item(text);
    const [a] = reset([src()]); S.selectIds([a.id]); begin(); const n = Y.history.count(), was = state(); ask = late(answer); await start();
    assert.equal(shown, GONE, JSON.stringify(answer)); assert.equal(state(), JSON.stringify([['late', [10, 20, 30], []]].concat(JSON.parse(was))), 'nothing changed'); assert.equal(Y.history.count(), n); assert.equal(saved8, null);
    reset([src()]); S.selectIds([S.S.datasets[0].id]); begin(); ask = answer; await start(); assert.notEqual(shown, GONE); assert(state() !== was || saved8, 'without another file it acts: ' + JSON.stringify(answer));
  }
});
await atest('Correct unit of Z refuses numbers that are not positive or far beyond any real one, before anything changes', async () => {
  const [a] = reset([src()]); S.selectIds([a.id]); const n = Y.history.count(), same = what => assert.deepEqual([all(a.zr), a.read, a.p.R1, Y.history.count()], [[10, 20, 30], null, 10, n], what);
  for (const [answer, by, key] of [[{ unit: 'Ohm.cm', A: 1e-190, L: 1e200, k: 1 }, 'Infinity', 'L'], [{ unit: 'Ohm.cm', A: 1e200, L: 1e-190, k: 1 }, '0.0e+0', 'A'], [{ unit: 'keep', k: 1e308 }, '1.0e+308', 'k'], [{ unit: 'Ohm.cm2', A: 1e70, k: 1 }, '1.0e-70', 'A']]) {
    assert.equal(await set(answer), ''); assert.deepEqual(asked.wrong, { key, text: 'Z would be multiplied by ' + by + '. Check the exponents of the numbers.' }); same(by);
  }
  for (const answer of [{ unit: 'keep', k: 0 }, { unit: 'keep', k: -2 }, { unit: 'Ohm.cm2', A: 0, k: 1 }, { unit: 'Ohm.cm', A: 1, L: -1, k: 1 }]) { assert.equal(await set(answer), ''); assert.equal(asked.wrong.text, 'Enter a positive number.'); same(JSON.stringify(answer)); }
  await set({ unit: 'keep', k: 1e12 }); assert.equal(a.zr[0], 1e13);
});
await atest('a project whose settings cannot all be used is opened, and the Log names them', async () => {
  reset([src()]); const doc = save(); doc.settings.maxIter = 'many'; begin(); await C.readFiles([file('p.json', JSON.stringify(doc))], 'project');
  assert.match(shown, /^Opened a project with 1 dataset/); assert(lines.some(l => l.kind === 'warn' && l.text === 'Settings of the project that were not used, as this program does not know them or their values are not valid: maxIter.'), JSON.stringify(lines));
});
await atest('Undo when no restore point could be kept', async () => {
  // more than the 256 MB of restore points, without the memory for it
  class Big extends Float64Array { get byteLength() { return 3e8; } }
  const NO = ' cannot be undone: no restore point was kept, as the datasets take more than 256 MB.', EARLIER = ' “Restore” in the Log goes back to an earlier state.', undoItem = () => { menus.data(); return items.find(x => x.label && x.label.startsWith('Undo')); };
  const [a] = reset([src({ name: 'small' })]); S.selectIds([a.id]); while (Y.history.count()) Y.history.undo(); reset([src({ name: 'small' })]);
  assert.equal(Y.history.why(), 'Nothing to undo.'); Y.history.take('reading 1 file'); const [big] = S.addDatasets([src({ name: 'big' })]); big.f = Big.from([1, 2, 3]); assert.equal(Y.history.why(), '');
  begin(); assert.equal(Y.history.take('negate Zi'), null); assert.deepEqual(lines.map(l => l.text), ['No restore point is kept, so changes cannot be undone: the datasets take more than 256 MB. Delete those that are not needed, or work on part of them at a time.']);
  assert.equal(Y.history.why(), 'The last change (negate Zi)' + NO + EARLIER); begin(); C.undo(); assert.equal(shown, 'The last change (negate Zi)' + NO + EARLIER); assert.equal(lines[0].kind, 'warn'); assert.equal(S.S.datasets.length, 2, 'the file read before is still there'); assert.equal(undoItem().off, shown);
  // a deletion that is not confirmed changes nothing: Undo says what it said before
  const asks = Y.ui.confirm; Y.ui.confirm = async () => false; S.selectIds([S.S.datasets[1].id]); await C.deleteDatasets(); assert.equal(S.S.datasets.length, 2); assert.equal(Y.history.why(), 'The last change (negate Zi)' + NO + EARLIER);
  Y.ui.confirm = async () => true; S.selectIds([big.id]); await C.deleteDatasets(); Y.ui.confirm = asks; assert.equal(S.S.datasets.length, 1); assert.equal(Y.history.why(), 'The last change (delete datasets)' + NO + EARLIER);
  // the next change has one again, and Undo takes back that one only
  Y.history.take('mask'); S.S.datasets[0].mask[0] = 1; assert.equal(Y.history.why(), ''); C.undo(); assert.equal(S.S.datasets[0].mask[0], 0); assert.equal(S.S.datasets.length, 1);
  assert.equal(Y.history.why(), 'The last change (delete datasets)' + NO + EARLIER); begin(); C.undo(); assert.equal(shown, 'The last change (delete datasets)' + NO + EARLIER); assert.equal(S.S.datasets.length, 1, 'the change before the deletion stays');
});
await atest('projects: any order of the keys, and a damaged file', async () => {
  reset([src({ name: 'mine' })]); const doc = save(), other = JSON.stringify(Object.fromEntries(Object.entries(doc).reverse())); assert(other.indexOf('yappari-js-project') > 400);
  reset(); begin(); await C.readFiles([file('p.json', other)], 'auto'); assert.deepEqual(S.S.datasets.map(d => d.name), ['mine']);
  begin(); await C.readFiles([file('p.json', JSON.stringify(doc).slice(0, -40))], 'auto'); assert.deepEqual(lines.map(l => l.text), ['p.json: The project file is incomplete or damaged. Copy it again, or open an earlier one.']);
  for (const text of ['freq/Hz,Zr/Ohm,Zi/Ohm\n1000,10,-5', 'hello', '<definition/>', '7 8']) { begin(); await C.readFiles([file('data.csv', text)], 'project'); assert.equal(shown, 'data.csv: This is not a project file. Read data files with File, Auto: detect the format.', text); }
  for (const text of ['', ' \n', '{', '{"format":"yappari-js-project"']) { begin(); await C.readFiles([file('p.json', text)], 'project'); assert.match(shown, /incomplete or damaged/, text); }
  begin(); await C.readFiles([file('s.json', W.settingsJSON(S.S.settings, {}))], 'project'); assert.equal(shown, 's.json: This is a file of settings, not a project. Open it with Load settings, in Settings.');
  begin(); doc.version = 5; await C.readFiles([file('new.json', JSON.stringify(doc))], 'project'); assert.equal(shown, 'new.json: It has the project version 5, and this program reads version 4 only. Open it in the version of the program that saved it. To go on here, save its data there (Save data, in the menu File or Data) and read that file. If its headings give Z in Ohm.cm2 or Ohm.cm, read it with File, Table with column headers, which asks for the electrode area.'); assert.equal(S.S.datasets.length, 1);
});
await atest('a project replaces only the datasets it asked about: a file that finishes reading behind the question is asked about, too', async () => {
  reset([src({ name: 'x' })]); const doc = JSON.stringify(save()), was = Y.ui.confirm, names = () => S.S.datasets.map(d => d.name); let sure = [], said = [];
  Y.ui.confirm = async m => { said.push(m.split(' in memory')[0]); if (said.length === 1 && sure.length > 1) S.addDatasets([src({ name: 'late' })]); return sure.shift(); };
  const open = async (...answers) => { sure = answers; said = []; reset([src({ name: 'mine' })]); begin(); await C.readFiles([file('p.json', doc)], 'project'); return names(); };
  try {
    assert.deepEqual([await open(true), said.length], [['x'], 1]); assert.deepEqual([await open(false), said.length], [['mine'], 1]); assert.deepEqual([await open(true, true), said.length], [['x'], 2]);
    assert.deepEqual([await open(true, false), said], [['late', 'mine'], ['Opening a project replaces the 1 dataset', 'Opening a project replaces the 2 datasets']]);
    reset(); said = []; await C.readFiles([file('p.json', doc)], 'project'); assert.deepEqual([names(), said], [['x'], []], 'nothing to replace');
  } finally { Y.ui.confirm = was; }
});
await atest('Undo of opening a project brings back the mode, the Log and the limits of the views', async () => {
  reset([src({ name: 'theirs' }), src()]); S.setFitMode('global'); assert.equal(store8.get('yappari.fitmode'), '"global"'); kept = [{ t: 't', kind: 'ok', msg: 'theirs' }];
  const doc = JSON.stringify(save({ fitMode: 'global', log: [{ t: '2026-12-26T10:00:00.000Z', kind: 'ok', msg: 'theirs' }] }));
  for (const other of ['"single"', '"global"']) for (const back of ['undo', 'restore', 'earlier']) {
    S.setFitMode('single'); store8.set('yappari.fitmode', other);            // what another window of the program chose last says nothing about this one
    reset([src({ name: 'mine' })]); kept = [{ t: 't', kind: 'ok', msg: 'mine' }]; const early = Y.history.take('noise'); begin();
    await C.readFiles([file('p.json', doc)], 'project'); assert.equal(S.S.fitMode, 'global'); assert.equal(S.load('fitmode'), 'global'); assert.deepEqual(kept.map(e => e.msg), ['theirs']); const id = lines[0].snap; assert(id);
    if (back === 'undo') Y.history.undo(); else Y.history.restore(back === 'restore' ? id : early);
    assert.equal(S.S.datasets[0].name, 'mine'); assert.equal(S.S.fitMode, 'single', back); assert.equal(S.load('fitmode'), 'single', back); assert.deepEqual(kept.map(e => e.msg), ['mine'], back);
    if (back !== 'undo') { Y.history.undo(); assert.equal(S.S.fitMode, 'global', back + ' undone'); assert.deepEqual(kept.map(e => e.msg), ['theirs'], back + ' undone'); }
  }
  // the settings alone (Load or Reset settings) leave the mode as it is
  S.setFitMode('global'); Y.history.take('reset settings', { settings: true }); S.setFitMode('single'); Y.history.undo(); assert.equal(S.S.fitMode, 'single');
  // a project saved in this window holds its mode, not that of the last window that chose one
  S.setFitMode('global'); store8.set('yappari.fitmode', '"single"'); begin(); await run('file', 'Save project'); assert.equal(JSON.parse(saved8.text).fitMode, 'global'); S.setFitMode('single');
  // the start takes the last one; a value of no use is Individual
  [['"global"', 'global'], ['"single"', 'single'], ['"x"', 'single'], ['{', 'single'], [null, 'single']].forEach(([was, now]) => { if (was) store8.set('yappari.fitmode', was); else store8.delete('yappari.fitmode'); S.restore(); assert.equal(S.S.fitMode, now, String(was)); });
  S.setModel(Y.circuit.parse('R(RC)'), { limits: {}, shared: {}, quiet: true });
});
await atest('the views get new limits when the scale of Z changes, also with Undo, and keep them otherwise', async () => {
  const [a] = reset([src(), src()]); S.selectIds([a.id]); await set({ unit: 'Ohm.cm2', A: 0.01, k: 1 }); assert.equal(framed, 1); framed = 0; Y.history.undo(); assert.equal(framed, 1, 'undone');
  framed = 0; Y.history.take('mask'); S.S.datasets[0].mask[0] = 1; Y.history.undo(); assert.equal(framed, 0, 'mask undone');
});
await atest('Correct unit of Z: the units offered, and what it says', async () => {
  const none = { f: '', z: '', phase: '' }; let [a, b] = reset([src({ given: none }), src({ given: none })]); S.selectIds([a.id]); const field = k => asked.fields.find(f => f.key === k);
  // the values stay the same: no new limits of the views
  assert.equal(await set({ unit: 'Ohm', k: 1 }), 'Corrected the unit of 1 dataset. Z in Ω; unit set by hand, the values read are in Ω. The values stay the same.'); assert.equal(framed, 0);
  assert.deepEqual(asked.fields.map(f => f.key), ['unit', 'A', 'L', 'k']); assert.equal(asked.title, 'Correct unit of Z'); assert.equal(field('unit').value, 'keep'); assert.deepEqual(field('unit').options[0], ['keep', 'Ω (no change)']); assert.equal(field('k').value, 1); ['A', 'L', 'k'].forEach(k => assert.equal(field(k).positive, true, k));
  const units = field('unit').options.slice(1); assert.deepEqual(units.map(u => u[1]), ['Ω', 'kΩ', 'MΩ', 'mΩ', 'μΩ', 'Ω·cm²', 'kΩ·cm²', 'MΩ·cm²', 'mΩ·cm²', 'Ω·m²', 'Ω·cm', 'kΩ·cm', 'MΩ·cm', 'mΩ·cm', 'Ω·m']);
  // the area and the thickness are asked for with the units that need them
  units.forEach(([name]) => { const u = U.parse(name), needs = k => field(k).when.split(':')[1].split(',').includes(name); assert(u && u.q === 'z', name); assert.deepEqual([needs('A'), needs('L')], [u.unit !== O, u.unit === L], name); }); assert(!/keep/.test(field('A').when));
  // a headerless file in kΩ; again the same; and a second time in another unit, which starts from the numbers of the file
  assert.equal(await set({ unit: 'kOhm', k: 1 }), 'Corrected the unit of 1 dataset. Z in Ω; unit set by hand, the values read are in kΩ. The parameters were converted as well.'); assert.deepEqual([all(a.zr), a.p.R1, framed, b.zr[0]], [[1e4, 2e4, 3e4], 1e4, 1, 10]);
  assert.equal(await set({ unit: 'kOhm', k: 1 }), 'The selected datasets are already read this way, so nothing changed.'); assert.equal(await set({ unit: 'keep', k: 1 }), shown); assert.deepEqual([a.zr[0], framed], [1e4, 0]); assert.deepEqual(field('unit').options[0], ['keep', 'kΩ (no change)']);
  await set({ unit: 'mOhm', k: 1 }); close(a.zr[0], 0.01, 'mΩ'); assert.match(shown, /the values read are in mΩ\. The parameters were converted as well\.$/);
  // a headerless file in Ω·cm² or Ω·cm: with A, and L
  assert.equal(await set({ unit: 'Ohm.cm2', A: 0.5, k: 1 }), 'Corrected the unit of 1 dataset. Z in Ω; unit set by hand, the values read are in Ω·cm², converted with A = 0.5 cm². The parameters were converted as well.'); close(a.zr[0], 20, 'Ω·cm²'); close(a.p.R1, 20, 'R1');
  await set({ unit: 'keep', A: 2, k: 1 }); close(a.zr[0], 5, 'another area'); assert.equal(field('A').value, 0.5, 'the area it had'); assert.match(field('A').when, /,keep$/);
  assert.equal(await set({ unit: 'Ohm.cm', A: 2, L: 0.1, k: 3 }), 'Corrected the unit of 1 dataset. Z in Ω; unit set by hand, the values read are in Ω·cm, converted with A = 2 cm² and L = 0.1 cm; multiplied by the correction factor 3. The parameters were converted as well.'); close(a.zr[0], 1.5, 'Ω·cm × 3');
  await set({ unit: 'Ohm', k: 1 }); a.zr.forEach((v, i) => close(v, [10, 20, 30][i], 'Ω')); assert.deepEqual(a.read, { unit: O, k: [1, 1], hand: true }); assert.deepEqual([field('A').value, field('L').value, field('k').value], [2, 0.1, 3]);
  // Undo, without a circuit, and Cancel
  Y.history.undo(); assert.deepEqual([S.S.datasets[0].read.factor, S.S.datasets[0].read.L], [3, 0.1]); const n = Y.history.count(), was = shown; ask = null; await run('data', 'Correct unit of Z'); assert.equal(shown, ''); assert.equal(Y.history.count(), n);
  [a] = reset([src()]); S.selectIds([a.id]); S.setModel(null, { quiet: true }); assert.equal(await set({ unit: 'kOhm', k: 1 }), 'Corrected the unit of 1 dataset. Z in Ω; unit set by hand, the values read are in kΩ.'); S.setModel(Y.circuit.parse('R(RC)'), { limits: {}, shared: {}, quiet: true });
});
await atest('Correct unit of Z: parameters that leave their limits are told, and the limits stay', async () => {
  const [a, b] = reset([src(), src()]); S.selectIds([a.id, b.id]); S.setLimit('R1', 'max', 500); assert.equal(await set({ unit: 'kOhm', k: 1 }), 'Corrected the unit of 2 datasets. Z in Ω; unit set by hand, the values read are in kΩ. The parameters were converted as well. Parameters of 2 datasets are now outside their limits: adjust the limits in Settings, or a fit with limits starts those parameters from the limit.');
  assert.equal(lines[0].kind, 'warn'); assert.deepEqual(S.S.model.limits.R1, { min: 1e-7, max: 500 });
});
await atest('Correct unit of Z: several datasets that were read in different ways', async () => {
  const make = () => { const l = reset([from('Ω·cm²', 1, { A: 2 }, { name: 'a' }), from('kΩ', 1e3, {}, { name: 'b', zr: [1e4, 2e4, 3e4] }), src({ name: 'c', given: { f: '', z: '', phase: '' }, factor: 2 })]); S.selectIds(l.map(d => d.id)); return l; }, field = k => asked.fields.find(f => f.key === k);
  let [a, b, c] = make(); const zr = () => [a, b, c].map(d => +d.zr[0].toPrecision(12)); assert.deepEqual(zr(), [5, 1e4, 10]);
  // nothing chosen: every dataset stays as it is
  assert.equal(await set({ unit: 'keep', how: 'keep' }), 'The selected datasets are already read this way, so nothing changed.'); assert.deepEqual(asked.fields.map(f => f.key), ['unit', 'A', 'L', 'how', 'k']); assert.deepEqual(field('unit').options[0], ['keep', 'Ω·cm², kΩ, Ω (no change)']); assert.equal(field('k').when, 'how:one');
  // one unit for all, and each keeps its factor; the area that differs is empty
  assert.equal(field('A').value, null); assert.equal(await set({ unit: 'Ohm', how: 'keep' }), 'Corrected the unit of 3 datasets. The parameters were converted as well.'); assert.deepEqual(zr(), [10, 10, 10]); assert.deepEqual([a, b, c].map(d => d.read.factor), [undefined, undefined, 2]);
  [a, b, c] = make(); await set({ unit: 'keep', how: 'one', k: 3 }); assert.deepEqual(zr(), [15, 3e4, 15]); assert.equal(S.unitNote(a), 'Z in Ω; converted from Ω·cm² with A = 2 cm²; multiplied by the correction factor 3');
  // two areas, set to one
  [a, b] = reset([from('Ω·cm²', 1, { A: 2 }), from('Ω·cm²', 1, { A: 4 })]); S.selectIds([a.id, b.id]); await set({ unit: 'Ohm.cm2', A: 5, k: 1 }); assert.deepEqual([a.zr[0], b.zr[0]], [2, 2]); await set({ unit: 'keep', k: 1, A: 1 }); assert.equal(field('A').value, 5); assert.deepEqual([a.zr[0], b.zr[0]], [10, 10]);
  // a wrong prefix, corrected for both at once: each keeps its own area. The field for one area is there when the user chooses it
  [a, b] = reset([from('Ω·cm²', 1, { A: 2 }), from('Ω·cm²', 1, { A: 4 })]); S.selectIds([a.id, b.id]); await set({ unit: 'mOhm.cm2', howA: 'keep', k: 1 }); close(a.zr[0], 0.005, 'A = 2'); close(b.zr[0], 0.0025, 'A = 4'); assert.deepEqual([a.read.A, b.read.A], [2, 4]);
  assert.deepEqual(asked.fields.map(f => f.key), ['unit', 'howA', 'A', 'L', 'k']); assert.deepEqual(field('howA').options, [['keep', 'Keep that of each dataset (they differ)'], ['one', 'The same for all']]); assert.equal(field('A').when, field('howA').when + '&howA:one'); assert.match(field('howA').when, /^unit:.*,keep$/); assert(!/keep/.test(field('L').when));
  await set({ unit: 'Ohm.cm', howA: 'keep', L: 0.1, k: 1 }); assert.deepEqual([a, b].map(d => [+d.zr[0].toPrecision(9), d.read.A, d.read.L]), [[0.5, 2, 0.1], [0.25, 4, 0.1]]);
  // only one has an area: the other needs one, so there is nothing to keep
  [a, b] = reset([from('Ω·cm²', 1, { A: 2 }), src()]); S.selectIds([a.id, b.id]); await set({ unit: 'Ohm.cm2', A: 5, k: 1 }); assert.deepEqual([asked.fields.map(f => f.key), a.zr[0], b.zr[0]], [['unit', 'A', 'L', 'k'], 2, 2]);
});
await atest('Correct unit of Z: the results of a global fit stay only when all its datasets are corrected by the same factor', async () => {
  // a, b and c were fitted together, d and e together, f on its own
  const fit = (list, more) => { const ids = list.map(d => d.id); list.forEach(d => { d.stats = Object.assign({ ok: true, chi2w: 1, chi2red: 1, se: {}, bound: {}, weight: 'mod2' }, more ? { global: true, globalIds: ids } : {}); }); };
  const make = () => { const l = reset(['a', 'b', 'c', 'd', 'e', 'f'].map(name => src({ name }))); fit(l.slice(0, 3), true); fit(l.slice(3, 5), true); fit(l.slice(5)); return l; };
  const with8 = async (names, answer, before) => { const l = make(); if (before) before(l); S.selectIds(l.filter(d => names.includes(d.name)).map(d => d.id)); await set(answer); return S.S.datasets.filter(d => d.stats).map(d => d.name).sort().join(''); };
  const said8 = n => ' The global fit results of ' + n + ' dataset' + (n > 1 ? 's' : '') + ' were cleared, as not all datasets of the fit were corrected by the same factor.';
  assert.equal(await with8('a', { unit: 'kOhm', k: 1 }), 'def', 'those of b and c go, too, which were not selected'); assert(shown.includes(said8(3)), shown); assert(S.S.datasets.every(d => d.p.R1 === (d.name === 'a' ? 1e4 : 10)), 'the parameters stay');
  C.undo(); assert(S.S.datasets.every(d => d.stats), 'Undo brings the results back');
  assert.equal(await with8('abc', { unit: 'kOhm', k: 1 }), 'abcdef'); assert(!shown.includes('cleared'), shown); assert.equal(await with8('abcd', { unit: 'keep', k: 3 }), 'abcf'); assert(shown.includes(said8(2)), shown);
  assert.equal(await with8('f', { unit: 'kOhm', k: 1 }), 'abcdef', 'a fit of one dataset follows'); assert.equal(await with8('a', { unit: 'Ohm', k: 1 }), 'abcdef', 'the values stay the same');
  // a dataset deleted since does not count; and the same new area for datasets that had different ones is not the same factor
  assert.equal(await with8('ab', { unit: 'keep', k: 2 }, l => S.removeDatasets([l[2].id])), 'abdef');
  assert.equal(await with8('de', { unit: 'Ohm.cm2', A: 3, k: 1 }, l => S.correctReadUnit(l[3], null, { factor: 2 })), 'abcde'.slice(0, 3) + 'f');
});
await atest('Correct unit of Z: a file read twice stays the same file', async () => {
  // read as Ω and corrected, or read in the right unit: the same numbers and the same parameters
  reset(); ask = { A: 0.5 }; await C.readFiles([file('n.csv', 'freq,Zr,Zi\n' + rows)], 'auto'); const [x] = S.S.datasets; S.selectIds([x.id]); await set({ unit: 'mOhm.cm2', A: 0.5, k: 1 }); ask = { A: 0.5 }; await C.readFiles([file2('n.csv', 'mOhm cm2')], 'auto'); const y = S.S.datasets[0];
  ['zr', 'zi'].forEach(k => x[k].forEach((v, i) => close(v, y[k][i], k))); assert.notEqual(x, y); assert.deepEqual(x.read.k, y.read.k);
});
await atest('average: what its values are said to be', async () => {
  const kOhm = { given: { f: 'Hz', z: 'kΩ', phase: '' }, scale: [1e3, 1e3] };
  let l = reset([src(kOhm), src(kOhm)]); S.selectIds(l.map(d => d.id)); assert.equal(C.why('average'), ''); await run('data', 'Average'); assert.equal(S.S.datasets[0].name, 'average'); assert.equal(S.S.datasets.length, 3);
  // read in different ways: every Z is in Ω, so they can be averaged
  l = reset([from('Ω·cm²', 1, { A: 2 }), src(kOhm)]); S.selectIds(l.map(d => d.id)); await run('data', 'Average'); const m = S.S.datasets[0]; close(m.zr[0], (5 + 10) / 2, 'mean'); assert.equal(S.unitNote(m), 'Z in Ω');
});
await atest('fits: datasets that were read in different units go together', async () => {
  const done = { ok: true, chi2red: 1, chi2w: 1e-4, n: 3, r2: 1, iter: 3, msg: 'converged' }, weight = S.S.settings.weight; S.S.settings.weight = 'mod2';
  S.S.thorough = false;                                    // this pool gives one result for every fit: nothing to search (the search: run_search_tests.js)
  Y.pool = { fitMany: list => ({ promise: Promise.resolve(list.map(() => done)), stopped: () => false, cancel() {} }),
             globalFit: job => ({ global: true, promise: Promise.resolve({ ...done, nShared: 0, nLocal: 6, sets: job.sets.map(s => ({ id: s.id, p: s.p, chi2w: 1e-4, n: 3, chi2red: 1, r2: 1, se: [1, 1, 1], atBound: [] })) }) }) };
  const l = reset([src(), from('Ω·cm²', 1, { A: 2 })]); S.selectIds(l.map(d => d.id)); S.setLimit('R1', 'max', 500); begin(); await C.fitSelected(); assert.equal(lines.length, 1, JSON.stringify(lines)); assert(shown.startsWith('Fitted '), shown);
  mode = 'global'; assert.equal(C.why('fit'), ''); begin(); await C.globalFit(); assert(!lines.some(l => l.kind === 'warn' || l.kind === 'err'), JSON.stringify(lines)); assert(shown.startsWith('Global fit of 2 datasets'), shown); mode = 'single'; S.S.settings.weight = weight; S.S.thorough = true;
});
await atest('Save data: a text too long for the browser is told', async () => {
  const l = reset([src()]), text = W.dataText; S.selectIds([l[0].id]); ask = { exp: true, calc: false, contrib: false, drt: false, sep: 'tab', decimal: 'point' };
  await run('file', 'Save data'); assert.match(saved8.text, /freq\/Hz\tZr\/Ohm\tZi\/Ohm/); assert.equal(shown, 'Saved the data of 1 dataset, Z in Ω.');
  W.dataText = () => { throw new RangeError('Invalid string length'); }; try { await run('file', 'Save data'); } finally { W.dataText = text; }
  assert.equal(shown, 'The data were not saved: the text is longer than 512 MB, the longest that Chrome and Edge can hold. Save fewer datasets or columns at a time.'); assert.equal(saved8, null);
});

await atest('manual: every message of the program about units is in the table, and every one of the table is said', async () => {
  const bad = save(); bad.units.Z = 'Ohm.cm2'; await C.readFiles([file('p.json', JSON.stringify(bad))], 'project');
  assert.deepEqual(byProgram.filter(m => !Array.from(told8).some(t => m.rx.test(t))).map(m => m.text), []);
  const units = Array.from(told8).filter(t => /Ω|\bunit|\barea\b|normaliz/.test(t) && !messages.some(m => m.rx.test(t)));
  // these say what was done, or what a reader of a file told, which the test of the readers compares
  assert.deepEqual(units.filter(t => !/^(Read \d|Undone: |Corrected the unit of|Global fit of|Saved the data of|Opened a project|\d+ messages about|The selected datasets are already read this way)/.test(t) && !Array.from(said).some(s => t.includes(s.replace(/^[^:]*: /, '').slice(0, 60)))), []);
});

console.log(checks - failed + ' of ' + checks + ' unit checks passed.');
if (failed) process.exitCode = 1;
})();
