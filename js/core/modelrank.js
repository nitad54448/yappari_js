/*  Bayesian ranking of the model search (DOM-free, also used by the Node tests).
 *
 *  Posterior of a circuit M given the spectrum D:  P(M | D) ∝ P(D | M) P(M)
 *    P(M)      literature prior: the weight of the circuit in catalog/priors.txt (editable; about the number of papers that
 *              use it). A circuit that is not listed gets the weight of its number of elements (unlisted lines) times a
 *              factor for each structural feature (rule lines, see structure), or the default weight without such lines.
 *    P(D | M)  evidence, Laplace approximation at the fitted optimum θ* (natural coordinates: ln p for parameters that span
 *              decades, p for n, α, β):
 *                ln P(D|M) ≈ ln L(θ*) + ln π(θ*) + (k/2) ln 2π − ½ ln det(JᵀJ / s² + Σπ⁻¹)
 *              Weighted residuals as in the fit, m = 2N of them. Measured σ: ln L = −χ²w / 2, s² = 1. Otherwise the variance
 *              of the noise is integrated out, with what the best fit of the search says about it as its prior (scaled
 *              inverse χ²): s0² = χ²w / (m − k) of that fit, known with ν = m − k degrees of freedom (noiseOf). Then
 *                ln L = −(ν + m)/2 · ln(s²/s0²) − m/2 · ln s0² − m/2,  s² = (ν s0² + χ²w) / (ν + m),
 *              with s² in units of the mean weighted data energy, so the result does not depend on units (other constants are
 *              dropped; −m/2 is kept, because for ν → ∞ it makes this the formula of the measured σ: a ranking adds values of
 *              both). Measured σ that are too small for the best fit (χ²w > m − k) are scaled by it in the same way.
 *              Without a best fit (ν = 0) a circuit would take its own misfit as the noise: when the residuals are correlated
 *              (see below) few independent values are left, and a circuit that misses the data by 20 % then loses less than
 *              its short list of parameters gains.
 *              π: independent priors per parameter (priors.txt): log-normal for R, C, L, Q, Aw, B, τ, centred on the values
 *              the measured window can show (frequencies and |Z| of the data), k standard deviations to either end; normal
 *              for n, α, β. A sharply determined parameter costs ln(prior width / posterior width): the Occam factor that
 *              replaces the k ln m of BIC. One that the data do not determine gains nothing. The exact integral would not charge
 *              for it either; the expansion at θ* does, about z²/2 with z the distance of its fitted value from the centre of its
 *              prior in standard deviations: up to 3 ln units against the integral computed by sampling. So a circuit with an
 *              element that does nothing is ranked a little too low. (An expansion at the maximum of L·π is no cure: that
 *              maximum can lie on another arm of the likelihood.)
 *              Residuals that vary smoothly with frequency (a systematic misfit) are not independent, and counting each point
 *              would let any circuit that follows the misfit a little better win by hundreds of ln units, whatever its prior.
 *              So m, ν and χ²w above and JᵀJ are multiplied by share = (1 − ρ) / (1 + ρ), the fraction of independent points
 *              of a series with the correlation ρ of neighbours. ρ is that of the residuals of the best fit of the search, and
 *              share is the same for all circuits. Random residuals: ρ ≈ 0, share ≈ 1. At least MIN_VALUES of the m values
 *              count as independent: with fewer than there are parameters, even a bad misfit would not count (tests on spectra
 *              of known circuits with smooth errors: 10 to 20 values do equally well, fewer and more do worse).
 *              Y.modelRank.ranking keeps the noise and the share up to date.
 *  Strength of the literature prior (STRENGTHS; the user can change it while the table is shown): the weights as they are,
 *  a weak prior (square roots) or none.
 *  Equivalent circuits: the same elements and model curves that differ on the data by less than EQUIV of the residuals
 *  (Voigt and ladder forms, which give the same spectra) form one class, ranked as one model: its prior is the highest
 *  prior among its written forms and its evidence the mean over them, so a model that the catalogue writes in many ways
 *  (or with many degenerate extra elements) is not counted many times.
 *
 *  Y.modelRank.parsePriors(text) -> priors;  canon(tree);  logPrior(priors, canon);  evidence(...);  addEntry(classes, entry)
 */
