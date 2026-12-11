'use strict';
const fs = require('node:fs');
const path = require('node:path');
const m = require('./model');
const configs = [[420,10,.23],[300,22,.31],[180,34,.39]];
const datasets = configs.map(args => m.generate(...args));
const holdout = m.generate(800,400,.30);
const names = ['Aster Teaching Hospital','Riverbank Medical Centre','Cedar Regional Hospital'];
let weights = m.initial();
const history = [];
for (let round=1;round<=5;round++) {
  const updates = datasets.map(records => ({count:records.length,weights:m.train(weights,records)}));
  weights = m.aggregate(updates);
  history.push({round,metrics:m.evaluate(weights,holdout),
    hospitals:updates.map(({count},i) => ({name:names[i],count}))});
}
if (require.main === module) {
  fs.writeFileSync(path.join(__dirname,'baseline.json'),JSON.stringify({weights,history},null,2)+'\n');
  console.table(history.at(-1).metrics.diseases);
}

