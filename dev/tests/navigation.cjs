// Exercise the History API adapter with the application's own show/brOpen code.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = name => fs.readFileSync(__dirname + '/../../web/js/' + name + '.js', 'utf8');
function fn(name, start, end) {
  const script = source(name);
  const from = script.indexOf(start), to = script.indexOf(end, from);
  assert.ok(from >= 0 && to > from);
  return script.slice(from, to);
}
let entries = [null], pos = 0, onpop;
const noop = () => {};
const history = {
  get state() { return entries[pos]; },
  pushState(s) { entries.splice(++pos, Infinity, structuredClone(s)); },
  replaceState(s) { entries[pos] = structuredClone(s); },
  back() { this.go(-1); },
  forward() { this.go(1); },
  go(n) {
    assert.ok(entries[pos+n], 'unexpected exit from application');
    pos += n;
    onpop({state: this.state});
  }
};
const draft = {name:'Draft'};
const list = {scrollTop:0};
const batches = ['one','two'].map(id => ({id,recipe:{name:id},vol:19}));
const screen = () => history.state.omf.screen;
const mock = {
  PartiGyle:{leavePage:()=>true},history, window:{addEventListener:(event,f)=>{if(event==='popstate')onpop=f}, scrollY:0,
    scrollTo(x,y){this.scrollY=y}}, DB:{name:'example'}, CURSCR:'conception', OUTCAT:null,
  S:{kv:{recipe:draft,equip:{vol:30}}, biblio:[]}, BRSW:null, BRKEEP:false, BROPEN:null, BRRUN:null,
  brById:id=>batches.find(b=>b.id===id),
  SCR:Object.fromEntries(['conception','biblio','brassins','brassin','sheet','labels','calcs'].map(k=>[k,[k,noop]])),
  main:{querySelector:()=>list}, document:{getElementById:noop}, $:()=>({}), READY:true,
  navOpen:noop,newRowDrop:noop,bxUnlock:noop,ic:noop,NAVIC:{},applyTheme:noop,biblioSync:noop,ratioWarn:noop
};
const context = vm.createContext(mock);
const nav = vm.runInContext([
  source('navigation'),
  fn('app','function show(s) {','/* ＋ Nouvelle recette'),
  fn('brassins','function brUse(b) {','function brSync(b)'),
  fn('brassins','const brOpen =','document.addEventListener'),
  '({ ...brewNavigation, show, brOpen })'
].join('\n'),context);
nav.start();
assert.equal(screen(),'conception');
nav.show('brassins');
nav.show('brassins');
assert.equal(entries.length,2);
list.scrollTop=215;
nav.brOpen(batches[1]);
nav.brOpen(batches[1],'sheet');
nav.show('biblio');
assert.equal(mock.S.kv.recipe,draft);
history.back();
assert.equal(screen(),'sheet');
assert.equal(mock.S.kv.recipe,batches[1].recipe);
history.back();
assert.equal(screen(),'brassin');
history.back();
assert.equal(mock.S.kv.recipe,draft);
assert.equal(mock.S.kv.equip.vol,30);
assert.equal(list.scrollTop,215);
batches.reverse();
history.forward();
assert.equal(mock.BRSW.b.id,'two');
history.back();
let dirty=true, visible=false;
mock.PartiGyle={leavePage:()=>true,open(pair){
  visible=true;
  nav.opened({kind:'pair',ids:pair.map(b=>b.id)},()=>{visible=false},()=>!dirty);
}};
mock.PartiGyle.open(batches);
history.back();
assert.ok(visible);
dirty=false;
history.back();
assert.ok(!visible);
history.forward();
assert.ok(visible);
nav.closed(true);
visible=false;
nav.brOpen(batches[0]);
history.back();
assert.ok(visible);
history.back();
assert.equal(screen(),'brassins');
nav.brOpen(batches[0]);
history.back();
batches.shift();
history.forward();
assert.equal(screen(),'brassins');
nav.show('calcs');
mock.OUTCAT='water';
nav.visit();
history.back();
assert.equal(mock.OUTCAT,null);
history.forward();
assert.equal(mock.OUTCAT,'water');
nav.start();
assert.equal(mock.OUTCAT,'water');
assert.equal(mock.S.kv.recipe,draft);
console.log('Back, Forward, batch identity, draft, scroll, cancelled exit, deleted batch, tools and reload passed.');
nav.show('brassins');
nav.brOpen(batches[0]);
let timerVisible = false;
mock.BRRUN = {b:batches[0], running:true};
mock.brRunShow = () => {
  timerVisible = true;
  nav.opened({kind:'timer'}, () => {timerVisible=false});
};
mock.brRunShow();
history.back();
assert.equal(timerVisible,false);
assert.ok(mock.BRRUN.running);
history.forward();
assert.ok(timerVisible);
history.back();
nav.show('biblio');
mock.S.biblio = [{id:'first'},{id:'second'}];
let preview = null;
mock.rvOpen = i => {
  preview = mock.S.biblio[i].id;
  nav.opened({kind:'recipe',id:preview},()=>{preview=null});
};
mock.rvOpen(1);
history.back();
assert.equal(preview,null);
mock.S.biblio.reverse();
history.forward();
assert.equal(preview,'second');
preview=null;
nav.closed();
assert.equal(history.state.omf.layer,null);
nav.show('calcs');
assert.equal(pos,entries.length-1);
console.log('Timer visibility, recipe preview, explicit close and history branching passed.');
mock.PartiGyle.pairs = () => [[{id:'one',recipe:{date:'2026-01-01'}},{id:'two'}]];
mock.brList = () => batches;
mock.C2CATS = [['water']];
assert.equal(nav.resolve('/batches/one/previous-name').batch,'one');
assert.equal(nav.resolve('/batches/one/sheet').screen,'sheet');
assert.equal(nav.resolve('/batches/deleted').screen,'brassins');
assert.equal(nav.resolve('/recipes/r%204/name').layer.id,'r 4');
assert.equal(nav.resolve('/partigyle/two').layer.ids[0],'one');
assert.equal(nav.resolve('/brewing/2026-01-01/parti-gyle').layer.ids[1],'two');
assert.equal(nav.resolve('/tools/water').tool,'water');
assert.equal(nav.recordPath('recipes','r 4','Bière !'),'/recipes/r%204/biere');
assert.equal(nav.plain({button:0,ctrlKey:true}),false);
assert.equal(nav.plain({button:1}),false);
entries=[null]; pos=0;
mock.window.location={pathname:'/recipes/second'};
nav.start();
assert.equal(preview,'second');
nav.closed();
assert.equal(screen(),'biblio');
assert.equal(history.state.omf.layer,null);
console.log('Direct links, stale slugs, modified clicks and direct modal close passed.');
assert.equal(nav.resolve('/recipes/rA/pg-beer').layer.kind,'recipe');
assert.equal(nav.resolve('/recipes/rA/pg~rB').layer.secondary,'rB');
assert.equal(nav.resolve('/recipes/new/parti-gyle').layer.kind,'newParent');
