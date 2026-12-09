'use client';
import {useState} from 'react';
import type {HistoricalMarketSnapshot as Data,HistoricalDistribution as Distribution,HistoricalMetric} from '@stakeout/core/historicalMarketSnapshot';
import {forecastDate} from './ClientKeywordForecastSummary';
const fmt=(n:number|null,unit='percent')=>n===null?'—':(unit==='rank'?'#':'')+n.toFixed(1)+(unit==='percent'?'%':'');
function Range({d,unit='percent',color='#DE2529',showMedian=true}:{d:Distribution;unit?:string;color?:string;showMedian?:boolean}){
 const pos=(n:number)=>Math.max(0,Math.min(100,unit==='rank'?100*(n-1)/19:n));
 return <div className="mc-range" role="img" aria-label={'Historical median '+fmt(d.p50,unit)+', P10 '+fmt(d.p10,unit)+', P90 '+fmt(d.p90,unit)}>
 <div className="mc-track">{d.p10!==null&&d.p90!==null&&<i style={{left:pos(d.p10)+'%',width:Math.max(0,pos(d.p90)-pos(d.p10))+'%',background:color}}/>}{d.p50!==null&&<b style={{left:pos(d.p50)+'%',background:color}}/>}</div>
 <div className={'mc-axis'+(showMedian?'':' mc-axis-endpoints')}><span><small>P10</small><b>{fmt(d.p10,unit)}</b></span>{showMedian&&<span><small>Median</small><strong style={{color}}>{fmt(d.p50,unit)}</strong></span>}<span><small>P90</small><b>{fmt(d.p90,unit)}</b></span></div>
 </div>;
}
function Metric({m}:{m:HistoricalMetric}){
 const d=m.distribution,color=m.role||['trigger','visibility'].includes(m.key)?'#a855f7':'#DE2529';
 const coverage=`${d.days.toLocaleString()} ${d.days===1?'date':'dates'} · ${d.pins.toLocaleString()} measured ${d.pins===1?'capture':'captures'}`;
 return <div className="mc-metric"><div className="dyn-heading"><strong>{m.label}</strong><strong className="mc-metric-median" style={{color:d.p50===null?'#a4acb8':color}} title="Historical median" aria-label={'Historical median '+fmt(d.p50,m.unit)}>{fmt(d.p50,m.unit)}</strong></div><Range d={d} unit={m.unit} color={color} showMedian={false}/><small className="mc-measurement" title={m.denominator} aria-label={coverage+' · '+m.denominator}>{coverage}</small>{d.days<2&&<small className="mc-distribution-note">{d.days===1?'One date, no spread':'Unmeasured'}</small>}</div>;
}
export function HistoricalMarketSnapshot({data,client,keyword}:{data:Data;client:string;keyword:string}){
 const [rivalMetric,setRivalMetric]=useState<'top3'|'border'|'aiNamed'|'alongside'>('top3');
 const local=data.metrics.filter(m=>!m.role&&!['trigger','visibility'].includes(m.key)),ai=data.metrics.filter(m=>!m.role&&['trigger','visibility'].includes(m.key)),roles=data.metrics.filter(m=>m.role);
 const rivals=[...data.rivals].filter(r=>(r[rivalMetric].mean??0)>0).sort((a,b)=>(b[rivalMetric].mean??0)-(a[rivalMetric].mean??0)||a.name.localeCompare(b.name)).slice(0,8);
 return <section className="tf-panel ck-montecarlo"><div className="ck-section-heading"><div><div className="tf-eyebrow">Historical market intelligence · receipt-backed</div><h2>Historical Market Snapshot (Monte Carlo)</h2></div><span className="ck-status">Not a future forecast</span></div>
 <div className="mc-scope"><strong>{client}</strong><span>{keyword}</span></div>
 <p className="ck-muted">Resampled historical observations — not a future forecast. Each measured date has equal weight.</p>
 <div className="mc-stats">{[[data.draws.toLocaleString(),'draws per measured metric'],[data.scanCount.toLocaleString(),'source scans'],[data.pinCount.toLocaleString(),'pin observations'],[data.days.toLocaleString(),'historical dates']].map(([v,l])=><div key={l}><strong>{v}</strong><span>{l}</span></div>)}</div>
 <p className="ck-muted">{data.from&&data.to?forecastDate(data.from)+' – '+forecastDate(data.to):'No measured dates'} · Equal spatial-area weighting</p>
 <div className="mc-columns"><div><h3>Local rank distribution</h3><div className="mc-metrics">{local.map(m=><Metric key={m.key} m={m}/>)}</div></div><div><h3>AI Overview distribution</h3><div className="mc-metrics">{ai.map(m=><Metric key={m.key} m={m}/>)}</div>
 {roles.length>0&&<details className="ck-values"><summary>AIO citation & placement roles · {roles.filter(m=>m.distribution.days>0).length} measured signals</summary><div className="mc-metrics">{roles.filter(m=>m.distribution.days>0).map(m=><Metric key={m.key} m={m}/>)}</div>{roles.some(m=>!m.distribution.days)&&<details className="ck-values"><summary>{roles.filter(m=>!m.distribution.days).length} unmeasured roles</summary>{roles.filter(m=>!m.distribution.days).map(m=><Metric key={m.key} m={m}/>)}</details>}</details>}</div></div>
 <div className="mc-rivals"><div className="ck-section-heading"><h3>Historical competitor distribution</h3><div className="ck-switch" aria-label="Historical competitor metric">{([['top3','Top 3'],['border','Border #4–5'],['aiNamed','Named in AIO'],['alongside','Alongside client']] as const).map(([key,label])=><button type="button" key={key} aria-pressed={rivalMetric===key} onClick={()=>setRivalMetric(key)}>{label}</button>)}</div></div>
 <p className="ck-muted">Leading observed rivals · ranked by equal-date mean · Top-3/border require readable rank prefixes; AI names do not establish citations.</p>
 {rivals.length?<div className="mc-rival-list">{rivals.map(r=><div key={r.key} className="mc-rival"><div><strong>{r.name}</strong><small>{r[rivalMetric].days} measured dates · {r[rivalMetric].pins} eligible captures</small></div><Range d={r[rivalMetric]} color={rivalMetric==='aiNamed'||rivalMetric==='alongside'?'#a855f7':'#DE2529'}/></div>)}</div>:<p className="ck-muted">No qualifying measured rival appearances for this signal.</p>}</div>
 {data.sources.length>0&&<details className="ck-values"><summary>Historical cited domains · {data.sourceCount} observed domains</summary><p className="ck-muted">Captured AIO source lists with identifiable domains. These are not assumed to be competitor websites.</p>{data.sources.map(s=><div className="mc-rival" key={s.domain}><div><strong>{s.domain}</strong><small>{s.distribution.days} dates · {s.distribution.pins} eligible captures</small></div><Range d={s.distribution} color="#a855f7"/></div>)}</details>}
 <p className="mc-provenance">Based on {data.scanCount.toLocaleString()} contributing scans and {data.pinCount.toLocaleString()} recorded pin observations. Each metric uses only its eligible measured dates and captures.</p>
 <details className="ck-values"><summary>Resampling methodology & limitations</summary><ul>{data.notes.map(n=><li key={n} className="ck-muted">{n}</li>)}</ul></details></section>;
}
