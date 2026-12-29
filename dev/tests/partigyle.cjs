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
const page=PartiGyle.render(pair,plan,false);
assert.match(page,/id="pgclocks"/);
assert.equal((page.match(/data-view-pg=/g)||[]).length,3);
assert.doesNotMatch(page,/<dialog|<header|<footer|Offline preview/);
assert.match(page,/id="saveCurrent"/);
assert.equal(PartiGyle.savePage(),false);
assert.equal(PartiGyle.leavePage(),true);
const plannerMarkup=PartiGyle.render(pair,plan,true);
const control=key=>plannerMarkup.split('data-path="'+key+'"')[1].split('>')[0];
for(const key of ['collection.0','collection.1','strike','sparge','actual','used','exchange','dead','retention',
  'transfer.0','transfer.1','kettles.1.dilution','kettles.1.loss','kettles.0.rate','kettles.0.initial','kettles.1.water',
  'kettles.1.real.v_debeb','kettles.0.real.v_fineb','kettles.1.real.v_ferm']){
  assert.match(control(key),/step="0[.]1"/,key);
  assert.match(control(key),/min="0([.]1)?"/,key);
}
for(const key of ['mashPH','kettles.0.boilPH','kettles.1.boilPH','yieldPct','kettles.1.ph','kettles.0.real.d_ferm'])
  assert.match(control(key),/step="any"/,key);
assert.match(PartiGyle.render(pair,plan,true),/Test &lt;brew>/);
assert.equal(PartiGyle.efficiency(pair[0].recipe.malts,()=>({potentiel:300}),1200),80);
assert.equal(PartiGyle.efficiency(pair[0].recipe.malts,()=>undefined,1200),null);
assert.equal(PartiGyle.pairs(pair).length,0);
plan.mashPH=5.35;plan.kettles[0].boilPH=5.2;
PartiGyle.apply(pair,plan);
assert.equal(PartiGyle.model(pair).mashPH,5.35);
assert.equal(PartiGyle.model(pair).kettles[0].boilPH,5.2);
assert.equal(PartiGyle.pairs(pair).length,1);
assert.equal(pair[0].recipe.real.v_tot,'28');
assert.equal(pair[1].recipe.real.v_tot,undefined);
assert.equal(PartiGyle.model(JSON.parse(JSON.stringify(pair))).journal,'First run');
let index=0;
const next=PartiGyle.repeat(pair,plan,'2025-02-02',()=>String(++index),()=>2);
assert.equal(PartiGyle.pairs(pair.concat(next)).length,2);
assert.equal(PartiGyle.model(next).mashPH,'');
assert.equal(PartiGyle.model(next).kettles[0].boilPH,'');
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

