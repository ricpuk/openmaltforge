const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const read=name=>fs.readFileSync(__dirname+'/../../web/js/'+name+'.js','utf8');
const app=read('app');
const state={kv:{equip:{vol:20,eff:75}},biblio:[],brassins:[]};
const context={S:state,find:()=>({potentiel:300}),defaults:()=>({recipe:{}}),
  coldFix:r=>r.mash.push({cold:1,t:18,m:1000}),BRSW:null,htmlOn:()=>false,htmlRegenYears(){},recDt:()=>({})};
const {lib,designer,upsert}=vm.runInNewContext(read('partigyle')+'\n'+read('pgdesigner')+'\n'+
  app.slice(app.indexOf('function upsertRecipe()'),app.indexOf('/* notifications : visibles'))+
  '\n;({lib:PartiGyle,designer:PgDesigner,upsert:upsertRecipe})',context);
let i=0;
const id=()=>String(++i);
const r=state.kv.recipe=designer.fromPair(lib.newPair(id,'base'),'Shared recipe');
r.hops=[{n:'A hops',g:27,t:10}];
r.yeasts=[{n:'A yeast',g:1}];
r.name='Strong';
r.mash[0].t=64;
designer.selectView(r,'B');
assert.equal(r.mash[0].t,64);
r.mash[0].t=65;
r.mash.find(x=>x.cold).t=22;
r.mash.find(x=>x.role==='boil').m=45;
r.hops=[{n:'B hops',g:15,t:30}];
r.yeasts=[{n:'B yeast',g:2}];
r.name='Small';
r.pgDesign.plan.kettles[1].litres=23;
r.ogT=1.038;
assert.equal(designer.scale(r),'');
upsert();upsert();
assert.equal(state.biblio.length,1);
assert.equal(state.biblio[0].name,'Shared recipe');
assert.equal(r.name,'Small');
assert.equal(state.brassins.length,0);
const reload=JSON.parse(JSON.stringify(state.biblio[0].recipe));
assert.equal(reload.name,'Strong');
assert.equal(reload.mash[0].t,65);
const [a,b]=designer.batches(reload,'2027-01-01',id,()=>1);
assert.equal(a.rid,b.rid);
assert.equal(a.rid,r.id);
assert.equal(a.vol,20);
assert.equal(b.vol,23);
assert.equal(b.recipe.ogT,1.038);
assert.equal(a.recipe.hops[0].p,27);
assert.equal(b.recipe.hops[0].p,15);
assert.equal(a.recipe.yeasts[0].n,'A yeast');
assert.equal(b.recipe.yeasts[0].n,'B yeast');
assert.equal(a.recipe.mash.find(x=>x.cold).t,18);
assert.equal(b.recipe.mash.find(x=>x.cold).t,22);
assert.equal(b.recipe.mash.find(x=>x.role==='boil').m,45);
assert.equal(b.recipe.malts.length,0);
assert.equal(lib.pairs([a,b]).length,1);
assert.equal(lib.parents(state.biblio,[a,b]).length,0);
assert.equal(a.recipe.pgDesign,undefined);
assert.equal(Object.keys(b.recipe.real).length,0);
console.log('Native Designer switch, save from B, reload, shared grist and separate fermentation passed.');
assert.equal(designer.estimate(r).og.toFixed(3),'1.038');
r.malts[0].g/=2;
assert.equal(designer.estimate(r).og.toFixed(3),'1.019');

// Exercise the Designer controls against a minimal document and fail the
// server save once to verify rollback before a successful retry.
const elements=new Map(),tabs=['A','B','mash'].map(wort=>({dataset:{wort}}));
const element=()=>({style:{},firstChild:{},parentNode:{after(){}},add(){},setAttribute(){},
  closest(){return this},append(){},querySelector(){return this},insertAdjacentHTML(){},querySelectorAll:s=>s==='[data-wort]'?tabs:[]});
