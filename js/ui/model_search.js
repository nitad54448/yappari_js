/* Catalogue search: bounded memory, seeded data-informed random starts, short fits of all of them and full fits of the
 * best, cancellable worker fits.
 * Draws: each element gets values that make it visible in the measured window (a random frequency inside the data
 * range and a random |Z| around the measured ones), drawn from a generator seeded per circuit, so a search with the same
 * seed gives the same starts whatever the order of the fits or the number of workers.
 * Starts: a start is the draw nearest to the data out of DRAWS (Y.fit does this screening, in the workers). Every start
 * gets a short fit (SHORT iterations). Short fits that came to the same χ² (within GROUP) form a group; the best fit of
 * each of the FINISH best groups is then continued to the end with the user's settings. Many short fits find the
 * lowest minimum more often than a few long ones, in the same time.
 * Order: the workers take their fits from one queue (Y.pool.fitQueue): full fits first, then the short fits of the
 * circuit in turn, and the next circuit of the catalogue is prepared only when a worker has nothing else to do.
 * Exponent of Q: at least N_MIN in the search. A CPE with n near 0 is a resistor that may vary a little with frequency; a
 * few of them follow any smooth curve, so circuits without resistors would win on clean data. A fit that ends at this
 * limit is rejected (quality).
 * Converged fits are kept; parameters at a limit or with a large standard error are noted in the table (and can be
 * discarded by the user), since a poorly determined parameter does not make the circuit wrong.
 * Ranking: Y.modelRank.ranking. The Literature prior list above the table ranks the same fits again with another strength
 * of the prior; nothing is fitted again. */
