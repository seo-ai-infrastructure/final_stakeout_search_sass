import {thumbnail} from './StudioProof';
import {input, hasAI, completeAI, historyScans, reviewed} from './input';
import History from './History';
import Territory from './Territory';
import {Pair,FirstScreens} from './Replay';
import React, { useState as state } from 'react';
import { PlayCircle, ArrowRight, ArrowUpRight, Check, ChevronDown, ChevronRight, Search, MapPin, Map as MapIcon, Play, ScanSearch, Sparkles, Phone, Filter, BookOpen, TrendingUp, Megaphone } from 'lucide-react';
import { s, profile, map, all, total, business, place, date, time, pct, count, pinName, stamp, panel, top, ai, either, gap, extra, blocked, organic, loc, aival, localColor, co, filters, rivals, places } from './data';
import { Dots } from './ui';
function sortByReach(names, fn) {
  return [...new Set(names.filter(Boolean))].map(name => ({
    name,
    seen: count(p => fn(p, name)),
    fn: p => fn(p, name)
  })).sort((a, b) => b.seen - a.seen || a.name.localeCompare(b.name));
}
const cites = sortByReach(all.flatMap(p => p.cites), (p, n) => p.cites.includes(n));
const sites = sortByReach(all.flatMap(p => p.organic.map(x => x.domain)), (p, n) => p.organic.some(x => x.domain === n));
function Domains({
  jump,
  list,
  title,
  layer
}) {
  return <section className="panel content"><h2>{title}</h2><p>Locations per domain · select a row to see them on the map.</p>
 <div className="bars domains">{list.map(({
        name,
        seen,
        fn
      }) => <button key={name} className={name === s.targetDomain ? 'cyan' : ''} onClick={() => jump({
        label: name,
        fn,
        layer,
        id: name
      })}><span>{name}</span><i><i style={{
            width: pct(seen)
          }} /></i><strong>{seen}</strong><ChevronRight /></button>)}</div></section>;
}
function AI({
  jump
}) {
  const steps = [[18, 'AI Overview shown'], [2, 'Business included'], [20, 'Numbered AI card'], [19, 'Named in the text'], [10, 'Phone number shown'], [14, 'First business card'], [15, 'Website cited']];
  return <><div className="twocol">
 <section className="panel content"><h2>Inside AI Overviews</h2><p>Google included {business} in <strong>{count(ai)} of {count(p => p.shown&&p.ai!=null)}</strong> readable AI Overviews. A location can appear in multiple rows.</p>
 <div className="bars">{steps.filter(([id])=>id!==10||profile.phone).map(([id, name]) => {
            const f = filters[id],
              n = count(f.fn);
            return <button key={id} onClick={() => jump(f)} disabled={!n}><span>{name}</span><i><i style={{
                  width: pct(n)
                }} /></i><strong>{n} <small>/ {total}</small></strong><ChevronRight /></button>;
          })}</div>
 <div className="caption"><Phone size={16} />A phone number in the answer shows exposure. The scan does not measure taps or calls.</div>
 </section>
 <Domains list={cites} title="AI sources" layer="ai" jump={jump} /></div>
 {completeAI&&<section className="panel content"><h2>Where AI and local rankings differ</h2><div className="seg">{[6, 5, 7, 4].map((id, i) => {
          const f = filters[id];
          return <button disabled={!count(f.fn)} key={id} className={['green', 'purple', 'cyan', 'red'][i]} onClick={() => jump(f)}><Dots fn={f.fn} color="" /><span><strong>{count(f.fn)}</strong>{f.label}</span><ChevronRight /></button>;
        })}</div></section>}</>;
}
function Rivals({open,
  jump,
  compare
}) {
  const [q, type] = state(''),
    [sort, by] = state(0);
  const rows = rivals.filter(x => x.name.toLowerCase().includes(q.toLowerCase())).sort((a, b) => b.n[sort] - a.n[sort] || b.n[0] - a.n[0] || b.n[2] - a.n[2] || a.name.localeCompare(b.name));
  const cols = ['Top 3', '#1 local', 'In AI', '1-Box'];
  return <><Territory compare={compare} jump={jump} open={open}/><section className="panel content competitors"><div className="sectionhead"><div><h2>{hasAI?'Local and AI competitors':'Local competitors'}</h2><p>Compare appearances across {total} locations. Select any count to show those pins.</p></div><label className="field"><Search /><input placeholder="Find a business" aria-label="Find a business" value={q} onChange={e => type(e.target.value)} /></label></div>
 <div className={hasAI?'rivals':'rivals li-local'}><div className="rival tablehead"><span>Business</span>{cols.map((c, i) => (hasAI||i!==2)&&<button onClick={() => by(i)} key={c} aria-pressed={i === sort}>{c}{i === sort && <ChevronDown size={14} />}</button>)}</div>
 {rows.map(({
          name,
          n,
          f
        }) => <div key={name} className={'rival ' + (name === business ? 'mine' : '')}><span><i>{name.slice(0, 1)}</i>{name}{name === business && <em>You</em>}</span>{n.map((x, i) => (hasAI||i!==2)&&<button key={i} title={name + ' · ' + cols[i]} disabled={!x} onClick={() => jump({
            label: name + ' · ' + cols[i],
            fn: f[i],
            id: name + i,
            layer: i === 2 ? 'ai' : 'local'
          })}>{x || '–'}</button>)}</div>)}
 {!rows.length && <p>No matching businesses.</p>}</div>
 <p>Single business panels count only in the 1-Box column. Names follow the captured listings. Pin values always show {business}.</p></section>
 {sites.length>0&&<Domains list={sites} title="Organic websites" layer="organic" jump={jump} />}</>;
}
function Evidence({
  open
}) {
  const [q, type] = state(''),
    [filter, set] = state(0);
  const media=all.some(p=>p.video||p.receipt||p.media);
  const list = all.filter(p => (!media||p.video||p.receipt||p.media) && filters[filter].fn(p) && (p.key + ' ' + p.zip).toLowerCase().includes(q.toLowerCase().replace(/[· ]/g, '')));
  return <section className="panel content"><div className="sectionhead"><div><h2>{media?'Recording Studio':'Location results'} <em>{list.length}</em></h2><p>{count(p=>p.video)?'Select a recording to inspect the results.':count(p=>p.receipt)?'Open the original receipt to play protected video.':'This report includes the search results only. Select a location to inspect its rankings.'}</p></div>
 <div className="searchbar"><label className="field"><Search /><input placeholder="Pin or ZIP code" aria-label="Find a location" value={q} onChange={e => type(e.target.value)} /></label>
 <select aria-label="Filter evidence" value={filter} onChange={e => set(+e.target.value)}>{filters.filter(f=>(hasAI||!['ai','coverage'].includes(f.layer))&&all.some(f.fn)).map(f => <option key={f.id} value={f.id}>{f.label}</option>)}</select></div></div>
 {!media?<div className="li-receipts">{list.map(p=><button key={p.key} onClick={()=>open(p,list,'summary')}>
 <b>{pinName(p)}</b><span>{p.zip}</span><strong className={localColor(p)}>Local {loc(p)}</strong>
 <span>{p.above!=null?p.above+' Finder ads above':'Ad position unmeasured'}</span>
 {p.shown&&<span>AI · {aival(p)}</span>}<ChevronRight size={16}/></button>)}</div>:<div className="gallery">{list.map(p => <button key={p.key} onClick={() => p.video||p.media?open(p,list):window.open(p.receipt,"_blank","noopener,noreferrer")}><div className="poster">{thumbnail(p)&&<img loading="lazy" src={thumbnail(p)} alt=""/>}{!p.media&&!thumbnail(p)&&<div className="studio-cover empty">{p.video?"Play recording":"Open original receipt ↗"}</div>}{p.media && <img loading="lazy" src={'?asset=frames/' + p.key + '.webp'} alt="" />}<span className="playbar"><i><Play fill="currentColor" size={12} /></i><time>{p.media ? stamp(p.media.duration) : thumbnail(p)?input.videoChapters[p.key].length+" chapters":null}</time></span></div>
 <strong>{pinName(p)}<small>{p.zip}</small></strong><div><span className={localColor(p)}>Local {loc(p)}</span><span className={p.ai ? 'purple' : ''}>{hasAI?p.shown ? 'AI ' + aival(p) : 'No AI':p.journey?.visible?'First screen':p.journey?.depth!=null?p.journey.depth+(p.journey.depth===1?' change':' changes'):p.above!=null?p.above+' ads above':''}</span></div></button>)}</div>}
 {!list.length && <p>No locations match this search. <button className="reset" onClick={() => {
        type('');
        set(0);
      }}>Clear filters</button></p>}</section>;
}
function first(p) {
  return p.chapters[0]?.type;
}
function phone(p) {
  return p.frame?.openingPhone;
}
function mini(x, m) {
  return m ? '?asset=chapters/' + x.key + '-' + m.time + '.webp' : '?asset=frames/' + x.key + '.webp';
}
const openingGroups = [['ads', 'Local Services Ads', 'gold', Megaphone], ['ai', 'AI Overview', 'purple', Sparkles], ['local', 'Local map', 'green', MapPin]];
function Conversion({pair,
  jump,
  open,
  client
}) {
  const featured = all.find(p => p.frame?.call && p.phone && !phone(p) && extra(p)) || all[0];
  const [selected, sel] = state(featured),
    [filter, set] = state(0);
  const opening = all.filter(p => first(p)),
    numbers = opening.filter(phone),
    listing = all.filter(p => p.frame?.call);
  const matched = all.filter(filters[filter].fn);
  const press = all.filter(p => p.above !== null);
  const conditions = [[31, 'Number on first screen', opening.length], [21, 'First locally', total], [8, 'Local #1 with ads above', count(p => p.local === 1)], [16, 'Finder ads above', press.length], [10, 'Phone in AI text', total], [14, 'First AI card', total], [15, 'Website cited', total], [23, 'Call button in selected frame', total], [24, 'Open label in selected frame', total]];
  const leaders = sortByReach(opening.map(p => p.frame?.openingAd), (p, n) => p.frame?.openingAd === n);
  if (!opening.length) return <>{!input.journey&&<section className="content panel"><h2>Conversion intelligence</h2><p>Opening screens have not been reviewed for this scan. The captured results support these checks.</p>
 <div className="bars">{conditions.filter(([id,,den]) => den>0&&![31,23,24,10].includes(id)&&(hasAI||![14,15].includes(id))).map(([id, label, den]) => <button disabled={!count(filters[id].fn)} key={id} onClick={() => jump(filters[id])}><span>{label}</span><i><i style={{
            width: pct(count(filters[id].fn), den)
          }} /></i><strong>{count(filters[id].fn)} / {den}</strong><ChevronRight /></button>)}</div></section>}
<div className="twocol"><section className="panel content"><h2>Paid competition</h2><p>{press.length?count(p=>p.above>0)+' of '+press.length+' measured listings had ads above them.':'No ad position measurements are available.'}</p>
<div className="bars">{sortByReach(all.flatMap(p=>p.ads.map(a=>a.name)),(p,name)=>p.ads.some(a=>a.name===name)).slice(0,8).map(x=><button key={x.name} onClick={()=>jump({...x,id:'ad-'+x.name,label:x.name,layer:'ads'})}><span>{x.name}</span><i><i style={{width:pct(x.seen)}}/></i><strong>{x.seen}</strong><ChevronRight/></button>)}</div></section>
<section className="panel content"><h2>Where to look first</h2><p>Ranked by ads above the listing, then estimated buying power. Calls and taps are not measured.</p>
<div className="bars">{press.filter(p=>p.above>0).sort((a,b)=>b.above-a.above||(b.power||0)-(a.power||0)).slice(0,8).map(p=><button key={p.key} onClick={()=>open(p,press,'ads')}><span>{pinName(p)} · {loc(p)}</span><i><i style={{width:pct(p.above,Math.max(...press.map(x=>x.above)))}}/></i><strong>{p.above} ads</strong><ChevronRight/></button>)}</div>
{!press.some(p=>p.above>0)&&<p>No measured ad barriers to review.</p>}</section></div></>;
  return <>
 <section className="conversion panel">
  <div className="conversionSummary">
   <div className="eyebrow"><Phone size={15} /> Conversion intelligence</div>
   <h2>{numbers.length} of {opening.length} opening screens showed the full phone number.</h2>
   <p>{business} appeared in {count(ai)} AI answers. The number appeared in {count(p => p.phone)} of them. A visible number or Call button is an opportunity to call. This scan does not track taps or calls.</p>
   <div className="openingBars">
    <div className="row-title"><h3>What appeared first</h3><button className="mapOpen" onClick={() => jump(filters[30])}><MapIcon size={15} />Show on map</button></div>
    {openingGroups.map(([id, n, c, I]) => {
            const pins = opening.filter(p => first(p) === id);
            return <button key={id} className={c} disabled={!pins.length} onClick={() => open(pins[0], pins, 'opening')}><span><I size={15} />{n}</span><i><i style={{
                  width: pct(pins.length, opening.length)
                }} /></i><b>{pins.length}</b><ChevronRight size={15} /></button>;
          })}
   </div>
   <div className="open-links"><button disabled={!numbers.length} onClick={() => open(numbers[0], numbers, 'opening')}><PlayCircle size={16} />View {numbers.length} phone appearances</button><button onClick={() => jump(filters[22])} disabled={!count(filters[22].fn)}>Phone beyond top 3<ArrowUpRight size={15} /></button></div>
  </div>
  <div className="thenNow">
   <div className="row-title"><h3>Before and after scrolling</h3><select aria-label="Choose proof location" value={selected.key} onChange={e => sel(all.find(p => p.key === e.target.value))}>{all.map(p => <option key={p.key} value={p.key}>{pinName(p)}</option>)}</select></div>
   <div className="twoshots">
    {['opening', 'frame'].map((id, i) => {
            const m = i ? null : selected.chapters[0],
              t = m?.time ?? selected.media?.time;
            return <button key={i} onClick={() => open(selected, all, id)}>
       <span><strong>{i ? 'After scroll' : 'First screen'}</strong><time>{stamp(t)}</time></span>
       <img src={mini(selected, m)} alt={(i ? 'Later' : 'Opening') + ' phone screen from ' + selected.key} />
       <span><Play size={12} fill="currentColor" />{i ? selected.frame?.call ? 'Call button visible' : 'Check listing' : phone(selected) ? 'Number visible' : m?.label}</span></button>;
          })}
    </div>
  </div>
 </section>
 <FirstScreens jump={jump} open={open}/>
 <div className="twocol"><section className="panel content"><h2>Placement and contact signals</h2><p>Choose a measure to isolate the locations on the map.</p>
 <div className="bars conversions">{conditions.map(([id, text, n]) => {
            const f = filters[id],
              v = count(f.fn);
            return <button key={id} disabled={!v} onClick={() => jump(f)}><span>{text}</span><i><i style={{
                  width: pct(v, n)
                }} /></i><strong>{v}<small> / {n}</small></strong><ChevronRight /></button>;
          })}</div>
 </section>
 <section className="panel content"><h2>Which advertiser appeared first?</h2><p>{count(p => first(p) === 'ads')} searches opened with Local Services Ads. Select an advertiser to replay its appearances.</p>
 <div className="bars advertisers">{leaders.map(({
            name,
            seen,
            fn
          }) => <button key={name} onClick={() => open(opening.find(fn), opening.filter(fn), 'opening')}><span>{name}</span><i><i style={{
                width: pct(seen, count(p => first(p) === 'ads'))
              }} /></i><strong>{seen}</strong><ChevronRight /></button>)}</div>
 <div className="first-call"><div className="eyebrow"><ScanSearch size={15} />Call button visibility</div><h3>{count(p => p.frame?.openingCall)} on the opening screen. {listing.length} in later frames.</h3><p>Each recording was checked at two moments. An unseen button may appear elsewhere in the video.</p><button className="actionline" onClick={() => open(listing[0], listing, 'frame')} disabled={!listing.length}>Inspect the buttons<ArrowRight size={14} /></button></div>
 </section></div>
 {!client && <section className="panel content"><div className="sectionhead"><div><h2>Location evidence <em>{matched.length}</em></h2><p>Only the business’s own number and buttons count. Finder ads above the listing are measured separately.</p></div>
 <select aria-label="Filter conversion results" value={filter} onChange={e => set(+e.target.value)}>{[0, 31, 32, 33, 34, 8, 25, 28, 10, 22, 23, 24, 26].map(i => <option key={i} value={i}>{filters[i].label}</option>)}</select></div>
 <div className="readouts"><div><span>Pin</span><span>First screen</span><span>Number at start</span><span>Local</span><span>Ads above</span><span>Call button later</span><span>Hours label</span><span /></div>
 {matched.map(p => <button key={p.key} onClick={() => open(p, matched, 'opening')}><strong>{p.key}{p.review ? ' !' : ''}</strong><span>{p.chapters[0]?.label}</span><span>{phone(p) ? 'Visible' : 'Unseen'}</span><span className={localColor(p)}>{loc(p)}</span><span>{p.above ?? '—'}</span><span>{p.frame?.call ? 'Visible' : 'Unconfirmed'}</span><span>{p.frame?.hours ?? '—'}</span><PlayCircle size={17} /></button>)}</div>
 <small>Opening frames were reviewed at 0:09–0:12. Later frames are individual observations. Scroll distance and call completion were not measured.</small></section>}
 </>;
}
function Inference({open,
  jump
}) {
  const baseline = all.filter(p => p.local);
  const history = s.createdAt === profile.recordedAt ? profile.history || {} : {};
  const eligible = historyScans.length+1;
  const forecast = history.sevenDay;
  const ready = eligible >= 2 && forecast?.qualified === true;
  const valid = ready && forecast.calibrationPassed === true;
  const items = [['Seven-day local visibility', 'Local top-three coverage', pct(count(top)), 5, 'Two comparable scans and an eligible seven-day forecast.', ready ? forecast.soLvBand : null], ['Competitor breakout', 'Most frequent top-three rival', places[0]?.name, 4, 'A model estimate of future top-three expansion is pending.', ready ? forecast.breakout : null], ['Geographic vulnerability', 'Current coverage gaps', count(gap) + ' of ' + total, 4, 'The timeline shows past losses. Future risk estimates are pending.', ready ? forecast.vulnerability : null], ['Search volatility', 'Locations in this grid', total, 6, 'Observed turnover appears above. Predicted volatility is pending.', ready ? forecast.volatility : null], ['Ranking stability', 'Average local rank', baseline.length ? '#' + (baseline.reduce((a, p) => a + p.local, 0) / baseline.length).toFixed(2) : '—', 1, 'Repeat rankings at the same coordinates. Market direction requires at least three eligible dates.', ready ? forecast.stability : null]];
  return <><History jump={jump} open={open}/><div className="panel forecastIntro">
  <div><div className="eyebrow"><TrendingUp size={16} />Inference · 7 days</div><h2>{ready ? valid ? 'Validated forecast' : 'Experimental forecast' : 'Forecast pending'}</h2>
  <p>{ready ? 'Estimates use comparable dates from this market.' : 'The timeline shows observed changes. This report has no eligible forward forecast or accuracy test.'}</p>
  <div className="stages">{['Baseline', 'Experimental', 'Validated'].map((label, i) => <span className={i === (valid ? 2 : ready ? 1 : 0) ? 'current' : ''} key={i}>{label}</span>)}</div></div>
  <div className="baseline"><Dots fn={top} color="green" /><div><span>{date()}</span><h3>{pct(count(top))} local top 3</h3><small>{total} locations · latest scan</small></div></div>
 </div>
 <section className="content panel"><h2>Forecast readiness</h2>
 {items.map(([name, label, value, id, why, out]) => <div className="forecast-row" key={name}><strong>{name}</strong><div><small>{label}</small><b>{value}</b></div><p>{out || why}</p><span>{out ? valid ? 'Validated' : 'Experimental' : 'Pending'}</span></div>)}
 <p>Only out-of-sample testing against a benchmark can qualify a model as validated. A pending estimate has no value yet.</p></section>
 <button className="actionline" onClick={() => jump(filters[4])}>Review coverage gaps<ArrowRight size={16} /></button></>;
}
function Coverage({
  jump,
  active
}) {
  const segments = [[6, 'green', 'Top 3 + AI'], [5, 'purple', 'AI only'], [7, 'cyan', 'Top 3 only'], [4, 'red', 'Neither']];
  return <section className="panel distribution">
  <div className="row-title"><h2>Visibility breakdown</h2><small>{total} locations · each counted once</small></div>
  <div className="ribbon">{segments.map(([id, c, title]) => <button key={id} className={c} style={{
        flex: count(filters[id].fn)
      }} onClick={() => jump(filters[id])} aria-label={'Show ' + title} disabled={!count(filters[id].fn)} />)}</div>
  <div className="ribbon-keys">{segments.map(([id, c, title]) => {
        const n = count(filters[id].fn);
        return <button key={id} disabled={!n} aria-pressed={active.id === id} className={c} onClick={() => jump(filters[id])}><i />{title}<b>{n}</b><small>{pct(n)}</small><ArrowUpRight size={14} /></button>;
      })}</div>
 </section>;
}
function Brief({
  jump,
  open,
  go
}) {
  if(!count(p=>p.localMeasured)||total===1)return <section className="brief panel"><div className="exec"><div className="eyebrow">Search summary</div><h2>{total===1?'One measured location':'Local ranking unavailable'}</h2><p>{input.status}</p></div><div className="todo"><button onClick={()=>open(all[0],all,'summary')}>Inspect the captured results <ChevronRight/></button></div></section>;
  if(!completeAI||input.aiMode==='sparse'||!count(p=>p.above!=null))return <section className="brief panel"><div className="exec">
   <div className="eyebrow"><BookOpen size={15}/>Executive brief</div>
   <h2>{count(top)} of {count(p=>p.localMeasured)} measured locations reached the local top three.</h2>
   <p>{input.status}</p><button className="actionline" onClick={()=>go(4)}>View conversion intelligence <ArrowRight size={15}/></button>
   </div><div className="todo"><h3>Explore the evidence</h3>
   {[[1,'Top-three results'],[2,'AI inclusions'],[16,'Paid listings above you'],[9,'Single business panels'],[13,'Organic listings']].filter(([id])=>count(filters[id].fn)).map(([id,t])=><button key={id} onClick={()=>jump(filters[id])}><span>{t} · {count(filters[id].fn)}</span><ChevronRight/></button>)}
   <button onClick={()=>go(5)}>Review scan history <ChevronRight/></button></div></section>;
  const firstRank = count(p => p.local === 1&&p.above!=null),
    priority = places.find(r => count(gap) && all.filter(gap).every(r.f[0]));
  return <section className="brief panel"><div className="exec">
  <div className="eyebrow"><BookOpen size={15} />Executive brief</div>
  <h2>AI included {business} at {count(extra)} locations beyond the local top three.</h2>
  <p>Google included the business in {count(ai)} of {count(p => p.shown&&p.ai!=null)} AI Overviews. Local top-three visibility alone covered {count(top)} locations. Together, those two surfaces reached {count(either)} of {total}.</p>
  <p>At {count(blocked)} of the {firstRank} first-place locations, paid listings appeared above the business in Local Finder. Check what people could see before scrolling.</p>
  <button className="actionline" onClick={() => go(4)}>View conversion intelligence <ArrowRight size={15} /></button>
 </div><div className="todo"><h3>What to check next</h3>
 <button onClick={() => jump(filters[4])} disabled={!count(gap)}><ScanSearch /><span><strong>Review {count(gap)} coverage gaps</strong><small>{priority ? priority.name + ' ranked in the local top three at every gap.' : 'Inspect the businesses that appeared instead.'}</small></span><ChevronRight /></button>
 <button onClick={() => open(all.find(blocked), all.filter(blocked), 'ads')} disabled={!count(blocked)}><Megaphone /><span><strong>Replay first-place results with ads</strong><small>See which advertisers appeared above the listing.</small></span><ChevronRight /></button>
 <button onClick={() => open(all.find(extra), all.filter(extra), 'ai')} disabled={!count(extra)}><Sparkles /><span><strong>Check the AI-only wins</strong><small>Look for the business name and contact details.</small></span><ChevronRight /></button>
 </div></section>;
}
export { Conversion, Inference, Coverage, Brief, AI, Rivals, Evidence };
