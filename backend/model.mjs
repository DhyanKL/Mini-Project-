export const labels = ['Cystic fibrosis', 'Duchenne muscular dystrophy', 'Sickle cell disease', 'None of these target conditions'];
export const diseases = [
  { slug: 'cystic-fibrosis', keys: ['cough','growth','chloride'], color: 'teal', icon: 'lungs',
    refs: [['Cystic Fibrosis Foundation · Symptoms','https://www.cff.org/intro-cf/about-cystic-fibrosis'],['Cystic Fibrosis Foundation · Sweat testing','https://www.cff.org/medical-professionals/sweat-test-clinical-care-guidelines']] },
  { slug: 'duchenne-muscular-dystrophy', keys: ['weakness','gowers','ck'], color: 'purple', icon: 'motion',
    refs: [['International DMD Care Considerations · Diagnosis','https://pmc.ncbi.nlm.nih.gov/articles/PMC5869704/'],['Muscular Dystrophy Association · Diagnosis','https://www.mda.org/disease/duchenne-muscular-dystrophy/diagnosis']] },
  { slug: 'sickle-cell-disease', keys: ['pain','anemia','swelling'], color: 'rose', icon: 'drop',
    refs: [['CDC · Pain','https://www.cdc.gov/sickle-cell/complications/pain.html'],['CDC · Hand-foot swelling','https://www.cdc.gov/sickle-cell/complications/dactylitis-hand-foot-syndrome.html'],['CDC · Anemia and other complications','https://www.cdc.gov/sickle-cell/data/index.html']] },
];
export const fields = {
  cough: 'Persistent cough', growth: 'Poor weight gain', chloride: 'Elevated sweat chloride',
  weakness: 'Progressive proximal muscle weakness', gowers: 'Gowers sign', ck: 'Elevated creatine kinase',
  pain: 'Recurrent severe pain episodes', anemia: 'Anemia', swelling: 'Hand or foot swelling',
};
export const labs = ['chloride','ck','anemia'];
const keys = Object.keys(fields);
export const width = 3 + keys.length * 3;

export function profile(input) {
  const age = input.age ?? '';
  if (age !== '' && (!/^\d{1,3}$/.test(age) || Number(age) > 120)) throw new Error('Enter a whole age from 0 to 120, or leave it blank.');
  const sex = input.sex ?? 'unknown';
  if (!['male','female','unknown'].includes(sex)) throw new Error('Choose Male, Female or Not specified.');
  const result = {age: age === '' ? null : Number(age), sex};
  for (const key of keys) {
    const value = input[key] ?? 'unknown';
    if (!['present','absent','unknown', ...(labs.includes(key) ? ['unmeasured'] : [])].includes(value)) {
      throw new Error('Choose a valid value for ' + fields[key] + '.');
    }
    result[key] = value;
  }
  return result;
}

function vector(p) {
  return [1, p.age === null ? 0 : p.age / 40, Number(p.age === null),
    ...keys.flatMap(k => ['present','absent','unmeasured'].map(v => Number(p[k] === v)))];
}

function probabilities(weights, x) {
  const logits = weights.map(row => row.reduce((sum, w, i) => sum + w * x[i], 0));
  const exps = logits.map(l => Math.exp(l - Math.max(...logits)));
  const total = exps.reduce((a,b) => a+b, 0);
  return exps.map(e => e / total);
}

export function predict(weights, p) {
  return predictionDetails(weights, p).prediction;
}

export function predictionDetails(weights, p) {
  if (!validWeights(weights)) throw new Error('Invalid model checkpoint.');
  const rank = probabilities(weights, vector(p)).map((score, label) => ({score,label})).sort((a,b) => b.score-a.score);
  const observed = keys.filter(k => ['present','absent'].includes(p[k])).length;
  const matching = diseases[rank[0].label]?.keys.filter(k => p[k] === 'present').length ?? 0;
  const prediction = observed >= 2 && matching >= 2 && rank[0].score >= 0.68 && rank[0].score-rank[1].score >= 0.25
    ? rank[0].label : null;
  const reason = prediction !== null ? 'The leading class meets the demo evidence and score thresholds.' :
    observed < 2 ? 'Enter at least two observed findings. Leave missing findings as Unknown or Not measured.' :
    rank[0].label === 3 ? 'The model favors none of the three target conditions; it cannot identify other diseases.' :
    'The findings do not meet the demo evidence and score thresholds for a disease match.';
  return {prediction, rank, observed, reason};
}

