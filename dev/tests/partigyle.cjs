const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const PartiGyle = vm.runInNewContext(fs.readFileSync(__dirname + '/../../web/js/partigyle.js','utf8') + '\nPartiGyle');
const pair = ['a','b'].map((id,i)=>({
  id, rid:'r'+id, vol:20,
  recipe:{bid:id,name:'Test <brew>',date:'2025-01-02',malts:i?[]:[{n:'test',p:5000,g:4900}],
    mash:[...i?[]:[{t:65,m:45}],{role:'boil',m:60}],mes:[{g:1.04}],
    real:{v_debeb:24,d_debeb:1.05,d_ferm:1.06,d_df:1.01},next:'Old notes'}
}));
const plan=PartiGyle.model(pair);
Object.assign(plan,{actual:16,used:12,exchange:5,journal:'First run'});
Object.assign(plan.kettles[0],{rate:4,initial:20,first:1.06});
Object.assign(plan.kettles[1],{rate:2,initial:20,first:1.02});
assert.equal(PartiGyle.balance(plan).blend[0],1.05);
assert.equal(PartiGyle.balance(plan).blend[1],1.03);
assert.equal(PartiGyle.metrics(plan.kettles[0]).projected,1.06);
assert.equal(PartiGyle.metrics(plan.kettles[1]).volume,22);
assert.equal(PartiGyle.metrics(plan.kettles[0]).abv.toFixed(2),'6.56');
assert.match(PartiGyle.render(pair,plan,true),/Test &lt;brew>/);
assert.equal(PartiGyle.efficiency(pair[0].recipe.malts,()=>({potentiel:300}),1200),80);
assert.equal(PartiGyle.efficiency(pair[0].recipe.malts,()=>undefined,1200),null);
assert.equal(PartiGyle.pairs(pair).length,0);
PartiGyle.apply(pair,plan);
assert.equal(PartiGyle.pairs(pair).length,1);
assert.equal(pair[0].recipe.real.v_tot,'28');
assert.equal(pair[1].recipe.real.v_tot,undefined);
assert.equal(PartiGyle.model(JSON.parse(JSON.stringify(pair))).journal,'First run');
let index=0;
const next=PartiGyle.repeat(pair,plan,'2025-02-02',()=>String(++index),()=>2);
assert.equal(PartiGyle.pairs(pair.concat(next)).length,2);
assert.equal(next[0].recipe.malts[0].p,5000);
assert.equal(next[1].recipe.malts.length,0);
assert.equal(PartiGyle.model(next).kettles[1].rate,2);
assert.equal(PartiGyle.model(next).actual,'');
assert.equal(PartiGyle.model(next).journal,'');
for(const b of next){
  assert.equal(Object.keys(b.recipe.real).length,0);
  assert.equal(b.recipe.mes,undefined);
  assert.equal(b.recipe.next,'');
  assert.equal(b.statut,'plan');
}
assert.equal(pair[0].recipe.next,'Old notes');
console.log('Parti-gyle calculations, persistence and repeat planning passed.');

// Classic scripts share one global lexical scope. Catch duplicate names at startup.
const web = __dirname + '/../../web/';
const html = fs.readFileSync(web + 'index.html', 'utf8');
const sources = [...html.matchAll(/<script\s+src="([^"?]+)(?:\?[^"]*)?"/g)].map(m => m[1].replace(/^\//, ''));
for (const name of ['js/partigyle.js', 'js/brassins.js', 'js/app.js']) assert.ok(sources.includes(name));
new vm.Script(sources.map(name => fs.readFileSync(web + name, 'utf8')).join('\n;\n'));
console.log('Shared browser script scope passed.');

// Exercise the application's calculator, not just the paired form.
const app = fs.readFileSync(web + 'js/app.js', 'utf8');
const computeSource = app.slice(app.indexOf('function compute()'), app.indexOf('async function adjust()'));
const calcState = {kv: {equip: {vol: 20, eff: 75}}, brassins: pair};
const calc = vm.runInNewContext(computeSource + '\ncompute', {
  S: calcState,
  PartiGyle, find: () => ({potentiel: 300, ebc: 0}), recSugars: () => [],
  IBUF: {}, ibuF: () => '', garetz: () => {}, mashAttAdj: () => 0
});
function estimate(recipe) {
  calcState.kv.recipe = {hops: [], yeasts: [], ...recipe};
  return calc();
}
for (const [i, target] of [1.060, 1.035].entries()) {
  const b = pair[i];
  const recipe = {...b.recipe, ogT: target, real: {d_ferm: '1.080'}};
  const result = estimate(recipe);
  assert.equal(result.og, target);
  assert.ok(Math.abs(result.fg - (1 + (target - 1) * 0.25)) < 1e-8);
  assert.equal(estimate({id: b.rid, ogT: target, malts: recipe.malts}).og, target);
  assert.equal(recipe.real.d_ferm, '1.080');
}
assert.equal(estimate({id: 'normal', ogT: 1.060, malts: []}).og, 1);
assert.equal(estimate({bid:'other', id:'other', ogT: 1.060, malts: []}).og, 1);
console.log('Planned OG and FG passed for both worts, library entries and ordinary recipes.');
