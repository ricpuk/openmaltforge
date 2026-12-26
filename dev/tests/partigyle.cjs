const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const PG = vm.runInNewContext(fs.readFileSync(__dirname + '/../../web/js/partigyle.js','utf8') + '\nPG');
const pair = ['a','b'].map((id,i)=>({
  id, rid:'r'+id, vol:20,
  recipe:{bid:id,name:'Test <brew>',date:'2025-01-02',malts:i?[]:[{n:'test',p:5000,g:4900}],
    mash:[...i?[]:[{t:65,m:45}],{role:'boil',m:60}],mes:[{g:1.04}],
    real:{v_debeb:24,d_debeb:1.05,d_ferm:1.06,d_df:1.01},next:'Old notes'}
}));
const plan=PG.model(pair);
Object.assign(plan,{actual:16,used:12,exchange:5,journal:'First run'});
Object.assign(plan.kettles[0],{rate:4,initial:20,first:1.06});
Object.assign(plan.kettles[1],{rate:2,initial:20,first:1.02});
assert.equal(PG.balance(plan).blend[0],1.05);
assert.equal(PG.balance(plan).blend[1],1.03);
assert.equal(PG.metrics(plan.kettles[0]).projected,1.06);
assert.equal(PG.metrics(plan.kettles[1]).volume,22);
assert.equal(PG.metrics(plan.kettles[0]).abv.toFixed(2),'6.56');
assert.match(PG.render(pair,plan,true),/Test &lt;brew>/);
assert.equal(PG.efficiency(pair[0].recipe.malts,()=>({potentiel:300}),1200),80);
assert.equal(PG.efficiency(pair[0].recipe.malts,()=>undefined,1200),null);
assert.equal(PG.pairs(pair).length,0);
PG.apply(pair,plan);
assert.equal(PG.pairs(pair).length,1);
assert.equal(pair[0].recipe.real.v_tot,'28');
assert.equal(pair[1].recipe.real.v_tot,undefined);
assert.equal(PG.model(JSON.parse(JSON.stringify(pair))).journal,'First run');
let index=0;
const next=PG.repeat(pair,plan,'2025-02-02',()=>String(++index),()=>2);
assert.equal(PG.pairs(pair.concat(next)).length,2);
assert.equal(next[0].recipe.malts[0].p,5000);
assert.equal(next[1].recipe.malts.length,0);
assert.equal(PG.model(next).kettles[1].rate,2);
assert.equal(PG.model(next).actual,'');
assert.equal(PG.model(next).journal,'');
for(const b of next){
  assert.equal(Object.keys(b.recipe.real).length,0);
  assert.equal(b.recipe.mes,undefined);
  assert.equal(b.recipe.next,'');
  assert.equal(b.statut,'plan');
}
assert.equal(pair[0].recipe.next,'Old notes');
console.log('Parti-gyle calculations, persistence and repeat planning passed.');
