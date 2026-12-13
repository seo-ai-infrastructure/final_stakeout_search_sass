import {swipe} from './insights';
import {input, hasAI, completeAI, historyScans, reviewed} from './input';
import React, {useState, useMemo, useRef, useEffect, useLayoutEffect} from 'react'
import {ArrowRight, ArrowUpRight, AlertTriangle, Check, Columns2, Eye, EyeOff, ImageDown, Link2, MapPin, Minimize2, Pause, Play, Presentation, SkipBack, SkipForward, StepForward, StepBack, Unlink, X} from 'lucide-react'
import {all, business, place, time, pinName, stamp, panel, loc, co, places, theirLocal, theirAI} from './data'
import {Arrows, Breakdown} from './ui'
import {timestamps, precise, markTime, positions, labels, sampleIndex, moments, selectMoment, observation, saveEvidence} from './StudioProof'

const phase = {
  query:'summary',
  local: 'local',
  finder: 'ads',
  organic: 'organic',
  ads: 'ads',
  frame: 'summary',
  ai: 'ai'
};
const hue = {
  query:'cyan',
  local: 'green',
  finder: 'gold',
  organic: 'cyan',
  ads: 'gold',
  frame: 'cyan',
  ai: 'purple'
};
function CompareList({
  p,
  rival,
  setRival
}) {
  const people = places.map(x => x.name);
  return <div className="match-pin">
  <h3>Compare at {pinName(p)}</h3>
  <select aria-label="Compare with" value={rival} onChange={e => setRival(e.target.value)}>{people.map(x => <option key={x} value={x}>{x}</option>)}</select>
  <div className="duel"><div><small>Business</small><b>{business}</b><b>{rival}</b></div>
    {['Local rank', 'AI answer', 'Single business', 'Paid placement'].map((t, i) => i===1&&!hasAI?null:<div key={t}><small>{t}</small>{[business, rival].map(n => <span key={n}>{[theirLocal(p, n), theirAI(p, n), panel(p) && co(p, n) === 1 ? 'Yes' : '—', p.ads.some(a => a.name === n) ? 'Seen' : '—'][i]}</span>)}</div>)}
  </div>
  <p>Ranks come from the local list. A dash means there was no matching entry in the captured results.{hasAI?' AI inclusion alone does not establish card order.':''}</p>
 </div>;
}
function useDeck(p, initial) {
  const marks = useMemo(() => moments(p), [p])
  const first = selectMoment(marks, initial, p)
  const samples = timestamps(p)
  const [still, show] = useState(initial === 'play' ? null : first)
  const [at, seek] = useState(still?.seek || 0)
  const [frame, setFrame] = useState(null)
  const [playing, play] = useState(false)
  const [failed, fail] = useState(false)
  const [loading, load] = useState(false)
  const [duration, setDuration] = useState(p.media?.duration || input.videoDurations?.[p.key] || 0)
  const [speed, setSpeed] = useState(1)
  const video = useRef(null)
  const pending = useRef(null)
  // Only draw on the saved photo or a verified sequence of decoded images.
  const matched = still || (frame != null && marks.find(m => m.range && frame >= m.range[0] && frame <= m.range[1]))
  const mark = matched || marks.filter(m => m.seek <= at + .001).at(-1)
  const current = still?.index ?? frame ?? sampleIndex(samples, at)
  const target = matched || mark || marks[0]
  const previous = marks.filter(m => m.seek < at - .01 && m !== matched).at(-1)
  const next = marks.find(m => m.seek > at + .01 && m !== matched)
  function pause() {
    video.current?.pause()
    play(false)
    load(false)
  }
  function cue(m) {
    if (!m) return
    pause()
    pending.current = null
    setFrame(null)
    show(m)
    seek(m.seek)
  }
  function rate(value) {
    setSpeed(value)
    if (video.current) video.current.playbackRate = value
  }
  function start(t, run = false) {
    const v = video.current
    if (!v) return
    if (failed) { fail(false); v.load() }
    if (!run) pause()
    const dest = Math.max(0, Math.min(t, duration ? duration - .0001 : t))
    seek(dest)
    show(null)
    setFrame(null)
    if (v.readyState >= 1) {
      v.currentTime = dest
      pending.current = null
    } else {
      pending.current = dest
      if (v.networkState <= 1) v.load()
    }
    load(true)
    if (run) {
      v.playbackRate = speed
      v.play().catch(err => {
        if (err.name === 'AbortError') return
        load(false)
        play(false)
        if (v.error) fail(true)
      })
    }
  }
  function toggle() {
    if (playing || loading) pause()
    else start(duration && at >= duration - .01 ? 0 : at, true)
  }
  useEffect(() => {
    if (initial === 'play' && p.video) start(marks[0]?.extracted ? (marks.find(m=>m.opening)||marks[0]).seek : 0, true)
  }, [])
  useEffect(() => {
    const v = video.current
    if (!v || still || failed) return
    let id
    if (!v.requestVideoFrameCallback) {
      // Older browsers only dispatch timeupdate a few times per second.
      function tick() {
        if (!v.seeking && !v.paused && pending.current==null) setFrame(sampleIndex(samples,v.currentTime))
        id=requestAnimationFrame(tick)
      }
      id=requestAnimationFrame(tick)
      return ()=>cancelAnimationFrame(id)
    }
    function update(_, meta) {
      if (pending.current == null && !v.seeking) {
        setFrame(sampleIndex(samples,meta.mediaTime))
        if (!v.paused) seek(v.currentTime)
      }
      id = v.requestVideoFrameCallback(update)
    }
    id = v.requestVideoFrameCallback(update)
    return () => v.cancelVideoFrameCallback(id)
  }, [still, failed, samples])
  function updateTime(e) {
    const v = e.currentTarget
    if (still || pending.current !== null || v.seeking) return
    seek(v.currentTime)
    if (!v.requestVideoFrameCallback || v.paused) setFrame(sampleIndex(samples, v.currentTime))
  }
  const videoProps = {
    ref: video, playsInline:true, muted:true, preload:p.media||input.videoDurations?.[p.key]?'none':'metadata', src:p.video,
    onLoadedMetadata: e => {
      const v = e.currentTarget
      setDuration(v.duration)
      if (pending.current != null) {
        v.currentTime = pending.current
        pending.current = null
      }
      v.playbackRate = speed
    },
    onPlay: () => play(true), onPlaying: () => load(false),
    onPause: () => {play(false); load(false)},
    onCanPlay: () => load(false), onWaiting: () => load(true),
    onTimeUpdate: updateTime,
    onSeeking: () => setFrame(null),
    onSeeked: e => {load(false); updateTime(e)},
    onError: () => {fail(true); load(false); play(false); setFrame(null)}
  }
  return {p, marks, still, at, matched, mark, target, previous, next, video, videoProps,
    playing, failed, loading, duration, speed, samples, current, start, pause, cue, rate, toggle}
}

