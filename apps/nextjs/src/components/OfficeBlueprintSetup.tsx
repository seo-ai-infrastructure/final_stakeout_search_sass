'use client';

import { useState, type FormEvent } from 'react';
import { ArrowRight, BarChart3, ChevronDown, Globe, Loader2, MapPin, RefreshCw, Search } from 'lucide-react';
import { surfaces } from '../lib/officeBlueprint';
import type { OfficeSpecialistSources, OfficeSpecialistScanChoice } from './OfficeSpecialistWorkspace';
import s from './OfficeBlueprint.module.css';

export type BlueprintSources = {
  scans: (OfficeSpecialistScanChoice & { city?: string; stateCode?: string })[];
  listings: OfficeSpecialistSources['listings'];
  sources: OfficeSpecialistSources | null;
  sourcesLoading: boolean;
  sourcesError: string;
  onRefresh: () => void;
};

type Props = BlueprintSources & {
  busy: boolean;
  error: string;
  onSave: (values: Record<string,unknown>) => void;
};
const dayAgo = (n: number) => new Date(Date.now() - n * 86400000).toISOString().slice(0,10);
const scanName = (v: OfficeSpecialistScanChoice) => [v.targetBusiness,v.keyword,v.targetType?.replace('mobile_',''),new Date(v.createdAt).toLocaleString()].filter(Boolean).join(' · ');
const locationKey = (l: Props['listings'][number]) => l.profileId + '|' + l.locationId;
const details = [
  ['secondary','Secondary keywords',500],['services','Services or products',600],['areas','Service areas',400],
  ['credentials','Public licenses or credentials',400],['competitors','Competitor names and domains',600],
  ['categories','Business categories',300],['address','Public address',300],['gbpUrl','Public Maps link',1024],
  ['landing','Profile landing page',1024],['notes','Goals, audience and constraints',1200],
] as const;

