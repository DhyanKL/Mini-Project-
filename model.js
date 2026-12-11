'use strict';
const evidence = require('./clinical-evidence.json');
const features = evidence.map(({key,name}) => [key,name]);
const labels = ['None of the target conditions','Cystic fibrosis','Duchenne muscular dystrophy','Sickle cell disease'];
const width = features.length * 2 + 2;
const initial = () => Array(labels.length * width).fill(0);
function vector(record) {
  return [1, ...features.map(([key]) => Number(record[key] === 1)), ...features.map(([key]) => Number(record[key] === 0)), record.age / 100];
}
function probabilities(weights, input) {
  const logits = labels.map((_,j) => input.reduce((sum,x,i) => sum + x * weights[j * width + i],0));
  const peak = Math.max(...logits);
  const scores = logits.map(value => Math.exp(value - peak));
  const total = scores.reduce((sum,value) => sum + value,0);
  return scores.map(value => value / total);
}
function generate(size, seed, prevalence) {
  function random() {
    seed = (Math.imul(1664525,seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  return Array.from({length:size}, () => {
    const label = random() < prevalence ? 1 + Math.floor(random() * 3) : 0;
    const record = {age:Math.floor(5 + random() * 85),label};
    for (const feature of evidence) {
      // Simulation assumptions. These rates are not clinical frequencies.
      const chance = feature.classes.includes(label) ? .62 : (label === 0 ? .15 : .22);
      const observed = random() >= .20;
      record[feature.key] = observed ? Number(random() < chance) : null;
    }
    return record;
  });
}
function train(start, records) {
  let weights = [...start];
  const samples = records.map(record => [vector(record),record.label]);
  for (let epoch = 0; epoch < 30; epoch++) {
    const gradient = initial();
    for (const [input,label] of samples) {
      probabilities(weights,input).forEach((probability,j) => {
        const error = (probability - Number(j === label)) * (label ? 5 : 1);
        input.forEach((x,i) => gradient[j * width + i] += error * x);
      });
    }
    weights = weights.map((w,i) => w - .5 * gradient[i] / samples.length);
  }
  return weights;
}
function aggregate(updates) {
  const total = updates.reduce((sum, update) => sum + update.count,0);
  return initial().map((_,i) => updates.reduce((sum,u) => sum + u.weights[i] * u.count,0) / total);
}
function evaluate(weights, records) {
  const counts = labels.map(() => ({tp:0,fp:0,fn:0}));
  for (const record of records) {
    const scores = probabilities(weights,vector(record));
    const predicted = scores.indexOf(Math.max(...scores));
    if (predicted === record.label) counts[predicted].tp++;
    else {
      counts[predicted].fp++;
      counts[record.label].fn++;
    }
  }
  const diseases = counts.slice(1).map(({tp,fp,fn},i) => ({
    name:labels[i+1],precision:tp/(tp+fp || 1),recall:tp/(tp+fn || 1),f1:2*tp/(2*tp+fp+fn || 1),support:tp+fn
  }));
  return Object.fromEntries(['precision','recall','f1'].map(key => [
    key,diseases.reduce((sum,disease) => sum + disease[key],0) / diseases.length
  ]).concat([['diseases',diseases]]));
}
function score(weights, record) {
  const input = vector(record);
  const scores = probabilities(weights,input);
  const order = scores.map((value,index) => ({value,index})).sort((a,b) => b.value-a.value);
  const [top,next] = order;
  const known = features.filter(([key]) => record[key] !== null).length;
  const selected = known >= 3 && top.value >= .55 && top.value-next.value >= .12 ? top.index : null;
  const reasons = selected > 0 ? evidence.flatMap((feature,i) => {
    if (record[feature.key] !== 1) return [];
    const effect = weights[selected*width + 1+i] - weights[next.index*width + 1+i];
    return effect > 0 ? [{name:feature.name,effect}] : [];
  }).sort((a,b) => b.effect-a.effect).slice(0,3).map(item => item.name) : [];
  return {match:selected === null ? null : labels[selected],reasons};
}
module.exports = {features,labels,evidence,initial,generate,train,aggregate,evaluate,score};


