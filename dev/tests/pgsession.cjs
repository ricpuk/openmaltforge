const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(__dirname+'/../../web/js/pgsession.js','utf8');
const minute=60000;
const pair=[{id:'a',recipe:{hops:[{n:'A early',p:5,use:'Ébullition',t:60},{n:'A late',p:7,t:10},{n:'skip',use:'Dry hop',t:10}],yeasts:[{n:'Ale'}]}},
  {id:'b',recipe:{hops:[{n:'B late',p:6,t:10},{n:'B whirlpool',p:4,use:'Whirlpool'}]}}];
const plan={rests:[[64,30],[72,10]],kettles:[{minutes:60},{minutes:45}]};
const lib=vm.runInNewContext(source+'\nPgSession');
const [mash,a,b]=lib.schedule(pair,plan).map(steps=>lib.fresh(steps));
lib.change(mash,'start',0);
lib.tick(mash,30*minute);
assert.equal(mash.due.join(),'Rest at 64 °C finished');
lib.change(mash,'ack',30*minute);
lib.change(mash,'next',30*minute);
assert.equal(mash.start,null);
assert.equal(mash.steps[mash.index].duration,10*minute);
lib.change(a,'start',0);
assert.equal(a.due.join(),'5 g A early');
lib.change(a,'ack',0);
assert.equal(b.start,null);
lib.change(a,'pause',5*minute);
lib.change(b,'start',6*minute);
lib.tick(a,55*minute);
assert.equal(a.due.length,0);
lib.tick(b,41*minute);
assert.equal(b.due.join(),'6 g B late');
lib.change(b,'ack',41*minute);
lib.tick(b,55*minute);
assert.equal(b.due.join(),'Whirlpool · 4 g B whirlpool,Boil finished');
lib.change(a,'start',55*minute);
lib.change(a,'more',55*minute);
lib.tick(a,100*minute);
assert.equal(a.due.length,0);
lib.tick(a,101*minute);
assert.equal(a.due.join(),'7 g A late');
lib.tick(a,111*minute);
assert.equal(a.due.join(),'7 g A late,Boil finished');
assert.equal(lib.time(3600000),'60:00');

const store=new Map();
let now=1000000;
function browser(){
  const cards=[0,1,2].map(()=>({clock:{},querySelector(){return this.clock}}));
  const host={isConnected:true,querySelectorAll:()=>cards,querySelector:()=>({})};
  let tick;
  const env={document:{createElement:()=>host,addEventListener(){}},window:{},navigator:{},
    Date:{now:()=>now},localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)},
    clearInterval(){},setInterval(fn){tick=fn},confirm:()=>true};
  const session=vm.runInNewContext(source+'\nPgSession',env);
  session.mount({querySelector:()=>({append(){}})},pair,plan);
  const act=(i,action)=>host.onclick({target:{dataset:{action},closest:()=>cards[i]}});
  return {act,cards,tick};
}
(async()=>{
  let ui=browser();
  await ui.act(1,'start');
  await ui.act(1,'ack');
  now+=15*minute;
  await ui.act(2,'start');
  now+=35*minute;
  ui=browser();
  for(const i of [1,2]){
    assert.equal(ui.cards[i].clock.textContent,'10:00');
    assert.match(ui.cards[i].innerHTML,/role="alert"/);
  }
  await ui.act(1,'ack');
  assert.doesNotMatch(ui.cards[1].innerHTML,/role="alert"/);
  assert.match(ui.cards[2].innerHTML,/role="alert"/);
  await ui.act(2,'reset');
  now+=10*minute;
  ui.tick();
  assert.match(ui.cards[1].innerHTML,/Boil finished/);
  assert.equal(ui.cards[2].clock.textContent,'45:00');
  await ui.act(1,'ack');
  await ui.act(1,'next');
  now+=minute;
  ui.tick();
  assert.equal(ui.cards[1].clock.textContent,'01:00');
  await ui.act(1,'next');
  assert.match(ui.cards[1].innerHTML,/Pitch yeast.*Ale/);
  await ui.act(1,'next');
  assert.match(ui.cards[1].innerHTML,/Pitched/);
  console.log('Shared mash, independent boils, simultaneous alerts, refresh, chilling and pitching passed.');
})().catch(err=>{console.error(err);process.exitCode=1});
