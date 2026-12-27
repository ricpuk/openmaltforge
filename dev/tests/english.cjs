const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const read=f=>fs.readFileSync(__dirname+'/../../web/js/'+f+'.js','utf8');
const env={S:{kv:{equip:{lang:'fr'}},i18n:{'Conception':['Conception'],'Levures':['']}},
  document:{readyState:'loading',addEventListener(){}},localStorage:{getItem:()=> 'it'},
  window:{alert(){},confirm(){},prompt(){}}};
const api=vm.runInNewContext(read('i18n_seed')+'\n'+read('i18n')+'\ni18nCompile();({tx,trText,trAttrs,LANG})',env);
assert.equal(api.LANG,'en');
for(const [key,value] of Object.entries({
  'Conception':'Designer','Bibliothèque':'Recipes','Levures':'Yeasts','Houblons':'Hops',
  'Brassin 2026#7':'Batch 2026#7','DI cible':'Target OG','Fermentation primaire':'Primary fermentation',
  'Absorption des drêches (L/kg)':'Grain absorption (L/kg)','Densités à 20 °C':'Gravity readings at 20 °C',
  'Température (°F)':'Temperature (°F)','Ébullition':'Boil','Prélèvement 3':'Sample 3',
  'Grain absorption (L/kg)':'Grain absorption (L/kg)','Recettes':'Recipes'
}))assert.equal(api.tx(key),value,key);
const option={tagName:'OPTION',textContent:'Ébullition',hasAttribute:()=>false,getAttribute:()=>null};
api.trAttrs(option);
assert.equal(option.value,'Ébullition');
const label={data:'  Ébullition '};
api.trText(label);api.trText(label);
assert.equal(label.data,'  Boil ');
for(const name of ['partigyle','pgdesigner']){
  assert.match(read(name),/Grain absorption \(L\/kg\)/);
  assert.doesNotMatch(read(name),/retention L\/kg/i);
}
console.log('English headings, batch labels, units and preserved brewing values passed.');
const app=read('app');
const warning=vm.runInNewContext(app.slice(app.indexOf('function spargeWarning('),app.indexOf('function fillWater('))+'\nspargeWarning',
  {PgDesigner:{proposal:r=>({a:{sparge:r.sparge}})}});
assert.match(warning({},{rinc:-1}),/Sparge water volume is negative.*Settings/);
assert.equal(warning({},{rinc:0}),'');
assert.equal(warning({pgDesign:{},sparge:5},{rinc:-1}),'');
assert.match(warning({pgDesign:{},sparge:-1},{rinc:3}),/Sparge water volume is negative.*Recipe & blend/);
assert.doesNotMatch(app,/Eau de rinçage négative/);
console.log('Standard and parti-gyle sparge warnings passed.');
