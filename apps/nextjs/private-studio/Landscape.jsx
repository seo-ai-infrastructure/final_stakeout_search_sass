import {AiMark,Beacon} from './Overview'
import {aiDescription,isPanel} from './overview.mjs'
import {rankMark} from './mapLayers.mjs'
import {center,Radius,CenterPin} from './MapReference'
import {Neighborhoods,ground} from './Neighborhoods'
import {measured} from './local.mjs'
import {inPack} from './signals.mjs'
import {input, hasAI, completeAI, historyScans, reviewed} from './input';
import React, {useRef, useState, useLayoutEffect, useId} from 'react'
import {Plus, Minus, RotateCcw, RotateCw, LocateFixed, ChartNoAxesColumnIncreasing} from 'lucide-react'

const initial = 18
const clamp = (x,lo,hi) => Math.max(lo,Math.min(hi,x))
const nice = x => Math.round(x*100)/100
const names = {local:'Local rank',ai:'AI card position'}
const stateNames = {'—':'No overview','×':'Absent','1-Box':'Single business panel','✓':'Included in AI without a card rank','Text':'Text only','20+':'20+','AI':'AI Local Pack Only','N/A':'No local pack'}

// Orthographic projection, in miles. Map plane and column feet share the
// same transform. Height is proportional to the pin’s fixed tract-weighted share of the grid.
function project(points, map, width, height, angle, zoom, selected, layer, symbol) {
  const a=angle*Math.PI/180, ca=Math.cos(a), sa=Math.sin(a)
  const anchor = points[0]
  const candidates = points.flatMap(p=>{
    const dx=Math.abs(p.col-anchor.col),dy=Math.abs(p.row-anchor.row)
    return [dx?Math.abs(p.lng-anchor.lng)/(dx*map.degreesPerMileX):null,dy?Math.abs(p.lat-anchor.lat)/(dy*map.degreesPerMileY):null]
  }).filter(v=>v>0)
  const step=candidates.length?candidates.sort((a,b)=>a-b)[Math.floor(candidates.length/2)]:map.heightMiles/5
  const rows=points.map(p=>{
    const east=(p.x-.5)*map.widthMiles/step
    const south=(p.y-.5)*map.heightMiles/step
    const [value,color]=symbol(p,layer)
    const power=p.power
    return {p,x:east*ca-south*sa,depth:east*sa+south*ca,power,value,color}
  })
  // A steeper view near straight-on bearings keeps the caps separated.
  const aligned = Math.pow(Math.cos(a*2),8)
  const tilt=.62 + .08*aligned
  const room = Math.max(130,height-118)
  const horizontal=Math.max(1,...rows.map(r=>Math.abs(r.x)*2))
  const vertical=Math.max(1,...rows.map(r=>Math.abs(r.depth)*2))
  const base = Math.min((width-20)/(horizontal+.48),room/(vertical*tilt+1.07))
  const cell=base*zoom, scale=cell/step
  const diameter=clamp(cell*.445,Math.min(20,cell*.435),34)
  // Avoid covering numbers on neighboring columns when rows align during a turn.
  let lift=1.2
  for(const [dx,dy] of [[1,0],[0,1],[1,1],[1,-1]]){
    const lane=Math.abs(dx*ca-dy*sa)
    const runway=Math.abs(dx*sa+dy*ca)*tilt
    const t=clamp((lane-.36)/.18,0,1)
    const g=t*t*(3-2*t)
    lift=Math.min(lift, Math.max(.65,runway-.24)*(1-g)+1.2*g)
  }
  const peak=Math.max(0,...points.map(p=>p.power||0))
  for(const r of rows) {
    r.ground=r.depth*tilt
    r.h=peak && r.power!=null ? lift*r.power/peak : 0
    r.top=r.ground-r.h
  }
  const high=Math.min(...rows.map(r=>r.top))
  const low=Math.max(...rows.map(r=>r.ground))
  const aim=rows.find(r=>r.p.key===selected?.key)
  const t=clamp((zoom-1)/.6,0,1)
  const centerX=width/2-cell*(aim?aim.x*t:0)
  const centerY=54+room/2-cell*((high+low)/2*(1-t)+(aim?(aim.top+aim.ground)*.5*t:0))
  const matrix=[ca*scale,sa*scale*tilt,-sa*scale,ca*scale*tilt,centerX,centerY]
  rows.forEach(r=>{
    r.left=nice(centerX+cell*r.x)
    r.y=nice(centerY+cell*r.ground)
    r.rise=nice(cell*r.h)
  })
  return {rows,diameter,matrix}
}

