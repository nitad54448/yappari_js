/*  Worker pool. Workers are created from a Blob that contains the core modules (Y.coreSources), so no
 *  separate worker file has to be fetched: this works from file:// as well as from a web server.
 *  If workers cannot be created, jobs run on the main thread in small time slices.
 *
 *  Y.pool.fitMany(jobs, onResult, onProgress, options) -> { promise, cancel, stopped }     a list of jobs known beforehand; with options.module 'globalFit' the
 *                                                                                  jobs are global fits (the Thorough search makes several, Y.cmd)
 *  Y.pool.fitQueue(next, onResult, options) -> { promise, cancel, stopped }       jobs made while the fits run
 *  Y.pool.drtMany(jobs, onResult, onProgress) -> { promise, cancel, stopped }     as fitMany, with jobs of Y.drt.run
 *  Y.pool.globalFit(job) -> { promise, cancel }
 *  Stop (cancel) takes effect at once: the workers still fitting are terminated and replaced by fresh ones.
 *  An error thrown by onResult, onProgress or next() stops the rest and rejects the promise: the caller never waits for ever.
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
      if (m.type === 'fit') for (var i = 0; i < m.jobs.length; i++) self.postMessage({ k: m.first + i, result: Y[m.module].run(m.jobs[i]), last: i === m.jobs.length - 1 });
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

  function crashMsg(module) { return 'the ' + (module === 'drt' ? 'DRT' : module === 'globalFit' ? 'global fit' : 'fit') + ' stopped its worker twice (out of memory?), so it was not done'; }
  // a worker whose work is abandoned (Stop) or that stopped by itself: terminated, and a fresh one takes its place
  function restart(wk) {
    try { wk.w.terminate(); } catch (e) { /* */ }
    wk.busy = false; wk.token = null;
    var at = workers.indexOf(wk);
    if (at < 0) return;
    try { spawn(wk); } catch (e) { workers.splice(at, 1); }
  }

  // Fits tasks, objects { job: ... } that next() hands out, until it has no more (see fitQueue). onResult(result, task) is
  // called as each fit ends; onProgress(number of fits done) after it, on the main thread once per time slice.
  // options.module: the core module whose run(job) does the work, 'fit' (default), 'drt' or 'globalFit'; options.workerCount: the most workers to use (all)
  function runTasks(next, onResult, onProgress, options) {
    var state = { cancelled: false, done: 0 }, settle = null, fail = null, module = (options && options.module) || 'fit';
    var inflight = [], retry = [], ended = false, count = 0;           // inflight: the chunks at the workers
    var promise = new Promise(function (resolve, reject) { settle = resolve; fail = reject; });
    function end() { ended = true; settle(); }
    // the next tasks: one to try again first, then those of next(); null when there is nothing to do now
    function take() {
      if (retry.length) return [retry.shift()];
      var list = null;
      try { list = next(); } catch (e) { broke(e); return null; }
      if (!list || !list.length) return null;
      return list.map(function (task) { return { k: count++, task: task, tries: 0, done: false }; });
    }
    function broke(e) { fail(e); cancel(); }                 // the first of the two settles the promise
    function put(t, r) {
      t.done = true;
      try { onResult(r, t.task); } catch (e) { broke(e); return; }
      state.done++;
    }
    function tellProgress() { if (!state.cancelled) try { onProgress(state.done); } catch (e) { broke(e); } }
    // on the main thread, in ~25 ms slices
    function mainThread() {
      var list = [];
      (function slice() {
        if (ended || state.cancelled) return;
        var t0 = performance.now(), some = false;
        while (!state.cancelled && performance.now() - t0 < 25) {
          if (!list.length) list = take() || [];
          if (!list.length) break;
          var t = list.shift(), r = Y[module].run(t.task.job);
          if (state.cancelled) break;
          put(t, r); some = true;
        }
        if (state.cancelled) return;
        if (some) tellProgress();
        if (list.length || some) setTimeout(slice, 0); else end();
      })();
    }
    function feed(wk) {
      if (ended || state.cancelled) return;
      var chunk = take();
      if (!chunk) {
        if (state.cancelled) return;                       // next() failed
        if (wk.busy) { wk.busy = false; wk.token = null; idleHandlers(wk); }
        if (!inflight.length) end();
        return;
      }
      var token = {};
      inflight.push(chunk); wk.busy = true; wk.token = token;
      function back() { inflight.splice(inflight.indexOf(chunk), 1); }
      wk.w.onmessage = function (e) {
        healthy = true;
        var d = e.data;
        if (d.ready || wk.token !== token || ended || state.cancelled) return;
        put(chunk[d.k - chunk[0].k], d.result);
        tellProgress();
        if (state.cancelled) return;
        if (d.last) { back(); feed(wk); }
        feedIdle();                                        // a result can bring new tasks
      };
      wk.w.onerror = function (ev) {
        if (ev && ev.preventDefault) ev.preventDefault();
        if (wk.token !== token || ended || state.cancelled) return;
        console.warn('a fit worker stopped:', ev && ev.message);
        back();
        // the jobs of the chunk run in order: the first one without a result was running and gets a strike; the
        // ones after it never started and are tried again without one. No strike either when no worker has ever started:
        // the workers are at fault, and stoppedEarly ends the tries
        var running = null;
        chunk.forEach(function (t) {
          if (t.done) return;
          if (running) { retry.push(t); return; }
          running = t;
          if (!healthy || !t.tries++) retry.push(t);
          else { put(t, { id: t.task.job.id, ok: false, msg: crashMsg(module) }); tellProgress(); }
        });
        if (state.cancelled) return;
        if (!stoppedEarly()) restart(wk);
        if (workers.length) { feedIdle(); return; }
        // no worker could be made: the rest on the main thread, first what the other workers had
        inflight.forEach(function (c) { c.forEach(function (t) { if (!t.done) retry.push(t); }); });
        inflight = [];
        retry.sort(function (t1, t2) { return t1.k - t2.k; });
        broken = true;
        mainThread();
      };
      wk.w.postMessage({ type: 'fit', module: module, first: chunk[0].k, jobs: chunk.map(function (t) { return t.task.job; }) });
    }
    function feedIdle() { workers.slice().forEach(function (w) { if (!w.busy) feed(w); }); }
    // Stop: no new fit starts, the workers still fitting are terminated (and replaced), and the promise resolves at
    // once; the fits that were abandoned give no result. On the main thread (no workers) the fit that is running ends first.
    function cancel() {
      if (state.cancelled || ended) return;
      state.cancelled = true;
      workers.slice().forEach(function (wk) { if (wk.busy) restart(wk); });
      settle();
    }
    init(options && options.workerCount);
    if (broken || !workers.length) mainThread(); else feedIdle();
    return { promise: promise, cancel: cancel, stopped: function () { return state.cancelled; } };
  }

  // Fits the jobs of a list. onResult(result, index); onProgress(done, total); the promise gives the results in order
  // (after a Stop, those so far).
  function fitMany(jobs, onResult, onProgress, options) {
    onResult = onResult || function () {};
    onProgress = onProgress || function () {};
    var results = new Array(jobs.length), at = 0, chunk = 0;
    function next() {
      if (!chunk) chunk = Math.max(1, Math.min(16, Math.ceil(jobs.length / (Math.max(1, workers.length) * 6))));
      var list = [];
      for (; at < jobs.length && list.length < chunk; at++) list.push({ job: jobs[at], index: at });
      return list;
    }
    var run = runTasks(next, function (r, task) { results[task.index] = r; onResult(r, task.index); },
                       function (done) { onProgress(done, jobs.length); }, options);
    return { promise: run.promise.then(function () { return results; }), cancel: run.cancel, stopped: run.stopped };
  }

  function drtMany(jobs, onResult, onProgress) { return fitMany(jobs, onResult, onProgress, { module: 'drt' }); }

  // Fits jobs that are made as the workers need them, so that no worker waits for the others and only the jobs in work
  // are in memory. next() returns the tasks for one worker, a list of objects { job: a job of Y.fit.run, ... } fitted in
  // this order, or null when there is none now; it is asked again after every result. onResult(result, task) can so
  // make new tasks from a result. The promise resolves when next() has nothing and no fit is running, or at a Stop; it is
  // rejected when next() throws.
  function fitQueue(next, onResult, options) { return runTasks(next, onResult || function () {}, function () {}, options); }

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

  return { fitMany: fitMany, drtMany: drtMany, fitQueue: fitQueue, globalFit: globalFit, size: size, usingWorkers: function () { init(); return !broken && workers.length > 0; } };
})();
