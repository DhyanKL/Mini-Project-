import { writeFileSync } from 'node:fs';
import { buildDemo, metrics } from './model.mjs';
const model=buildDemo();
writeFileSync(new URL('./demo-checkpoint.json',import.meta.url),JSON.stringify(model,null,2)+'\n');
console.table(metrics(model.weights));

