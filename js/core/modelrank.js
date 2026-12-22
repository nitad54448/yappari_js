/*  Bayesian ranking of the model search (DOM-free, also used by the Node tests).
 *
 *  Posterior of a circuit M given the spectrum D:  P(M | D) ∝ P(D | M) P(M)
 *    P(M)      literature prior: the weight of the circuit in catalog/priors.txt (editable; about the number of papers that
 *              use it). A circuit that is not listed gets the weight of its number of elements (unlisted lines) times a
 *              factor for each structural feature (rule lines, see structure), or the default weight without such lines.
 *    P(D | M)  evidence, Laplace approximation at the fitted optimum θ* (natural coordinates: ln p for parameters that span
 *              decades, p for n, α, β):
 *                ln P(D|M) ≈ ln L(θ*) + ln π(θ*) + (k/2) ln 2π − ½ ln det(JᵀJ / s² + Σπ⁻¹)
 *              Weighted residuals as in the fit. With measured σ: ln L = −χ²/2 (s² = 1). Otherwise the common noise scale
 *              is integrated out (Jeffreys prior): ln L = −(m/2) ln χ²w, s² = χ²w / m (m = 2N; constants common to all
 *              circuits are dropped and χ²w is divided by the weighted data energy, so the result does not depend on units).
 *              π: independent priors per parameter (priors.txt): log-normal for R, C, L, Q, Aw, B, τ, centred on the values
 *              the measured window can show (frequencies and |Z| of the data), k standard deviations to either end; normal
 *              for n, α, β. A parameter the data do not determine costs little and gains nothing; a sharply determined one
 *              costs ln(prior width / posterior width): the Occam factor that replaces the k ln m of BIC.
 *              Residuals that vary smoothly with frequency (a systematic misfit) are not independent, and counting each point
 *              would let any circuit that follows the misfit a little better win by hundreds of ln units, whatever its prior.
 *              So ln L and JᵀJ are multiplied by share = (1 − ρ) / (1 + ρ), the fraction of independent points of a series
 *              with the correlation ρ of neighbours. ρ is that of the residuals of the best fit of the search, and share is
 *              the same for all circuits. Random residuals: ρ ≈ 0, share ≈ 1. Y.modelRank.ranking keeps it up to date.
 *  Equivalent circuits: the same elements and model curves that differ on the data by less than EQUIV of the residuals
 *  (Voigt and ladder forms, which give the same spectra) form one class, ranked as one model: its prior is the highest
 *  prior among its written forms and its evidence the mean over them, so a model that the catalogue writes in many ways
 *  (or with many degenerate extra elements) is not counted many times.
 *
 *  Y.modelRank.parsePriors(text) -> priors;  canon(tree);  logPrior(priors, canon);  evidence(...);  addEntry(classes, entry)
 */