export function similarCases(target, candidates, {excludeId=null, limit=5}={}) {
  const presentTarget = keys.filter(k => target[k] === 'present');
  const observedTarget = keys.filter(k => ['present','absent'].includes(target[k]));
  if (!observedTarget.length) return [];
  const matches = [];
  for (const candidate of candidates) {
    if (excludeId !== null && candidate.id === excludeId) continue;
    const p = typeof candidate.profile === 'string' ? JSON.parse(candidate.profile) : candidate.profile;
    const sharedPresent = presentTarget.filter(k => p[k] === 'present');
    const sharedObserved = observedTarget.filter(k => p[k] === target[k]);
    if (presentTarget.length > 0 ? sharedPresent.length === 0 : sharedObserved.length < 2) continue;
    const unionPresent = new Set([...presentTarget, ...keys.filter(k => p[k] === 'present')]).size;
    const matchScore = presentTarget.length > 0 ? sharedPresent.length / unionPresent : sharedObserved.length / observedTarget.length;
    matches.push({
      ...candidate,
      sharedSymptoms: sharedPresent.map(k => fields[k]),
      sharedCount: presentTarget.length > 0 ? sharedPresent.length : sharedObserved.length,
      matchScore,
    });
  }
  matches.sort((a, b) => b.sharedCount - a.sharedCount || b.matchScore - a.matchScore || b.id - a.id);
  return matches.slice(0, limit);
}

export function train(base, records) {
  const weights = base.map(row => row.slice());
  const examples = records.map(({p,y}) => ({x: vector(p),y}));
  for (let epoch=0; epoch<8; epoch++) {
    for (const {x,y} of examples) {
      const scores = probabilities(weights,x);
      for (let c=0; c<labels.length; c++) {
        const step = 0.026 * (Number(c === y) - scores[c]);
        for (let j=0; j<x.length; j++) weights[c][j] += step*x[j];
      }
    }
  }
  return weights;
}

export function validWeights(w) {
  return Array.isArray(w) && w.length === labels.length && w.every(row =>
    Array.isArray(row) && row.length === width && row.every(n => Number.isFinite(n) && Math.abs(n) <= 1000));
}

export function fedAvg(updates) {
  const count = updates.reduce((sum,u) => sum + u.count, 0);
  return updates[0].weights.map((row,c) => row.map((_,j) =>
    updates.reduce((sum,u) => sum + u.weights[c][j] * (u.count/count), 0)));
}

export const sites = [
  {id:'cedar', name:'Cedar Grove Hospital', port:8101, internal:8201, size:144, color:'teal'},
  {id:'lakeside', name:'Lakeside Medical Center', port:8102, internal:8202, size:192, color:'purple'},
  {id:'sunrise', name:'Sunrise Children’s Hospital', port:8103, internal:8203, size:240, color:'rose'},
];

function synthetic(seed, size, site) {
  let state = seed;
  function draw() {
    state = (Math.imul(state,1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  }
  return Array.from({length:size}, (_,i) => {
    const disease = (i + site) % labels.length;
    const ambiguous = draw() < .20;
    const group = disease === 3 ? [] : diseases[disease].keys;
    const ageLimit = [40,23,55,60][disease];
    const input = {age: draw() < .15 ? '' : String(Math.floor(draw() * ageLimit))};
    for (const key of keys) {
      const missing = .18 + site * .04 + (ambiguous ? .25 : 0);
      if (draw() < missing) {
        input[key] = labs.includes(key) && draw() < .5 ? 'unmeasured' : 'unknown';
      } else {
        const rate = group.includes(key) ? (ambiguous ? .60 : .87) : (ambiguous ? .38 : .12 + .025 * site);
        input[key] = draw() < rate ? 'present' : 'absent';
      }
    }
    return {p: profile(input), y:disease};
  });
}

export function seedCases(index) {
  return synthetic([72001,98357,53087][index], sites[index].size, index);
}
const holdout = synthetic(463903,400,3);

export function metrics(weights) {
  const results = holdout.map(({p,y}) => ({prediction: predict(weights,p), y}));
  return diseases.map((_,y) => {
    const tp = results.filter(r => r.y === y && r.prediction === y).length;
    const positive = results.filter(r => r.prediction === y).length;
    const support = results.filter(r => r.y === y).length;
    const precision = positive ? tp / positive : 0;
    const recall = tp / support;
    return {label:labels[y], support, tp, positive, precision, recall,
      f1: precision+recall ? 2*precision*recall/(precision+recall) : 0};
  });
}

export function buildDemo() {
  let weights = Array.from({length:labels.length}, () => Array(width).fill(0));
  const data = sites.map((_, index) => seedCases(index));
  for (let round=0; round<5; round++) {
    weights = fedAvg(data.map(records => ({count:records.length, weights:train(weights,records)})));
  }
  return {version:0, weights};
}

