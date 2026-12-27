import {comparisons,rankLabel,places} from './rankingWins.mjs';
import {signals,aiRead,normalize} from './signals.mjs';

export const scenes=[0,2,5,8,11,15],seconds=18;
const ranked=p=>p.kind==='ranked'&&Number.isInteger(p.local)&&p.local>0&&p.local<=20;
const local=p=>ranked(p)||(p.kind==='outside'&&p.local==null);
const top=p=>ranked(p)&&p.local<=3;
const box=p=>p.kind==='own_onebox';
const panel=p=>box(p)||p.kind==='other_onebox';
const pct=(n,d)=>+(100*n/d).toFixed(1)+'%';
const url=p=>/^\/api\/proof\/[\w-]+\?kind=video$/.test(p.video||'')?p.video.replace('?kind=video','/reel'):null;
const sharedCurrent=/^(\/api\/proof\/[\w-]+)\?kind=video&share=([a-f0-9]{48})$/;
const sharedPrior=/^\/api\/proof\/[\w-]+\/reel\?share=([a-f0-9]{48})&clip=[a-f0-9]{64}$/;
const hasFilm=pair=>!!((url(pair.p)&&url(pair.was))||(sharedCurrent.test(pair.p.video)&&sharedPrior.test(pair.was.reel)));
const prioritise=(a,b)=>Number(b.p.local===1)-Number(a.p.local===1)||
 Number(hasFilm(b))-Number(hasFilm(a))||(b.change??0)-(a.change??0)||a.p.key.localeCompare(b.p.key);

// Never convert a single-business panel, an unreadable answer, or a missing
// rank into a numeric rank gain. Each story uses its own matched denominator.
export function optionsFor(c){
 const pairs=c.pairs.filter(({p,was})=>!p.review&&!was.review);
 const ranks=pairs.filter(({p,was})=>local(p)&&local(was));
 const gains=c.wins.filter(({p,was})=>local(p)&&local(was)).sort(prioritise);
 const entries=gains.filter(({p,was})=>top(p)&&!top(was));
 const modes=[];
 function add(mode,label,score,matched,wins,qualifies,metric,extra={}){
   if(!wins.length)return;
   const count=key=>matched.filter(x=>qualifies(x[key])).length;
   const start=count('was'),end=count('p');
   const story={mode,label,score,matched,wins,qualifies,metric,start,end,...extra};
   if(story.requireGrowth&&end<=start)return;
   modes.push(story);
 }
 const n=ranks.length;
 const full=n===c.pairs.length&&ranks.every(x=>top(x.p));
 const numeric=ranks.filter(x=>ranked(x.was)&&ranked(x.p));
 const numericGains=gains.filter(x=>ranked(x.was));
 const rankWins=numericGains.length?numericGains:gains;
 const toFirst=rankWins.filter(x=>x.p.local===1);
 const marketGain=ranks.filter(x=>top(x.p)).length-ranks.filter(x=>top(x.was)).length;
 add('market','Top 3 coverage',full&&n>1?100:marketGain>=3?84:54,ranks,entries,top,'in the top 3',{requireGrowth:true});
 add('rank',toFirst.length?'Reached #1':'Ranking gains',toFirst.length?80:40,numericGains.length?numeric:ranks,rankWins,
   toFirst.length?p=>p.local===1:top,toFirst.length?'ranked #1':'in the top 3');
 add('breakthrough','Top 3 breakthrough',64,ranks,entries,top,'in the top 3');
 const panels=pairs.filter(x=>panel(x.was)&&panel(x.p));
 add('box','1-Box takeover',77,panels,panels.filter(x=>!box(x.was)&&box(x.p)),box,'owned 1-Boxes');
 if(c.now.trackAiOverviews!==false){
   const answers=pairs.filter(x=>aiRead(x.p)&&aiRead(x.was));
   add('ai','AI visibility',60,answers,answers.filter(x=>x.p.ai&&!x.was.ai),p=>p.ai,'AI inclusions');
 }
 const aliases=new Set([c.now.targetBusiness,c.now.recordedBusiness,c.old.recordedBusiness].filter(Boolean).map(normalize));
 for(const rival of signals(c).rivals){
   if(aliases.has(normalize(rival.name)))continue;
   const wins=rival.wins.filter(x=>ranks.includes(x)).sort(prioritise);
   add('rival:'+normalize(rival.name),'Passed '+rival.name,wins.some(w=>w.p.local===1)?86:56,
    ranks,wins,top,'in the top 3',{opponent:rival.name});
 }
 const weighted=ranks.filter(x=>Number.isFinite(x.p.power)&&x.p.power>0);
 const weight=key=>weighted.reduce((sum,x)=>sum+(top(x[key])?x.p.power:0),0);
 const total=weighted.reduce((sum,x)=>sum+x.p.power,0);
 const weightedWins=entries.filter(e=>Number.isFinite(e.p.power)&&e.p.power>0).sort((a,b)=>b.p.power-a.p.power);
 if(total&&weight('p')>weight('was')&&pct(weight('p'),total)!==pct(weight('was'),total)){
   add('power','Top 3 buying power',35,weighted,weightedWins,top,'in the top 3',
     {percent:[pct(weight('was'),total),pct(weight('p'),total)]});
 }
 return modes.sort((a,b)=>b.score-a.score||b.wins.length-a.wins.length);
}