function Highlight({box:b}) {
  return <span className="proof-box" aria-hidden="true" style={{
    left:b.x*100+'%', top:b.y*100+'%', width:b.w*100+'%', height:b.h*100+'%', '--mark':positions[b.kind]
  }}/>
}

function Theater({deck:d, annotate, paired=false, actions=d}) {
  const {p, marks, still, at, matched, playing, failed, loading, duration, speed, samples, current} = d
  const progress = duration ? at / duration * 100 : 0
  const shot = still || (failed && d.target)
  const boxes = annotate ? (shot || matched)?.boxes || [] : []
  const kinds = [...new Set(boxes.map(b=>b.kind))]
  const frameTime = samples[current]/1e6
  const label = title => ({title, 'aria-label':title + (paired?' at '+pinName(p):'')})
  function step(by) {
    const t = samples[current+by]
    if (t !== undefined) actions.start(t/1e6+.001)
  }
  return <div className="theater">
    <div className="device">
      <div className="screen">
        {p.video && <video {...d.videoProps}/>}
        {shot && <img src={shot.src} alt={shot.label+' at '+markTime(shot.time)}/>}
        {boxes.map((b,i)=><Highlight key={i} box={b}/>)}
        <button className="tap-video" disabled={!p.video} {...label(playing?'Pause recording':'Play from this frame')} onClick={actions.toggle}>{loading && !still && <i className="busy"/>}</button>
      </div>
    </div>
    <div className="play-tools">
      <div className="deck-readout">
        {kinds.length ? kinds.map(k=><span key={k} title={[...new Set(boxes.filter(b=>b.kind===k).map(b=>b.label))].join(' • ')}><i style={{'--mark':positions[k]}}/>{labels[k]}</span>) :
          <span>{shot?'Saved frame':loading?'Loading recording':playing?'Playing':'Paused'}</span>}
        {samples.length>0 && current>=0 && <time title={'Frame '+(current+1)+' of '+samples.length+' · '+precise(frameTime)}>Frame {current+1}</time>}
      </div>
      <div className="seekline" style={{'--progress':progress+'%'}}>
        <div className="rail">{marks.map(m=><i key={m.time} className={hue[m.type]} style={{left:100*m.seek/(duration||100)+'%'}}/>)}</div>
        <input type="range" min="0" max={duration||100} step=".001" value={at} {...label('Recording time')} aria-valuetext={precise(at)} onChange={e=>actions.start(+e.target.value)} disabled={!p.video}/>
      </div>
      <div className="playkeys">
        <button className="cue-key" disabled={!d.previous} {...label('Previous moment')} onClick={()=>actions.cue(d.previous)}><SkipBack size={14}/></button>
        {!!samples.length && <button disabled={!p.video||current<=0} {...label('Previous frame')} onClick={()=>step(-1)}><StepBack size={15}/></button>}
        <button className="playmain" disabled={!p.video} {...label(playing?'Pause':'Play')} onClick={actions.toggle}>{playing?<Pause size={16} fill="currentColor"/>:<Play size={15} fill="currentColor"/>}</button>
        {!!samples.length && <button disabled={!p.video||current>=samples.length-1} {...label('Next frame')} onClick={()=>step(1)}><StepForward size={15}/></button>}
        <button className="cue-key" disabled={!d.next} {...label('Next moment')} onClick={()=>actions.cue(d.next)}><SkipForward size={14}/></button>
        <span title={precise(at)}>{stamp(at)} <small>/ {duration?stamp(duration):'–:––'}</small></span>
        <select {...label('Playback speed')} value={speed} onChange={e=>actions.rate(+e.target.value)}>{[.25,.5,1,1.5,2].map(v=><option key={v} value={v}>{v}×</option>)}</select>
        {p.video && <a {...label('Open original recording')} href={p.video} target="_blank" rel="noreferrer"><ArrowUpRight size={17}/></a>}
      </div>
    </div>
    {failed && !still && <div className="playFail">Video unavailable.{d.target && ' Showing saved frame at '+stamp(d.target.time)+'.'}</div>}
  </div>
}

