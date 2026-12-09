// Damped, time-aware projection with explicit persistence benchmark. Fixed model parameters;
// no optimization on the evaluation series. All rates use percentage points (0–100).
export const TEMPORAL_MODEL='temporal-damped-v1';
export const DAY=86400000;
export const HORIZONS=[7,14,30] as const;
export type Horizon=typeof HORIZONS[number];
export type SeriesHorizon=Horizon|21;
export type Observation={time:number;value:number;scanId:string};
export type Bounds={min:number;max:number};
export type Maturity='Initial Forecast'|'Building Confidence'|'Established History'|'Performance Validated';
const round=(x:number)=>Math.round(x*100)/100;
const clamp=(x:number,b:Bounds)=>Math.max(b.min,Math.min(b.max,x));
function clean(series:Observation[],asOf:number){
  return [...new Map(series.filter(p=>Number.isFinite(p.time)&&Number.isFinite(p.value)&&p.time<=asOf).sort((a,b)=>a.time-b.time||a.scanId.localeCompare(b.scanId)).map(p=>[p.time,p])).values()];
}
export function predictTemporal(series:Observation[],asOf:number,horizon:SeriesHorizon,bounds:Bounds){
  const data=clean(series,asOf);if(!data.length)return null;
  const last=data[data.length-1],span=(last.time-data[0].time)/DAY;
  const trendSupported=data.length>=3&&span>=1;
  let slope=0;
  if(trendSupported){
    const p=data.map(d=>({x:(d.time-last.time)/DAY,y:d.value,w:Math.exp((d.time-last.time)/(30*DAY))}));
    const sw=p.reduce((s,v)=>s+v.w,0),mx=p.reduce((s,v)=>s+v.w*v.x,0)/sw,my=p.reduce((s,v)=>s+v.w*v.y,0)/sw;
    const xx=p.reduce((s,v)=>s+v.w*(v.x-mx)**2,0),xy=p.reduce((s,v)=>s+v.w*(v.x-mx)*(v.y-my),0);
    slope=xx>0?xy/(xx+4)*(data.length/(data.length+4))*(span/(span+7)):0;
  }
  const lead=horizon+Math.max(0,(asOf-last.time)/DAY);
  const forecast=round(clamp(last.value+slope*14*(1-Math.exp(-lead/14)),bounds));
  return {forecast,baseline:round(last.value),trendContribution:round(forecast-last.value),slopePerDay:round(slope),method:trendSupported?'damped_trend' as const:'persistence' as const,sampleScans:data.length,spanDays:round(span),lastObservedAt:last.time};
}
export type Backtest={origin:number;target:number;outcome:number;forecast:number;baseline:number;actual:number;error:number;baselineError:number;lower:number|null;upper:number|null;covered:boolean|null};
const mean=(a:number[])=>a.length?round(a.reduce((s,v)=>s+v,0)/a.length):null;
function radius(errors:number[]){if(errors.length<20)return null;const a=[...errors].sort((x,y)=>x-y);return a[Math.min(a.length-1,Math.ceil((a.length+1)*.8)-1)];}
export function evaluateTemporal(series:Observation[],asOf:number,horizon:SeriesHorizon,bounds:Bounds,includeHistory=false){
  const data=clean(series,asOf),prediction=predictTemporal(data,asOf,horizon,bounds);
  const pairs:Backtest[]=[];let lastOutcome=-Infinity;
  const tolerance=Math.min(3,Math.ceil(horizon*.1))*DAY;
  // Use first observation at/after target date, within fixed tolerance. Non-overlapping
  // forecast windows avoid counting one outcome repeatedly. Each replay uses prior data only.
  for(let i=0;i<data.length;i++){
    const origin=data[i].time;if(origin<lastOutcome)continue;
    const target=origin+horizon*DAY;
    const later=data.find((p,j)=>j>i&&p.time>=target&&p.time<=target+tolerance);if(!later)continue;
    const fit=predictTemporal(data.slice(0,i+1),origin,horizon,bounds);if(!fit)continue;
    const r=radius(pairs.map(p=>p.error)),lower=r===null?null:round(clamp(fit.forecast-r,bounds)),upper=r===null?null:round(clamp(fit.forecast+r,bounds));
    pairs.push({origin,target,outcome:later.time,forecast:fit.forecast,baseline:fit.baseline,actual:later.value,error:Math.abs(later.value-fit.forecast),baselineError:Math.abs(later.value-fit.baseline),lower,upper,covered:lower===null||upper===null?null:later.value>=lower&&later.value<=upper});
    lastOutcome=later.time;
  }
  const holdout=pairs.filter(p=>p.covered!==null),coverage=holdout.length?round(100*holdout.filter(p=>p.covered).length/holdout.length):null;
  const mae=mean(pairs.map(p=>p.error)),baselineMae=mean(pairs.map(p=>p.baselineError)),holdoutMae=mean(holdout.map(p=>p.error)),holdoutBaselineMae=mean(holdout.map(p=>p.baselineError));
  const calibrated=holdout.length>=10&&coverage!==null&&coverage>=80;
  const validated=calibrated&&holdoutMae!==null&&holdoutBaselineMae!==null&&holdoutMae<=holdoutBaselineMae;
  const r=calibrated?radius(pairs.map(p=>p.error)):null;
  const maturity:Maturity=validated?'Performance Validated':prediction&&prediction.sampleScans>=5&&prediction.spanDays>=horizon?'Established History':prediction&&prediction.sampleScans>1?'Building Confidence':'Initial Forecast';
  return {...(prediction??{forecast:null,baseline:null,trendContribution:null,slopePerDay:null,method:'no_observation' as const,sampleScans:0,spanDays:0,lastObservedAt:null}),
    observed:data.length&&data[data.length-1].time===asOf?round(data[data.length-1].value):null,
    lower:r===null||!prediction?null:round(clamp(prediction.forecast-r,bounds)),upper:r===null||!prediction?null:round(clamp(prediction.forecast+r,bounds)),maturity,
    validation:{matched:pairs.length,holdout:holdout.length,mae,baselineMae,holdoutMae,holdoutBaselineMae,coverage,nominalCoverage:80,calibrated,validated,toleranceDays:tolerance/DAY},
    ...(includeHistory?{history:data,backtests:pairs.slice(-30)}:{})
  };
}
export type TemporalMetric=ReturnType<typeof evaluateTemporal>;
