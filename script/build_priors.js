#!/usr/bin/env node
/* Builds catalog/priors.txt from the table of circuits found in papers.
 *
 *   node script/build_priors.js            reads catalog/prior_sources.tsv and the catalogue, writes catalog/priors.txt
 *   node script/build_priors.js --check    also tests the rules on circuits left out of their fit (5 parts)
 *   --sources <file>, --out <file>         other files than these two
 *
 * It then writes catalog/bundle.js, the copy for a page opened from disk (script/build_bundle.js), unless --out names another file.
 *
 * catalog/prior_sources.tsv: circuit <TAB> number of papers <TAB> kind (text, list, review, drawing, library) <TAB> DOI, PMC id or other source <TAB> note.
 * For the kind drawing the number is that of circuits a program recognised in figures, not of papers.
 *
 * Weights
 *   listed circuit    the number of different papers that use or recommend it, plus half the number of drawings of it (a paper
 *                     with a readable drawing has 1.5 of them on average, and 74 % were read correctly). The program misreads
 *                     some circuits in the same way each time, so drawings add at most as much as the papers do.
 *                     0.5 if only a program or library offers it, or only drawings show it.
 *   other circuits    base weight of the number of elements × one factor per structural feature (Y.modelRank.structure).
 *     factors: log-linear model of which catalogue circuits occur in papers, P(circuit | n) = exp(θ·features) / Z(n), fitted
 *              by maximum likelihood with a normal prior (sd 2) on θ; every circuit found counts once.
 *     base:    Good-Turing: all circuits of n elements not seen so far have together the weight of those seen exactly once.
 *     A circuit that is not listed never weighs more than one that only a library offers (unlisted max).
 */
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm'), root = path.join(__dirname, '..');
for (const f of ['namespace', 'elements', 'circuit', 'modelrank']) vm.runInThisContext(fs.readFileSync(path.join(root, 'js/core', f + '.js'), 'utf8'));
const M = Y.modelRank, SD = 2, MAXN = 7, LIBRARY = 0.5, DRAWING = 0.5;
const RULES = ['R', 'L', 'W', 'no_series_R', 'C_beside_C', 'L_parallel', 'parallel_without_C'];
const option = (name, other) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : other; };
const canon = code => M.canon(Y.circuit.parse(code, { number: false }));
// a code in the usual order: L and R first, then the groups; Q or C first in a group with branches
function pretty(n, top) {
  if (n.t === 'e') return n.k;
  const simple = n.c.every(x => x.t === 'e'), ord = n.t === 's' ? 'L R * Q C W Wo Ws G HN' : simple ? 'R Q C L W Wo Ws G HN' : 'Q C R L W Wo Ws G HN *', o = ord.split(' ');
  const parts = n.c.map(x => ({ k: x.t === 'e' ? x.k : '*', s: pretty(x) })).sort((a, b) => o.indexOf(a.k) - o.indexOf(b.k) || a.s.length - b.s.length || (a.s < b.s ? -1 : 1));
  const s = parts.map(x => x.s).join('');
  return n.t === 'p' ? '(' + s + ')' : top ? s : '[' + s + ']';
}

// ---- papers per circuit
const table = {};
fs.readFileSync(option('--sources', path.join(root, 'catalog/prior_sources.tsv')), 'utf8').split(/\r?\n/).forEach((line, i) => {
  if (!line.trim() || line[0] === '#') return;
  const [code, n, kind, src, note = ''] = line.split('\t'), key = canon(code), c = table[key] = table[key] || { code: pretty(Y.circuit.parse(key, { number: false }), true), kinds: {}, seen: new Set(), n: 0, drawn: 0, src: [] };
  if (!(Number(n) >= 1) || !['text', 'list', 'review', 'drawing', 'library'].includes(kind)) throw new Error('prior_sources.tsv line ' + (i + 1) + ': ' + line);
  if (kind === 'library') { c.library = src; return; }
  const id = (src || line).toLowerCase();
  if (c.seen.has(id)) return;                                              // the same paper in two lists
  c.seen.add(id); c[kind === 'drawing' ? 'drawn' : 'n'] += Number(n); c.kinds[kind] = (c.kinds[kind] || 0) + Number(n);
  c.src.push({ kind, src, note: note || '' });
});
const list = Object.keys(table).map(key => { const c = table[key], f = M.structure(Y.circuit.parse(key, { number: false })); return Object.assign(c, { key, f, weight: c.n + Math.min(c.n, Math.round(c.drawn * DRAWING)) || LIBRARY }); });
list.sort((a, b) => b.weight - a.weight || a.f.elements - b.f.elements || (a.key < b.key ? -1 : 1));

