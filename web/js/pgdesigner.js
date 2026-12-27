// The Designer edits the active wort in the native recipe. Only wort-specific
// fields move when switching tabs. Hot mash rests, grist and water stay put.
const PgDesigner = (() => {
  const clone=x=>JSON.parse(JSON.stringify(x));
  const keys=['name','style','ogT','ibuT','hops','yeasts','ings','conso','sucre','tcarbo','notes','sels'];
  const local=x=>x.cold || x.role==='boil';
  const portion=r=>clone({...Object.fromEntries(keys.map(k=>[k,r[k]])),mash:r.mash.filter(local)});
  const lookup=n=>find('malts',n);
  function swap(r){
    const d=r.pgDesign, old=portion(r);
    for(const k of keys)delete r[k];
    Object.assign(r,d.other,{mash:[...r.mash.filter(x=>!local(x)),...d.other.mash]});
    d.other=old;
    d.side=1-d.side;
  }
  function canonical(r){
    const a=clone(r);
    if(a.pgDesign.side)swap(a);
    return a;
  }
  function fromPair(pair,name){
    const plan=PartiGyle.model(pair);
    const recipes=pair.map(({recipe:r})=>{
      const x={...defaults().recipe,name:r.name,style:r.style||'',date:'',mash:clone(r.mash),
        ogT:r.ogT,ibuT:r.ibuT??0,sels:clone(r.sels||{}),water:clone(r.water||[])};
      for(const k of ['malts','hops','yeasts','ings','conso'])
        x[k]=(r[k]||[]).map(({p,g,...row})=>({...row,g:p??g??''}));
      coldFix(x);
      return x;
    });
    const [a,b]=recipes;
    a.pgDesign={name,side:0,other:portion(b),plan};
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
    if(!item){
      const e=S.kv.equip;
      d.plan.yieldPct=+e.eff||75;
      d.plan.retention=+e.abs||1;
      d.plan.dead=+e.w?.mort||0;
      for(const k of d.plan.kettles)k.rate=+e.evap||3;
      r.water=clone(old.water||[]);
      if(convert){
        for(const k of [...keys,'mash','malts'])if(old[k]!=null)r[k]=clone(old[k]);
        if(!r.malts.length)r.malts=[{n:malt?.name||'',g:1000}];
        d.plan.kettles[0].litres=+e.vol||20;
        d.name='Parti-gyle · '+r.name;
      }
    }
    S.kv.recipe=r;
    S.kv.equip.vol=d.plan.kettles[0].litres;
    ensureMash();
    if(!item && !convert)scale(r);
    save();
    show('conception');
  }
  function inputs(r){
    const a=canonical(r),d=a.pgDesign,p=d.plan;
    delete a.pgDesign;
    const b={...d.other,malts:[],water:[]};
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
    const share=row.extract/next.a.total;
    return {og:1+next.a.supply*share/row.final/1000,share,end:row.end};
  }
  function scale(r){
    const next=proposal(r);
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
    if(!confirm('Save the scaled recipe and create two planned batches? Stock and previous brews will stay unchanged.'))return;
    const previous=clone(r),library=S.biblio.slice(),pending=PEND;
    let created=[];
    busy=true;main.inert=true;
    try{
      scale(r);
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
    const p=d.plan,i=d.side,k=p.kettles[i];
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
    const field=(obj,key,label,min=0,max=5000)=>'<label>'+label+' <input style="width:82px" data-pg="'+obj+'.'+key+'" type="number" step="any" min="'+min+'" max="'+max+'" value="'+esc((obj==='p'?p:obj==='k'?k:p.kettles[+obj])[key])+'"></label>';
    bar.insertAdjacentHTML('beforeend','<div style="display:flex;gap:8px;flex-wrap:wrap;margin:10px 0">'+
      [0,1].map(j=>'<button data-wort="'+j+'" aria-pressed="'+(i===j)+'" style="'+(i===j?'background:#17604b;color:white':'')+'">Wort '+(j?'B':'A')+' · '+esc((j===i?r:d.other).name)+'</button>').join('')+
      '</div><div>Shared grain, water and mash rests · Separate hops, yeast, boil and fermentation for each wort</div>'+
      '<div style="display:flex;gap:10px;flex-wrap:wrap;margin:8px 0"><label>Kettle <input id="pglabel" value="'+esc(k.label)+'"></label>'+
      field('k','rate','Boil-off L/h')+field('k','loss','Loss L')+field('k','dilution','Dilution L')+'</div>'+
      '<details><summary>Shared extraction and water settings</summary><div style="display:flex;gap:10px;flex-wrap:wrap;padding:10px">'+
      field('p','strike','Strike L',0.01)+field('p','yieldPct','Efficiency %',1,100)+field('p','retention','Retention L/kg')+field('p','dead','Dead space L')+
      field('0','sourceSG','First SG',1,1.5)+field('1','sourceSG','Second SG',1,1.5)+'</div></details>'+
      '<div id="pgresult" role="status" style="padding:8px 0"></div><details><summary>Grain weights and blending instructions</summary><div style="overflow:auto" id="pgmix"></div></details>');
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
    bar.querySelectorAll('[data-wort]').forEach(btn=>btn.onclick=()=>{
      if(+btn.dataset.wort===i)return;
      swap(r);S.kv.equip.vol=p.kettles[d.side].litres;save();conception();
    });
    bar.querySelectorAll('[data-pg]').forEach(el=>el.oninput=()=>{
      const [obj,key]=el.dataset.pg.split('.');
      (obj==='p'?p:obj==='k'?k:p.kettles[+obj])[key]=el.value===''?'':+el.value;
      refresh();save();
    });
  }
  function update(r){
    if(!r.pgDesign||!$('#pgresult'))return;
    const {p,grist}=inputs(r),next=PartiGyle.draft(p,grist,lookup);
    $('#pgmix').innerHTML=PartiGyle.allocationHtml(p,grist,lookup);
    $('#brew').disabled=!!next.error;
    $('#pgresult').textContent=next.error||'After scaling · '+next.predicted.rows.map((v,i)=>
      (i?'B':'A')+' '+v.litres.toFixed(1)+' L at '+v.og.toFixed(3)).join('  /  ')+' · '+next.a.kg.toFixed(3)+' kg grain · '+next.plan.sparge+' L sparge';
    if(!next.error){
      const current=next.a.rows.map(row=>(1+next.a.supply*row.extract/next.a.total/row.final/1000).toFixed(3));
      $('#pgresult').textContent='Current grain · A '+current[0]+' / B '+current[1]+'   |   '+$('#pgresult').textContent;
    }
    for(const [key,val] of [['v0',p.strike],['rinc',next.plan?.sparge],['tot',+p.strike+next.plan?.sparge]]){
      const el=$('#w-'+key);if(el)el.textContent=next.error?'—':vN(+val,2);
    }
  }
  return {estimate,mount,update,start,swap,canonical,fromPair,inputs,scale,batches,brew};
})();