function Column({face,r,diameter,chosen,active,onSelect,level,layer,volume,neighborhoods}){
  const {p,left,y,color}=r
  const rise=neighborhoods?0:r.rise
  const mark=layer==='local'?rankMark(p):null
  const value=mark?.label??r.value
  const visible=volume==='all'||(measured(p)&&(volume==='won'?inPack(p):!inPack(p)))
  const description=[p.key,layer==='ai'?aiDescription(p):isPanel(p)?(p.kind==='own_onebox'?'Your 1-Box':'Rival 1-Box'):stateNames[value]||names[layer]+' '+value,
    p.power==null?'Buying power unavailable':(100*p.power).toFixed(2)+'% of buying power',
    p.shown?'AI Overview triggered':''].filter(Boolean).join(' · ')
  const font=diameter*(value==='1-Box'?.26:String(value).length>2?.32:.39)
  if(face)return !rise?null:<div className={'geo-face '+color+(active&&visible?'':' rs-faint')} aria-hidden="true"
    style={{left,top:y-rise-diameter/2,width:diameter,height:rise+diameter,zIndex:level,'--mark':'var(--color)',...mark?.style}}>
    {rise>0&&<svg aria-hidden="true" width={diameter} height={rise+diameter} className="geo-prism">
      <g transform={'translate('+diameter*.06+' '+diameter*.15+') scale('+diameter/100+' 1)'}>
        <path d={'M0 '+diameter*.21+'h67v'+rise+'H0Z'} fill="var(--mark)"/>
        <path d={'M67 '+diameter*.21+'l20 '+(-diameter*.21)+'v'+rise+'l-20 '+diameter*.21+'Z'} fill="var(--mark)" style={{filter:'brightness(.67)'}}/>
        <path d={'M20 0H87L67 '+diameter*.21+'H0Z'} fill="var(--mark)" style={{filter:'brightness(1.32)'}}/>
      </g>
    </svg>}
  </div>
  return <button type="button" className={'rs-column geo-column '+color+(active&&visible?'':' rs-faint')}
    aria-label={description} title={description} aria-pressed={chosen} onClick={()=>onSelect(p)}
    style={{left,top:y-diameter/2,width:diameter,height:diameter,zIndex:level,
      '--px':diameter+'px','--rs-rise':rise+'px','--rs-font':font+'px','--mark':'var(--color)',...mark?.style}}>
    <span className="rank-disc">{layer==='ai'?<AiMark p={p}/>:isPanel(p)?<Beacon p={p}/>:value}</span>
  </button>
}

