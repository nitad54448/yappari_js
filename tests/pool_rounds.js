'use strict';
/* Y.pool.fitQueue for tests of the model search, made from a fake of one batch of fits:
 *   Y.pool = rounds((jobs, onResult(result, index), _, options) => ({ promise, cancel() }))
 * Each round takes every task the search has at that moment and gives their jobs to the fake as one batch: first the short
 * fits of all circuits, then the full fits they lead to, and so on until there are no more tasks. */
module.exports = batch => ({
  fitQueue(next, onResult, options) {
    let cancelled = false, current = null;
    async function run() {
      while (!cancelled) {
        const tasks = [];
        for (let list = next(); list && list.length; list = next()) tasks.push(...list);
        if (!tasks.length) return;
        current = batch(tasks.map(t => t.job), (result, index) => onResult(result, tasks[index]), null, options);
        await current.promise;
      }
    }
    return { promise: run(), cancel() { cancelled = true; if (current) current.cancel(); }, stopped: () => cancelled };
  }
});
