const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=file=>fs.readFileSync(__dirname+'/../../web/js/'+file+'.js','utf8');
const code=source('brassins');
const group=vm.runInNewContext(code.slice(code.indexOf('const brExpandedPairs'),code.indexOf('function brassinsScreen()'))+'\nbrGroups');
const pg=vm.runInNewContext(source('partigyle')+'\nPartiGyle');
const row=(i,name,date,other)=>({i,b:{id:i,recipe:{bid:i,pgLink:other?{side:i<other?'A':'B',self:i,other}:null}},name,date});
const a=row(1,'Parti-gyle A · Cold IPA',2,2),b=row(2,'Parti-gyle B · Golden',2,1);
const old=row(3,'Stout',1),recent=row(4,'Pale',3);
const rows=[b,recent,old,a];
function list(matches=()=>true,d=-1,all=rows){
  return group(all,pg.pairs(all.map(x=>x.b)),matches,(x,y)=>d*(x.date-y.date));
}
const result=list();
assert.equal(result.length,3);
assert.equal(result[0].row,recent);
assert.equal(result[1].label,'Parti-gyle · Cold IPA + Golden');
assert.equal(result[1].children[0],a);
assert.equal(result[1].children[1],b);
assert.equal(result[2].row,old);
assert.equal(list(undefined,1)[0].row,old);
assert.equal(list(x=>x===b)[0].children[0],a);
assert.equal(list(x=>x===old).length,1);
assert.equal(list(()=>false).length,0);
assert.equal(list(undefined,1,[a])[0].row,a);
console.log('Mixed batches, A/B order, filters, sorting and incomplete links passed.');

// Parent rows and cards use the same structure as the regular batches.
const main={querySelectorAll:()=>[]};
const batches=rows.map(r=>r.b);
const env={main,S:{kv:{equip:{}}},FLT:{},SORT:{},PartiGyle:{pairs:pg.pairs,mount(){}},
  brList:()=>batches,brRow:(_,i)=>({...rows[i],i,k:{c:{}},ver:1,statut:'Planned',style:'',
    no:{code:'Batch '+i},ogp:1.04+i/1000}),
  uPlato:()=>false,hh:String,esc:String,fd:String,dN:v=>v.toFixed(3),ic:String,FNUMTIP:'',
  bxLand:()=>false,bxLandOk:()=>false,bxColor:()=>'',bxMug:()=>'<svg></svg>',
  brewNavigation:{link:(_,id,n)=>n,recordPath:()=>'/partigyle/1'}};
const screen=vm.runInNewContext(code.slice(code.indexOf('const BRC ='),code.indexOf('/* ---------- fiche du brassin'))+'\nbrassinsScreen',env);
screen();
const parentRow=main.innerHTML.match(/<tr data-pair-index=.*?<\/tr>/s)[0];
assert.equal((parentRow.match(/<td/g)||[]).length,12);
assert.match(parentRow,/brpair-session/);
assert.match(parentRow,/1[.]043<br>1[.]04/);
env.S.kv.equip.brview='cards';
screen();
assert.equal((main.innerHTML.match(/class="bcard"/g)||[]).length,rows.length+1);
assert.equal((main.innerHTML.match(/class="bglass"/g)||[]).length,rows.length+1);
assert.equal((main.innerHTML.match(/class="bnum"/g)||[]).length,rows.length+1);
console.log('Shared batch row columns and card layout passed.');
