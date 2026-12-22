'use strict';
/* catalog/priors.txt must be what script/build_priors.js makes of catalog/prior_sources.tsv.  Run: node tests/run_priors_tests.js (about 10 s) */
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
} finally { fs.rmSync(out, { force: true }); }
