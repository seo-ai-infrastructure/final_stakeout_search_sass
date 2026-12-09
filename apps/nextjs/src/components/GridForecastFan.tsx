'use client';
import {useId} from 'react';
import type {GridForecastSeriesResponse,ForwardForecastPoint} from '@stakeout/core/gridForecastSeries';
import {monotonePath,forecastPlotLayout} from './forecastChartGeometry';
const labels={scenario:'Sensitivity scenario (not a prediction interval)',pooled_provisional:'Provisional pooled error range',pooled_calibrated:'Pooled empirical error range',campaign_calibrated:'Empirical error range',anchor:'Observed anchor'} as const;
const fmt=(v:number,s:string)=>v.toFixed(1)+s;
export type ForecastHistoricalBand={id:string;startDate:string;endDate:string;label:string;color:string};
export function GridForecastRangeNotes({series}:{series:GridForecastSeriesResponse}){
 const hasScenario=series.forecast.some(p=>p.rangeKind==='scenario'),hasPooled=series.forecast.some(p=>p.rangeKind.startsWith('pooled'));
 return <>{hasScenario&&<p className="tf-muted">{series.meta.scenarioDefinition}</p>}{hasPooled&&<p className="tf-muted">Shaded pooled ranges are symmetric residual bands (outer 80%, inner 50% targets), not guaranteed coverage. Each horizon uses separate, same-workspace comparable business outcomes.</p>}</>;
}
export function GridForecastFan({series,color,compact=false,activeHorizon=30,showDetails=true,historicalBands=[],selectedBandId=null,onSelectHistoricalBand,cursorDate=null,cursorLabel='Selected historical observation'}:{series:GridForecastSeriesResponse;color:string;compact?:boolean;activeHorizon?:number;showDetails?:boolean;historicalBands?:ForecastHistoricalBand[];selectedBandId?:string|null;onSelectHistoricalBand?:(id:string)=>void;cursorDate?:string|null;cursorLabel?:string}){
 const {meta,historical,forecast}=series,rank=meta.unit==='rank',unit=rank?'':'%';
 const clipId=useId(),historyClipId=useId(),futureClipId=useId();
 const min=rank?1:0,max=rank?20:100,start=Date.parse(historical[0].date),end=Date.parse(forecast[forecast.length-1].date),anchor=forecast[0];
 const layout=forecastPlotLayout(start,Date.parse(anchor.date),end,compact),{width:W,height:H,left,right,top,bottom}=layout,x=(d:string)=>layout.x(Date.parse(d)),ax=layout.origin,y=(v:number)=>top+(rank?(v-min)/(max-min):(max-v)/(max-min))*(bottom-top);
 const cursor=cursorDate===null?null:Date.parse(cursorDate),showCursor=cursor!==null&&Number.isFinite(cursor)&&cursor>=start&&cursor<=Date.parse(anchor.date);
 const selected=forecast.find(p=>p.horizonDays===activeHorizon)??forecast[forecast.length-1],activeX=x(selected.date);
 const line=(p:{date:string;v:number}[])=>p.map(p=>x(p.date)+','+y(p.v)).join(' ');
 // Draw each contiguous band separately, never connect unavailable or differently sourced intervals.
 const band=(kind:ForwardForecastPoint['rangeKind'],low:'q10'|'q25'|'scenarioLower',high:'q90'|'q75'|'scenarioUpper',opacity:number)=>{
  const groups:ForwardForecastPoint[][]=[];let group:ForwardForecastPoint[]=[];
  forecast.slice(1).forEach((p,i)=>{if(p.rangeKind===kind&&p[low]!==null&&p[high]!==null){if(!group.length&&i===0)group.push(anchor);group.push(p);}else if(group.length){groups.push(group);group=[];}});if(group.length)groups.push(group);
  return groups.filter(g=>g.length>1).map((g,i)=><polygon key={kind+low+i} points={line(g.map(p=>({date:p.date,v:p[high]!})))+' '+line([...g].reverse().map(p=>({date:p.date,v:p[low]!})))} fill={kind==='scenario'?'#9ca3af':color} opacity={opacity} stroke={kind==='scenario'?'#9ca3af':undefined} strokeDasharray={kind==='scenario'?'3 3':undefined}/>);
 };
 const kinds=['scenario','pooled_provisional','pooled_calibrated','campaign_calibrated'] as const;
 const activeKinds=kinds.filter(k=>forecast.some(p=>p.rangeKind===k));
 const historicalLine=historical.map(p=>({x:x(p.date),y:y(p.actual)}));
 const activeForecast=forecast.filter(p=>p.horizonDays<=selected.horizonDays);
 const futureLine=forecast.map(p=>({date:p.date,v:p.q50}));
 const historyTicks=layout.historical?[0,.5,1].map(f=>({date:new Date(start+(Date.parse(anchor.date)-start)*f).toISOString(),fraction:f})):[];
 const shortDate=(d:string)=>new Date(d).toLocaleDateString('en-US',{month:'short',day:'numeric',timeZone:'UTC'});
 return <div className={compact?'tf-fan-compact':'tf-fan'}>
 <svg className={compact?'tf-compact-svg':'tf-svg tf-fan-svg'} viewBox={'0 0 '+W+' '+H} role={onSelectHistoricalBand?'group':'img'} aria-label="Observed snapshots and forward forecast, separate horizontal time scales">
  <defs><clipPath id={clipId}><rect x={ax} y={top} width={Math.max(0,activeX-ax)} height={bottom-top}/></clipPath><clipPath id={historyClipId}><rect x={left} y={top} width={Math.max(0,ax-left)} height={bottom-top}/></clipPath><clipPath id={futureClipId}><rect x={ax} y={top} width={Math.max(0,right-ax)} height={bottom-top}/></clipPath></defs>
  <g clipPath={'url(#'+historyClipId+')'}>{historicalBands.map(b=>{const from=Date.parse(b.startDate),to=Date.parse(b.endDate);if(!Number.isFinite(from)||!Number.isFinite(to)||to<=from||from>=Date.parse(anchor.date)||to<=start)return null;return <g key={b.id} className="ct-regime-band" role={onSelectHistoricalBand?'button':undefined} tabIndex={onSelectHistoricalBand?0:undefined} aria-label={b.label} aria-pressed={onSelectHistoricalBand?selectedBandId===b.id:undefined} onClick={()=>onSelectHistoricalBand?.(b.id)} onKeyDown={e=>{if(onSelectHistoricalBand&&(e.key==='Enter'||e.key===' ')){e.preventDefault();onSelectHistoricalBand(b.id);}}}><title>{b.label}</title><rect x={layout.x(Math.max(start,from))} y={top} width={Math.max(0,layout.x(Math.min(Date.parse(anchor.date),to))-layout.x(Math.max(start,from)))} height={bottom-top} fill={b.color} opacity={selectedBandId===b.id?.12:.08} stroke={selectedBandId===b.id?b.color:'none'} strokeWidth="1"/><rect className="ct-regime-focus" x={layout.x(Math.max(start,from))} y={top+1} width={Math.max(0,layout.x(Math.min(Date.parse(anchor.date),to))-layout.x(Math.max(start,from)))} height={bottom-top-2} fill="none" stroke={b.color} opacity="0"/></g>;})}</g>
  <rect x={ax} y={top} width={Math.max(0,right-ax)} height={bottom-top} fill={color} opacity=".035"/>
  {(rank?[1,5,10,15,20]:[0,25,50,75,100]).map(v=><g key={v}><line x1={left} x2={right} y1={y(v)} y2={y(v)} className="tf-gridline"/>{!compact&&<text x={left-6} y={y(v)+3} textAnchor="end" className="tf-axis">{v}{unit}</text>}</g>)}
  <g clipPath={'url(#'+futureClipId+')'}>{band('scenario','scenarioLower','scenarioUpper',.10)}
  {(['pooled_provisional','pooled_calibrated','campaign_calibrated'] as const).map(k=><g key={k}>{band(k,'q10','q90',.12)}{band(k,'q25','q75',.23)}</g>)}
  <g clipPath={'url(#'+clipId+')'}>{band('scenario','scenarioLower','scenarioUpper',.11)}{(['pooled_provisional','pooled_calibrated','campaign_calibrated'] as const).map(k=><g key={k}>{band(k,'q10','q90',.12)}{band(k,'q25','q75',.12)}</g>)}</g>
  {forecast.slice(1).map(p=>{const lo=p.q10??p.scenarioLower,hi=p.q90??p.scenarioUpper;return lo!==null&&hi!==null?<line key={'range'+p.horizonDays} x1={x(p.date)} x2={x(p.date)} y1={y(lo)} y2={y(hi)} stroke={p.rangeKind==='scenario'?'#9ca3af':color} strokeWidth="2" opacity=".4" strokeDasharray={p.rangeKind==='scenario'?'2 3':undefined}/>:null;})}</g>
  <line x1={ax} x2={right} y1={y(anchor.q50)} y2={y(anchor.q50)} stroke="#a4acb8" opacity=".55" strokeDasharray="2 4"/>
  <line x1={ax} x2={ax} y1={top} y2={bottom} stroke="#a4acb8" opacity=".5" strokeDasharray="3 4"/>
  <path d={monotonePath(historicalLine)} fill="none" stroke={color} strokeWidth={compact?2:2.6} strokeLinecap="round" strokeLinejoin="round"/>
  {historical.map(p=><circle key={p.scanId+":"+p.date} cx={x(p.date)} cy={y(p.actual)} r={p.date===anchor.date?(compact?3:4.5):(compact?2:3)} fill={color}><title>{new Date(p.date).toISOString()} · observed {fmt(p.actual,unit)}</title></circle>)}
  {showCursor&&<line className="ct-history-cursor" x1={layout.x(cursor!)} x2={layout.x(cursor!)} y1={top} y2={bottom} stroke="#e2e8f0" strokeDasharray="3 3" strokeWidth="1.2"><title>{cursorLabel}</title></line>}
  <polyline points={line(futureLine)} fill="none" stroke={color} opacity=".42" strokeWidth={compact?1.6:2} strokeDasharray="4 3" strokeLinecap="round"/>
  <polyline points={line(activeForecast.map(p=>({date:p.date,v:p.q50})))} fill="none" stroke={color} strokeWidth={compact?2:2.7} strokeDasharray="4 3" strokeLinecap="round"/>
  {forecast.slice(1).map(p=><g key={p.horizonDays}><circle cx={x(p.date)} cy={y(p.q50)} r={p.horizonDays===selected.horizonDays?(compact?3.4:4.8):(compact?2:3)} fill="#15171b" stroke={color} strokeWidth={p.horizonDays===selected.horizonDays?2:1.2} opacity={p.horizonDays<=selected.horizonDays?1:.55}><title>{p.horizonDays}d · {fmt(p.q50,unit)} · {labels[p.rangeKind]}{p.q10!==null&&p.q90!==null?' · '+fmt(p.q10,unit)+'–'+fmt(p.q90,unit):p.scenarioLower!==null&&p.scenarioUpper!==null?' · '+fmt(p.scenarioLower,unit)+'–'+fmt(p.scenarioUpper,unit):''}</title></circle>{(p.horizonDays===7||p.horizonDays===30||p.horizonDays===selected.horizonDays)&&<text x={x(p.date)} y={H-(compact?3:17)-(p.horizonDays===selected.horizonDays&&p.horizonDays!==7&&p.horizonDays!==30?12:0)} textAnchor={p.horizonDays===30?"end":"middle"} className="tf-axis" style={{fontSize:compact?9:10,fill:p.horizonDays===selected.horizonDays?color:undefined}}>{p.horizonDays}d</text>}</g>)}
  {!compact&&<>{historyTicks.filter(t=>t.fraction<1).map(t=><text key={t.fraction} x={x(t.date)} y={H-17} textAnchor={t.fraction===0?"start":"middle"} className="tf-axis">{shortDate(t.date)}</text>)}<text x={ax} y={top-9} textAnchor={layout.historical?"middle":"start"} className="tf-axis">Forecast origin</text><text x={ax-5} y={H-17} textAnchor="end" className="tf-axis">{layout.historical?shortDate(anchor.date):""}</text></>}
  {layout.historical&&<path d={"M"+(ax-3)+","+(bottom+1)+" l3,-5 M"+(ax+1)+","+(bottom+1)+" l3,-5"} stroke="#a4acb8" strokeWidth="1.2" fill="none"/>}
 </svg>
 {!compact&&<div className="tf-fan-notes"><div className="tf-trend-legend"><span>{showDetails?'Solid: observed snapshots (interpolated)':'Solid: actual'}</span><span>{showDetails?`Dashed: model outlook · ${selected.horizonDays}d highlighted`:'Dashed: modeled'}</span><span>Dotted: persistence</span>{activeKinds.map(k=><span key={k}>{labels[k]}</span>)}</div>{showDetails&&<GridForecastRangeNotes series={series}/>}</div>}
 </div>;
}