export function planReels(scan,history,zone){
 const list=comparisons(scan,history,zone).map(c=>({c,choices:optionsFor(c)}));
 const best=list.filter(x=>x.choices.length).sort((a,b)=>Number(b.c.recent)-Number(a.c.recent)||
   b.choices[0].score-a.choices[0].score||b.choices[0].wins.length-a.choices[0].wins.length||
   b.choices[0].end-b.choices[0].start-(a.choices[0].end-a.choices[0].start))[0];
 return {list,best:best||list.at(-1)};
}

export function footageFor(pair,shared,privacy){
 if(privacy.hideName||privacy.hideKeyword)return null;
 if(!shared){
   const paths=[url(pair.was),url(pair.p)];
   if((pair.was.video&&!paths[0])||(pair.p.video&&!paths[1]))return null;
   return paths.some(Boolean)?paths:null;
 }
 const current=sharedCurrent.exec(pair.p.video),prior=sharedPrior.exec(pair.was.reel);
 if(current&&prior&&current[2]!==prior[1])return null;
 if(!current&&!prior)return null;
 return [prior?prior[0]:null,current?current[1]+'/reel?share='+current[2]:null];
}

const fold=s=>String(s||'').normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
// Only return display-ready fields. Never pass scan objects, raw captions,
// previous business names, links or recording metadata to the compositor.
export function project(c,choice,pair,privacy,brand){
 const {hideName,hideKeyword}=privacy;
 const masked=hideName||hideKeyword;
 const forbidden=[...(hideName?[c.now.targetBusiness,c.now.recordedBusiness,c.old.recordedBusiness,c.old.targetBusiness,c.now.targetDomain]:[]),
   hideKeyword?c.now.keyword:null].map(fold).filter(Boolean);
 const clean=s=>forbidden.some(x=>fold(s).includes(x))?'':s||'';
 const name=hideName?'':clean(c.now.targetBusiness);
 const keyword=hideKeyword?'':clean(c.now.keyword);
 const city=clean(c.city);
 const opponent=masked?'':choice.opponent;
 const label=choice.opponent?(opponent?'Passed '+opponent:'Competitor takeover'):choice.label;
 const {mode,matched,wins,start,end,metric}=choice;
 const tile=p=>mode==='ai'?(p.ai?'In AI':'Absent'):mode==='box'?(box(p)?'Yours':'Rival'):rankLabel(p);
 const before=tile(pair.was),after=tile(pair.p);
 const percent=choice.percent||(mode==='market'?[pct(start,matched.length),pct(end,matched.length)]:null);
 const display=percent||[before,after];
 const focus=pair.p.key;
 const byKey=new Map(matched.map(x=>[x.p.key,x]));
 const gained=new Set(wins.map(x=>x.p.key));
 const pins=c.now.pins.map(p=>{
   const x=byKey.get(p.key);
   return {key:p.key,x:p.x,y:p.y,row:p.row,col:p.col,won:gained.has(p.key),
     values:x?[tile(x.was),tile(x.p)]:null,success:x?[choice.qualifies(x.was),choice.qualifies(x.p)]:null};
 });
 const delta=wins.reduce((n,{was,p})=>n+(ranked(was)&&ranked(p)&&was.local>p.local?was.local-p.local:0),0);
 const count=matched.length;
 const noun=s=>s+(wins.length===1?'':'s');
 const result=mode==='box'?noun('1-Box win'):mode==='ai'?noun('new AI inclusion'):mode==='rank'?noun('location')+' improved':choice.opponent?noun('competitor win'):noun('new top 3 spot');
 const category=mode==='ai'?'AI Overview':mode==='box'?'1-Box ownership':'Local rank';
 const intro=mode==='power'?'Top 3 buying power':mode==='market'?'Top 3 coverage':category+' at '+focus;
 const heading=(name||'Local search')+(keyword?' · “'+keyword+'”':'')+(city?' · '+city:'');
 const change=mode==='power'?'Top 3 share of estimated buying power rose from '+percent[0]+' to '+percent[1]+' using the same household weights.':
   opponent?'Moved ahead of '+opponent+' at '+places(wins.length)+'.':'';
 const caption=[heading,c.from+' → '+c.to,category+' at '+focus+' · '+before+' → '+after,change,
   'Across '+places(count)+' measured on both dates, '+start+' → '+end+' '+metric+'.'].filter(Boolean).join('\n');
 return {label,masked,brand:clean(brand.name),color:brand.color,logo:masked?'':brand.logo,
   name,keyword,city,from:c.from,to:c.to,mode:choice.opponent?'rival':mode,focus,before,after,display,metric,
   start,end,count,delta:mode==='rank'?delta:0,pins,wins:wins.length,result,category,intro,caption};
}
