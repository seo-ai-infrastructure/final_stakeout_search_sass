"use strict";
const el = (id) => document.getElementById(id);
const shapes = {
 building:'<path d="M3 21h18M5 21V5l9-2v18m0-14h5v14M8 8h2m-2 4h2m-2 4h2"/>',
 users:'<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2m1-15a3 3 0 0 1 0 6m1 3a5.5 5.5 0 0 1 4 5v1"/>',
 queue:'<path d="M3 14 6.5 5h11l3.5 9v5H3z"/><path d="M3 14h5l2 3h4l2-3h5"/>',
 board:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16m6-16v16M5 8h2m4 0h2m4 0h2"/>',
 office:'<path d="m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10"/>',
 signal:'<path d="M4 19v-3m5 3v-7m5 7V8m5 11V4"/>',
 hash:'<path d="m10 3-4 18m12-18-4 18M4 9h17M2 15h17"/>',
 pulse:'<path d="M2 12h4l3-8 5 16 3-8h5"/>',
 play:'<path d="m7 4 13 8-13 8z"/>',pause:'<path d="M8 5v14m8-14v14"/>',
 briefcase:'<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V4h8v3m-13 6h18m-11 0v2h4v-2"/>',
 close:'<path d="m6 6 12 12M18 6 6 18"/>',settings:'<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="9" cy="6" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="8" cy="18" r="2"/>',
 chevron:'<path d="m9 5 7 7-7 7"/>',user:'<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',

 target:'<circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.7"/><path d="M12 1v5m6 6h5M12 18v5M1 12h5"/>',
 lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
 layers:'<path d="m12 3 9.5 5L12 13 2.5 8Zm-8.5 9.5L12 17l8.5-4.5M3.5 17l8.5 4.5 8.5-4.5"/>',
 desk:'<rect x="3" y="3" width="18" height="13" rx="2"/><path d="M12 16v4m-5 0h10"/>',
 grid:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
 phone:'<rect x="6.5" y="2" width="11" height="20" rx="2.7"/><path d="M11 5h2m-2 14h2"/>',
 pointer:'<path d="m4 3 6 17 2.8-7.2L20 10Z"/>',
 file:'<path d="M5 2.5h9l5 5v14H5Z"/><path d="M14 3v5h4M8 12h8m-8 4h6"/>',
 pin:'<path d="M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.5"/>',
 back:'<path d="m14 7-5 5 5 5"/>',check:'<path d="m4.5 12 5 5L20 6.5"/>',
 list:'<path d="M9 6h12M9 12h12M9 18h12"/><circle cx="4" cy="6" r=".8"/><circle cx="4" cy="12" r=".8"/><circle cx="4" cy="18" r=".8"/>',
 clip:'<rect x="6" y="5" width="14" height="16" rx="2"/><rect x="9" y="2.5" width="8" height="5" rx="1"/>',
 clock:'<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
 download:'<path d="M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4"/>',
 external:'<path d="M14 3h7v7m0-7L11 13m-1-8H4v15h15v-6"/>',
 copy:'<rect x="8" y="8" width="12" height="13" rx="2"/><path d="M15 5V3H3v13h2"/>',
 sparkle:'<path d="m12 2 2.8 7.2L22 12l-7.2 2.8L12 22l-2.8-7.2L2 12l7.2-2.8Z"/>'
};
window.officeIcons = (name,size=18) => '<svg aria-hidden="true" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">'+(shapes[name]||shapes.file)+'</svg>';
window.officeEsc = (s) => String(s ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icon=window.officeIcons;
const escape = window.officeEsc;
const palette = {
  'data-scientist':['#b78466','#362b29','#deece9','glasses'],cro:['#cc967b','#564032','#f1e8d6','long'],
  manager:['#bb8c72','#302d29','#e0e8dd','crop'], analyst:['#e0a783','#392922','#efe0c9','long'],
  strategist:['#bd8868','#383129','#eff0d9','glasses'], researcher:['#b47b5d','#342925','#e7dcec','bun'],
  reporter:['#d7a585','#604837','#dce7e3','crop'], 'ops-manager':['#a57155','#30271f','#dfe7dd','glasses'],
  fleet:['#d49b7a','#342e2a','#dce8eb','crop'],briefing:['#ad7b59','#32291f','#e5dfe9','beard'],
  success:['#db9f7f','#302b29','#efe3d0','bun'],growth:['#c68c6d','#563b33','#ebddd9','long']
};
function portrait(p,size=44) {
 const [skin,hair,bg,style]=palette[p.id]; const glasses=style==='glasses'; const long=style==='long'||style==='bun';
 const haircut=style==='bun'?'<path d="M18 5h5v2h2v5h-7z"/>' : '';
 const back=long?'<path d="M6 13h5v12H7zM21 12h4v13h-4z"/>' : '';
 const fringe=long?'M8 13V9h3V7h10v2h3v5h-3v-2h-3v-2h-3v2h-4v2z':'M8 13V9h2V7h4V6h6v2h3v2h1v4h-3v-3h-9v2z';
 const specs=glasses?'<path d="M9 14h6v4H9zm8 0h6v4h-6zm-2 1h2" fill="none" stroke="#4c453a" stroke-width="1"/>':'';
 return '<svg aria-hidden="true" class="employee-avatar" width="'+size+'" height="'+size+'" viewBox="0 0 32 32" shape-rendering="crispEdges"><rect width="32" height="32" rx="5" fill="'+bg+'"/><path fill="#5d635a" opacity=".11" d="M0 26h32v6H0z"/><g fill="'+hair+'">'+back+haircut+'</g><path fill="'+p.color+'" d="M4 32v-4h2v-3h5v-2h10v2h5v3h2v4z"/><path d="M11 24h3l2 3 2-3h3l-2 5h-6z" fill="#f7f3e9" opacity=".75"/><path fill="'+skin+'" d="M13 20h6v5h-6zM9 11h14v6h-2v3h-2v2h-6v-2h-2v-3H9z"/><path fill="'+hair+'" d="'+fringe+'"/><path fill="#3d302a" d="M12 15h1v1h-1zm7 0h1v1h-1z"/><path fill="#9d5c50" d="M15 19h3v1h-3z"/>'+specs+(style==='beard'?'<path fill="'+hair+'" d="M11 17h1v2h2v1h4v-1h2v-2h1v4h-2v2h-6v-2h-2z"/>':'')+'</svg>';
}
const stateKey='stakeout.office.v2.team';
function readState(){try{const v=JSON.parse(localStorage.getItem(stateKey)||'{}');return v&&typeof v==='object'?v:{}}catch{return {}}}
let saved=readState(),filterMode='floor',activeOwner=null,returnTo=null,opener=null,focusTick=0;
const savedMode=saved.currentOffice==='ops'?'ops':'agency';
const dlg=el('workspace-dialog');
const site = {
 mode:savedMode,
 people:()=>window.OFFICES[site.mode].people,
 person:id=>site.people().find(p=>p.id===id),
 state(id){const p=site.person(id);return p?{decision:p.approval?'pending':undefined,permission:p.defaultPermission,engine:p.engine,note:'',...saved[site.mode]?.[id]}:{}},
 update(id,patch){if(!site.person(id))return;saved[site.mode]??={};saved[site.mode][id]={...saved[site.mode][id],...patch};persist();renderOverview(false)},
 icons:icon,esc:escape,avatar:portrait,selectOwner(id){activeOwner=id;paintSelection()},
 modal,close:closePanel,openEvidence:(index,back)=>window.OfficeEvidence.openPin(index,back||closePanel),
 openGrid:(back)=>window.OfficeEvidence.openMap('pack',back||closePanel),isModalOpen:()=>dlg.open
};
window.TeamOffice=site;
window.officeDialog=({eyebrow,title,content,returnTo,backLabel})=>modal({eyebrow,title,html:content,back:returnTo,backLabel});
window.officeDesk=()=>window.StaffUI.openDesk(site.mode==='agency'?'analyst':'briefing');
function persist(){try{localStorage.setItem(stateKey,JSON.stringify(saved))}catch{}}
function modal({eyebrow,title,html,back,backLabel,variant}){
 returnTo=typeof back==='function'?back:null;
 dlg.classList.toggle('side-drawer',variant==='drawer');
 el('dialog-back').innerHTML=icon('back',16)+escape(backLabel||(returnTo?'Back':'Office floor'));
 el('dialog-eyebrow').textContent=eyebrow||'';el('dialog-title').textContent=title;el('dialog-content').innerHTML=html;
 if(!dlg.open){opener=document.activeElement;dlg.showModal();document.body.style.overflow='hidden'}
 dlg.querySelector('.dialog-scroll').scrollTop=0;cancelAnimationFrame(focusTick);focusTick=requestAnimationFrame(()=>el('dialog-title').focus({preventScroll:true}));
}
function closePanel(){if(dlg.open)dlg.close()}
dlg.addEventListener('close',()=>{document.body.style.overflow='';if(opener?.isConnected)opener.focus({preventScroll:true});else el('needs-button').focus({preventScroll:true});opener=null});
el('dialog-back').addEventListener('click',()=>returnTo?returnTo():closePanel());el('dialog-close').addEventListener('click',closePanel);
dlg.addEventListener('click',e=>{if(e.target!==dlg)return;const r=dlg.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closePanel()});
const statuses={working:'Working',review:'Needs you',ready:'Ready',approved:'Signed off',changes:'Revising'};
function stateKind(p){const d=site.state(p.id).decision;return d==='approved'||d==='changes'?d:p.status}
function badge(p){const kind=stateKind(p);return '<span class="emp-status '+kind+'"><i></i>'+statuses[kind]+'</span>'}
const stationPositions={
 agency:[[45.7,35],[24.4,46],[79,59],[31,62],[52,76],[60.2,46.5],[54,60.3]],
 ops:[[43.7,35],[23.1,46],[71.9,53],[30.2,64],[60.7,68]]
};
function floor(){
 const stations=site.people().map((p,i)=>{
  const [x,y]=stationPositions[site.mode][i];return '<button class="hotspot" data-desk="'+p.id+'" style="--x:'+x+'%;--y:'+y+'%;--seat:'+p.color+'" aria-label="Open '+escape(p.name)+'’s desk, '+escape(p.role)+'" title="'+escape(p.role)+'"><span class="spot-label"><i></i>'+escape(p.name.split(' ')[0])+'</span><span class="spot-stem"></span></button>';
 }).join('');
 return '<div class="floor-surface"><div class="floor-drawing"><img width="1000" height="580" alt="Office floor with individual workstations and clickable employee desks" src="'+site.mode+'-floor.svg">'+stations+'</div></div>';
}
function bucket(p){const k=stateKind(p);return k==='review'?'review':k==='ready'||k==='approved'?'ready':'working'}
function board(){
 return '<div class="board-surface">'+[['working','In progress'],['review','Needs you'],['ready','Ready']].map(([key,label])=>{
  const people=site.people().filter(p=>bucket(p)===key);
  return '<div class="board-col"><div class="board-label"><i class="board-dot '+key+'"></i>'+label+'<small>'+people.length+'</small></div>'+ (people.length?people.map(p=>'<button data-desk="'+p.id+'" class="task-tile"><span>'+escape(p.shortRole)+'</span><strong>'+escape(p.task)+'</strong><div>'+portrait(p,25)+escape(p.name)+'</div></button>').join(''):'<p class="empty-col">No work here.</p>')+'</div>';
 }).join('')+'</div>';
}
function roster(){return site.people().map(p=>'<button class="employee-row" data-desk="'+p.id+'">'+portrait(p,43)+'<span class="employee-info"><strong>'+escape(p.name)+'</strong><small>'+escape(p.role)+'</small></span>'+badge(p)+'</button>').join('')}
function outputCards(){
 const ids=site.mode==='agency'?['data-scientist','cro','reporter']:['fleet','success','growth'];
 const visual=site.mode==='agency'?['pulse','board','file']:['signal','queue','file'];
 return ids.map((id,i)=>{const p=site.person(id);return '<button data-product="'+p.id+'" class="work-card" style="--seat:'+p.color+'"><span class="work-icon">'+icon(visual[i],20)+'</span><span class="work-txt"><small>'+escape(p.name)+' · '+escape(p.shortRole)+'</small><strong>'+escape(p.outputTitle)+'</strong></span></button>'}).join('');
}
function paintSelection(){
 document.querySelectorAll('#workspace-view [data-desk],#directory [data-desk]').forEach(b=>b.classList.toggle('replay-owner',!!activeOwner&&b.dataset.desk===activeOwner));
}
function renderView(){
 el('workspace-view').innerHTML=filterMode==='floor'?floor():board();el('floor-title').textContent=filterMode==='floor'?'Office floor':'Work board';
 document.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.view===filterMode)));paintSelection();
}
function renderOverview(change){
 const agency=site.mode==='agency';el('employee-count').textContent=site.people().length;el('directory').style.setProperty('--team-size',site.people().length);el('office-name').innerHTML=(agency?'Agency office':'Internal operations')+'<span>.</span>';
 el('office-description').textContent=agency?'Follow seven specialists from local visibility and traffic to qualified leads.':'Follow the team behind Stakeout’s fleet, research, onboarding, and content.';
 document.title=(agency?'Agency Office':'Internal Operations')+' · Stakeout Search';
 document.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.mode===site.mode)));
 const count=site.people().filter(p=>site.state(p.id).decision==='pending').length;el('pending-count').textContent=count;el('needs-button').setAttribute('aria-label','Needs you, '+count+' pending decision'+(count===1?'':'s'));
 el('directory').innerHTML=roster();
 el('roster-footer').innerHTML='<span>'+icon('pointer',15)+' Select a teammate to open their desk</span>';
 el('work-cards').innerHTML=outputCards();renderView();
 if(change)window.HandoffUI.mount();
}
function switchOffice(mode){
 if(!['agency','ops'].includes(mode)||site.mode===mode)return;
 window.HandoffUI.reset();activeOwner=null;site.mode=mode;saved.currentOffice=mode;persist();renderOverview(true);
}
document.addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b)return;
 if(b.hasAttribute('data-mode'))switchOffice(b.dataset.mode);
 if(b.hasAttribute('data-view')){filterMode=b.dataset.view;renderView()}
 if(b.hasAttribute('data-desk'))window.StaffUI.openDesk(b.dataset.desk);
 if(b.hasAttribute('data-product'))window.StaffUI.openDesk(b.dataset.product,undefined,'output');
 if(b.dataset.nav==='approvals')window.StaffUI.openApprovals();
 if(b.dataset.nav==='evidence')site.openGrid();
});
document.querySelectorAll('[data-icon]').forEach(i=>{i.innerHTML=icon(i.dataset.icon,17)});
renderOverview(true);
