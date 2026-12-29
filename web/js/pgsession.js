// One mash and two independent kettle clocks. Store start timestamps, never tick counts.
const PgSession=(()=>{
  const minute=60000, sessions=new Map();
  const escape=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  function schedule(pair,p){
    // The editable rest array excludes rinse steps. Merge them in recipe order.
    const rests=[];
    function addRest(row){
      if(+row?.[1]>0)rests.push({name:'Rest at '+row[0]+' °C',duration:row[1]*minute,events:[]});
    }
    let index=0;
    for(const step of pair[0].recipe.mash||[]){
      if(step.cold)continue;
      if(!step.role)addRest(p.rests[index++]);
      if(step.role==='rinse'){
        const target=step.t!=null && step.t!==''?' at '+step.t+' °C':'';
        rests.push({rinse:true,name:'Sparge / recirculation'+target,
          duration:+step.m>0?step.m*minute:null,events:[]});
      }
    }
    p.rests.slice(index).forEach(addRest);
    return [rests,...pair.map(({recipe:r},i)=>{
      const duration=+p.kettles[i].minutes*minute;
      const events=(r.hops||[]).filter(h=>h.n && !/dry hop/i.test(h.use)).map(h=>{
        const boil=!h.use||['Ébullition','Boil'].includes(h.use);
        const left=h.use==='First Wort'?duration:boil?Math.min(duration,Math.max(0,+h.t||0)*minute):0;
        const use=boil?'':h.use+' · ';
        return {left,label:use+(h.p??h.g??'')+' g '+h.n};
      }).sort((a,b)=>b.left-a.left);
      return [{name:'Boil',duration,events},{name:'Chilling',duration:null,events:[]},
        {name:'Pitch yeast',duration:null,events:[],yeast:(r.yeasts||[]).map(y=>y.n).join(', ')}];
    })];
  }
  // Keep the hop indexes stable when a reminder is edited or an older clock resumes.
  const presets=[
    ['mash',0,10,'Mash pH','Measure mash pH'],
    ['phA',1,0,'Wort A · pH','Measure kettle pH'],
    ['phB',2,0,'Wort B · pH','Measure kettle pH'],
    ['chillA',1,15,'Wort A · chiller','Start chiller recirculation for sanitation'],
    ['chillB',2,15,'Wort B · chiller','Start chiller recirculation for sanitation']
  ];
  function preset([key,lane,minutes,,label]){
    return {key,lane,minutes,label,when:key.startsWith('chill')?'left':'after'};
  }
  function restoreTimers(stored){
    if(stored?.timers)return stored.timers;
    if(!stored?.settings)return [];
    return presets.map(preset).map(t=>({...t,minutes:stored.settings[t.key]??t.minutes}))
      .filter(t=>t.minutes!=='');
  }
  function target(c,i){return i?c.steps[0]:c.steps.find(x=>!x.rinse)}
  function configure(c,i,timers){
    const step=target(c,i);
    if(!step)return;
    step.events=step.events.filter(e=>!e.key);
    for(const t of timers)if(t.lane===i)
      step.events.push({key:t.key,label:t.label,[t.when]:t.minutes*minute});
  }
  function countdown(label,minutes,now){
    const c=fresh([{name:label,duration:Math.round(minutes*minute),events:[]}]);
    change(c,'start',now);
    return c;
  }
  function remaining(step,e){
    return e.after==null?Math.min(step.duration,e.left):Math.max(0,step.duration-e.after);
  }
  function fresh(steps,index=0){
    return {steps,index,elapsed:0,start:null,started:false,fired:[],due:[]};
  }
  function elapsed(c,now){return c.elapsed+(c.start===null?0:Math.max(0,now-c.start))}
  function tick(c,now){
    if(c.start===null)return;
    const step=c.steps[c.index];
    if(step.duration===null)return;
    const left=step.duration-elapsed(c,now);
    step.events.forEach((e,i)=>{
      const id=e.key??i;
      if(left<=remaining(step,e)&&!c.fired.includes(id)){
        c.fired.push(id);
        c.due.push(e.label);
      }
    });
    if(left<=0){
      c.start=null;
      c.elapsed=step.duration;
      c.due.push(step.name+' finished');
    }
  }
  function change(c,action,now){
    tick(c,now);
    const step=c.steps[c.index];
    if(action==='ack')c.due=[];
    if(!step)return;
    if(action==='start' && c.start===null && (step.duration===null||c.elapsed<step.duration)){
      c.start=now;c.started=true;
    }
    if(action==='pause' && c.start!==null){c.elapsed=elapsed(c,now);c.start=null}
    if(action==='next')Object.assign(c,fresh(c.steps,c.index+1));
    if(action==='more'||action==='less'){
      c.adjusted=true;
      if(step.duration!==null && (!c.started||c.start!==null||c.elapsed<step.duration))
        step.duration=Math.max(minute,step.duration+(action==='more'?minute:-minute));
    }
    tick(c,now);
  }
  function time(ms){
    const s=Math.max(0,Math.ceil(ms/1000));
    return [Math.floor(s/60),s%60].map(x=>String(x).padStart(2,'0')).join(':');
  }
  const names=['Shared mash','Wort A','Wort B'];
  let audio,lock,requesting=false;
  async function wake(){
    if(!navigator.wakeLock||requesting)return;
    const active=[...sessions.values()].some(s=>s.clocks.some(c=>c.start!==null||c.due.length));
    if(!active && lock){lock.release().catch(()=>{});lock=null}
    if(!active||document.hidden||lock)return;
    requesting=true;
    try{
      lock=await navigator.wakeLock.request('screen');
      lock.onrelease=()=>{lock=null};
    }catch{}finally{requesting=false}
  }
  function unlock(){
    try{
      audio??=new (window.AudioContext||window.webkitAudioContext)();
      if(audio.state==='suspended')audio.resume().catch(()=>{});
    }catch{}
  }
  function beep(i){
    if(!audio)return;
    for(let n=0;n<3;n++){
      const osc=audio.createOscillator(),gain=audio.createGain(),t=audio.currentTime+n*.32;
      osc.frequency.value=[530,740,990][i]??660;
      gain.gain.setValueAtTime(.001,t);
      gain.gain.exponentialRampToValueAtTime(.28,t+.02);
      gain.gain.exponentialRampToValueAtTime(.001,t+.26);
      osc.connect(gain).connect(audio.destination);
      osc.start(t);osc.stop(t+.27);
    }
  }
  const button=(action,label)=>'<button type="button" data-action="'+action+'">'+label+'</button>';
  function controls(c,i,title){
    const s=c.steps[c.index],running=c.start!==null;
    const done=s && s.duration!==null && !running && c.elapsed>=s.duration;
    const row=(name,action,options,stage='')=>
      '<div class="buttons timer-row"><b>'+escape(name)+(stage?'<span> · '+escape(stage)+'</span>':'')+'</b>'+
      '<strong class="clock"></strong>'+action+options+'</div>';
    if(i>=3)return row(s.name,
      c.due.length?'<span class="warn" role="alert">Time up</span>'+button('ack','Acknowledge'):
        done?button('restart','Restart'):button(running?'pause':'start',running?'Pause':'Resume'),
      (!done&&!c.due.length?button('edit','Edit'):'')+button('duplicate','Duplicate')+button('remove','Delete'));
    const upcoming=s?.events.filter((e,j)=>!c.fired.includes(e.key??j))
      .map(e=>({...e,left:remaining(s,e)})).sort((a,b)=>b.left-a.left)||[];
    const pitch=i && c.index===2;
    const next=i?[done?'Start chilling':'End boil early','Ready to pitch','Mark pitched'][c.index]:
      c.steps[c.index+1]?.rinse?'Next: sparge':s?.rinse?'Finish sparge':
      c.index===c.steps.length-1?'Finish mash':'Next rest';
    const track=i && s?.duration?'<div class="pgtrack"><progress aria-label="'+names[i]+' boil" max="'+s.duration+'" value="0"></progress>'+
      upcoming.map(e=>'<i style="left:'+Math.max(0,100-100*e.left/s.duration)+'%" title="'+escape(e.label).replaceAll('"','&quot;')+'"></i>').join('')+'</div>':'';
    const name=names[i]+(title?' · '+title.replace(/^Parti-gyle [AB] · /,''):'');
    const stage=s?.name||(i?'Pitched':'Mash complete');
    const advance=s&&!c.due.length?button('next',next):'';
    const timed=s&&s.duration!==null&&!done;
    const play=s&&!done&&!pitch?button(running?'pause':'start',
      running?'Pause':c.started?'Resume':s.rinse?'Start sparge':i===0?'Start rest':c.index===0?'Start boil':'Start chilling'):'';
    const options='<details class="timer-options"><summary>Adjust</summary><div class="buttons">'+
      (timed?button('less','−1 min')+button('more','+1 min')+advance:'')+
      button('reset','Reset')+'</div></details>';
    return row(name,play+(timed?'':advance),options,stage)+track+
      (s?.yeast?'<p>'+escape(s.yeast)+'</p>':'')+
      (c.due.length?'<div role="alert" class="warn"><b>'+names[i]+'</b> · '+c.due.map(escape).join(' · ')+button('ack','Acknowledge')+'</div>':'')+
      (upcoming.length?'<div class="hops">'+upcoming.map(e=>'<div><b data-pg-left="'+e.left+'"></b> · '+escape(e.label)+' (at '+time(e.left)+' left)</div>').join('')+'</div>':'')+
      (!i && s?'<p>'+c.steps.slice(c.index+1).map(x=>escape(x.name)+' · '+(x.duration===null?'Stopwatch':time(x.duration))).join(' → ')+'</p>':'');
  }
  function mount(ui,pair,p){
    const key='omf.brew.v1.'+JSON.stringify(pair.map(b=>b.id));
    const host=document.createElement('div');
    ui.querySelector('#pgclocks').append(host);
    host.innerHTML='<div class="timelines"><div class="tools">'+button('test','Test sound')+
      ('Notification' in window?button('notify','Enable notifications'):'')+'</div>'+
      '<p class="notice"></p><p>Keep this tab open for alarms. Start each rest at temperature and each boil when it begins. Timers are saved on this browser.</p>'+
      '<div class="panel pg-custom"><div class="pg-presets"><h3>Custom timers</h3>'+
      button('preset-mash','Mash pH · 10 min')+
      '<div>Boil pH · start '+button('preset-phA','A')+button('preset-phB','B')+'</div>'+
      '<div>Chiller sanitation · 15 min left '+button('preset-chillA','A')+button('preset-chillB','B')+'</div>'+
      button('custom','+ Custom timer')+'</div>'+
      '<div data-pg-timer="editor" hidden><div class="grid">'+
      '<label>Timer name<input data-pg-timer="label" maxlength="100" placeholder="e.g. Whirlpool"></label>'+
      '<label>Clock<select data-pg-timer="lane"><option value="-1">Start now</option><option value="0">First mash rest</option>'+
      '<option value="1">Wort A boil</option><option value="2">Wort B boil</option></select></label>'+
      '<label>Timing<select data-pg-timer="when"><option value="after">From start</option><option value="left">Before end</option></select></label>'+
      '<label>Minutes<input data-pg-timer="minutes" inputmode="decimal" value="10"></label></div>'+
      '<div class="buttons">'+button('add','Start timer')+button('cancel','Cancel')+'<span role="status" data-pg-timer="error"></span></div>'+
      '</div><div class="pg-reminders" data-pg-timer="list"></div><div data-pg-timer="live"></div></div>'+
      '<section class="panel"></section><div class="pair"><section class="panel"></section><section class="panel"></section></div></div>';
    const cards=[...host.querySelectorAll('section')],notice=host.querySelector('.notice');
    const titles=['',...pair.map(b=>b.recipe.name)];
    let session=sessions.get(key);
    if(!session){
      let stored;
      try{stored=JSON.parse(localStorage.getItem(key))}catch{}
      const clocks=schedule(pair,p).map((steps,i)=>{
        const saved=stored?.clocks?.[i];
        if(!saved?.started&&!saved?.index&&!saved?.adjusted)return fresh(steps);
        // Older clocks omitted sparging. Keep elapsed time and user-adjusted rests.
        if(i===0 && !saved.steps.some(x=>x.rinse) && steps.some(x=>x.rinse)){
          const old=saved.steps;
          if(steps.filter(x=>!x.rinse).length===old.length){
            let j=0;
            saved.steps=steps.map(x=>x.rinse?x:old[j++]);
            if(saved.index<old.length)saved.index=saved.steps.indexOf(old[saved.index]);
          }
        }
        return saved;
      });
      clocks.push(...(stored?.clocks?.slice(3)||[]));
      session={clocks,timers:restoreTimers(stored),notify:!!stored?.notify,last:[0,0,0],messages:[],badges:[]};
      sessions.set(key,session);
    }
    const {clocks,last,messages,badges,timers}=session;
    clearInterval(session.interval);
    if(!audio&&clocks.some(c=>c.start!==null||c.due.length))
      notice.textContent='Session restored. Tap Test sound to enable alarms again.';
    const persist=()=>{
      try{localStorage.setItem(key,JSON.stringify({clocks,timers,notify:session.notify}))}
      catch{notice.textContent='Browser storage unavailable. Keep this page open to retain timers.'}
    };
    const notifications=host.querySelector('[data-action="notify"]');
    function syncNotify(){
      if(notifications)notifications.textContent=session.notify?'Disable notifications':'Enable notifications';
    }
    syncNotify();
    const draw=i=>{
      const adjusting=cards[i].querySelector('.timer-options')?.open;
      cards[i].innerHTML=controls(clocks[i],i,titles[i]);
      if(adjusting)cards[i].querySelector('.timer-options').open=true;
    };
    function dueIn(c,step,left,now){
      const delay=step.duration-elapsed(c,now)-left;
      if(!c.started)return delay<=0?'At start':time(delay)+' after start';
      if(delay<=0)return 'Due now';
      return 'Due in '+time(delay)+(c.start===null?' (paused)':'');
    }
    function refresh(){
      const now=Date.now();
      clocks.forEach((c,i)=>{
        const before=c.due.length;
        tick(c,now);
        if(c.due.length!==before){draw(i);persist();last[i]=0;messages[i]?.close()}
        const step=c.steps[c.index];
        const counter=cards[i].querySelector('.clock');
        const progress=cards[i].querySelector('progress');
        if(progress && step?.duration)progress.value=elapsed(c,now);
        counter.textContent=!step||(i && c.index===2)?'':time(step.duration===null?elapsed(c,now):step.duration-elapsed(c,now));
        for(const node of cards[i].querySelectorAll('[data-pg-left]')){
          node.textContent=dueIn(c,step,Number(node.dataset.pgLeft),now);
        }
        if(c.due.length){
          const text=(names[i]||'Timer')+' · '+c.due.join(' · ');
          if(!last[i]||now-last[i]>=10000){
            beep(i);
            if(!last[i]&&session.notify&&window.Notification?.permission==='granted'){
              try{messages[i]=new Notification(names[i]||'Timer',{body:c.due.join(' · '),tag:key+i})}
              catch{notice.textContent='System notifications unavailable. Use in-app alarms.'}
            }
            last[i]=now;
          }
          if(!host.isConnected && !badges[i]){
            const badge=document.createElement('button');
            badge.style='position:fixed;z-index:99999;left:8px;max-width:95vw;background:#80470c;color:white;padding:10px;bottom:'+(12+65*i)+'px';
            badge.onclick=()=>act(i,'ack');
            document.body.append(badge);badges[i]=badge;
          }
          if(badges[i])badges[i].textContent=text+' · Acknowledge';
        }
        if(!c.due.length||host.isConnected){badges[i]?.remove();badges[i]=null}
      });
      timers.forEach((t,j)=>{
        const c=clocks[t.lane],step=target(c,t.lane);
        const event=step?.events.find(e=>e.key===t.key);
        const node=host.querySelector('[data-pg-due="'+j+'"]');
        if(!event)node.textContent='Unavailable';
        else if(c.fired.includes(t.key))node.textContent=c.due.includes(t.label)?'Due now':'Done';
        else if(step!==c.steps[c.index])node.textContent=c.index>c.steps.indexOf(step)?'Stage ended':'Waiting';
        else node.textContent=dueIn(c,step,remaining(step,event),now);
      });
      if(!host.isConnected && !clocks.some(c=>c.start!==null||c.due.length)){
        clearInterval(session.interval);sessions.delete(key);
      }
    }
    function act(i,action){
      refresh();
      const c=clocks[i],s=c.steps[c.index];
      if(action==='next'&&c.due.length)return;
      if(action==='remove'){
        if(editing===c)closeEditor();
        messages[i]?.close();badges[i]?.remove();cards[i].remove();
        for(const list of [clocks,cards,messages,badges,last])list.splice(i,1);
        persist();wake();return;
      }
      if(action==='restart'){
        if(editing===c)closeEditor();
        clocks[i]=countdown(s.name,s.duration/minute,Date.now());
      }else if(action==='reset'){
        if(!confirm('Reset '+names[i]+' only and reload its schedule?'))return;
        clocks[i]=fresh(schedule(pair,p)[i]);
        configure(clocks[i],i,timers);
      }else{
        if(action==='next' && s.duration!==null && elapsed(c,Date.now())<s.duration &&
          !confirm('Finish '+names[i]+' · '+s.name+' early and skip remaining alarms?'))return;
        change(c,action,Date.now());
        if(action==='next' && i && c.index===1)change(c,'start',Date.now());
      }
      messages[i]?.close();messages[i]=null;last[i]=0;
      draw(i);persist();refresh();wake();
    }
    host.onclick=async e=>{
      const action=e.target.dataset.action;
      if(!action)return;
      unlock();
      if((action==='custom'||action==='edit'||action==='duplicate'||action.startsWith('preset-')) &&
          field('editor').hidden===false && !confirm('Discard unfinished timer edits?'))return;
      if(action==='cancel')return closeEditor();
      if(action==='custom')return edit({label:'',lane:-1,minutes:10,when:'after'});
      if(action.startsWith('preset-')){
        const t=preset(presets.find(x=>x[0]===action.slice(7)));
        edit(t,null,false);
        const error=addTimer();
        if(error)field('error').textContent=error;
        return;
      }
      if(action==='edit'||action==='duplicate'){
        const source=e.target.dataset.index!=null?timers[+e.target.dataset.index]:clocks[cards.indexOf(e.target.closest('section'))];
        const values=source.steps?{label:source.steps[0].name,lane:-1,minutes:source.steps[0].duration/minute,when:'after'}:source;
        return edit(values,action==='edit'?source:null);
      }
      if(action==='add'){field('error').textContent=addTimer();return}
      if(action==='unschedule'){
        const [t]=timers.splice(+e.target.dataset.index,1);
        if(editing===t)closeEditor();
        configure(clocks[t.lane],t.lane,timers);draw(t.lane);listTimers();persist();refresh();return;
      }
      if(action==='test'){
        beep(1);notice.textContent=audio?'Sound test sent. Check device volume.':'Audio unavailable in this browser.';
        return;
      }
      if(action==='notify'){
        try{session.notify=!session.notify && await Notification.requestPermission()==='granted'}
        catch{session.notify=false}
        notice.textContent=session.notify?'Notifications enabled.':'Notifications off. In-app alarms remain active.';
        syncNotify();persist();return;
      }
      act(cards.indexOf(e.target.closest('section')),action);
    };
    const field=k=>host.querySelector('[data-pg-timer="'+k+'"]');
    function appendCard(){
      const card=document.createElement('section');
      card.className='panel';
      field('live').append(card);cards.push(card);
    }
    function listTimers(){
      field('list').innerHTML=timers.map((t,j)=>{
        const action=(id,label)=>'<button type="button" data-action="'+id+'" data-index="'+j+'">'+label+'</button>';
        return '<article><div class="pg-reminder-head"><b>'+names[t.lane]+'</b>'+
          '<strong data-pg-due="'+j+'"></strong></div><div class="pg-reminder-name">'+escape(t.label)+'</div>'+
          '<div>'+t.minutes+' min '+(t.when==='left'?'before end':'from start')+'</div>'+
          '<div class="buttons">'+action('edit','Edit')+action('duplicate','Duplicate')+action('unschedule','Delete')+'</div></article>';
      }).join('');
    }
    let editing=null;
    function closeEditor(){
      editing=null;
      field('editor').hidden=true;
      field('error').textContent='';
    }
    function edit(t,source=null,focus=true){
      editing=source;
      field('editor').hidden=false;
      field('error').textContent='';
      for(const k of ['label','lane','minutes','when'])field(k).value=String(t[k]);
      field('lane').disabled=!!source?.steps;
      field('lane').querySelector('option').disabled=!!source&&!source.steps;
      mode();
      if(focus)field('label').focus();
    }
    function mode(){
      const standalone=field('lane').value==='-1';
      field('when').disabled=standalone;
      if(standalone)field('when').value='after';
      host.querySelector('[data-action="add"]').textContent=editing?'Save changes':standalone?'Start timer':'Add reminder';
    }
    field('lane').onchange=mode;
    for(const input of [field('label'),field('minutes')]){
      input.onkeydown=e=>{
        if(e.key==='Enter'){
          e.preventDefault();
          host.querySelector('[data-action="add"]').click();
        }
      };
    }
    function addTimer(){
      const label=field('label').value.trim(),lane=Number(field('lane').value);
      const input=field('minutes').value.trim().replace(',','.'),minutes=Number(input);
      if(!label)return 'Enter a timer name.';
      if(!input||!Number.isFinite(minutes)||minutes<0||minutes>1440||(lane<0&&minutes*minute<1000))
        return 'Enter up to 1440 minutes. A countdown must last at least one second.';
      if(lane===-1){
        if(editing){
          const duration=Math.round(minutes*minute);
          if(editing.due.length||duration<=elapsed(editing,Date.now()))return 'Choose a duration longer than the elapsed time.';
          Object.assign(editing.steps[0],{name:label,duration});
          draw(clocks.indexOf(editing));
        }else{
          clocks.push(countdown(label,minutes,Date.now()));appendCard();draw(clocks.length-1);
        }
      }else{
        const c=clocks[lane],step=target(c,lane),when=field('when').value;
        if(!step||c.steps[c.index]!==step||elapsed(c,Date.now())>=step.duration)return 'This stage is unavailable or finished.';
        const offset=when==='left'?step.duration-minutes*minute:minutes*minute;
        if(offset<0||offset>step.duration)return 'Choose a time within this stage.';
        if(c.started&&elapsed(c,Date.now())>offset)return 'That time has passed. Choose a later point or start a countdown.';
        const item={key:'custom-'+Date.now()+'-'+Math.random(),lane,label,minutes,when};
        if(editing){
          timers[timers.indexOf(editing)]=item;
          if(editing.lane!==lane){
            configure(clocks[editing.lane],editing.lane,timers);draw(editing.lane);
          }
        }else timers.push(item);
        configure(c,lane,timers);draw(lane);listTimers();
      }
      closeEditor();
      persist();refresh();wake();return '';
    }
    clocks.forEach((c,i)=>{
      if(i<3)configure(c,i,timers);else appendCard();
      draw(i);
    });
    listTimers();
    refresh();wake();session.interval=setInterval(refresh,500);
    return rests=>{
      p.rests=rests;
      const c=clocks[0];
      if(!c.started&&!c.index&&!c.adjusted){
        clocks[0]=fresh(schedule(pair,p)[0]);configure(clocks[0],0,timers);draw(0);refresh();
      }
    };
  }
  if(typeof document!=='undefined')document.addEventListener('visibilitychange',wake);
  return {mount,schedule,configure,restoreTimers,countdown,fresh,change,tick,time};
})();
