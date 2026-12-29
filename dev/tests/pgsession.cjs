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

const [rest,ipa,ale]=lib.schedule(pair,plan).map(steps=>lib.fresh(steps));
lib.configure(rest,0,lib.restoreTimers({settings:{}}));
lib.change(rest,'start',0);
lib.change(rest,'more',minute);
lib.tick(rest,9*minute);
assert.equal(rest.due.length,0);
lib.tick(rest,10*minute);
assert.equal(rest.due.join(),'Measure mash pH');
lib.configure(ipa,1,lib.restoreTimers({settings:{}}));
lib.change(ipa,'start',0);
assert.deepEqual([...ipa.due],['5 g A early','Measure kettle pH']);
lib.change(ipa,'ack',0);
lib.change(ipa,'pause',minute);
lib.tick(ipa,50*minute);
assert.equal(ipa.due.length,0);
lib.change(ipa,'start',50*minute);
lib.tick(ipa,94*minute);
assert.match(ipa.due.join(),/chiller recirculation/);
lib.change(ipa,'ack',94*minute);
const resumed=JSON.parse(JSON.stringify(ipa));
lib.configure(resumed,1,lib.restoreTimers({settings:{}}));
lib.tick(resumed,99*minute);
assert.equal(resumed.due.join(),'7 g A late');
lib.configure(ale,2,lib.restoreTimers({settings:{phB:'',chillB:10}}));
lib.change(ale,'start',0);
assert.equal(ale.due.length,0);
lib.tick(ale,35*minute);
assert.match(ale.due.join(),/6 g B late,Start chiller/);
console.log('Mash and kettle pH, independent chiller alarms and overlapping hop reminders passed.');

const store=new Map();
let now=1000000;
function browser(){
  const cards=[0,1,2].map(()=>({
    clock:{},querySelector(){return this.clock},
    set innerHTML(html){
      this.html=html;
      this.upcoming=[...html.matchAll(/data-pg-left="(\d+)"/g)].map(m=>({dataset:{pgLeft:m[1]}}));
    },
    get innerHTML(){return this.html},
    querySelectorAll(){return this.upcoming}
  }));
  const fields={};
  const host={isConnected:true,querySelectorAll:()=>cards,querySelector:k=>fields[k]??={value:'',append(c){cards.push(c)}}};
  const field=k=>host.querySelector('[data-pg-timer="'+k+'"]');
  let tick;
  const env={document:{createElement:tag=>tag==='section'?{clock:{},querySelectorAll:()=>[],querySelector(){return this.clock},remove(){cards.splice(cards.indexOf(this),1)}}:host,addEventListener(){}},window:{},navigator:{},
    Date:{now:()=>now},localStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)},
    clearInterval(){},setInterval(fn){tick=fn},confirm:()=>true};
  const session=vm.runInNewContext(source+'\nPgSession',env);
  session.mount({querySelector:()=>({append(){}})},pair,plan);
  const act=(i,action)=>host.onclick({target:{dataset:{action},closest:()=>cards[i]}});
  return {act,cards,tick,field,due:host.querySelector('[data-pg-due="0"]')};
}
(async()=>{
  let ui=browser();
  assert.equal(lib.restoreTimers(null).length,0);
  ui.field('preset').value='chillA';ui.field('preset').onchange();
  assert.equal(ui.field('minutes').value,'15');
  await ui.act(0,'add');
  assert.match(ui.cards[1].innerHTML,/chiller recirculation/);
  assert.doesNotMatch(ui.cards[2].innerHTML,/chiller recirculation/);
  for(const name of ['Whirlpool','Sample']){
    ui.field('label').value=name;ui.field('minutes').value='2';
    await ui.act(0,'add');
  }
  for(const card of ui.cards)assert.match(card.innerHTML,/class="buttons timer-row"/);
  assert.match(ui.cards[1].innerHTML,/Start boil.*<summary>Adjust.*End boil early.*Reset/);
  await ui.act(3,'pause');
  now+=2*minute;
  ui=browser();
  assert.equal(ui.cards[3].clock.textContent,'02:00');
  assert.match(ui.cards[4].innerHTML,/Sample.*Acknowledge/);
  await ui.act(3,'remove');
  await ui.act(3,'ack');
  await ui.act(3,'restart');
  assert.equal(ui.cards[3].clock.textContent,'02:00');
  await ui.act(3,'remove');
  console.log('Custom timers, presets, independent pause, reload, removal and restart passed.');
  await ui.act(1,'start');
  await ui.act(1,'ack');
  now+=5*minute;
  ui.tick();
  assert.equal(ui.due.textContent,'Due in 40:00');
  assert.equal(ui.cards[1].upcoming[0].textContent,ui.due.textContent);
  assert.equal(ui.cards[1].upcoming[1].textContent,'Due in 45:00');
  await ui.act(1,'pause');
  now+=minute;
  ui.tick();
  assert.equal(ui.due.textContent,'Due in 40:00 (paused)');
  await ui.act(1,'start');
  await ui.act(1,'more');
  assert.equal(ui.due.textContent,'Due in 41:00');
  await ui.act(1,'less');
  now+=10*minute;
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
  await ui.act(0,'start');
  now+=minute;
  const rinse={role:'rinse',t:77,m:''};
  pair[0].recipe.mash=[{role:''},{role:''},rinse,{role:'boil',m:60},{cold:1,m:300}];
  ui=browser();
  assert.equal(ui.cards[0].clock.textContent,'29:00');
  assert.match(ui.cards[0].innerHTML,/Sparge .*Stopwatch/);
  await ui.act(0,'next');
  assert.match(ui.cards[0].innerHTML,/Next: sparge/);
  await ui.act(0,'next');
  assert.match(ui.cards[0].innerHTML,/Sparge .*77 °C.*Start sparge/);
  await ui.act(0,'start');
  now+=3*minute;
  ui=browser();
  assert.equal(ui.cards[0].clock.textContent,'03:00');
  await ui.act(0,'next');
  assert.match(ui.cards[0].innerHTML,/Mash complete/);
  rinse.m=5;
  await ui.act(0,'reset');
  await ui.act(0,'next');
  await ui.act(0,'next');
  await ui.act(0,'start');
  assert.equal(ui.cards[0].clock.textContent,'05:00');
  now+=5*minute;
  ui.tick();
  assert.match(ui.cards[0].innerHTML,/Sparge .*77 °C finished/);
  console.log('Sparge stopwatch, countdown, alarm and existing timer upgrade passed.');
  console.log('Shared mash, independent boils, simultaneous alerts, refresh, chilling and pitching passed.');
})().catch(err=>{console.error(err);process.exitCode=1});
