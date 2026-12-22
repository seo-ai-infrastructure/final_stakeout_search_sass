'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, ChevronDown, Download, Loader2, Pause, Play, Plus, Settings2 } from 'lucide-react';
import { blueprintModules } from '@stakeout/core/officeBlueprintProtocol';
import type { OfficeModelSettings } from '@stakeout/core/officeModelTypes';
import { blueprintExport, chapters, fullBlueprintPrompt, type Blueprint, type RecentBlueprint } from '../lib/officeBlueprint';
import OfficeBlueprintSetup, { type BlueprintSources } from './OfficeBlueprintSetup';
import OfficeBlueprintResult from './OfficeBlueprintResult';
import OfficeBlueprintSnapshot from './OfficeBlueprintSnapshot';
import s from './OfficeBlueprint.module.css';

type Props = BlueprintSources & {
  clients: {key:string;name:string}[];
  scope: string;
  onClientChange: (key:string) => void;
  settings: OfficeModelSettings | null;
  onSettings: () => void;
  onUsageChange: () => void;
};
const endpoint = '/api/office/blueprints';
const money = (n:number) => '$'+(n/1000000).toFixed(n && n<10000?4:2);
const pad = (n:number) => String(n).padStart(2,'0');
const problem = (e:unknown) => e instanceof Error ? e.message : 'The blueprint could not be loaded.';
const position = (n:number) => chapters.findIndex(c=>n>=c.start&&n<=c.end);
const pending = (run:Blueprint) => blueprintModules.filter(m=>!run.results[m.id]).map(m=>m.id);

async function read<T>(id?:string, body?:Record<string,unknown>):Promise<T> {
  const res = await fetch(endpoint+(id?'?id='+encodeURIComponent(id):''), {
    cache:'no-store', ...(body?{ method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body) }:{}),
  });
  const data = await res.json().catch(()=>null);
  if (!res.ok || !data) throw new Error(data?.error||'Office could not confirm the request. Reopen saved work before trying again.');
  return data;
}

