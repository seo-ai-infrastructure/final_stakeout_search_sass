import {PinPath} from './Local';
import {thumbnail} from './StudioProof';
import {input, hasAI, completeAI, historyScans, reviewed} from './input';
import React, { useState as state, useRef as ref, useEffect as effect } from 'react';
import { ArrowRight, Check, ChevronDown, ChevronLeft, ChevronRight, Search, Globe2, MapPin, Play, Sparkles, Phone, Info, Eye, Megaphone } from 'lucide-react';
import { s, map, all, business, place, date, time, pinName, stamp, panel, ai, gap, organic, loc, localColor, relative, theirLocal, theirAI } from './data';
function Dots({
  fn,
  color
}) {
  return <span className={'dots ' + color} aria-hidden="true" style={{
    '--dot-gap': s.gridSize > 7 ? '1px' : undefined,
    gridTemplateColumns: 'repeat(' + s.gridSize + ',1fr)'
  }}>{s.pins.map(p => <i className={p.status === 'COMPLETED' && fn(p) ? 'on' : ''} key={p.key} style={{gridColumn:p.col+1,gridRow:p.row+1}} />)}</span>;
}
function exportCSV() {
  const list = [['Location', 'ZIP', 'Latitude', 'Longitude', 'Started', 'Local rank', 'Single business', 'AI Overview shown', 'Included in AI', 'AI card rank', 'Opening result', 'Full number in opening frame', 'First visible advertiser', 'Phone in AI', 'Call button in reviewed frame', 'Hours label detected', 'Rank needs review', 'Finder ads above', 'Organic rank', 'Listing detected on first screen', 'Call button on first screen', 'Sponsored on first screen', 'Screen changes to listing', 'Household buying power share', 'Recording'], ...all.map(p => [p.key, p.zip, p.lat, p.lng, p.started, loc(p), panel(p) ? p.competitors[0] : '', p.shown, p.ai, p.featured, input.videoChapters?.[p.key]?.find(m=>m.opening)?.label??p.chapters[0]?.label, p.journey?.phone, p.frame?.openingAd, p.phone, p.frame?.call, p.journey?.hours, !!p.review, p.above, organic(p), p.journey?.visible,p.journey?.call,p.journey?.sponsored,p.journey?.depth,p.power,p.receipt])];
  const url = URL.createObjectURL(new Blob(['\uFEFF' + list.map(r => r.map(x => '"' + String(x ?? '').replace(/"/g, '""').replace(/^[=+@]/, "'$&") + '"').join(',')).join('\r\n')], {
    type: 'text/csv;charset=utf-8;'
  }));
  const a = document.createElement('a');
  a.href = url;
  a.download = s.targetDomain + '-chrome-' + s.createdAt.slice(0, 10) + '.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
function Menu({
  label,
  children,
  kind = ''
}) {
  const [open, set] = state(false),
    m = ref();
  effect(() => {
    if (!open) return;
    const shut = e => {
      if (e.type === 'keydown' ? e.key === 'Escape' : !m.current.contains(e.target)) set(false);
    };
    document.addEventListener('pointerdown', shut);
    document.addEventListener('keydown', shut);
    return () => {
      document.removeEventListener('pointerdown', shut);
      document.removeEventListener('keydown', shut);
    };
  }, [open]);
  return <div className={'menu ' + kind} ref={m}><button type="button" className="trigger" aria-expanded={open} onClick={() => set(!open)}>{label}<ChevronDown size={14} /></button>{open && <div className="options" onClick={() => set(false)}>{children}</div>}</div>;
}
function Arrows({
  move,
  number
}) {
  return <div className="arrows"><button aria-label="Previous location" onClick={() => move(-1)} disabled={number < 2}><ChevronLeft /></button><button aria-label="Next location" onClick={() => move(1)} disabled={number < 2}><ChevronRight /></button></div>;
}
function Facts({
  p,
  inspect
}) {
  const rows = [['local', MapPin, 'Local rank', loc(p), localColor(p)], ['ai', Sparkles, 'AI Overview', p.ai==null?'Unverified':p.featured ? '#' + p.featured + ' of ' + p.cardCount : p.ai ? 'Included' : p.shown ? 'Not included' : 'Not shown', p.ai ? 'purple' : p.shown ? 'red' : 'grey'], ['ads', Megaphone, 'Finder ads above', p.above ?? 'Unmeasured', p.above ? 'gold' : ''], ['organic', Globe2, 'Organic rank', organic(p) ? '#' + organic(p) : 'Not captured', '']];
  return <div className="facts">{rows.filter(([id])=>(hasAI||id!=='ai')&&(id!=='ads'||p.journey?.visible==null)&&(id!=='organic'||p.organicKnown)).map(([id, Icon, t, result, color]) => <button key={id} onClick={() => inspect(id)}><Icon />{t}<strong className={color}>{result}</strong><ChevronRight size={14} /></button>)}</div>;
}
function Inspector({
  children,
  open,
  p,
  move,
  number,
  inspect,
  opponent,
  opening
}) {
  return <aside className="panel inspector" aria-label="Selected location">
  {children}
  <div className="sidehead"><h2><MapPin size={17} />{pinName(p)}</h2><Arrows move={move} number={number} /></div>
  <div className="subhead">{s.city}, {s.stateCode} {p.zip} <b /> {relative(p)}</div>
  {all.length>1&&all.some(a=>a.power!=null)&&<div className="power-line">Buying power <strong>{p.power==null?"No estimate":(100*p.power).toFixed(2)+"% of grid"}</strong></div>}
  <button aria-label={'Play ' + p.key + ' recording'} className="poster" disabled={!p.video&&!p.receipt&&!p.media} onClick={() => p.video?inspect('play'):p.receipt?window.open(p.receipt,'_blank','noopener,noreferrer'):inspect('frame')}>
   {thumbnail(p)&&<img src={thumbnail(p)} alt="Recorded search result" />}{!p.media&&!thumbnail(p)&&(p.video?<video className="studio-cover" muted playsInline preload="metadata" src={p.video+"#t=0.15"}/>:<span className="studio-cover empty">{p.receipt?"Original recording ↗":"Recording unavailable"}</span>)}{p.media && <img src={opening && p.chapters[0] ? '?asset=chapters/' + p.key + '-' + p.chapters[0].time + '.webp' : '?asset=frames/' + p.key + '.webp'} style={opening?{objectPosition:'center '+(p.chapters[0]?.type==='ads'?'87%':'78%')}:undefined} alt="Search result from the phone recording"  />}
   <span className="playbar"><i><Play fill="currentColor" size={13} /></i>{p.video ? 'Play recording' : p.receipt?'Open receipt ↗':'Recording unavailable'}<time>{p.media ? stamp(p.media.duration) : thumbnail(p)?input.videoChapters[p.key].length+" chapters":null}</time></span>
  </button>
  {p.journey?.visible!=null&&<PinPath p={p} open={open}/>}
  {opponent ? <div className="duelIns"><div><strong>At this pin</strong><small>Local</small><small>AI</small></div>{[business, opponent].map(n => <div key={n}><span>{n}</span><b>{theirLocal(p, n)}</b><b>{theirAI(p, n)}</b></div>)}</div> : <Facts p={p} inspect={inspect} />}
  {opening && p.chapters[0] ? <button className="auditBtn seen" onClick={() => inspect('opening')}><Eye size={14} />{p.chapters[0].label} at {stamp(p.chapters[0].time)}<ChevronRight size={15} /></button> : p.review ? <button className="auditBtn" onClick={() => inspect('review')}><Info size={15} />Check local rank at {stamp(p.review.time)}<ChevronRight size={15} /></button> : p.frame?.call && <button className="auditBtn seen" onClick={() => inspect('frame')}><Phone size={14} />Call button visible at {stamp(p.media.time)}<ChevronRight size={15} /></button>}
  <button className="primary" onClick={() => inspect(opponent ? 'compare' : opening ? 'opening' : 'summary')}>{opponent ? 'Compare results' : 'Inspect results'} <ArrowRight size={16} /></button>
 </aside>;
}
function PinsList({
  items,
  ordered = false,
  mark = business
}) {
  return items.length ? <ol className="results">{items.map((x, i) => <li className={x === mark ? 'mine' : ''} key={i}>{ordered && <span>{i + 1}</span>}{x}</li>)}</ol> : <p>No listings captured.</p>;
}
function Breakdown({
  p,
  section,
  set
}) {
  const adTypes = [['finder', 'Local Finder'], ['local_services', 'Local Services Ads'], ['results', 'Search ads']];
  if(section==='local'&&['none','unknown','own_onebox'].includes(p.kind))return <><h3>{p.kind==='none'?loc(p):'Local results'}</h3><p>{p.kind==='none'?p.aiPack?'Google showed local businesses only inside its AI Overview here. There was no regular local pack, so there is no local rank to report. This is not a 20+ result.':'Google showed no local pack at this location, so there is no local rank to report. This is not a 20+ result.':p.kind==='own_onebox'?'Google showed the tracked business in a single-business panel.':'A local rank could not be verified.'}</p></>;
  if (section === 'local' && p.review) return <><h3>Local rank needs review</h3><p>The scan did not return a ranked local list. Its 20+ label is provisional. Use the recording to check this result.</p></>;
  if (section === 'local') return <><h3>{panel(p) ? 'Single business panel' : 'Local results'}</h3>
 <p>{panel(p) ? 'Google showed this business alone instead of a local pack. There is no pack rank for ' + business + '.' : p.local ? 'The business ranked ' + loc(p) + ' locally. Paid placements are listed separately.' : 'The business was outside the captured local rankings (20+).'}</p>
 <PinsList items={p.competitors} ordered={!panel(p)} /></>;
  if(section==='ai'&&p.ai==null)return <><h3>AI inclusion unavailable</h3><p>{p.shown?'An overview appeared, but inclusion could not be verified.':input.status}</p></>;
  if (section === 'ai') return <><h3>{p.shown ? p.ai ? p.featured ? 'AI card #' + p.featured + ' of ' + p.cardCount : 'Included · position unverified' : 'Absent from the AI answer' : 'No AI Overview'}</h3>
 {p.shown ? <><p>{p.named ? 'Google named ' + business + ' in the text. ' : p.ai ? 'Google included the business in a card. ' : ''}{p.phone ? 'The business phone number appeared. ' : ''}{p.site ? 'The answer cited ' + s.targetDomain + '.' : ''}</p>
 <h4>Businesses in the answer</h4><PinsList items={p.names} />
 <h4>Source domains</h4><div className="tags">{p.cites.length ? p.cites.map(d => <span key={d}>{d}</span>) : 'No verified domains captured.'}</div>
 {p.text && <details><summary>Captured answer text</summary><p>{p.text.slice(0, 2100)}{p.text.length > 2100 ? '…' : ''}</p></details>}</> : <p>Google did not show an AI Overview at this location.</p>}</>;
  if (section === 'ads') return <><h3>Paid placements</h3><p>{p.above == null ? 'The scan could not measure ad position relative to this listing.' : p.above + ' paid ' + (p.above === 1 ? 'listing appeared' : 'listings appeared') + ' above ' + business + ' in Local Finder.'} The same advertiser can appear in more than one section.</p>
 {adTypes.map(([id, t]) => {
      const items = Array.from(new Set(p.ads.filter(a => a.where === id).map(a => a.name)));
      return items.length ? <React.Fragment key={id}><h4>{t}</h4><PinsList items={items} /></React.Fragment> : null;
    })}{!p.ads.length && <p>{p.adsKnown?'No paid listings captured.':'Advertiser information is unavailable.'}</p>}</>;
  if (section === 'organic') return <><h3>Organic search results</h3><p>{organic(p) ? s.targetDomain + ' ranked #' + organic(p) + '.' : s.targetDomain + ' did not appear in the captured results.'}</p>
 <ol className="results">{p.organic.map(({
        title,
        domain,
        rank
      }, i) => <li key={i} className={domain === s.targetDomain ? 'mine' : ''}><span>{rank}</span><div>{domain}<small>{title}</small></div></li>)}</ol></>;
  return <><h3>{p.kind==='own_onebox'?'Your business held the single listing':panel(p) ? 'A competitor had the only local listing' : p.kind==='none'?loc(p)+(hasAI&&p.ai!=null?p.ai?' · Included in AI':p.shown?' · Missing from AI':' · No AI Overview':''):!hasAI?'Local '+loc(p):p.ai && p.featured ? 'Local ' + loc(p) + ' · AI card #' + p.featured : p.ai ? 'Local ' + loc(p) + ' · Included in AI' : p.ai==null?'Local '+loc(p):p.shown ? 'Local ' + loc(p) + ' · Missing from AI' : 'Local ' + loc(p) + ' · No AI Overview'}</h3>
 <p>{panel(p) ? (p.competitors[0]||'A single business') + ' appeared in a single business panel. ' : ''}{!hasAI?(p.journey?.visible!=null?(p.journey.visible?'The listing was detected on the first results screen.':'No listing match on the first results screen. Check the frame to confirm.'):''):p.ai==null?'AI inclusion was not measured.':p.ai&&p.phone==null?'The AI answer included '+business+'.':p.ai ? p.phone ? 'Google included ' + business + ' and its phone number in the AI Overview.' : 'The AI Overview included ' + business + ' without its phone number in the captured text.' : p.shown ? 'Google included other businesses in its answer.' : 'Google did not generate an AI answer at this point.'} {p.above > 0 ? p.above + (p.above === 1 ? ' ad appeared' : ' ads appeared') + ' above the business in Local Finder.' : ''}</p>
 <Facts p={p} inspect={set} /><h4>Search details</h4>
 <p>{s.keyword}<br />{place} {p.zip} · {relative(p)}<br />{p.lat.toFixed(5)}, {p.lng.toFixed(5)}<br />{date(p.started)} · {time(p.started)} · Mobile Chrome</p></>;
}
export { Menu, Dots, exportCSV, Arrows, Facts, Inspector, Breakdown };
