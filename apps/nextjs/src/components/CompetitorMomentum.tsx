'use client';
import {useState} from 'react';
import type {CompetitorMomentum as Data} from '@stakeout/core/competitorMomentum';
type Row=Data['rows'][number];
type Metric='top3'|'top10'|'aiNamed';
const labels:Record<Metric,string>={top3:'Top-3 coverage',top10:'Top-10 coverage',aiNamed:'Observed AIO names'};
const fmt=(v:number|null|undefined,s='%')=>v==null?'—':v.toFixed(1)+s;
const signed=(v:number|null)=>v===null?'—':(v>0?'+':'')+v.toFixed(1)+' pp';
const day=(v:string)=>new Date(v).toLocaleDateString(undefined,{month:'short',day:'numeric'});
const tone=(n:number|null)=>n!==null&&n>0?'cm-rise':n!==null&&n<0?'cm-fall':'';
const change=(r:Row,m:Metric)=>m==='top3'?r.top3Delta:m==='top10'?r.top10Delta:r.aiDelta;
function Spark({row,metric,large=false}:{row:Row;metric:Metric;large?:boolean}){
 const w=large?520:130,h=large?142:38,left=large?32:5,right=w-8,top=large?8:4,bottom=h-(large?22:4);
 const start=Date.parse(row.series[0].date),end=Date.parse(row.series[row.series.length-1].date);
 const x=(d:string)=>left+(right-left)*(Date.parse(d)-start)/Math.max(1,end-start),y=(n:number)=>bottom-(bottom-top)*n/100;
 const v=row.series.map(s=>({date:s.date,n:s[metric]})),valid=v.filter((s):s is {date:string;n:number}=>s.n!==null);
 const path=v.reduce((s,p,i)=>p.n===null?s:s+((i===0||v[i-1].n===null?' M':' L')+x(p.date)+','+y(p.n)),'');
 const delta=valid.length>1?valid[valid.length-1].n-valid[0].n:0,color=metric==='aiNamed'?'#a855f7':delta>0?'#f87171':delta<0?'#4ade80':'#a4acb8';
 if(!valid.length)return <span className="tf-muted">Not measured</span>;
 return <svg className={large?'cm-chart':'cm-spark'} viewBox={'0 0 '+w+' '+h} role="img" aria-label={row.name+' '+labels[metric]}>
  {[0,25,50,75,100].map(n=><g key={n}><line x1={left} x2={right} y1={y(n)} y2={y(n)} className="tf-gridline"/>{large&&<text x={left-5} y={y(n)+3} textAnchor="end" className="tf-axis">{n}%</text>}</g>)}
  <path d={path} fill="none" stroke={color} strokeWidth={large?2.5:1.8} strokeLinejoin="round"/>
  {valid.map(p=><circle key={p.date} cx={x(p.date)} cy={y(p.n)} r={large?3.8:2.3} fill={color}><title>{day(p.date)} · {fmt(p.n)}</title></circle>)}
  {large&&<><text x={left} y={h-4} className="tf-axis">{day(row.series[0].date)}</text>{valid.length>1&&<text x={right} y={h-4} textAnchor="end" className="tf-axis">{day(row.series[row.series.length-1].date)}</text>}</>}
 </svg>;
}
function Territory({data,row,onPoint}:{data:Data;row:Row;onPoint:(id:string)=>void}){
 const n=Math.max(...data.points.map(p=>p.colIdx+1),1);
 const eligible=new Set(data.top3Eligible),before=new Set(row.series[0].territory),after=new Set(row.series[row.series.length-1].territory),gains=new Set(row.gained),losses=new Set(row.lost),overlap=new Set(row.overlap);
 const historical=data.dates.length>1;
 return <div className="cm-territory">
  <div className="dyn-heading"><h3>Top-3 territory · {row.name}</h3><span className="tf-muted">{data.top3Measured}/{data.totalPins} common measured points</span></div>
  <div className="cm-map-pair">{(historical?['baseline','latest']:['latest']).map(side=>{
    const current=side==='latest';return <div key={side}><div className="cm-map-caption"><a href={'/scans/'+encodeURIComponent(data.scanIds[current?data.scanIds.length-1:0])}>{current?'Latest':'Baseline'} · {day(data.dates[current?data.dates.length-1:0])}</a><strong>{current?after.size:before.size} Top-3 pins</strong></div>
    <div className="cm-grid" style={{gridTemplateColumns:'repeat('+n+',minmax(0,1fr))'}}>{data.points.map((p,i)=>{
      const state=!eligible.has(i)?'unknown':current?overlap.has(i)?'overlap':gains.has(i)?'gain':losses.has(i)?'loss':after.has(i)?'held':'outside':before.has(i)?'held':'outside';
      const label='R'+(p.rowIdx+1)+' · C'+(p.colIdx+1)+' · '+({unknown:'Not comparable',overlap:'New Top-3, client observed rank fell',gain:'New Top-3',loss:'Lost Top-3',held:'Top-3',outside:'Outside Top-3'}[state]);
      return current?<button type="button" key={p.id} className={'cm-cell cm-'+state} title={label} aria-label={label+' · Open latest evidence'} onClick={()=>onPoint(p.id)} style={{gridRow:p.rowIdx+1,gridColumn:p.colIdx+1}}>{state==='gain'?'+':state==='loss'?'−':state==='overlap'?'!':state==='held'?'●':state==='unknown'?'?':'·'}</button>:<span key={p.id} className={'cm-cell cm-'+state} title={label} style={{gridRow:p.rowIdx+1,gridColumn:p.colIdx+1}}>{state==='held'?'●':state==='unknown'?'?':'·'}</span>;
    })}</div></div>;
  })}</div>
  <div className="cm-legend">{([['held','Top 3'],['gain','New Top 3'],['loss','Lost Top 3'],['overlap','Overlapping client loss'],['unknown','Unmeasured']] as const).filter(([k])=>historical||k==='held'||k==='unknown').map(([k,v])=><span key={k}><i className={'cm-'+k}/>{v}</span>)}</div>
  {historical&&<p className="tf-muted">{row.gained.length} gained · {row.lost.length} lost · largest connected gain cluster: {row.largestGainCluster} · {row.overlap.length} observed client-loss overlaps. Select a latest point to inspect evidence.</p>}
 </div>;
}
export function CompetitorMomentumPanel({data,onPoint}:{data:Data;onPoint:(id:string)=>void}){
 const [metric,setMetric]=useState<Metric>('top3'),[selected,setSelected]=useState<string|null>(null),[all,setAll]=useState(false);
 const sorted=[...data.rows].sort((a,b)=>(change(b,metric)??0)-(change(a,metric)??0)||(b.series[b.series.length-1][metric]??-1)-(a.series[a.series.length-1][metric]??-1)||b.improvedPins-a.improvedPins||a.name.localeCompare(b.name));
 const active=sorted.find(r=>r.key===selected)??sorted[0];
 const measured=metric==='top3'?data.top3Measured:metric==='top10'?data.top10Measured:data.aiMeasured;
 const history=data.dates.length>1;
 return <section className="tf-panel cm-panel">
  <div className="dyn-heading"><div><div className="tf-eyebrow">Competitive market intelligence</div><h3>Competitor momentum</h3></div><span className="dyn-pill">{data.dates.length} comparable {data.dates.length===1?'scan':'scans'} · {data.rows.length} observed rivals</span></div>
  <p className="tf-muted">Whole-grid movement from the same business, keyword, surface and coordinates. {history?'Oldest to latest in the displayed history.':'Baseline only; repeat the scan to measure expansion.'} Names are matched exactly after case and whitespace normalization.</p>
  <div className="cm-switch" role="group" aria-label="Competitor coverage metric">{(['top3','top10','aiNamed'] as const).map(m=><button key={m} type="button" aria-pressed={m===metric} onClick={()=>{setMetric(m);setSelected(null);setAll(false);}}>{labels[m]}</button>)}</div>
  <p className="tf-muted">{measured}/{data.totalPins} points measured in every displayed scan.{metric==='aiNamed'?' Captured named-list evidence only; not verified listing or website citations.':''}</p>
  {sorted.length&&measured>0?<>
    <div className="cm-table">{(all?sorted:sorted.slice(0,8)).map(r=><button type="button" key={r.key} onClick={()=>setSelected(r.key)} aria-pressed={active?.key===r.key} className="cm-row"><span className="cm-name"><strong>{r.name}</strong><small>{history?fmt(r.series[0][metric])+' → '+fmt(r.series[r.series.length-1][metric]):fmt(r.series[0][metric])+' baseline'}</small></span><Spark row={r} metric={metric}/><span className={'cm-delta '+tone(change(r,metric))}><strong>{history?signed(change(r,metric)):fmt(r.series[0][metric])}</strong><small>{history?change(r,metric)===null?'Unmeasured':change(r,metric)!>0?'Expanding':change(r,metric)!<0?'Contracting':'Stable':'Observed'}</small></span></button>)}</div>
    {sorted.length>8&&<button type="button" className="cm-more" onClick={()=>setAll(!all)}>{all?'Show top 8':'Show all '+sorted.length+' rivals'}</button>}
    {active&&<div className="cm-detail"><div className="dyn-heading"><h3>{active.name} · {labels[metric]}</h3><span className={'dyn-pill '+tone(change(active,metric))}>{history?signed(change(active,metric)):'Baseline'}</span></div><Spark row={active} metric={metric} large/>
      <div className="cm-history">{active.series.map((s,i)=><a href={'/scans/'+encodeURIComponent(data.scanIds[i])} key={s.date} title="Open source scan"><span>{day(s.date)}</span><strong>{fmt(s[metric])}</strong></a>)}</div>
      <div className="dyn-grid"><div className="dyn-stat"><span>Top-3 pins</span><strong>{active.top3Pins}/{data.top3Measured}</strong><small>{signed(active.top3Delta)} across displayed history</small></div><div className="dyn-stat"><span>Top-10 pins</span><strong>{active.top10Pins}/{data.top10Measured}</strong><small>{signed(active.top10Delta)}</small></div><div className="dyn-stat"><span>Rank movement</span><strong>{active.rankMovement===null?'—':(active.rankMovement>0?'+':'')+fmt(active.rankMovement,'')}</strong><small>{active.improvedPins} improved · {active.declinedPins} declined · {active.rankCompared} matched ranked points</small></div></div>
      {history&&<p className="tf-muted">Latest Top-3 change {signed(active.latestDelta)} · {active.positiveSteps}/{data.dates.length-1} improving intervals. Positive rank movement means a lower (better) observed rank number.</p>}
      <Territory data={data} row={active} onPoint={onPoint}/>
    </div>}
  </>:<p className="tf-muted">No comparable coverage available for this metric. Try another metric or repeat the same grid.</p>}
 </section>;
}