Y.modelRank = (function () {
  'use strict';
  var LN2PI = Math.log(2 * Math.PI), EQUIV = 0.1, EQUIV_FLOOR = 1e-5, MAX_CLASSES = 100;
  var FIXED = { R: 1, C: 1, L: 1, W: 1 };

  // ---------------------------------------------------------------- canonical code
  // element kinds only, groups sorted, directly repeated R, C, L or W in one group counted once (they reduce to one):
  // the same string for R(RQ), (QR)R and R1(Q2R3)
  function canon(n) {
    if (n.t === 'e') return n.k;
    var seen = {}, kept = [];
    n.c.map(canon).sort().forEach(function (x) { if (FIXED[x]) { if (seen[x]) return; seen[x] = 1; } kept.push(x); });
    if (kept.length === 1) return kept[0];
    return (n.t === 'p' ? '(' : '[') + kept.join('') + (n.t === 'p' ? ')' : ']');
  }
  function elementKey(tree) { return Y.circuit.elements(tree).map(function (e) { return e.k; }).sort().join(','); }

  // structural features that the rule lines of the prior file refer to: how often each occurs in the circuit
  var RULES = { R: 1, C: 1, L: 1, Q: 1, W: 1, no_series_R: 1, C_beside_C: 1, L_parallel: 1, parallel_without_C: 1 };
  function structure(tree) {
    var f = { elements: 0, R: 0, C: 0, L: 0, Q: 0, W: 0, no_series_R: 1, C_beside_C: 0, L_parallel: 0, parallel_without_C: 0 };
    (function walk(n) {
      if (n.t === 'e') { f.elements++; var k = /^W|^G$/.test(n.k) ? 'W' : n.k; if (k in f) f[k]++; return; }
      var own = n.c.filter(function (x) { return x.t === 'e'; }).map(function (x) { return x.k; });
      var caps = own.filter(function (k) { return k === 'C' || k === 'Q'; }).length, L = own.indexOf('L') >= 0;
      if (caps > 1) f.C_beside_C += caps - 1;                                 // C or Q directly in series or in parallel
      if (n.t === 'p') {
        if (L && !(n.c.length === 2 && own.indexOf('R') >= 0)) f.L_parallel++;  // L as a branch of its own, except (LR)
        if (!L && !caps) f.parallel_without_C++;                              // no branch that is a single C, Q or L
      } else if (n === tree && own.indexOf('R') >= 0) f.no_series_R = 0;
      n.c.forEach(walk);
    })(tree);
    if (tree.t === 'e' && tree.k === 'R') f.no_series_R = 0;
    return f;
  }

  // ---------------------------------------------------------------- prior file
  var PARAM_KEYS = {};
  Object.keys(Y.elements).forEach(function (k) { Y.elements[k].params.forEach(function (p) { PARAM_KEYS[k + p.suffix] = p.scale; }); });
  function builtin() {
    return { defaultWeight: 1, circuits: Object.create(null), listed: 0, unlisted: [], maxUnlisted: Infinity, rules: {},
             params: { '*': { type: 'window', k: 2 }, Q_n: { type: 'normal', mean: 0.85, sd: 0.15 },
                       HN_a: { type: 'normal', mean: 0.8, sd: 0.2 }, HN_b: { type: 'normal', mean: 0.8, sd: 0.2 } },
             warnings: [], source: 'built-in' };
  }
  // circuit, default, unlisted, rule and param lines (see catalog/priors.txt); unreadable lines are reported in warnings and skipped
  function parsePriors(text) {
    var pr = builtin();
    pr.source = 'catalog/priors.txt';
    String(text).split(/\r?\n/).forEach(function (raw, i) {
      var line = raw.replace(/^﻿/, '').trim();
      if (!line || line[0] === '#') return;
      var f = line.split(/\t+| {2,}/).map(function (s) { return s.trim(); }), what = f[0].toLowerCase(), bad = function (m) { pr.warnings.push('line ' + (i + 1) + ': ' + m); };
      if (what === 'default') {
        var d = Number(f[1]);
        if (d > 0 && isFinite(d)) pr.defaultWeight = d; else bad('default weight must be positive');
      } else if (what === 'unlisted') {
        var size = Number(f[1]), uw = Number(f[2]);
        if (!f[2] || !(uw >= 0) || !isFinite(uw)) bad('unlisted needs a weight >= 0');
        else if (f[1].toLowerCase() === 'max') pr.maxUnlisted = uw;
        else if (size >= 1 && size === Math.floor(size)) pr.unlisted[size] = uw;
        else bad('unlisted needs a number of elements or max');
      } else if (what === 'rule') {
        var factor = Number(f[2]);
        if (!Object.prototype.hasOwnProperty.call(RULES, f[1])) bad('unknown rule ' + f[1]);
        else if (f[2] && factor >= 0 && isFinite(factor)) pr.rules[f[1]] = factor;
        else bad('rule ' + f[1] + ' needs a factor >= 0');
      } else if (what === 'circuit') {
        var w = Number(f[2]);
        if (!(w >= 0) || !isFinite(w)) { bad('weight of ' + f[1] + ' must be a number >= 0'); return; }
        try {
          var key = canon(Y.circuit.parse(f[1], { number: false }));
          if (key in pr.circuits) bad('duplicate circuit ' + f[1] + ' (same as ' + pr.circuits[key].code + '), overwriting');
          else pr.listed++;
          pr.circuits[key] = { weight: w, code: f[1], note: f.slice(3).join(' ') };
        } catch (e) { bad(f[1] + ': ' + e.message); }
      } else if (what === 'param') {
        var name = f[1], type = (f[2] || '').toLowerCase();
        if (name !== '*' && !(name in PARAM_KEYS) && !/^(R|C|L|Q|W|Wo|Ws|G|HN)$/.test(name)) { bad('unknown parameter ' + name); return; }
        if (type === 'window') {
          var kk = Number(f[3]);
          if (kk > 0 && isFinite(kk)) pr.params[name] = { type: 'window', k: kk }; else bad('window needs a positive number of standard deviations');
        } else if (type === 'normal') {
          var mu = Number(f[3]), sd = Number(f[4]);
          if (isFinite(mu) && sd > 0 && isFinite(sd)) pr.params[name] = { type: 'normal', mean: mu, sd: sd }; else bad('normal needs a mean and a positive sd');
        } else bad('unknown prior type ' + f[2]);
      } else bad('unknown entry ' + f[0]);
    });
    return pr;
  }
  // weight of a circuit (canonical code): listed, or from its number of elements and structure. A size without its own
  // unlisted line takes that of the nearest smaller size that has one, else the default weight.
  function weightOf(priors, key) {
    var c = priors.circuits[key];
    if (c) return c.weight;
    if (!priors.unlisted.length) return priors.defaultWeight;
    var f = structure(Y.circuit.parse(key, { number: false })), n = Math.min(f.elements, priors.unlisted.length - 1);
    while (n > 0 && priors.unlisted[n] == null) n--;
    var w = n > 0 ? priors.unlisted[n] : priors.defaultWeight;
    Object.keys(priors.rules).forEach(function (r) { if (f[r]) w *= Math.pow(priors.rules[r], f[r]); });
    return Math.min(w, priors.maxUnlisted);
  }
  function logPrior(priors, key) { var w = weightOf(priors, key); return w > 0 ? Math.log(w) : -Infinity; }

  // ---------------------------------------------------------------- parameter priors
  // natural coordinate of parameter j and its prior { x, mu, sd } (ranges: Y.modelSearch.dataRanges)
  function paramPrior(prog, p, j, priors, ranges) {
    var pp = prog.params[j], key = pp.kind + Y.elements[pp.kind].params[pp.pi].suffix;
    var spec = priors.params[key] || priors.params[pp.kind] || null;
    if (pp.scale !== 'log') {
      var s = spec && spec.type === 'normal' ? spec : null;
      if (!s) { var d = Y.paramDefault(pp.kind, pp.pi); s = { mean: (d.min + d.max) / 2, sd: (d.max - d.min) / 4 }; }
      return { x: p[j], mu: s.mean, sd: s.sd };
    }
    var k = (spec && spec.type === 'window' ? spec : priors.params['*'] || { k: 2 }).k;
    var lw0 = Math.log(ranges.wmin), lw1 = Math.log(ranges.wmax), lz0 = Math.log(ranges.zmin), lz1 = Math.log(ranges.zmax), a, b;
    switch (key) {
      case 'C': a = -lw1 - lz1; b = -lw0 - lz0; break;
      case 'L': a = lz0 - lw1; b = lz1 - lw0; break;
      case 'Q': var n = Math.min(1.5, Math.max(0.05, p[j + 1])); a = -lz1 - n * lw1; b = -lz0 - n * lw0; break;
      // W: |Z| = sqrt(2) Aw / sqrt(w); Wo, Ws: |Z| -> Aw / sqrt(w) at high frequency (coth, tanh -> 1), no sqrt(2)
      case 'W': a = lz0 + 0.5 * (lw0 - Math.LN2); b = lz1 + 0.5 * (lw1 - Math.LN2); break;
      case 'Wo_A': case 'Ws_A': a = lz0 + 0.5 * lw0; b = lz1 + 0.5 * lw1; break;
      case 'Wo_B': case 'Ws_B': a = -0.5 * lw1; b = -0.5 * lw0; break;
      case 'G_tau': case 'HN_tau': a = -lw1; b = -lw0; break;
      default: a = lz0; b = lz1;                                         // R, G_R, HN_R
    }
    return { x: Math.log(Math.max(p[j], 1e-300)), mu: (a + b) / 2, sd: Math.max((b - a) / (2 * k), 1e-3) };
  }

  // ---------------------------------------------------------------- evidence
  // o: { prog, p, jtj (nf×nf natural JᵀJ of the weighted residuals), free (optional indices in prog), chi2 (weighted), m (2N), sigma (measured σ), energy,
  //      share (optional: fraction of independent points, default 1) }
  // -> { lnZ, lnL, lnPrior, logdet } or null without a usable curvature
  function evidence(o, priors, ranges) {
    var free = o.free, k = free ? free.length : o.prog.names.length, H = o.jtj;
    if (!k || !H || H.length !== k * k || !(o.chi2 >= 0)) return null;
    var s2 = o.sigma ? 1 : Math.max(o.chi2 / o.m, 1e-300 * (o.energy || 1));
    var lnL = o.sigma ? -o.chi2 / 2 : -(o.m / 2) * Math.log(Math.max(o.chi2 / (o.energy || 1), 1e-300));
    var A = new Float64Array(k * k), lnPrior = 0, share = o.share > 0 ? o.share : 1, i, j;
    lnL *= share;
    for (i = 0; i < k * k; i++) A[i] = share * H[i] / s2;
    for (j = 0; j < k; j++) {
      var pj = free ? free[j] : j;
      if (!(pj >= 0 && pj < o.prog.names.length)) return null;
      var pr = paramPrior(o.prog, o.p, pj, priors, ranges), z = (pr.x - pr.mu) / pr.sd;
      if (!isFinite(z)) return null;
      lnPrior += -0.5 * z * z - Math.log(pr.sd) - 0.5 * LN2PI;
      A[j * k + j] += 1 / (pr.sd * pr.sd);
    }
    var L = Y.linalg.cholesky(A, k), tr = 0;
    for (j = 0; j < k; j++) tr += Math.abs(A[j * k + j]);
    for (var ridge = 1e-12 * tr / k, t = 0; !L && t < 8; t++, ridge *= 100) {
      var B = Float64Array.from(A);
      for (j = 0; j < k; j++) B[j * k + j] += ridge;
      L = Y.linalg.cholesky(B, k);
    }
    if (!L) return null;
    var logdet = 0;
    for (j = 0; j < k; j++) logdet += 2 * Math.log(L[j * k + j]);
    var lnZ = lnL + lnPrior + 0.5 * k * LN2PI - 0.5 * logdet;
    return isFinite(lnZ) ? { lnZ: lnZ, lnL: lnL, lnPrior: lnPrior, logdet: logdet } : null;
  }

  // ---------------------------------------------------------------- classes of equivalent circuits
  function logAddExp(a, b) { if (a === -Infinity) return b; if (b === -Infinity) return a; var m = Math.max(a, b); return m + Math.log(Math.exp(a - m) + Math.exp(b - m)); }
  // rms difference of two model curves (both relative to |Z| of the data) against the residuals of the better fit
  function equivalent(a, b) {
    if (a.key !== b.key || !a.curve || !b.curve || a.curve.length !== b.curve.length) return false;
    var s = 0, n = a.curve.length;
    for (var i = 0; i < n; i++) { var d = a.curve[i] - b.curve[i]; s += d * d; }
    return Math.sqrt(s / n) <= Math.max(EQUIV * Math.min(a.rms, b.rms) / 100, EQUIV_FLOOR);
  }
  // class value: highest log prior of its members + log of their mean evidence (entries without lnZ: lnZ = lw, ln prior 0)
  function refresh(cl) {
    cl.members.sort(function (x, y) { return y.lw - x.lw || x.cdc.length - y.cdc.length || x.cdc.localeCompare(y.cdc); });
    cl.rep = cl.members[0];
    var lnZ = -Infinity, lnW = -Infinity, bestPrior = cl.rep;
    cl.members.forEach(function (e) {
      lnZ = logAddExp(lnZ, e.lnZ != null ? e.lnZ : e.lw);
      lnW = Math.max(lnW, e.lnZ != null ? e.lw - e.lnZ : 0);
      if (e.weight != null && (bestPrior.weight == null || e.weight > bestPrior.weight)) bestPrior = e;
    });
    cl.lnZ = lnZ - Math.log(cl.members.length);
    cl.weight = bestPrior.weight;
    cl.priorCanon = bestPrior.canon;
    cl.lw = cl.lnZ + lnW;
    if (cl.pick && !cl.members.some(function (e) { return e.cdc === cl.pick; })) cl.pick = null;
  }
  function order(classes, max, sink) {
    classes.sort(function (a, b) { return b.lw - a.lw || a.rep.parameters - b.rep.parameters || a.rep.cdc.localeCompare(b.rep.cdc); });
    var n = max || MAX_CLASSES;
    if (classes.length > n) { if (sink) classes.slice(n).forEach(function (cl) { sink(cl.lw); }); classes.length = n; }
  }
  // entry: { cdc, key (elementKey), lw (log weight: log posterior, or score/2 for BIC), lnZ (log evidence), rms (%), curve, ... }.
  // Returns true when the table changed. A circuit already present keeps its better entry. sink(lw) receives the value of
  // each class that leaves the table (or does not enter it), so probabilities can still be normalised over all classes.
  function addEntry(classes, e, max, sink) {
    var i, cl;
    for (i = 0; i < classes.length; i++) {
      cl = classes[i];
      var at = cl.members.findIndex(function (x) { return x.cdc === e.cdc; });
      if (at < 0) continue;
      if (cl.members[at].lw >= e.lw) return false;
      cl.members[at] = e; refresh(cl); order(classes, max, sink); return true;
    }
    for (i = 0; i < classes.length; i++) {
      cl = classes[i];
      if (cl.key === e.key && equivalent(cl.rep, e)) { cl.members.push(e); refresh(cl); order(classes, max, sink); return true; }
    }
    cl = { key: e.key, members: [e], pick: null };
    refresh(cl); classes.push(cl); order(classes, max, sink);
    return classes.indexOf(cl) >= 0;
  }
  // log of the total weight: the classes in the table and those that left it (other, from sink)
  function logTotal(classes, other) { return classes.reduce(function (s, cl) { return logAddExp(s, cl.lw); }, other == null ? -Infinity : other); }

  // ---------------------------------------------------------------- correlated residuals
  // correlation of neighbours in a series of residual pairs r = [re0, im0, re1, im1, ...] in the order of frequency
  function correlation(r) {
    var a = 0, b = 0;
    for (var i = 0; i < r.length; i++) { b += r[i] * r[i]; if (i > 1) a += r[i] * r[i - 2]; }
    return b > 0 ? a / b : 0;
  }
  function independentShare(rho) { var r = Math.min(0.98, Math.max(0, rho || 0)); return (1 - r) / (1 + r); }

  // The table of a search: rows (classes, best first), other (log weight of what left the table), share. Entries with a
  // function at(share) -> ln evidence are ranked with the share of the best fit so far. settle() ranks them again when a
  // better fit has changed the share, and returns true when it did. For this the entries are kept, at most POOL of them:
  // beyond that only those that would be among the KEEP best for one of the shares in GRID.
  var POOL = 3000, KEEP = 500, GRID = [1, 0.3, 0.1, 0.03];
  function ranking(max) {
    var T = { rows: [], other: -Infinity, share: 1 }, pool = [], best = null, lost = GRID.map(function () { return -Infinity; });
    function sink(lw) { T.other = logAddExp(T.other, lw); }
    function weigh(e, share) { return e.weight > 0 ? e.at(share) + Math.log(e.weight) : -Infinity; }
    function trim() {
      var keep = pool.map(function () { return false; });
      var values = GRID.map(function (s) { return pool.map(function (e) { return weigh(e, s); }); });
      values.forEach(function (v) {
        v.map(function (_, i) { return i; }).sort(function (i, j) { return v[j] - v[i]; }).slice(0, KEEP).forEach(function (i) { keep[i] = true; });
      });
      values.forEach(function (v, g) { v.forEach(function (x, i) { if (!keep[i]) lost[g] = logAddExp(lost[g], x); }); });
      pool = pool.filter(function (_, i) { return keep[i]; });
    }
    function place(e) { e.lnZ = e.at(T.share); e.lw = e.weight > 0 ? e.lnZ + Math.log(e.weight) : -Infinity; }
    T.add = function (e) {
      if (e.at) {
        pool.push(e); if (pool.length > POOL) trim();
        if (!best || e.chi2 < best.chi2) best = e;
        place(e);
      }
      return addEntry(T.rows, e, max, sink);
    };
    T.settle = function () {
      var share = best ? independentShare(best.rho) : 1;
      if (Math.abs(Math.log(share / T.share)) < 0.02) return false;
      T.share = share; T.rows.length = 0;
      var near = 0;
      GRID.forEach(function (s, g) { if (Math.abs(Math.log(s / share)) < Math.abs(Math.log(GRID[near] / share))) near = g; });
      T.other = lost[near];
      pool.forEach(place);
      pool.sort(function (a, b) { return b.lw - a.lw; });
      pool.forEach(function (e, i) { if (i < KEEP) addEntry(T.rows, e, max, sink); else sink(e.lw); });
      return true;
    };
    return T;
  }

  return { canon: canon, correlation: correlation, independentShare: independentShare, ranking: ranking, elementKey: elementKey, structure: structure, parsePriors: parsePriors, builtin: builtin, weightOf: weightOf, logPrior: logPrior,
           paramPrior: paramPrior, evidence: evidence, equivalent: equivalent, addEntry: addEntry, logTotal: logTotal, logAddExp: logAddExp, EQUIV: EQUIV };
})();
