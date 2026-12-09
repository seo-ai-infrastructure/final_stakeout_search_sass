'use client';
import {useState} from 'react';
import type {ClientKeywordForecastReport} from '@stakeout/core/clientKeywordForecast';
import type {MarketValidation,MarketValidationFold} from '@stakeout/core/marketValidation';
import {forecastDate} from './ClientKeywordForecastSummary';
const num=(n:number|null|undefined,s=' pp')=>n==null?'—':n.toFixed(2)+s;
const signed=(n:number|null|undefined,s=' pp')=>n==null?'—':(n>0?'+':'')+num(n,s);
const day=(t:number)=>new Date(t).toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'});
const fullDate=(t:number)=>forecastDate(new Date(t).toISOString());
const tone=(n:number)=>n>0?'mv-positive':n<0?'mv-negative':'';
const palette={actual:'#e2e8f0',pred:'#5eead4',baseline:'#94a3b8',negative:'#fb7185',train:'#334155',target:'#6185ee',guard:'#eab308'};
function FoldTimeline({data,active,select}:{data:MarketValidation;active:number;select:(i:number)=>void}){
 const f=data.folds,w=920,h=192,left=180,right=902,top=24,rowH=32;
 const start=data.firstDate!,end=data.lastDate!,x=(t:number)=>left+(right-left)*(t-start)/Math.max(1,end-start);
 const indexes=[...new Set([0,Math.floor((f.length-1)/3),Math.floor(2*(f.length-1)/3),f.length-1,active])].sort((a,b)=>a-b);
 return <div className="mv-chart-scroll"><svg viewBox={`0 0 ${w} ${h}`} className="mv-timeline" role="img" aria-label="Expanding historical training windows, origin, and matched future outcome">
  {[0,.25,.5,.75,1].map(t=>{const time=start+(end-start)*t;return <g key={t}><line x1={x(time)} x2={x(time)} y1={top} y2={h-5} stroke="#253043" strokeDasharray="2 4"/><text x={x(time)} y="14" textAnchor={t===0?'start':t===1?'end':'middle'} className="mv-axis">{day(time)}</text></g>})}
  {indexes.map((i,j)=>{const a=f[i],y=top+j*rowH+2,chosen=i===active;return <g key={i}>
   {chosen&&<rect x="3" y={y-3} width={w-6} height="28" rx="4" fill="#5eead410" stroke="#3e827c"/>}
   <text x="12" y={y+8} className="mv-label">Fold {String(i+1).padStart(2,'0')} · {day(a.origin)}</text><text x="12" y={y+20} className="mv-axis">{a.trainingDates} train dates · {a.matchedCells} shared cells</text>
   <rect x={x(a.trainingFrom)} y={y+3} width={Math.max(2,x(a.origin)-x(a.trainingFrom))} height="16" rx="2" fill={palette.train}/>
   <rect x={x(a.origin)} y={y+3} width={Math.max(1,x(a.target)-x(a.origin))} height="16" fill="#6185ee25"/>
   {a.outcome>a.target&&<rect x={x(a.target)} y={y+3} width={Math.max(1,x(a.outcome)-x(a.target))} height="16" fill="#eab30845"/>}
   <line x1={x(a.origin)} x2={x(a.origin)} y1={y+1} y2={y+21} stroke={palette.pred} strokeWidth="2"/>
   <circle cx={x(a.outcome)} cy={y+11} r="4" fill={palette.target} stroke="#0c1119"><title>{day(a.outcome)} measured {num(a.actual,'%')} · predicted {num(a.prediction,'%')}</title></circle>
  </g>})}
 </svg></div>;
}
function ReplayCharts({data,active,showBaseline,showBands}:{data:MarketValidation;active:number;showBaseline:boolean;showBands:boolean}){
 const f=data.folds,w=920,h=420,L=54,R=899,top=26,mid=174,lowerTop=230,bottom=384;
 const x=(i:number)=>L+(R-L)*(i+.5)/f.length,bar=Math.min(22,(R-L)/f.length*.52),cum=f.flatMap(t=>[t.cumulativeResidual,...(showBaseline?[t.cumulativeBaselineResidual]:[])]),lim=Math.max(1,...cum.map(Math.abs));
 const cy=(v:number)=>mid-(v+lim)/(2*lim)*(mid-top),py=(v:number)=>bottom-v/100*(bottom-lowerTop);
 const path=(get:(t:MarketValidationFold)=>number,y:(v:number)=>number)=>f.map((p,i)=>(i?'L':'M')+x(i)+','+y(get(p))).join(' ');
 const ticks=[...new Set([0,Math.floor((f.length-1)/2),f.length-1,active])].sort((a,b)=>a-b);
 return <div className="mv-chart-scroll"><svg className="mv-replay-svg" viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Cumulative signed residual and historical replay actual versus modeled visibility">
  <text x="12" y="13" className="mv-title">PANEL A // CUMULATIVE SIGNED ERROR</text>
  {[-lim,0,lim].map(v=><g key={v}><line x1={L} x2={R} y1={cy(v)} y2={cy(v)} stroke={v===0?'#66758a':'#253043'} strokeDasharray={v===0?'3 4':undefined}/><text x={L-6} y={cy(v)+3} textAnchor="end" className="mv-axis">{num(v,'')}</text></g>)}
  {showBaseline&&<path d={path(t=>t.cumulativeBaselineResidual,cy)} fill="none" stroke={palette.baseline} strokeDasharray="5 4" strokeWidth="1.5"/>}
  <path d={path(t=>t.cumulativeResidual,cy)} stroke={palette.pred} strokeWidth="2.5" fill="none"/>
  {f.map((t,i)=><circle key={i} cx={x(i)} cy={cy(t.cumulativeResidual)} r={active===i?4.5:2.8} fill={palette.pred}><title>Fold {i+1}: {signed(t.cumulativeResidual)} summed residual</title></circle>)}
  <text x="12" y="213" className="mv-title">PANEL B // MATCHED-AREA ACTUAL VS. REPLAY</text>
  {[0,25,50,75,100].map(v=><g key={v}><line x1={L} x2={R} y1={py(v)} y2={py(v)} stroke="#253043"/><text x={L-6} y={py(v)+3} textAnchor="end" className="mv-axis">{v}%</text></g>)}
  <rect x={x(active)-Math.max(bar/2+5,5)} y={top} width={Math.max(bar+10,10)} height={bottom-top} fill="#6185ee10"/>
  <line x1={x(active)} x2={x(active)} y1={top} y2={bottom} stroke="#6185ee" strokeDasharray="3 4"/>
  {f.map((t,i)=><g key={i}>{showBands&&t.lower!==null&&t.upper!==null&&<rect x={x(i)-bar/2-2} y={py(t.upper)} width={bar+4} height={Math.max(1,py(t.lower)-py(t.upper))} fill="#5eead420" stroke="#5eead455" strokeDasharray="2 3"/>}
   {showBands&&t.innerLower!==null&&t.innerUpper!==null&&<rect x={x(i)-bar/2-2} y={py(t.innerUpper)} width={bar+4} height={Math.max(1,py(t.innerLower)-py(t.innerUpper))} fill="#5eead430"/>}
   <rect x={x(i)-bar/2} y={py(t.actual)} width={bar} height={Math.max(1,bottom-py(t.actual))} rx="1" fill={t.covered===false?palette.negative:'#cbd5e1'} opacity={i===active?.9:.48}><title>Fold {i+1} · {day(t.outcome)} · actual {num(t.actual,'%')}</title></rect>
  </g>)}
  {showBaseline&&<path d={path(t=>t.baseline,py)} stroke={palette.baseline} strokeDasharray="4 3" fill="none" strokeWidth="1.5"/>}
  <path d={path(t=>t.prediction,py)} stroke={palette.pred} strokeWidth="2.2" fill="none"/>
  {f.map((t,i)=><circle key={i} cx={x(i)} cy={py(t.prediction)} r={active===i?4.5:3} fill="#0b1018" stroke={palette.pred} strokeWidth="1.6"><title>Fold {i+1}: predicted {num(t.prediction,'%')} vs actual {num(t.actual,'%')}</title></circle>)}
  {ticks.map((i,j)=><text key={i} x={x(i)} y={401+(i===active&&j>0&&i-ticks[j-1]<3?11:0)} textAnchor="middle" className="mv-axis" fill={i===active?palette.pred:undefined}>{day(f[i].outcome)}</text>)}
 </svg></div>;
}
export function MarketForecastValidation({report,horizon,onHorizonChange}:{report:ClientKeywordForecastReport;horizon:number;onHorizonChange:(h:number)=>void}){
 const [metric,setMetric]=useState<'top3_share'|'aio_visibility'>('top3_share'),[index,setIndex]=useState(0),[showBaseline,setBaseline]=useState(true),[showBands,setBands]=useState(true);
 const data=report.validation?.[metric]?.[horizon];if(!data)return null;
 const active=Math.max(0,Math.min(index,data.folds.length-1)),fold=data.folds[active],cal=report.series[metric]?.forecast.find(p=>p.horizonDays===horizon)?.rangeKind;
 const select=(i:number)=>setIndex(Math.max(0,Math.min(i,data.folds.length-1)));
 return <section className="tf-panel mv-panel">
 <div className="ck-section-heading"><div><div className="tf-eyebrow">MODEL TELEMETRY // RETROSPECTIVE REPLAY</div><h2>Walk-forward validation &amp; error diagnostics</h2></div><div className="ck-switch" aria-label="Validation metric">{([['top3_share','Local Top 3'],['aio_visibility','AI visibility']] as const).map(([key,label])=><button type="button" key={key} aria-pressed={metric===key} onClick={()=>{setMetric(key);setIndex(0)}}>{label}</button>)}</div></div>
 <p className="ck-muted">Expanding training history with non-overlapping outcome windows. This is retrospective matched-area replay, not a record of forecasts issued on those dates. Shared cells are identified using both endpoint observations.</p>
 <div className="mv-controls"><div className="ck-switch" aria-label="Validation horizon">{[7,14,21,30].map(h=><button type="button" key={h} aria-pressed={h===horizon} onClick={()=>{onHorizonChange(h);setIndex(0)}}>{h}d</button>)}</div><span className="ck-status">{cal==='campaign_calibrated'?'Empirical range available':'Sensitivity scenario / not calibrated'}</span></div>
 <div className="mv-stats">{[[String(data.eligibleDates),'Eligible snapshot dates'],[String(data.matched),'Matched replay folds'],[num(data.mae),'Model MAE'],[num(data.baselineMae),'Persistence MAE'],[num(data.outerCoverage,'%'),'80% candidate band coverage'],[String(data.intervalTests),'Eligible interval tests']].map(([v,l])=><div key={l}><strong>{v}</strong><span>{l}</span></div>)}</div>
 {!fold?<div className="ck-empty"><strong>No qualifying {horizon}-day replay folds yet</strong><p>Actuals exist on {data.eligibleDates} eligible dates. A replay requires a measured outcome in the {horizon}–{horizon+Math.min(3,Math.ceil(horizon*.1))}-day window with at least 50% shared measured area on both dates. No errors or interval coverage are fabricated.</p></div>:<>
 <div className="mv-deck"><div className="mv-deck-title"><span>FIG 01 // TEMPORAL ARCHITECTURE</span><strong>Expanding walk-forward replay</strong><small>{data.matched} matched folds · {data.identicalFootprint} identical-footprint comparisons</small></div><div className="mv-legend"><span><i style={{background:palette.train}}/>Training history</span><span><i style={{background:palette.pred}}/>Origin / training cutoff</span><span><i style={{background:palette.target}}/>Measured outcome</span><span><i style={{background:palette.guard}}/>Allowed follow-up delay</span></div><FoldTimeline data={data} active={active} select={select}/>
 <div className="mv-scrubber"><div><label htmlFor="mv-fold">SCRUB {data.matched} REPLAY FOLDS · {active+1}/{data.matched}</label><div className="mv-scrub-row"><button type="button" aria-label="Previous fold" disabled={active===0} onClick={()=>select(active-1)}>‹</button><input id="mv-fold" type="range" min={0} max={Math.max(0,data.matched-1)} value={active} onChange={e=>select(Number(e.target.value))} disabled={data.matched<2}/><button type="button" aria-label="Next fold" disabled={active===data.matched-1} onClick={()=>select(active+1)}>›</button></div></div><div><small>TRAINING CUTOFF</small><strong>{fullDate(fold.origin)}</strong><span>{fold.trainingDates} dates · {fold.trainingScans} scans</span></div><div><small>OUTCOME WINDOW</small><strong>{day(fold.target)} → {day(fold.outcome)}</strong><span>{horizon}d target · {fold.matchedCells} shared cells</span></div><div><small>REPLAY RESULT</small><strong>{num(fold.actual,'%')} vs {num(fold.prediction,'%')}</strong><span className={tone(fold.residual)}>Actual − modeled: {signed(fold.residual)}</span></div></div></div>
 <div className="mv-deck"><div className="mv-deck-title"><span>FIG 02 // ERROR &amp; UNCERTAINTY</span><strong>Residual convergence &amp; matched observations</strong><small>Signed errors can cancel; MAE remains the primary error measure.</small></div><div className="mv-toggle"><button type="button" aria-pressed={showBaseline} onClick={()=>setBaseline(!showBaseline)}>Persistence baseline</button><button type="button" aria-pressed={showBands} onClick={()=>setBands(!showBands)}>Empirical replay bands</button></div><div className="mv-legend"><span><i style={{background:palette.actual}}/>Observed</span><span><i style={{background:palette.pred}}/>Model replay</span>{showBaseline&&<span><i style={{background:palette.baseline}}/>Persistence</span>}{showBands&&<span><i style={{background:'#5eead455'}}/>Candidate 50% / 80% ranges</span>}</div>
 <div className="mv-foldline">Fold {String(active+1).padStart(2,'0')} · {fullDate(fold.outcome)} · {fold.method==='persistence'?'Persistence':'Within-cell trend'} · {fold.sameFootprint?'Identical footprint':'Matched areas only'} · Cumulative signed error {signed(fold.cumulativeResidual,' summed pp')}</div>
 <ReplayCharts data={data} active={active} showBaseline={showBaseline} showBands={showBands}/><p className="ck-muted">{data.intervalTests? 'Bands use earlier completed, same-method, identical-footprint errors only. Coverage here is descriptive across eligible replay folds; forward calibration uses its own stricter gate.':'No eligible empirical intervals yet; ranges are withheld. The forecast sensitivity bands are not replay confidence intervals.'} The horizontal axis is fold order, not equal elapsed time. Summed percentage-point residuals are not cumulative market share.</p></div>
 <details className="ck-values"><summary>Exact fold values &amp; methodology</summary><div className="ck-table-scroll"><table><thead><tr><th>Origin</th><th>Outcome</th><th>Train dates</th><th>Shared cells</th><th>Actual</th><th>Replay</th><th>Persistence</th><th>Residual</th><th>Outer coverage</th></tr></thead><tbody>{data.folds.map((t,i)=><tr key={t.origin}><td>{fullDate(t.origin)}</td><td>{fullDate(t.outcome)}</td><td>{t.trainingDates}</td><td>{t.matchedCells}/{t.originCells} origin · {t.outcomeCells} outcome</td><td>{num(t.actual,'%')}</td><td>{num(t.prediction,'%')}</td><td>{num(t.baseline,'%')}</td><td>{signed(t.residual)}</td><td>{t.covered===null?'Not measured':t.covered?'Inside':'Outside'}</td></tr>)}</tbody></table></div><p className="ck-muted">The actual model is the existing damped within-cell market trend or persistence. No GBP, GSC, GA4, Poisson count model or feature-latency assumptions are introduced. Training stops at the fold origin; this retrospective evaluation selects shared support using later observations and is not a fully prospective forecast validation.</p></details>
 </>}</section>;
}
