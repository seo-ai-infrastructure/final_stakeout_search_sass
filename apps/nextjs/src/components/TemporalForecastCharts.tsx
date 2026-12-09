'use client';
import {useEffect,useId,useState} from 'react';
import {InferenceMetricGroups} from './InferenceMetricGroups';
import {toInferenceMetricSet} from './inferenceMetricAdapter';
import {GridForecastFan} from './GridForecastFan';
import type {GridForecastSeriesResponse} from '@stakeout/core/gridForecastSeries';
import type {ReceiptLineage} from './ForecastCharts';
import type {TemporalMetric,Horizon} from '@stakeout/core/temporalForecast';
type Row={rowIdx:number;colIdx:number;horizonDays:number;asOf:string;target:string;metrics:Record<string,TemporalMetric>;evidence:{scanIds:string[];gridPinId:string|null;evidenceSha256:string|null;capturedAt?:string|null}};
type Data={status:'ready'|'pending'|'unsupported'|'incomplete';aiSupported:boolean;observed:{solv:number|null;aioTriggerRate:number|null;completedPins:number;totalPins:number};rollup?:Row|null;horizons?:Row[];pins?:Row[]};
const fmt=(n:number|null|undefined,unit='%')=>n==null?'—':n.toFixed(1)+unit;
const date=(n:number|string)=>new Date(n).toISOString().slice(0,10);
const short=(n:number|string)=>new Date(n).toISOString().slice(5,10);
const names:Record<string,string>={localTop3:'Local Top-3 visibility',localRank:'Rank when found (conditional)',oneBox:'OneBox occurrence',ai_trigger:'AIO trigger',ai_visible:'Business visible | readable AIO',ai_overall:'Overall AI visibility',ai_included:'Featured or named | parsed AIO',ai_cited:'Verified citation | parsed AIO',ai_featured:'Featured | parsed AIO',ai_named:'Named | parsed AIO',ai_listing:'Listing cited | parsed AIO',ai_website:'Verified website cited | parsed AIO',ai_cardPosition:'Card position when featured'};
function Trend({metric:m,rows,metricKey,color}:{metric:TemporalMetric;rows:Row[];metricKey:string;color:string}){
  const id=useId().replace(/:/g,'');const history=m.history??[];if(!history.length)return null;
  const future=rows.flatMap(r=>{const p=r.metrics[metricKey];return p?.forecast==null?[]:[{t:new Date(r.target).getTime(),v:p.forecast,h:r.horizonDays,l:p.lower,u:p.upper}]}).sort((a,b)=>a.t-b.t);
  const end=history[history.length-1],start=history[0].time,finish=Math.max(end.time+1,...future.map(p=>p.t)),x=(t:number)=>42+510*(t-start)/Math.max(1,finish-start),y=(v:number)=>178-1.5*Math.max(0,Math.min(100,v));
  const path=history.map((p,i)=>(i?'L':'M')+x(p.time)+','+y(p.value)).join(' ');
  const cold=m.sampleScans===1||m.spanDays===0;
  const hasBand=future.length>0&&future.every(p=>p.l!=null&&p.u!=null);
  const fx=x(end.time);
  return <svg className="tf-svg" viewBox="0 0 585 210" role="img" aria-label="Observed history and dated 7, 14 and 30 day projections">
    <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop stopColor={color} stopOpacity=".22"/><stop offset="1" stopColor={color} stopOpacity="0"/></linearGradient></defs>
    <rect x={fx} y="20" width={Math.max(0,552-fx)} height="158" fill={color} opacity=".035"/>
    {hasBand&&<polygon points={[fx+','+y(end.value),...future.map(p=>x(p.t)+','+y(p.u!)),...future.slice().reverse().map(p=>x(p.t)+','+y(p.l!))].join(' ')} fill={color} opacity=".14"/>}
    {[0,25,50,75,100].map(n=><g key={n}><line x1="42" x2="552" y1={y(n)} y2={y(n)} className="tf-gridline"/><text x="34" y={y(n)+4} textAnchor="end" className="tf-axis">{n}%</text></g>)}
    <path d={path+' L'+x(end.time)+',178 L'+x(start)+',178 Z'} fill={'url(#'+id+')'}/><path d={path} fill="none" stroke={color} strokeWidth="2.4" strokeLinecap="round"/>
    {history.map(p=><circle key={p.scanId} cx={x(p.time)} cy={y(p.value)} r={cold?5:3.5} fill={color}><title>{date(p.time)} · {fmt(p.value)}</title></circle>)}
    <line x1={fx} x2={fx} y1="16" y2="178" stroke="currentColor" opacity=".32" strokeDasharray="3 4"/>
    <polyline points={[fx+','+y(end.value),...future.map(p=>x(p.t)+','+y(p.v))].join(' ')} fill="none" stroke={color} strokeWidth="2.4" strokeDasharray={cold?'1 7':'5 5'} strokeLinecap="round"/>
    {future.map(p=><g key={p.h}>{p.l!=null&&p.u!=null&&<line x1={x(p.t)} x2={x(p.t)} y1={y(p.l)} y2={y(p.u)} stroke={color} opacity=".5" strokeWidth="5"/>}<circle cx={x(p.t)} cy={y(p.v)} r="4" stroke={color} strokeWidth="2" fill="#15171b"><title>{p.h} days · {fmt(p.v)}</title></circle><text x={x(p.t)} y="194" textAnchor="middle" className="tf-axis">{p.h}d</text></g>)}
    <text x="42" y="194" className="tf-axis">{short(start)}</text><text x={fx} y="12" textAnchor="middle" className="tf-axis">Scan origin</text>
  </svg>;
}
// Overview is deliberately a small companion to the map, not a second full report.
function CompactTrend({m,rows,k,color}:{m:TemporalMetric;rows:Row[];k:string;color:string}){
  const history=m.history??[];
  const future=rows.flatMap(r=>{const p=r.metrics[k];return p?.forecast==null?[]:[{time:new Date(r.target).getTime(),value:p.forecast,h:r.horizonDays,lower:p.lower,upper:p.upper}]}).sort((a,b)=>a.time-b.time);
  if(!history.length)return null;
  const last=history[history.length-1],start=history[0].time,finish=Math.max(last.time+1,...future.map(p=>p.time));
  const x=(time:number)=>12+296*(time-start)/Math.max(1,finish-start),y=(value:number)=>57-.48*Math.max(0,Math.min(100,value));
  const observed=history.map(p=>x(p.time)+','+y(p.value)).join(' ');
  const projected=[x(last.time)+','+y(last.value),...future.map(p=>x(p.time)+','+y(p.value))].join(' ');
  const band=future.length>0&&future.every(p=>p.lower!=null&&p.upper!=null);
  return <svg className="tf-compact-svg" viewBox="0 0 320 78" role="img" aria-label={names[k]+' observed history and forecast outlook'}>
    {[0,50,100].map(v=><line key={v} x1="12" x2="308" y1={y(v)} y2={y(v)} className="tf-gridline"/>)}
    {band&&<polygon points={[x(last.time)+','+y(last.value),...future.map(p=>x(p.time)+','+y(p.upper!)),...future.slice().reverse().map(p=>x(p.time)+','+y(p.lower!))].join(' ')} fill={color} opacity=".14"/>}
    <polyline points={observed} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round"/>
    <circle cx={x(last.time)} cy={y(last.value)} r="3" fill={color}><title>{date(last.time)} · Observed {fmt(last.value)}</title></circle>
    <polyline points={projected} fill="none" stroke={color} strokeWidth="1.8" strokeDasharray={m.method==='persistence'?'1 5':'4 4'} strokeLinecap="round"/>
    {future.map(p=><g key={p.h}><circle cx={x(p.time)} cy={y(p.value)} r="2.6" fill="#15171b" stroke={color} strokeWidth="1.5"><title>{p.h} days · {fmt(p.value)}</title></circle><text x={x(p.time)} y="73" textAnchor="middle" className="tf-axis">{p.h}d</text></g>)}
  </svg>;
}
function CompactPrimary({row,rows,k,color,series}:{row:Row;rows:Row[];k:string;color:string;series?:GridForecastSeriesResponse}){
  const m=row.metrics[k];if(!m||m.forecast===null)return null;
  return <section className="tf-panel tf-compact-panel" style={{'--tf-accent':color} as React.CSSProperties}>
    <div className="tf-compact-main">
      <div className="tf-compact-copy"><h3>{names[k]}</h3><div className="tf-compact-number"><strong>{fmt(m.forecast)}</strong><span>{row.horizonDays}d outlook</span></div><p>{m.maturity} · {m.sampleScans} {m.sampleScans===1?'scan':'scans'}{m.method==='persistence'?' · Persistence baseline':''}{series?' · '+(series.forecast.some(p=>p.rangeKind==='scenario')?'Sensitivity range':series.forecast.some(p=>p.rangeKind==='pooled_provisional')?'Provisional error range':'Empirical range'):''}</p></div>
      {series?<GridForecastFan series={series} color={color} compact/>:<CompactTrend m={m} rows={rows} k={k} color={color}/>}
    </div>
    <div className="tf-compact-horizons">{[7,14,30].map(h=><span key={h} className={h===row.horizonDays?'tf-current':''}><span>{h}d</span><strong>{fmt(rows.find(r=>r.horizonDays===h)?.metrics[k]?.forecast)}</strong></span>)}</div>
  </section>;
}
function Validation({m}:{m:TemporalMetric}){
  const v=m.validation,p=m.backtests??[];return <section className="tf-panel">
    <div className="tf-eyebrow">Forecast verification</div><h3>Rolling out-of-sample performance</h3><p className="tf-muted">Matched observations after the target date (up to {v.toleranceDays} day tolerance). Historical replay, not a record of previously issued forecasts.</p>
    <div className="tf-kpis"><div><span>Matched outcomes</span><strong>{v.matched}</strong></div><div><span>Model MAE</span><strong>{fmt(v.mae,' pp')}</strong></div><div><span>Baseline MAE</span><strong>{fmt(v.baselineMae,' pp')}</strong></div><div><span>Interval coverage</span><strong>{fmt(v.coverage)}</strong></div></div>
    {!v.matched?<div className="tf-empty"><strong>Building historical confidence</strong><p>Repeat the same keyword, business and grid at the forecast horizon. Once subsequent observations are available, forecast errors and interval coverage will populate here.</p></div>:<><svg className="tf-svg" viewBox="0 0 530 155" role="img" aria-label="Retrospective predictions compared to later observations">{[0,25,50,75,100].map(n=><g key={n}><line x1="35" x2="515" y1={125-n} y2={125-n} className="tf-gridline"/><text x="30" y={129-n} textAnchor="end" className="tf-axis">{n}%</text></g>)}{p.map((b,i)=>{const x=40+470*(i+.5)/p.length;return <g key={b.origin}><line x1={x} x2={x} y1={125-b.forecast} y2={125-b.actual} stroke="#8893a5"/><circle cx={x} cy={125-b.forecast} r="4" fill="#a855f7"/><circle cx={x} cy={125-b.actual} r="4" fill="#4bd3a5"><title>{date(b.outcome)} observed {fmt(b.actual)}, predicted {fmt(b.forecast)}</title></circle></g>})}</svg><p className="tf-muted">Purple: prediction · Green: later observation · {v.holdout} interval holdouts</p></>}
    <p className="tf-muted">{v.calibrated?'Empirical interval available; measured historical coverage shown above.':'Interval coverage is not yet established. Bounds are withheld rather than manufactured.'}</p>
  </section>;
}
function Primary({row,rows,k,color,series}:{row:Row;rows:Row[];k:string;color:string;series?:GridForecastSeriesResponse}){
  const m=row.metrics[k];if(!m||m.forecast===null)return null;
  const trend=m.trendContribution;return <section className="tf-panel" style={{'--tf-accent':color} as React.CSSProperties}>
    <div className="tf-heading"><div><div className="tf-eyebrow">{k.startsWith('ai_')?'AI SEARCH INTELLIGENCE':'LOCAL SEARCH INTELLIGENCE'}</div><h3>{names[k]}</h3></div><span className="tf-status">{m.maturity}</span></div>
    <div className="tf-hero"><strong>{fmt(m.forecast)}</strong><div><span>{row.horizonDays}-day outlook</span><b>{m.method==='persistence'?'Persistence baseline':trend==null?'—':(trend>=0?'+':'')+trend.toFixed(1)+' pp vs. persistence'}</b></div></div>
    {series?<GridForecastFan series={series} color={color}/>:<Trend metric={m} rows={rows} metricKey={k} color={color}/>}
    {!series&&<div className="tf-trend-legend"><span><i style={{background:color}}/>Observed</span><span><i style={{borderTop:'2px dotted '+color}}/> {m.sampleScans===1||m.spanDays===0?'Persistence reference':'Projected outlook'}</span>{m.lower!=null&&m.upper!=null&&<span>Shaded: empirical interval</span>}</div>}
    <div className="tf-horizon-grid">{[7,14,30].map(h=>{const f=rows.find(r=>r.horizonDays===h)?.metrics[k];return <div key={h} className={row.horizonDays===h?'tf-current':''}><span>{h} days</span><strong>{fmt(f?.forecast)}</strong></div>})}</div>
    <div className="tf-meta"><span>{m.sampleScans} comparable observations · {m.spanDays} days covered</span><span>As of {date(row.asOf)}</span></div>
    <p className="tf-muted">{m.sampleScans===1||m.spanDays===0?'Cold start: holding the latest observation until repeat scans establish a trend.':m.method==='persistence'?'Building confidence: additional time-separated scans are needed to estimate a trend.':'Damped trend projected from measured campaign history.'} {m.lastObservedAt!==null&&m.observed===null?'Last observed '+date(m.lastObservedAt)+'. ':''}{m.lower!=null&&m.upper!=null?'80% empirical interval: '+fmt(m.lower)+'–'+fmt(m.upper)+'.':''}</p>
  </section>;
}
export function TemporalForecastCharts({scanId,horizonDays=7,mode='full',selectedPin,onSelectPin,onHorizonChange,onInspectReceipt,onOpenInference}:{scanId:string;horizonDays?:Horizon;mode?:'summary'|'full';selectedPin?:{rowIdx:number;colIdx:number}|null;onSelectPin?:(pin:{rowIdx:number;colIdx:number}|null)=>void;onHorizonChange?:(h:Horizon)=>void;onInspectReceipt?:(lineage:ReceiptLineage)=>void;onOpenInference?:()=>void}){
  const [data,setData]=useState<Data|null>(null),[error,setError]=useState(false);
  const [seriesData,setSeriesData]=useState<{scanId:string;values:Record<string,GridForecastSeriesResponse>}>({scanId:'',values:{}});
  useEffect(()=>{let alive=true;const controller=new AbortController();const pairs=[['localTop3','top3_share'],['ai_overall','aio_visibility']] as const;Promise.all(pairs.map(async ([key,metric])=>{try{const r=await fetch('/api/forecast/series?'+new URLSearchParams({scanId,metric}),{cache:'no-store',signal:controller.signal});return r.ok?{key,series:await r.json() as GridForecastSeriesResponse}:null;}catch{return null;}})).then(v=>{if(alive)setSeriesData({scanId,values:Object.fromEntries(v.flatMap(p=>p?[[p.key,p.series]]:[]))});});return()=>{alive=false;controller.abort();};},[scanId]);
  const series=seriesData.scanId===scanId?seriesData.values:{};
  useEffect(()=>{let cancelled=false;let timer:ReturnType<typeof setTimeout>|undefined;setData(null);setError(false);async function read(){try{const r=await fetch('/api/forecast/temporal?'+new URLSearchParams({scanId,horizonDays:String(horizonDays),scope:mode==='summary'?'grid':'full'}),{cache:'no-store'});if(!r.ok)throw Error('unavailable');const next=await r.json() as Data;if(!cancelled){setData(next);setError(false);if(next.status==='pending')timer=setTimeout(read,15000);}}catch{if(!cancelled){setError(true);timer=setTimeout(read,30000);}}}void read();return()=>{cancelled=true;if(timer)clearTimeout(timer);};},[scanId,horizonDays,mode]);
  if(mode==='summary'&&(error||!data?.rollup))return <div className="tf-compact-placeholder"><span>Predictive outlook · {error?'Temporarily unavailable':data?.status==='unsupported'?'Not available for this surface':data?.status==='incomplete'?'Awaiting complete scan':'Preparing forecasts'}</span>{onOpenInference&&<button type="button" onClick={onOpenInference}>Open Inference →</button>}</div>;
  if(error)return <section className="tf-panel"><p className="tf-muted">Forecast could not be loaded. Retrying automatically.</p></section>;
  if(!data?.rollup)return <section className="tf-panel"><div className="tf-eyebrow">Predictive Search Intelligence</div><h3>{data?.status==='unsupported'?'Forecast not supported for this surface':data?.status==='incomplete'?'A fully completed scan is required':'Preparing forecast history'}</h3>{data?.observed&&<div className="tf-horizon-grid"><div><span>Observed local SoLV</span><strong>{fmt(data.observed.solv)}</strong></div><div><span>Observed AIO trigger</span><strong>{fmt(data.observed.aioTriggerRate)}</strong></div><div><span>Completed points</span><strong>{data.observed.completedPins}/{data.observed.totalPins}</strong></div></div>}<p className="tf-muted">{data?.status==='pending'?'Forecast history refreshes automatically. Observed results remain available.':''}</p></section>;
  const row=data.rollup,rows=data.horizons??[row],pin=(selectedPin?data.pins?.find(p=>p.rowIdx===selectedPin.rowIdx&&p.colIdx===selectedPin.colIdx):null)??data.pins?.[0];
  const primary=['localTop3',...(data.aiSupported?['ai_overall']:[])].filter(k=>row.metrics[k]?.forecast!=null);
  if(mode==='summary')return <div className="tf-container tf-overview">
    <div className="tf-topline"><h2>Predictive outlook</h2><div className="tf-compact-actions"><div className="tf-horizon-switch" aria-label="Forecast horizon">{([7,14,30] as const).map(h=><button key={h} type="button" aria-pressed={h===horizonDays} onClick={()=>onHorizonChange?.(h)} disabled={!onHorizonChange}>{h}d</button>)}</div>{onOpenInference&&<button type="button" className="tf-inference-link" onClick={onOpenInference}>Full analysis →</button>}</div></div>
    <div className="tf-dual">{primary.map(k=><CompactPrimary key={k} row={row} rows={rows} k={k} series={series[k]} color={k.startsWith('ai_')?'#a855f7':'#DE2529'}/>)}{!primary.includes('localTop3')&&<section className="tf-panel tf-compact-panel"><h3>Local ranking not measured</h3><p className="tf-muted">No local results recorded.</p></section>}{data.aiSupported&&!primary.includes('ai_overall')&&(row.metrics.ai_trigger?.forecast!=null?<CompactPrimary row={row} rows={rows} k="ai_trigger" color="#a855f7"/>:<section className="tf-panel tf-compact-panel"><h3>AI visibility not measured</h3></section>)}</div>
  </div>;
  return <div className="tf-container">
    <div className="tf-topline"><div><div className="tf-eyebrow">Forecast intelligence</div><h2>Predictive outlook</h2></div><div className="tf-horizon-switch" aria-label="Forecast horizon">{([7,14,30] as const).map(h=><button key={h} type="button" aria-pressed={h===horizonDays} onClick={()=>onHorizonChange?.(h)} disabled={!onHorizonChange}>{h}d</button>)}</div></div>
    {data.status==='pending'&&<p className="tf-muted">Grid outlook computed from stored observations. Saved pin-level forecasts are not yet available for this scan.</p>}
    <div className="tf-dual">{primary.map(k=><Primary key={k} row={row} rows={rows} k={k} series={series[k]} color={k.startsWith('ai_')?'#a855f7':'#DE2529'}/>)}{!primary.includes('localTop3')&&<section className="tf-panel"><h3>Local ranking not measured</h3><p className="tf-muted">This origin has no local ranking results. AIO predictions are independent.</p></section>}{data.aiSupported&&!primary.includes('ai_overall')&&row.metrics.ai_trigger?.forecast!=null&&<Primary row={row} rows={rows} k="ai_trigger" color="#a855f7"/>}</div>
    {mode==='full'&&<>{primary.some(k=>row.metrics[k].validation.matched>0)&&<details className="tf-panel"><summary className="tf-muted">Forecast performance · measured follow-up outcomes</summary><div className="tf-dual">{primary.filter(k=>row.metrics[k].validation.matched>0).map(k=><Validation key={k} m={row.metrics[k]}/>)}</div></details>}<section className="tf-panel"><div className="tf-eyebrow">Observed evidence & model attribution</div><h3>What informs the forecast</h3><InferenceMetricGroups metrics={toInferenceMetricSet(row.metrics)} scopeLabel="Grid rollup"/><p className="tf-muted">The forecast is decomposed into the last observed baseline and measured time-trend adjustment. Causal ranking drivers and competitor breakout probabilities require separate validated evidence and are not asserted here.</p></section>
    <section className="tf-panel">
      <div className="tf-eyebrow">Point intelligence</div>
      <h3>Pin-level evidence</h3>
      <div className="fc-pin-strip">
        {data.pins?.map(p=><button key={p.rowIdx+':'+p.colIdx} type="button" className={'fc-pin-chip '+(pin?.rowIdx===p.rowIdx&&pin?.colIdx===p.colIdx?'is-active':'')} onClick={()=>onSelectPin?.({rowIdx:p.rowIdx,colIdx:p.colIdx})}>R{p.rowIdx+1} · C{p.colIdx+1}</button>)}
      </div>
      {pin ? <>
        <p className="tf-muted">
          {pin.evidence.scanIds.length} comparable scan receipts · Scan completed {new Date(pin.asOf).toLocaleString()}
          {!pin.evidence.evidenceSha256 && ' · No bundle fingerprint recorded'}
        </p>
        <details className="tf-pin-details" key={pin.rowIdx+':'+pin.colIdx} open>
          <summary>Point-level forecast signals</summary>
          <InferenceMetricGroups
            metrics={toInferenceMetricSet(pin.metrics)}
            scopeLabel={'R'+(pin.rowIdx+1)+' · C'+(pin.colIdx+1)}
            receiptHashShort={pin.evidence.evidenceSha256 ? pin.evidence.evidenceSha256.slice(0,12)+'…' : null}
            onInspectReceipt={onInspectReceipt && pin.evidence.gridPinId ? ()=>onInspectReceipt({
              scanId,
              gridPinId:pin.evidence.gridPinId!,
              evidenceSha256:pin.evidence.evidenceSha256??undefined,
              capturedAt:pin.evidence.capturedAt??undefined,
            }) : undefined}
          />
        </details>
      </> : <p className="tf-muted">Saved pin-level forecasts are not yet available for this scan. Observed results remain available in Evidence.</p>}
    </section></>}
    <p className="tf-muted">Confidence reflects available comparable scans and measured target-date outcomes. Historical results are reconstructed from stored observations; interval coverage is not guaranteed.</p>
  </div>;
}
