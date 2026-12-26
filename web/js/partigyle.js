// Parti-gyle extension for OpenMaltForge 6.16.0. All measurements in L, SG and Celsius.
const PartiGyle = (() => {
  const copy = x => JSON.parse(JSON.stringify(x));
  const esc = x => String(x ?? '').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;');
  const numeric = v => v!=='' && v!=null && Number.isFinite(+v) ? +v : '';
  const restsOf = r => (r.mash||[]).filter(x=>!x.cold && !x.role);
  function defaults(pair) {
    const r=pair[0].recipe;
    return {
      schedule:'Shared mash', strike:'', sparge:'', used:numeric(r.real?.v_rinc), exchange:'',
      rests:restsOf(r).map(x=>[x.t,x.m,'','']),
      kettles:pair.map((b,i)=>({
        label:i?'Secondary kettle':'Primary kettle',rate:'',minutes:b.recipe.mash.find(x=>x.role==='boil')?.m??60,
        water:0,psi:'',initial:'',first:'',ph:''
      })), journal:''
    };
  }
  const isPair = r => !!r?.pgLink && r.bid===r.pgLink.self;
  // One grist supplies both worts. Its full potential cannot predict either OG.
  function plannedOG(recipe, batches) {
    const target = Number(recipe.ogT);
    if (!Number.isFinite(target) || target <= 1) return null;
    if (isPair(recipe)) return target;
    if (recipe.bid || !recipe.id) return null;
    return batches.some(b => b.rid === recipe.id && isPair(b.recipe)) ? target : null;
  }
  function pairs(list) {
    return list.filter(b=>isPair(b.recipe) && b.recipe.pgLink.side==='A')
      .map(a=>[a,list.find(b=>b.id===a.recipe.pgLink.other)])
      .filter(([a,b])=>b && isPair(b.recipe) && b.recipe.pgLink.other===a.id);
  }
  function model(pair) {
    const p=copy(isPair(pair[0].recipe) && pair[0].recipe.pgDay || defaults(pair));
    p.used=numeric(pair[0].recipe.real?.v_rinc);
    p.actual=numeric(pair[0].recipe.real?.v_emp);
    p.rests=restsOf(pair[0].recipe).map((step,i)=>[step.t,step.m,...(p.rests[i]?.slice(2)||['',''])]);
    p.kettles.forEach((k,i)=>{
      k.minutes=pair[i].recipe.mash.find(x=>x.role==='boil')?.m??k.minutes;
      const r=pair[i].recipe;
      k.real=copy(r.real || {});
      k.next=r.next || '';
      k.name=r.name;
      k.target=r.ogT || '';
    });
    return p;
  }
  const points=(v,d)=>+v>0 && +d>=1 ? +v*(+d-1)*1000 : null;
  function balance(p) {
    const [a,b]=p.kettles;
    const before=p.kettles.map(k=>points(k.initial,k.first));
    const after=p.kettles.map(k=>points(k.real.v_debeb,k.real.d_debeb));
    const sum=arr=>arr.includes(null)?null:arr[0]+arr[1];
    let blend=[];
    if(sum(before)!=null && p.exchange!=='' && +p.exchange>=0 && +p.exchange<=Math.min(a.initial,b.initial)){
      const change=+p.exchange*(a.first-b.first);
      blend=[+a.first-change/a.initial,+b.first+change/b.initial];
    }
    return {before:sum(before),after:sum(after),blend};
  }
  function efficiency(grist,lookup,total) {
    if(!grist.length || !(total>0))return null;
    let potential=0;
    for(const malt of grist){
      const grams=+(malt.p??malt.g);
      const pointsPerKg=+lookup(malt.n)?.potentiel;
      if(!(grams>0 && pointsPerKg>0))return null;
      potential+=grams*pointsPerKg/1000;
    }
    return total*100/potential;
  }
  function metrics(k) {
    const r=k.real, start=points(r.v_debeb,r.d_debeb), end=points(r.v_fineb,r.d_fineb);
    const volume=+r.v_debeb>0 && k.rate!=='' && k.minutes!=='' ? +r.v_debeb-k.rate*k.minutes/60 : null;
    return {volume:volume>0?volume:null, projected:volume>0 && start!=null && k.water!==''?1+start/1000/(volume+ +k.water):null,
      discrepancy:start>0 && end!=null ? (end/start-1)*100:null,
      abv:+r.d_ferm>1 && +r.d_df>0 && +r.d_df<=+r.d_ferm ? (r.d_ferm-r.d_df)*131.25:null};
  }
  function apply(pair,p) {
    // Keep a single copy of the mash plan. Native readings stay on their individual batches.
    const day=copy(p);
    pair.forEach((b,i)=>{
      const r=b.recipe, k=day.kettles[i];
      r.pgLink={self:b.id,side:i?'B':'A',other:pair[1-i].id};
      r.real=k.real;
      r.next=k.next;
      r.ogT=k.target;
      for(const field of ['real','next','target','name']) delete k[field];
    });
    const real=pair[0].recipe.real;
    for(const [key,value] of [['v_emp',p.actual],['v_rinc',p.used]]){
      if(value!=='') real[key]=String(value);
      else if(numeric(real[key])!=='') delete real[key];
    }
    if(p.used!=='' && p.actual!=='') real.v_tot=String(+p.used + +p.actual);
    else if(numeric(real.v_tot)!=='') delete real.v_tot;
    delete day.used;
    delete day.actual;
    pair[0].recipe.pgDay=day;
    const r=pair[0].recipe;
    const hot=restsOf(r);
    if(hot.length===p.rests.length) hot.forEach((x,i)=>{[x.t,x.m]=p.rests[i]});
    pair.forEach((b,i)=>{
      const boil=b.recipe.mash.find(x=>x.role==='boil');
      if(boil) boil.m=p.kettles[i].minutes;
    });
  }
  function repeat(pair,p,date,makeId,version) {
    // Build from planned ingredients only. Never copy stock movements or fermentation history.
    const out=pair.map(b=>{
      const id=makeId(), r=b.recipe;
      const recipe={id,bid:id,date,name:r.name,style:r.style||'',ogT:r.ogT,ibuT:r.ibuT,
        mash:copy(r.mash),water:copy(r.water||[]),sels:copy(r.sels||{}),stk:[],froid:1,real:{}};
      for(const key of ['malts','yeasts','hops','ings','conso']){
        recipe[key]=(r[key]||[]).filter(x=>!x.add).map(x=>{
          const row={n:x.n,g:'',p:x.p??x.g};
          if(key==='hops') Object.assign(row,{use:x.use,t:x.t});
          return row;
        });
      }
      return {id,rid:b.rid,ver:version(b.rid),vol:b.vol,name:r.name,style:recipe.style,date,statut:'plan',recipe};
    });
    const plan=copy(p);
    plan.actual=plan.used=plan.exchange=plan.journal='';
    plan.kettles.forEach(k=>{
      k.initial=k.first=k.ph=k.next='';
      k.real={};
    });
    apply(out,plan);
    return out;
  }
  const fmt=(n,d=1)=>n==null || !Number.isFinite(n)?'—':n.toFixed(d);
  const fields=(prefix,rows)=>rows.map(([key,label,min,max])=>
    '<label>'+label+'<input data-path="'+prefix+key+'" '+(min==null?'type="text"':'type="number" step="any" min="'+min+'" max="'+max+'"')+'></label>').join('');
  function render(pair,p,preview){
    const malt=pair[0].recipe.malts || [];
    const grain=malt.reduce((s,x)=>s+Number(x.p??x.g),0)/1000;
    const grid=(path,rows)=>'<div class="grid">'+fields(path,rows)+'</div>';
    const area=(path,label)=>'<label>'+label+'<textarea rows="4" data-path="'+path+'"></textarea></label>';
    const tabs=pair.map((b,i)=>{
      const k=p.kettles[i], path='kettles.'+i+'.',r=b.recipe;
      const hops=(r.hops||[]).map(h=>esc(h.p??h.g)+' g '+esc(h.n)+' · '+(h.use==='Dry hop'?'planned dry hop':esc(h.t)+' min')).join('<br>');
      return '<section><small>WORT '+(i?'B · SECOND RUNNINGS':'A · FIRST RUNNINGS')+'</small><h2>'+esc(k.name)+'</h2>'+
        '<p>'+esc((r.yeasts||[]).map(y=>y.n).join(', '))+' · '+esc(b.vol)+' L nominal</p>'+
        grid(path,[['label','Equipment profile'],['rate','Boil-off L/h',0,100],['minutes','Boil min',1,600],['water','Dilution L',0,500],['psi','Pressure PSI',0,100],['ph','Pre-boil pH',0,14]])+
        '<h3>Wort readings</h3>'+grid(path,[['initial','Before blend L',0,5000],['first','Before blend SG',0.9,1.5],['target','Target OG',1,1.5]])+
        grid(path+'real.',[['v_debeb','Pre-boil L',0,5000],['d_debeb','Pre-boil SG',0.9,1.5],['v_fineb','Post-boil L',0,5000],['d_fineb','Post-boil SG',0.9,1.5],['v_ferm','Fermenter L',0,5000],['d_ferm','Actual OG',0.9,1.5],['d_df','Final gravity',0.9,1.5]])+
        '<output id="out'+i+'"></output><h3>Hop plan</h3><p>'+hops+'</p>'+
        '<details><summary>Fermentation log</summary>'+ (r.mes||[]).map(m=>'<p>'+esc([m.d,m.g,m.t,m.n].filter(Boolean).join(' · '))+'</p>').join('')+
        '<p>Use the batch sheet to log dated gravity, temperature and additions.</p></details>'+
        area(path+'next','Learnings for next brew')+
        (preview?'':'<button type="button" data-open="'+i+'">Open batch sheet →</button>')+'</section>';
    }).join('');
    return '<form><header><div><small>OPENMALTFORGE / '+esc(pair[0].recipe.date)+'</small><h1>Parti-gyle</h1></div><button type="button" id="close">'+(preview?'Reset view':'Close')+'</button></header>'+
      (preview?'<p class="warn">Offline preview · edits only affect this page. Export a copy before closing.</p>':'')+
      '<section><small>SHARED MASH</small><h2>'+fmt(grain,2)+' kg grist</h2><p>'+malt.map(x=>esc(x.n)+' '+esc((x.p??x.g)/1000)+' kg').join(' · ')+'</p>'+
      grid('',[['schedule','Schedule name'],['strike','Planned strike L',0,5000],['actual','Actual strike L',0,5000],['sparge','Prepared sparge L',0,5000],['used','Sparge used L',0,5000],['exchange','Exchange each way L',0,5000]])+
      '<output id="shared"></output><h3>Rest targets & trial HLT settings</h3>'+
      p.rests.map((row,i)=>grid('rests.'+i+'.',[['0','Rest '+(i+1)+' °C',0,100],['1','Time min',0,600],['2','Ramp °C',0,100],['3','Hold °C',0,100]])).join('')+
      '<details><summary>Measurements & brewday history</summary><p>'+esc((pair[0].recipe.prel||[]).map(x=>x.g).join(' → '))+'</p>'+
      Object.values(pair[0].recipe.jnotes||{}).map(v=>'<p>'+esc(v)+'</p>').join('')+'</details>'+area('journal','Shared brewday journal')+'</section>'+
      '<div class="pair">'+tabs+'</div><footer><span id="status" role="status"></span><button type="button" id="export">Export JSON</button>'+
      (preview?'':'<button type="button" id="repeat">Plan another brew</button><button class="primary">Save both batches</button>')+'</footer></form>';
  }
  function open(pair,preview=false){
    if(!preview && (uPlato() || uGal()))return alert('Use litres and SG for the parti-gyle view.');
    const p=model(pair), root=document.createElement('dialog');
    root.style='width:min(1120px,96vw);max-width:96vw;height:92dvh;max-height:92dvh;padding:0;border:0;border-radius:16px;background:#f3f2ec;color:#193e37;overflow:auto';
    document.body.append(root);
    const host=document.createElement('div');
    root.append(host);
    const ui=host.attachShadow({mode:'open'});
    ui.innerHTML='<style>'+css+'</style>'+render(pair,p,preview);
    const q=s=>ui.querySelector(s), status=q('#status');
    let dirty=false,busy=false;
    const locked=pair.some(b=>b.clos);
    const sources=preview?[]:pairs(brList()).filter(row=>row[0].id!==pair[0].id);
    const update=()=>{
      const g=pair[0].recipe.malts.reduce((s,x)=>s+Number(x.p??x.g),0)/1000;
      const b=balance(p);
      const efficiencyPct=preview?null:efficiency(pair[0].recipe.malts,n=>find('malts',n),b.before);
      const estimate=efficiencyPct==null?'':' · Combined mash estimate '+fmt(efficiencyPct)+'% from planned grist';
      const mix=p.exchange===''?'':b.blend.length?' · Model A '+fmt(b.blend[0],3)+' / B '+fmt(b.blend[1],3):' · Check exchange volume and readings';
      q('#shared').textContent=fmt((p.actual || p.strike || NaN)/g,2)+' L/kg · '+fmt(b.before,0)+' → '+fmt(b.after,0)+' L-points before / after blending'+estimate+mix;
      p.kettles.forEach((k,i)=>{
        const m=metrics(k), el=q('#out'+i);
        el.className=Math.abs(m.discrepancy)>5?'warn':'';
        const delta=+k.target>1 && +k.real.d_ferm>0 ? Math.round((k.real.d_ferm-k.target)*1000) : null;
        const diff=delta==null?'':' ('+(delta>0?'+':'')+delta+' points)';
        el.textContent='Planned OG '+fmt(+k.target||null,3)+' · Actual OG '+fmt(+k.real.d_ferm||null,3)+diff+
          ' · Projection from pre-boil readings '+fmt(m.projected,3)+' at '+fmt(m.volume==null?null:m.volume + +k.water)+' L after dilution · ABV '+(m.abv==null?'pending':fmt(m.abv,2)+'%')+(m.discrepancy==null?'':' · Extract change '+fmt(m.discrepancy)+'%'+(el.className?' — check mixing, temperature and volume':''));
      });
    };
    ui.querySelectorAll('[data-path]').forEach(el=>{
      const path=el.dataset.path.split('.'),key=path.pop(), obj=path.reduce((z,k)=>z[k],p);
      el.value=obj[key]??'';
      el.disabled=!!locked;
      el.oninput=()=>{
        obj[key]=el.type==='number' && el.value!==''?el.valueAsNumber:el.value;
        dirty=true;status.textContent='Unsaved changes';update();
      };
    });
    if(!locked && sources.length){
      const toolbar=document.createElement('div');
      toolbar.className='grid';
      for(const [i,title] of ['Reuse mash schedule','Reuse equipment A','Reuse equipment B'].entries()){
        const label=document.createElement('label');
        label.textContent=title;
        const select=document.createElement('select');
        select.add(new Option('Choose a saved profile',''));
        const options=[];
        sources.forEach(row=>{
          const day=model(row);
          if(!i && day.rests.length!==p.rests.length)return;
          const items=i?day.kettles:[day];
          items.forEach(item=>{
            select.add(new Option((i?item.label:item.schedule)+' · '+row[0].recipe.date,options.length));
            options.push(item);
          });
        });
        select.onchange=()=>{
          if(select.value==='')return;
          const src=options[select.value];
          const target=i?p.kettles[i-1]:p;
          const keys=i?['label','rate','minutes']:['schedule','rests','strike','sparge'];
          for(const k of keys)target[k]=copy(src[k]);
          ui.querySelectorAll('[data-path]').forEach(el=>{
            const path=el.dataset.path.split('.');
            if(!i && path[0]==='rests')el.value=p.rests[path[1]][path[2]];
            else if(i && path[0]==='kettles' && +path[1]===i-1 && keys.includes(path[2]))el.value=target[path[2]];
            else if(!i && keys.includes(path[0]))el.value=target[path[0]];
          });
          dirty=true;status.textContent='Unsaved changes';select.value='';update();
        };
        label.append(select);toolbar.append(label);
      }
      q('header').after(toolbar);
    }
    update();
    const leave=()=>!busy && (!dirty || confirm('Discard unsaved changes?'));
    const dismiss=follow=>{
      if(!preview)brewNavigation.closed(follow);
      root.close();
    };
    root.oncancel=e=>{e.preventDefault();if(leave())dismiss(false)};
    root.onclose=()=>root.remove();
    q('#close').onclick=()=>{if(leave()){dismiss(false);if(preview)open(pair,true)}};
    q('#export').onclick=()=>{
      const a=document.createElement('a');
      a.href=URL.createObjectURL(new Blob([JSON.stringify({pair,plan:p},null,2)],{type:'application/json'}));
      a.download='parti-gyle-'+pair[0].recipe.date+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000);
    };
    q('form').onsubmit=e=>e.preventDefault();
    root.showModal();
    if(preview)return;
    brewNavigation.opened({kind:'pair',ids:pair.map(b=>b.id)},()=>root.close(),leave);
    ui.querySelectorAll('[data-open]').forEach(btn=>btn.onclick=()=>{if(leave()){dismiss(true);brOpen(pair[+btn.dataset.open])}});
    if(!isPair(pair[0].recipe))q('#repeat').disabled=true;
    if(locked){status.textContent='Closed batch · read only';q('.primary').disabled=true}
    async function commit(again){
      if(busy || (!again && locked) || !q('form').reportValidity())return;
      if(p.exchange!=='' && !balance(p).blend.length){status.textContent='Check exchange and initial volumes';return}
      if(p.rests.some(row=>row.slice(0,2).includes('')) || p.kettles.some(k=>k.minutes==='')){status.textContent='Enter all rest and boil times';return}
      if(!READY || !DB){status.textContent='Database unavailable';return}
      if(again && dirty){status.textContent='Save edits before repeating this brew.';return}
      if(again && !confirm('Create two planned batches for today? The current settings will be reused. No stock will be deducted.'))return;
      busy=true;host.inert=true;status.textContent='Saving…';
      const wasPending=PEND;
      const snapshot=copy(pair.map(b=>b.recipe));
      let created=[];
      try{
        if(again){
          created=repeat(pair,p,brToday(),brId,brVerNext);
          brList().push(...created);
        }else apply(pair,p);
        PEND=true;
        if(await persist()!=='ok')throw Error('Save failed. Check the connection and reload before retrying.');
        dirty=false;
      }catch(err){
        for(const b of created){const i=brList().indexOf(b);if(i>=0)brList().splice(i,1)}
        pair.forEach((b,i)=>{const r=b.recipe;for(const k of Object.keys(r))delete r[k];Object.assign(r,snapshot[i])});
        PEND=wasPending;
        status.textContent=err.message;
        return;
      }finally{busy=false;host.inert=false}
      dismiss(false);
      if(BRSW)brFiche();else brassinsScreen();
      notify('pg','Parti-gyle · '+(again?'Two planned batches created':'Both batches saved'),'ok');

    }
    q('form').onsubmit=e=>{e.preventDefault();commit(false)};
    q('#repeat').onclick=()=>commit(true);
  }
  function choose(){
    const list=brList().filter(b=>!isPair(b.recipe) && !b.clos).reverse();
    if(list.length<2)return alert('Create two open batches first.');
    const dialog=document.createElement('dialog');
    const choices=list.map((b,i)=>'<option value="'+i+'">'+esc(b.recipe.date)+' · '+esc(b.recipe.name)+'</option>').join('');
    dialog.style='width:min(500px,90vw);border:0;border-radius:12px;padding:20px';
    dialog.innerHTML='<h2>Link two batches</h2><p>Choose the batch holding the full grist as A. B should contain no grain. Existing stock transactions will stay unchanged.</p>'+
      ['A · Shared mash','B · Second wort'].map(t=>'<label style="display:block;margin:15px 0">'+t+'<select style="display:block;width:100%">'+choices+'</select></label>').join('')+
      '<button type="button">Cancel</button> <button type="button">Review pair</button>';
    const [a,b]=dialog.querySelectorAll('select');
    b.selectedIndex=1;
    const [cancel,review]=dialog.querySelectorAll('button');
    const dismiss=follow=>{brewNavigation.closed(follow);dialog.close()};
    cancel.onclick=()=>dismiss(false);
    dialog.oncancel=e=>{e.preventDefault();dismiss(false)};
    review.onclick=()=>{
      const pair=[list[a.value],list[b.value]];
      if(a.value===b.value || !pair[0].recipe.malts.length || pair[1].recipe.malts.length)
        return alert('Select distinct batches with all grain on A and none on B.');
      dismiss(true); open(pair);
    };
    dialog.onclose=()=>dialog.remove();
    document.body.append(dialog);dialog.showModal();
    brewNavigation.opened({kind:'picker'},()=>dialog.close());
  }
  function mount(el,b){
    if(!b){
      const link=document.createElement('button');
      link.textContent='+ Parti-gyle';
      link.style='margin:10px 12px;padding:8px 14px;cursor:pointer';
      link.onclick=()=>choose();
      el.prepend(link);
    }
    for(const pair of pairs(brList())){
      if(b && !pair.includes(b))continue;
      const button=document.createElement('a');
      button.href=brewNavigation.recordPath('partigyle',pair[0].id);
      button.style='display:inline-block;text-decoration:none;background:#164f42;color:white;padding:10px 16px;margin:6px 12px;border-radius:9px;font-weight:bold;cursor:pointer';
      button.textContent='Parti-gyle  ·  '+pair[0].recipe.date+'  /  '+brNo(pair[0]).code+' + '+brNo(pair[1]).code;
      button.onclick=e=>{if(brewNavigation.plain(e))open(pair)};
      el.prepend(button);
    }
  }
  const css=`
  *{box-sizing:border-box} form{font:15px/1.5 system-ui,sans-serif;color:#173b34;padding:0 20px}
  header,footer{display:flex;align-items:center;gap:12px;flex-wrap:wrap;background:#f3f2ec;padding:16px 0}
  header{justify-content:space-between}footer{position:sticky;bottom:0;border-top:1px solid #c9d4c9;justify-content:flex-end}
  #status{margin-right:auto} h1,h2,h3,p{margin:0 0 8px}h1{font:700 36px Georgia;margin:0}h2{font-size:21px}h3{font-size:16px;margin-top:16px}
  small{font-weight:750;letter-spacing:1.6px;color:#946119} section{background:white;border:1px solid #d5ded6;border-radius:14px;padding:18px;margin-bottom:14px;min-width:0}
  .pair{display:grid;grid-template-columns:1fr 1fr;gap:14px}.pair section{border-top:5px solid #c78127}.pair section+section{border-color:#248071}
  .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(125px,1fr));gap:10px}
  input,textarea,button,select{display:block;width:100%;font:inherit;font-size:15px;color:inherit;border:1px solid #c9d4ce;background:#fafbf8;padding:8px;border-radius:7px}
  label{display:block;font-size:13px;font-weight:550;margin:5px 0}textarea{resize:vertical;font-weight:400}
  button,summary{cursor:pointer;font-weight:650}button{width:auto}button:hover{border-color:#248071}.primary{background:#164f42;color:white}
  output,.warn{display:block;background:#e6f4ee;padding:12px;border-radius:8px;margin:12px 0}.warn{background:#fff1d9;color:#80470c}
  details{padding:10px 0}details p{margin-top:8px} @media(max-width:760px){.pair{grid-template-columns:1fr}form{padding:0 10px}footer{position:static}section{padding:12px}}
  `;
  return {mount,open,choose,isPair,plannedOG,pairs,model,apply,repeat,balance,metrics,efficiency,render};
})();