function Download({decks,brand,annotate}) {
  const [status,set] = useState('')
  const timeout = useRef()
  useEffect(()=>()=>clearTimeout(timeout.current),[])
  const rows = decks.map(d=>({p:d.p,m:d.target}))
  if (rows.some(r=>!r.m)) return null
  const label = 'Save '+rows.map(({p,m})=>pinName(p)+' at '+markTime(m.time)).join(' and ')+' as PNG'
  async function save(){
    clearTimeout(timeout.current)
    set('Saving…')
    decks.forEach(d=>d.cue(d.target))
    try {
      await saveEvidence(rows,brand,annotate)
      set('Saved')
    } catch {set('Retry PNG')}
    timeout.current = setTimeout(()=>set(''),2400)
  }
  return <button className="download-proof presenter" onClick={save} disabled={status==='Saving…'} title={label} aria-label={label} aria-live="polite">
    {status==='Saved'?<Check size={15}/>:<ImageDown size={15}/>}{status || (rows.length===1?'Save '+markTime(rows[0].m.time)+' PNG':'Save pair PNG')}
  </button>
}

// On unindexed recordings navigate by actual elapsed time. Use one muted decoder,
// never export cross-origin pixels or infer a search feature from time alone.
function TimePreviews({deck}) {
  const strip=useRef(null)
  const {p,duration,failed}=deck
  const points=useMemo(()=>{
    if(!Number.isFinite(duration)||duration<=0)return []
    const length=Math.max(1,Math.min(5,Math.floor(duration)))
    return Array.from({length},(_,i)=>Math.floor(duration*i/length))
  },[duration])
  useEffect(()=>{
    if(!points.length||!p.video||failed)return
    const node=strip.current
    const frames=node.querySelectorAll('canvas')
    const video=document.createElement('video')
    video.playsInline=true
    video.muted=true
    video.preload='metadata'
    let i=0,closed=false
    const stop=()=>{
      closed=true
      video.onloadedmetadata=video.onseeked=video.onerror=null
      video.removeAttribute('src')
      video.load()
    }
    const next=()=>{
      if(i>=points.length){stop();return}
      video.currentTime=points[i]+Math.min(.04,duration/2)
    }
    video.onloadedmetadata=next
    video.onerror=stop
    video.onseeked=()=>{
      if(closed)return
      const canvas=frames[i++]
      try{canvas.getContext('2d').drawImage(video,0,0,90,160)}catch{}
      next()
    }
    video.src=p.video
    return stop
  },[p.video,points,failed])
  if(failed)return null
  return <div className="chapters"><div className="row-title"><h3>Recording timeline</h3><small>Time previews</small></div>
    <div className="time-previews" ref={strip}>{points.length?points.map((t,i)=>
      <button key={t} aria-label={'Jump to '+stamp(t)} aria-pressed={deck.at>=t&&(i===points.length-1||deck.at<points[i+1])} onClick={()=>deck.start(t)}>
        <canvas width="90" height="160" aria-hidden="true"/><time>{stamp(t)}</time></button>):<small>Loading recording…</small>}</div></div>
}