export default function Landscape({areas,neighborhoods,volume='all',points, selected, onSelect, image, background, layer, symbol, active, map}){
  const holder=useRef(null), drag=useRef(null)
  const [size,setSize]=useState([760,500])
  const [zoom,setZoom]=useState(1)
  const [angle,setAngle]=useState(initial)
  const id=useId().replace(/:/g,'')
  useLayoutEffect(()=>{
    const observer=new ResizeObserver(([entry])=>{
      const {width,height}=entry.contentRect
      if(width>0&&height>0)setSize([width,height])
    })
    observer.observe(holder.current)
    return ()=>observer.disconnect()
  },[])
  const [w,h]=size
  const {rows,diameter,matrix}=project(points,map,w,h,angle,zoom,selected,layer,symbol)
  const slab={x:-map.widthMiles/2,y:-map.heightMiles/2,width:map.widthMiles,height:map.heightMiles}
  const light=background==='light'
  const offsetX=(center[0]-.5)*map.widthMiles,offsetY=(center[1]-.5)*map.heightMiles
  const cx=matrix[4]+matrix[0]*offsetX+matrix[2]*offsetY
  const cy=matrix[5]+matrix[1]*offsetX+matrix[3]*offsetY
  const base=ground(background,image)
  const sheet=base.wide?{x:slab.x*2,y:slab.y*2,width:slab.width*2,height:slab.height*2}:slab
  const sorted=rows.slice().sort((a,b)=>a.depth-b.depth)
  const ranks=Object.fromEntries(sorted.map(({p},i)=>[p.key,i+1]))
  function start(e){
    if(e.button!==0||e.target.closest('button'))return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current={x:e.clientX,start:angle,id:e.pointerId}
  }
  function update(e){
    if(drag.current?.id===e.pointerId)setAngle(drag.current.start+(e.clientX-drag.current.x)*230/w)
  }
  function end(){drag.current=null}
  function change(by){setZoom(z=>nice(clamp(z+by,.8,2.2)))}
  function reset(){setZoom(1);setAngle(initial)}
  const current=Math.round(((angle%360)+360)%360)
  return <div ref={holder} className={'rank-scene rs-'+background}
    role="group" aria-label={neighborhoods?"Neighborhoods by owner-occupied homes. Drag to rotate.":"Column height shows grid buying power. Color shows placement. Drag to rotate."}>
    <div className="rs-field" onPointerDown={start} onPointerMove={update} onPointerCancel={end} onPointerUp={end} onLostPointerCapture={end}>
      <div className="rs-glow" style={{backgroundImage:'url('+image+')',opacity:.08}}/>
      <svg className="rs-map" width="100%" height="100%" viewBox={'0 0 '+w+' '+h} aria-hidden="true">
        <defs>
          <radialGradient id={id+'shade'} r="73%">
            <stop offset="0" stopColor={light?'#879ab5':'#020b1a'} stopOpacity={light?.03:.06}/>
            <stop offset=".68" stopColor={light?'#6d85aa':'#030e20'} stopOpacity=".18"/>
            <stop offset="1" stopColor="#061124" stopOpacity=".58"/>
          </radialGradient>
        </defs>
        <g transform={'matrix('+matrix.join(' ')+')'}>
          <image {...sheet} className={base.night?'osm-night':''} href={base.image} preserveAspectRatio="none"/>
          <Neighborhoods areas={areas} {...slab} raised={neighborhoods} matrix={matrix}/>
          {layer==='local'&&<Radius {...slab}/>}
          <rect {...sheet} fill={'url(#'+id+'shade)'}/>
        </g>
      </svg>
      {layer==='local'&&<CenterPin left={cx} top={cy}/>}
      {[true,false].map(face=><div key={String(face)} className="rs-columns">
        {rows.map(r=><Column face={face} neighborhoods={neighborhoods} volume={volume} key={r.p.key} r={r} layer={layer} diameter={diameter} chosen={selected?.key===r.p.key} active={active(r.p)} onSelect={onSelect} level={ranks[r.p.key]}/>)}
      </div>)}
    </div>
    <div className="rs-toolbar">
      <div className="rs-note"><ChartNoAxesColumnIncreasing size={15}/>{neighborhoods?'Owner-occupied homes':'Buying power'}</div>
      <div className="rs-controls">
        <button type="button" title="Rotate left" aria-label="Rotate left" onClick={()=>setAngle(a=>a-45)}><RotateCcw/></button>
        <button type="button" title="Point north up" aria-label={'North is '+current+' degrees clockwise. Point north up'} onClick={()=>setAngle(0)}>
          <svg viewBox="0 0 24 24" style={{transform:'rotate('+angle+'deg)'}} aria-hidden="true">
            <path d="M12 0 6 13 12 11 18 13Z" fill="#ff555f"/><path d="M12 24 6 13 12 15 18 13Z" fill="#e7ecf3"/>
          </svg>
        </button>
        <button type="button" title="Rotate right" aria-label="Rotate right" onClick={()=>setAngle(a=>a+45)}><RotateCw/></button>
        <button type="button" title="Zoom out" aria-label="Zoom out" disabled={zoom<=.8} onClick={()=>change(-.2)}><Minus/></button>
        <button type="button" title="Zoom in" aria-label="Zoom in" disabled={zoom>=2.2} onClick={()=>change(.2)}><Plus/></button>
        <button type="button" title="Reset 3D view" aria-label="Reset 3D view" onClick={reset}><LocateFixed/></button>
      </div>
    </div>
  </div>
}