const select=s=>{if(!elements.has(s))elements.set(s,element());return elements.get(s)};
let result='fail';
Object.assign(context,{main:{prepend(){},querySelector:select,querySelectorAll:()=>[]},document:{createElement:element},
  $:select,esc:String,Option:class{},tLab:String,vN:String,brList:()=>state.brassins,save(){},conception(){},
  alert(){},confirm:()=>true,READY:true,DB:true,PEND:false,brId:id,brToday:()=> '2027-01-03',
  brVerNext:()=>1,persist:async()=>result,show(){}});
vm.runInNewContext('PartiGyle.open=()=>{}',context);
designer.prepare(r);designer.mount(r);designer.update(r);
assert.match(select('#pgresult').textContent,/Short by/);
assert.equal(select('#radars').style.display,'');
tabs[2].onclick();
designer.prepare(r);designer.mount(r);designer.update(r);
assert.equal(select('.top').style.display,'none');
assert.equal(select('#radars').style.display,'none');
assert.match(select('#pgresult').textContent,/L-points/);
assert.equal(r.pgDesign.view,'mash');
const profile=designer.mashProfile(r,'Infusion');
assert.ok(profile.steps.every(x=>!x.cold && x.role!=='boil'));
r.mash[0].t=71;
const grain=r.malts[0].g;
r.pgDesign.plan.collection[0]+=2;
assert.equal(profile.runnings,undefined);
const originalSG=r.pgDesign.plan.kettles.map(k=>k.sourceSG);
const originalVolumes=r.pgDesign.plan.kettles.map(k=>k.litres);
designer.loadMash(r,{...profile,runnings:[1.090,1.050]});
assert.deepEqual(r.pgDesign.plan.kettles.map(k=>k.sourceSG),originalSG);
assert.deepEqual(r.pgDesign.plan.kettles.map(k=>k.litres),originalVolumes);
assert.equal(r.malts[0].g,grain);
assert.equal(r.pgDesign.plan.collection[0],profile.settings.collection[0]);
assert.notEqual(r.pgDesign.plan.collection,profile.settings.collection);
assert.match(select('#pgcollection').textContent,/Total collection/);
assert.equal(designer.scale(r),'');
assert.equal(r.mash[0].t,65);
assert.equal(profile.settings.collection.length,2);
assert.equal(r.pgDesign.other.name,'Small');
assert.equal(r.pgDesign.other.mash.find(x=>x.cold).t,22);
assert.equal(r.pgDesign.other.mash.find(x=>x.role==='boil').m,45);
assert.equal(r.pgDesign.name,'Shared recipe');
assert.equal(reload.pgDesign.view,'mash');
const panel=vm.runInNewContext(app.slice(app.indexOf('const mashPanel ='),app.indexOf('const fd = d =>',app.indexOf('const mashPanel =')))+'\nmashPanel',
 {S:state,ensureMash(){},tx:x=>x,tU:()=>'',esc:x=>x,tFld:x=>x});
assert.match(panel(),/Shared rests/);
assert.doesNotMatch(panel(),/Ébullition|Fermentation/);
tabs[1].onclick();
assert.match(panel(),/Wort B/);
assert.doesNotMatch(panel(),/Shared rests|Rinçage/);
tabs[0].onclick();
assert.equal(r.name,'Strong');
assert.equal(r.hops[0].g,27);
(async()=>{
  const before=JSON.stringify(state);
  await designer.brew();
  assert.equal(JSON.stringify(state),before);
  result='ok';
  await designer.brew();
  assert.equal(state.biblio.length,1);
  assert.equal(state.brassins.length,2);
  assert.equal(lib.pairs(state.brassins).length,1);
  console.log('Designer controls and failed-save rollback followed by successful brew passed.');
})();

const testPlan=lib.model(lib.newPair(id,'base'));
Object.assign(testPlan,{collection:[20,20],strengthRatio:2,yieldPct:75});
testPlan.kettles.forEach((k,i)=>Object.assign(k,{rate:0,litres:21,target:i?1.035:1.055}));
const testGrain=[{n:'base',p:8000}];
const resultPlan=lib.allocate(testPlan,testGrain,context.find);
assert.equal(designer.fitVolumes(testPlan,testGrain,resultPlan).join(','),'20,20');
assert.equal(testPlan.kettles[0].litres,21);