// Two targets, different evaporation and dilution. No recorded values are
// needed for planning. When provided, recorded volumes add a feasibility check.
const schedule=PartiGyle.model(pair);
Object.assign(schedule,{strike:30,retention:1,dead:0,yieldPct:75});
Object.assign(schedule.kettles[0],{litres:22,target:1.060,dilution:2,loss:0,rate:4,minutes:60,sourceSG:1.066,initial:25});
Object.assign(schedule.kettles[1],{litres:23,target:1.035,dilution:0,loss:0,rate:2,minutes:60,sourceSG:1.025,initial:26});
schedule.kettles[1].real.v_debeb=26;
const potential=()=>({potentiel:300});
const calcPlan = () => PartiGyle.allocate(schedule,pair[0].recipe.malts,potential);
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-8, a+' != '+b);
const allocation=calcPlan();
close(allocation.total,2125);
close(allocation.rows[1].preSG,1.0322);
close(allocation.rows[1].neededAtReading,1+0.035*24/26);
close(allocation.rows[0].endSG,1.066);
close(allocation.rows[0].preSG,1.055);
close(allocation.sparge,28.444);
for(const [i,r] of allocation.rows.entries()){
  close(r.strong+r.weak,r.pre);
  close(r.strong*66+r.weak*25,r.extract);
  const alt=allocation.topUp[i];
  close(alt.strong+alt.weak+alt.water,r.pre);
  close(alt.strong*66+alt.weak*25,r.extract);
}
assert.ok(allocation.remaining[1]<0);
const before=JSON.stringify(pair);
const planned=PartiGyle.createPlan(pair,schedule,potential,'2027-01-03',()=>String(++index),()=>3);
assert.equal(JSON.stringify(pair),before);
assert.equal(planned[0].recipe.malts[0].p,9444);
assert.equal(planned[1].recipe.malts.length,0);
assert.equal(planned[1].recipe.ogT,1.035);
assert.equal(planned[1].vol,23);
close(PartiGyle.batchPlan(planned[1].recipe,planned).preSG,1.0322);
assert.equal(PartiGyle.batchPlan({},planned),null);
assert.equal(PartiGyle.batchPlan(planned[0].recipe,planned).strike,30);
assert.equal(PartiGyle.batchPlan(planned[0].recipe,planned).sparge,28.44);
assert.equal(PartiGyle.batchPlan(planned[1].recipe,planned).strike,0);
assert.equal(PartiGyle.model(planned).kettles[1].initial,'');
assert.equal(PartiGyle.model(planned).kettles[1].sourceSG,1.025);
assert.equal(Object.keys(planned[0].recipe.real).length,0);
schedule.kettles[1].loss=1;
close(calcPlan().rows[1].pre,26);
close(calcPlan().rows[1].extract,840);
schedule.kettles[1].sourceSG=1.066;
assert.match(calcPlan().issue,/stronger/);
schedule.kettles[1].sourceSG=1.050;
assert.match(calcPlan().issue,/outside/);
schedule.kettles[0].dilution=22;
assert.ok(calcPlan().error);
console.log('Extract allocation, shortage, blending, water, scaled batches and transfer losses passed.');

const library=planned.map(b=>({id:b.rid,name:b.name}));
const [parent]=PartiGyle.parents(library,planned);
const base=PartiGyle.template(parent.pair,PartiGyle.model(parent.pair));
parent.owner.pgParents=[{name:'Shared mash',secondary:parent.second.id,pair:base}];
const restored=PartiGyle.parents(JSON.parse(JSON.stringify(library)),[])[0].saved;
assert.equal(restored.name,'Shared mash');
const brew=()=>PartiGyle.createPlan(restored.pair,PartiGyle.model(restored.pair),potential,'2027-01-04',()=>String(++index),()=>4);
const firstBrew=brew(), secondBrew=brew();
assert.equal(PartiGyle.pairs([...firstBrew,...secondBrew]).length,2);
assert.equal(PartiGyle.parents(library,[...firstBrew,...secondBrew]).length,1);
const prediction=()=>PartiGyle.forecastFor(firstBrew[1].recipe,firstBrew,potential);
assert.equal(prediction().toFixed(3),'1.035');
firstBrew[1].recipe.real.d_ferm=1.044;
firstBrew[1].recipe.ogT=1.04;
assert.equal(prediction().toFixed(3),'1.035');
firstBrew[0].recipe.malts[0].p/=2;
assert.ok(prediction()<1.02);
assert.equal(secondBrew[1].recipe.ogT,1.035);
assert.equal(secondBrew[1].recipe.real.d_ferm,undefined);
assert.equal(restored.pair[0].recipe.malts[0].p,9444);
assert.equal(JSON.stringify(pair),before);
console.log('Library recipe, two independent brews and extract-based predictions passed.');

