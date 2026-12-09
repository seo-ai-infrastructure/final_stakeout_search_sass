import type {ForecastSeriesMetric} from './gridForecastSeries';
export type MarketReplayFold={
 origin:number;outcome:number;prediction:number;actual:number;baseline:number;error:number;baselineError:number;
 inner:number|null;outer:number|null;method:'persistence'|'within_cell_trend';sameFootprint:boolean;
 trainingFrom:number;trainingDates:number;trainingScans:number;matchedCells:number;originCells:number;outcomeCells:number;target:number;
};
export type MarketValidationFold=MarketReplayFold&{residual:number;baselineResidual:number;cumulativeResidual:number;cumulativeBaselineResidual:number;lower:number|null;upper:number|null;innerLower:number|null;innerUpper:number|null;covered:boolean|null};
export type MarketValidation={metric:ForecastSeriesMetric;horizon:number;eligibleDates:number;firstDate:number|null;lastDate:number|null;folds:MarketValidationFold[];matched:number;identicalFootprint:number;intervalTests:number;outerCoverage:number|null;innerCoverage:number|null;mae:number|null;baselineMae:number|null;bias:number|null;cumulativeError:number|null;baselineCumulativeError:number|null;winRate:number|null};
const round=(v:number)=>Math.round(v*100)/100;
const mean=(a:number[])=>a.length?round(a.reduce((s,v)=>s+v,0)/a.length):null;
export function describeMarketValidation(metric:ForecastSeriesMetric,horizon:number,dates:number[],tests:MarketReplayFold[]):MarketValidation{
 const min=metric==='avg_rank'?1:0,max=metric==='avg_rank'?20:100,clamp=(v:number)=>round(Math.max(min,Math.min(max,v)));
 let cumulative=0,cumulativeBaseline=0;
 const folds=tests.map(t=>{
  // The comparison support is known retrospectively; only identical-footprint
  // outcomes are eligible for the empirical interval diagnostics.
  const outer=t.sameFootprint?t.outer:null,inner=t.sameFootprint?t.inner:null;
  const residual=t.actual-t.prediction,baselineResidual=t.actual-t.baseline;
  cumulative+=residual;cumulativeBaseline+=baselineResidual;
  return {...t,residual:round(residual),baselineResidual:round(baselineResidual),cumulativeResidual:round(cumulative),cumulativeBaselineResidual:round(cumulativeBaseline),
   lower:outer===null?null:clamp(t.prediction-outer),upper:outer===null?null:clamp(t.prediction+outer),
   innerLower:inner===null?null:clamp(t.prediction-inner),innerUpper:inner===null?null:clamp(t.prediction+inner),
   covered:outer===null?null:t.error<=outer};
 });
 const eligible=folds.filter(t=>t.covered!==null),inner=folds.filter(t=>t.sameFootprint&&t.inner!==null);
 return {metric,horizon,eligibleDates:dates.length,firstDate:dates[0]??null,lastDate:dates.at(-1)??null,folds,matched:folds.length,
  identicalFootprint:folds.filter(t=>t.sameFootprint).length,intervalTests:eligible.length,outerCoverage:mean(eligible.map(t=>100*Number(t.covered))),innerCoverage:mean(inner.map(t=>100*Number(t.error<=t.inner!))),
  mae:mean(folds.map(t=>t.error)),baselineMae:mean(folds.map(t=>t.baselineError)),bias:mean(folds.map(t=>t.actual-t.prediction)),cumulativeError:folds.length?round(cumulative):null,baselineCumulativeError:folds.length?round(cumulativeBaseline):null,winRate:mean(folds.map(t=>100*Number(t.error<t.baselineError)))};
}
