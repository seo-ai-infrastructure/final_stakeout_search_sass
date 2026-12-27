import {rankLabel,places} from './rankingWins.mjs';

export const duration=18;
const white='#f7faff',mint='#62f2b6',muted='#acbdd3',dim='#7e93ae',navy='#090f1c';
const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const unit=x=>Math.min(1,Math.max(0,x));
const ease=x=>1-(1-unit(x))**3;
const box=(x,y,w,h,r,c,op=1,edge='none')=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${c}" opacity="${op}" stroke="${edge}" stroke-width="2"/>`;
const circle=(x,y,r,c,edge='none',w=2,opacity=1)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${c}" stroke="${edge}" stroke-width="${w}" opacity="${opacity}"/>`;
const label=(s,x,y,size,color=white,anchor='middle',max=910,weight=700,spacing=0)=>{
  const width=Array.from(String(s)).reduce((sum,c)=>sum+(/[il I.,’']/u.test(c)?.32:/[MW@%\u3000-\uffff]/u.test(c)?.97:/[A-Z0-9]/.test(c)?.72:.62),0);
  size=Math.min(size,(max-spacing*String(s).length)/Math.max(width,1));
  return `<text x="${x}" y="${y}" text-anchor="${anchor}" font-size="${size}" fill="${color}" font-weight="${weight}" letter-spacing="${spacing}">${esc(s)}</text>`;
};
const arrow=(x,y,k,color=mint)=>`<path transform="translate(${x} ${y}) scale(${k})" d="M-48 0H48M10 -38L48 0L10 38" fill="none" stroke="${color}" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/>`;
const group=(opacity,y,svg)=>`<g opacity="${unit(opacity)}" transform="translate(0 ${y})">${svg}</g>`;
const split=s=>{
  if(s.length<=30)return [s];
  const mid=s.length/2;
  let best=0;
  for(let i=0;i<s.length;i++)if(s[i]===' '&&Math.abs(mid-i)<Math.abs(mid-best))best=i;
  return best?[s.slice(0,best),s.slice(best+1)]:[s];
};

// Place the chart and the map in the same coordinate system, even for non-square grids.
export function layout(c,aspect){
  const pts=c.pairs.map(({p})=>p);
  const xs=pts.map(p=>p.x),ys=pts.map(p=>p.y);
  const lx=Math.min(...xs),rx=Math.max(...xs),ty=Math.min(...ys),by=Math.max(...ys);
  const width=Math.min(860/Math.max(rx-lx,.14),694*aspect/Math.max(by-ty,.14));
  const height=width/aspect;
  const x=540-width*(rx+lx)/2,y=1035-height*(ty+by)/2;
  const pos=p=>[x+width*p.x,y+height*p.y];
  const radius=Math.max(10,Math.min(54,195/Math.max(1,c.now.gridSize)));
  return {x,y,width,height,pos,radius};
}

function chart(c,t,geom){
  const {pos,radius:r}=geom;
  const won=new Set(c.wins.map(w=>w.p.key));
  const intro=t<4.2,transition=unit((t-5.25)/2.6),wipe=1080*transition;
  let out='';
  for(const {p,was} of c.pairs){
    const [x,y]=pos(p),picked=p.key===c.hero.p.key;
    const active=intro?picked:won.has(p.key);
    const now=intro||x<=wipe;
    const pin=now?p:was;
    const number=c.mode==='ai'?(pin.ai?'Yes':'No'):p.review||was.review?'—':rankLabel(pin);
    const wave=intro?0:Math.max(0,1-Math.abs(x-wipe)/120);
    const size=r*(1+.22*wave+(intro&&picked?.32:0));
    const hit=active&&now;
    const fill=hit?mint:active?'#ffc36b':'#172335';
    const ink=active?navy:'#d0dae8';
    const edge=hit?'#dcfff3':active?'#ffe6b7':'#6d809b';
    if(hit){
      const cycle=(t*.76+p.row*.07)%1;
      out+=circle(x,y,size*(1.16+.72*cycle),'none',mint,4,.74*(1-cycle));
    }
    const value=number;
    out+=circle(x,y,size,fill,edge,active?4:2,active?1:.85)
      +label(value,x,y+size*.29,size*.86,ink,'middle',size*1.72);
  }
  if(transition>0&&transition<1)out+=box(wipe-20,580,40,899,0,mint,.15)+box(wipe-2,580,4,899,0,mint);
  return out;
}
function ledger(c,t){
  const items=c.wins.slice(0,4);
  let out=box(55,637,970,813,46,'#0b1423',.96,'#2c4056');
  out+=label('LOCATION',119,721,26,muted,'start',320,700,3)
      +label('BEFORE',491,721,26,muted,'middle',165,700,2)
      +label('AFTER',772,721,26,mint,'middle',160,700,2);
  const grid=Math.max(1,c.now.gridSize);
  items.forEach(({p,was},i)=>{
    const show=ease((t-9.5-i*.46)/.43);
    const y=835+i*158+(4-items.length)*65;
    let row=box(103,y-77,872,2,1,'#29394e');
    const spacing=Math.min(17,85/grid);
    for(const {p:q} of c.pairs){
      const win=p.key===q.key;
      row+=circle(153+(q.col-(grid-1)/2)*spacing,y+(q.row-(grid-1)/2)*spacing,spacing*(win?.48:.23),win?mint:'#52637a');
    }
    row+=label(p.key,224,y+15,40,white,'start',159)+label(c.mode==='ai'?'No':rankLabel(was),491,y+18,57,muted,'middle',170)
       +arrow(625,y,.48)+box(681,y-49,182,98,26,'#153f39')+label(c.mode==='ai'?'Yes':rankLabel(p),772,y+19,58,mint,'middle',161);
    out+=group(show,30*(1-show),row);
  });
  if(c.wins.length>4)out+=label('+ '+places(c.wins.length-4)+' also moved up',540,1412,30,muted);
  return out;
}

// For a coverage win keep every matched position visible. The sweep uses only
// the actual before/after ranks and the ledger lists each new top-three location.
function coverageGrid(c,t,g){
  const before=t>=4.2&&t<8.15;
  const progress=before?unit((t-5.75)/2.4):1;
  const sweep=progress*1100-10;
  const gained=new Set(c.wins.map(w=>w.p.key));
  const r=g.radius*1.16;
  let out='';
  const lines=new Map();
  for(const {p} of c.pairs)lines.set(p.key,g.pos(p));
  for(const {p} of c.pairs){
    const [x,y]=g.pos(p);
    for(const key of ['R'+(p.row+1)+'C'+(p.col+2),'R'+(p.row+2)+'C'+(p.col+1)]){
      const other=lines.get(key);
      if(other)out+=`<path d="M${x} ${y}L${other[0]} ${other[1]}" stroke="#acd8ed" stroke-opacity=".22" stroke-width="2" stroke-dasharray="6 9"/>`;
    }
  }
  for(const {p,was} of c.pairs){
    const [x,y]=g.pos(p), after=x<sweep;
    const pin=after?p:was;
    const top=pin.kind==='own_onebox'||pin.kind==='ranked'&&pin.local<=3;
    const gainedHere=gained.has(p.key)&&after;
    const phase=(t*.68+p.row*.07+p.col*.045)%1;
    const pulse=before&&progress>0?Math.max(0,1-Math.abs(x-sweep)/118):0;
    const size=r*(1+.19*pulse);
    if(gainedHere)out+=circle(x,y,size*(1.08+.5*phase),'none',mint,4,.85*(1-phase));
    out+=circle(x,y,size+6,navy,'none',0,.78)+circle(x,y,size,top?(gainedHere?'#80ffcb':'#117253'):'#6e391b',top?mint:'#ffb369',3)
      +label(rankLabel(pin),x,y+size*.29,size*.85,gainedHere?navy:white,'middle',size*1.64);
  }
  if(progress>0&&progress<1)out+=box(sweep-20,592,40,883,0,mint,.14)+box(sweep-2,592,4,883,0,mint);
  return out;
}
function coverageLedger(c,t){
  const rows=c.wins.slice(0,8);
  const cols=rows.length>4?2:1;
  const per=Math.ceil(rows.length/cols);
  const top=1030-(per-1)*87;
  let out='';
  rows.forEach(({p,was},i)=>{
    const x=cols===1?540:310+460*Math.floor(i/per),y=top+i%per*174;
    const show=ease((t-9.45-i*.17)/.42);
    out+=group(show,24*(1-show),
      box(x-216,y-74,432,148,22,'#101f31',.98,'#354960')+
      label(p.key,x,y-22,29,muted,'middle',250,700,2)+
      label(rankLabel(was),x-100,y+43,55,white,'middle',148)+arrow(x,y+22,.46)+
      label(rankLabel(p),x+102,y+43,58,mint,'middle',140));
  });
  if(c.wins.length>8)out+=label('+ '+places(c.wins.length-8)+' also entered the top 3',540,1440,28,muted);
  return out;
}

export function frame(c,t,g,brand,credit){
  if(!c.hero)throw Error('A verified ranking gain is required');
  const {hero,now,wins}=c;
  const chapter=t<4.2?0:t<9.35?1:t<14?2:3;
  const since=t-[0,4.2,9.35,14][chapter],left=[4.2,9.35,14,18][chapter]-t;
  const show=Math.min(ease((since+(chapter===0?.22:0))/.45),chapter===3?1:unit(left/.2));
  let header=box(0,0,1080,1920,0,'url(#shade)');
  header+=box(90,145,10,39,5,/^#[0-9a-f]{6}$/i.test(brand.color)?brand.color:'#eb383f');
  header+=label(brand.name||'Stakeout Search',120,177,34,white,'start',452)
    +label(c.city,976,177,32,'#c3d3e7','end',365)
    +label(chapter===1&&t<6.95&&c.old.recordedBusiness&&!c.old.oneName?c.old.recordedBusiness:now.targetBusiness,540,291,63,white,'middle',890);
  const words=split(now.keyword);
  header+=box(83,330,914,words.length===1?103:139,48,'#162235',.99,'#344459');
  header+=circle(141,words.length===1?377:395,17,'none',muted,5)
    +`<path d="m154 ${words.length===1?390:408} 14 14" stroke="${muted}" stroke-width="5" stroke-linecap="round"/>`;
  words.forEach((w,i)=>{header+=label(w,194,words.length===1?397:389+i*51,45,white,'start',756)});
  let body='',title='',sub='';
  if(c.mode==='market'){
    const percent=n=>+(100*n/c.pairs.length).toFixed(1)+'%';
    if(chapter===2){
      body+=label(places(wins.length)+' entered the top 3',540,570,63,mint)
        +coverageLedger(c,t)+label('Local ranking gains',540,1560,66,white);
      title='Same keyword · Same '+places(c.pairs.length);
    }else{
      const comparing=chapter===1,changing=comparing&&t>=5.75&&t<8.15, earlier=comparing&&t<5.75;
      const stat=changing?c.stat:earlier?percent(c.start):comparing?percent(c.end):c.stat;
      const first=c.pairs.filter(x=>x.p.kind==='own_onebox'||x.p.local===1).length;
      const headline=comparing?(changing?'Local top 3 coverage':earlier?c.from:c.to):chapter===3&&c.full?'Top 3 across the grid':'Local top 3 coverage';
      body+=label(headline,540,563,73,earlier?white:mint)+coverageGrid(c,t,g)
        +label(stat,540,1579,125,earlier?white:mint,'middle',865);
      title=chapter===3&&first?'Ranked #1 at '+first+' of '+places(c.pairs.length):
        changing||!comparing?c.start+' → '+c.end+' of '+places(c.pairs.length)+' in the top 3':
        'Top 3 at '+(earlier?c.start:c.end)+' of '+places(c.pairs.length);
    }
  }else if(chapter===0||chapter===3){
    const back=chapter===3;
    const eased=ease(since/.8);
    body+=chart(c,back?8.5:since,g);
    if(c.stat){
      body+=label(c.headline,540,573,76,mint)+label(c.stat,540,1580,104,mint);
      title=c.opponent?'Ahead of '+c.opponent:c.mode==='market'?c.detail:back?c.detail:c.summary;
    }else if(!back||c.end<=c.start){
      body+=label(back?places(wins.length)+' moved up':c.headline,540,573,77,mint)
         +label(rankLabel(hero.was),323,1591,148,white,'middle',328)
         +arrow(530+13*eased,1536,.96)
         +group(ease((since+.12)/.5),26*(1-eased),label(rankLabel(hero.p),756,1591,164,mint,'middle',332));
      title=back?c.coverage:'Local rank at '+hero.p.key;
    }else{
      body+=label(places(wins.length)+' moved up',540,573,73,mint)
        +label('LOCAL TOP 3',540,1489,30,muted,'middle',600,700,4)
        +label(c.start+' / '+c.n,330,1592,84,white,'middle',356)+arrow(540,1560,.68,c.end>c.start?mint:muted)
        +label(c.end+' / '+c.n,750,1592,84,c.end>c.start?mint:white,'middle',356);
      title=c.start===c.end?'Top 3 coverage held steady':'Top 3 coverage across matched locations';
    }
  }else if(chapter===1){
    const after=t>=7.85,changing=t>5.25&&!after;
    const count=wins.filter(w=>g.pos(w.p)[0]<=1080*unit((t-5.25)/2.6)).length;
    body+=label(changing?(c.mode==='ai'?'In the AI answer':'Local rankings'):after?c.to:c.from,540,570,73,after?mint:white)
      +chart(c,t,g)
      +label(changing?count+(c.mode==='ai'?' gained':c.mode==='power'?' entered top 3':' moved up'):after?'After':'Before',540,1591,108,after||changing?mint:white);
    title=c.mode==='ai'?'Matched, readable AI answers':c.pairs.length===1?'Same keyword and location':'Same keyword, same '+places(c.pairs.length);
  }else{
    body+=label(c.mode==='ai'?'New AI inclusions':['power','market'].includes(c.mode)?'New top 3 locations':c.opponent?'Passed '+c.opponent:places(wins.length)+' moved up',540,573,74,mint)
      +ledger(c,t)+label(c.mode==='ai'?'AI visibility gains':'Local ranking gains',540,1572,68,white);
    title='Google mobile search';
  }
  sub=label(title,540,1673,38,'#d4e2f4','middle',865)
    +label(c.from+'   →   '+c.to,540,1742,34,muted,'middle',884,400);
  const progress=[0,4.2,9.35,14,18];
  for(let i=0;i<4;i++){
    const x=90+i*227;
    header+=box(x,104,218,6,3,'#354354')+box(x,104,218*unit((t-progress[i])/(progress[i+1]-progress[i])),6,3,mint);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1920" viewBox="0 0 1080 1920" font-family="Inter,Arial,sans-serif">
  <defs><linearGradient id="shade" x1="0" y1="0" x2="0" y2="1">${[[0,1],[.27,1],[.36,.19],[.71,.19],[.78,1],[1,1]].map(([k,o])=>`<stop offset="${k}" stop-color="${navy}" stop-opacity="${o}"/>`).join('')}</linearGradient></defs>${header}${group(show,24*(1-show),body+sub)}${label(credit?.includes('Coordinates only')?'Google mobile search · Scan coordinates':credit||'',540,1844,19,'#8095ae','middle',920,400)}</svg>`;
}
