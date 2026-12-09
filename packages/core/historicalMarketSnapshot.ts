/** A descriptive Monte Carlo mixture of historical daily rollups. Each eligible
 * date receives equal weight; no independent-pin assumption, future projection,
 * invented values, or assertion of confidence-interval coverage. */
export const HISTORICAL_DRAWS=2500;
export type DailyMeasurement={value:number|null;eligibleObservations:number;eligibleLocations:number};
export type HistoricalDistribution={p10:number|null;p50:number|null;p90:number|null;mean:number|null;days:number;pins:number;locations:number;draws:number};
export type HistoricalMetric={key:string;label:string;unit:'percent'|'rank';distribution:HistoricalDistribution;denominator:string;role?:boolean};
export type HistoricalRival={name:string;key:string;top3:HistoricalDistribution;border:HistoricalDistribution;aiNamed:HistoricalDistribution;alongside:HistoricalDistribution};
export type HistoricalSource={domain:string;distribution:HistoricalDistribution};
export type HistoricalMarketSnapshot={method:'equal_date_resampling';draws:number;scanCount:number;pinCount:number;days:number;from:string|null;to:string|null;metrics:HistoricalMetric[];rivals:HistoricalRival[];rivalCount:number;sources:HistoricalSource[];sourceCount:number;rolesAvailable:boolean;notes:string[]};
const round=(v:number)=>Math.round(v*100)/100;
function randomGenerator(seed:number){let a=seed>>>0;return()=>{a=(a+0x6D2B79F5)>>>0;let t=a;t=Math.imul(t^(t>>>15),t|1);t^=t+Math.imul(t^(t>>>7),t|61);return ((t^(t>>>14))>>>0)/4294967296;};}
export function resampleHistorical(input:DailyMeasurement[]):HistoricalDistribution{
 const values=input.filter((v):v is DailyMeasurement&{value:number}=>v.value!==null&&Number.isFinite(v.value)&&v.eligibleObservations>0);
 const days=values.length,pins=values.reduce((a,b)=>a+b.eligibleObservations,0),locations=values.reduce((a,b)=>a+b.eligibleLocations,0);
 if(!days)return {p10:null,p50:null,p90:null,mean:null,days,pins,locations,draws:0};
 // Fixed seed yields reproducible results for unchanged receipts. Sampling one
 // complete measured date per draw describes variability, not uncertainty of a mean.
 const rng=randomGenerator(0x5a17c0de),samples=Array.from({length:HISTORICAL_DRAWS},()=>values[Math.floor(rng()*days)].value).sort((a,b)=>a-b);
 const q=(p:number)=>round(samples[Math.floor((samples.length-1)*p)]);
 return {p10:days>1?q(.1):null,p50:q(.5),p90:days>1?q(.9):null,mean:round(values.reduce((s,v)=>s+v.value,0)/days),days,pins,locations,draws:HISTORICAL_DRAWS};
}
