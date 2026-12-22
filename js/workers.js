/*  Worker pool. Workers are created from a Blob that contains the core modules (Y.coreSources), so no
 *  separate worker file has to be fetched: this works from file:// as well as from a web server.
 *  If workers cannot be created, jobs run on the main thread in small time slices.
 *
 *  Y.pool.fitMany(jobs, onResult, onProgress) -> { promise, cancel, stopped }
 *  Y.pool.globalFit(job) -> { promise, cancel }
 *  Stop (cancel) takes effect at once: the workers still fitting are terminated and replaced by fresh ones.
 *  A worker only stops by itself on an error outside the fit code, in practice when it runs out of memory: it is
 *  replaced, the job it was running is tried once more in a fresh worker (the jobs after it in the same chunk never
 *  started and are tried again without a strike), and a job that stops a worker twice is reported as failed. The main
 *  thread would run out of memory the same way and freeze the page, so jobs run there only when no worker can be made
 *  at all, or when workers stop again and again before any of them has ever started (they cannot work here). A worker
 *  says that it has started with a message { ready: true }, sent once the core modules are loaded.
 *  A global fit takes a worker that is not busy.
 */
Y.pool = (function () {
  'use strict';
  var workers = [], url = null, broken = false;
  // healthy: a worker has started at least once (its ready message, or a result). Workers that stop before any ever did
  // (a blob blocked after it was made, a core module that needs what workers lack) cannot fit at all: after a few such
  // stops the pool is marked broken and the fits run on the main thread instead of all failing as "out of memory". A
  // stop after the start is the fault of the job, which would freeze the page on the main thread: it only fails.
  var healthy = false, earlyStops = 0;
  function giveUp() {
    workers.forEach(function (wk) { try { wk.w.terminate(); } catch (_) { /* */ } });
    workers = []; broken = true;
    if (url) { URL.revokeObjectURL(url); url = null; }
    console.warn('the fit workers stop before they start, so fits run on the main thread');
  }
  // a worker stopped by itself; true when the pool has just been given up (see healthy)
  function stoppedEarly() {
    if (healthy) return false;
    if (++earlyStops < Math.max(3, workers.length + 1)) return false;
    giveUp();
    return true;
  }

  function spawn(wk) { wk.w = new Worker(url); idleHandlers(wk); return wk; }
  // While a worker has no work (new, or done with its jobs), these handlers note that it has started, or that it
  // stopped: it is then ended and taken off the list (init makes others), and when none could start the pool is given up.
  function idleHandlers(wk) {
    var w = wk.w;
    w.onmessage = function () { healthy = true; };
    w.onerror = function (ev) {
      if (ev && ev.preventDefault) ev.preventDefault();
      var at = workers.indexOf(wk);
      if (at < 0 || wk.w !== w) return;
      try { w.terminate(); } catch (_) { /* */ }               // an error while loading does not end the worker
      workers.splice(at, 1);
      if (healthy) return;
      earlyStops++;
      if (!workers.length) giveUp();
    };
  }

  function workerMain() {
    /* global self */
    self.onmessage = function (e) {
      var m = e.data;
      // one message per fit, so that a Stop loses only the fits still running
      if (m.type === 'fit') for (var i = 0; i < m.jobs.length; i++) self.postMessage({ k: m.first + i, result: Y.fit.run(m.jobs[i]), last: i === m.jobs.length - 1 });
      else if (m.type === 'global') self.postMessage({ results: [Y.globalFit.run(m.job)] });
    };
    self.postMessage({ ready: true });
  }

  function size() { return Math.max(1, Math.min(12, (navigator.hardwareConcurrency || 4) - 1)); }

  function init(count) {
    if (broken) return;
    count = count || size();
    try {
      if (!url) {
      var src = 'var Y = {}; Y.defineCore = function (n, f) { f(Y); };\n' + Y.coreSources.join('\n') +
                '\n(' + workerMain.toString() + ')();';
      url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
      }
      while (workers.length > count && !workers[workers.length - 1].busy) workers.pop().w.terminate();
      for (var i = workers.length; i < count; i++) workers.push(spawn({ w: null, busy: false }));
    } catch (e) {
      workers.forEach(function (wk) { try { wk.w.terminate(); } catch (_) { /* */ } });
      broken = true; workers = [];
      if (url) { URL.revokeObjectURL(url); url = null; }      // no worker can ever be made from it
      console.warn('Web Workers unavailable, fitting on the main thread:', e);
    }
  }

  var CRASH_MSG = 'the fit stopped its worker twice (out of memory?), so it was not done';
  // a worker whose work is abandoned (Stop) or that stopped by itself: terminated, and a fresh one takes its place
  function restart(wk) {
    try { wk.w.terminate(); } catch (e) { /* */ }
    wk.busy = false; wk.token = null;
    var at = workers.indexOf(wk);
    if (at < 0) return;
    try { spawn(wk); } catch (e) { workers.splice(at, 1); }
  }

  // run the jobs listed in idx on the main thread, in ~25 ms slices
  function mainThread(jobs, idx, results, onResult, onProgress, state, done) {
    var i = 0;
    (function slice() {
      if (state.cancelled) { done(); return; }
      var t0 = performance.now();
      while (i < idx.length && !state.cancelled && performance.now() - t0 < 25) {
        var k = idx[i++], r = Y.fit.run(jobs[k]);
        if (state.cancelled) break;
        results[k] = r; onResult(r, k); state.done++;
      }
      if (!state.cancelled) onProgress(state.done, jobs.length);
      if (i < idx.length && !state.cancelled) setTimeout(slice, 0); else done();
    })();
  }

  function fitMany(jobs, onResult, onProgress, options) {
    onResult = onResult || function () {};
    onProgress = onProgress || function () {};
    var state = { cancelled: false, done: 0 }, results = new Array(jobs.length), settle = null;
    var promise = new Promise(function (resolve) {
      settle = resolve;
      init(options && options.workerCount);
      var all = jobs.map(function (_, k) { return k; });
      if (broken || !workers.length) { mainThread(jobs, all, results, onResult, onProgress, state, function () { resolve(results); }); return; }
      var next = 0, inflight = 0, fallback = false, retry = [], tries = new Uint8Array(jobs.length);
      var chunk = Math.max(1, Math.min(16, Math.ceil(jobs.length / (workers.length * 6))));
      function put(k, r) { results[k] = r; onResult(r, k); state.done++; onProgress(state.done, jobs.length); }
      // the next jobs for a worker: one to try again first, then the next chunk; token: handlers of earlier work ignored
      function feed(wk) {
        if (fallback || state.cancelled) return;
        var start, end;
        if (retry.length) { start = retry.shift(); end = start + 1; }
        else if (next < jobs.length) { start = next; end = Math.min(jobs.length, next + chunk); next = end; }
        else { wk.busy = false; idleHandlers(wk); if (!inflight) resolve(results); return; }
        var token = {};
        inflight++; wk.busy = true; wk.token = token;
        wk.w.onmessage = function (e) {
          healthy = true;
          var d = e.data;
          if (d.ready || wk.token !== token || fallback || state.cancelled) return;
          put(d.k, d.result);
          if (d.last) { inflight--; feed(wk); }
        };
        wk.w.onerror = function (ev) {
          if (ev && ev.preventDefault) ev.preventDefault();
          if (wk.token !== token || fallback || state.cancelled) return;
          console.warn('a fit worker stopped:', ev && ev.message);
          inflight--;
          // the jobs of the chunk run in order: the first one without a result was running and gets a strike; the
          // ones after it never started and are tried again without one. No strike either when no worker has ever started:
          // the workers are at fault, and stoppedEarly ends the tries
          var running = -1;
          for (var k = start; k < end; k++) if (!results[k]) {
            if (running < 0) {
              running = k;
              if (!healthy || !tries[k]++) retry.push(k); else put(k, { id: jobs[k].id, ok: false, msg: CRASH_MSG });
            }
            else retry.push(k);
          }
          if (!stoppedEarly()) restart(wk);
          if (workers.length) workers.slice().forEach(function (w2) { if (!w2.busy) feed(w2); });
          else {                                         // no worker could be made: the rest on the main thread
            fallback = true; broken = true;
            mainThread(jobs, all.filter(function (k) { return !results[k]; }), results, onResult, onProgress, state, function () { resolve(results); });
          }
        };
        wk.w.postMessage({ type: 'fit', first: start, jobs: jobs.slice(start, end) });
      }
      workers.slice().forEach(feed);
    });
    // Stop: no new fit starts, the workers still fitting are terminated (and replaced), and the promise resolves at
    // once with the results so far; the datasets whose fits were abandoned keep their values. On the main thread
    // (no workers) the fit that is running ends first.
    function cancel() {
      if (state.cancelled) return;
      state.cancelled = true;
      workers.slice().forEach(function (wk) { if (wk.busy) restart(wk); });
      settle(results);
    }
    return { promise: promise, cancel: cancel, stopped: function () { return state.cancelled; } };
  }

  // A global fit is one long job: Stop terminates its worker (a fresh one replaces it) and the promise
  // resolves with { ok: false, cancelled: true }. If its worker stops by itself, the fit is tried once more in a fresh
  // worker, then reported as failed. On the main thread (no workers at all) it cannot be stopped.
  function globalFit(job) {
    var settle = null, wk = null, finished = false, tries = 0;
    function finish(r) { if (finished) return; finished = true; if (wk) { wk.busy = false; wk.token = null; idleHandlers(wk); } settle(r); }
    function send() {
      var token = {};
      wk.busy = true; wk.token = token;
      wk.w.onmessage = function (e) { healthy = true; if (!e.data.ready && wk.token === token) finish(e.data.results[0]); };
      wk.w.onerror = function (ev) {
        if (ev && ev.preventDefault) ev.preventDefault();
        if (finished || wk.token !== token) return;
        console.warn('the global-fit worker stopped:', ev && ev.message);
        if (!stoppedEarly()) restart(wk);
        if (workers.indexOf(wk) < 0) wk = idle();
        if (!wk) { onMain(); return; }                            // no worker can be made now: on the main thread
        if (!healthy || !tries++) { send(); return; }             // once more, in a fresh worker (no strike when none has ever started)
        finish({ ok: false, msg: 'the global fit stopped its worker twice (out of memory?), so it was not done; the parameters are unchanged' });
      };
      wk.w.postMessage({ type: 'global', job: job });
    }
    function idle() { return workers.filter(function (w) { return !w.busy; })[0] || null; }
    function onMain() { wk = null; setTimeout(function () { if (!finished) finish(Y.globalFit.run(job)); }, 0); }
    var promise = new Promise(function (resolve) {
      settle = resolve;
      init();
      wk = broken ? null : idle();                                // never one still busy with other fits
      if (!wk) { onMain(); return; }
      send();
    });
    function cancel() {
      if (finished || !wk) return false;
      restart(wk);
      finish({ ok: false, cancelled: true, msg: 'stopped by the user' });
      return true;
    }
    return { promise: promise, cancel: cancel, global: true };
  }

  return { fitMany: fitMany, globalFit: globalFit, size: size, usingWorkers: function () { init(); return !broken && workers.length > 0; } };
})();
