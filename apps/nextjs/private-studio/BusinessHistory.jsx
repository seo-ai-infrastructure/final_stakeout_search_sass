import React,{useState,useEffect} from 'react';
import {Link2,Unlink} from 'lucide-react';
import {s,date} from './data';
import {input} from './input';

export default function BusinessHistory(){
  const [data,setData]=useState(null),[choice,select]=useState(''),[confirm,check]=useState(false);
  const [busy,wait]=useState(false),[error,fail]=useState(''),[retry,reload]=useState(0);
  const url='/api/scans/'+encodeURIComponent(input.classicId)+'/business-history';
  useEffect(()=>{
    const controller=new AbortController();
    fetch(url,{signal:controller.signal,cache:'no-store'}).then(r=>{
      if(r.status===404)return {locked:true};
      if(!r.ok)throw Error();
      return r.json();
    }).then(setData).catch(()=>{if(!controller.signal.aborted)fail('Could not load eligible scans.')});
    return ()=>controller.abort();
  },[url,retry]);
  if(data?.locked)return null;
  const merged=data?.merged||[],former=data?.former,selected=data?.options?.find(o=>o.id===choice);
  async function save(){
    if(!confirm||busy||(!former&&!selected))return;
    wait(true);fail('');
    try{
      const result=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify(former?{previousId:null,former}:{previousId:choice})});
      const out=await result.json();
      if(!result.ok||!out.ok){fail(out.error||'Refresh this report before trying again.');return}
      window.location.reload();
    }catch{fail('Could not save. Refresh the report to check the link.')}
    finally{wait(false)}
  }
  return <details className="name-link panel">
    <summary><Link2 size={17}/>Business name history
      <span>{former?'Linked to '+former:merged.length?'Includes '+merged.join(' and '):'Link a previous business name'}</span></summary>
    <div>
      <p>Current name <strong>{s.targetBusiness}</strong> · {s.keyword} · {s.city}, {s.stateCode}</p>
      <p>Compare the same listing across a rename. Each scan keeps its original name, rankings and recordings. This applies to this search and grid only.</p>
      {merged.length>0&&<p>Names you merged on the Scans page are already included: <strong>{merged.join(', ')}</strong>.</p>}
      {!data&&!error&&<p role="status">Checking earlier scans…</p>}
      {data?.options?.length>0&&<label>Previous name
        <select value={choice} disabled={busy} onChange={e=>{select(e.target.value);check(false);fail('')}}>
          <option value="">Select an earlier scan</option>
          {data.options.map(o=><option key={o.id} value={o.id}>{o.name} · {date(o.at)}</option>)}
        </select>
      </label>}
      {data?.options?.length===0&&!merged.length&&<p>No eligible earlier name found. After scanning under the new name, open History on that report. The search, location, pin coordinates and capture settings must match.</p>}
      {(former||selected)&&<>
        <label><input type="checkbox" checked={confirm} disabled={busy} onChange={e=>check(e.target.checked)}/>
          {former?'Remove “'+former+'” and its earlier comparisons from this series.':'“'+selected.name+'” and “'+s.targetBusiness+'” are the same business at the same location.'}</label>
        <button type="button" onClick={save} disabled={!confirm||busy}>{former?<Unlink size={15}/>:<Link2 size={15}/>}{busy?'Saving…':former?'Unlink previous name':'Link previous name'}</button>
      </>}
      {error&&<p role="alert">{error} {!data&&<button onClick={()=>{fail('');reload(retry+1)}}>Retry</button>}</p>}
    </div>
  </details>
}