export default function OfficeBlueprintSetup({ scans,listings,sources,sourcesLoading,sourcesError,onRefresh,busy,error,onSave }: Props) {
  const [gbp,setGbp] = useState('');
  const [site,setSite] = useState('');
  const [ga,setGa] = useState('');
  const [grid,setGrid] = useState('');
  const [loop,setLoop] = useState('');
  const [inspect,setInspect] = useState(false);
  const [confirmed,setConfirmed] = useState(false);
  const listing = listings.find(l => locationKey(l) === gbp && l.eligible);
  const scan = scans.find(v => v.id === (grid || loop));
  const properties = sources?.google;
  const hasSources = Boolean(gbp || grid || loop || ga || site);
  const mismatch = !!(grid && listing && (!listing.placeId || scan?.targetPlaceId !== listing.placeId));
  const stale = (gbp && !listing) || (grid && !scans.some(v=>v.id===grid)) || (loop && !scans.some(v=>v.id===loop))
    || (ga && !properties?.properties.some(p=>p.id===ga)) || (site && !properties?.sites.some(p=>p.id===site));
  const business = listing?.name || scan?.targetBusiness;
  const market = [scan?.city,scan?.stateCode].filter(Boolean).join(', ');
  const scopeChange = (fn: (id:string) => void) => (e: {target:{value:string}}) => { fn(e.target.value); setConfirmed(false); };
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy || mismatch || stale || (hasSources && !confirmed)) return;
    const data = new FormData(e.currentTarget);
    onSave({ ...Object.fromEntries(data), surfaces:data.getAll('surfaces'), inspect,
      profileId:listing?.profileId,locationId:listing?.locationId,scanId:grid,conversationScanId:loop,
      gaPropertyId:ga,gscSiteUrl:site,confirmSources:confirmed });
  }
  return <form onSubmit={submit} className={s.form}>
    <fieldset disabled={busy}>
      <section className={s.panel}>
        <div className={s.row}>
          <div><div className={s.kicker}>01 / Evidence</div><h2>Connect the data</h2></div>
          <button type="button" className={s.minor} onClick={onRefresh} disabled={sourcesLoading}><RefreshCw size={13} className={sourcesLoading?s.spin:''}/> {sourcesLoading?'Loading…':'Refresh'}</button>
        </div>
        <p>Select sources for one location. You can also start with a manual brief.</p>
        <div className={s.sources}>
          <label><span><MapPin size={15}/>Business Profile</span><select value={gbp} onChange={scopeChange(setGbp)} disabled={!listings.length&&!gbp}>
            <option value="">{listings.length?'Choose a listing':sourcesLoading?'Loading…':'No listings'}</option>
            {listings.map(l=><option key={locationKey(l)} value={locationKey(l)} disabled={!l.eligible}>{l.name} · {l.locationId.split('/').at(-1)}{l.eligible?'':' · '+(l.note||'Unavailable')}</option>)}
          </select></label>
          <label><span><Search size={15}/>Search Console</span><select value={site} onChange={scopeChange(setSite)} disabled={!properties?.sites.length&&!site}>
            <option value="">{properties?.sites.length?'Choose a site':sourcesLoading?'Loading…':'No sites'}</option>
            {properties?.sites.map(p=><option key={p.id} value={p.id}>{p.label === p.id ? p.id : p.label+' · '+p.id}</option>)}
          </select></label>
          <label><span><BarChart3 size={15}/>Google Analytics 4</span><select value={ga} onChange={scopeChange(setGa)} disabled={!properties?.properties.length&&!ga}>
            <option value="">{properties?.properties.length?'Choose a property':sourcesLoading?'Loading…':'No properties'}</option>
            {properties?.properties.map(p=><option key={p.id} value={p.id}>{p.label} · {p.id}</option>)}
          </select></label>
        </div>
        {(sourcesError || properties?.note || sources?.notes?.length) ? <p className={s.hint}>{[sourcesError,properties?.note,...(sources?.notes||[])].filter(Boolean).join(' ')}</p>:null}
        <div className={s.links}><a href="/profiles" target="_blank" rel="noreferrer">Manage listings ↗</a><a href="/api/google/connect" target="_blank" rel="noreferrer">{properties?.connected?'Manage Google access':'Connect Google'} ↗</a></div>
        <div className={s.grid}>
          <label>Saved grid scan<select value={grid} onChange={scopeChange(setGrid)}><option value="">No grid selected</option>
            {scans.filter(v=>['mobile_google','mobile_maps','mobile_chrome'].includes(v.targetType||'')).map(v=><option key={v.id} value={v.id}>{scanName(v)}</option>)}
          </select></label>
          <label>Four-turn conversation<select value={loop} onChange={scopeChange(setLoop)}><option value="">No conversation selected</option>
            {scans.filter(v=>v.targetType==='mobile_conversation').map(v=><option key={v.id} value={v.id}>{scanName(v)}</option>)}
          </select></label>
          <label>From<input name="from" type="date" required defaultValue={sources?.defaultPeriod.from || dayAgo(30)} max={dayAgo(0)}/></label>
          <label>Through<input name="to" type="date" required defaultValue={sources?.defaultPeriod.to || dayAgo(3)} max={dayAgo(0)}/></label>
        </div>
        <p className={s.hint}>Up to 92 days, compared with the previous equal period. Saved scans retain their capture dates. No new phone sessions.</p>
        {(site||ga) && <label className={s.scope}>Filter website reports to one page<input type="url" name="pageUrl" maxLength={1024} placeholder="Leave blank for the entire property" onChange={()=>setConfirmed(false)}/></label>}
        {stale ? <p className={s.alert}>A selected source is no longer available. Refresh or reselect it.</p> : mismatch ? <p className={s.alert}>The listing and grid need the same verified Google place ID. Choose a matching grid or clear one selection.</p> : null}
      </section>
      <section className={s.panel}>
        <div className={s.kicker}>02 / Business brief</div><h2>Define the search</h2>
        <p>Blank fields inherit available details from the selected listing and scans.</p>
        <div className={s.grid}>
          <label>Business name<input name="business" required={!business} placeholder={business||'Business or brand'} maxLength={300} onChange={()=>setConfirmed(false)}/></label>
          <label>Primary query<input name="keyword" required={!scan?.keyword} placeholder={scan?.keyword||'What would a customer search?'} maxLength={300}/></label>
          <label>Industry<input name="industry" placeholder={listing?'Use profile category':'Industry or category'} maxLength={300}/></label>
          <label>Target market<input name="market" placeholder={market||(listing?'Use profile location':'City, region or service area')} maxLength={300}/></label>
          <label className={s.full}>Business website<input name="website" type="url" maxLength={1024} placeholder={listing?.website||scan?.targetDomain||site||'https://'} onChange={()=>setConfirmed(false)}/></label>
        </div>
        <label className={s.check}><input type="checkbox" checked={inspect} onChange={e=>setInspect(e.target.checked)}/><span>Inspect public web pages <small>Read up to eight HTTPS pages, including linked pages on this site. Save static text, headings, schema types and link samples.</small></span></label>
        {inspect&&<label className={s.scope}><span><Globe size={13}/>Additional pages to inspect</span><textarea name="references" rows={3} maxLength={3000} placeholder="One HTTPS URL per line, up to seven. Include the landing page, competitor pages or supporting sources."/></label>}
        <details className={s.more}><summary>Services, competitors and more <ChevronDown size={15}/></summary>
          <div className={s.grid}>{details.map(([name,label,limit])=><label key={name}>{label}{name==='gbpUrl'||name==='landing'||name==='categories'||name==='address'?
            <input name={name} maxLength={limit} type={name==='gbpUrl'||name==='landing'?'url':'text'}/>:
            <textarea name={name} rows={2} maxLength={limit}/>}</label>)}</div>
          <div className={s.grid}>
            <label>Storefront latitude<input type="number" min="-90" max="90" step="any" name="latitude" placeholder="Public pin only"/></label>
            <label>Storefront longitude<input type="number" min="-180" max="180" step="any" name="longitude" placeholder="Public pin only"/></label>
          </div>
        </details>
        <details className={s.more}><summary>Search surfaces <ChevronDown size={15}/></summary>
          <div className={s.grid}>{surfaces.map(name=><label key={name} className={s.check}><input type="checkbox" name="surfaces" value={name} defaultChecked/>{name}</label>)}</div>
        </details>
        <p className={s.hint}>Use public business information only. Leave out private addresses, customer details and access keys.</p>
        {hasSources&&<label className={s.check}><input type="checkbox" required checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>I confirmed these sources belong to this business and location.</label>}
        {error&&<p className={s.alert} role="alert">{error}</p>}
        <div className={s.footer}><button className={s.primary} type="submit" disabled={busy||mismatch||!!stale}>{busy?<Loader2 size={15} className={s.spin}/>:<ArrowRight size={15}/>}{busy?'Collecting evidence…':'Save & review evidence'}</button><small>Private snapshot · No model call</small></div>
      </section>
    </fieldset>
  </form>;
}
