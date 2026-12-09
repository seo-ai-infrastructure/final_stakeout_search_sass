'use client';
import type {TemporalMetric} from '@stakeout/core/temporalForecast';
const groups=[
 {title:'Local Pack & SERP Position',columns:3,items:[['localTop3','Local Top-3 visibility','Local'],['localRank','Rank when found','Conditional'],['oneBox','OneBox occurrence','Local']]},
 {title:'AI Overview Presence & Visibility',columns:4,items:[['ai_trigger','AIO triggered','All pins'],['ai_overall','Overall AI visibility','Known pins'],['ai_visible','Business visible','Readable AIO'],['ai_included','Featured or named','Parsed AIO']]},
 {title:'AI Citations & Card Placement',columns:3,items:[['ai_named','Business named','Parsed AIO'],['ai_listing','Listing cited','Parsed AIO'],['ai_website','Website cited','Verified'],['ai_cited','Verified citation','Parsed AIO'],['ai_featured','Business featured','Parsed AIO'],['ai_cardPosition','Card position','When featured']]}
] as const;
const fmt=(v:number|null|undefined,rank:boolean)=>v==null?'—':rank?v.toFixed(1):v.toFixed(1)+'%';
export function InferenceMetricGroups({metrics}:{metrics:Record<string,TemporalMetric>}){
 return <div className="tf-metric-groups">{groups.map(g=>{
   // Absent metrics may be withheld by entitlement or inapplicable to this surface; never reconstruct them.
   const items=g.items.filter(([key])=>Object.prototype.hasOwnProperty.call(metrics,key));
   if(!items.length)return null;
   const columns=items.length===g.items.length?g.columns:Math.min(items.length,4);
   return <section key={g.title} className="tf-metric-group"><div className="tf-group-heading"><h4>{g.title}</h4><span>{items.length} signals</span></div><div className="tf-group-grid" style={{'--tf-cols':columns} as React.CSSProperties}>{items.map(([key,label,badge])=>{
     const m=metrics[key],rank=key==='localRank'||key==='ai_cardPosition',inactive=m.sampleScans===0||m.forecast==null;
     return <div key={key} className={'tf-signal '+(inactive?'tf-signal-muted':'')}><div className="tf-signal-label"><span>{label}</span><span className="tf-signal-tag">{badge}</span></div><strong style={!inactive&&(key==='localTop3'||key==='ai_overall'||key==='ai_trigger')?{color:key==='localTop3'?'#f87171':'#c084fc'}:undefined}>{fmt(m.forecast,rank)}</strong><div className="tf-signal-foot"><span>Observed {fmt(m.observed,rank)}</span><span>{m.sampleScans} {m.sampleScans===1?'scan':'scans'}</span></div></div>;
   })}</div></section>;
 })}</div>;
}
