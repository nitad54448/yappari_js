'use strict';
/* catalog/priors.txt must be what script/build_priors.js makes of catalog/prior_sources.tsv, and catalog/bundle.js the copy
 * that script/build_bundle.js makes of it and of the circuits.  Run: node tests/run_priors_tests.js (about 10 s) */
const fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert'), cp = require('child_process');
const root = path.join(__dirname, '..'), out = path.join(os.tmpdir(), 'yappari_priors_' + process.pid + '.txt');
const read = p => fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
try {
  const log = cp.execFileSync(process.execPath, [path.join(root, 'script/build_priors.js'), '--check', '--out', out], { encoding: 'utf8' });
  const m = /with the rules (-[\d.]+), all circuits of a size equal (-[\d.]+)/.exec(log);
  assert(m && Number(m[1]) > Number(m[2]) + 2, 'the rules predict circuits left out of their fit: ' + log);
  console.log('PASS rules predict circuits left out of their fit');
  assert(read(out) === read(path.join(root, 'catalog/priors.txt')), 'catalog/priors.txt is out of date: run node script/build_priors.js');
  console.log('PASS catalog/priors.txt matches catalog/prior_sources.tsv');
  cp.execFileSync(process.execPath, [path.join(root, 'script/build_bundle.js'), '--out', out]);
  assert(read(out) === read(path.join(root, 'catalog/bundle.js')), 'catalog/bundle.js is out of date: run node script/build_bundle.js');
  const Y = {}; new Function('Y', read(out))(Y);
  assert(Object.keys(Y.catalogue).length === 6 && Object.keys(Y.catalogue).every(n => Y.catalogue[n] === read(path.join(root, 'catalog', n))), 'the texts of the bundle are those of the files');
  const max = Number(/DISK_MAX = (\d+)/.exec(read(path.join(root, 'js/ui/model_search.js')))[1]);
  assert(Y.catalogue['models_' + max + '_elements.txt'] && !Y.catalogue['models_' + (max + 1) + '_elements.txt'], 'the search offers the sizes that the bundle has');
  console.log('PASS catalog/bundle.js matches catalog/priors.txt and the circuits of up to ' + max + ' elements');
} finally { fs.rmSync(out, { force: true }); }
