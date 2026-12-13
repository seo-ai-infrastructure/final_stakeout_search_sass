import {pointShares,type BuyingPowerPin} from '../buyingPower';
import { organicTarget, storedOrganic } from '@stakeout/core/organicResults';
import type { mapPrivateChromeReport } from './mapChromeReport';

type Mapped = ReturnType<typeof mapPrivateChromeReport>;
type Detail = { rowIdx: number; colIdx: number; insights: unknown; census?: unknown };
const obj = (x: unknown) => x && typeof x === 'object' && !Array.isArray(x) ? x as Record<string, unknown> : {};
const text = (x: unknown) => typeof x === 'string' ? x.trim().slice(0,200) : '';

/** Project only the observed public-facing fields. Never send storage keys or raw detail rows. */
export function studioModel(report: Mapped, details: Detail[]) {
  const {scan,metrics:m} = report.data;
  const raw = new Map(details.map(r => [`R${r.rowIdx+1}C${r.colIdx+1}`,obj(r.insights)]));
  const rawCensus = new Map(details.map(r=>[`R${r.rowIdx+1}C${r.colIdx+1}`,r.census]));
  const shares=pointShares(report.data.pins.map(p=>({
    id:p.id,status:p.status,rankFound:p.rank,census:rawCensus.get(p.id) as BuyingPowerPin['census'],
  })));
  const evidence = new Map(report.evidence.pins.map(e=>[e.id,e]));
  const pins = report.data.pins.filter(p=>p.completed).map(p=>{
    const row = raw.get(p.id) ?? {}, e = evidence.get(p.id)!;
    const organic = storedOrganic(row.organic);
    const web = organic?.state === 'captured' ? organicTarget(organic,scan.website) : null;
    const ads = Array.isArray(row.ads) ? row.ads.flatMap(a=>{
      const ad=obj(a), name=text(ad.name), where=text(ad.where);
      return name && ['local_services','results','finder'].includes(where) ? [{name,where}] : [];
    }) : null;
    const above = typeof row.adsAboveYou==='number' && Number.isSafeInteger(row.adsAboveYou) && row.adsAboveYou>=0 ? row.adsAboveYou : null;
    const video=e.authenticatedVideoUrl;
    return {
      id:p.id, power:shares.get(p.id)??null, row:p.row, col:p.col, lat:p.lat, lng:p.lng, x:p.xNormalized, y:p.yNormalized,
      started:e.captureStartedAt, local:p.localState, rank:p.rank, top:p.localMeasured?p.top3:null,
      shown:p.aiPresenceMeasured?p.aiAnswer:null, included:p.aiCitationMeasured?p.citedInAi:null,
      card:e.businessCard?.position??null, quote:e.targetQuote?.text??null, answer:e.aiOverviewText?.slice(0,5000)??null,
      names:e.aiBusinesses.map(b=>b.name), rivals:e.localTop3.map(b=>b.name), panel:e.singleBusinessPanel?.name??null,
      site:e.parsedAi.presence.websiteCited, ads, above, web:web?.position??null,
      webKnown:!!web?.domain, websites:organic?.results.slice(0,20).map(r=>r.domain)??[],
      video:video && /^\/api\/proof\/[a-zA-Z0-9_-]+\?kind=video$/.test(video)?video:null,
    };
  });
  const n=pins.length, a=m.aiOverviewPresence, c=m.businessCitationGivenAio;
  const aiMode=!scan.aiTrackingEnabled?'disabled':!a.denominator?'unknown':!a.count?'none':a.count<=2?'sparse':'present';
  const ai=a.count>0, local=pins.some(p=>p.top!==null && p.local!=='none');
  const ads=pins.filter(p=>p.ads!==null), paid=ads.filter(p=>p.ads?.length);
  const websites=pins.filter(p=>p.webKnown);
  const panels=pins.filter(p=>p.local.endsWith('onebox'));
  const wins=pins.filter(p=>p.local==='own_onebox');
  const status = aiMode==='disabled'?'AI tracking was off for this scan.':aiMode==='unknown'?'No measured AI results are available.':
    aiMode==='none'?`No AI Overview appeared at the ${a.denominator} measured ${a.denominator===1?'location':'locations'}.`:
    `Google showed an AI Overview at ${a.count} of ${a.denominator} measured locations. `+
    (c.denominator?`${scan.business} appeared in ${c.count} of ${c.denominator} readable ${c.denominator===1?'answer':'answers'}.`:'Business inclusion could not be verified.')+
    (a.count>c.denominator?` ${a.count-c.denominator} unread.`:'')+
    (aiMode==='sparse'?' This small sample describes only those locations.':'');
  const cards:{id:string;label:string;count:number;denominator:number;hint:string}[]=[];
  function add(id:string,label:string,x:{count:number;denominator:number},hint:string){
    if(x.denominator) cards.push({id,label,count:x.count,denominator:x.denominator,hint});
  }
  if(local && pins.some(p=>['outside','ranked'].includes(p.local))) add('top','Local top 3',m.localTop3,'Includes an owned single-business panel at position one.');
  if(ai){
    add('shown','AI appearance',a,'Google showed an AI Overview at these locations.');
    add('included','Inclusion when shown',c,'Only readable AI Overviews count in this denominator.');
    add('coverage','AI market visibility',m.businessAiCoverage,'All locations with a known AI outcome count, including those with no Overview.');
    if(local) add('reach','Combined reach',m.eitherSurface,'Local top three or AI inclusion, counted once at locations with both outcomes measured.');
  }
  if(panels.length) add('panels','Single business',{count:panels.length,denominator:pins.filter(p=>p.top!==null).length},`${wins.length} of these panels belonged to the tracked business.`);
  if(!ai && local) add('first','First locally',{count:pins.filter(p=>p.rank===1).length,denominator:m.localTop3.denominator},'First place or an owned single-business panel.');
  if(websites.length) add('web','Website in results',{count:websites.filter(p=>p.web!==null).length,denominator:websites.length},'Unpaid website listings in the captured search results.');
  if(paid.length) add('paid','Ads present',{count:paid.length,denominator:ads.length},'At least one captured advertiser, including Finder.');
  add('video','Recordings',{count:pins.filter(p=>p.video).length,denominator:n},'Completed locations with a saved recording.');
  return {scan,pins,cards,aiMode,status,local,ai,adCount:paid.length,adsMeasured:ads.length,
    single:n===1, width:report.projection.pixelWidth,height:report.projection.pixelHeight};
}

export type StudioModel=ReturnType<typeof studioModel>;
export function matchedBaseline(model:StudioModel,old:StudioModel) {
  const a=model.scan,b=old.scan;
  if(a.status!=='COMPLETED'||b.status!=='COMPLETED'||Date.parse(b.createdAt)>=Date.parse(a.createdAt)
    ||a.business!==b.business||a.query!==b.query||a.website!==b.website||a.market!==b.market
    ||a.captureNetwork!==b.captureNetwork||a.aiTrackingEnabled!==b.aiTrackingEnabled
    ||a.gridSize!==b.gridSize||a.spacingKm!==b.spacingKm||a.plannedPins!==b.plannedPins
    ||model.pins.length!==a.plannedPins||old.pins.length!==a.plannedPins)return null;
  const byKey=new Map(old.pins.map(p=>[p.id,p]));
  if(byKey.size!==a.plannedPins||model.pins.some(p=>{const q=byKey.get(p.id);return !q||q.lat!==p.lat||q.lng!==p.lng;}))return null;
  return {date:b.dateLabel,pins:old.pins.map(({id,rank,local,top,shown,included,above})=>({id,rank,local,top,shown,included,above}))};
}