function saveFile(run: Blueprint, prompt: boolean) {
  const content = prompt ? fullBlueprintPrompt(run.input) : JSON.stringify(blueprintExport(run),null,2);
  const url = URL.createObjectURL(new Blob([content],{type:prompt?'text/plain':'application/json'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'stakeout-'+run.id+(prompt?'-prompt.txt':'.json');
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function KeyFigures({run}:{run:Blueprint}) {
  const {sources,metrics}=run.input.evidence;
  const warnings=sources.filter(x=>!['not_selected','available'].includes(x.status));
  const indicators=[
    ['gbp.calls','GBP call clicks'],['gsc.clicks','Organic clicks'],
    ['ga4.sessions',run.input.selection.pageUrl?'GA4 landing sessions':'GA4 sessions'],
    ['scan.local_top3','Local top 3'],
  ];
  const format=(n:number|null,unit:string)=>n===null?'—':n.toLocaleString(undefined,{maximumFractionDigits:2})+(unit==='percent'?'%':'');
  const rows=indicators.flatMap(([id,title])=>{
    const m=metrics.find(v=>v.id===id);
    if(!m)return [];
    const partial=sources.some(x=>m.sourceIds.includes(x.id)&&x.status==='partial');
    const note=id==='scan.local_top3'?m.note.split('.')[0]:m.previous===null?'No comparison':'Prior '+format(m.previous,m.unit);
    return [<div key={id} title={m.note}><span>{title}</span><strong>{format(m.value,m.unit)}</strong>
      <small>{note}{partial?' · Partial':''}</small></div>];
  });
  return <>{!!rows.length&&<div className={s.figures} aria-label="Selected evidence">{rows}</div>}
    {!!warnings.length&&<p className={s.caution}>Check the evidence snapshot before drafting. {warnings.map(x=>x.label+' ('+x.status.replaceAll('_',' ')+')').join(' · ')}</p>}
  </>;
}

export default function OfficeBlueprint(props: Props) {
  const {scope,clients,onClientChange,settings,onSettings,onUsageChange} = props;
  const [runs,setRuns] = useState<RecentBlueprint[]>([]);
  const [run,setRun] = useState<Blueprint|null>(null);
  const [selected,setSelected] = useState(1);
  const [chapter,setChapter] = useState(0);
  const [saving,setSaving] = useState(false);
  const [loading,setLoading] = useState(false);
  const [running,setRunning] = useState(0);
  const [pausing,setPausing] = useState(false);
  const [error,setError] = useState('');
  const [listError,setListError] = useState('');
  const stopped = useRef(false);
  const mounted = useRef(false);
  const request = useRef({key:'',signature:''});
  const details = useRef<HTMLElement>(null);
  const top = useRef<HTMLDivElement>(null);
  const choices = runs.filter(r=>!scope||r.scope===scope);
  const locked = !!running || saving || loading;
  const mod = blueprintModules[selected-1];
  const result = run?.results[selected];
  const remaining = run?pending(run):[];
  const completed = run?34-remaining.length:0;
  const blocked = selected===30 && !run?.results[29] ? 'Run section 29 first to supply the work orders.'
    : selected>=33 && remaining.some(n=>n<selected) ? 'Finish earlier sections first so the final review covers the whole blueprint.' : '';
  const mismatch = run?.model && settings && (run.model!==settings.model || run.fundingMode!==settings.fundingMode || run.provider!==settings.provider);
  const unavailable = !settings?.ready || locked || !!run?.busy || !!mismatch;
  const focusTop = () => requestAnimationFrame(()=>top.current?.scrollIntoView({block:'start'}));
  function choose(id:number) {
    setSelected(id); setChapter(position(id));
  }
  async function list() {
    try {
      const r = await read<{runs:RecentBlueprint[]}>();
      if (mounted.current) { setRuns(r.runs); setListError(''); }
    } catch(e) { if (mounted.current) setListError(problem(e)); }
  }
  useEffect(()=>{
    mounted.current=true;
    void list();
    return ()=>{ mounted.current=false; stopped.current=true; };
  },[]);
  function show(r:Blueprint|null) {
    setRun(r); setError(''); choose(r?(pending(r)[0]||34):1); focusTop();
  }
  async function load(id:string) {
    if (!id || locked) return;
    setLoading(true); setError('');
    try { show((await read<{run:Blueprint}>(id)).run); }
    catch(e) { setError(problem(e)); }
    finally { setLoading(false); }
  }
  async function create(data:Record<string,unknown>) {
    setSaving(true); setError('');
    try {
      const signature = JSON.stringify(data);
      if (signature!==request.current.signature) request.current={signature,key:crypto.randomUUID()};
      const response=await read<{run:Blueprint}>(undefined,{...data,scope,action:'create',requestKey:request.current.key});
      request.current={key:'',signature:''};
      show(response.run); void list();
    } catch(e) { setError(problem(e)); }
    finally { setSaving(false); }
  }
  async function generate(ids:number[]) {
    if (unavailable || !run || !settings || !ids.length) return;
    const {provider,model,fundingMode,limits}=settings;
    if (!window.confirm('Send selected business evidence, page excerpts and prior drafts to '+model+' ('+(fundingMode==='byok'?'your key':'managed')+') for '+ids.length+' section'+(ids.length===1?'':'s')+'?\n\nUp to '+money(limits.maxCostMicros*ids.length)+' total, subject to the shared '+money(limits.dailyCostMicros)+' daily limit. Each section can use up to 4,096 output tokens. Incomplete replies can incur charges. No changes will be published.')) return;
    stopped.current=false;
    setPausing(false); setError('');
    try {
      for (const section of ids) {
        if (stopped.current || !mounted.current) break;
        choose(section); setRunning(section);
        const reply = await read<{result:Record<string,unknown>;costMicros:number}>(undefined,{
          action:'generate', id:run.id, section, provider, model, fundingMode, confirmModel:true,
        });
        if (!mounted.current) return;
        setRun(prev=>prev && ({...prev,model,provider,fundingMode,costMicros:prev.costMicros+reply.costMicros,
          results:{...prev.results,[section]:reply.result}}));
      }
    } catch(e) {
      if (mounted.current) setError(problem(e));
    } finally {
      if (mounted.current) {
        try { const response=await read<{run:Blueprint}>(run.id); setRun(response.run); }
        catch { setError(prev=>prev||'Reconnect and reopen this blueprint to verify the latest saved work.'); }
        setRunning(0); setPausing(false); void list(); onUsageChange();
      }
    }
  }
  return <div className={s.workspace} ref={top}>
    <div className={s.hero}>
      <div><div className={s.kicker}>{run?'Saved blueprint / '+run.input.keyword:'Local & AI search'}</div>
        <h1>{run?run.input.business:<>Search <em>blueprint</em></>}</h1>
        <p>{run?[run.input.industry,run.input.market,run.input.website].filter(Boolean).join(' · '):'Turn Google data and saved scans into a prioritized 90-day plan.'}</p>
      </div>
      <div className={s.picker}>
        <label>Client<select disabled={locked} value={scope} onChange={e=>onClientChange(e.target.value)}>
          <option value="">All clients</option>{clients.map(c=><option key={c.key} value={c.key}>{c.name}</option>)}
        </select></label>
        <label>Saved blueprints<select aria-label="Saved blueprints" value={run?.id||''} disabled={locked||!choices.length} onChange={e=>void load(e.target.value)}>
          <option value="" disabled>{loading?'Loading…':choices.length?'Open saved work':'None saved'}</option>
          {choices.map(r=><option key={r.id} value={r.id}>{r.business} · {r.keyword} · {r.completed}/34 · {new Date(r.updatedAt).toLocaleString()}</option>)}
        </select></label>
      </div>
    </div>
    {listError&&<div className={s.alert} role="alert">{listError} <button className={s.minor} onClick={()=>void list()}>Refresh saved work</button></div>}
    {run&&<div className={s.row}>
      <OfficeBlueprintSnapshot input={run.input}/>
      <div className={s.controls}><button className={s.minor} disabled={locked} onClick={()=>show(null)}><Plus size={14}/>New</button>
        <button className={s.minor} onClick={()=>saveFile(run,true)}><Download size={14}/>Prompt</button>
        <button className={s.minor} onClick={()=>saveFile(run,false)}><Download size={14}/>JSON</button></div>
    </div>}
    <div className={s.layout}>
      <aside className={s.index}>
        <div className={s.indexHead}><div className={s.row}><strong>Blueprint outline</strong><span>{completed} / 34</span></div>
          <div className={s.ticks} aria-label={completed+' of 34 sections complete'}>{blueprintModules.map(m=><i key={m.id} data-state={run?.results[m.id]?'done':m.id===selected?'selected':'idle'}/>)}</div>
        </div>
        {chapters.map((c,i)=><div key={c.start} className={s.chapter}>
          <button aria-expanded={chapter===i} onClick={()=>setChapter(chapter===i?-1:i)}><span>{pad(c.start)}–{pad(c.end)}</span>{c.label}<ChevronDown size={14}/></button>
          {chapter===i&&blueprintModules.slice(c.start-1,c.end).map(m=><button key={m.id} aria-current={selected===m.id?'step':undefined} className={s.step} disabled={locked} onClick={()=>{choose(m.id);if(run&&window.innerWidth<=820)details.current?.scrollIntoView({block:'start'});}}>
            <span>{run?.results[m.id]?<Check size={14}/>:pad(m.id)}</span>{m.title}
          </button>)}
        </div>)}
        {!run&&<div className={s.blurb}><strong>{pad(selected)} / {mod.title}</strong><p>{mod.brief}</p><details><summary>View instructions</summary><p>{mod.instructions}</p></details></div>}
      </aside>
      {!run ? <OfficeBlueprintSetup {...props} busy={saving||loading} onSave={create} error={error}/> :
      <div className={s.stack}>
        <KeyFigures run={run}/>
        <label className={s.mobileJump}>Jump to a section<select value={selected} disabled={locked} onChange={e=>choose(Number(e.target.value))}>
          {blueprintModules.map(m=><option key={m.id} value={m.id}>{pad(m.id)} · {m.title}{run.results[m.id]?' ✓':''}</option>)}
        </select></label>
        <section className={s.panel}>
          <div className={s.row}>
            <div><div className={s.kicker}>{running?'Drafting '+pad(running):completed===34?'Ready for review':'Draft workspace'}</div>
              <button className={s.minor} disabled={locked} onClick={onSettings}><Settings2 size={13}/>{settings?.ready?settings.model+' · '+(settings.fundingMode==='byok'?'Your key':'Managed'):'Set up a model'}</button></div>
            <div className={s.controls}>
              {running ? <button className={s.secondary} disabled={pausing} onClick={()=>{stopped.current=true;setPausing(true);}}><Pause size={14}/>{pausing?'Pausing after this section':'Pause after this section'}</button> :
                remaining.length>0 && <button className={s.primary} disabled={unavailable||!!run.uncertain.length} onClick={()=>void generate(remaining)}><Play size={13}/>{completed?'Run remaining '+remaining.length:'Run all 34'}</button>}
              <button className={s.secondary} disabled={locked} onClick={()=>void load(run.id)}>Reload</button>
            </div>
          </div>
          <p className={s.hint}>Estimated usage {money(run.costMicros)}{run.reservedMicros?' · '+money(run.reservedMicros)+' held':''}{settings?' · Up to '+money(settings.limits.maxCostMicros)+' per section':''}. Keep this view open to run a sequence. Each section saves separately.</p>
          {run.busy&&<p role="status">Section {run.busy} is already running. Reload shortly.</p>}
          {!!run.uncertain.length&&<p className={s.alert}>Usage is unconfirmed for section {run.uncertain.join(', ')}. It cannot be rerun on this blueprint.</p>}
          {mismatch&&<p className={s.alert}>Restore {run.model} ({run.fundingMode}) in model settings to continue this draft.</p>}
          {error&&<p className={s.alert} role="alert">{error}</p>}
        </section>
        <section ref={details} className={s.panel}>
          <div className={s.row}><div className={s.kicker}>Section {pad(selected)} / {chapters[position(selected)].label}</div>
            <div className={s.controls}>
              <button className={s.secondary} aria-label="Previous section" disabled={locked||selected===1} onClick={()=>choose(selected-1)}><ArrowLeft size={14}/></button>
              <button className={s.secondary} aria-label="Next section" disabled={locked||selected===34} onClick={()=>choose(selected+1)}><ArrowRight size={14}/></button>
            </div>
          </div>
          <h2>{mod.title}</h2><p>{mod.brief}</p>
          {result ? <div className={s.output}><OfficeBlueprintResult key={selected} section={selected} result={result}/></div>:
          <div className={s.footer}><button className={s.secondary} disabled={unavailable||!!blocked||run.uncertain.includes(selected)} onClick={()=>void generate([selected])}>
            {running===selected?<Loader2 size={14} className={s.spin}/>:<Play size={13}/>}{running===selected?'Drafting…':'Run section '+pad(selected)}</button>
            <small>{blocked||'Uses the saved evidence and available earlier drafts.'}</small></div>}
          <details key={'instructions'+selected} className={s.more}><summary>Section instructions <ChevronDown size={14}/></summary><p>{mod.instructions}</p></details>
          <p className={s.hint}>Check draft recommendations against the saved evidence before acting. Nothing is published automatically.</p>
        </section>
      </div>}
    </div>
  </div>;
}
