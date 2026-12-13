(()=>{
'use strict';
const D=JSON.parse(document.getElementById('payload').textContent), S=D.scan, P=D.pins;
const $=s=>document.querySelector(s);
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pc=v=>v==null?'No estimate':(100*v).toFixed(2)+'%';
const pct=(n,d)=>d?Math.round(n*100/d)+'%':'—';
const button=(act,label,other='')=>`<button type="button" data-act="${act}" ${other}>${label}</button>`;
const metric=(x,y)=>`<div class="fact"><span>${esc(x)}</span><b>${esc(y)}</b></div>`;
const top=p=>p.rank?'#'+p.rank:({outside:'20+',own_onebox:'Own panel',other_onebox:'Other panel',none:'No pack'}[p.local]||'Unavailable');
const ai=p=>p.shown===false?'No overview':p.included==null?'Unread':p.card?'#'+p.card:p.included?'Included':'Absent';
const filters={top:p=>p.top,shown:p=>p.shown,included:p=>p.included,coverage:p=>p.included,reach:p=>p.top!=null&&p.included!=null&&(p.top||p.included),panels:p=>p.local.endsWith('onebox'),first:p=>p.rank===1,web:p=>p.web,paid:p=>p.ads?.length,video:p=>p.video,gaps:p=>p.top===false&&p.power!=null,all:()=>true};
const pinPower=P.filter(p=>p.power!=null), peak=Math.max(0,...pinPower.map(p=>p.power));
const order=[...P].sort((a,b)=>String(a.started??'z').localeCompare(String(b.started??'z')));
const types=[['local','Local'],['ai','AI'],['dual','Dual'],['compare','Compare'],['ads','Ads'],['web','Organic'],['rival','Territory']];
const rivals=[...new Set(P.flatMap(p=>p.rivals))].filter(n=>n.trim().toLowerCase()!==S.business.trim().toLowerCase()).sort((a,b)=>P.filter(p=>p.rivals.includes(b)).length-P.filter(p=>p.rivals.includes(a)).length);
const stages=[D.adCount&&'ads',D.ai&&'ai',D.local&&'local',P.some(p=>p.webKnown)&&'web'].filter(Boolean);
const layers=types.filter(([id])=>stages.includes(id)||(['dual','compare'].includes(id)&&D.ai&&D.local)||(id==='rival'&&rivals.length));
if(!layers.length)layers.push(['location','Location']);
let layer=D.single?layers[0][0]:D.ai&&D.local?'dual':D.local?'local':layers[0][0], filter='all',split=50,power=false,timer=null,step=-1,rival=rivals[0];
const visible=()=>P.filter(filters[filter]);
let selected=(D.aiMode==='sparse'&&P.find(p=>p.shown))||P.find(p=>p.included&&!p.top)||P.find(p=>p.video)||P[0];
const single=D.single;
document.title=S.business+' · Reporting 2.0';
const title=`<div class="heading"><div><h1>${esc(S.business)}</h1><p>“${esc(S.query)}”　·　${esc(S.market)}</p></div><div><strong>Mobile Chrome　·　${P.length} / ${S.plannedPins} complete</strong><p>${esc(S.createdAtLabel)}</p></div></div>`;
if(!P.length){$('main').innerHTML=title+'<section>No completed locations. Unfinished captures have been excluded.</section>';return}
const cards=D.cards.slice(0,4);
const known=pinPower.filter(p=>p.top!==null), weight=ps=>ps.reduce((n,p)=>n+p.power,0);
const opportunities=known.filter(filters.gaps).sort((a,b)=>b.power-a.power);
const byId=new Map(D.previous?.pins.map(p=>[p.id,p])||[]);
const answers=visible().filter(p=>p.shown);
const recordings=P.filter(p=>p.video);
function mapMarkup(){
 const options=layers.map(([id,name])=>button('layer',name,`data-layer="${id}"`)).join('');
 return `<section class="map"><div class="maphead"><h2>Visibility map</h2>
 <div class="row">${peak&&!single?button('power','3D · Buying power'):''}${button('expand','⛶','aria-label="Toggle expanded map"')}</div></div>
 <div class="tabs">${options}</div><div id="choice"></div>
 <div class="stage"><div class="plane"></div><div id="pins"></div><div id="divider"></div>
 <div class="credit">${D.map.status==='available'?'<a href="https://www.openstreetmap.org/copyright" rel="noreferrer" target="_blank">'+esc(D.map.attribution)+'</a>':'Recorded coordinates · Street map unavailable'}</div></div>
 <div id="legend"></div>
 ${stages.length>1?`<div class="replay">${button('play','▶ Replay')}${stages.map((id,i)=>button('stage',types.find(t=>t[0]===id)[1],`data-step="${i}"`)).join('')}</div>`:''}</section>`;
}
function history(){
 if(!D.previous)return '';
 const out=[];
 for(const [field,label] of [['top','Local top 3'],['shown','AI appearance'],['included','AI visibility'],['above','Finder ads above']]){
  const ps=P.filter(p=>p[field]!=null&&byId.get(p.id)?.[field]!=null);
  if(!ps.length||(!D.ai&&field==='included'&&!ps.some(p=>byId.get(p.id)[field])))continue;
  const before=ps.reduce((n,p)=>n+Number(byId.get(p.id)[field]),0),now=ps.reduce((n,p)=>n+Number(p[field]),0);
  const fmt=n=>field==='above'?(n/ps.length).toFixed(2)+' avg':pct(n,ps.length);
  const changes=ps.filter(p=>byId.get(p.id)[field]!==p[field]);
  out.push(`<div class="trend"><strong>${label}</strong> <span>${fmt(before)} → ${fmt(now)} · ${ps.length} matched</span>${changes.map(p=>button('pin',p.id+(p[field]>byId.get(p.id)[field]?' ↑':' ↓'),`data-id="${p.id}"`)).join('')}</div>`);
 }
 return out.length?`<section><h2>${esc(D.previous.date)} → ${esc(S.dateLabel)}</h2><p>Same campaign and coordinates. Select a changed pin to review the current capture.</p>${out.join('')}</section>`:'';
}
const extra=`<div class="extras">
 ${peak&&!single?`<section><small>ESTIMATED BUYING POWER</small><h2>${weight(known)>0?pct(weight(known.filter(p=>p.top)),weight(known))+' in the local top 3':'Location weights'}</h2><p>${pinPower.length} of ${P.length} completed locations have estimates. Owner-occupied homes × median household income, divided across pins in each Census tract. Top-three coverage uses only estimated locations with measured local outcomes.</p>
 ${opportunities.length?'<h3>Largest shares outside the top 3</h3>'+opportunities.slice(0,5).map(p=>button('pin',p.id+' · '+pc(p.power),`data-id="${p.id}"`)).join(''):''}</section>`:''}
 ${D.ai?`<section><small>AI OVERVIEWS</small><h2>${answers.length} ${answers.length===1?'location':'locations'} with AI answers</h2><p>${esc(D.status)}</p>${answers.slice(0,10).map(p=>button('pin',p.id+' · '+ai(p),`data-id="${p.id}"`)).join('')}</section>`:''}
 ${D.adsMeasured?`<section><small>ADVERTISING</small><h2>${D.adCount} of ${D.adsMeasured} with paid results</h2><p>${P.filter(p=>p.above!=null).length?P.filter(p=>p.above>0).length+' of '+P.filter(p=>p.above!=null).length+' measured Finder placements had ads above the listing.':'No comparable Finder placements.'} Ad counts alone do not measure calls or bookings.</p>${D.adCount?button('filter','Show ad locations','data-id="paid"'):''}</section>`:''}
 ${history()}</div>`;
$('main').innerHTML=title+
 (single?'':`<div class="cards" style="--n:${cards.length}">${cards.map(c=>button('filter',`<small>${esc(c.label)}</small><div><b>${pct(c.count,c.denominator)}</b> ${c.count} of ${c.denominator}</div>`,`data-id="${c.id}" title="${esc(c.hint)}" ${c.count?'':'disabled'}`)).join('')}</div>`)+
 `<div class="insight"><span>${esc(D.status)}</span>${button('reset','Clear filter','id="clear" hidden')}</div>
 <div class="workspace ${single?'single':''}">${single?'':mapMarkup()}<section id="detail"></section></div>${extra}
 <section><div class="row"><h2>Location evidence</h2>${recordings.length>1?button('pair','Compare recordings'):''}</div><div id="list"></div></section>
 <footer>Private preview　·　${recordings.length} recordings　·　Observed results only</footer>`;
function chip(p,type){
 const rank=n=>[n,n<=3?'green':n<=5?'gold':n<=10?'orange':'red'];
 if(type==='ai')return p.shown===false?['–','gray']:p.included==null?['?','gray']:p.card?[p.card,'purple']:p.included?['✓','cyan']:['×','red'];
 if(type==='ads')return p.ads==null?['–','gray']:[p.ads.length,p.ads.length?'gold':'gray'];
 if(type==='web')return p.web?rank(p.web):[p.webKnown?'×':'–','gray'];
 if(type==='location')return [p.video?'▶':'·','cyan'];
 if(type==='rival'){
  const hit=p.rivals.includes(rival);
  return p.top===null||(!hit&&p.rivals.length<3)?['?','gray']:p.top?[hit?'Both':'You',hit?'cyan':'green']:[hit?'Rival':'–',hit?'purple':'gray'];
 }
 if(p.local.endsWith('onebox'))return [p.local==='own_onebox'?'Own':'1-Box','sky'];
 return p.rank?rank(p.rank):p.local==='outside'?['20+','red']:[p.top===null?'?':'–','gray'];
}
function draw(){
 if(single)return;
 const stage=$('.stage'), w=stage.clientWidth,h=stage.clientHeight;
 if(!w||!h)return;
 const size=Math.max(1,S.gridSize,...P.map(p=>Math.max(p.row,p.col)+1));
 const ratio=power?.69:1;
 const scale=Math.min(w/D.width,h/(D.height*ratio)),width=scale*D.width,height=scale*D.height*ratio;
 const shift=power?Math.min(h*.11,60):0;
 const spanX=Math.max(...P.map(p=>p.x))-Math.min(...P.map(p=>p.x));
 const spanY=Math.max(...P.map(p=>p.y))-Math.min(...P.map(p=>p.y));
 const spacing=Math.min(spanX?spanX*width/(size-1):Infinity,spanY?spanY*height/(size-1):Infinity);
 const diameter=Math.min(50,Math.max(10,spacing*(power?.42:.62)));
 const plane=$('.plane');
 Object.assign(plane.style,{width:width+'px',height:height+'px',top:h/2+shift+'px',backgroundImage:D.image?'url("'+D.image+'")':'none'});
 const lift=Math.min(shift*1.45,spacing*.83);
 const compare=layer==='compare';
 const keep=new Set(visible());
 $('#pins').innerHTML=P.map(p=>{
  const x=w/2+(p.x-.5)*width,y=h/2+shift+(p.y-.5)*height;
  const type=compare?(x<split*w/100?'local':'ai'):layer;
  const [v,color]=chip(p,type),[a,ac]=chip(p,'ai');
  const rise=power&&p.power!=null?lift*p.power/peak:0;
  const desc=p.id+' · Local '+top(p)+(D.ai?' · AI '+ai(p):'')+(power?' · Buying power '+pc(p.power):'');
  return `<button class="pin ${color} ${keep.has(p)?'':'dim'} ${p===selected?'chosen':''}" data-id="${p.id}" data-act="pin" title="${esc(desc)}" aria-label="${esc(desc)}" aria-pressed="${p===selected}" style="left:${x}px;top:${y-rise}px;--h:${rise}px;--size:${diameter}px;--font:${diameter*(String(v).length>2?.28:.42)}px;--delay:${order.indexOf(p)*700/P.length}ms;z-index:${Math.round(y)}"><i></i><b>${v}</b>${type==='dual'?`<em class="${ac}">${a}</em>`:''}</button>`;
 }).join('');
 $('#divider').hidden=!compare;
 if(compare)$('#divider').style.left=split+'%';
}
function detail(){
 const p=selected;
 const nav=!single?`<div>${button('prev','‹','aria-label="Previous location"')}${button('next','›','aria-label="Next location"')}</div>`:'';
 const video=p.video?`<div class="screen"><video playsinline controls preload="metadata" src="${esc(p.video)}"></video>${button('video','Expand recording ↗')}</div>`:'<div class="missing">No recording saved here</div>';
 $('#detail').innerHTML=`<div class="row"><h2>${p.id}</h2>${nav}</div><p>${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}</p>
 <div class="evidence">${video}<div>${metric('Local rank',top(p))}${p.panel?metric('Single business',p.panel):''}
 ${D.ai?metric('AI Overview',ai(p)):''}${peak&&!single?metric('Buying power',pc(p.power)):''}
 ${p.above!=null?metric('Finder ads above',p.above):''}${p.webKnown?metric('Organic',p.web?'#'+p.web:'Outside capture'):''}
 ${p.included&&p.site?metric('Website cited in AI','Yes'):''}
 ${p.quote?'<blockquote>'+esc(p.quote)+'</blockquote>':''}
 ${p.answer?'<details><summary>AI answer</summary>'+esc(p.answer)+'</details>':''}
 ${p.ads?.length?'<details><summary>Advertisers</summary>'+p.ads.map(a=>esc(a.name)+' · '+esc(a.where.replaceAll('_',' '))).join('<br>')+'</details>':''}
 ${p.rivals.length?'<details><summary>Local top three</summary>'+p.rivals.map(esc).join('<br>')+'</details>':''}
 ${p.websites.length?'<details><summary>Organic websites</summary>'+p.websites.map(esc).join('<br>')+'</details>':''}</div></div>`;
}
function render(){
 $('#clear').hidden=filter==='all';
 document.querySelectorAll('[data-act="filter"]').forEach(b=>b.setAttribute('aria-pressed',filter===b.dataset.id));
 if(!single){
  document.querySelectorAll('[data-layer]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.layer===layer));
  document.querySelectorAll('[data-step]').forEach(b=>b.setAttribute('aria-pressed',Number(b.dataset.step)===step));
  const bp=$('[data-act="power"]');if(bp)bp.setAttribute('aria-pressed',power);
  const play=$('[data-act="play"]');if(play)play.textContent=timer?'Ⅱ Pause':'▶ Replay';
  $('#choice').innerHTML=layer==='compare'?`<label>Local<input aria-label="Compare local and AI" type="range" value="${split}">AI</label>`:layer==='rival'?`<select aria-label="Choose competitor">${rivals.map((r,i)=>`<option value="${i}" ${r===rival?'selected':''}>${esc(r)}</option>`).join('')}</select>`:'';
  const key={dual:'Local rank · Small badge shows AI card position',compare:'Local rank on the left · AI results on the right',local:'Top 3 · 4–5 · 6–10 · 11–20+ · 1-Box = single business',ai:'Card position · ✓ included · × absent · – no overview · ? unread',ads:'Captured ads per location · – unavailable',web:'Organic position · × outside capture · – unavailable',rival:'You · Rival · Both · – neither · ? incomplete list',location:'▶ recording available'};
  $('#legend').textContent=(power?'Height = buying power · Flat = no estimate · ':'')+key[layer];
  draw();
 }
 detail();
 $('#list').innerHTML=visible().map(p=>button('pin',`<b>${p.id}</b> ${esc(top(p))}${D.ai?' · '+ai(p):''} ${p.video?'▶':''}`,`data-id="${p.id}"`)).join('');
}
function stop(){clearInterval(timer);timer=null;step=-1}
function choose(p){
 if(!filters[filter](p))filter='all';
 selected=p;render();
}
const player=$('#player');
function watch(pair){
 const a=selected.video?selected:recordings[0], b=recordings.find(p=>p!==a);
 if(!a)return;
 $('#detail video')?.pause();
 player.innerHTML=`<div class="row"><h2>${pair?'Compare recordings':'Recording · '+a.id}</h2>${button('close','Close ×')}</div><div class="clips">${(pair?[a,b]:[a]).map(p=>`<div><select aria-label="Recording">${recordings.map((q,i)=>`<option value="${i}" ${p===q?'selected':''}>${q.id} · ${esc(top(q))}</option>`).join('')}</select><video playsinline controls src="${esc(p.video)}"></video></div>`).join('')}</div>${pair?button('sync','Play together from start')+button('pause','Pause both'):''}<p role="status"></p>`;
 player.showModal();
}
player.addEventListener('close',()=>player.replaceChildren());
document.addEventListener('input',e=>{
 if(e.target.type==='range'){split=+e.target.value;draw()}
});
document.addEventListener('change',e=>{
 if(e.target.matches('#choice select')){rival=rivals[+e.target.value];draw()}
 if(e.target.matches('.clips select'))e.target.nextElementSibling.src=recordings[+e.target.value].video;
});
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-act]');if(!b)return;
 const {act,id}=b.dataset;
 if(act==='play'){
  if(timer)stop();
  else{filter='all';step=0;layer=stages[0];timer=setInterval(()=>{if(++step>=stages.length)stop();else layer=stages[step];render()},3400)}
  render();return;
 }
 if(act==='close'){player.close();return}
 if(act==='sync'||act==='pause'){
  const videos=[...player.querySelectorAll('video')];
  videos.forEach(v=>v.pause());
  if(act==='sync')Promise.all(videos.map(v=>{v.currentTime=0;return v.play()})).catch(()=>{videos.forEach(v=>v.pause());player.querySelector('p').textContent='Playback unavailable. Try each recording separately.'});
  return;
 }
 stop();
 if(act==='video'||act==='pair'){render();watch(act==='pair');return}
 if(act==='expand'){$('.workspace').classList.toggle('full');document.body.classList.toggle('locked')}
 if(act==='layer')layer=b.dataset.layer;
 if(act==='stage'){step=+b.dataset.step;layer=stages[step]}
 if(act==='power')power=!power;
 if(act==='filter'||act==='reset'){
  filter=act==='reset'||filter===id?'all':id;
  const prefer={shown:'ai',included:'ai',coverage:'ai',paid:'ads',web:'web',reach:'dual'}[filter]||'local';
  if(layers.some(([k])=>k===prefer))layer=prefer;
  choose(visible()[0]||P[0]);$('.workspace').scrollIntoView({block:'nearest'});return;
 }
 if(act==='pin'){
  choose(P.find(p=>p.id===id));
  if(!b.closest('#pins')||window.innerWidth<800)$('#detail').scrollIntoView({block:'nearest'});
  return;
 }
 if(act==='prev'||act==='next'){const ps=visible();choose(ps[(ps.indexOf(selected)+(act==='prev'?-1:1)+ps.length)%ps.length]);return}
 render();
});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!player.open&&$('.workspace.full'))$('[data-act=expand]').click()});
if(!single){new ResizeObserver(draw).observe($('.stage'));$('#pins').classList.add('intro');setTimeout(()=>$('#pins')?.classList.remove('intro'),1150)}
render();
})();