Y.modelRank = (function () {
  'use strict';
  var LN2PI = Math.log(2 * Math.PI), EQUIV = 0.1, EQUIV_FLOOR = 1e-5, NOISE_MIN = 1e-5, MIN_VALUES = 15, MAX_CLASSES = 100;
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
        // a window for what spans decades, a normal prior for the linear parameters: the other pairs would have no effect
        var linear = name in PARAM_KEYS && PARAM_KEYS[name] !== 'log';
        if (type === 'window' && linear) bad('window is for parameters that span decades; ' + name + ' takes normal');
        else if (type === 'normal' && !linear) bad('normal is for Q_n, HN_a and HN_b; ' + name + ' takes window');
        else if (type === 'window') {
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
  // strength of the prior: what counts for a weight. weak takes the square root only above 1 (one paper): the weights below
  // are estimates for the circuits that no paper uses, thousands of them, and their square roots would add up to more than
  // half of the whole prior (3 % as they are, 16 % with weak). none: all circuits alike, but a weight 0 still excludes.
  var STRENGTHS = { full: function (w) { return w; }, weak: function (w) { return w > 1 ? Math.sqrt(w) : w; }, none: function (w) { return w > 0 ? 1 : 0; } };

  // ---------------------------------------------------------------- parameter priors
  // natural coordinate of parameter j and its prior { x, mu, sd } (ranges: Y.dataRanges)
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
  // what a fit with k free parameters says about the noise: s2, the variance of its weighted residuals, and dof, the degrees
  // of freedom that tell how well it is known. Measured σ that explain the residuals are taken as exact (dof Infinity). s2 is
  // at least that of NOISE_MIN of the data: no spectrum is measured better, and the rounding of exact data is not a misfit.
  function noiseOf(o, k) {
    var dof = Math.max(1, o.m - k), s2 = o.chi2 / dof;
    if (o.sigma && s2 <= 1) return { s2: 1, dof: Infinity };
    return { s2: o.sigma ? s2 : Math.max(s2, NOISE_MIN * NOISE_MIN * (o.energy || 1) / o.m), dof: dof };
  }
  // ln L of a fit and the variance s2 of the noise in it (o: chi2, m, energy, sigma, share, noise as in evidence). Both
  // formulas have the same scale: the second tends to the first when dof grows. During a search with measured σ the best fit
  // can pass from one to the other, and the sums of the dropped fits (ranking) are then added to values of the other kind.
  function likelihood(o) {
    var share = o.share > 0 ? o.share : 1, unit = o.sigma ? 1 : (o.energy || 1) / o.m, m = share * o.m;
    var noise = o.noise || (o.sigma ? { s2: 1, dof: Infinity } : { s2: 0, dof: 0 }), nu = share * noise.dof;
    if (nu === Infinity) return { s2: noise.s2, lnL: -share * o.chi2 / (2 * noise.s2) };
    var s2 = Math.max((nu * noise.s2 + share * o.chi2) / (nu + m), 1e-300 * unit), s0 = nu > 0 ? noise.s2 : s2;
    return { s2: s2, lnL: -(nu + m) / 2 * Math.log(s2 / s0) - m / 2 * Math.log(s0 / unit) - m / 2 };
  }
  // o: { prog, p, jtj (nf×nf natural JᵀJ of the weighted residuals), free (optional indices in prog), chi2 (weighted), m (2N), sigma (measured σ), energy,
  //      share (optional: fraction of independent points, default 1), noise (optional: noiseOf the best fit) }
  // -> { lnZ, lnL, lnPrior, logdet } or null without a usable curvature
  function evidence(o, priors, ranges) {
    var free = o.free, k = free ? free.length : o.prog.names.length, H = o.jtj;
    if (!k || !H || H.length !== k * k || !(o.chi2 >= 0)) return null;
    var like = likelihood(o), s2 = like.s2, lnL = like.lnL;
    var A = new Float64Array(k * k), lnPrior = 0, share = o.share > 0 ? o.share : 1, i, j;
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
  // fraction of independent values among m (without m: no minimum)
  function independentShare(rho, m) {
    var r = Math.min(0.98, Math.max(0, rho || 0));
    return Math.min(1, Math.max((1 - r) / (1 + r), m > 0 ? MIN_VALUES / m : 0));
  }

  // The table of a search: rows (classes, best first), other (log weight of what left the table), best (the fit with the
  // least noise), its share and noise, strength of the prior. Entries have a function at(share, noise) -> ln evidence, their
  // own noise and rho, the number m of values and a weight; those without at keep their lw (BIC).
  // settle() ranks them again when a better fit has changed the share or the noise by more than 2 %, settle(true) always (at
  // the end of a search, so that neither the values nor the classes depend on the order of the fits), use(strength) with
  // another strength of the prior; both return true when they did. For this the entries are kept, about POOL of them: beyond that
  // only those that would be among the KEEP best for one of the shares in GRID and one of the STRENGTHS, or by their χ²
  // (they gain when the noise falls). lost: for each time, the sums of the weights of the others, for each strength and
  // share. They are kept against the evidence of the best fit of that time: this difference changes little between two shares
  // of GRID, the values themselves by tens of ln units.
  var POOL = 3000, KEEP = 500, GRID = [1, 0.3, 0.1, 0.03];
  function ranking(max) {
    var T = { rows: [], other: -Infinity, best: null, share: 1, noise: null, strength: 'full' }, pool = [], limit = POOL, lost = [];
    function sink(lw) { T.other = logAddExp(T.other, lw); }
    function logWeight(e, strength) { var w = e.weight > 0 ? STRENGTHS[strength](e.weight) : 0; return w > 0 ? Math.log(w) : -Infinity; }
    function trim() {
      var keep = pool.map(function () { return false; }), sums = [], best = T.best, noise = best.noise, gone = { best: best, noise: noise };
      function mark(v) { v.map(function (_, i) { return i; }).sort(function (i, j) { return v[j] - v[i]; }).slice(0, KEEP).forEach(function (i) { keep[i] = true; }); }
      GRID.forEach(function (share, g) {
        var ref = best.at(share, noise), lnZ = pool.map(function (e) { return e.at(share, noise) - ref; });
        Object.keys(STRENGTHS).forEach(function (s) {
          var v = pool.map(function (e, i) { return lnZ[i] + logWeight(e, s); });
          mark(v); sums.push([s + g, v]);
        });
      });
      mark(pool.map(function (e) { return -e.chi2; }));
      sums.forEach(function (x) { gone[x[0]] = x[1].reduce(function (sum, v, i) { return keep[i] ? sum : logAddExp(sum, v); }, -Infinity); });
      lost.push(gone);
      pool = pool.filter(function (_, i) { return keep[i]; });
      limit = Math.max(POOL, pool.length + POOL / 4);
    }
    function place(e) { e.lnZ = e.at(T.share, T.noise); e.lw = e.lnZ + logWeight(e, T.strength); }
    function rank() {
      var near = 0;
      GRID.forEach(function (s, g) { if (Math.abs(Math.log(s / T.share)) < Math.abs(Math.log(GRID[near] / T.share))) near = g; });
      T.rows.length = 0; T.other = -Infinity;
      lost.forEach(function (gone) { sink(gone[T.strength + near] + gone.best.at(T.share, gone.noise)); });
      pool.forEach(place);
      pool.sort(function (a, b) { return b.lw - a.lw || (a.cdc < b.cdc ? -1 : a.cdc > b.cdc ? 1 : 0); });
      pool.forEach(function (e, i) { if (i < KEEP) addEntry(T.rows, e, max, sink); else sink(e.lw); });
      return true;
    }
    T.add = function (e) {
      if (e.at) {
        if (!T.best || e.noise.s2 < T.best.noise.s2 || e.noise.s2 === T.best.noise.s2 && e.chi2 < T.best.chi2) T.best = e;
        pool.push(e); if (pool.length > limit) trim();
        place(e);
      }
      return addEntry(T.rows, e, max, sink);
    };
    T.settle = function (exact) {
      if (!T.best) return false;
      var share = independentShare(T.best.rho, T.best.m), noise = T.best.noise;
      if (!exact && T.noise && Math.abs(Math.log(share / T.share)) < 0.02 && Math.abs(Math.log(noise.s2 / T.noise.s2)) < 0.02) return false;
      T.share = share; T.noise = noise;
      return rank();
    };
    T.use = function (strength) {
      if (strength === T.strength || !Object.prototype.hasOwnProperty.call(STRENGTHS, strength)) return false;
      T.strength = strength;
      return pool.length ? rank() : false;
    };
    return T;
  }

  return { canon: canon, correlation: correlation, independentShare: independentShare, noiseOf: noiseOf, likelihood: likelihood, STRENGTHS: STRENGTHS, ranking: ranking, elementKey: elementKey, structure: structure, parsePriors: parsePriors, builtin: builtin, weightOf: weightOf, logPrior: logPrior,
           paramPrior: paramPrior, evidence: evidence, equivalent: equivalent, addEntry: addEntry, logTotal: logTotal, logAddExp: logAddExp, EQUIV: EQUIV };
})();