const scratch=PartiGyle.newPair(()=>String(++index),'test');
scratch[1].recipe.hops.push({n:'Test hop',p:15,use:'Ébullition',t:30});
const records=PartiGyle.components(scratch,potential,'2027-01-05');
assert.notEqual(records[0].id,records[1].id);
assert.equal(records[0].recipe.bid,undefined);
assert.equal(records[0].recipe.malts[0].g,8444);
assert.equal(records[1].recipe.hops[0].g,15);
assert.equal(PartiGyle.plannedOG(records[1].recipe,[]),1.035);
records[0].pgParents=[{name:'New recipe',secondary:records[1].id,pair:scratch}];
const savedScratch=PartiGyle.parents(JSON.parse(JSON.stringify(records)),[])[0].saved.pair;
const brewed=PartiGyle.createPlan(savedScratch,PartiGyle.model(savedScratch),potential,'2027-01-07',()=>String(++index),()=>1);
assert.equal(brewed[1].rid,records[1].id);
assert.equal(brewed[1].recipe.hops[0].p,15);
assert.equal(PartiGyle.pairs(brewed).length,1);
console.log('New recipe without existing batches, component records and first brew passed.');

// Two 20 L collections with 8 L retained after the first draw. 8 kg at
// 300 L-points/kg and 75% supplies 1800 L-points (70 and 20 points).
const fixed=PartiGyle.model(scratch);
Object.assign(fixed,{collection:[20,20],transfer:[6,6],yieldPct:75,strike:25,retention:1,dead:0});
fixed.kettles.forEach((k,i)=>Object.assign(k,{rate:0,loss:0,dilution:0,minutes:60,litres:20,target:i?1.035:1.055}));
const fixedGrain=[{n:'test',p:8000}];
const fixedPlan=()=>PartiGyle.draft(fixed,fixedGrain,potential);
const exact=fixedPlan();
assert.equal(exact.error,undefined);
close(exact.a.supply,1800);
close(exact.a.source[0],1.070);close(exact.a.source[1],1.020);
close(exact.a.rows[0].strong,14);close(exact.a.rows[1].strong,6);
close(exact.a.rows[0].weak,6);close(exact.a.rows[1].weak,14);
close(exact.a.sparge,23);
close(exact.predicted.rows[0].og,1.055);
close(exact.predicted.rows[1].og,1.035);
fixed.kettles.forEach(k=>Object.assign(k,{litres:18,target:1.120}));
assert.deepEqual(fixedPlan().predicted,exact.predicted);
fixed.transfer=[3.1,5.2];
const manual=fixedPlan();
close(manual.predicted.rows[0].litres,22.1);
close(manual.predicted.rows[1].litres,17.9);
close(manual.predicted.rows[0].og,1+(16.9*70+5.2*20)/22100);
close(manual.predicted.rows.reduce((s,r)=>s+r.extract,0),1800);
fixed.transfer=[21,0];
assert.match(fixedPlan().error,/transfers/);
fixed.transfer=[0,0];
close(fixedPlan().predicted.rows[0].og,1.070);
close(fixedPlan().predicted.rows[1].og,1.020);
console.log('Manual distribution conserves extract and ignores target OG and volume.');
close(exact.a.beforeFirst,3);
close(exact.a.beforeSecond,20);
fixed.strengthRatio=99;
fixed.kettles.forEach((k,i)=>Object.assign(k,{initial:120,first:1.101,sourceSG:1.099,real:{d_debeb:1.091,v_debeb:65}}));
assert.deepEqual(fixedPlan().a.source,exact.a.source);
fixed.strike=34;
const wetter=fixedPlan().a;
close(wetter.beforeFirst,0);close(wetter.beforeSecond,14);
close(wetter.source[0],1.060);close(wetter.source[1],1.030);
fixed.dead=2;
const changed=fixedPlan().a;
assert.notEqual(changed.source[0],wetter.source[0]);
close(changed.source.reduce((sum,v)=>sum+(v-1)*20000,0),1800);
fixed.yieldPct=70;
assert.ok(fixedPlan().a.source[0]<changed.source[0]);
const legacy={kettles:fixed.kettles};
assert.equal(PartiGyle.plannedCollections(legacy).join(','),'18,18');
console.log('Automatic SG conserves extract, reacts to mash inputs and ignores prior readings.');