Y.modelSearch = (function () {
  'use strict';
  var kinds = ['R', 'C', 'L', 'Q', 'W', 'Wo', 'Ws', 'G', 'HN'];
  var START_CHOICES = [8, 16, 32, 64], DEFAULT_STARTS = 32, DRAWS = 16, SHORT = 30, FINISH = 6, CHUNK = 16, CHUNK_FULL = 3, GROUP = 1e-3, SAME_MIN = 1e-6, N_MIN = 0.4;
  // A page opened from disk may not read the files of catalog/ (browsers refuse fetch on file://), but it may load a script:
  // catalog/bundle.js, a copy of the prior file and of the circuits with up to DISK_MAX elements (script/build_bundle.js).
  // The first search loads it.
  var DISK_MAX = 5, bundle = null;
  function fromDisk() { return typeof location !== 'undefined' && location.protocol === 'file:'; }
  function loadBundle() {
    if (!bundle) bundle = new Promise(function (done, fail) {
      var s = document.createElement('script');
      s.src = 'catalog/bundle.js'; s.onload = done;
      s.onerror = function () { bundle = null; s.remove(); fail(new Error('the file catalog/bundle.js is missing. Copy the whole folder of Yappari JS, or open the program from a web server (Help, Running it)')); };
      document.head.appendChild(s);
    });
    return bundle;
  }
  // the text of a file of catalog/, null when there is no such file
  async function catalogText(name, signal) {
    if (fromDisk()) { await loadBundle(); return Object.prototype.hasOwnProperty.call(Y.catalogue, name) ? Y.catalogue[name] : null; }
    var response = await fetch('catalog/' + name, { signal: signal });
    if (response.status === 404) return null;
    if (!response.ok) throw new Error('Cannot read catalog/' + name + ' (' + response.status + ')');
    return response.text();
  }
  function why() {
    if (Y.state.S.busy) return Y.state.busyText();
    if (Y.app.fitMode() === 'global') return 'Model search fits one dataset: choose Individual in the Fit options panel.';
    if (Y.state.selected().length !== 1) return 'Select exactly one dataset.';
    return '';
  }
  function candidate(cdc, allowed, count) {
    var tree = Y.circuit.parse(cdc), els = Y.circuit.elements(tree);
    if (els.length !== count || els.some(function (e) { return !allowed[e.k]; })) return null;
    return { tree: tree, prog: Y.circuit.compile(tree), elements: els.length, canon: Y.modelRank.canon(tree), key: Y.modelRank.elementKey(tree) };
  }

  // circuits of the prior file that the catalogue lacks (Wo, Ws, G, HN, or more elements than its files): the search fits
  // them as well. present: canonical codes already found in the catalogue; anySize: also those with more than max elements.
  function listedCircuits(priors, present, allowed, max, anySize) {
    var out = [];
    Object.keys(priors.circuits).forEach(function (key) {
      var item = priors.circuits[key];
      if (present[key] || !(item.weight > 0)) return;
      var count = Y.circuit.elements(Y.circuit.parse(item.code)).length;
      if (count > max && !anySize) return;
      var c = candidate(item.code, allowed, count);
      if (c) out.push({ cdc: item.code, count: count, parameters: c.prog.names.length });
    });
    return out;
  }

  // ---------------------------------------------------------------- seeded random numbers
  // mulberry32: small, fast, good enough for start values; one stream per circuit from (seed, code)
  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      var t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }
  function streamFor(seed, cdc) {
    var h = (seed >>> 0) ^ 0x9E3779B9;
    for (var i = 0; i < cdc.length; i++) { h = Math.imul(h ^ cdc.charCodeAt(i), 0x01000193); h ^= h >>> 13; }
    return mulberry32(h >>> 0);
  }

  // ---------------------------------------------------------------- start values
  // the window the data cover: angular frequencies and |Z| (unmasked points)
  function dataRanges(data) {
    var wmin = Infinity, wmax = 0, zmin = Infinity, zmax = 0;
    for (var k = 0; k < data.f.length; k++) {
      var w = 2 * Math.PI * data.f[k], z = Math.hypot(data.zr[k], data.zi[k]);
      if (w > 0 && isFinite(w)) { wmin = Math.min(wmin, w); wmax = Math.max(wmax, w); }
      if (z > 0 && isFinite(z)) { zmin = Math.min(zmin, z); zmax = Math.max(zmax, z); }
    }
    if (!(wmax > 0)) { wmin = 1; wmax = 1e6; }
    if (!(zmax > 0)) { zmin = 1; zmax = 1e3; }
    if (wmin === wmax) { wmin /= 10; wmax *= 10; }
    return { wmin: wmin, wmax: wmax, zmin: zmin / 30, zmax: zmax * 10 };
  }
  function logUniform(rng, a, b) { return Math.exp(Math.log(a) + rng() * (Math.log(b) - Math.log(a))); }
  // value of parameter pi of an element whose impedance has magnitude ~z at angular frequency w (el holds the draws)
  function guess(kind, pi, el) {
    var w = el.w, z = el.z;
    switch (kind) {
      case 'R': return z;
      case 'C': return 1 / (w * z);
      case 'L': return z / w;
      case 'Q': return pi ? el.n : 1 / (z * Math.pow(w, el.n));
      case 'W': return z * Math.sqrt(w / 2);
      case 'Wo': case 'Ws': return pi ? 1 / Math.sqrt(el.w2) : z * Math.sqrt(w / 2);
      case 'G': return pi ? 1 / w : z;
      case 'HN': return [z, 1 / w, el.n, el.b][pi];
    }
    return NaN;
  }
  // one draw of start values of a circuit: every element visible in the measured window, inside its limits
  function startValues(c, rng, ranges) {
    var p = [], lo = [], hi = [], el = null;
    c.prog.params.forEach(function (pp) {
      var d = Y.paramDefault(pp.kind, pp.pi), a = d.min, b = d.max;
      if (!isFinite(a) || !isFinite(b) || !(a < b)) throw new Error('Invalid bounds for ' + pp.name);
      if (pp.kind === 'Q' && pp.pi === 1 && b > N_MIN) a = Math.max(a, N_MIN);
      if (pp.pi === 0) el = { w: logUniform(rng, ranges.wmin, ranges.wmax), w2: logUniform(rng, ranges.wmin, ranges.wmax),
                              z: logUniform(rng, ranges.zmin, ranges.zmax), n: 0.6 + 0.4 * rng(), b: 0.5 + 0.5 * rng() };
      var v = guess(pp.kind, pp.pi, el);
      if (!isFinite(v)) v = d.scale === 'log' && a > 0 ? logUniform(rng, a, b) : a + rng() * (b - a);
      lo.push(a); hi.push(b); p.push(Math.min(b, Math.max(a, v)));
    });
    return { p: p, lo: lo, hi: hi };
  }
  // count fit jobs of a circuit, one per start (random: a generator, or Math.random; ranges: dataRanges(data)). Each
  // carries its DRAWS draws one after the other in starts; the fit begins from the one nearest to the data.
  function jobs(c, data, settings, random, count, ranges) {
    random = random || Math.random; count = count || DEFAULT_STARTS; ranges = ranges || dataRanges(data);
    var wantH = !settings || settings.hessian !== false, np = c.prog.names.length;
    return Array.from({ length: count }, function (_, start) {
      var draws = new Float64Array(DRAWS * np), s;
      for (var i = 0; i < DRAWS; i++) { s = startValues(c, random, ranges); draws.set(s.p, i * np); }
      return Object.assign({}, data, settings, { id: start, cdc: c.prog.cdc, p: draws.slice(0, np), starts: draws,
        lo: Float64Array.from(s.lo), hi: Float64Array.from(s.hi), fit: new Uint8Array(np).fill(1), hessian: wantH });
    });
  }
  // the short fit of a start (the curvature is needed only for the full fits)
  function shortJob(job) { return Object.assign({}, job, { maxIter: Math.min(SHORT, job.maxIter), hessian: false }); }
  // a short fit continued to the end with the user's settings
  function finishJob(job, result) {
    return Object.assign({}, job, { id: 'finish', p: Float64Array.from(result.p), starts: null });
  }
  // the short fits of a circuit in groups of the same χ² (relative difference within GROUP), best first:
  // { result: the best fit of the group, count: how many starts came to it }
  function groups(results) {
    var out = [];
    results.filter(function (r) { return r && r.ok && r.p && isFinite(r.chi2w); }).sort(function (a, b) { return a.chi2w - b.chi2w; }).forEach(function (r) {
      var last = out[out.length - 1];
      if (last && r.chi2w <= last.result.chi2w * (1 + GROUP)) last.count++;
      else out.push({ result: r, count: 1 });
    });
    return out;
  }

  // ---------------------------------------------------------------- quality of a fit
  // Core fit.se stores relative standard errors in percent, not absolute errors.
  // reject: why the fit cannot be ranked (failed, not converged) or is discarded by the user's filters
  // (Q with n at N_MIN; filters.bounds: a parameter at a limit; filters.se: a standard error above filters.maxSE %). notes: what is weak.
  function quality(c, result, filters) {
    filters = filters || {};
    var names = c.prog.names, n = names.length, maxSE = filters.maxSE > 0 ? filters.maxSE : 50, notes = [];
    if (!result || !result.ok || !result.p || result.p.length !== n || Array.from(result.p).some(function (p) { return !isFinite(p); }))
      return { reject: 'failed or non-finite fit', notes: notes };
    if (!/^converged/.test(result.msg || '')) return { reject: 'not converged', notes: notes };
    if (!result.atBound || result.atBound.length !== n || !result.se || result.se.length !== n)
      return { reject: 'missing fit diagnostics', notes: notes };
    var atLimit = [], poor = [], undetermined = [], pp = c.prog.params;
    for (var j = 0; j < n; j++) {
      if (result.atBound[j] && pp[j].kind === 'Q' && pp[j].pi === 1 && result.p[j] <= N_MIN * (1 + 1e-6))
        return { reject: 'exponent of a CPE at ' + N_MIN, notes: notes };
      if (result.atBound[j]) { atLimit.push(names[j]); continue; }
      var se = result.se[j];
      if (!isFinite(se) || se < 0) undetermined.push(names[j]);
      else if (se > maxSE) poor.push(names[j] + ' ' + (se >= 1000 ? '>1000' : se.toPrecision(2)) + '%');
    }
    if (atLimit.length) notes.push('at limit: ' + atLimit.join(', '));
    if (undetermined.length) notes.push('no SE: ' + undetermined.join(', '));
    if (poor.length) notes.push('SE > ' + maxSE + '%: ' + poor.join(', '));
    var reject = filters.bounds && atLimit.length ? 'parameter at a limit' :
      filters.se && (poor.length || undetermined.length) ? 'standard error above ' + maxSE + '%' : '';
    return { reject: reject, notes: notes };
  }

  // ---------------------------------------------------------------- figure of merit
  // opts.mode: 'bayes' (evidence × literature prior, Y.modelRank; needs opts.priors and opts.ranges) or 'bic' (default)
  function scoring(data, weight, penalty, opts) {
    var n = data.f.length, sigma = data.sr && data.si && data.sr.length === n && data.si.length === n;
    var wr = new Float64Array(n), wi = new Float64Array(n), energy = 0;
    var weights = sigma ? null : Y.fit.weights(data.zr, data.zi, weight);
    for (var i = 0; i < n; i++) {
      if (sigma && (!(data.sr[i] > 0) || !(data.si[i] > 0) || !isFinite(data.sr[i]) || !isFinite(data.si[i])))
        throw new Error('Sigma values must be positive and finite.');
      wr[i] = sigma ? 1 / data.sr[i] : Math.sqrt(weights[i]);
      wi[i] = sigma ? 1 / data.si[i] : Math.sqrt(weights[i]);
      var r = data.zr[i] * wr[i], v = data.zi[i] * wi[i]; energy += r * r + v * v;
    }
    var byFreq = Array.from({ length: n }, function (_, k) { return k; }).sort(function (a, b) { return data.f[a] - data.f[b]; });
    if (!isFinite(energy)) throw new Error('Weighted data exceed numeric range; rescale the dataset.');
    opts = opts || {};
    return { wr: wr, wi: wi, byFreq: byFreq, sigma: !!sigma, energy: energy > 0 ? energy : 1, penalty: penalty == null ? 1 : penalty,
             mode: opts.mode === 'bayes' ? 'bayes' : 'bic', priors: opts.priors || Y.modelRank.builtin(), ranges: opts.ranges || dataRanges(data) };
  }
  // entry of one fit: score (BIC form, higher is better), lw (log weight used for ranking and probabilities: log posterior,
  // or score/2 for BIC, both approximations of ln evidence), rms (% of |Z|, as the misfit of Y.state), the model curve relative to |Z| (to find equivalent circuits)
  function assess(c, result, data, metric) {
    if (!result.ok || !result.p || Array.from(result.p).some(function (p) { return !isFinite(p); })) return null;
    metric = metric || scoring(data, 'mod2', 1);
    var n = data.f.length, z = Y.circuit.impedance(c.prog, data.f, result.p), sum = 0, weighted = 0, samples = [], curve = new Float64Array(2 * n), res = new Float64Array(2 * n);
    var step = Math.max(1, Math.ceil(n / 128));
    for (var i = 0; i < n; i++) {
      var scale = Math.max(Math.hypot(data.zr[i], data.zi[i]), 1e-30);
      var r = (z.re[i] - data.zr[i]) / scale, v = (z.im[i] - data.zi[i]) / scale;
      if (!isFinite(r) || !isFinite(v)) return null;
      curve[2 * i] = z.re[i] / scale; curve[2 * i + 1] = z.im[i] / scale;
      sum += r * r + v * v;
      var rw = (z.re[i] - data.zr[i]) * metric.wr[i], iw = (z.im[i] - data.zi[i]) * metric.wi[i];
      weighted += rw * rw + iw * iw; res[2 * i] = rw; res[2 * i + 1] = iw;
      if (i % step === 0 || i === n - 1) samples.push([Math.log10(data.f[i]), 100 * r, 100 * v]);
    }
    samples.sort(function (a, b) { return a[0] - b[0]; });
    var m = 2 * n;
    if (!isFinite(weighted)) return null;
    // Known sigma: Gaussian deviance. Otherwise estimate a common weighted noise scale.
    // Weighted data energy is constant across models; normalizing it makes display unit-invariant.
    var loss = metric.sigma ? weighted : m * Math.log(Math.max(weighted / metric.energy, 1e-24));
    var score = -loss - (c.prog.names.length + metric.penalty * c.elements) * Math.log(m);
    var e = { cdc: c.prog.cdc, elements: c.elements, parameters: c.prog.names.length, score: score, lw: score / 2,
      rms: 100 * Math.sqrt(sum / n), samples: samples, result: result, chi2: weighted, curve: curve, key: c.key || '', canon: c.canon || '' };
    if (metric.mode === 'bayes') {
      var fit = { prog: c.prog, p: result.p, jtj: result.jtj, free: result.free, chi2: weighted, m: m, sigma: metric.sigma, energy: metric.energy };
      e.noise = Y.modelRank.noiseOf(fit, c.prog.names.length); e.m = m;
      // ln evidence when only the fraction share of the points is independent and the best fit says this of the noise (Y.modelRank.ranking)
      e.at = function (share, noise) {
        fit.share = share; fit.noise = noise;
        var ev = Y.modelRank.evidence(fit, metric.priors, metric.ranges);
        return ev ? ev.lnZ : Y.modelRank.likelihood(fit).lnL - c.prog.names.length * Math.log(m) / 2;   // no curvature: BIC approximation
      };
      var sorted = new Float64Array(2 * n);
      metric.byFreq.forEach(function (from, to) { sorted[2 * to] = res[2 * from]; sorted[2 * to + 1] = res[2 * from + 1]; });
      e.rho = Y.modelRank.correlation(sorted);
      e.weight = Y.modelRank.weightOf(metric.priors, e.canon);
      e.lnZ = e.at(1);
      e.lw = e.weight > 0 ? e.lnZ + Math.log(e.weight) : -Infinity;
    } else e.lnZ = e.lw;
    return e;
  }
  // the same worker budget as ordinary fits (Y.pool.size)
  function workerCount() { return Y.pool && Y.pool.size ? Y.pool.size() : Math.max(1, Math.min(12, (navigator.hardwareConcurrency || 4) - 1)); }
  // rows: classes of equivalent circuits (Y.modelRank.addEntry); the representative gives the shown values
  function displayRows(rows, key, ascending) {
    var direction = ascending ? 1 : -1;
    function val(cl) {
      var r = cl.rep;
      switch (key) {
        case 'rank': return rows.indexOf(cl);
        case 'cdc': return r.cdc;
        case 'equiv': return cl.members.length;
        case 'prob': case 'score': return cl.lw;
        case 'evidence': return cl.lnZ != null ? cl.lnZ : r.lnZ;
        case 'prior': return cl.weight != null ? cl.weight : (r.weight == null ? 0 : r.weight);
        case 'status': return r.result.msg;
        case 'notes': return (r.notes || []).join('; ');
        case 'hits': return (r.hits || 0) / (r.starts || 1);
        case 'residuals': return r.rms;
        default: return r[key];
      }
    }
    return rows.slice().sort(function (a, b) {
      var av = val(a), bv = val(b);
      return direction * (typeof av === 'string' ? av.localeCompare(bv) : av - bv) || b.lw - a.lw;
    });
  }
  // a circuit being searched: its starts, its short fits and their groups not yet finished, the best full fit, how many
  // starts came to it, the best full fit kept for the table
  function newItem(c, seed) {
    return { c: c, rng: streamFor(seed, c.prog.cdc), started: 0, job0: null, shorts: [], groups: [], converged: false, left: 0,
             best: null, hits: 0, kept: null, retained: false };
  }
  // one more full fit of the item, from a group of count starts: the best minimum and the number of starts that came to
  // it (groups whose full fits end at the same χ² within SAME_MIN count together)
  function consider(item, entry, q, count) {
    if (!entry) return;
    var b = item.best;
    entry.hits = count || 1;
    if (!b || entry.chi2 < b.chi2 * (1 - SAME_MIN)) { item.best = entry; item.hits = entry.hits; }
    else if (entry.chi2 <= b.chi2 * (1 + SAME_MIN)) { item.hits += entry.hits; if (entry.lw > b.lw) item.best = entry; }
    if (q && !q.reject && (!item.kept || entry.lw > item.kept.lw)) { entry.notes = q.notes; item.kept = entry; }
  }
  function plot(canvas, samples) {
    var ctx = canvas.getContext('2d'); if (!ctx) return;
    canvas.width = 340; canvas.height = 110;
    var xs = samples.map(function (s) { return s[0]; }), xmin = Math.min.apply(null, xs), xmax = Math.max.apply(null, xs);
    var peak = Math.max(0.01, Math.max.apply(null, samples.map(function (s) { return Math.max(Math.abs(s[1]), Math.abs(s[2])); })));
    var power = Math.pow(10, Math.floor(Math.log10(peak))), ymax = Math.ceil(peak / power) * power;
    // colours and font from style.css (Y.theme): axis text, grid, and the report colours of Zr and Zi; Zi is also
    // dashed, so the two differ by more than their colour
    var th = Y.theme.get();
    ctx.font = '12px ' + th.font; ctx.fillStyle = th.ink2; ctx.strokeStyle = th.axis;
    [-1, 0, 1].forEach(function (v) {
      var y = 44 - 32 * v; ctx.beginPath(); ctx.moveTo(65, y); ctx.lineTo(328, y); ctx.stroke();
      ctx.textAlign = 'right'; ctx.fillText(short(v * ymax) + '%', 61, y + 4);
    });
    ctx.textAlign = 'center';
    [0, .5, 1].forEach(function (fraction) {
      var x = 65 + 263 * fraction, logf = xmin + fraction * (xmax - xmin);
      ctx.beginPath(); ctx.moveTo(x, 76); ctx.lineTo(x, 81); ctx.stroke();
      ctx.textAlign = fraction === 1 ? 'right' : 'center';             // the last label ends at its tick, inside the canvas
      ctx.fillText(hz(Math.pow(10, logf)), fraction === 1 ? x + 4 : x, 94);
    });
    ctx.textAlign = 'center';
    ctx.fillText('f /Hz, log scale', 196, 108);
    [1, 2].forEach(function (j) {
      ctx.strokeStyle = j === 1 ? th.reportZr : th.reportZi; ctx.setLineDash(j === 1 ? [] : [5, 3]); ctx.beginPath();
      samples.forEach(function (s, i) { var x = 65 + 263 * (s[0] - xmin) / (xmax - xmin || 1), y = 44 - 32 * s[j] / ymax;
        if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y); }); ctx.stroke();
    });
    ctx.setLineDash([]);
    canvas.title = 'Residuals / |Z| (%), log frequency; Zr solid, Zi dashed. Range ±' + ymax.toPrecision(3) + '%';
  }
  // axis numbers of the residual thumbnails: 2 significant digits without exponent notation (200, 0.5), frequencies with an SI
  // prefix (1.2k, 35m)
  function short(v) { return String(Number(v.toPrecision(2))); }
  function hz(f) {
    var u = [[1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ']];
    for (var i = 0; i < u.length; i++) if (f >= u[i][0] * 0.9995 || i === u.length - 1) return short(f / u[i][0]) + u[i][1];
  }
  function num(v) { v = String(v == null ? '' : v).trim().replace(',', '.'); return v === '' ? NaN : Number(v); }
  function pct(x) { return !(x > 0) ? '0' : x >= 99.95 ? '100' : x >= 10 ? x.toFixed(1) : x >= 0.01 ? x.toPrecision(2) : '<0.01'; }
  // prior weight: about the number of papers that use the circuit, a small number for the unlisted ones
  function weightText(w) { return w == null ? '—' : w >= 100 ? String(Math.round(w)) : w === 0 ? '0' : w >= 0.001 ? String(Number(w.toPrecision(2))) : w.toExponential(0).replace('-', '−'); }
  // catalog/priors.txt (editable literature prior); the built-in parameter priors and a uniform circuit prior without it
  async function loadPriors(signal) {
    try {
      var text = await catalogText('priors.txt', signal);
      if (text !== null) { var read = Y.modelRank.parsePriors(text); if (fromDisk()) read.source = 'catalog/bundle.js'; return read; }
    } catch (e) { if (e && e.name === 'AbortError') throw e; }
    var pr = Y.modelRank.builtin(); pr.warnings.push('catalog/priors.txt not found: uniform circuit prior'); return pr;
  }
  async function open() {
    var reason = why(); if (reason) { Y.ui.toast(reason, 'warn'); return; }
    var ds = Y.state.selected()[0], setup = document.createElement('div'), seed0 = Math.floor(Math.random() * 1e9);
    var DEFAULT_KINDS = { R: 1, C: 1, L: 1, Q: 1, W: 1 };
    setup.innerHTML = '<label>Maximum elements <select class="search-max">' + Array.from({ length: fromDisk() ? DISK_MAX : 7 }, function (_, i) {
      return '<option' + (i === 4 ? ' selected' : '') + '>' + (i + 1) + '</option>'; }).join('') + '</select></label>' +
      (fromDisk() ? '<p class="hint">Circuits of up to ' + DISK_MAX + ' elements, as this page was opened from disk. For 6 and 7 elements, open the program from a web server (Help, Running it).</p>' : '') + '<p>Allowed circuit elements</p><div class="search-kinds">' + kinds.map(function (k) {
      return '<label><input type="checkbox" value="' + k + '"' + (DEFAULT_KINDS[k] ? ' checked' : '') + '> ' + k + '</label>'; }).join(' ') + '</div>' +
      '<p class="hint">The shipped circuit catalogue covers combinations of R, C, L, Q and W. Circuits with Wo, Ws, G or HN are fitted only if they are listed in catalog/priors.txt.</p>' +
      '<p><label><input type="checkbox" class="search-large"> Also fit the circuits listed in catalog/priors.txt that have more elements than the maximum</label></p>' +
      '<p><label>Ranking <select class="search-mode"><option value="bayes" selected>Bayesian: evidence × literature prior (catalog/priors.txt)</option>' +
      '<option value="bic">BIC: fit + complexity penalty</option></select></label></p>' +
      '<p><label>BIC element penalty λ <input class="search-penalty" type="range" min="0" max="10" step="0.25" value="1" disabled> <output class="search-penalty-value">1</output></label></p>' +
      '<p><label>Random starts per circuit <select class="search-starts">' + START_CHOICES.map(function (n) {
        return '<option' + (n === DEFAULT_STARTS ? ' selected' : '') + '>' + n + '</option>'; }).join('') + '</select></label> ' +
      '<label>Seed <input class="search-seed" inputmode="numeric" size="11" value="' + seed0 + '"></label></p>' +
      '<p class="hint">Each start is the best of ' + DRAWS + ' random draws inside the measured frequency and |Z| window. Every start gets a short fit; the best ' + FINISH + ' different ones are fitted to the end. More starts take longer and miss the best fit less often. The same seed gives the same starts.</p>' +
      '<p>Discard circuits with <label><input type="checkbox" class="search-drop-bounds"> a parameter at a limit</label> ' +
      '<label><input type="checkbox" class="search-drop-se"> a standard error above</label> <input class="search-maxse" inputmode="decimal" size="4" value="50"> %</p>' +
      '<p class="search-error" role="alert"></p>';
    setup.querySelector('.search-penalty').oninput = function () { setup.querySelector('.search-penalty-value').textContent = this.value; };
    var modeSel = setup.querySelector('.search-mode');
    if (modeSel) modeSel.onchange = function () { setup.querySelector('.search-penalty').disabled = modeSel.value !== 'bic'; };
    function fail(msg) { setup.querySelector('.search-error').textContent = msg; return false; }
    setup.className = 'search-setup';
    var ok = await Y.ui.modal({ title: 'Search models', body: setup, wide: true, buttons: [{ label: 'Cancel' }, { label: 'Search', primary: true, value: true,
      onClick: function () {
        if (!setup.querySelector('.search-kinds input[type=checkbox]:checked')) return fail('Select at least one element.');
        var penalty = Number(setup.querySelector('.search-penalty').value);
        if (!isFinite(penalty) || penalty < 0 || penalty > 10 || setup.querySelector('.search-penalty').value.trim() === '') return fail('Element penalty must be from 0 to 10.');
        var sd = setup.querySelector('.search-seed').value.trim();
        if (!/^\d{1,10}$/.test(sd) || Number(sd) > 4294967295) return fail('Seed must be a whole number from 0 to 4294967295.');
        var mx = num(setup.querySelector('.search-maxse').value);
        if (!(mx > 0 && isFinite(mx))) return fail('The standard-error limit must be a positive number.');
      } }] });
    if (!ok) return;
    // the page stayed live while the setup was open: a file that finished reading may have selected its dataset
    reason = why() || (Y.state.selected()[0] !== ds ? 'Another dataset is selected now. Start the search again.' : '');
    if (reason) { Y.ui.toast('The search did not start: things changed while its settings were open. ' + reason, 'warn'); return; }
    var max = Number(setup.querySelector('.search-max').value), allowed = {};
    setup.querySelectorAll('.search-kinds input[type=checkbox]:checked').forEach(function (e) { allowed[e.value] = true; });
    modeSel = setup.querySelector('.search-mode');
    var mode = modeSel && modeSel.value === 'bic' ? 'bic' : 'bayes';
    var large = setup.querySelector('.search-large'), anySize = !!(large && large.checked);
    var nStarts = Number(setup.querySelector('.search-starts').value), seed = Number(setup.querySelector('.search-seed').value.trim()) >>> 0;
    var filters = { bounds: setup.querySelector('.search-drop-bounds').checked, se: setup.querySelector('.search-drop-se').checked,
                    maxSE: num(setup.querySelector('.search-maxse').value) };
    var data = Y.state.fitData(ds), st = Y.state.S.settings;
    if (!data.f.length || Array.from(data.f).some(function (f) { return !(f > 0) || !isFinite(f); })) {
      Y.ui.toast('Model search needs unmasked points with positive, finite frequencies. Unmask points (Data, Unmask) or select another dataset.', 'warn'); return;
    }
    var penalty = mode === 'bic' ? Number(setup.querySelector('.search-penalty').value) : 0, ranges = dataRanges(data), metric;
    try { metric = scoring(data, st.weight, penalty, { mode: mode, ranges: ranges }); }
    catch (e) { Y.ui.toast(Y.ui.sentence(e.message), 'err'); return; }
    var settings = { method: st.method, weight: st.weight, maxIter: st.maxIter, tol: st.tol, hessian: mode === 'bayes' };
    var ranked = Y.modelRank.ranking(100), rows = ranked.rows, selected = null, stopped = false, closed = false, active = null, controller = new AbortController();
    var activeModels = [], priorText = '', chosen = null;
    var scanned = 0, listed = 0, fitted = 0, invalid = 0, excluded = 0, attempts = 0, rejected = 0, total = null, workers = workerCount(), label = 'Loading catalogue', dirty = true;
    var sortKey = 'score', ascending = false;
    var body = document.createElement('div');
    // [key, title, class of the column (style.css: c-num right-aligned, c-code circuit codes …)]
    var columns = [['rank', 'Rank', 'c-num'], ['cdc', 'Circuit', 'c-code'], ['equiv', 'Equivalent', 'c-eq'], ['elements', 'Elements', 'c-num'], ['parameters', 'Parameters', 'c-num'],
                   ['prob', 'P %', 'c-num c-prob'], ['score', 'Δ ln P', 'c-num'], ['evidence', 'Δ ln Z', 'c-num'], ['prior', 'Prior', 'c-num'], ['rms', 'RMS %', 'c-num'], ['hits', 'Same minimum', 'c-num'],
                   ['status', 'Fit status', 'c-status'], ['notes', 'Notes', 'c-notes'], ['residuals', 'Residuals', 'c-res']];
    body.innerHTML = '<p class="search-status" role="status"></p><progress class="search-progress" aria-label="Model search progress"></progress>' +
      '<p class="search-note" role="alert"></p>' +
      (mode === 'bayes' ? '<p class="search-prior"><label>Literature prior <select class="search-strength"><option value="full" selected>Full: the weights of catalog/priors.txt</option>' +
        '<option value="weak">Weak: square root of the weights above 1</option><option value="none">None: evidence of the data only</option></select></label></p>' : '') +
      '<details class="search-how"><summary>How the ranking works, and the counts of this search</summary><p class="search-count"></p><p>' + (mode === 'bayes' ? 'Ranked by posterior probability: Laplace evidence of the fit (fit quality and an Occam factor for each parameter, against priors scaled to the measured window) × literature prior of the circuit (Prior: its weight in catalog/priors.txt). All circuits are compared with the noise that the best fit of the search leaves (or with measured σ). When its residuals vary smoothly with frequency, the points count as fewer independent ones (at least 15 values), so a slightly better fit does not outweigh the prior; if that share is low, try more elements. ' +
        'Δ ln Z is the evidence alone against the first row: above 0, the data favour that circuit and only the prior puts it lower. The list Literature prior ranks the same fits again with a weaker prior or without it: a circuit that stays first does not owe it to its popularity. ' :
        'Ranked by BIC (fit weighting, ln m per parameter and λ ln m per element); P % from BIC weights. ') +
      'P % is relative to all circuits searched (equivalent ones counted once); Δ ln P against the best. Equivalent: circuits with the same elements whose model curves differ by less than ' + (100 * Y.modelRank.EQUIV) + '% of the residuals (they cannot be told apart on these data) are one row, ranked as one model (highest prior of its forms, mean evidence); choose one in the list to apply it. ' +
      'Circuits that need a CPE with n of ' + N_MIN + ' or less are rejected: such a CPE stands for a resistor. ' +
      nStarts + ' starts per circuit (seed ' + seed + '), each with a short fit of up to ' + SHORT + ' iterations; the best ' + FINISH + ' different ones are fitted to the end with your fit settings. Notes: parameters at a limit or with a standard error above ' + filters.maxSE + '%' +
      (filters.bounds || filters.se ? '; circuits with ' + [filters.bounds ? 'a parameter at a limit' : '', filters.se ? 'such a standard error' : ''].filter(Boolean).join(' or ') + ' are discarded' : '') +
      '. Same minimum: starts whose short fit led to the best fit. Residuals: Zr solid, Zi dashed, normalized by |Z|. Click a row to select it; click a column title to sort.</p></details>' +
      '<div class="search-scroll"><table class="search-results"><thead><tr>' + columns.map(function (c) {
      return '<th data-sort="' + c[0] + '" class="' + c[2] + '"><button type="button">' + c[1] + '</button></th>'; }).join('') + '</tr></thead><tbody></tbody></table></div>';
    body.querySelectorAll('th[data-sort]').forEach(function (th) {
      th.querySelector('button').onclick = function () {
        var key = th.getAttribute('data-sort'); ascending = sortKey === key ? !ascending : ['score', 'prob', 'evidence', 'prior'].indexOf(key) < 0; sortKey = key; dirty = true; holdSelect = null; selectMouse = false; render();
      };
    });
    var buttons, dlgEl = null, timer, holdSelect = null, selectMouse = false, focusAfter = false, byUser = false, clicked = null;
    function selectActive(table) {
      if (!holdSelect) return false;
      if (table && table.contains && !table.contains(holdSelect)) { holdSelect = null; selectMouse = false; return false; }
      return true;
    }
    function syncSelection(table) {
      if (!table || !table.children) return;
      for (var i = 0; i < table.children.length; i++) {
        var row = table.children[i], on = row._cl === selected;
        row.className = on ? 'selected' : '';
        if (on) row.setAttribute('aria-current', 'true');
        else if (row.removeAttribute) row.removeAttribute('aria-current');
      }
    }
    function retain(item) {
      var e = item.kept;
      if (!e || item.retained) return;
      item.retained = true;
      if (e === item.best) e.hits = item.hits;
      e.starts = item.started; e.lo = item.job0.lo; e.hi = item.job0.hi;
      if (ranked.add(e)) dirty = true;
    }
    // ranks again when a better fit has changed the noise or the share of independent points, or with another strength of the
    // prior; the row chosen by the user stays chosen, the one chosen at the end of the search is the first
    function rerank(change) {
      var was = selected;
      if (!change()) return;
      dirty = true;
      if (!was) return;
      selected = byUser ? rowOf(form(was)) : rows[0] || null;
      if (selected && byUser && was.pick) selected.pick = was.pick;
    }
    // the circuit of a row that Apply circuit installs: the one chosen in its list; in the selected row, the one that the row
    // showed when it was clicked, although another form can have become its first one since; else its first one
    function form(cl) {
      return cl.pick || (cl === selected && byUser && cl.members.some(function (m) { return m.cdc === clicked; }) ? clicked : cl.rep.cdc);
    }
    // the row of a circuit in the table as it is now: it may have been ranked again while a list in it was open
    function rowOf(cdc) { return rows.find(function (cl) { return cl.members.some(function (m) { return m.cdc === cdc; }); }) || null; }
    function settle(exact) { rerank(function () { return ranked.settle(exact); }); }
    function selectFirst() { if (!selected && rows.length) { selected = rows[0]; byUser = false; } }
    var strength = body.querySelector('.search-strength');
    if (strength) strength.onchange = function () {
      holdSelect = null; selectMouse = false;
      rerank(function () { return ranked.use(strength.value); });
      if (stopped) selectFirst();
      render();
    };
    // all fits of a circuit are done
    function finished(item) { fitted++; if (item.kept) retain(item); else rejected++; }
    function stop() {
      var wasStopped = stopped;
      stopped = true; controller.abort(); if (active) active.cancel();
      activeModels.forEach(retain); activeModels = [];
      if (!wasStopped) { label = 'Stopped, results kept'; settle(true); selectFirst(); dirty = true; render(); }
    }
    function render() {
      if (closed) return;
      if (!stopped && !holdSelect) settle();
      body.querySelector('.search-status').textContent = total === null ? label + (stopped ? '.' : ', counting eligible models…') :
        label + ' · ' + fitted + ' of ' + total + ' models done' + (stopped || fitted >= total ? '' : ', ' + (total - fitted) + ' remaining') + '.' +
        ({ weak: ' Ranked with the weak prior.', none: ' Ranked by the evidence only.' }[ranked.strength] || '') +
        (stopped && selected ? selected === rows[0] && form(selected) === selected.rep.cdc ? ' The top circuit is selected.' : ' ' + form(selected) + ' is selected.' : '');
      body.querySelector('.search-count').textContent = scanned + ' models scanned · ' + (listed ? listed + ' added from catalog/priors.txt · ' : '') + fitted + ' circuits fitted · ' + attempts + ' fits completed · ' +
        invalid + ' invalid/skipped · ' + (excluded ? excluded + ' excluded (prior weight 0) · ' : '') +
        rejected + ' rejected (no converged fit, or n of a CPE at ' + N_MIN + (filters.bounds || filters.se ? ', or discarded by your filters' : '') + ') · ' + workers + ' workers' + (priorText ? ' · ' + priorText : '') +
        (mode === 'bayes' && ranked.best ? ' · noise: ' + (ranked.best.noise.dof === Infinity ? 'the measured σ' : 'residuals of ' + ranked.best.cdc + ' (rms ' + ranked.best.rms.toPrecision(3) + ' %)') + ' · independent points: ' + pct(100 * ranked.share) + ' %' : '') + '.';
      var progress = body.querySelector('.search-progress');
      if (total !== null) { progress.max = Math.max(1, total); progress.value = total ? fitted : 1; }
      else if (stopped) { progress.max = 1; progress.value = 0; }           // a stopped search: no running bar
      if (buttons) {
        // after the search Stop goes and Cancel becomes Close; focus that was on Stop moves to the chosen row
        var onStop = document.activeElement === buttons[0];
        buttons[0].hidden = stopped; buttons[1].textContent = stopped ? 'Close' : 'Cancel';
        if (stopped && onStop) focusAfter = true;
      }
      if (!dirty) return;
      var table = body.querySelector('tbody');
      if (selectActive(table)) return;
      dirty = false;
      // the row with the keyboard focus gets it back in the new table, wherever its circuit stands there
      var at = document.activeElement, from = at && Array.prototype.find.call(table.children, function (tr) { return tr === at || (tr.contains && tr.contains(at)); }), code = from && from._cl.rep.cdc;
      table.textContent = '';
      body.querySelectorAll('th[data-sort]').forEach(function (th) {
        var key = th.getAttribute('data-sort'), col = columns.find(function (c) { return c[0] === key; });
        th.setAttribute('aria-sort', key === sortKey ? (ascending ? 'ascending' : 'descending') : 'none');
        th.querySelector('button').textContent = col[1] + (key === sortKey ? (ascending ? ' ↑' : ' ↓') : '');
      });
      var best = rows.length ? rows[0].lw : 0, logTotal = Y.modelRank.logTotal(rows, ranked.other);
      function lnPrior(w) { w = w > 0 ? Y.modelRank.STRENGTHS[ranked.strength](w) : 0; return w > 0 ? Math.log(w).toFixed(2) : '−∞'; }
      displayRows(rows, sortKey, ascending).forEach(function (cl) {
        var r = cl.rep, tr = document.createElement('tr'); tr._cl = cl; tr.tabIndex = 0; tr.className = cl === selected ? 'selected' : '';
        if (cl === selected) tr.setAttribute('aria-current', 'true');      // the row chosen for Apply (aria-selected is for grids)
        tr.setAttribute('aria-label', 'Rank ' + (rows.indexOf(cl) + 1) + ', circuit ' + r.cdc + (cl === selected ? ', chosen' : '') + '. Enter chooses it.');
        function cell(text, title) { var td = document.createElement('td'); td.textContent = text; if (title) td.title = title; td.className = columns[tr.children.length][2]; tr.appendChild(td); return td; }
        cell(rows.indexOf(cl) + 1); cell(r.cdc);
        var eq = cell(cl.members.length > 1 ? '' : '—');
        if (cl.members.length > 1) {
          var sel = document.createElement('select');
          sel.setAttribute('aria-label', 'Equivalent circuits of ' + r.cdc);
          cl.members.forEach(function (m) {
            var o = document.createElement('option'); o.value = m.cdc;
            o.textContent = m.cdc + (m === r ? '' : ' (Δ ln P ' + (m.lw - r.lw).toFixed(1) + ')'); o.selected = m.cdc === form(cl); sel.appendChild(o);
          });
          sel.onmousedown = function () { holdSelect = sel; selectMouse = true; };
          sel.onfocus = function () { holdSelect = sel; };
          sel.onblur = function () { if (holdSelect === sel) { holdSelect = null; selectMouse = false; render(); } };
          sel.onkeydown = function (ev) {
            // the row must not take the keys of the list (Enter, the arrows); the page still gets F9 and those with Ctrl
            if (ev && ev.stopPropagation && ev.key !== 'F9' && !ev.ctrlKey && !ev.metaKey) ev.stopPropagation();
            if (ev && ev.key === 'Escape' && holdSelect === sel) { holdSelect = null; selectMouse = false; render(); }
          };
          sel.onchange = function () {
            cl = rowOf(sel.value) || cl;
            cl.pick = sel.value; selected = cl; byUser = true; dirty = true;
            if (selectMouse) { holdSelect = null; selectMouse = false; render(); }
            else syncSelection(table);
          };
          sel.onclick = function (ev) { if (ev && ev.stopPropagation) ev.stopPropagation(); };
          eq.appendChild(sel);
        }
        cell(r.elements); cell(r.parameters);
        var cw = cl.weight != null ? cl.weight : r.weight, cLnZ = cl.lnZ != null ? cl.lnZ : r.lnZ, pCanon = cl.priorCanon || r.canon;
        var pProb = isFinite(cl.lw) && isFinite(logTotal) ? 100 * Math.exp(cl.lw - logTotal) : 0;
        cell(pct(pProb));
        cell(isFinite(cl.lw) && isFinite(best) ? (cl.lw - best).toFixed(1) : '−∞', mode === 'bayes' && cLnZ != null ? 'ln evidence ' + cLnZ.toFixed(1) + ', ln prior ' + lnPrior(cw) : '');
        cell(mode === 'bayes' && isFinite(cLnZ) ? (cLnZ - rows[0].lnZ).toFixed(1) : '—', mode === 'bayes' ? 'Evidence of the data alone, against the circuit ranked first' : '');
        cell(mode === 'bayes' ? weightText(cw) : '—', mode === 'bayes' ? ((Y.modelRank && metric.priors.circuits[pCanon]) ? 'Listed in catalog/priors.txt: ' + (metric.priors.circuits[pCanon].note || metric.priors.circuits[pCanon].code) : metric.priors.unlisted.length ? 'Not listed in catalog/priors.txt: weight from the number of elements and the structure' : 'Not listed: default weight') : '');
        cell(r.rms.toPrecision(4)); cell((r.hits || 0) + ' / ' + (r.starts || 0)); cell(r.result.msg); cell((r.notes || []).join('; '));
        var td = document.createElement('td'); td.className = 'c-res';
        var canvas = document.createElement('canvas'); canvas.setAttribute('role', 'img'); canvas.setAttribute('aria-label', 'Zr and Zi relative residuals of ' + r.cdc); td.appendChild(canvas); tr.appendChild(td); plot(canvas, r.samples);
        function choose() { selected = rowOf(r.cdc) || cl; clicked = r.cdc; byUser = true; dirty = true; holdSelect = null; selectMouse = false; render(); }
        tr.onclick = choose; tr.onkeydown = function (e) { if (e.target && (e.target.tagName === 'SELECT' || e.target.tag === 'select')) return; if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(); } }; table.appendChild(tr);
      });
      body.querySelector('.search-results').classList.toggle('no-equiv', !rows.some(function (cl) { return cl.members.length > 1; }));
      if (selected) note('');
      if (focusAfter) {
        focusAfter = false;
        var row = table.querySelector('tr.selected');
        if (row) row.focus(); else if (buttons) buttons[1].focus();
      } else if (code) {
        var now = rowOf(code), tr = now && Array.prototype.find.call(table.children, function (x) { return x._cl === now; });
        if (tr) tr.focus({ preventScroll: true });
      }
    }
    function note(msg) { body.querySelector('.search-note').textContent = msg; }
    Y.state.setBusy(true, 'the model search');
    // asked before the dialog closes without a circuit: the results take long to compute and are not kept anywhere else
    function leave() {
      return !rows.length ? null : { text: 'Close without applying a circuit? The ' + (rows.length === 1 ? 'circuit' : rows.length + ' circuits') + ' found ' + (rows.length === 1 ? 'is' : 'are') + ' not kept: to see ' +
        (rows.length === 1 ? 'it' : 'them') + ' again, the search must run again.', yes: 'Discard the results', no: 'Back to the results' };
    }
    var dialog = Y.ui.modal({ title: 'Model search results', size: 'xl', body: body, leave: leave, buttons: [
      { label: 'Stop', close: false, onClick: stop }, { label: 'Cancel', value: null },
      { label: 'Apply circuit', primary: true, value: 'apply', onClick: function () {
        if (rows.indexOf(selected) < 0) { note(rows.length ? 'Choose a circuit in the list first.' : stopped ? 'No circuit to apply: this search kept none.' : 'No circuit to apply yet. Wait for the first results.'); return false; }
        // taken before the search stops: the last ranking can move the row out of the table
        var code = form(selected);
        chosen = selected.members.find(function (m) { return m.cdc === code; }) || selected.rep;
        stop(); } }],
      onOpen: function (b) { var dlg = dlgEl = b.closest('dialog'); dlg.classList.add('search-dialog'); buttons = dlg.querySelectorAll('.btns button'); buttons[0].focus(); render(); } });
    timer = setInterval(render, 400);
    async function run() {
      try {
        var priors = await loadPriors(controller.signal), present = Object.create(null);
        if (mode === 'bayes') {
          metric.priors = priors;
          priorText = 'priors: ' + metric.priors.source + ' (' + metric.priors.listed + ' circuits listed, ' +
            (metric.priors.unlisted.length ? 'others weighted by their structure' : 'default weight ' + metric.priors.defaultWeight) + ')' +
            (metric.priors.warnings.length ? ', ' + metric.priors.warnings.length + ' warning(s): ' + metric.priors.warnings.slice(0, 3).join('; ') : '');
        }
        var catalogue = [];
        // Count and filter before fitting so the progress denominator stays exact.
        for (var n = 1; n <= max && !stopped; n++) {
          var name = 'models_' + n + '_elements';
          var text = await catalogText(name + '.txt', controller.signal);
          if (text === null && !fromDisk()) text = await catalogText(name, controller.signal);          // the name without its extension
          if (text === null) throw new Error('the file catalog/' + name + '.txt is missing');
          var lines = text.split(/\r?\n/);
          for (var i = 0; i < lines.length && !stopped; i++) {
            var cdc = lines[i].trim(); if (!cdc || cdc[0] === '#') continue;
            scanned++;
            if (scanned % 250 === 0) await new Promise(function (r) { setTimeout(r, 0); });
            if (stopped) break;
            try {
              var c = candidate(cdc, allowed, n);
              if (!c) continue;
              if (priors.circuits[c.canon]) present[c.canon] = true;
              if (c.prog.names.length >= 2 * data.f.length) { invalid++; continue; }
              if (mode === 'bayes' && !(Y.modelRank.weightOf(metric.priors, c.canon) > 0)) { excluded++; continue; }
              catalogue.push({ cdc: cdc, count: n });
            } catch (_) { invalid++; }
          }
        }
        if (stopped) return;
        // the listed circuits come first: they are few, and a search that is stopped early has then tried them
        var extra = listedCircuits(priors, present, allowed, max, anySize).filter(function (item) {
          if (item.parameters < 2 * data.f.length) return true;
          invalid++; return false;
        });
        listed = extra.length;
        catalogue = extra.concat(catalogue);
        total = catalogue.length; render();
        // One queue for all the fits, so that no worker waits for the slowest fit of the others.
        var at = 0, shortTasks = [], fullTasks = [];
        label = 'Fitting models';
        // the next circuit of the catalogue: its short fits
        function openNext() {
          var entry = catalogue[at++], item = newItem(candidate(entry.cdc, allowed, entry.count), seed);
          var js = jobs(item.c, data, settings, item.rng, nStarts, ranges);
          item.job0 = js[0]; item.started = item.left = nStarts;
          activeModels.push(item);
          js.forEach(function (j, i) { shortTasks.push({ job: shortJob(j), item: item, start: i }); });
        }
        // the full fits of the best groups of a circuit; when none of them converges, of the next best ones
        function finishBest(item) {
          var best = item.converged ? [] : item.groups.splice(0, FINISH);
          item.left = best.length;
          best.forEach(function (g) { fullTasks.push({ job: finishJob(item.job0, g.result), item: item, count: g.count }); });
          if (!best.length) { activeModels.splice(activeModels.indexOf(item), 1); finished(item); }
        }
        // small chunks when the catalogue is used up: the last fits are shared between the workers
        active = Y.pool.fitQueue(function () {
          if (stopped) return null;
          if (fullTasks.length) return fullTasks.splice(0, at < total ? CHUNK_FULL : 1);
          if (!shortTasks.length && at < total) openNext();
          return shortTasks.splice(0, at < total ? CHUNK : Math.max(1, Math.min(CHUNK, Math.ceil(shortTasks.length / workers))));
        }, function (result, task) {
          if (closed || stopped) return;
          var item = task.item; attempts++; item.left--;
          if (task.count) {
            if (result.ok && /^converged/.test(result.msg || '')) item.converged = true;
            consider(item, assess(item.c, result, data, metric), quality(item.c, result, filters), task.count);
          } else {
            item.shorts[task.start] = result;
            if (!item.left) { item.groups = groups(item.shorts); item.shorts = []; }
          }
          if (!item.left) finishBest(item);
        }, { workerCount: workers });
        await active.promise; active = null;
        if (!stopped) {
          stopped = true; label = !total ? 'No eligible models' : rows.length ? 'Search complete' : 'Search complete. No circuit converged';
          settle(true); selectFirst();
          focusAfter = !buttons || !dlgEl || !document.activeElement || !dlgEl.contains(document.activeElement) || document.activeElement === buttons[0];
          dirty = true; render();
        }
      } catch (e) {
        if (!stopped) {
          stopped = true; dirty = true;
          label = 'Search stopped: ' + String(e.message).replace(/\.$/, '');
          render();
        }
      }
    }
    // Always stop before releasing app state, including Escape and replacement dialogs.
    var task = run();
    var action = await dialog; closed = true; stop(); clearInterval(timer); await task;
    try {
      if (action === 'apply' && chosen) {
        if (Y.state.S.datasets.indexOf(ds) >= 0) {
          var tree = Y.circuit.parse(chosen.cdc), prog = Y.circuit.compile(tree), lims = {};
          // The search fits inside the default limits of each element (Settings). The limits already set for a
          // parameter of the same name are kept when the fitted value lies inside them; otherwise the limits of the
          // search apply, so the applied fit is never outside its limits.
          var mine = (Y.state.S.model && Y.state.S.model.limits) || {};
          prog.names.forEach(function (name, j) {
            var U = mine[name], v = chosen.result.p[j];
            if (U && isFinite(U.min) && isFinite(U.max) && U.min < U.max && v >= U.min && v <= U.max) lims[name] = U;
            else if (chosen.lo && chosen.hi) lims[name] = { min: chosen.lo[j], max: chosen.hi[j] };
          });
          Y.history.take('apply searched circuit');
          Y.state.setModel(tree, { limits: lims });
          prog.names.forEach(function (name) { ds.fit[name] = true; });
          var meta = Object.assign({}, settings);
          if (data.sr) { meta.weight = 'sigma'; meta.sigma = data.sigma; }
          Y.state.applyResult(ds, chosen.result, meta);
          Y.bus.emit('params', {});
          Y.bus.emit('stats');
          var L = (Y.state.S.model && Y.state.S.model.limits) || {}, outside = prog.names.filter(function (name, j) { var v = chosen.result.p[j]; return L[name] && (v < L[name].min || v > L[name].max); });
          if (outside.length) Y.ui.toast('Applied ' + chosen.cdc + '. Outside the parameter limits: ' + outside.join(', ') +
            ' (Settings); a bounded fit would move them back inside.', 'warn');
          else Y.ui.toast('Applied ' + chosen.cdc + '.', 'ok');
        }
      }
    } finally { Y.state.setBusy(false); }
  }
  return { open: open, why: why, candidate: candidate, listedCircuits: listedCircuits, jobs: jobs, startValues: startValues, dataRanges: dataRanges, streamFor: streamFor,
           assess: assess, displayRows: displayRows, workerCount: workerCount, plot: plot, scoring: scoring, loadPriors: loadPriors,
           quality: quality, shortJob: shortJob, finishJob: finishJob, groups: groups, consider: consider, newItem: newItem };
})();
