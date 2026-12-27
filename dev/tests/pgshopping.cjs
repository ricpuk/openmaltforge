const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const src=fs.readFileSync(__dirname+'/../../web/js/app.js','utf8');
const r={name:'A',malts:[{n:'Pale',g:8000}],hops:[{n:'Shared',g:20}],yeasts:[{n:'Ale',g:1}],
  pgDesign:{name:'Both',other:{name:'B',hops:[{n:'Shared',g:30}],yeasts:[{n:'Lager',g:2}]}}};
const S={kv:{recipe:r,equip:{}},malts:[{name:'Pale',stock:3}],hops:[{name:'Shared',stock:15}],
  yeasts:[{name:'Ale'},{name:'Lager'}],ings:[{name:'Gypsum',stock:1}]};
const part=(start,end)=>src.slice(src.indexOf(start),src.indexOf(end,src.indexOf(start)));
const {sync,missing}=vm.runInNewContext(part('function stockUse','function stockOut')+
  part('const courList =','function courWarn')+'\n;({sync:courSync,missing:courMissing})',
  {S,find:(t,n)=>S[t].find(x=>x.name===n),wAdj:()=>true,SALTS:[],MCO:{g:'Gypsum'},minCost:()=>({r:[{k:'g',g:4}]})});
sync();
const item=n=>S.kv.equip.courses.find(x=>x.n===n);
assert.equal(item('Shared').q,35);
assert.equal(item('Pale').q,5);
assert.equal(item('Ale').q,1);
assert.equal(item('Lager').q,2);
assert.equal(item('Gypsum').q,3);
for(const k of ['name','hops','yeasts'])[r[k],r.pgDesign.other[k]]=[r.pgDesign.other[k],r[k]];
assert.equal(sync(),false);
r.hops[0].g=40;
sync();
assert.equal(item('Shared').q,45);
Object.assign(item('Shared'),{q:60,r:{manuel:60}});
r.hops[0].g=45;
sync();
assert.equal(item('Shared').q,60);
assert.equal(missing()['hops|Shared'],50);
assert.equal(S.hops[0].stock,15);
console.log('Combined shopping quantities, inventory, tab changes and manual overrides passed.');
