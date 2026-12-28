#!/usr/bin/env node
/* Writes catalog/bundle.js: a copy of catalog/priors.txt and of the circuits with up to 5 elements, as a script.
 * The model search reads it when index.html was opened from disk, as browsers then refuse to read the files themselves
 * (js/ui/model_search.js). From a web server the search reads the files, never this copy.
 *
 *   node script/build_bundle.js            after a change of priors.txt by hand or of models_1..5_elements.txt
 *   --out <file>                           another file than catalog/bundle.js
 *
 * script/build_priors.js runs it as well. tests/run_priors_tests.js checks that the copy is up to date.
 */
'use strict';
const fs = require('fs'), path = require('path'), dir = path.join(__dirname, '../catalog');
const MAX = 5;                                             // DISK_MAX in js/ui/model_search.js; 6 elements would add 1.4 MB
const names = ['priors.txt'], i = process.argv.indexOf('--out');
for (let n = 1; n <= MAX; n++) names.push('models_' + n + '_elements.txt');
const read = name => fs.readFileSync(path.join(dir, name), 'utf8').replace(/\r\n/g, '\n');
fs.writeFileSync(i > 0 ? process.argv[i + 1] : path.join(dir, 'bundle.js'),
  '/* Written by script/build_bundle.js from the files named below: change those, then run it again. */\n' +
  'Y.catalogue = {\n' + names.map(name => JSON.stringify(name) + ': ' + JSON.stringify(read(name))).join(',\n') + '\n};\n');
