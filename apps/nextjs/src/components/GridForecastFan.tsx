'use client';
import type {GridForecastSeriesResponse,ForwardForecastPoint} from '@stakeout/core/gridForecastSeries';
const labels={scenario:'Sensitivity scenario (not a prediction interval)',pooled_provisional:'Provisional pooled error range',pooled_calibrated:'Pooled empirical error range',campaign_calibrated:'Campaign empirical error range',anchor:'Observed anchor'} as const;
const fmt=(v:number,s:string)=>v.toFixed(1)+s;
export function GridForecastFan({series,color,compact=false}:{series:GridForecastSeriesResponse;color:string;compact?:boolean}){
 const {meta,historical,forecast}=series,rank=meta.unit==='rank',unit=rank?'':'%',W=compact?320:600,H=compact?78:235,left=compact?10:44,right=W-15,top=compact?5:15,bottom=H-(compact?17:35);
 const min=rank?1:0,max=rank?20:100,start=Date.parse(historical[0].date),end=Date.parse(forecast[forecast.length-1].date),x=(d:string)=>left+(right-left)*(Date.parse(d)-start)/Math.max(1,end-start),y=(v:number)=>top+(rank?(v-min)/(max-min):(max-v)/(max-min))*(bottom-top),anchor=forecast[0],ax=x(anchor.date);
 const line=(p:{date:string;v:number}[])=>p.map(p=>x(p.date)+','+y(p.v)).join(' ');
 // Draw each contiguous band separately, never connect unavailable or differently sourced intervals.
 const band=(kind:ForwardForecastPoint['rangeKind'],low:'q10'|'q25'|'scenarioLower',high:'q90'|'q75'|'scenarioUpper',opacity:number)=>{
  const groups:ForwardForecastPoint[][]=[];let group:ForwardForecastPoint[]=[];
  forecast.slice(1).forEach((p,i)=>{if(p.rangeKind===kind&&p[low]!==null&&p[high]!==null){if(!group.length&&i===0)group.push(anchor);group.push(p);}else if(group.length){groups.push(group);group=[];}});if(group.length)groups.push(group);
  return groups.filter(g=>g.length>1).map((g,i)=><polygon key={kind+low+i} points={line(g.map(p=>({date:p.date,v:p[high]!})))+' '+line([...g].reverse().map(p=>({date:p.date,v:p[low]!})))} fill={kind==='scenario'?'#9ca3af':color} opacity={opacity} stroke={kind==='scenario'?'#9ca3af':undefined} strokeDasharray={kind==='scenario'?'3 3':undefined}/>);
 };
 const kinds=['scenario','pooled_provisional','pooled_calibrated','campaign_calibrated'] as const;
 const activeKinds=kinds.filter(k=>forecast.some(p=>p.rangeKind===k));
 const historicalLine=historical.map(p=>({date:p.date,v:p.actual}));
 return <div className={compact?'tf-fan-compact':'tf-fan'}>
 <svg className={compact?'tf-compact-svg':'tf-svg tf-fan-svg'} viewBox={'0 0 '+W+' '+H} role="img" aria-label="Observed grid history, persistence reference and forward forecast ranges">
  <rect x={ax} y={top} width={Math.max(0,right-ax)} height={bottom-top} fill={color} opacity=".035"/>
  {(rank?[1,5,10,15,20]:[0,25,50,75,100]).map(v=><g key={v}><line x1={left} x2={right} y1={y(v)} y2={y(v)} className="tf-gridline"/>{!compact&&<text x={left-6} y={y(v)+3} textAnchor="end" className="tf-axis">{v}{unit}</text>}</g>)}
  {band('scenario','scenarioLower','scenarioUpper',.11)}
  {(['pooled_provisional','pooled_calibrated','campaign_calibrated'] as const).map(k=><g key={k}>{band(k,'q10','q90',.14)}{band(k,'q25','q75',.28)}</g>)}
  {forecast.slice(1).map(p=>{const lo=p.q10??p.scenarioLower,hi=p.q90??p.scenarioUpper;return lo!==null&&hi!==null?<line key={'range'+p.horizonDays} x1={x(p.date)} x2={x(p.date)} y1={y(lo)} y2={y(hi)} stroke={p.rangeKind==='scenario'?'#9ca3af':color} strokeWidth="2" opacity=".4" strokeDasharray={p.rangeKind==='scenario'?'2 3':undefined}/>:null;})}
  <line x1={ax} x2={right} y1={y(anchor.q50)} y2={y(anchor.q50)} stroke="#a4acb8" opacity=".55" strokeDasharray="2 4"/>
  <line x1={ax} x2={ax} y1={top} y2={bottom} stroke="#a4acb8" opacity=".5" strokeDasharray="3 4"/>
  <polyline points={line(historicalLine)} fill="none" stroke={color} strokeWidth={compact?2:2.6} strokeLinejoin="round"/>
  {historical.map(p=><circle key={p.scanId} cx={x(p.date)} cy={y(p.actual)} r={compact?2.4:4} fill={color}><title>{new Date(p.date).toISOString()} · observed {fmt(p.actual,unit)}</title></circle>)}
  <polyline points={line(forecast.map(p=>({date:p.date,v:p.q50})))} fill="none" stroke={color} strokeWidth={compact?1.8:2.5} strokeDasharray="5 4" strokeLinecap="round"/>
  {forecast.slice(1).map(p=><g key={p.horizonDays}><circle cx={x(p.date)} cy={y(p.q50)} r={compact?2.5:4} fill="#15171b" stroke={color} strokeWidth="1.5"><title>{p.horizonDays}d · {fmt(p.q50,unit)} · {labels[p.rangeKind]}{p.q10!==null&&p.q90!==null?' · '+fmt(p.q10,unit)+'–'+fmt(p.q90,unit):p.scenarioLower!==null&&p.scenarioUpper!==null?' · '+fmt(p.scenarioLower,unit)+'–'+fmt(p.scenarioUpper,unit):''}</title></circle><text x={x(p.date)} y={H-(compact?3:17)} textAnchor="middle" className="tf-axis">{p.horizonDays}d</text></g>)}
  {!compact&&<><text x={left} y={H-3} className="tf-axis">{historical[0].date.slice(0,10)}</text><text x={ax} y={top+11} className="tf-axis" textAnchor={ax>right-100?'end':'start'}>Scan origin</text></>}
 </svg>
 {!compact&&<div className="tf-fan-notes"><div className="tf-trend-legend"><span>Solid: observed</span><span>Dashed: model outlook</span><span>Dotted: persistence</span>{activeKinds.map(k=><span key={k}>{labels[k]}</span>)}</div>{activeKinds.includes('scenario')&&<p className="tf-muted">{meta.scenarioDefinition}</p>}{activeKinds.some(k=>k.startsWith('pooled'))&&<p className="tf-muted">Shaded pooled ranges are symmetric residual bands (outer 80%, inner 50% targets), not guaranteed coverage. Each horizon uses separate, same-workspace comparable business outcomes.</p>}</div>}
 </div>;
}