function Playback({p, initial, opponent, annotate, brand}) {
  const d = useDeck(p,initial)
  const {marks, mark} = d
  const [section,choose] = useState(['local','ai','ads','organic','compare'].includes(initial) ? initial : phase[mark?.type] || 'summary')
  const [rival,setRival] = useState(opponent || p.competitors.find(n=>n!==business) || places[0]?.name)
  const box = useRef()
  useLayoutEffect(()=>{if (box.current) box.current.scrollTop=0},[section])
  const lastMark = useRef(mark)
  useEffect(()=>{
    if (mark && mark!==lastMark.current && section!=='compare') choose(phase[mark.type] || 'summary')
    lastMark.current=mark
  },[mark])
  function cue(m) {
    if (m) { d.cue(m); choose(phase[m.type]||'summary') }
  }
  function changeSection(id) {
    choose(id)
    const scene = id==='summary' ? marks.find(m=>m.type==='frame') :
      id==='ads' ? marks.find(m=>m.type==='ads') || marks.find(m=>m.type==='finder') : marks.find(m=>m.type===id)
    if (scene) d.cue(scene)
  }
  const choices = [['summary','Overview'],['local','Local'],['ai','AI'],['ads','Ads'],['organic','Organic'],['compare','Compare']]
  return <div className="studio-body">
    {p.video||p.media?<Theater deck={d} actions={{...d,cue}} annotate={annotate}/>:<div className="content panel"><h2>{pinName(p)}</h2><p>{p.receipt?'This recording requires the original signed-in account.':'Recording unavailable in this report. Inspect the saved results for this location.'}</p>{p.receipt&&<a className="scope-action" href={p.receipt} target="_blank" rel="noreferrer">Open original receipt ↗</a>}</div>}
    <div className="studio-notes">
      {!marks.length&&p.video&&<TimePreviews deck={d}/>}
      {!!marks.length&&<div className="chapters">
        <div className="row-title"><h3>{input.analysis?'Automatic chapters':'Video chapters'} · {marks.length}</h3><Download decks={[d]} brand={brand} annotate={annotate}/></div>
        <div className="momentButtons">{marks.map(m=><button key={m.time} aria-pressed={mark===m} className={hue[m.type]} onClick={()=>cue(m)}><i/><span>{m.label}</span><time>{markTime(m.time)}</time></button>)}</div>
        {mark && <div className={'moment-note '+hue[mark.type]}><span><strong>{mark.opening?'Opening screen · ':''}{mark.label}</strong> at {markTime(mark.time)}</span><p>{observation(p,mark)}</p></div>}
      </div>}
      {p.journey?.visible!=null&&marks.some(m=>m.opening)&&<div className="j-trail"><button onClick={()=>cue(marks.find(m=>m.opening))}>First screen · {p.journey.visible?'Listing detected':'Not detected'}</button>
       {p.journey.at!=null&&marks.some(m=>m.business)&&<button onClick={()=>cue(marks.find(m=>m.business))}>{p.journey.depth==null?markTime(p.journey.at):p.journey.depth+' screen change'+(p.journey.depth===1?'':'s')} · Listing</button>}
       {p.journey.hours&&marks.some(m=>m.time===p.journey.listing)&&<button onClick={()=>cue(marks.find(m=>m.time===p.journey.listing))}>{p.journey.hours}{p.journey.stars!=null&&<> · {p.journey.stars} ★</>}</button>}</div>}
      <div className="subnav">{choices.filter(([id])=>(id!=='ai'||hasAI)&&(id!=='compare'||rival)).map(([id,n])=><button key={id} aria-pressed={section===id} onClick={()=>changeSection(id)}>{n}</button>)}</div>
      <div className="breakdown" ref={box}>
        {p.review && mark?.time!==p.review.time && <button className="review-link" onClick={()=>cue(marks.find(m=>m.time===p.review.time))}><AlertTriangle size={15}/>Check the 20+ result at {stamp(p.review.time)}<ArrowRight size={14}/></button>}
        {section==='compare'?<CompareList p={p} rival={rival} setRival={setRival}/>:<Breakdown p={p} section={section} set={changeSection}/>}
      </div>
    </div>
  </div>
}

