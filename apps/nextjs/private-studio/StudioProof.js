import {input, hasAI, completeAI, historyScans, reviewed} from './input';
import {s,profile,business,place,date,time,pinName,stamp,loc,aival,organic,panel} from './data'
const {annotations={},StudioTimes:times={},StudioWindows:windows={}}=reviewed;
// Native H.264 presentation timestamps (microseconds). These screen captures are
// variable rate. A one-frame step can span considerably longer than 1/30 second.
export const timestamps = p => (s.createdAt===profile.recordedAt && times[p.key]) || input.videoTimes?.[p.key] || []
export const precise = t => stamp(t)+'.'+String(Math.floor((t%1)*1000+.00001)).padStart(3,'0')
export const markTime = t => Number.isInteger(t) ? stamp(t) : precise(t).replace(/0+$/,'')
export const positions = {business:'#0a9c67',phone:'#087edb',ad:'#dd760d',call:'#8351e8'}
export const labels = {business:'Business',phone:'Phone number',ad:'Paid result',call:'Call button'}
export function sampleIndex(ts,seconds){
 const u=seconds*1e6+2
 let lo=0, hi=ts.length
 while(lo<hi){const mid=(lo+hi)>>>1;if(ts[mid]<=u)lo=mid+1;else hi=mid}
 return lo-1
}
export function thumbnail(p) {
 const first=input.videoChapters?.[p.key]?.find(m=>m.opening)||input.videoChapters?.[p.key]?.[0]
 return p.video && first ? '?asset=chapters/'+p.key+'-'+first.time+'.webp' : null
}
export function moments(p) {
 // Named moments come from this recording only. They never imply an opening-screen review.
 const indexed=input.videoChapters?.[p.key]
 if(p.video && indexed?.length)return indexed.map(m=>({...m,extracted:true,opening:!!m.opening,business:m.time===p.journey?.at,boxes:[],range:null,
   src:'?asset=chapters/'+p.key+'-'+m.time+'.webp',index:sampleIndex(timestamps(p),m.time),seek:m.time}))
 const list=p.chapters.map((m,i)=>({...m,opening:!i,src:'?asset=chapters/'+p.key+'-'+m.time+'.webp'}))
 if(p.media)list.push({time:p.media.time,type:'frame',label:p.frame?.call?'Call button':p.frame?.hours?'Business listing':'Result details',src:'?asset=frames/'+p.key+'.webp'})
 return list.sort((a,b)=>a.time-b.time).map(m=>{
   const id=p.key+'-'+m.time
   const measured=s.createdAt===profile.recordedAt
   // Each window contains the contiguous matching decoded frames surrounding
   // the verified still, followed by the exact source index for frame stepping.
   const range=measured?windows[id]:null
   const ts=timestamps(p)
   const frame=sampleIndex(ts,m.time)
   // Some chapter times land between two samples. If the earlier image is
   // different, begin at the actual matching sample instead of flashing it.
   const index=range && (frame<range[0] || frame>range[1]) ? range[2] : frame
   const seek=index===frame ? m.time : ts[index]/1e6+.001
   return {...m,boxes:measured?annotations[id]||[]:[],range,index,seek}
 })
}
export function selectMoment(marks,initial,p){
 const match=typeof initial==='number'?m=>Math.abs(m.time-initial)<.0001:
   initial==='review'?m=>m.time===p.review?.time:
   initial==='business'?m=>m.business:
   initial==='opening'?m=>m.opening:
   initial==='ads'?m=>m.type==='ads'||m.type==='finder':
   initial==='summary'?m=>m.type==='frame':
   m=>m.type===initial
 return marks.find(match)||marks.find(m=>m.type===initial)||marks.find(m=>m.type==='frame')||marks.find(m=>m.opening)||marks[0]
}
export function observation(p,m){
 if(!m)return ''
 if(m.extracted&&m.opening&&typeof p.journey?.visible==='boolean')return (p.journey.visible?'The listing was detected on the first readable results screen.':'No confident listing match on this screen. Check the frame to confirm.')+(p.journey.call===false?' No call button for this business is visible.':'')
 if(m.business&&p.journey?.depth>0)return 'Listing detected after '+p.journey.depth+' screen change'+(p.journey.depth===1?'':'s')+'.'
 if(m.extracted&&m.time===p.journey?.listing){
  const {hours,stars,reviews}=p.journey
  const details=[hours,stars!=null&&stars+' stars',reviews!=null&&reviews+' reviews'].filter(Boolean)
  if(details.length)return 'The listing shows '+details.join(' · ')+'.'
 }
 if(m.extracted&&m.label==='Local results')return 'Local section detected. Play from here to inspect the businesses.'
 if(m.extracted)return 'Recorded at '+pinName(p)+'. Play from this frame or use the arrows to step through the capture.'
 if(m.type==='frame')return p.frame?.note||'The selected result from the original mobile recording.'
 if(m.time===p.review?.time)return p.review.detail
 if(m.opening){
  if(p.frame?.openingAd)return p.frame.openingAd+' was the first visible advertiser.'
  if(p.frame?.openingPhone)return 'The full business phone number is visible before scrolling.'
  if(p.frame?.openingPhone===false)return 'The full business phone number is outside the first screen.'
  return 'The opening search result from the original recording.'
 }
 if(m.type==='ai')return p.ai?'The full AI answer included '+business+'.':'The answer included other businesses.'
 if(m.type==='finder')return p.above==null?'The ad count above this business was unmeasured.':p.above?p.above+(p.above===1?' paid placement appeared':' paid placements appeared')+' above the listing in Local Finder.':'No paid placements appeared above the listing in Local Finder.'
 if(m.type==='local')return panel(p)?'Google displayed '+p.competitors[0]+' alone.':p.kind==='none'?'Google showed no regular local pack at this location.':'The reported local rank was '+loc(p)+'.'
 if(m.type==='organic')return organic(p)?s.targetDomain+' ranked #'+organic(p)+'.':'The tracked domain was outside the captured organic results.'
 return 'Paid placement in the original search.'
}
async function image(src){
 const img=new Image()
 img.src=src
 await img.decode()
 return img
}
function exportPNG(rows,brand,annotate,shots,logo) {
 const canvas=document.createElement('canvas')
 const w=canvas.width=1240,h=canvas.height=1400
 const ctx=canvas.getContext('2d')
 const ink='#f2f5fc', muted='#b1bccb', line='#2a3545', accent=brand?.color||'#ef4448'
 const rect=(x,y,width,height,r,c)=>{ctx.fillStyle=c;ctx.beginPath();ctx.roundRect(x,y,width,height,r);ctx.fill()}
 const text=(value,x,y,size,color=ink,weight=600,max=1120,align='left')=>{
   ctx.font=weight+' '+size+'px Inter, sans-serif'
   ctx.fillStyle=color;ctx.textAlign=align;ctx.fillText(value,x,y,max)
 }
 const paragraph=(value,x,y,width)=>{
   let row=''
   ctx.font='500 26px Inter, sans-serif'
   for(const word of value.split(/\s+/)){
    if(row&&ctx.measureText(row+' '+word).width>width){text(row,x,y,26,muted,500,width);y+=39;row=''}
    row+=(row?' ':'')+word
   }
   text(row,x,y,26,muted,500,width)
 }
 const bg=ctx.createLinearGradient(0,0,w,h)
 bg.addColorStop(0,'#161f2c');bg.addColorStop(1,'#090d14')
 rect(0,0,w,h,0,bg);rect(0,0,w,8,0,accent)
 let nameX=56
 if(logo){
   const logoW=Math.min(brand?.logo?152:194,56*logo.naturalWidth/logo.naturalHeight)
   const logoH=logoW*logo.naturalHeight/logo.naturalWidth
   ctx.drawImage(logo,nameX,60-logoH/2,logoW,logoH);nameX+=logoW+20
 }
 if(brand?.name&&(!logo||brand.logo))text(brand.name,nameX,71,29,ink,700,625-nameX)
 if(!logo&&!brand?.name)text('Stakeout Search',nameX,71,29,ink,700)
 text(place+'   ·   '+date(),1184,70,24,muted,500,490,'right')
 rect(56,104,1128,2,0,line)
 text(business,56,171,47,ink,700)
 text('“'+s.keyword+'”',56,217,29,muted,500)
 text('MOBILE CHROME',1184,215,19,muted,600,340,'right')
 rows.forEach(({p,m},i)=>{
   const x=56+588*i,y=305
   text(pinName(p)+'   ·   '+markTime(m.time),x,277,25,ink,600,200)
   text(m.label,x+540,277,24,muted,500,325,'right')
   rect(x-5,y-5,550,970,9,'#414d62')
   ctx.drawImage(shots[i],x,y,540,960)
   if(annotate)for(const b of m.boxes){
    ctx.strokeStyle=positions[b.kind];ctx.lineWidth=3
    ctx.beginPath();ctx.roundRect(x+b.x*540,y+b.y*960,b.w*540,b.h*960,5);ctx.stroke()
   }
   if(rows.length===2){
    const detail='Local '+(p.review?'under review':loc(p))+'   ·   AI '+aival(p)+'   ·   '+(p.above==null?'Ads unmeasured':p.above+' ads above')
    text(detail,x,1317,22,ink,600,533)
   }
 })
 if(rows.length===1){
  const {p,m}=rows[0]
  const x=654
  rect(x,309,54,6,3,accent)
  text(m.opening?'Opening screen':m.label,x,381,41,ink,700,523)
  paragraph(observation(p,m),x,441,516)
  const facts=[
   ['Local result',p.review?'Under review':loc(p)],['AI Overview',aival(p)],
   ['Finder ads above',p.above??'Unmeasured'],['Organic rank',organic(p)?'#'+organic(p):'Not captured']]
  facts.forEach(([label,v],i)=>{
   const y=730+i*91
   rect(x,y-52,527,2,0,line)
   text(label,x,y,25,muted,500,255)
   text(String(v),1182,y,29,ink,600,248,'right')
  })
  rect(x,1046,527,2,0,line)
  text('SEARCH LOCATION',x,1114,18,muted,600)
  text(place+' '+p.zip,x,1166,31,ink,600,519)
  text(time(p.started)+'   ·   '+p.lat.toFixed(5)+', '+p.lng.toFixed(5),x,1210,22,muted,500,519)
  if(annotate&&m.boxes.length)text('Highlights added to the original frame',56,1315,21,muted,500)
 }
 rect(56,1341,1128,1,0,line)
 text('Screen evidence   /   '+(rows.length===1?'Single location':'Two locations'),56,1381,20,muted,500)
 text(brand?.name||'Stakeout Search',1184,1381,21,ink,600,500,'right')
 return canvas
}
export async function saveEvidence(rows,brand,annotate){
 if(document.fonts)await document.fonts.ready
 const custom=brand?.logo&&/^data:image\//.test(brand.logo)
 const logoSrc=custom?brand.logo:(!brand?.name||brand.name==='Stakeout Search'?input.logo:'')
 const [shots,logo]=await Promise.all([Promise.all(rows.map(({m})=>image(m.src))),logoSrc?image(logoSrc).catch(()=>null):null])
 const canvas=exportPNG(rows,brand,annotate,shots,logo)
 const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'))
 if(!blob)throw new Error('PNG export failed')
 const link=document.createElement('a')
 link.href=URL.createObjectURL(blob)
 link.download='Search-evidence-'+rows.map(({p,m})=>p.key+'-'+m.time+'s').join('-vs-')+'.png'
 document.body.appendChild(link);link.click();link.remove()
 setTimeout(()=>URL.revokeObjectURL(link.href),60000)
}
