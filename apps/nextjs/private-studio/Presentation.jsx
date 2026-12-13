import {localFirst,intel,actions} from './experience';
import {thumbnail} from './StudioProof';
import {fmtShare} from './local.mjs';
import {story} from './insights';
import {input, hasAI, completeAI, historyScans, reviewed} from './input';
import React, {useEffect, useLayoutEffect, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {ArrowUpRight, ChevronLeft, ChevronRight, X, Download, Printer, Play, Check} from 'lucide-react';
import {s, map, all, total, business, place, miles, date, pct, count, pinName, stamp, top, ai, both, either, gap, extra, blocked, filters, places} from './data';

const standardTopics=localFirst?['Executive summary','Local visibility','Market coverage','Customer view','First-place territory','Priorities','Location evidence']:['Executive summary','Market visibility','Local vs. AI','Conversion barriers','Competitors','Priorities','Recording evidence'];
const white='#f5f7ff', muted='#bbc7d8', dim='#96a8bf', violet='#b59aff', mint='#51dfad', sky='#68d7fa', amber='#ffcc70', pink='#ff7f87', line='#2b384c';
const sections=[[6,'Both',mint],[7,'Local only',sky],[5,'AI only',violet],[4,'Neither',pink]];
const localCount=count(top), aiCount=count(ai), reach=count(either), extraCount=count(extra);
const first=all.filter(p=>p.local===1), paid=first.filter(blocked);
const featured=all.find(p=>p.featured===1&&p.phone&&p.local>3&&!p.review&&p.media);
const finder=paid.find(p=>p.chapters?.some(c=>c.type==='finder'));
const absent=all.find(p=>gap(p)&&p.shown&&p.media);
const reviewPoint=all.find(p=>p.review);
const briefShots=[
  featured&&{p:featured,mode:'frame',h:'First AI card',detail:'Local #'+featured.local+' · AI card #1',tone:violet},
  finder&&{p:finder,mode:'ads',h:'Paid results',detail:finder.above+' ads above #1',tone:amber},
  absent&&{p:absent,mode:'frame',h:'Visibility gap',detail:'Missing from AI',tone:pink}
].filter(Boolean).map(item=>{
  const {p,mode}=item,c=mode==='ads'?p.chapters.find(x=>x.type==='finder'):null;
  return {...item,t:c?.time??p.media.time,src:c?'?asset=chapters/'+p.key+'-'+c.time+'.webp':'?asset=frames/'+p.key+'.webp'};
});
const leader=places[0];
const keys=['01','02','03','04','05','06','07'];
function Text({x=0,y=0,sz=22,weight=500,fill=white,letter=0,anchor='start',children,...props}){
  return <text x={x} y={y} fontSize={sz} fontWeight={weight} letterSpacing={letter} fill={fill} textAnchor={anchor} {...props}>{children}</text>;
}
let measure;
function widthOf(str,sz,w=500){
  if(typeof document==='undefined')return String(str).length*sz*.55;
  if(!measure)measure=document.createElement('canvas').getContext('2d');
  measure.font=w+' '+sz+'px Inter, Arial, sans-serif';
  return measure.measureText(String(str)).width;
}
function Fit({sz=22,weight=500,max=590,children,...rest}){
  return <Text {...rest} weight={weight} sz={Math.min(sz,sz*max/Math.max(1,widthOf(children,sz,weight)))}>{children}</Text>;
}
function Para({str,y,x=0,max=585,sz=25,lh=36,fill=muted,weight=400}){
  const lines=[''];
  for(const word of str.split(' ')){
    const prev=lines.at(-1);
    if(prev && widthOf(prev+' '+word,sz,weight)>max)lines.push(word);
    else lines[lines.length-1]=prev?prev+' '+word:word;
  }
  return lines.map((v,i)=><Fit key={i} max={max} sz={sz} x={x} y={y+i*lh} weight={weight} fill={fill}>{v}</Fit>);
}
function Hit({label,on,children,transform,cta}){
  return <g transform={transform} className={on?cta?'deck-action deck-cta':'deck-action':undefined} tabIndex={on?0:undefined} role={on?'button':undefined} aria-label={on?label:undefined} onClick={on} onKeyDown={e=>{
    if(on&&['Enter',' '].includes(e.key)){e.preventDefault();on();}
  }}>{children}</g>;
}
function LinkButton({y=469,label,on,video=false}){
  if(!on)return null;
  const width=Math.ceil(widthOf(label,21,600))+100;
  return <Hit cta label={label} on={on} transform={'translate(0 '+y+')'}>
    <rect className="deck-hit" width={width} height="59" rx="13" fill="#1c2838" stroke="#45556a"/>
    <Text x={23} y={37} sz={21} weight={600}>{label}</Text>
    <g transform={'translate('+(width-44)+' 18)'}>{video?<Play size={21} color={white} fill={white}/>:<ArrowUpRight size={23} color={white}/>}</g>
  </Hit>;
}
function Headline({lines,tone=white,sz=57,y=62}){
  return lines.map((t,i)=><Fit key={i} sz={sz} weight={700} max={598} y={y+i*65} letter={-2.3} fill={i===lines.length-1?tone:white}>{t}</Fit>);
}
function Keyline({y=0,x=0,w=600}){return <path d={'M'+x+' '+y+'h'+w} stroke={line} strokeWidth={1.5}/>;}
function GridMap({id,open,highlight}){
  const dw=Math.min(1050,545/Math.max(.01,...all.map(p=>2*Math.abs(p.x-.5))),440*map.widthMiles/map.heightMiles/Math.max(.01,...all.map(p=>2*Math.abs(p.y-.5)))),dh=dw*map.heightMiles/map.widthMiles;
  return <g>
    <clipPath id={id+'geo'}><rect width={610} height={505} rx={24}/></clipPath>
    <g clipPath={'url(#'+id+'geo)'}>
      <image href={map.image} x={305-dw/2} y={252.5-dh/2} width={dw} height={dh} preserveAspectRatio="none"/>
      {all.map(p=>{
        const dx=(p.x-.5)*dw;
        const dy=(p.y-.5)*dh;
        const idx=both(p)?0:top(p)?1:p.ai?2:3;
        const lit=highlight?.has(p.key);
        const radius=Math.min(23,Math.max(6,miles*dw/map.widthMiles*.28));
        return <Hit key={p.key} transform={'translate('+(305+dx)+' '+(252.5+dy)+')'} label={p.key+', '+(highlight?(lit?'Highlighted':'Other'):sections[idx][1])} on={()=>open(p,all,'summary')}>
          <circle r={radius+3} fill="#080f18" opacity=".84"/>
          <circle r={radius} fill={highlight?lit?mint:'#334458':sections[idx][2]} stroke="#ffffff9c" strokeWidth="1.6" className="deck-hit"/>
          <Text anchor="middle" y={radius*.3} sz={radius*(idx===2?.86:1.02)} weight={800} fill="#081725">{highlight?(lit?'✓':''):['✓','L','AI','×'][idx]}</Text>
        </Hit>;
      })}
    </g>
    <rect width={610} height={505} rx={24} stroke="#415067" fill="none" pointerEvents="none"/>
    <Fit y={536} fill={dim} sz={17} max={600}>{map.credit+'   ·   '+s.gridSize+' × '+s.gridSize+' grid   ·   '+miles+' mi spacing'}</Fit>
  </g>;
}
function Snapshot({shot,id,w=263,h=468}){
  return <g>
    <clipPath id={id}><rect width={w} height={h} rx={w*.065}/></clipPath>
    <rect x={-5} y={-5} width={w+10} height={h+10} fill="#080b10" rx={w*.08} stroke="#56667d" strokeWidth="2"/>
    <image width={w} height={h} href={shot.src} preserveAspectRatio="xMidYMid slice" clipPath={'url(#'+id+')'}/>
  </g>;
}
function Hero({id}){
  const n=count(either),r=194;
  return <g transform="translate(304 252)">
    <circle r={230} stroke="#2a3849" strokeWidth={1} fill="none"/>
    <circle r={r} stroke="#223143" strokeWidth={27} fill="none"/>
    <circle r={r} stroke={mint} strokeWidth={27} strokeLinecap="round" fill="none" strokeDasharray={2*Math.PI*r*n/total+' '+2*Math.PI*r} transform="rotate(-90)"/>
    <Text anchor="middle" y={19} sz={110} weight={700} letter={-6}>{pct(n)}</Text>
    <Text anchor="middle" y={70} sz={23} fill={muted}>combined reach</Text>
    <Text anchor="middle" y={284} sz={21} fill={muted}>{n} of {total} search locations</Text>
  </g>;
}
function Comparison({jump}){
  return <g>
    {[[1,'Local top three',mint],[2,'AI Overview',violet]].map(([f,t,c],i)=><Hit key={f} transform={'translate('+(i*326)+' 0)'} on={count(filters[f].fn)?()=>jump(filters[f]):undefined} label={'Map '+t}>
      <rect className="deck-hit" width="286" height="431" rx="21" fill="#101a27" stroke={line}/>
      <Text x={23} y={47} sz={23} fill={muted}>{t}</Text>
      <Text x={18} y={128} sz={71} weight={700} letter={-3} fill={c}>{pct(count(filters[f].fn))}</Text>
      <Text x={23} y={166} sz={21} fill={muted}>{count(filters[f].fn)} of {total} locations</Text>
      {all.map(p=>{
        const size=220/s.gridSize;
        return <circle key={p.key} cx={33+(p.col+.5)*size} cy={187+(p.row+.5)*size} r={size*.36} fill={filters[f].fn(p)?c:'#304057'}/>;
      })}
    </Hit>)}
    <Para str={'Google showed an AI Overview at '+count(p=>p.shown)+' locations. It included the business at '+aiCount+'.'} y={479} sz={22} lh={31}/>
  </g>;
}
function Board({compare}){
  const rows=[{name:business,n:[localCount,count(p=>p.local===1),aiCount,0]},...places.slice(0,4)];
  return <g>
    <Text y={26} fill={dim} sz={19}>Locations by business</Text>
    <Text x={463} y={26} fill={mint} sz={19} anchor="end">Top 3</Text>
    <Text x={582} y={26} fill={violet} sz={19} anchor="end">In AI</Text>
    {rows.map(({name,n},i)=><Hit key={name} transform={'translate(0 '+(50+i*82)+')'} on={i?()=>compare(name):null} label={'Compare '+name}>
      <rect x="-8" width={616} height={76} rx="12" fill={i?'#101b29':'#18362f'} className="deck-hit"/>
      <Fit x={13} y={45} sz={22} weight={i?500:600} max={345}>{name}</Fit>
      <Text x={463} y={48} sz={29} weight={600} fill={mint} anchor="end">{n[0]}</Text>
      <Text x={582} y={48} sz={29} weight={600} fill={violet} anchor="end">{n[2]}</Text>
    </Hit>)}
    <Para str="Single-business panels count separately from local top-three results." y={496} sz={20} lh={28}/>
  </g>;
}
function LocalContent({index,id,open}){
 const {local,top:placed,first,weighted,share,screen,visible,ranked,paid,ads,finder,near,leader,duo,ai}=intel;
 const score=(group,base)=>group.length+' of '+base.length;
 const task=actions[0], example=duo?.a||screen[0]||near[0]||all[0];
 const shot=thumbnail(example),adBase=ranked.length?ranked:finder, crowded=ranked.length?paid:ads;
 const [head,sub,text,group,pin]=[
   [business,place+' · '+date(),total+' completed searches on mobile Chrome.'+(ai.length?' AI Overviews appeared at '+ai.length+' locations.':''),all],
   [score(placed,local),'Locations in the local top three',score(first,local)+' measured locations ranked first. '+near.length+' ranked fourth through tenth.',placed],
   share!=null?[fmtShare(share),'Top-three buying power coverage','Estimated household buying power across '+weighted.length+' locations with data. This is a measure of local visibility. It does not predict sales.',weighted.filter(top)]:
     [near.length+' locations','Ranked fourth through tenth','Compare the leading local listings and review how close the business is to the top three.',near],
   screen.length?[score(visible,screen),'Listings visible before scrolling',adBase.length?score(crowded,adBase)+' measured '+(ranked.length?'first-place ':'')+'listings had ads above them in Local Finder. These are separate observations.':'The first screen is the initial stable result in each reviewed recording.',visible,example]:
    [adBase.length?score(crowded,adBase):'Local results',adBase.length?'With ads above in Local Finder':'Search evidence',adBase.length?'Measured '+(ranked.length?'first-place ':'')+'listings only. Reviewing the first screen requires separate evidence.':'Ad positions were unavailable. Inspect the local results by location.',crowded],
   leader?[leader.name,'First in '+leader.keys.length+' locations','Your business ranked first at '+first.length+' measured locations. Inspect the highlighted competitor territory.',leader.keys]:
    [first.length+' locations','Your first-place results','No other first-place business was identified.',first],
   task?[task.name,'Recommended next step',task.body,task.pins,task.pins[0]]:['Track visibility','Repeat the scan','Use the same keyword and locations to compare results.',all],
   [pinName(example),example.video?'Recording evidence':'Location evidence',duo?'Both '+duo.a.key+' and '+duo.b.key+' ranked #'+duo.a.local+'. Local Finder showed '+duo.a.above+' ads above the first result and none above the second.':'Inspect the local results from this location. Repeat the scan at the same coordinates to track change.',[example],example]
 ][index];
 const scene=pin===example&&shot?'opening':'local';
 return [<><Fit y={35} sz={26} fill={muted}>{'“'+s.keyword+'”'}</Fit>
  <Headline y={122} lines={[head]} sz={58} tone={mint}/><Fit y={191} sz={31} weight={600}>{sub}</Fit>
  <Keyline y={228}/><Para str={text} y={282} max={582} sz={24} lh={34}/>
  {pin&&<LinkButton label={'Inspect '+pin.key} on={()=>open(pin,all,scene)}/>}</>,
  index===6&&shot?<g transform="translate(165 0)"><Snapshot shot={{src:shot}} id={id}/></g>:
  <GridMap id={id} open={open} highlight={new Set(group.map(p=>p.key))}/>];
}
function Content({index,id,open,jump,compare}){
  const focus=n=>count(filters[n].fn)?()=>jump(filters[n]):null;
  const shot=briefShots.find(v=>v.mode==='ads');
  const firstAds=count(p=>p.chapters[0]?.type==='ads');
  const adsAbove=count(p=>p.above>0);
  const measured=count(p=>p.above!=null);
  const urgency=[
    [4,'Review the '+count(gap)+' coverage gaps','Check which competitors appear in the local pack and whether Google shows an AI answer.',pink],
    [8,'Inspect the '+paid.length+' ad stacks','Compare sponsored placements above first-place listings with the opening phone screens.',amber],
    [26,'Verify the flagged local result',reviewPoint?reviewPoint.key+' shows a provisional '+(reviewPoint.local?'#'+reviewPoint.local:'20+')+'. Check the separate business list before using that rank.':'Validate unusual results in their recordings.',sky],
    [5,'Track the '+extraCount+' AI-only locations','Repeat the same search to see whether these appearances persist.',violet]
  ].filter(([f])=>count(filters[f].fn)).slice(0,3);
  if((!completeAI&&[0,1,2].includes(index))||(index===3&&(!measured||!first.length))||(index===4&&!leader)||(index===5&&!urgency.length)||(index===6&&!briefShots.length)){
    const measuredLocal=count(p=>p.localMeasured), clips=all.filter(p=>p.receipt);
    const [title,desc,detail]=[
      [business,'“'+s.keyword+'”',place+' · '+date()],
      ['Local visibility',localCount+' of '+measuredLocal+' measured locations reached the local top three.',total+' searches completed.'],
      ['Search results',input.status,count(p=>p.organicKnown)+' organic captures.'],
      ['Conversion signals',measured?adsAbove+' of '+measured+' measured listings had ads above them.':'Ad position was unavailable.',count(p=>p.ads.length)+' locations had recorded advertisers. Calls were not measured.'],
      ['Competitors','No comparable rival list was recorded.','Select a pin to review the available evidence.'],
      ['Next steps','Repeat this keyword at the same locations to track changes.',input.status],
      ['Recording evidence',clips.length+' recordings across '+total+' completed locations.',clips.length?'Select a location on the map to inspect the search.':'Use the saved search results to inspect each pin.']
    ][index];
    return [<><Headline lines={[title]} sz={52}/><Para y={156} str={desc}/><Para y={340} str={detail} fill={mint}/></>,<GridMap id={id} open={open}/>];
  }
  switch(index){
    case 0:return [<><Headline lines={[business]} sz={66}/><Fit y={120} sz={28} max={600} fill={muted}>{'“'+s.keyword+'”'}</Fit>
      <Keyline y={175}/>
      <Text y={288} sz={88} weight={700} fill={violet} letter={-4}>{extraCount}</Text>
      <Text y={340} sz={33} weight={600} letter={-.85}>additional locations from AI</Text>
      <Para str={'The business ranked in the local top three at '+localCount+' locations. AI Overviews included it at '+extraCount+' more.'} y={397} sz={25} lh={35}/>
      </>,<Hero id={id}/>];
    case 1:return [<><Headline lines={['Where the business','appeared']} tone={mint}/>
      <Para str={'At '+reach+' of '+total+' locations, the business appeared in the local top three, an AI answer or both.'} y={193}/>
      {sections.map(([f,t,c],i)=>{
        const n=count(filters[f].fn);return <Hit key={f} on={focus(f)} label={'Map '+t} transform={'translate(0 '+(287+i*65)+')'}>
          <Keyline/><rect width={590} height={64} rx="7" fill="transparent" className="deck-hit"/>
          <circle cx={11} cy={32} r={9} fill={c}/><Text x={38} y={40} sz={24}>{t}</Text>
          <Text x={458} y={41} sz={26} weight={600} anchor="end">{n}</Text>
          <Text x={560} y={41} sz={25} weight={600} fill={c} anchor="end">{pct(n)}</Text>
        </Hit>})}</>,<GridMap id={id} open={open}/>];
    case 2:return [<><Headline lines={['The same search,','two different maps']} tone={violet}/>
      <Para str={'An AI answer included the business at '+extraCount+' locations outside the local top three.'} y={196}/>
      <Keyline y={295}/>{featured&&<>
      <Text y={351} sz={23} fill={dim}>{pinName(featured)+'   /   '+stamp(featured.media.time)}</Text>
      <Fit y={418} sz={41} weight={600} letter={-1}>{'#'+featured.local+' local, #1 in AI cards'}</Fit>
      <LinkButton label="Watch this search" on={()=>open(featured,all,'frame')} video/></>}</>,<Comparison jump={jump}/>];
    case 3:return [<><Headline lines={['Paid listings above','the #1 result']} tone={amber}/>
      <Para str={'At '+paid.length+' of '+first.length+' first-place locations, Local Finder showed ads above the business.'} y={195}/>
      <Keyline y={288}/>
      <Text y={348} fill={amber} sz={37} weight={600}>{adsAbove} of {measured}</Text>
      <Para str="measured local rankings had at least one paid listing above them." y={393} sz={24} lh={32}/>
      <LinkButton label="Show these locations" on={focus(16)}/></>,shot?<><g transform="translate(16 20)"><Snapshot shot={shot} id={id+'ads'}/></g>
      <g transform="translate(321 60)">
        <Text sz={21} fill={dim}>{pinName(shot.p)+'   /   '+stamp(shot.t)}</Text>
        <Text y={93} sz={70} weight={700} fill={amber}>{shot.p.above}</Text>
        <Para y={137} max={277} str="ads above the top local result at this location." sz={23} lh={32}/>
        <Keyline y={246} w={270}/>
        <Para y={290} max={272} str="The scan records what appeared on screen. It cannot tell us who called." fill={dim} sz={21} lh={29}/>
        <LinkButton label="View footage" on={()=>open(shot.p,paid,'ads')} y={415} video/>
      </g></>:<><Text y={144} sz={93} fill={amber}>{firstAds}</Text><Para str="opening screens led with paid placements." y={205}/></>];
    case 4:return [<><Headline lines={['Who appears','most often?']} tone={mint}/>
      {leader&&<><Fit y={221} sz={33} max={590} weight={600}>{leader.name}</Fit>
      <Para y={272} str={'This competitor made the local top three at '+leader.n[0]+' locations, compared with '+localCount+' for '+business+'.'}/>
      <Para y={392} sz={23} lh={32} str={'AI answers included this competitor at '+leader.n[2]+' locations and your business at '+aiCount+'.'}/>
      <LinkButton label="Compare on the map" on={()=>compare(leader.name)}/></>}</>,<Board compare={compare}/>];
    case 5:return [<><Headline lines={['Where to focus','the next review']} tone={sky}/>
      <Para y={205} str="Start with the recordings. Then rerun the same keyword and grid to check which patterns repeat."/>
      <Keyline y={347}/><Text y={408} fill={dim} sz={21}>Suggested follow-up</Text>
      <Fit y={470} sz={36} weight={600}>{'Same '+s.gridSize+' × '+s.gridSize+' grid, same time of day'}</Fit>
      </>,<>{urgency.map(([f,t,d,c],i)=><Hit key={f} transform={'translate(0 '+(i*183)+')'} on={f===26?()=>open(reviewPoint,all.filter(p=>p.review),'review'):focus(f)} label={t}>
        <rect width="602" height="166" rx="15" fill="#131e2d" stroke={line} className="deck-hit"/>
        <Text x={22} y={44} fill={c} sz={23} weight={700}>{keys[i]}</Text>
        <Fit x={79} y={44} sz={25} max={450} weight={600}>{t}</Fit>
        <Para x={79} y={82} sz={20} lh={27} max={485} str={d}/>
        <g transform="translate(553 24)"><ArrowUpRight size={24} color={dim}/></g>
      </Hit>)}</>];
    default:return [<><Headline lines={['See the original','phone searches']} tone={violet}/>
      <Para y={196} str={'Each recording shows a Mobile Chrome search for “'+s.keyword+'” in '+place+'.'}/>
      <Keyline y={329}/>
      <Text y={417} sz={58} weight={700} letter={-2}>{count(p=>p.video)} recordings</Text>
      <Para y={475} str="Use the location and timestamp to find the same moment in the report." sz={23} lh={32}/></>,<>{briefShots.map((v,i)=><Hit key={v.p.key} on={()=>open(v.p,all,v.mode)} transform={'translate('+(i*210+3)+' 11)'} label={'Open '+v.p.key+' at '+stamp(v.t)}>
        <Snapshot shot={v} id={id+'proof'+i} w={178} h={316}/>
        <rect width="178" height="316" fill="none" className="deck-hit" rx="12"/>
        <circle cx={89} cy={305} r={27} fill={v.tone} stroke="#0b111b" strokeWidth={4}/><g transform="translate(81 295)"><Play color="#08111b" size={20} fill="#08111b"/></g>
        <Text x={89} y={374} anchor="middle" sz={22} weight={600} fill={v.tone}>{v.h}</Text>
        <Text x={89} y={412} anchor="middle" sz={21}>{v.p.key}</Text>
        <Text x={89} y={446} anchor="middle" sz={19} fill={muted}>{stamp(v.t)}</Text>
        <Fit x={89} y={500} max={186} anchor="middle" sz={18} fill={muted}>{v.detail}</Fit>
      </Hit>)}</>];
  }
}
function StorySlide({index,id,open}){
  const [,head,sub,description,highlights,pin]=story[index];
  const image=index===4&&pin?.media&&pin.chapters?.[0];
  return [<><Fit y={35} sz={26} fill={muted}>{'“'+s.keyword+'”'}</Fit>
    <Headline y={122} lines={[head]} sz={58} tone={mint}/><Fit y={191} sz={32} weight={600}>{sub}</Fit>
    <Keyline y={228}/><Para str={description} y={282} max={582} sz={24} lh={34}/>
    {pin&&<LinkButton label={'Inspect '+pin.key} on={()=>open(pin,all,index===4?'opening':'summary')}/>}</>,
    image?<g transform="translate(165 0)"><Snapshot shot={{src:'?asset=chapters/'+pin.key+'-'+image.time+'.webp'}} id={id}/><Text y={510} x={132} sz={19} anchor="middle">{pin.key+' · '+image.label}</Text></g>:<GridMap id={id} open={open} highlight={highlights}/>];
}
const storyTopics=story.map(row=>row[0]);
function Slide({brand,index,compact=false,paper=false,open,compare,jump,storyMode}){
  const topics=storyMode?storyTopics:standardTopics;
  brand=brand||{};
  const id='deck'+(paper?'p':'s')+index+'-';
  const W=compact?700:1440,H=compact?1360:810,left=compact?45:76,right=W-left;
  const name=brand.name?.trim()||'Stakeout Search',accent=brand.color||'#ec464f';
  const logo=brand.logo||(!brand.name||name==='Stakeout Search'?input.logo:null);
  const [intro,graphic]=(storyMode?StorySlide:localFirst?LocalContent:Content)({index,id,open,jump,compare});
  return <svg viewBox={'0 0 '+W+' '+H} width={W} height={H} className="deck-slide" fontFamily="Inter,Arial,sans-serif" role="group" aria-label={topics[index]} xmlns="http://www.w3.org/2000/svg">
    <title>{business+' — '+topics[index]}</title>
    <defs>
      <radialGradient id={id+'bg'} cx=".8" cy=".3" r=".82"><stop stopColor="#152238"/><stop offset="1" stopColor="#0b1019"/></radialGradient>
    </defs>
    <rect width={W} height={H} fill={'url(#'+id+'bg)'}/>
    <rect width={W} height="7" fill={accent}/>
    {logo?<image href={logo} x={left} y={31} width={compact?200:214} height={54} preserveAspectRatio="xMinYMid meet"/>:<Fit x={left} y={64} max={compact?282:560} sz={29} weight={700}>{name}</Fit>}
    {brand.logo&&brand.name&&!compact&&<Fit x={left+235} y={64} max={296} sz={22} fill={muted}>{brand.name}</Fit>}
    <Fit x={right} y={65} sz={compact?20:21} max={compact?315:560} weight={500} fill={muted} anchor="end">{place+'   /   '+date()}</Fit>
    <Keyline x={left} y={106} w={W-2*left}/>
    <rect x={left} y={137} width="27" height="5" rx="2.5" fill={accent}/>
    <Fit x={left+43} y={146} sz={18} weight={600} fill={white} max={500} letter={2.8}>{topics[index].toUpperCase()}</Fit>
    <g transform={'translate('+left+' 179)'}>{intro}</g>
    <g transform={compact?'translate(45 744)':'translate(758 175)'}>{graphic}</g>
    <Keyline x={left} y={H-73} w={W-2*left}/>
    <Fit x={left} y={H-31} sz={19} fill={dim} max={compact?458:950}>{business+'   /   Mobile Chrome'+(compact?'':'   /   '+total+' locations')}</Fit>
    <Text x={right} y={H-31} sz={19} weight={600} anchor="end" fill={muted}>{keys[index]+'   /   07'}</Text>
  </svg>;
}

// Embed every map, font and still locally before exporting a standalone graphic.
async function inlineResource(src){
  if(src.startsWith('data:'))return src;
  const res=await fetch(new URL(src,location.href));
  if(!res.ok)throw new Error('Slide resource unavailable');
  const blob=await res.blob();
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result);
    reader.onerror=reject;
    reader.readAsDataURL(blob);
  });
}
async function downloadSlide(src,index){
  const svg=src.cloneNode(true);
  // XMLSerializer emits the SVG namespace on the root for us.
  svg.removeAttribute('xmlns');
  svg.querySelectorAll('svg[xmlns]').forEach(node=>node.removeAttribute('xmlns'));
  svg.querySelectorAll('.deck-cta').forEach(el=>el.remove());
  await Promise.all([...svg.querySelectorAll('image')].map(async image=>{
    image.setAttribute('href',await inlineResource(image.getAttribute('href')));
  }));
  const fontCss=await Promise.all([400,500,600,700,800].map(async weight=>{
    const url=input.fonts[weight<600?0:1];
    return '@font-face{font-family:Inter;font-weight:'+weight+';src:url("'+url+'") format("woff")}';
  }));
  const style=document.createElementNS('http://www.w3.org/2000/svg','style');
  style.textContent=fontCss.join('\n');
  svg.prepend(style);
  const xml=new XMLSerializer().serializeToString(svg);
  const url=URL.createObjectURL(new Blob([xml],{type:'image/svg+xml;charset=utf-8'}));
  const image=new Image();
  try{
    image.src=url;
    await image.decode();
    const canvas=document.createElement('canvas');
    canvas.width=2880;canvas.height=1620;
    canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
    const output=await new Promise((ok,fail)=>canvas.toBlob(b=>b?ok(b):fail(new Error('PNG unavailable')),'image/png'));
    const a=document.createElement('a');
    a.href=URL.createObjectURL(output);
    a.download=business.toLowerCase().replace(/[^a-z0-9]+/g,'-')+'-'+keys[index]+'.png';
    document.body.appendChild(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  }finally{URL.revokeObjectURL(url);}
}
export default function Presentation({brand={},close,open,compare,jump,storyMode}){
  const topics=storyMode?storyTopics:standardTopics;
  const [index,setIndex]=useState(0), [compact,setCompact]=useState(window.innerWidth<720&&window.innerHeight>window.innerWidth);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[,ready]=useState(false);
  const wrap=useRef(),slides=useRef(),focus=useRef(),scroll=useRef(),start=useRef();
  function show(n){setIndex(Math.max(0,Math.min(topics.length-1,n)));setError('');}
  useLayoutEffect(()=>{
    const old=document.activeElement;
    const resize=()=>setCompact(window.innerWidth<720&&window.innerHeight>window.innerWidth);
    let mounted=true;
    document.fonts?.ready.then(()=>{if(mounted)ready(true);});
    window.addEventListener('resize',resize);
    document.documentElement.classList.add('deck-showing');
    focus.current.focus({preventScroll:true});
    return ()=>{
      mounted=false;
      document.documentElement.classList.remove('deck-showing');
      window.removeEventListener('resize',resize);
      old?.focus?.({preventScroll:true});
    };
  },[]);
  useLayoutEffect(()=>{scroll.current.scrollTop=0;},[index,compact]);
  useEffect(()=>{
    function keys(e){
      if(e.ctrlKey||e.metaKey||e.altKey||document.querySelector('dialog[open]'))return;
      if(e.key==='Tab'){
        const opts=[...wrap.current.querySelectorAll('.deck-screen button:not([disabled]), .deck-screen [tabindex="0"]')];
        const current=opts.indexOf(document.activeElement);
        if(current<0||current===0&&e.shiftKey||current===opts.length-1&&!e.shiftKey){
          e.preventDefault();(e.shiftKey?opts.at(-1):opts[0])?.focus();
        }
        return;
      }
      const action={
        ArrowLeft:()=>show(index-1),PageUp:()=>show(index-1),
        ArrowRight:()=>show(index+1),PageDown:()=>show(index+1),
        Home:()=>show(0),End:()=>show(topics.length-1),Escape:close
      }[e.key];
      if(action){e.preventDefault();e.stopPropagation();action();}
    }
    window.addEventListener('keydown',keys,true);
    return ()=>window.removeEventListener('keydown',keys,true);
  });
  function swipe(e){
    const a=start.current,b=e.changedTouches[0];start.current=null;
    if(!a||!b)return;
    const x=a.clientX-b.clientX,y=a.clientY-b.clientY;
    if(Math.abs(x)>55&&Math.abs(x)>1.55*Math.abs(y))show(index+(x>0?1:-1));
  }
  async function save(){
    setBusy(true);setError('');
    try{await downloadSlide(slides.current.children[index],index);}
    catch{setError('Could not export this slide. Use Print / PDF to save the deck.');}
    finally{setBusy(false);}
  }
  function print(){
    setError('');
    try{window.print();}catch{setError('Printing is unavailable in this view. Open the report in a browser or save a PNG.');}
  }
  return createPortal(<div className="deck-root" ref={wrap} style={{'--deck-accent':brand?.color||'#ef4953'}} role="dialog" aria-modal="true" aria-label="Client presentation">
    <div className="deck-screen">
      <div className="deck-toolbar">
        <strong>{storyMode?'Client story':'Client presentation'}</strong>
        <button onClick={save} title="Download this slide as PNG" disabled={busy}><Download size={16}/>{busy?'Saving…':'PNG'}</button>
        <button onClick={print} title="Print all seven slides or save as PDF"><Printer size={16}/>Print / PDF</button>
        <button ref={focus} onClick={close} aria-label="Close presentation"><X size={19}/></button>
      </div>
      <div className="deck-stage" ref={scroll} onTouchStart={e=>{start.current=e.touches.length===1?e.touches[0]:null;}} onTouchEnd={swipe}>
        <div className="deck-page" key={index}>
          <Slide {...{index,brand,compact,open,compare,jump,storyMode}}/>
        </div>
      </div>
      <div className="deck-nav">
        <span aria-live="polite">{keys[index]} / 07<span>　{topics[index]}</span></span>
        <div className="deck-pages">{topics.map((t,i)=><button key={t} aria-label={'Slide '+(i+1)+', '+t} title={t} aria-current={i===index?'step':undefined} onClick={()=>show(i)}/>)}</div>
        <button className="deck-chevron" onClick={()=>show(index-1)} disabled={!index} aria-label="Previous slide"><ChevronLeft size={20}/></button>
        <button className="deck-chevron" onClick={()=>index===6?close():show(index+1)} aria-label={index===6?'Finish presentation':'Next slide'}>{index===6?<Check size={20}/>:<ChevronRight size={20}/>}</button>
      </div>
      {error&&<div className="deck-error" role="alert">{error}</div>}
    </div>
    <div className="deck-paper" ref={slides} aria-hidden="true">
      {topics.map((t,i)=><Slide key={t} index={i} brand={brand} storyMode={storyMode} open={open} compare={compare} jump={jump} paper/>)}
    </div>
  </div>,document.body);
}
