// The Designer edits the active wort in the native recipe. Only wort-specific
// fields move when switching tabs. Hot mash rests, grist and water stay put.
const PgDesigner = (() => {
  const clone=x=>JSON.parse(JSON.stringify(x));
  const keys=['name','style','ogT','ibuT','hops','yeasts','ings','conso','sucre','tcarbo','notes'];
  const local=x=>x.cold || x.role==='boil';
  const portion=r=>clone({...Object.fromEntries(keys.map(k=>[k,r[k]])),mash:r.mash.filter(local)});
  const lookup=n=>find('malts',n);
  // Earlier drafts stored salts on whichever wort was active. A supplied
  // the mash. Keep any separate B additions available in its batch snapshot.
  function migrateWater(r){
    const d=r.pgDesign;
    if(!Object.hasOwn(d.other,'sels'))return;
    d.secondarySalts=clone((d.side?r.sels:d.other.sels)||{});
    if(d.side)r.sels=clone(d.other.sels||{});
    delete d.other.sels;
  }
  function swap(r){
    migrateWater(r);
    const d=r.pgDesign, old=portion(r);
    for(const k of keys)delete r[k];
    Object.assign(r,d.other,{mash:[...r.mash.filter(x=>!local(x)),...d.other.mash]});
    d.other=old;
    d.side=1-d.side;
  }
  function canonical(r){
    const a=clone(r);
    migrateWater(a);
    if(a.pgDesign.side)swap(a);
    a.pgDesign.view="overview";
    return a;
  }
  function fromPair(pair,name){
    const plan=PartiGyle.model(pair);
    const recipes=pair.map(({recipe:r})=>{
      const x={...defaults().recipe,name:r.name,style:r.style||'',date:'',mash:clone(r.mash),
        ogT:r.ogT,ibuT:r.ibuT??0,sels:clone(r.sels||{}),acid:clone(r.acid||{}),water:clone(r.water||[])};
      for(const k of ['malts','hops','yeasts','ings','conso'])
        x[k]=(r[k]||[]).map(({p,g,...row})=>({...row,g:p??g??''}));
      coldFix(x);
      return x;
    });
    const [a,b]=recipes;
    a.pgDesign={name,view:"blend",side:0,other:portion(b),secondarySalts:b.sels,secondaryAcid:b.acid,plan};
    return a;
  }
  function start(item,convert=false){
    const old=S.kv.recipe;
    if(old.id)biblioSync();
    else if(!convert && (old.pgDesign || old.malts?.length || old.hops?.length || old.yeasts?.length)
      && !confirm('Replace the current unsaved Designer draft?'))return;
    const malt=S.malts.find(m=>m.potentiel>0 && /pils/i.test(m.name))||S.malts.find(m=>m.potentiel>0);
    const pair=item?(item.saved?.pair||PartiGyle.template(item.pair,PartiGyle.model(item.pair))):PartiGyle.newPair(brId,malt?.name||'');
    const r=fromPair(pair,item?.name||'Parti-gyle');
    const d=r.pgDesign;
    if(item?.pair && !d.plan.collection){
      const recorded=PartiGyle.model(item.pair).kettles.map(k=>+k.initial);
      if(recorded.every(v=>v>0))d.plan.collection=recorded;
    }
    if(!item){
      const e=S.kv.equip;
      d.plan.yieldPct=+e.eff||75;
      d.plan.retention=+e.abs||1;
      d.plan.dead=+e.w?.mort||0;
      for(const k of d.plan.kettles)k.rate=+e.evap||3;
      if(!convert){
        d.plan.collection=[20,20];
        d.plan.strengthRatio=2;
        for(const k of d.plan.kettles)k.litres=Math.max(1,20-k.rate*k.minutes/60);
      }
      r.water=clone(old.water||[]);
      if(convert){
        for(const k of [...keys,'mash','malts','sels','acid'])if(old[k]!=null)r[k]=clone(old[k]);
        if(!r.malts.length)r.malts=[{n:malt?.name||'',g:1000}];
        d.plan.kettles[0].litres=+e.vol||20;
        d.name='Parti-gyle · '+r.name;
      }
    }
    S.kv.recipe=r;
    S.kv.equip.vol=d.plan.kettles[0].litres;
    ensureMash();
    prepare(r);
    if(!item && !convert)scale(r);
    save();
    show('conception');
  }
  function inputs(r){
    const a=canonical(r),d=a.pgDesign,p=d.plan;
    delete a.pgDesign;
    const b={...d.other,malts:[],water:[],sels:d.secondarySalts||{},acid:d.secondaryAcid||{}};
    const pair=[a,b].map((recipe,i)=>{
      const k=p.kettles[i];
      k.target=recipe.ogT;
      k.minutes=recipe.mash.find(x=>x.role==='boil')?.m??'';
      k.name=recipe.name;
      for(const key of ['malts','hops','yeasts','ings','conso'])
        for(const row of recipe[key]||[])row.p=row.g;
      return {recipe,rid:r.id,vol:k.litres};
    });
    p.rests=a.mash.filter(x=>!x.role&&!x.cold).map((x,i)=>[x.t,x.m,...(p.rests[i]?.slice(2)||['',''])]);
    return {pair,p,grist:a.malts};
  }
  function proposal(r){
    const {p,grist}=inputs(r);
    return PartiGyle.draft(p,grist,lookup);
  }
  // Allocate the extract actually supplied by the entered grain weights
  // across the target blend. The native statistics follow the selected wort.
  function estimate(r){
    const next=proposal(r);
    if(next.error)return null;
    const i=r.pgDesign.side,row=next.a.rows[i];
    const share=row.extract/(next.a.available?next.a.supply:next.a.total);
    return {og:1+next.a.supply*share/row.final/1000,share,end:row.end};
  }
  // Use all collected wort while keeping both target gravities fixed.
  // Solve volume and extract balances, then check both source constraints.
  function fitVolumes(p,grist,a){
    if(!a?.source)return null;
    const final=a.available[0]+a.available[1]+p.kettles.reduce((v,k)=>v + +k.dilution-k.rate*k.minutes/60,0);
    const [x,y]=p.kettles.map(k=>1000*(k.target-1));
    if(Math.abs(x-y)<1e-8)return null;
    const first=(a.supply-y*final)/(x-y);
    const litres=[first,final-first].map((v,i)=>+(v-p.kettles[i].loss).toFixed(6));
    if(!litres.every(v=>v>0 && v<=5000))return null;
    const trial=clone(p);
    trial.kettles.forEach((k,i)=>{k.litres=litres[i]});
    return PartiGyle.draft(trial,grist,lookup).error?null:litres;
  }
  function scale(r){
    const next=proposal(r);
    if(next.a?.scale){
      const before=r.malts;
      r.malts=before.map(m=>({...m,g:+(m.g*next.a.scale).toFixed(6)}));
      const check=proposal(r);
      if(check.error){r.malts=before;return check.error}
      return '';
    }
    if(next.error)return next.error;
    r.malts.forEach((m,i)=>{m.g=next.a.grams[i]});
    return '';
  }
  function batches(r,date,id,version){
    const {pair,p}=inputs(r);
    const out=PartiGyle.createPlan(pair,p,lookup,date,id,version);
    out.forEach((b,i)=>{
      for(const key of ['sucre','tcarbo','notes'])if(pair[i].recipe[key]!=null)b.recipe[key]=pair[i].recipe[key];
    });
    return out;
  }
  let busy=false;
  async function brew(){
    if(busy)return;
    const r=S.kv.recipe;
    const issue=proposal(r).error;
    if(issue)return alert(issue);
    if(!READY||!DB)return alert('Database unavailable');
    if(!confirm('Save this recipe and create two planned batches? Stock and previous brews will stay unchanged.'))return;
    const previous=clone(r),library=S.biblio.slice(),pending=PEND;
    let created=[];
    busy=true;main.inert=true;
    try{
      if(!r.pgDesign.plan.collection)scale(r);
      if(!upsertRecipe())throw Error('Enter a recipe name and grain bill.');
      created=batches(r,brToday(),brId,brVerNext);
      brList().push(...created);
      if(await persist()!=='ok')throw Error('Could not save this brew. Check the connection before retrying.');
    }catch(err){
      S.biblio=library;S.kv.recipe=previous;PEND=pending;
      for(const b of created){const i=brList().indexOf(b);if(i>=0)brList().splice(i,1)}
      conception();alert(err.message);return;
    }finally{busy=false;main.inert=false}
    show('brassins');PartiGyle.open(created);
  }
  function selectView(r,view){
    const d=r.pgDesign;
    if(d.side!==(view==='B'?1:0))swap(r);
    d.view=view;
    S.kv.equip.vol=d.plan.kettles[d.side].litres;
  }
  function prepare(r){
    if(!r.pgDesign)return;
    migrateWater(r);
    if(!r.pgDesign.view || r.pgDesign.view==='mash')selectView(r,'blend');
    const {plan:p}=r.pgDesign;
    if(p.collection && p.strengthRatio!=null)return;
    const {p:legacy,grist}=inputs(r);
    const old=PartiGyle.allocate(legacy,grist,lookup);
    const initial=p.kettles.map(k=>+k.initial);
    p.collection??=initial.every(v=>v>0)?initial:(old.collect||[20,20]).map(v=>+v.toFixed(5));
    const [a,b]=p.kettles.map(k=>k.sourceSG-1);
    p.strengthRatio=a>b && b>0?+(a/b).toFixed(6):2;
  }
  const settings=['strike','retention','dead','yieldPct','collection'];
  function mashProfile(r,name){
    const p=r.pgDesign.plan;
    return clone({name,steps:r.mash.filter(step=>!local(step)),
      settings:Object.fromEntries(settings.map(key=>[key,p[key]]))});
  }
  function loadMash(r,profile){
    const p=r.pgDesign.plan;
    r.mash=[...clone(profile.steps),...r.mash.filter(local)];
    for(const key of settings)if(profile.settings[key]!=null)p[key]=clone(profile.settings[key]);
    p.schedule=profile.name;
    p.rests=profile.steps.filter(x=>!x.role).map(x=>[x.t,x.m,'','']);
    // Older profiles also stored runnings SG. Never overwrite recipe measurements or estimates.
  }
  function profileControls(r){
    const p=r.pgDesign.plan,select=$('#pgprofiles'),name=$('#pgschedule');
    const list=S.kv.equip.pgMashProfiles||[];
    name.value=p.schedule||'';
    name.oninput=()=>{p.schedule=name.value;select.value='';save()};
    list.forEach((row,i)=>select.add(new Option(row.name,String(i))));
    const selected=list.findIndex(row=>row.name===p.schedule);
    if(selected>=0)select.value=String(selected);
    select.onchange=()=>{
      if(select.value===''){p.schedule=name.value='';save();return}
      loadMash(r,list[+select.value]);save();conception();
    };
    $('#pgstore').onclick=async()=>{
      const title=name.value.trim();
      if(!title)return name.focus();
      const others=list.filter(x=>x.name!==title);
      if(others.length!==list.length && !confirm('Replace the saved mash profile “'+title+'”?'))return;
      if(!READY||!DB)return alert('Database unavailable');
      const pending=PEND;
      S.kv.equip.pgMashProfiles=[...others,mashProfile(r,title)];
      main.inert=true;
      try{
        if(await persist()!=='ok')throw Error('Could not save mash profile.');
      }catch(err){
        S.kv.equip.pgMashProfiles=list;PEND=pending;alert(err.message);return;
      }finally{main.inert=false}
      conception();notify('pg','Mash profile saved · '+title,'ok');
    };
  }
  function overviewHtml(r,pair,p,next){
    const a=next.a;
    const litres=v=>Number.isFinite(+v)&&v!==''&&v!=null?(+v).toFixed(2)+' L':'—';
    const sg=v=>+v>1?(+v).toFixed(3):'—';
    const row=(label,cell,highlight=false)=>'<tr'+(highlight?' style="font-size:1.15em;font-weight:700;background:rgba(50,165,128,.15)"':'')+
      '><th scope="row" style="text-align:left;padding:9px">'+label+'</th>'+
      pair.map(({recipe},i)=>'<td style="padding:9px">'+cell(recipe,p.kettles[i],i)+'</td>').join('')+'</tr>';
    const list=items=>items.length?items.join('<br>'):'—';
    const additions=(items,unit)=>list((items||[]).map(x=>hh(x.n)+(x.g?' · '+hh(x.g)+' '+unit:'')));
    const schedule=steps=>list(steps.map(x=>hh(tx(x.k||'Rest'))+' · '+hh(x.t)+' °C'+
      (x.m?' · '+(x.cold && x.m>=1440?+(x.m/1440).toFixed(2)+' days':hh(x.m)+' min'):'')));
    const run=(label,key,index)=>
      '<section style="padding:14px;border-radius:8px;background:rgba(50,165,128,.13)">'+
      '<strong>'+label+'</strong> · '+litres(p.collection[index])+' at '+sg(a?.source?.[index])+
      '<div style="display:flex;flex-wrap:wrap;gap:8px 24px;margin-top:10px">'+
      pair.map((_,i)=>'<span>Wort '+(i?'B':'A')+' <b style="font-size:1.2em">'+
        (next.error?'—':litres(a.rows[i][key]))+'</b></span>').join('')+'</div>'+
      (!next.error && a.left?.[index]>0.005?'<small>Unused · '+litres(a.left[index])+'</small>':'')+'</section>';
    const minerals=minCost().r.map(x=>hh(tx(MCO[x.k]))+' · '+(+x.g).toFixed(2)+' g');
    return '<h3>Blend volumes</h3>'+
      (next.error?'<p role="alert">'+hh(next.error)+' Check Recipe &amp; blend before filling the kettles.</p>':'')+
      '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));gap:12px;margin:12px 0 20px">'+
      run('First runnings','strong',0)+run('Second runnings','weak',1)+'</div>'+
      '<div style="overflow:auto"><table style="width:100%;text-align:left"><thead><tr><th>Wort comparison</th>'+
      pair.map(({recipe},i)=>'<th scope="col">Wort '+(i?'B':'A')+' · '+hh(recipe.name)+'</th>').join('')+'</tr></thead><tbody>'+
      row('Pre-boil target',(_,k,i)=>a?.rows?litres(a.rows[i].pre)+' at '+sg(a.rows[i].preSG):'—')+
      row('Kettle',(_,k)=>hh(k.label))+
      row('Boil',(_,k)=>hh(k.minutes)+' min · '+hh(k.rate)+' L/h')+
      row('Dilution / loss',(_,k)=>litres(k.dilution)+' / '+litres(k.loss))+
      row('Fermenter target',(_,k)=>litres(k.litres)+' at '+sg(k.target),true)+
      row('Style',x=>hh(x.style||'—'))+
      row('Hops',x=>list((x.hops||[]).map(h=>hh(h.n)+' · '+hh(h.g)+' g · '+hh(tx(h.use||''))+
        (h.t!=null && h.t!==''?' '+hh(h.t)+' min':''))))+
      row('Yeast',x=>additions(x.yeasts,'packs'))+
      row('Other additions',x=>additions(x.ings,'g'))+
      row('Supplies',x=>additions(x.conso,''))+
      row('Fermentation',x=>schedule(x.mash.filter(step=>step.cold)))+
      '</tbody></table></div>'+
      '<h3>Shared mash · '+hh(p.schedule||'Custom')+'</h3>'+
      '<p>Strike '+litres(p.strike)+' · Sparge '+litres(a?.sparge)+' · Efficiency '+hh(p.yieldPct)+'%'+
      (a?.supply?' · '+a.supply.toFixed(1)+' L-points available / '+a.total.toFixed(1)+' required':'')+'</p>'+
      '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:12px">'+
      '<div><b>Grain bill</b><br>'+additions(r.malts,'g')+'</div>'+
      '<div><b>Rests and rinse</b><br>'+schedule(r.mash.filter(step=>!local(step)))+'</div>'+
      '<div><b>Water and additions</b><br>'+list([...(r.water||[]).map(x=>hh(x.n)+' · '+litres(x.l)),...minerals])+'</div></div>';
  }
  function mount(r){
    if(BRSW)return;
    const d=r.pgDesign;
    const bar=document.createElement('div');
    bar.className='panel';
    bar.style='margin:10px 12px;padding:12px';
    bar.innerHTML='<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap"><label>Recipe type <select id="pgtype"><option>Standard</option><option '+(d?'selected':'')+'>Parti-gyle</option></select></label>'+
      '<button id="pgnew">+ New parti-gyle recipe</button>'+
      (d?'<label>Shared recipe <input id="pgname" value="'+esc(d.name)+'"></label><button id="pgsave">Save recipe</button>':'')+'</div>';
    main.prepend(bar);
    $('#pgnew').onclick=()=>start();
    $('#pgtype').onchange=()=>{
      if(!d)return start(null,true);
      if(confirm('Make a standard recipe copy from the active wort with the full shared grist?')){
        biblioSync();delete r.pgDesign;delete r.id;save();conception();
      }else $('#pgtype').selectedIndex=1;
    };
    if(!d)return;
    $('#newrec').hidden=true;
    const p=d.plan,i=d.side,k=p.kettles[i],blend=d.view==='blend',overview=d.view==='overview';
    const actions=bar.querySelector('div');
    actions.append($('#brew'));
    if(blend)actions.append($('#calc'));
    else $('#calc').style.display='none';
    main.querySelector('.top').style.display=overview||blend?'none':'';
    $('#radars').style.display=overview||blend?'none':'';
    $('#courses').style.display=overview?'':'none';
    if(overview){
      main.querySelector('.grid').style.display='none';
      bar.after($('#courses'));
      $('#courses').style.margin='10px 12px';
    }
    for(const panel of main.querySelectorAll('.grid > .col > .panel')){
      const recipePanel=panel.id==='wmin'||!!panel.querySelector('#sum-malts,#wtab');
      const showPanel=panel.classList.contains('palp')||recipePanel===blend;
      if(!showPanel)panel.style.display='none';
    }
    const names=[i?d.other:r,i?r:d.other];
    $('#pgname').oninput=e=>{d.name=e.target.value;save()};
    $('#pgsave').onclick=()=>saveAll();
    $('#brew').textContent='Brew both';$('#brew').title='Create two planned batches';
    $('#calc').textContent='Scale grain';$('#calc').title='Fit the shared grain bill to both OG targets';
    const ratio=$('#ratioro');ratio.closest('label').style.display='none';
    const volume=main.querySelector('[data-e="vol"]');
    volume.closest('label').firstChild.textContent=tLab('Fermenter (L)');
    volume.step='any';
    main.querySelector('[data-r="name"]').closest('label').firstChild.textContent='Wort '+(i?'B':'A');
    $('#brew').setAttribute('aria-label','Brew both');
    $('#calc').setAttribute('aria-label','Scale grain');
    const field=(obj,key,label,min=0,max=5000)=>'<label>'+label+' <input style="width:82px" data-pg="'+obj+'.'+key+'" type="number" step="any" min="'+min+'" max="'+max+'" value="'+esc((obj==='p'?p:obj==='k'?k:obj==='collection'?p.collection:p.kettles[+obj])[key])+'"></label>';
    bar.insertAdjacentHTML('beforeend','<div style="display:flex;gap:8px;flex-wrap:wrap;margin:12px 0">'+
      ['overview','blend','A','B'].map((view,j)=>'<button data-wort="'+view+'" aria-pressed="'+(view===d.view)+'" style="padding:9px 16px;'+(view===d.view?'background:#17604b;color:white':'')+'">'+
        (view==='overview'?'Overview':view==='blend'?'Recipe &amp; blend':'Wort '+view+' · '+hh(names[j-2].name))+'</button>').join('')+
      '</div>'+(overview?'':blend?
      '<div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center"><label>Mash profile <select id="pgprofiles"><option value="">Custom</option></select></label><label>Profile name <input id="pgschedule"></label><button id="pgstore">Save mash profile</button></div>'+
      '<p>Profiles store mash steps, water volumes and extraction settings. Grain, salts and acids stay with this recipe.</p>'+
      '<div style="display:flex;gap:10px;flex-wrap:wrap;padding:6px 0">'+
      field('p','strike','Strike L',0.01)+field('p','yieldPct','Efficiency %',1,100)+field('p','retention','Grain absorption (L/kg)')+field('p','dead','Dead space L')+
      '</div><strong>Collect from the mash</strong><div style="display:flex;gap:16px;flex-wrap:wrap;margin:8px 0">'+
      field('collection','0','First runnings (L)',0.01)+field('collection','1','Second runnings (L)',0.01)+'</div><div id="pgcollection"></div>'+
      '<details><summary>How the runnings are estimated</summary><p>Efficiency determines total extract. The ratio estimates how concentrated the first runnings are compared with the second. For 1.060 and 1.030 use 60 ÷ 30 = 2.</p>'+
      field('p','strengthRatio','First / second gravity points',1.001,100)+'</details>':
      '<div style="display:flex;gap:10px;flex-wrap:wrap;margin:8px 0"><label>Target gravity points <input id="pgpoints" type="number" step="any" min="1" max="500" style="width:76px"></label><label>Kettle <input id="pglabel" value="'+esc(k.label)+'"></label>'+
      field('k','rate','Boil-off L/h')+field('k','loss','Loss L')+field('k','dilution','Dilution L')+'</div>')+
      '<div id="pgresult" role="status" style="padding:8px 0"></div><details '+(blend?'open':'hidden')+'><summary>Blend instructions</summary><div style="overflow:auto" id="pgmix"></div></details>');
    if(blend){
      if(S.kv.equip.waterAdj===false)bar.insertAdjacentHTML('beforeend','<p>Water adjustments are off. Enable them in Settings to edit recipe salts and acids.</p>');
      const schedule=main.querySelector('.grid .palp');
      const instructions=bar.querySelector('#pgmix').closest('details');
      schedule.before(instructions);
      instructions.className='panel';
      instructions.style.padding='12px';
      bar.querySelector('[data-pg="p.retention"]').title='Litres of water held by each kilogram of grain.';
      profileControls(r);
    }
    else if(!overview){
      kettleControls(k);
      $('#pgpoints').oninput=e=>{
        if(!e.target.value)return;
        r.ogT=1+Number(e.target.value)/1000;
        main.querySelector('[data-r="ogT"]').value=+dV(r.ogT).toFixed(dDec());
        refresh();save();
      };
    }
    bar.querySelectorAll('[data-wort]').forEach(btn=>btn.onclick=()=>{
      if(btn.dataset.wort===d.view)return;
      selectView(r,btn.dataset.wort);save();conception();
    });
    bar.querySelectorAll('[data-pg]').forEach(el=>el.oninput=()=>{
      const [obj,key]=el.dataset.pg.split('.');
      (obj==='p'?p:obj==='k'?k:obj==='collection'?p.collection:p.kettles[+obj])[key]=el.value===''?'':+el.value;
      refresh();save();
    });
  }
  function kettleControls(k){
    const profiles=document.createElement('select');
    profiles.add(new Option('Load kettle settings',''));
    const options=new Map();
    for(const pair of PartiGyle.pairs(brList())){
      for(const saved of PartiGyle.model(pair).kettles)if(saved.label)options.set(saved.label,saved);
    }
    for(const rec of S.biblio){
      for(const saved of rec.recipe?.pgDesign?.plan.kettles||[])if(saved.label)options.set(saved.label,saved);
    }
    for(const label of options.keys())profiles.add(new Option(label,label));
    profiles.onchange=()=>{
      const saved=options.get(profiles.value);
      if(!saved)return;
      for(const key of ['label','rate','loss','dilution'])k[key]=saved[key];
      save();conception();
    };
    if(options.size)$('#pglabel').parentNode.after(profiles);
    $('#pglabel').oninput=e=>{k.label=e.target.value;save()};
  }
  function update(r){
    if(!r.pgDesign||!$('#pgresult'))return;
    const {pair,p,grist}=inputs(r),next=PartiGyle.draft(p,grist,lookup);
    if(r.pgDesign.view==='blend')$('#pgmix').innerHTML=PartiGyle.allocationHtml(p,grist,lookup);
    $('#brew').disabled=!!next.error;
    $('#calc').disabled=!next.a?.scale && !!next.error;
    if(r.pgDesign.view==='overview'){
      $('#pgresult').innerHTML=overviewHtml(r,pair,p,next);
      return;
    }
    const a=next.a;
    const pointsBox=$('#pgpoints');
    if(pointsBox && document.activeElement!==pointsBox)pointsBox.value=+((r.ogT-1)*1000).toFixed(3);
    const volumes=p.collection;
    if(r.pgDesign.view==='blend'){
      $('#pgcollection').textContent=volumes?'Total collection · '+(+volumes[0]+ +volumes[1]).toFixed(2)+' L':'';
      const result=$('#pgresult');
      result.textContent=(a?.supply?a.supply.toFixed(1)+' L-points available · ':'')+
        (next.error||'Blend ready · '+a.volume.toFixed(2)+' L pre-boil');
      const fit=fitVolumes(p,grist,a);
      if(fit && fit.some((v,i)=>Math.abs(v-p.kettles[i].litres)>0.001)){
        const button=document.createElement('button');
        button.textContent='Use all runnings · A '+fit[0].toFixed(2)+' L / B '+fit[1].toFixed(2)+' L into fermenters';
        button.onclick=()=>{
          r.pgDesign.plan.kettles.forEach((k,i)=>{k.litres=fit[i]});
          S.kv.equip.vol=fit[r.pgDesign.side];save();conception();
        };
        result.append(document.createElement('br'),button);
      }
    }else if(next.error){
      $('#pgresult').textContent=next.error;
    }else{
      const i=r.pgDesign.side,row=next.a.rows[i];
      $('#pgresult').textContent='Wort '+(i?'B':'A')+' · '+row.pre.toFixed(2)+' L pre-boil at '+row.preSG.toFixed(3)+
        ' · '+row.strong.toFixed(2)+' L first + '+row.weak.toFixed(2)+' L second runnings';
      const tab=main.querySelector('[data-wort="'+r.pgDesign.view+'"]');
      tab.textContent='Wort '+r.pgDesign.view+' · '+r.name;
    }
    for(const [key,val] of [['v0',p.strike],['rinc',a?.sparge],['tot',a?.water]]){
      const el=$('#w-'+key);if(el)el.textContent=Number.isFinite(+val)?vN(+val,2):'—';
    }
  }
  return {fitVolumes,proposal,prepare,selectView,mashProfile,loadMash,estimate,mount,update,start,swap,canonical,fromPair,inputs,scale,batches,brew};
})();
