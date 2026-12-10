'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import ui from './ConversationWorkspace.module.css';

type Quote = {scanId:string; pinIds:string[]; credits:number; quoteKey:string};
export type RerunResult = {scanId:string; rerunCount:number; credits:number};
type Props = {
  scanId: string;
  completed: number;
  total: number;
  selectedPoint?: {id:string; number:number};
  onQueued: (sourceId:string, result:RerunResult) => void;
  onRefresh: (scanId:string) => void;
};

const amount = (n:number, unit:string) => n.toLocaleString('en-US')+' '+unit+(n===1?'':'s');

export default function ConversationRerun(props:Props) {
  return <RerunAction key={props.scanId+':'+(props.selectedPoint?.id ?? '')} {...props}/>;
}

function RerunAction({scanId, completed, total, selectedPoint, onQueued, onRefresh}:Props) {
  const selectedId = selectedPoint?.id;
  const url = '/api/admin/conversations/'+encodeURIComponent(scanId)+'/rerun'+
    (selectedId ? '?pinId='+encodeURIComponent(selectedId) : '');
  const [quote,setQuote] = useState<Quote|null>(null);
  const [refresh,setRefresh] = useState(0);
  const [confirming,setConfirming] = useState(false);
  const [submitting,setSubmitting] = useState(false);
  const [error,setError] = useState('');
  const [quoteFailed,setQuoteFailed] = useState(false);
  const [queued,setQueued] = useState(false);
  const request = useRef<{quoteKey:string; id:string}|null>(null);
  const posting = useRef(false);
  const mounted = useRef(false);
  const primary = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const description = useId();

  useEffect(()=>{
    mounted.current = true;
    return ()=>{mounted.current = false;};
  },[]);

  useEffect(()=>{
    const controller = new AbortController();
    async function getQuote() {
      try {
        const res = await fetch(url,{cache:'no-store',signal:controller.signal});
        const q = await res.json();
        if (!res.ok) throw Error(q.error || 'The rerun price could not be loaded.');
        if (q.scanId !== scanId || !Array.isArray(q.pinIds) || !Number.isSafeInteger(q.credits) || q.credits<0 ||
            (q.pinIds.length && (typeof q.quoteKey !== 'string' || !q.quoteKey)) ||
            (selectedId && q.pinIds.length && (q.pinIds.length!==1 || q.pinIds[0]!==selectedId))) throw Error('The rerun price could not be verified.');
        if (!controller.signal.aborted) {
          setQuote(q);
          setQuoteFailed(false);
        }
      } catch (e) {
        if (!controller.signal.aborted) {
          setQuote(null);
          setQuoteFailed(true);
          setError(e instanceof Error ? e.message : 'The rerun price could not be loaded.');
        }
      }
    }
    void getQuote();
    return ()=>controller.abort();
  },[url,scanId,selectedId,refresh]);

  useEffect(()=>{if(confirming) cancel.current?.focus();},[confirming]);

  function closeConfirmation() {
    setConfirming(false);
    requestAnimationFrame(()=>primary.current?.focus());
  }

  function refreshPrice() {
    setConfirming(false);
    setQuoteFailed(false);
    setQuote(null);
    setRefresh(n=>n+1);
  }

  async function submit() {
    if (!quote?.pinIds.length || !confirming || posting.current || queued) return;
    posting.current = true;
    setSubmitting(true);
    setError('');
    try {
      if (request.current?.quoteKey !== quote.quoteKey) request.current = {quoteKey:quote.quoteKey,id:crypto.randomUUID()};
      const res = await fetch(url,{
        method:'POST',cache:'no-store',
        headers:{'Content-Type':'application/json','Idempotency-Key':request.current.id},
        body:JSON.stringify({pinIds:quote.pinIds,credits:quote.credits,quoteKey:quote.quoteKey}),
      });
      const result = await res.json();
      if (!res.ok) {
        if (mounted.current && res.status===409) refreshPrice();
        throw Error(result.error || 'The rerun could not be started.');
      }
      if (result.scanId!==scanId || result.rerunCount!==quote.pinIds.length || result.credits!==quote.credits) {
        throw Error('The rerun response could not be verified. Refresh the report to check its status.');
      }
      if (mounted.current) setQueued(true);
      onQueued(scanId,result);
    } catch (e) {
      if (mounted.current) setError(e instanceof Error ? e.message : 'The rerun could not be started.');
      onRefresh(scanId);
    } finally {
      posting.current = false;
      if (mounted.current) setSubmitting(false);
    }
  }

  if (queued) return null;
  if (quote && !quote.pinIds.length) return <p className={ui.rerunStatus} role="status">
    {selectedPoint ? 'This point is currently unavailable for a rerun.' : 'No failed pins are currently eligible for a rerun.'}</p>;
  const pins = selectedPoint ? 'point '+selectedPoint.number : quote ? amount(quote.pinIds.length,'failed pin') : '';
  const credits = quote ? amount(quote.credits,'credit') : '';
  return <section className={ui.rerun} aria-label={selectedPoint ? 'Rerun '+pins : 'Rerun failed pins'}>
    <div className={ui.rerunCopy}>
      <strong>{selectedPoint ? 'Rerun this point' : completed+' of '+amount(total,'pin')+' completed'}</strong>
      <p id={description}>{confirming ? 'Repeat all four turns at '+pins+' for '+credits+'?' :
        selectedPoint ? 'Repeat all four turns at this location. The previous receipts stay available.' : 'Repeat the original four turns at the failed locations.'}</p>
      {confirming && quote && quote.credits>0 && <p>Each pin that fails again is refunded automatically.</p>}
      {error && <p role="alert" className={ui.rerunError}>{error}</p>}
    </div>
    <div className={ui.rerunActions}>
      {confirming && quote ? <>
        <button type="button" ref={cancel} className="report-button" disabled={submitting} onClick={closeConfirmation}>Cancel</button>
        <button type="button" className="report-button report-button-primary" disabled={submitting}
          aria-describedby={description} onClick={submit}>{submitting ? 'Queueing…' : selectedPoint ? 'Confirm '+pins+' rerun' : 'Confirm rerun'}</button>
      </> : quoteFailed ?
        <button type="button" className="report-button" onClick={()=>{setError('');refreshPrice();onRefresh(scanId);}}>Retry price check</button> :
        <button type="button" ref={primary} className="report-button" disabled={!quote} aria-describedby={description}
          onClick={()=>{setError('');setConfirming(true);}}>
          <RotateCcw size={14} aria-hidden="true"/>{quote ? 'Rerun '+pins+' for '+credits : 'Checking rerun price…'}
        </button>}
    </div>
  </section>;
}

export function rerunNotice(result:RerunResult) {
  return amount(result.rerunCount,'pin')+' queued for rerun · '+amount(result.credits,'credit')+' charged.';
}
