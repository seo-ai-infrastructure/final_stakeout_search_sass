import {input, hasAI, completeAI, historyScans, reviewed} from './input';
import React, {useEffect, useLayoutEffect, useRef, useState} from 'react'
import {ArrowUp, ArrowUpRight, ArrowRight, ChevronRight, RotateCcw, X, MapPin, Map, Play, Phone, Sparkles, UsersRound, ListChecks, ScanSearch, ShieldCheck, Search} from 'lucide-react'
import {s, all, business, place, date, count, pct, panel, top, either, both, ai, extra, blocked, organic, loc, aival, relative, places, co, pinName} from './data'

// Deliberately local. Only aggregate known report fields and link to reviewed scenes.
// Each answer retains the exact matching points used to calculate its numbers.
const norm = text => text.toLowerCase().replace(/[’']/g,'').replace(/[^a-z0-9#%+]+/g,' ').trim()
const first = p=>p.chapters?.[0]?.type
const numbered = p=>p.local===1
const missing = p=>!either(p)
const openingNum = p=>p.frame?.openingPhone
const localIn = (p,n)=>!panel(p) && co(p,n)>0 && co(p,n)<=3
const order = (strings,list,fn)=>[...new Set(strings.filter(Boolean))].map(name=>({name,n:count(p=>fn(p,name),list)})).filter(x=>x.n>0).sort((a,b)=>b.n-a.n||a.name.localeCompare(b.name))
const near = p=>p.local===4||p.local===5
const chapterType=(p,type)=>p.chapters?.find(x=>x.type===type)
const alias = name=>norm(name).replace(/\b(inc|and|llc|services|service|company|co|corp|ltd)\b/g,'').replace(/\s+/g,' ').trim()
function namedRival(q){
  const text=' '+q+' '
  return places.slice().sort((a,b)=>b.name.length-a.name.length).find(r=>{
    const short=alias(r.name)
    return [norm(r.name),short,short.replaceAll(' ',''),short.replace(/^1 /,'one ')].some(x=>x.length>=4&&text.includes(' '+x+' '))
      || short==='1 tom'&&/\b1 tom\b/.test(q) || short==='roto rooter'&&/\broto\b/.test(q)
  })
}
function pinAnswer(p,q,scope){
  const local = panel(p)?(p.competitors[0]||'A competitor')+' held the only business panel.':p.local?'The business ranked #'+p.local+' locally.':p.kind==='outside'?'The reported local result was 20+.':p.kind==='none'?p.aiPack?'Google showed no regular local pack, only local businesses inside its AI Overview.':'Google showed no local pack.':'The scan did not return a local rank.'
  const aiFinding=p.ai==null?'AI inclusion unavailable.':!p.shown?'Google showed no AI Overview.':p.featured?'Google included the business in AI card #'+p.featured+' of '+p.cardCount+'.':p.ai?'The AI answer included the business without a confirmed card rank.':'The AI answer omitted the business.'
  const notes=[]
  if(p.review)notes.push(p.review.detail)
  if(typeof p.journey?.visible==='boolean'){
    notes.push(p.journey.visible?'The listing was detected on the first results screen.':p.journey.depth!=null?'The listing was detected after '+p.journey.depth+' screen changes.':'The listing went undetected on the first readable screen. Check the recording.')
    if(p.journey.call!=null)notes.push(p.journey.call?'A call button for this business was visible on the first screen.':'No call button for this business was visible on the first screen.')
  }
  if(first(p))notes.push('First screen · '+p.chapters[0].label+(p.frame?.openingPhone?' with the business phone number.':'.'))
  if(p.frame?.note)notes.push(p.frame.note)
  if(p.above!=null)notes.push(p.above===0?'No paid listing appeared above the business in Local Finder.':p.above+' paid '+(p.above===1?'listing appeared':'listings appeared')+' above the business in Local Finder.')
  if(/organic|website|domain/.test(q))notes.push(organic(p)?'Organic rank #'+organic(p)+'.':'The website was absent from the captured organic results.')
  if(/compet|ahead|beat|rival|who|outrank/.test(q)&&!panel(p))notes.unshift('Local leaders · '+(p.competitors.slice(0,3).join(', ')||'No list captured'))
  const where=p.review?'review':/opening|first screen/.test(q)?'opening':/paid|ads?|sponsor/.test(q)?'ads':/\bai\b/.test(q)?'ai':/local|pack/.test(q)?'local':'frame'
  return {title:pinName(p)+' · '+relative(p)+(p.zip?' · '+p.zip:''),text:hasAI?[local,aiFinding].join(' '):local,notes,pins:[p],scope,where,layer:'local',label:p.key}
}
function answer(raw,selected,previous){
  const q=norm(raw)
  const has=regex=>regex.test(q)
  const pin=q.match(/\br(?:ow)?\s*(\d+)\s*c(?:ol(?:umn)?)?\s*(\d+)\b/)
  const zip=q.match(/\b\d{5}\b/)?.[0]
  const compass=q.match(/\b(north|south|east|west|north ?east|north ?west|south ?east|south ?west)\b/)?.[0]
  const ref=has(/\b(these|there|those|that group|them|same pins|same locations)\b/)&&previous?.pins?.length
  const mentionsAI=has(/\b(ai|aio|overview|overviews|recommend\w*|artificial intelligence)\b/)
  const queryGap=has(/\b(gaps?|weak\w*|blind spots?|neither|missing both|invisible|cold spots?|worst|miss\w* both)\b/)
  const wantsCalls=!has(/\bwho (leads|led)\b/)&&has(/\b(calls?|tap\w*|click\w*|phone\w*|(?:my|our|full|the|business) number|number (?:shown|on|visible|appear\w*|in)|contact|conversions?|leads?|ring\w*|converting|buttons?|revenue|booking\w*)\b/)
  const wantsAds=has(/\b(ad|ads|advertiser\w*|advertising|paid|blocked by ads|lsa\w*|sponsor\w*|buried|pushed down|crowd\w*)\b/)
  const wantsFirst=has(/#1\b/)||has(/\b(first|number (?:one|1)|top spot|rank 1|position 1|ranked 1)\b/)
  const opening=has(/\b(opening|above the fold|before (?:a |the )?scroll\w*|first (?:screen|view|impression|thing|page|look)|up front|initial screen|appear(?:s|ed)? first|see first|show\w* first|start\w* with)\b/)
  const wantsCompetitor=has(/\b(compet\w*|rivals?|losing to|beating|beats?|won|wins?|winning|domin\w*|outrank\w*|who|ahead of|strongest business|leaders?)\b/)
  const rival=namedRival(q)
  const locWord=has(/\b(this|current|selected) (pin|place|point|location|search|spot)\b/)
  if(pin||locWord||has(/\b(?:center|central|middle) (?:location|pin|point)\b/)){
    const p=pin?all.find(x=>x.row+1===+pin[1]&&x.col+1===+pin[2]):locWord?selected:all.find(x=>relative(x)==='Grid center')
    return p?pinAnswer(p,q,all):{title:'That location is outside this scan',text:'This is a '+s.gridSize+' × '+s.gridSize+' grid. Try “Show '+all[0].key+'” or enter a ZIP code from '+place+'.'}
  }
  const scope = zip?all.filter(p=>String(p.zip)===zip):compass?all.filter(p=>(!compass.includes('north')||p.lat>s.centerLat)&&(!compass.includes('south')||p.lat<s.centerLat)&&(!compass.includes('east')||p.lng>s.centerLng)&&(!compass.includes('west')||p.lng<s.centerLng)):ref?previous.pins:all
  const N=scope.length
  if(!N)return {title:'No completed searches here',text:'Choose a ZIP code inside the '+place+' grid or ask about '+selected.key+'.'}
  const context=zip?'ZIP '+zip:compass?compass[0].toUpperCase()+compass.slice(1)+' of center':ref?'Previous matches':''
  const match=fn=>scope.filter(fn)
  const n=fn=>count(fn,scope)
  const r=(title,text,fn,layer,label,where,extras={})=>({title,text,context:context?context+' · '+N+' searches':'',pins:fn?match(fn):[],scope,layer,label,where,...extras})
  if(!mentionsAI && scope.some(p=>p.journey?.visible!=null)){
    const depth=match(p=>p.journey?.depth!=null)
    if(has(/\b(screen changes?|scrolls?|scroll depth|scrolling)\b/)&&!opening&&depth.length){
      const deep=depth.filter(p=>p.journey.depth>0)
      return r('Screen changes before the listing',deep.length+' of '+depth.length+' recordings showed a screen change before the listing match. This can include loading, expanding results or scrolling.',p=>deep.includes(p),'depth','Later listing','business',{tab:4})
    }
    if(wantsCalls||opening||has(/\b(appear|appeared|visible) first\b/)){
      const field=wantsCalls?(has(/\b(number|digits)\b/)?'phone':'call'):wantsAds?'sponsored':'visible'
      const seen=match(p=>typeof p.journey?.[field]==='boolean')
      const yes=seen.filter(p=>p.journey[field])
      const label={call:'Call button for this business',phone:'Full phone number',visible:'Listing name',sponsored:'Sponsored results'}[field]
      if(seen.length)return r(label+' on the first results screen','We detected a match on '+yes.length+' of '+seen.length+' first screens for '+({call:'a call button for this business',phone:'the full business number',visible:'the listing name',sponsored:'a sponsored result'}[field])+'.'+(wantsCalls?' The recordings cannot establish calls or sales.':''),p=>(yes.length?yes:seen).includes(p),field==='visible'?'screen':field==='call'?'call':'local',yes.length?label:'Measured first screens','opening',{tab:4})
    }
  }
  if(has(/\b(phone|number|calls?|opening|first screen|above the fold|before scrolling)\b/)&&!scope.some(p=>p.frame||p.phone!=null))
    return r('Screen review unavailable','These recordings have no verified phone or first-screen annotations. Review the saved results for each location.',p=>p.receipt,'local','Saved recordings','summary',{tab:3})
  if(has(/\b(ai|aio|overviews?)\b/)&&!hasAI)return r('AI Overview coverage',input.status,null,'local','','summary')
  if(has(/\b(change|changed|history|historical|previous|trend|trends)\b/)){
    const last=historyScans.at(-1);
    if(!last)return r('Market Replay',input.history===null?'History is unavailable.':'There is no earlier matching scan for this keyword and grid.',null,'local','','summary',{tab:5})
    const prior=new Map(last.pins.map(p=>[p.key,p]));
    const fn=p=>p.localMeasured&&!p.review&&!prior.get(p.key)?.review&&prior.has(p.key)&&prior.get(p.key).kind!=='unknown'&&top(p)!==top(prior.get(p.key));
    return r('Top-three changes',n(fn)+' locations moved into or out of the local top three since '+date(last.createdAt)+'.',fn,'local','Changed locations','summary',{tab:5})
  }
  const rankers=(list,metric)=>places.map(x=>({name:x.name,n:count(x.f[metric],list)})).filter(x=>x.n).sort((a,b)=>b.n-a.n||a.name.localeCompare(b.name))
  const gaps=match(missing),adsOnFirst=n(blocked),firsts=n(numbered),highest=rankers(gaps,0)[0]
  const openers=match(p=>!!first(p))
  const stats=(...items)=>items.map(([name,fn])=>({name,n:n(fn)}))
  const localLeader=rankers(scope,0)[0]
  const issue=scope.find(p=>p.review)
  const measured=n(p=>p.above!=null)
  if(has(/\b(30 days?|30 day|month ahead|priorit\w*|action\w*|fix\w*|focus|strateg\w*|next steps?|improv\w*|optimi\w*|do next|should (i|we)|roadmap|plan|start with|opportunit\w*)\b/)){
    const notes=[
      gaps.length?'Week 1 · Review '+gaps.map(x=>x.key).join(', ')+'. '+(highest?highest.name+' held a top-three spot at '+highest.n+' of these '+gaps.length+' locations. Compare its listing with yours.':'Check who appeared instead.'):'Week 1 · Check the weakest local rankings and confirm which results appear first.',
      'Week 2 · Verify hours, phone and service details on the business profile and website.'+(scope.some(p=>p.journey?.phone!=null)?' The number appeared on '+n(p=>p.journey?.phone)+' reviewed opening screens.':''),
      'Weeks 3–4 · Repeat the same mobile search at the same pins and compare visibility with tracked calls by date and location.'
    ]
    return r('A 30-day plan for '+s.city,n(p=>numbered(p)&&p.above!=null)?adsOnFirst+' of '+n(p=>numbered(p)&&p.above!=null)+' measured first-place results had ads above them in Local Finder.':'Inspect the local results, then repeat the same search.',gaps.length?missing:firsts?numbered:()=>true,hasAI?'coverage':'local',gaps.length?'Coverage gaps':'Review locations','opening',{notes,tab:4})
  }
  if(has(/\b(change\w*|trend\w*|yesterday|yoy|last month|last week|previous scan|compared to last|histor\w*|forecast\w*|predict\w*|next week|volatil\w*|drop\w*|increas\w*|declin\w*|grew|grow\w*|stability|movement|7 day|breakout|over time|week over week)\b/)&&!wantsCalls)
    return r('Current local coverage is '+pct(n(top),N),date()+' recorded '+n(top)+' local top-three placements and '+n(ai)+' AI inclusions across '+N+' searches. Use History to check which comparisons and forecasts have enough matching history.',top,'local','Local top 3','local',{tab:5})
  if(has(/\b(review flag|discrepanc\w*|mismatch|incorrect|wrong|verify rank|rank review|audit rank|flagged|under review)\b/) && issue)return pinAnswer(issue,'local',scope)
  if(has(/\b(1 box|1box|onebox|one box|knowledge panels?|single business|only one business)\b/)){
    const list=match(panel)
    return r(n(panel)+' single-business panels','Google highlighted one business instead of a local pack. These panels are separate from the reported 20+ rankings.',panel,'local','Single business','local',{notes:list.map(p=>p.key+' · '+p.competitors[0])})
  }
  if(has(/\b(organic\w*|blue links?|website rank\w*)\b/)){
    const ranked=match(organic).sort((a,b)=>organic(a)-organic(b)),leads=order(scope.flatMap(p=>p.organic.map(x=>x.domain)),scope,(p,name)=>p.organic.some(x=>x.domain===name))
    return r('Website captured at '+ranked.length+' of '+N+' locations',ranked.length?s.targetDomain+' reached its best organic position of #'+organic(ranked[0])+' at '+ranked[0].key+'. The list counts each domain once per location.':'No captured organic listing matched '+s.targetDomain+'.',organic,'organic','Organic results','organic',{rows:leads.slice(0,3),pins:ranked})
  }
  if(has(/\b(cites?|cited|citation\w*|sources?|domains?|links?|websites?)\b/) && !wantsCalls){
    const domains=order(scope.flatMap(p=>p.cites),scope,(p,name)=>p.cites.includes(name))
    return r(n(p=>p.site)+' verified website citations',s.targetDomain+' appeared as a source at '+n(p=>p.site)+' of '+N+' locations. A mention in AI can appear without a website citation. The leading domains are counted once per location.',p=>p.site,'ai','Website cited','ai',{rows:domains.slice(0,3),tab:1})
  }
  if((wantsAds||opening)&&has(/\b(who|which (competitor\w*|advertiser\w*)|advertisers?|brand\w*|company|companies)\b/)){
    const onTop=opening||has(/\b(first|leading|top ad)\b/)
    const names=order(scope.flatMap(p=>onTop?[p.frame?.openingAd]:p.ads.map(x=>x.name)),scope,(p,name)=>onTop?p.frame?.openingAd===name:p.ads.some(x=>x.name===name))
    const lead=names[0]
    return r(lead?lead.name+' led the ad placements':'No matching ad placements',onTop?'These advertisers appeared first on the opening screen. Counts are locations.':'Counts show distinct locations per advertiser across search, Local Services Ads and Finder. The same advertiser can appear in multiple sections.',p=>lead&&(onTop?p.frame?.openingAd===lead.name:p.ads.some(x=>x.name===lead.name)),onTop?'opening':'ads','Leading advertiser',onTop?'opening':'ads',{rows:names.slice(0,4),tab:4})
  }
  if(rival){
    const [pack,win,inAI]=rival.f
    const above=p=>!panel(p)&&co(p,rival.name)>0&&!!p.local&&co(p,rival.name)<p.local
    const different=mentionsAI?p=>inAI(p)&&!p.ai:above
    const aheadOfRival=p=>!panel(p)&&p.local&&co(p,rival.name)>p.local
    const usAhead=has(/\b(we|i) (?:beat\w*|outrank\w*|ahead|above|winning)\b/)
    const focus=usAhead?mentionsAI?p=>p.ai&&!inAI(p):aheadOfRival:has(/\b(beats?|beating|ahead|above|outrank\w*|outperform\w*)\b/)?different:mentionsAI?inAI:pack
    return r(rival.name,n(pack)+' local top-three appearances versus '+n(top)+' for '+business+'. '+rival.name+' ranked ahead of you at '+n(above)+' locations where both local positions were captured. You ranked higher at '+n(p=>!panel(p)&&!!p.local&&co(p,rival.name)>p.local)+'.',focus,mentionsAI?'ai':'local','Rival overlap',mentionsAI?'ai':'local',{rows:stats(['Local top 3',pack],['First locally',win],['Included in AI',inAI]),rival:rival.name})
  }
  if(has(/\b(outrank\w*|beats? us|beating us|ranks? above us|ahead of us|above us|businesses ahead)\b/)&&wantsCompetitor&&!queryGap&&!mentionsAI&&!wantsAds&&!wantsCalls){
    const ahead=(p,name)=>!panel(p)&&p.local&&co(p,name)>0&&co(p,name)<p.local
    const results=order(places.map(x=>x.name),scope,ahead)
    const lead=results[0]
    const trailing=p=>lead&&ahead(p,lead.name)
    return r(lead?lead.name+' ranked ahead most often':'No higher-ranked rival in this selection','These comparisons require a captured position for both businesses. '+business+' had a numerical rank at '+n(p=>p.local)+' of '+N+' locations.',trailing,'local','Rival ranked higher','local',{rows:results.slice(0,4),rival:lead?.name,tab:2})
  }
  if((wantsCompetitor&&!wantsCalls&&!wantsAds&&!has(/\b(we win|we winning|wins for us|ai wins)\b/))||has(/\b(leaderboard|share of voice)\b/)){
    const group=queryGap?gaps:scope, metric=mentionsAI?2:wantsFirst?1:0
    const ranking=rankers(group,metric),leader=ranking[0],winner=places.find(x=>x.name===leader?.name)
    const what=['local top three','first local position','AI answer'][metric]
    const summary=leader?leader.name+' appeared in the '+what+' at '+leader.n+' of '+group.length+' locations. '+business+' appeared at '+count([top,numbered,ai][metric],group)+'.':'No other businesses appeared in this selection.'
    return r(queryGap?'Who appears in the gaps':mentionsAI?'Leading AI competitors':'Leading local competitors',summary,p=>winner&&group.includes(p)&&winner.f[metric](p),mentionsAI?'ai':'local','Leading competitor',mentionsAI?'ai':'local',{rows:ranking.slice(0,4),rival:leader?.name,tab:2})
  }
  if(queryGap){
    return r(gaps.length+' gaps across '+N+' searches','These locations missed both the local top three and an AI inclusion. '+(highest?highest.name+' was in the top three at '+highest.n+' of the '+gaps.length+' gaps.':''),missing,'coverage','Visibility gaps','local',{notes:gaps.slice(0,4).map(p=>p.key+' · '+loc(p)+' local · '+(p.shown?'Other businesses in AI':'No AI Overview')),rival:highest?.name})
  }
  if(wantsCalls){
    const button=has(/\b(buttons?|tap\w*)\b/)
    const outside=has(/\b(outside|beyond|without|missed)\b/)
    const onOpen=opening||has(/\b(immediate\w*|right away)\b/)
    const phone=p=>p.phone&&(!outside||!top(p))
    const fn=button?(onOpen?p=>p.frame?.openingCall:p=>p.frame?.call):mentionsAI||outside?phone:openingNum
    const enough=scope.some(p=>p.frame)
    const what=button?'Call button confirmed':mentionsAI||outside?'Phone number in AI':'Number on the opening screen'
    const where=button&&!onOpen?'frame':mentionsAI||outside?'ai':'opening'
    const actual=has(/\b(most calls|fewest calls|calls came|calls from|how many|count|track\w*|number of|total|actual) (?:incoming |actual |customer |lost |missed )?(calls|taps|leads|bookings|clicks|conversions|sales)\b|\b(revenue|profit|cost per (?:lead|call))\b/)
    const title=actual?'This scan does not record calls or revenue':enough||mentionsAI?what+' · '+n(fn)+' of '+N:'Opening screens need review'
    const reason=has(/\b(why|down|dropped|decline|quiet|fewer|no calls|lost|dead)\b/)
    const text=(reason?'Search visibility alone cannot explain a change in calls. ':'')+
      (enough?n(p=>p.frame?.openingCall)+' opening screens and '+n(p=>p.frame?.call)+' later frames showed a Call button for '+business+'. ':'')+
      'The scan measures visibility. Actual taps, leads and revenue require separate tracking.'
    return r(title,text,fn,where==='opening'?'opening':where==='ai'?'ai':'local',what,where,{rows:stats(['Number on first screen',openingNum],['Number in AI text',p=>p.phone],['Number in AI outside top 3',p=>p.phone&&!top(p)],['Local #1 with ads above',blocked]),tab:4})
  }
  if(has(/\b(hours?|closed|open now|open late|open label|business open|open 24|24 7)\b/)){
    return r('Open label at '+n(p=>p.frame?.hours==='Open')+' locations','The label reflects the sampled frame at scan time. Other frames may not show hours. Check current opening hours separately.',p=>p.frame?.hours==='Open','local','Open label','frame',{tab:4})
  }
  if(opening){
    const type=wantsAds?'ads':mentionsAI?'ai':has(/\b(pack|map|local)\b/)?'local':null
    return r(type?n(p=>first(p)===type)+' matching opening screens':'What people saw first',openers.length?'Across '+openers.length+' reviewed opening screens, '+n(openingNum)+' showed the full phone number. These captures record what was visible before scrolling.':'There are no reviewed opening frames for these locations.',p=>first(p)&&(!type||first(p)===type),'opening','Opening screens','opening',{rows:stats(['Ads first',p=>first(p)==='ads'],['AI first',p=>first(p)==='ai'],['Map first',p=>first(p)==='local']),tab:4})
  }
  if(wantsAds){
    const lsa=has(/\b(lsa\w*|local services)\b/), top3=has(/\b(top 3|top three|3 pack)\b/), clean=has(/\b(without|no ads|zero ads)\b/)
    const paid=p=>p.above>0
    const fn=lsa?p=>p.ads.some(x=>x.where==='local_services'):p=>(wantsFirst?numbered(p):top3?top(p):true)&&(clean?p.above===0:paid(p))
    const den=wantsFirst?firsts:top3?n(top):measured
    const title=lsa?'Local Services Ads at '+n(fn)+' of '+N+' locations':n(fn)+' of '+den+(wantsFirst?' #1 results':top3?' top-three results':' measured rankings')+(clean?' had no ads above':' had ads above')
    return r(title,lsa?'This counts locations showing at least one Local Services Ad. Check the opening screen to see what led the page.':'Local Finder showed sponsored listings above '+business+' at '+n(paid)+' of '+measured+' measurable locations. The Finder count is separate from opening-screen placement.',fn,lsa?'opening':'ads',lsa?'Local Services Ads':'Finder ad positions',lsa?'opening':'ads',{rows:stats(['First locally',numbered],['#1 with ads above',blocked],['First screen led by ads',p=>first(p)==='ads']),tab:4})
  }
  if(has(/\b(both|combined|overlap|breakdown|together|union|coverage|reach|compare|versus|vs)\b/) && !has(/\b(outside|beyond|without|only)\b/)){
    const together=has(/\bboth\b/)
    return r(n(either)+' of '+N+' locations reached',n(both)+' locations appeared in both groups. Counting them once gives '+pct(n(either),N)+' combined coverage.',together?both:either,'coverage',together?'Both surfaces':'Combined reach','frame',{rows:stats(['Local top 3 and AI',both],['AI only',extra],['Top 3 only',p=>top(p)&&!ai(p)],['Neither',missing])})
  }
  if(mentionsAI){
    const only=has(/\b(outside|beyond|extra|additional|added|rescu\w*|lift|ai only|without|missed the pack|fill\w*|help\w*|offset|boost\w*|save\w*|despite)\b/)
    const absent=has(/\b(absent|left out|excluded|not included|not appear|omit\w*|missing|missing from|miss|not in|no ai|didnt|doesnt|did not|was not|wasnt|dont)\b/)
    const noOverview=has(/\b(no (?:ai|overview)|didnt trigger|did not trigger|wasnt shown)\b/)
    const names=has(/\b(prose|text|named)\b/)
    const cards=has(/\bcards?\b/)
    const fn=noOverview?p=>!p.shown:absent?p=>p.shown&&!p.ai:only?extra:wantsFirst?p=>p.featured===1:names?p=>p.named:cards?p=>p.featured:ai
    const label=noOverview?'No AI Overview':absent?'Omitted from a shown Overview':only?'AI beyond the local top 3':wantsFirst?'First AI card':names?'Named in the text':cards?'In an AI card':'AI inclusion'
    return r(label+' · '+n(fn)+' of '+N,'Google showed an AI Overview at '+n(p=>p.shown)+' locations. '+business+' appeared in '+n(ai)+' answers, including '+n(extra)+' outside the local top three. An appearance alone does not establish an endorsement.',fn,'ai',label,noOverview?'opening':'ai',{rows:stats(['First AI card',p=>p.featured===1],['Named in the text',p=>p.named],['Website cited',p=>p.site]),tab:1})
  }
  if(has(/\b(near miss\w*|almost|striking distance|close to|just outside|quick win\w*|low hanging fruit)\b/)){
    return r(n(near)+' locations ranked fourth or fifth','Start with these rankings when reviewing where the business is closest to the local top three. '+n(p=>near(p)&&p.ai)+' also appeared in AI.',near,'local','Fourth and fifth','local')
  }
  if(has(/\b(record\w*|replay|footage|videos?|evidence|receipts?|proof)\b/)){
    return r(n(p=>p.video)+' phone recordings','Select a pin to inspect the original recording. Open Evidence to browse by row, column or ZIP code.',p=>p.video,'local','Recordings','opening',{tab:3})
  }
  if(has(/20\+/)||has(/\b(20 plus|not found|unranked|outside top 20)\b/)){
    return r(n(p=>p.kind==='outside')+' reported 20+ results','The scan did not find a rank within its captured range. A single-business panel is a separate outcome.',p=>p.kind==='outside','local','Reported 20+','local',{notes:issue?[issue.key+' · '+issue.review.detail]:[]})
  }
  if(has(/\b(rank\w*|position\w*|local|top 3|top three|pack|map\w*|we win\w*|best|strong\w*|first place|solv)\b/)||wantsFirst){
    const ranked=match(p=>p.local),avg=ranked.length?(ranked.reduce((n,p)=>n+p.local,0)/ranked.length).toFixed(2):null
    const outside=has(/\b(outside|miss\w*|below)\b/)
    const fn=wantsFirst?numbered:outside?p=>!top(p):top
    const label=wantsFirst?'Local #1':outside?'Outside local top 3':'Local top 3'
    return r(label+' · '+n(fn)+' of '+N,(avg?'Average local rank was #'+avg+' across '+ranked.length+' ranked results. ':'')+(localLeader?localLeader.name+' held a top-three spot at '+localLeader.n+' locations.':''),fn,'local',label,'local',{rows:stats(['First locally',numbered],['Local top 3',top],['Single business panel',panel]),rival:localLeader?.name})
  }
  if(context||has(/\b(summary|summar\w*|overall|client\w*|owner|report|explain|takeaways?|insights?|findings?|performance|doing|perform\w*|scan|tell me|biggest|important|hello|hi|results?|business|market|keyword|query|search term)\b/)){
    return r(n(either)+' of '+N+' locations reached','For “'+s.keyword+'”, '+business+' ranked in the local top three at '+n(top)+' locations. AI added '+n(extra)+' more. '+adsOnFirst+' of '+firsts+' first-place rankings still had ads above them in Local Finder.',extra,'coverage','AI beyond top 3','ai',{rows:stats(['Local top 3',top],['Included in AI',ai],['Neither',missing]),tab:4})
  }
  return {title:'I can’t verify that from this report',text:'Try a question about local rank, paid results, AI answers, competitors, phone visibility or a specific pin such as '+selected.key+'. This assistant only reads the current Chrome report.',unknown:true}
}

const screened=all.some(p=>p.journey?.visible!=null)
const suggestions=[
 screened?[Phone,'Where was the listing detected on the first screen?']:all.some(p=>p.frame)?[Phone,'Why might calls be quiet despite good rankings?']:[MapPin,'Which #1 results had ads above?'],
 hasAI?[Sparkles,'Where did AI reach beyond the local top 3?']:screened?[Search,'How many screen changes before the listing?']:[UsersRound,'Who leads locally?'],
 [UsersRound,'Who outranks us in the gaps?'],
 [ListChecks,'What should I prioritize over the next 30 days?']
]
const tabNames={1:'AI visibility',2:'Competitors',3:'Evidence',4:'Conversion',5:'History'}
const nextQuestions=['Where are the gaps?','Who leads locally?',screened?'What appeared first?':'Which #1 results had ads above?','What changed?','Summarize for my client']
function Response({result,open,jump,compare,go,client}){
  const {title,text,context,notes,rows,pins=[],where,layer,label,rival,tab}=result
  const [more,expand]=useState(false)
  const extras=pins.length-5
  const canRoute=tab&&(!client||[3,4].includes(tab))
  return <div className="ask-response">
    <div className="ask-sig"><Sparkles size={14}/> {input.brand?.name||'Stakeout'} <span>{context||'Scan analysis'}</span></div>
    <h3>{title}</h3>
    <p>{text}</p>
    {notes?.length>0&&<ul>{notes.map((note,i)=><li key={i}>{note}</li>)}</ul>}
    {rows?.length>0&&<div className="ask-facts">{rows.map(({name,n})=><div key={name}><span>{name}</span><b>{n}</b></div>)}</div>}
    {pins.length>0&&<div className="ask-proof">
      <div>{pins.every(p=>p.video)?'Search recordings':'Search locations'} · {pins.length}</div>
      <div>{(more?pins:pins.slice(0,5)).map(p=><button key={p.key} onClick={()=>open(p,pins,where)} aria-label={'Open '+p.key+(p.video?' recording':' results')}>{p.video?<Play size={10} fill="currentColor"/>:<MapPin size={11}/>}{p.key}</button>)}
      {extras>0&&<button onClick={()=>expand(!more)} aria-expanded={more}>{more?'Less':'+'+extras}</button>}</div>
    </div>}
    <div className="ask-links">
      {pins.length>0&&<button onClick={()=>jump({label:label||'Answer locations',fn:p=>pins.some(x=>x.key===p.key),layer,id:'ask-'+layer+'-'+pins.map(x=>x.key).join('-')})}><Map size={14}/>Show on map</button>}
      {rival&&!client&&<button title={rival} onClick={()=>compare(rival)}>Compare rival <ArrowUpRight size={14}/></button>}
      {canRoute&&<button onClick={()=>go(tab)}>{tabNames[tab]} <ArrowRight size={14}/></button>}
    </div>
  </div>
}

export default function Ask({close,jump,open,compare,selected,client,go}){
  const [history,set]=useState([])
  const [draft,edit]=useState('')
  const holder=useRef(),entry=useRef(),transcript=useRef(),last=useRef()
  const pin=selected||all[0]
  useEffect(()=>{
    const m=holder.current
    m.showModal()
    if(matchMedia('(pointer:fine)').matches)entry.current.focus({preventScroll:true})
    return ()=>m.close()
  },[])
  useLayoutEffect(()=>{
    const log=transcript.current
    log.scrollTop=history.length?Math.max(0,last.current.offsetTop-12):0
  },[history])
  function ask(question){
    const q=question.trim().slice(0,320).replace(/https?:\/\/\S+|[a-zA-Z\d_-]{28,}/gi,'[link or ID omitted]')
    if(!q)return
    const result=answer(q,pin,history.at(-1)?.result)
    set(h=>[...h.slice(-15),{q,result}])
    edit('')
    if(matchMedia('(pointer:fine)').matches)entry.current.focus({preventScroll:true})
    else entry.current.blur()
  }
  return <dialog className="ask-panel" ref={holder} aria-label={askName} onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.target===holder.current)close()}}>
    <div className="ask-shell" onKeyDown={e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight')e.stopPropagation()}}>
      <div className="ask-head">
        <div className="ask-icon"><Sparkles size={19}/></div>
        <div><h2>{askName}</h2><span>{date()} · {all.length} locations</span></div>
        {!!history.length&&<button aria-label="Clear conversation" title="Start over" onClick={()=>{set([]);edit('')}}><RotateCcw size={16}/></button>}
        <button title="Close" aria-label={'Close: '+askName} onClick={close}><X size={20}/></button>
      </div>
      <div className="ask-scroll" ref={transcript} role="log" aria-live="polite">
        {!history.length?<div className="ask-intro">
          <div className="ask-overline"><MapPin size={14}/>{place} · Mobile Chrome</div>
          <h3>What did searchers see?</h3>
          <p>Explore the results for <strong>{business}</strong> and inspect the locations behind each answer.</p>
          <div className="ask-query"><Search size={14}/>{s.keyword}</div>
          <button className="ask-spot" onClick={()=>ask('What happened at '+pin.key+'?')}>
            {pin.media&&<img src={'?asset=frames/'+pin.key+'.webp'} alt=""/>}
            <span><small>Selected location</small><strong>Explain {pinName(pin)}</strong><span>{loc(pin)} local{hasAI?' · '+(pin.shown?aival(pin)+' in AI':'No AI Overview'):pin.above!=null?' · '+pin.above+' ads above':''}</span></span>
            <ArrowUpRight size={17}/>
          </button>
          <div className="ask-prompts"><div>Explore this scan</div>{suggestions.map(([I,q])=><button key={q} onClick={()=>ask(q)}><I size={16}/><span>{q}</span><ChevronRight size={16}/></button>)}</div>
        </div>:history.map(({q,result},i)=><div className="ask-turn" key={i+'-'+q} ref={i===history.length-1?last:null}><div className="ask-q">{q}</div><Response result={result} open={open} jump={jump} compare={compare} go={go} client={client}/></div>)}
        {!!history.length&&<div className="ask-more">{nextQuestions.filter(q=>q!==history.at(-1)?.q).slice(0,3).map(q=><button key={q} onClick={()=>ask(q)}>{q}</button>)}</div>}
      </div>
      <div className="ask-bottom">
        <form onSubmit={e=>{e.preventDefault();ask(draft)}}>
          <input ref={entry} placeholder="Ask about this scan…" aria-label="Question about this scan" maxLength={320} value={draft} onChange={e=>edit(e.target.value)} autoComplete="off"/>
          <button type="submit" disabled={!draft.trim()} aria-label="Ask question"><ArrowUp size={19}/></button>
        </form>
        <div><ShieldCheck size={13}/>On-device answers from this report only</div>
      </div>
    </div>
  </dialog>
}
