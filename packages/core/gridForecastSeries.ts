import {DAY,TEMPORAL_MODEL,predictTemporal,evaluateTemporal,type Observation,type Bounds,type SeriesHorizon} from './temporalForecast';
export const SERIES_HORIZONS=[7,14,21,30] as const;
export const SERIES_METRICS=['top3_share','aio_visibility','avg_rank'] as const;
export type ForecastSeriesMetric=typeof SERIES_METRICS[number];
export const metricKey:Record<ForecastSeriesMetric,string>={top3_share:'localTop3',aio_visibility:'ai_overall',avg_rank:'localRank'};
export const metricBounds=(m:ForecastSeriesMetric):Bounds=>m==='avg_rank'?{min:1,max:20}:{min:0,max:100};
export type PeerError={identities:string[];origin:number;outcome:number;error:number;baselineError:number;method:'persistence'|'damped_trend'};
type Calibration={kind:'pooled_provisional'|'pooled_calibrated'|'scenario';trainingCount:number;holdoutCount:number;outerCoverage:number|null;innerCoverage:number|null;mae:number|null;baselineMae:number|null;outer:number|null;inner:number|null};
const round=(x:number)=>Math.round(x*100)/100;
const clamp=(v:number,b:Bounds)=>round(Math.max(b.min,Math.min(b.max,v)));
const mean=(v:number[])=>v.length?round(v.reduce((a,b)=>a+b,0)/v.length):null;
const radius=(a:number[],p:number)=>{const s=[...a].sort((x,y)=>x-y);return s[Math.min(s.length-1,Math.ceil((s.length+1)*p)-1)];};
// Symmetric empirical error ranges around the existing point estimate; no pooled ranking
// levels or bias correction. q50 is the modeled center, not a validated median.
export function calibratePool(errors:PeerError[],asOf:number,method:PeerError['method']):Calibration{
 const empty:Calibration={kind:'scenario',trainingCount:0,holdoutCount:0,outerCoverage:null,innerCoverage:null,mae:null,baselineMae:null,outer:null,inner:null};
 const seen=new Set<string>(),unique:PeerError[]=[];
 for(const e of [...errors].sort((a,b)=>a.outcome-b.outcome||a.origin-b.origin||a.identities.join('|').localeCompare(b.identities.join('|')))){
  if(e.method!==method||!e.identities.length||e.identities.some(k=>seen.has(k))||e.origin>=e.outcome||e.outcome>asOf||![e.origin,e.outcome,e.error,e.baselineError].every(Number.isFinite)||e.error<0||e.baselineError<0)continue;
  e.identities.forEach(k=>seen.add(k));unique.push(e);
 }
 // Fixed chronological split: holdout forecast origins cannot precede training outcomes.
 if(unique.length<12)return empty;
 const training=unique.slice(0,12),cutoff=training[11].outcome,holdout=unique.slice(12).filter(e=>e.origin>=cutoff);
 const inner=radius(training.map(e=>e.error),.5),outer=radius(training.map(e=>e.error),.8);
 const outerCoverage=mean(holdout.map(e=>100*Number(e.error<=outer))),innerCoverage=mean(holdout.map(e=>100*Number(e.error<=inner)));
 const mae=mean(holdout.map(e=>e.error)),baselineMae=mean(holdout.map(e=>e.baselineError));
 const passed=holdout.length>=6&&outerCoverage!==null&&outerCoverage>=80&&innerCoverage!==null&&innerCoverage>=50&&mae!==null&&baselineMae!==null&&mae<=baselineMae;
 return {kind:passed?'pooled_calibrated':'pooled_provisional',trainingCount:training.length,holdoutCount:holdout.length,outerCoverage,innerCoverage,mae,baselineMae,outer,inner};
}
export type HistoricalSeriesPoint={date:string;scanId:string;actual:number;baselinePersistence:number|null;fittedQ50:number|null;fittedQ10:number|null;fittedQ90:number|null;isOutlier:boolean|null;fittedOriginDate:string|null};
export type ForwardForecastPoint={date:string;horizonDays:number;q10:number|null;q25:number|null;q50:number;q75:number|null;q90:number|null;persistenceBaseline:number;scenarioLower:number|null;scenarioUpper:number|null;rangeKind:'anchor'|'scenario'|'pooled_provisional'|'pooled_calibrated'|'campaign_calibrated';calibration:Omit<Calibration,'outer'|'inner'|'kind'>|null};
type Meta={campaignId:string;scanId:string;keyword:string;targetBusiness:string;metric:ForecastSeriesMetric;gridSize:number};
export type GridForecastSeriesResponse={meta:Meta&{unit:'percent'|'rank';anchorDate:string;comparableScans:number;modelVersion:string;calibrationStatus:'cold_start'|'directional'|'pooled_provisional'|'pooled_calibrated'|'campaign_calibrated';historyMode:'retrospective_reconstruction';pointEstimate:'damped_temporal_center';scenarioDefinition:string};historical:HistoricalSeriesPoint[];forecast:ForwardForecastPoint[]};
export function buildGridForecastSeries(meta:Meta,observations:Observation[],asOf:number,pools:Partial<Record<SeriesHorizon,PeerError[]>>={}):GridForecastSeriesResponse|null{
 const bounds=metricBounds(meta.metric),history=[...new Map(observations.filter(p=>Number.isFinite(p.time)&&Number.isFinite(p.value)&&p.time<=asOf&&p.value>=bounds.min&&p.value<=bounds.max).sort((a,b)=>a.time-b.time||a.scanId.localeCompare(b.scanId)).map(p=>[p.time,p])).values()];
 const anchor=history[history.length-1];if(!anchor||anchor.time!==asOf||anchor.scanId!==meta.scanId)return null;
 const iso=(t:number)=>new Date(t).toISOString(),actual=round(anchor.value);
 const matched=new Map((evaluateTemporal(history,asOf,7,bounds,true).backtests??[]).map(p=>[p.outcome,p]));
 const historical=history.map((p,i)=>{const b=matched.get(p.time);return {date:iso(p.time),scanId:p.scanId,actual:round(p.value),baselinePersistence:b?.baseline??(i?round(history[i-1].value):null),fittedQ50:b?.forecast??null,fittedQ10:b?.lower??null,fittedQ90:b?.upper??null,isOutlier:b?.covered==null?null:!b.covered,fittedOriginDate:b?iso(b.origin):null};});
 const forecast:ForwardForecastPoint[]=[{date:iso(asOf),horizonDays:0,q10:actual,q25:actual,q50:actual,q75:actual,q90:actual,persistenceBaseline:actual,scenarioLower:actual,scenarioUpper:actual,rangeKind:'anchor',calibration:null}];
 for(const h of SERIES_HORIZONS){
  const p=predictTemporal(history,asOf,h,bounds)!,own=evaluateTemporal(history,asOf,h,bounds);
  const cal=calibratePool(pools[h]??[],asOf,p.method),{kind,outer,inner,...aggregate}=cal;
  const width=(meta.metric==='avg_rank'?1:100/Math.max(1,meta.gridSize))*h/7;
  const campaign=own.validation.calibrated&&own.lower!==null&&own.upper!==null;
  const rangeKind=campaign?'campaign_calibrated':kind;
  forecast.push({date:iso(asOf+h*DAY),horizonDays:h,q10:campaign?own.lower:outer===null?null:clamp(p.forecast-outer,bounds),q25:!campaign&&inner!==null?clamp(p.forecast-inner,bounds):null,q50:p.forecast,q75:!campaign&&inner!==null?clamp(p.forecast+inner,bounds):null,q90:campaign?own.upper:outer===null?null:clamp(p.forecast+outer,bounds),persistenceBaseline:actual,scenarioLower:rangeKind==='scenario'?clamp(p.forecast-width,bounds):null,scenarioUpper:rangeKind==='scenario'?clamp(p.forecast+width,bounds):null,rangeKind,calibration:campaign?{trainingCount:Math.max(0,own.validation.matched-own.validation.holdout),holdoutCount:own.validation.holdout,outerCoverage:own.validation.coverage,innerCoverage:null,mae:own.validation.holdoutMae,baselineMae:own.validation.holdoutBaselineMae}:outer===null?null:aggregate});
 }
 const f=forecast.slice(1),calibrationStatus=f.every(p=>p.rangeKind==='campaign_calibrated')?'campaign_calibrated':f.every(p=>p.rangeKind==='pooled_calibrated')?'pooled_calibrated':f.some(p=>p.rangeKind==='pooled_provisional'||p.rangeKind==='pooled_calibrated'||p.rangeKind==='campaign_calibrated')?'pooled_provisional':history.length===1?'cold_start':'directional';
 return {meta:{...meta,unit:meta.metric==='avg_rank'?'rank':'percent',anchorDate:iso(asOf),comparableScans:history.length,modelVersion:TEMPORAL_MODEL+'+series-v1',calibrationStatus,historyMode:'retrospective_reconstruction',pointEstimate:'damped_temporal_center',scenarioDefinition:meta.metric==='avg_rank'?'Sensitivity: ±1 rank position per 7 days (not a prediction interval).':'Sensitivity: ±one nominal grid-point equivalent per 7 days (not a prediction interval).'},historical,forecast};
}
