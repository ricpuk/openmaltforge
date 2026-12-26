const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
let box, requests=0, revision='10', build='v1', callback;
const handlers = {};
const listen = (event,fn) => {handlers[event]=fn};
const app = {
  window:{addEventListener:listen}, READY:true, DB:{revision:'10',path:'/test'},
  setTimeout:fn=>{callback=fn},clearTimeout:()=>{callback=null},
  document:{
    hidden:false,addEventListener:listen,querySelector:()=>null,getElementById:()=>box,
    createElement:()=>({setAttribute(){},querySelector(){return this},remove(){box=null}}),
    body:{append:node=>{box=node}}
  },
  api:async (url,options)=>{
    requests++;
    assert.equal(url,'/api/etat');
    assert.equal(options.method,'HEAD');
    return {headers:{get:k=>k.endsWith('Revision')?revision:k.endsWith('Build')?build:'/test'}};
  }
};
const check=vm.runInNewContext(fs.readFileSync(__dirname+'/../../web/js/freshness.js','utf8')+'\nbrewFreshness',app);
(async()=>{
  check.revision({headers:{get:key=>key.endsWith('Build')?build:revision}});
  check.start();
  handlers.focus(); handlers.visibilitychange(); await callback();
  assert.equal(requests,1); assert.ok(!box);
  app.document.hidden=true; handlers.visibilitychange(); assert.equal(callback,null);
  app.document.hidden=false; revision='11'; handlers.focus(); await callback();
  assert.match(box.textContent,/Reload/); assert.equal(app.DB.revision,'10');
  box.onclick(); await check.check(); assert.ok(!box);
  revision='12'; await check.check(); assert.ok(box);
  box.onclick();
  revision='13';
  const pending=check.check();
  app.DB={revision:'13',path:'/test'};
  await pending; assert.ok(!box);
  await check.check(); assert.ok(!box);
  build='v2';
  await check.check();
  assert.match(box.textContent,/OpenMaltForge has been updated/);
  console.log('Focus warning, dismissal, tab visibility and concurrent local save passed.');
})().catch(err=>{console.error(err); process.exitCode=1});