// ---- structure of the catalogue: number of circuits with each combination of features, listed ones apart
const cat = {};
for (let n = 1; n <= MAXN; n++) {
  const g = cat[n] = {};
  for (const line of fs.readFileSync(path.join(root, 'catalog/models_' + n + '_elements.txt'), 'utf8').split(/\r?\n/)) {
    if (!line.trim()) continue;
    const t = Y.circuit.parse(line, { number: false }), f = M.structure(t), x = RULES.map(r => f[r]), k = x.join();
    const q = g[k] = g[k] || { x, all: 0, unlisted: 0 };
    q.all++; if (!table[M.canon(t)]) q.unlisted++;
  }
}
// ---- factors
const types = list.filter(c => c.n && c.f.elements >= 2 && c.f.elements <= MAXN).map(c => ({ n: c.f.elements, x: RULES.map(r => c.f[r]), count: c.n }));
const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0), d = RULES.length;
function solve(A, b) {
  const m = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < d; c++) {
    let p = c; for (let r = c; r < d; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    [m[c], m[p]] = [m[p], m[c]];
    for (let r = 0; r < d; r++) if (r !== c) { const f = m[r][c] / m[c][c]; for (let k = c; k <= d; k++) m[r][k] -= f * m[c][k]; }
  }
  return m.map((r, i) => r[d] / r[i]);
}
function fit(T) {
  const th = new Array(d).fill(0);
  for (let it = 0; it < 100; it++) {
    const g = th.map(v => -v / SD / SD), H = th.map((_, i) => th.map((_, j) => i === j ? 1 / SD / SD : 0));
    for (let n = 2; n <= MAXN; n++) {
      const t = T.filter(a => a.n === n); if (!t.length) continue;
      let Z = 0; const m = th.map(() => 0), S = th.map(() => th.map(() => 0));
      for (const q of Object.values(cat[n])) { const w = q.all * Math.exp(dot(th, q.x)); Z += w; for (let i = 0; i < d; i++) { m[i] += w * q.x[i]; for (let j = 0; j < d; j++) S[i][j] += w * q.x[i] * q.x[j]; } }
      for (let i = 0; i < d; i++) { for (const a of t) g[i] += a.x[i] - m[i] / Z; for (let j = 0; j < d; j++) H[i][j] += t.length * (S[i][j] / Z - m[i] * m[j] / Z / Z); }
    }
    const s = solve(H, g).map(v => Math.max(-1, Math.min(1, v)));
    s.forEach((v, i) => { th[i] += v; });
    if (Math.max(...s.map(Math.abs)) < 1e-9) break;
  }
  return th;
}
const sum = (n, th, what) => Object.values(cat[n]).reduce((s, q) => s + q[what] * Math.exp(dot(th, q.x)), 0);
const theta = fit(types), factor = theta.map(v => Number(Math.exp(v).toPrecision(2))), lnf = factor.map(Math.log);
const base = {};
for (let n = 1; n <= MAXN; n++) {
  const once = types.filter(t => t.n === n && t.count === 1).length || 0.5;      // no circuit seen once: as if half a one
  base[n] = Number((once / sum(n, lnf, 'unlisted')).toPrecision(2));
}
if (process.argv.includes('--check')) {
  let rules = 0, flat = 0;
  for (let k = 0; k < 5; k++) {
    const th = fit(types.filter((_, i) => i % 5 !== k));
    types.filter((_, i) => i % 5 === k).forEach(t => { rules += dot(th, t.x) - Math.log(sum(t.n, th, 'all')); flat -= Math.log(sum(t.n, th.map(() => 0), 'all')); });
  }
  console.log('circuits left out of the fit: mean ln P with the rules ' + (rules / types.length).toFixed(2) + ', all circuits of a size equal ' + (flat / types.length).toFixed(2));
}

// ---- file
const papers = new Set(); list.forEach(c => c.seen.forEach(s => papers.add(s)));
const head = fs.readFileSync(path.join(__dirname, 'priors_header.txt'), 'utf8').replace(/\r\n/g, '\n')
  .replace('{circuits}', list.length).replace('{papers}', papers.size).trimEnd();
const out = [head, '#', '# Circuits that are not listed: weight by number of elements, times the factors of the rules', 'default\t' + base[MAXN]];
out.push('unlisted\tmax\t' + LIBRARY);
for (let n = 1; n <= MAXN; n++) out.push('unlisted\t' + n + '\t' + base[n]);
const why = { R: 'each resistor', L: 'each inductor', W: 'each diffusion element (W, Wo, Ws, G)', no_series_R: 'no resistor in series with the whole circuit',
  C_beside_C: 'each C or Q directly in series or in parallel with another one', L_parallel: 'each L that is a parallel branch of its own, except (LR)',
  parallel_without_C: 'each parallel group without a branch that is a single C, Q or L' };
RULES.forEach((r, i) => out.push('rule\t' + r + '\t' + factor[i] + '\t' + why[r]));
let size = null;
const bands = [[20, 'weight above 20'], [5, 'weight 6 to 20'], [1, 'weight 2 to 5'], [0.9, 'one paper'], [0, 'found only in programs, libraries or automatically read drawings']];
for (const c of list) {
  const b = bands.find(x => c.weight > x[0]);
  if (b[1] !== size) { size = b[1]; out.push('#', '# Listed circuits: ' + size); }
  const n = ['text', 'list', 'review', 'drawing'].filter(k => c.kinds[k]).map(k => k + ' ' + c.kinds[k]);
  const doi = c.src.filter(s => /^10\./.test(s.src)).slice(0, 3).map(s => 'doi:' + s.src), pmc = doi.length ? [] : c.src.slice(0, 2).map(s => s.src);
  out.push(['circuit', c.code, c.weight, [n.join(', ') || 'library: ' + c.library, [...doi, ...pmc].join(' ')].filter(Boolean).join('; ')].join('\t'));
}
fs.writeFileSync(option('--out', path.join(root, 'catalog/priors.txt')), out.join('\n') + '\n');
if (process.argv.indexOf('--out') < 0) require('./build_bundle.js');
console.log(list.length + ' circuits, ' + papers.size + ' papers; factors ' + RULES.map((r, i) => r + ' ' + factor[i]).join(', ') + '; base ' + JSON.stringify(base));