const pool = all.filter(p=>p.video || p.media)
const lookup = key => pool.find(p=>p.key===key)
const demoA = pool.find(p=>p.local===1&&p.above>0), demoB = pool.find(p=>p.local===1&&p.above===0)
const matching = [['opening','First screen'],['business','Listing appears'],['ai','AI Overview'],['frame','Listing'],['local','Local results'],['ads','Sponsored results'],['finder','Finder'],['organic','Organic']]
const find = (marks,id)=>id==='business'?marks.find(m=>m.business):id==='opening' ? marks.find(m=>m.opening) :
  marks.find(m=>m.type===id && !m.opening) || marks.find(m=>m.type===id)

function Paired({pair, change, initial, annotate, brand}) {
  const a = useDeck(pair[0], initial)
  const b = useDeck(pair[1], initial)
  const decks = [a,b]
  const [sync, setSync] = useState(a.marks.length&&b.marks.length?'markers':'clock')
  const [anchor,setAnchor] = useState(b.at - a.at)
  const both = a.playing || b.playing || a.loading || b.loading
  const common = matching.map(([id,label])=>({id,label,first:find(a.marks,id),second:find(b.marks,id)}))
    .filter(m=>m.first && m.second)
    .filter((m,i,arr)=>!arr.slice(0,i).some(n=>n.first===m.first && n.second===m.second))
  function align(first,second) {
    a.cue(first)
    b.cue(second)
    setAnchor(second.seek-first.seek)
    setSync('markers')
  }
  function setMode(mode) {
    a.pause()
    b.pause()
    if (mode==='clock') {
      const at = Math.min(a.at,b.duration)
      a.start(at)
      b.start(at)
      setAnchor(0)
    } else if (mode==='markers') {
      const nearest = common.find(m=>m.first===a.target) || common[0]
      if (nearest) align(nearest.first,nearest.second)
    }
    setSync(mode)
  }
  function toggleBoth(){
    if (both) {
      a.pause()
      b.pause()
    } else {
      const restart = decks.some(d=>d.at>=d.duration-.01)
      const t = restart ? Math.max(0,-anchor) : a.at
      a.start(t,true)
      b.start(sync==='free' ? (restart?0:b.at) : t+anchor,true)
    }
  }
  // Keep the recordings aligned after network stalls. Each browser decodes
  // its own source, with a fixed offset for recordings cued to a common event.
  useEffect(()=>{
    if (sync==='free' || !both) return
    const left=a.video.current, right=b.video.current
    if (!left || !right) return
    const timer=setInterval(()=>{
      if (left.ended || right.ended || left.error || right.error) {
        a.pause()
        b.pause()
        return
      }
      if (left.seeking || right.seeking || left.paused || right.paused || left.readyState<2 || right.readyState<2) return
      const to=left.currentTime+anchor
      if (to>0 && to<right.duration && Math.abs(right.currentTime-to)>.18) right.currentTime=to
    },180)
    return ()=>clearInterval(timer)
  },[both,sync,anchor])
  function actions(d,other) {
    if (sync==='free') return d
    const start=t=>{
      const offset = d===a?anchor:-anchor
      const bounded = Math.max(-offset,Math.min(t,other.duration-offset))
      d.start(bounded)
      other.start(bounded+offset)
    }
    return {
      toggle:toggleBoth,
      rate:v=>decks.forEach(d=>d.rate(v)),
      start,
      cue:m=>{
        const match = sync==='markers' && common.find(c=>(d===a?c.first:c.second)===m)
        if (match) align(match.first,match.second)
        else if (sync==='clock' && m.seek<=other.duration) {
          d.cue(m)
          other.start(m.seek)
        } else {
          d.cue(m)
          other.pause()
          setSync('free')
        }
      }
    }
  }
  const demo = demoA && demoB && demoA.local===1 && demoB.local===1 && demoA.above!==demoB.above
  const viewingDemo = pair[0]===demoA && pair[1]===demoB
  const jumpDemo = () => {
    if (viewingDemo) {
      const m=common.find(m=>m.id==='finder')
      if (m) align(m.first,m.second)
    } else change([demoA,demoB],'finder')
  }
  return <div className="dual-stage">
    <div className="dual-toolbar">
      <button className="presenter play-both" onClick={toggleBoth} disabled={!a.p.video||!b.p.video}>
        {both?<Pause size={14} fill="currentColor"/>:<Play size={14} fill="currentColor"/>}{both?'Pause both':'Play both'}
      </button>
      <label className="link-mode">
        {sync==='free'?<Unlink size={15}/>:<Link2 size={15}/>}
        <select value={sync} onChange={e=>setMode(e.target.value)} aria-label="Synchronize recordings">
          {common.length>0 && <option value="markers">By moment</option>}
          <option value="clock">By time</option>
          <option value="free">Independent</option>
        </select>
      </label>
      <div className="dual-marks">
        {common.map(({id,label,first,second})=><button key={id} aria-pressed={a.still===first&&b.still===second} title={markTime(first.time)+' and '+markTime(second.time)} onClick={()=>align(first,second)}>{label}</button>)}
      </div>
      <Download decks={decks} annotate={annotate} brand={brand}/>
    </div>
    <div className="dual-grid">{decks.map((d,i)=>{
      const other=decks[1-i]
      const controls=actions(d,other)
      return <section key={d.p.key} className="dual-cell" aria-label={i?'Right recording':'Left recording'}>
        <div className="dual-heading">
          <select aria-label={(i?'Right':'Left')+' location'} value={d.p.key} onChange={e=>{
            const next = lookup(e.target.value)
            change(i?[a.p,next]:[next,b.p],common.find(c=>c.first===a.target && c.second===b.target)?.id || 'opening')
          }}>
            {pool.map(p=><option key={p.key} value={p.key} disabled={p===other.p}>{pinName(p)} · {p.zip}</option>)}
          </select>
          <b>Local {d.p.review?'under review':loc(d.p)}</b>
          <small className={d.p.above==null?'':d.p.above?'gold':'green'}>{d.p.above==null?'Ads unmeasured':d.p.above===1?'1 ad above':d.p.above+' ads above'}</small>
        </div>
        <Theater deck={d} paired annotate={annotate} actions={controls}/>
        <select className="dual-choice" aria-label={(i?'Right':'Left')+' moment'} value={d.still?.time??''} onChange={e=>controls.cue(d.marks.find(m=>m.time===+e.target.value))}>
          <option value="" disabled>{d.playing?'Playing':'Paused'} · {stamp(d.at)}</option>
          {d.marks.map(m=><option key={m.time} value={m.time}>{m.label} · {markTime(m.time)}</option>)}
        </select>
      </section>
    })}</div>
    <div className="dual-info">
      <span>{sync==='free'?'Each recording has its own controls.':sync==='clock'?'Both recordings follow the same clock.':'Choose a shared moment to align the recordings.'}</span>
      {demo && <button onClick={jumpDemo}>Compare two #1 results <ArrowRight size={14}/></button>}
    </div>
  </div>
}

export default function Studio({p,move,number,close,initial,opponent,brand,secondPin}) {
  const modal = useRef()
  const [wide,present] = useState(false)
  const [annotate,highlight] = useState(true)
  const [pair,setPair] = useState(secondPin && secondPin.key!==p.key ? [p,lookup(secondPin.key)||secondPin] : null)
  const [startAt,setStartAt] = useState(initial)
  useEffect(()=>{
    const el=modal.current
    el.showModal()
    return ()=>el.close()
  },[])
  useLayoutEffect(()=>{modal.current.scrollTop=0},[p,pair,wide])
  function change(pins,scene) {
    setPair(pins)
    setStartAt(scene)
  }
  function compare() {
    if (pair) return setPair(null)
    const other = (p.key===demoB?.key ? demoA : demoB) || pool.find(x=>x.key!==p.key)
    if (other) change([p,other],p===demoA || p===demoB ? 'finder':'opening')
  }
  const showTitle = annotate?'Hide highlights':'Show highlights'
  return <dialog {...(!pair&&number>1?swipe(move):{})} ref={modal} className={'studio proof-studio'+(wide?' present':'')+(pair?' paired':'')} onCancel={e=>{
    e.preventDefault()
    wide ? present(false) : close()
  }} aria-label="Location evidence" onClick={e=>{if (e.target===modal.current) close()}}
    onKeyDown={e=>{if(pair || ['INPUT','SELECT'].includes(e.target.tagName)) e.stopPropagation()}}>
    <div className="dialoghead">
      <MapPin size={17}/><h2>{pair?'Side by side':pinName(p)}</h2>
      <span>{place} {pair?'':p.zip+' · '+time(p.started)}</span>
      {!pair && <Arrows move={move} number={number}/>}
      {pool.includes(p)&&pool.length>1 && <button className="presenter compare-captures" title={pair?'Single recording':'Side by side'} aria-label={pair?'Single recording':'Side by side'} aria-pressed={!!pair} onClick={compare}><Columns2 size={17}/><span>{pair?'Single view':'Side by side'}</span></button>}
      {p.media&&<button className="presenter" title={showTitle} aria-label={showTitle} aria-pressed={annotate} onClick={()=>highlight(!annotate)}>{annotate?<Eye size={17}/>:<EyeOff size={17}/>}<span>Highlights</span></button>}
      <button className="presenter" title={wide?'Exit presentation':'Presentation mode'} aria-label={wide?'Exit presentation':'Presentation mode'} onClick={()=>present(!wide)}>{wide?<Minimize2 size={17}/>:<Presentation size={17}/>}<span>{wide?'Exit':'Present'}</span></button>
      <button className="close" aria-label="Close evidence" onClick={close}><X size={19}/></button>
    </div>
    {pair ? <Paired key={pair.map(x=>x.key).join('-')+startAt} pair={pair} change={change} initial={startAt} annotate={annotate} brand={brand}/> :
       <Playback key={p.key} p={p} initial={initial} opponent={opponent} annotate={annotate} brand={brand}/>}
  </dialog>
}
