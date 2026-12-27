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
    if(recipe.pgComponent)return target;
    return batches.some(b => b.rid === recipe.id && isPair(b.recipe)) ? target : null;
  }
  function pairs(list) {
    return list.filter(b=>isPair(b.recipe) && b.recipe.pgLink.side==='A')
      .map(a=>[a,list.find(b=>b.id===a.recipe.pgLink.other)])
      .filter(([a,b])=>b && isPair(b.recipe) && b.recipe.pgLink.other===a.id);
  }
  function model(pair) {
    const p=copy(isPair(pair[0].recipe) && pair[0].recipe.pgDay || defaults(pair));
    p.yieldPct ??= typeof S !== 'undefined' ? (+S.kv.equip.eff || 75) : 75;
    p.retention ??= 1;
    p.dead ??= 0;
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
      k.litres ??= pair[i].vol || '';
      k.dilution ??= k.water;
      k.loss ??= 0;
      k.sourceSG ??= k.first;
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
  // The ordinary equipment calculator assumes a single kettle. For a linked
  // batch, read both targets from this pair, never from a previous brew.
  function batchPlan(recipe, batches) {
    if (!isPair(recipe)) return null;
    const pair = pairs(batches).find(row => row.some(b => b.id === recipe.bid));
    if (!pair) return null;
    const p = model(pair);
    const i = pair[0].id === recipe.bid ? 0 : 1;
    const plan = allocate(p, [], () => null);
    if (plan.error) return null;
    return {...plan.rows[i], litres:+p.kettles[i].litres,
      strike:i ? 0 : numeric(p.strike), sparge:i ? 0 : numeric(p.sparge),
      first:i ? null : numeric(p.kettles[0].sourceSG)};

  }

  // Compare volumes at one temperature. Transfer loss is wort at final OG.
  function allocate(p, grist, lookup) {
    const valid = (x, min = 0) => numeric(x) !== '' && +x >= min;
    const rows = [];
    for (const k of p.kettles) {
      if (!valid(k.target, 1.001) || !valid(k.litres, 0.01) ||
          ![k.loss, k.dilution, k.rate, k.minutes].every(x => valid(x)))
        return {error:'Enter both target gravities, volumes, losses, dilutions and boil settings.'};
      const final = +k.litres + +k.loss;
      const end = final - k.dilution;
      if (end <= 0) return {error:'Dilution must be smaller than the final wort volume.'};
      const evaporation = k.rate * k.minutes / 60;
      const pre = end + evaporation;
      const extract = points(final, k.target);
      const measuredPre = +k.real.v_debeb;
      const measuredEnd = measuredPre - evaporation;
      const neededAtReading = measuredEnd > 0
        ? 1 + (k.target - 1) * (measuredEnd + +k.dilution) / measuredPre : null;
      rows.push({final, end, pre, extract, neededAtReading,
        preSG:1 + extract / (1000 * pre), endSG:1 + extract / (1000 * end)});
    }
    const total = rows[0].extract + rows[1].extract;
    const volume = rows[0].pre + rows[1].pre;
    const result = {rows,total,volume};
    const requiredEfficiency = efficiency(grist,lookup,total);
    if (requiredEfficiency && valid(p.yieldPct,0.01) && p.yieldPct <= 100) {
      const factor = requiredEfficiency / p.yieldPct;
      result.supply = total / factor;
      result.grams = grist.map(m => Math.round((m.p ?? m.g) * factor));
      result.kg = result.grams.reduce((sum,g)=>sum+g,0)/1000;
      if ([p.retention,p.dead,p.strike].every(x=>valid(x))) {
        result.water = volume + result.kg * p.retention + +p.dead;
        result.sparge = result.water - p.strike;
      }
    }
    const [strong,weak] = p.kettles.map(k=>+k.sourceSG);
    if (!(strong > weak && weak >= 1)) {
      result.issue='Enter two expected runnings gravities with first runnings stronger than second.';
      return result;
    }
    for (const [i,row] of rows.entries()) {
      if (row.preSG > strong + 1e-9 || row.preSG < weak - 1e-9) {
        result.issue='Wort '+(i?'B':'A')+' needs a gravity outside the two runnings. Change collection, boil time or dilution.';
        return result;
      }
      row.strong = Math.min(row.pre,Math.max(0,row.pre*(row.preSG-weak)/(strong-weak)));
      row.weak = row.pre-row.strong;
    }
    result.collect = [rows[0].strong+rows[1].strong, rows[0].weak+rows[1].weak];
    if (p.kettles.every(k=>valid(k.initial,0.001))) {
      result.remaining = result.collect.map((litres,i)=>p.kettles[i].initial-litres);
      // Replace missing weak wort with an equal volume of strong wort plus
      // water at the same extract concentration. Preserve A wherever possible.
      const missing = -result.remaining[1];
      const fraction = (weak-1)/(strong-1);
      if (missing > 0.005 && result.remaining[0] >= missing*fraction) {
        const takeB = Math.min(rows[1].weak,missing);
        result.topUp = [missing-takeB,takeB].map((v,i)=>({
          strong:rows[i].strong+v*fraction, weak:rows[i].weak-v, water:v*(1-fraction)
        }));
      }
    }
    return result;
  }

  function allocationHtml(p, grist, lookup) {
    const a=allocate(p,grist,lookup);
    const warning = msg => '<p class="warn">'+msg+'</p>';
    if (a.error) return warning(a.error);
    const row=(label,fn)=>'<tr><th>'+label+'</th>'+a.rows.map((r,i)=>'<td>'+fn(r,i)+'</td>').join('')+'</tr>';
    const f=(v,d=2)=>fmt(v,d);
    let html='<table><thead><tr><th>Plan</th><th>Wort A</th><th>Wort B</th></tr></thead><tbody>'+
      row('Extract · L-points',r=>f(r.extract,0)+' ('+f(100*r.extract/a.total,1)+'%)')+
      row('Collect after blending',r=>f(r.pre)+' L')+
      row('Required pre-boil SG',r=>'<b>'+f(r.preSG,3)+'</b>')+
      row('Before dilution',r=>f(r.end)+' L · '+f(r.endSG,3))+
      row('After dilution', (r,i)=>f(r.final)+' L · '+f(+p.kettles[i].target,3));
    if (!a.issue) html+=row('From first runnings',r=>f(r.strong)+' L')+
      row('From second runnings',r=>f(r.weak)+' L');
    html+='</tbody></table>';
    if (a.issue) html+=warning(a.issue);
    else {
      html+='<p><b>Collect separately</b> · '+f(a.collect[0])+' L first and '+f(a.collect[1])+
        ' L second. Split each collection between kettles as shown above.</p>';
      if (a.remaining) {
        const delta=a.remaining.map((v,i)=>(i?'Second':'First')+' '+f(Math.abs(v))+' L '+(v < -0.005?'short':'left'));
        const msg='Against recorded volumes at the assumed gravities · '+delta.join(' · ');
        html+=a.remaining.some(v=>v < -0.005)?warning(msg+'. The recorded volumes cannot supply this exact split.'):'<p>'+msg+'</p>';
        if (a.topUp) html+='<h3>Alternative with available runnings</h3>'+
          a.topUp.map((r,i)=>'<p>'+ (i?'B':'A')+' · '+f(r.strong)+' L first + '+f(r.weak)+' L second + '+
            f(r.water)+' L water before boiling</p>').join('')+
          '<p>This replaces missing second runnings. Keep planned post-boil dilution separate.</p>';
      }
    }
    if (a.grams) {
      html+='<h3>'+f(a.kg,3)+' kg suggested grist at '+f(+p.yieldPct,1)+'% efficiency</h3><p>'+
        a.grams.map((g,i)=>esc(grist[i].n)+' '+g+' g').join(' · ')+'</p>'+
        '<p>Both targets require '+f(a.total,0)+' L-points. Current grist predicts '+f(a.supply,0)+' L-points.</p>';
      if (a.sparge<0) html+=warning('Strike water exceeds calculated mash and sparge water.');
      else if (a.sparge!=null) html+='<p>Water for scaled grist · '+f(+p.strike)+' L strike + '+f(a.sparge)+
        ' L sparge = '+f(a.water)+' L. Add '+f(p.kettles.reduce((v,k)=>v+Number(k.dilution),0))+' L dilution separately.</p>';
    } else html+=warning('Grain scaling needs an efficiency and catalog potential for every grain.');
    if (a.rows.some(r=>r.neededAtReading)) {
      html+='<details><summary>Compare with recorded pre-boil volumes</summary>'+
        a.rows.map((r,i)=>r.neededAtReading?'<p>'+(i?'B':'A')+' · '+f(+p.kettles[i].real.v_debeb)+
          ' L needed '+f(r.neededAtReading,3)+' SG for the target. Measured '+f(+p.kettles[i].real.d_debeb||null,3)+'.</p>':'').join('')+
        '<p>Uses recorded volume with planned boil-off and dilution. Transfer losses at the same gravity do not change SG.</p></details>';
    }
    return html;
  }

  // Preserve the calculated mixing instructions on a new brew. They are a
  // plan, not measured runnings. Never use target OG to predict a saved brew.
  function plannedSplit(a) {
    return a.rows.map(r => ({strong:r.strong, weak:r.weak}));
  }

  function distribution(p) {
    const [a,b]=p.kettles;
    const valid=arr=>arr.every(v=>Number.isFinite(v) && v>0);
    const fromMix=(mix,source)=>{
      const volumes=mix.map(m=>m.strong+m.weak);
      const weights=mix.map(m=>m.strong*(a.sourceSG-1)+m.weak*(b.sourceSG-1));
      return valid(volumes) && valid(weights) ? {volumes,weights,source} : null;
    };
    if (p.exchange!=='' && +p.exchange>=0 && +p.exchange<=Math.min(a.initial,b.initial)) {
      const x=+p.exchange;
      return fromMix([{strong:a.initial-x,weak:x},{strong:x,weak:b.initial-x}],'Entered exchange');
    }
    if (p.split) return fromMix(p.split,'Saved runnings split');
    const volumes=p.kettles.map(k=>+k.real.v_debeb);
    const weights=p.kettles.map((k,i)=>points(volumes[i],k.real.d_debeb));
    if(valid(weights)) return {volumes,weights,source:'Estimated split from recorded pre-boil samples'};
    return null;
  }

  function forecast(p,grist,lookup) {
    const split=distribution(p);
    if (!split || !grist.length || !(p.yieldPct>0 && p.yieldPct<=100)) return null;
    if ([p.strike,p.sparge,p.retention,p.dead].some(x=>numeric(x)==='' || +x<0))return null;
    let mass=0, potential=0;
    for(const malt of grist) {
      const kg=+(malt.p??malt.g)/1000, yieldPerKg=+lookup(malt.n)?.potentiel;
      if (!(kg>0 && yieldPerKg>0))return null;
      mass+=kg;
      potential+=kg*yieldPerKg;
    }
    const extract=potential*p.yieldPct/100;
    const collection=+p.strike + +p.sparge - mass*p.retention - p.dead;
    if(!(collection>0))return null;
    const sum=([x,y])=>x+y;
    const rows=p.kettles.map((k,i)=>{
      const pre=collection*split.volumes[i]/sum(split.volumes);
      const share=extract*split.weights[i]/sum(split.weights);
      const end=pre-k.rate*k.minutes/60;
      const final=end + +k.dilution;
      if ([k.rate,k.minutes,k.dilution,k.loss].some(x=>numeric(x)==='' || +x<0) || end<=0 || final<=k.loss)return null;
      return {pre,preSG:1+share/pre/1000,litres:final-k.loss,extract:share,og:1+share/final/1000};
    });
    return rows.every(Boolean) ? {rows,mass,extract,collection,source:split.source} : null;
  }

  function forecastFor(recipe,batches,lookup) {
    if(!isPair(recipe))return null;
    const pair=pairs(batches).find(row=>row.some(b=>b.id===recipe.bid));
    if(!pair)return null;
    const forecasted=forecast(model(pair),pair[0].recipe.malts,lookup);
    return forecasted?.rows[pair[0].id===recipe.bid?0:1].og ?? null;
  }

  // Build a detached plan for review on every input change. No IDs are
  // assigned and no inventory, batches or measurements are changed here.
  function draft(p,grist,lookup) {
    const a=allocate(p,grist,lookup);
    if (a.error || !a.grams || a.grams.some(g=>g<=0) || !(a.sparge>=0) || a.issue)
      return {error:a.error || a.issue || 'Check grist potentials, efficiency, strike water and losses.'};
    const plan=copy(p);
    plan.sparge=+a.sparge.toFixed(2);
    plan.split=plannedSplit(a);
    plan.exchange='';
    plan.kettles.forEach(k=>{k.water=k.dilution});
    const scaled=grist.map((m,i)=>({n:m.n,p:a.grams[i]}));
    const predicted=forecast(plan,scaled,lookup);
    if(!predicted)return {error:'Check the planned volumes and boil settings.'};
    return {a,plan,predicted};
  }

  function summary(p,grist,lookup,proposal) {
    const current=forecast(p,grist,lookup);
    const line=(label,fn)=>'<tr><th>'+label+'</th>'+p.kettles.map((k,i)=>'<td>'+fn(k,i)+'</td>').join('')+'</tr>';
    const sg=v=>fmt(+v||null,3);
    const table='<table><thead><tr><th>Original gravity</th><th>Wort A</th><th>Wort B</th></tr></thead><tbody>'+
      line('Target',k=>sg(k.target))+
      line('Predicted · current grist',(_,i)=>sg(current?.rows[i].og))+
      line('Actual · recorded',k=>sg(k.real.d_ferm))+
      line('Predicted · next brew',(_,i)=>'<b>'+sg(proposal.predicted?.rows[i].og)+'</b>')+'</tbody></table>';
    const note=current?current.source+' · '+fmt(current.mass,3)+' kg at '+fmt(+p.yieldPct,1)+'%. Final OG readings are excluded.':'Current prediction needs a saved split, an exchange or both pre-boil samples.';
    if(proposal.error)return table+'<p>'+note+'</p><p class="warn">'+esc(proposal.error)+'</p>';
    const {a,plan}=proposal;
    return table+'<p>'+note+'</p><output><b>Next brew · '+fmt(a.kg,3)+' kg grain</b><br>'+
      fmt(+plan.strike,2)+' L strike + '+fmt(plan.sparge,2)+' L sparge · Collect '+fmt(a.collect[0],2)+' L first and '+
      fmt(a.collect[1],2)+' L second.<br>'+plan.kettles.map((k,i)=>(i?'B':'A')+' · '+fmt(+k.litres,1)+' L at '+sg(k.target)).join(' &nbsp; / &nbsp; ')+'</output>';
  }

  function createPlan(pair,p,lookup,date,makeId,version) {
    const {a,plan,error}=draft(p,pair[0].recipe.malts,lookup);
    if(error)throw Error(error);
    const out=repeat(pair,plan,date,makeId,version);
    out.forEach((b,i)=>{b.vol=+p.kettles[i].litres});
    const r=out[0].recipe;
    if(r.malts.length!==a.grams.length)throw Error('Use planned grain entries only. Extra brewday grains are present.');
    r.malts.forEach((m,i)=>{m.p=a.grams[i]});
    const percent=r.water.reduce((s,w)=>s+(+w.p||0),0);
    if(percent>0)r.water.forEach(w=>{w.l=+(a.water*(+w.p||0)/percent).toFixed(2)});
    return out;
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
        grid(path,[['label','Equipment profile'],['water','Brewday dilution L',0,500],['psi','Pressure PSI',0,100],['ph','Pre-boil pH',0,14]])+
        '<h3>Wort readings</h3>'+grid(path,[['initial','Before blend L',0,5000],['first','Before blend SG',0.9,1.5]])+
        grid(path+'real.',[['v_debeb','Pre-boil L',0,5000],['d_debeb','Pre-boil SG',0.9,1.5],['v_fineb','Post-boil L',0,5000],['d_fineb','Post-boil SG',0.9,1.5],['v_ferm','Fermenter L',0,5000],['d_ferm','Actual OG',0.9,1.5],['d_df','Final gravity',0.9,1.5]])+
        '<output id="out'+i+'"></output><h3>Hop plan</h3><p>'+hops+'</p>'+
        '<details><summary>Fermentation log</summary>'+ (r.mes||[]).map(m=>'<p>'+esc([m.d,m.g,m.t,m.n].filter(Boolean).join(' · '))+'</p>').join('')+
        '<p>Use the batch sheet to log dated gravity, temperature and additions.</p></details>'+
        area(path+'next','Learnings for next brew')+
        (preview?'':'<button type="button" data-open="'+i+'">Open batch sheet →</button>')+'</section>';
    }).join('');
    return '<form><header><div><small>OPENMALTFORGE / '+esc(pair[0].recipe.date)+'</small><h1>Parti-gyle</h1></div><button type="button" id="close">'+(preview?'Reset view':'Close')+'</button></header>'+
      (preview?'<p class="warn">Offline preview · edits only affect this page. Export a copy before closing.</p>':'')+
      '<section id="planning"><small>AUTOMATIC PLAN</small><h2>Next brew</h2>'+
      '<div id="prediction" aria-live="polite"></div>'+
      (preview?'':'<button type="button" class="primary" id="scale">Create next brew</button>')+
      '<p>Both batches inherit the mash, equipment, hops and yeasts. Measurements start blank. The original brew and stock stay unchanged.</p>'+
      '<details><summary>Adjust targets and assumptions</summary>'+
      '<p>Set the volume reaching each fermenter. Loss is wort left behind after dilution. Use volumes at one temperature.</p>'+
      '<div class="pair">'+p.kettles.map((k,i)=>'<div><h3>'+ (i?'B · Secondary':'A · Primary')+'</h3>'+
        grid('kettles.'+i+'.', [['litres','Fermenter L',0.01,5000],['target','Target OG',1.001,1.5],
          ['loss','Transfer loss L',0,500],['dilution','Planned dilution L',0,500],
          ['rate','Boil-off L/h',0,100],['minutes','Boil min',1,600]])+'</div>').join('')+'</div>'+
      '<h3>Shared assumptions</h3><p>Expected runnings SG starts from the original readings when available. Change it for the next mash.</p>'+
      grid('',[['kettles.0.sourceSG','First runnings SG',1,1.5],['kettles.1.sourceSG','Second runnings SG',1,1.5],
        ['yieldPct','Mash efficiency %',0.01,100],['retention','Grain retention L/kg',0,5],['dead','Mash dead space L',0,500],['strike','Strike L',0,5000]])+
      '</details><details><summary>Grain weights, blend and collection instructions</summary>'+
      '<div id="allocation"></div></details></section>'+
      '<section><small>SHARED MASH</small><h2>'+fmt(grain,2)+' kg grist</h2><p>'+malt.map(x=>esc(x.n)+' '+esc((x.p??x.g)/1000)+' kg').join(' · ')+'</p>'+
      grid('',[['schedule','Schedule name'],['actual','Actual strike L',0,5000],['sparge','Prepared sparge L',0,5000],['used','Sparge used L',0,5000],['exchange','Exchange each way L',0,5000]])+
      '<output id="shared"></output><h3>Rest targets & trial HLT settings</h3>'+
      p.rests.map((row,i)=>grid('rests.'+i+'.',[['0','Rest '+(i+1)+' °C',0,100],['1','Time min',0,600],['2','Ramp °C',0,100],['3','Hold °C',0,100]])).join('')+
      '<details><summary>Measurements & brewday history</summary><p>'+esc((pair[0].recipe.prel||[]).map(x=>x.g).join(' → '))+'</p>'+
      Object.values(pair[0].recipe.jnotes||{}).map(v=>'<p>'+esc(v)+'</p>').join('')+'</details>'+area('journal','Shared brewday journal')+'</section>'+
      '<div class="pair">'+tabs+'</div><footer><span id="status" role="status"></span><button type="button" id="export">Export JSON</button>'+
      (preview?'':'<button type="button" id="repeat">Copy without scaling</button><button id="saveCurrent">Save current brew</button>')+'</footer></form>';
  }
  function open(pair,preview=false,catalog={}){
    if(!preview && (uPlato() || uGal()))return alert('Use litres and SG for the parti-gyle view.');
    const p=model(pair), root=document.createElement('dialog');
    root.style='width:min(1120px,96vw);max-width:96vw;height:92dvh;max-height:92dvh;padding:0;border:0;border-radius:16px;background:#f3f2ec;color:#193e37;overflow:auto';
    document.body.append(root);
    const host=document.createElement('div');
    root.append(host);
    const ui=host.attachShadow({mode:'open'});
    ui.innerHTML='<style>'+css+'</style>'+render(pair,p,preview);
    const q=s=>ui.querySelector(s), status=q('#status');
    const lookup=name=>preview?catalog[name]:find('malts',name);
    let dirty=false,busy=false,otherEdits=false;
    const locked=pair.some(b=>b.clos);
    const sources=preview?[]:pairs(brList()).filter(row=>row[0].id!==pair[0].id);
    const update=()=>{
      const g=pair[0].recipe.malts.reduce((s,x)=>s+Number(x.p??x.g),0)/1000;
      const proposal=draft(p,pair[0].recipe.malts,lookup);
      q('#prediction').innerHTML=summary(p,pair[0].recipe.malts,lookup,proposal);
      if(!preview)q('#scale').disabled=!!proposal.error || !isPair(pair[0].recipe);
      q('#allocation').innerHTML=allocationHtml(p,pair[0].recipe.malts,lookup);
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
        if(!el.closest('#planning'))otherEdits=true;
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
          otherEdits=true;dirty=true;status.textContent='Unsaved changes';select.value='';update();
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
    q('#close').onclick=()=>{if(leave()){dismiss(false);if(preview)open(pair,true,catalog)}};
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
    if(locked){status.textContent='Closed batch · read only';q('#saveCurrent').disabled=true}

    q('#scale').onclick=()=>commit('scale');
    async function commit(again){
      const scaled=again==='scale';
      if(busy || (!again && locked))return;
      for(const field of ui.querySelectorAll('input:invalid')) {
        const panel=field.closest('details');
        if(panel)panel.open=true;
      }
      if(!q('form').reportValidity())return;
      if(p.exchange!=='' && !balance(p).blend.length){status.textContent='Check exchange and initial volumes';return}
      if(p.rests.some(row=>row.slice(0,2).includes('')) || p.kettles.some(k=>k.minutes==='')){status.textContent='Enter all rest and boil times';return}
      if(!READY || !DB){status.textContent='Database unavailable';return}
      if(again && (scaled?otherEdits:dirty)){status.textContent='Save other edits or reopen the pair before planning.';return}

      if(again && !scaled && !confirm('Create two planned batches for today? The current settings will be reused. No stock will be deducted.'))return;
      busy=true;host.inert=true;status.textContent='Saving…';
      const wasPending=PEND;
      const snapshot=copy(pair.map(b=>b.recipe));
      let created=[];
      try{
        if(again){
          created=scaled ? createPlan(pair,p,lookup,brToday(),brId,brVerNext)
            : repeat(pair,p,brToday(),brId,brVerNext);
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
      dismiss(!!created.length);
      if(BRSW)brFiche();else brassinsScreen();
      if(created.length)open(created);
      notify('pg','Parti-gyle · '+(again?'Two planned batches created':'Both batches saved'),'ok');

    }
    q('form').onsubmit=e=>{
      e.preventDefault();
      if(e.submitter===q('#saveCurrent'))commit(false);
    };
    q('#repeat').onclick=()=>commit(true);
  }
  // Parent snapshots live on the primary library record, keyed by secondary
  // recipe. Discover old pairs lazily so loading the library never writes data.
  function parents(library,batches) {
    const byId=new Map(library.map(r=>[r.id,r]));
    const items=[];
    for(const owner of library) {
      for(const saved of owner.pgParents||[]) {
        const second=byId.get(saved.secondary);
        if(second)items.push({owner,second,saved,name:saved.name});
      }
    }
    for(const pair of pairs(batches).reverse()){
      const owner=byId.get(pair[0].rid), second=byId.get(pair[1].rid);
      if(!owner || !second || owner===second || items.some(x=>x.owner===owner && x.second===second))continue;
      items.push({owner,second,pair,name:[owner,second].map(r=>r.name.replace(/^Parti-gyle [AB] · /i,'')).join(' + ')});
    }
    return items;
  }
  function template(pair,p){
    let i=0;
    return repeat(pair,p,'',()=> 'template-'+(++i),()=>0);
  }
  function newPair(makeId,malt){
    const pair=['A','B'].map((side,i)=>{
      const name='Wort '+side;
      return {id:side,rid:'r'+makeId(),vol:20,name,recipe:{
        bid:side,name,ogT:i?1.035:1.060,malts:i?[]:[{n:malt,p:1000}],
        hops:[],yeasts:[],water:[],mash:[
          ...i?[]:[{k:'Mash',t:66,m:60,role:''},{k:'Rinçage / Recirculation',t:77,m:'',role:'rinse'}],
          {k:'Ébullition',t:100,m:60,role:'boil'}]
      }};
    });
    const plan=model(pair);
    plan.strike=25;
    plan.kettles.forEach((k,i)=>Object.assign(k,{rate:3,sourceSG:i?1.025:1.066}));
    return template(pair,plan);
  }
  function components(pair,lookup,date){
    const scaled=createPlan(pair,model(pair),lookup,date,()=>'',()=>0);
    return scaled.map(({rid,name,vol,style,recipe:r})=>{
      const recipe={id:rid,name,style,date,pgComponent:true,ogT:r.ogT,mash:r.mash,
        water:r.water,sels:r.sels,stk:[],froid:1};
      for(const key of ['malts','hops','yeasts','ings','conso']){
        recipe[key]=r[key].map(({p,g,...row})=>({...row,g:p??''}));
      }
      return {id:rid,name,style,date,vol,recipe};
    });
  }
  function library(main){
    const items=parents(S.biblio,brList());

    const panel=document.createElement('div');
    panel.className='panel noprint';
    panel.style='margin:10px 12px;padding:12px';
    panel.innerHTML='<h3>Parti-gyle recipes</h3>';
    const add=document.createElement('a');
    add.href='/recipes/new/parti-gyle';
    add.textContent='+ New parti-gyle recipe';
    add.style='display:inline-block;background:#164f42;color:white;padding:10px 16px;border-radius:8px;font-weight:bold';
    add.onclick=e=>{if(brewNavigation.plain(e))editParent()};
    panel.append(add);
    for(const item of items){
      const link=document.createElement('a');
      link.href='/recipes/'+encodeURIComponent(item.owner.id)+'/pg~'+encodeURIComponent(item.second.id);
      link.style='display:block;padding:10px;color:inherit';
      link.innerHTML='<strong>'+esc(item.name)+'</strong> · '+(item.saved?'Edit or brew':'Review draft from linked batches');
      link.onclick=e=>{if(!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&!e.altKey){e.preventDefault();editParent(item.owner.id,item.second.id)}};
      panel.append(link);
    }
    main.prepend(panel);
  }
  function editParent(id,secondary){
    const fresh=!id;
    const malt=S.malts.find(m=>m.potentiel>0 && /pils/i.test(m.name)) || S.malts.find(m=>m.potentiel>0);
    const item=fresh?{name:'',saved:{pair:newPair(brId,malt?.name||'')}}:parents(S.biblio,brList()).find(x=>x.owner.id===id && x.second.id===secondary);
    if(!item)return;
    const {saved}=item;
    const pair=saved?copy(saved.pair):template(item.pair,model(item.pair));
    const p=model(pair), grist=pair[0].recipe.malts, lookup=n=>find('malts',n);
    const data={name:item.name,p,pair};
    const root=document.createElement('dialog');
    root.style='width:min(1040px,96vw);height:92dvh;max-height:92dvh;border:0;border-radius:16px;background:#f3f2ec;color:#193e37;padding:0';
    document.body.append(root);
    const host=document.createElement('div');
    root.append(host);
    const ui=host.attachShadow({mode:'open'}), q=s=>ui.querySelector(s);
    const grid=(prefix,rows)=>'<div class="grid">'+fields(prefix,rows)+'</div>';
    const ingredients=(i,key)=>'<div data-group="'+i+'.'+key+'">'+group(i,key)+'</div>';
    const group=(i,key)=>pair[i].recipe[key].map((row,j)=>'<div>'+grid('pair.'+i+'.recipe.'+key+'.'+j+'.',
      [['n',key==='malts'?'Malt':key==='hops'?'Hop':'Yeast'],['p',key==='malts'?'Base g (ratio)':'Amount g',0,100000],
       ...(key==='hops'?[['use','Use'],['t','Time min',0,10000]]:[])])+
      '<button type="button" data-remove="'+j+'">Remove</button></div>').join('')+
      '<button type="button" data-add>+ Add '+({malts:'malt',hops:'hop',yeasts:'yeast'})[key]+'</button>';
    const lists=['malts','hops','yeasts'].map(key=>'<datalist id="catalog-'+key+'">'+
      S[key].map(x=>'<option value="'+esc(x.name)+'"></option>').join('')+'</datalist>').join('');
    ui.innerHTML='<style>'+css+'</style><form>'+lists+'<header><h1>'+(fresh?'New parti-gyle recipe':'Parti-gyle recipe')+'</h1><button type="button" id="close">Close</button></header>'+
      '<section>'+fields('',[['name','Recipe name']])+
      '<p>Litres and specific gravity. Grain weights scale to both targets. Brewing saves this recipe and starts two batches with blank readings.</p>'+
      '<output id="result" aria-live="polite"></output></section>'+
      '<div class="pair">'+p.kettles.map((k,i)=>'<section><h2>Wort '+(i?'B':'A')+'</h2>'+
        fields('pair.'+i+'.recipe.',[['name','Beer name']])+
        fields('p.kettles.'+i+'.',[['label','Equipment']])+
        grid('p.kettles.'+i+'.',[['litres','Fermenter L',0.01,5000],['target','Target OG',1.001,1.5],['rate','Boil-off L/h',0,100],['minutes','Boil min',1,600],['loss','Loss L',0,500],['dilution','Dilution L',0,500]])+
        '<details open><summary>Hops and yeast</summary>'+ingredients(i,'hops')+ingredients(i,'yeasts')+'</details></section>').join('')+'</div>'+
      '<section><h2>Shared grain and mash</h2>'+ingredients(0,'malts')+
      fields('p.',[['schedule','Mash schedule']])+
      '<div id="rests">'+restRows()+'</div>'+
      grid('p.',[['strike','Strike L',0.01,5000],['yieldPct','Efficiency %',0.01,100],['retention','Retention L/kg',0,5],['dead','Dead space L',0,500],['kettles.0.sourceSG','First runnings SG',1,1.5],['kettles.1.sourceSG','Second runnings SG',1,1.5]])+
      '<div id="allocation"></div></section><footer><span id="status" role="status"></span><button type="button" id="save">Save recipe</button><button type="button" class="primary" id="brew">Brew recipe</button></footer></form>';
    function restRows(){
      return p.rests.map((_,i)=>grid('p.rests.'+i+'.',[['0','Rest '+(i+1)+' °C',0,100],['1','Time min',0,600],['2','Ramp °C',0,100],['3','Hold °C',0,100]])+'<button type="button" data-rest="'+i+'">Remove rest</button>').join('')+
        '<button type="button" id="addRest">+ Add rest</button>';
    }
    let dirty=false,busy=false;
    const update=()=>{
      const proposal=draft(p,grist,lookup);
      const {error,a,predicted}=proposal;
      q('#result').textContent=error || 'Predicted OG · A '+fmt(predicted.rows[0].og,3)+' · B '+fmt(predicted.rows[1].og,3)+' · '+fmt(a.kg,3)+' kg grain · '+fmt(a.sparge,2)+' L sparge';
      q('#allocation').innerHTML=allocationHtml(p,grist,lookup);
      q('#save').disabled=q('#brew').disabled=!!error;
    };
    function bind(scope){
      for(const el of scope.querySelectorAll('[data-path]')){
        const path=el.dataset.path.split('.'),key=path.pop(),obj=path.reduce((v,k)=>v[k],data);
        if(key==='n')el.setAttribute('list','catalog-'+path[3]);
        el.value=obj[key]??'';
        el.required=!['2','3','t','use'].includes(key) && !(key==='p' && el.dataset.path.includes('.yeasts.'));
        el.oninput=()=>{
          obj[key]=el.type==='number'?numeric(el.value):el.value;
          changed();
        };
      }
    }
    function changed(){
      dirty=true;q('#status').textContent='Unsaved changes';update();
    }
    bind(ui);
    ui.onclick=e=>{
      const btn=e.target.closest('button');
      if(!btn)return;
      const box=btn.closest('[data-group]');
      if(box){
        const [i,key]=box.dataset.group.split('.');
        const rows=pair[i].recipe[key];
        if(btn.hasAttribute('data-add'))rows.push(key==='hops'?{n:'',p:10,t:60,use:'Ébullition'}:{n:'',p:key==='malts'?1000:''});
        else rows.splice(+btn.dataset.remove,1);
        box.innerHTML=group(i,key);bind(box);changed();
        if(btn.hasAttribute('data-add'))box.querySelectorAll('input[type=text]')[key==='hops'?(rows.length-1)*2:rows.length-1].focus();
      }else if(btn.closest('#rests')){
        const mash=pair[0].recipe.mash;
        if(btn.id==='addRest'){
          const idx=mash.findIndex(x=>x.role||x.cold);
          mash.splice(idx<0?mash.length:idx,0,{k:'Mash',t:66,m:60,role:''});
          p.rests.push([66,60,'','']);
        }else{
          const idx=+btn.dataset.rest;
          mash.splice(mash.indexOf(restsOf(pair[0].recipe)[idx]),1);
          p.rests.splice(idx,1);
        }
        q('#rests').innerHTML=restRows();bind(q('#rests'));changed();
      }
    };
    const leave=()=>!busy && (!dirty || confirm('Discard recipe changes?'));
    const close=follow=>{brewNavigation.closed(follow);root.close()};
    root.onclose=()=>root.remove();
    root.oncancel=e=>{e.preventDefault();if(leave())close(false)};
    q('#close').onclick=()=>{if(leave())close(false)};
    q('form').onsubmit=e=>e.preventDefault();
    async function commit(brew){
      if(busy)return;
      for(const el of ui.querySelectorAll('input:invalid'))el.closest('details')?.setAttribute('open','');
      if(!q('form').reportValidity())return;
      if(!READY || !DB){q('#status').textContent='Database unavailable';return}
      let additions=[];
      if(fresh){
        try{additions=components(template(pair,p),lookup,brToday())}
        catch(err){q('#status').textContent=err.message;return}
        [id,secondary]=additions.map(r=>r.id);
      }
      const owner=additions[0]||S.biblio.find(r=>r.id===id);
      if(!owner){q("#status").textContent="Reopen the library to refresh this recipe.";return}
      const previous=owner.pgParents,pending=PEND;
      let created=[];
      busy=true;host.inert=true;
      try{
        S.biblio.push(...additions);
        const entry={secondary,name:data.name,pair:template(pair,p)};
        owner.pgParents=[...(previous||[]).filter(x=>x.secondary!==secondary),entry];
        if(brew){
          created=createPlan(entry.pair,model(entry.pair),lookup,brToday(),brId,brVerNext);
          brList().push(...created);
        }
        PEND=true;
        if(await persist()!=='ok')throw Error('Save failed. Reload before retrying.');
      }catch(err){
        for(const row of additions){const i=S.biblio.indexOf(row);if(i>=0)S.biblio.splice(i,1)}
        if(previous)owner.pgParents=previous;else delete owner.pgParents;
        for(const b of created){const i=brList().indexOf(b);if(i>=0)brList().splice(i,1)}
        PEND=pending;q('#status').textContent=err.message;return;
      }finally{busy=false;host.inert=false}
      dirty=false;
      biblio();
      if(brew){close(true);show('brassins');open(created)}
      else if(fresh)close(false);
      else q('#status').textContent='Recipe saved';
    }
    q('#save').onclick=()=>commit(false);
    q('#brew').onclick=()=>commit(true);
    update();root.showModal();
    brewNavigation.opened(fresh?{kind:'newParent'}:{kind:'parent',id,secondary},()=>root.close(),leave);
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
      link.textContent='Link existing batches';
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
  table{width:100%;margin:12px 0;border-collapse:collapse;font-variant-numeric:tabular-nums}
  th,td{padding:8px 6px;border-bottom:1px solid #d5ded6;text-align:right}
  th:first-child{text-align:left}thead{background:#164f42;color:white}
  #prediction,#allocation{overflow-x:auto}#prediction tbody tr:last-child{background:#e6f4ee}#scale{width:100%}button:disabled{opacity:.55;cursor:default}#planning .pair{margin-bottom:10px}
  @media(max-width:500px){table{font-size:12px}th,td{padding:6px 3px}}
  .pair{display:grid;grid-template-columns:1fr 1fr;gap:14px}.pair section{border-top:5px solid #c78127}.pair section+section{border-color:#248071}
  .grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(125px,1fr));gap:10px}
  input,textarea,button,select{display:block;width:100%;font:inherit;font-size:15px;color:inherit;border:1px solid #c9d4ce;background:#fafbf8;padding:8px;border-radius:7px}
  label{display:block;font-size:13px;font-weight:550;margin:5px 0}textarea{resize:vertical;font-weight:400}
  button,summary{cursor:pointer;font-weight:650}button{width:auto}button:hover{border-color:#248071}.primary{background:#164f42;color:white}
  output,.warn{display:block;background:#e6f4ee;padding:12px;border-radius:8px;margin:12px 0}.warn{background:#fff1d9;color:#80470c}
  details{padding:10px 0}details p{margin-top:8px} @media(max-width:760px){.pair{grid-template-columns:1fr}form{padding:0 10px}footer{position:static}section{padding:12px}}
  `;
  return {newPair,components,parents,template,library,editParent,mount,open,choose,isPair,plannedOG,pairs,model,apply,repeat,balance,metrics,efficiency,render,allocate,allocationHtml,createPlan,batchPlan,draft,forecast,forecastFor,summary};
})();
