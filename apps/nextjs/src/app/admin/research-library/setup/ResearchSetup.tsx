'use client';

import { useEffect, useState, type ComponentProps } from 'react';
import Builder from '@/app/admin/new-map-scan/Builder';
import ConversationStudio from '@/components/conversation/ConversationStudio';
import { CONVERSATION_SCAN_PATH } from '@/lib/conversationScanPath';

type Draft = { query: string; comparison: string; loop: boolean };
function valid(d: Draft | null): d is Draft {
  if (!d || typeof d.loop !== 'boolean' || typeof d.query !== 'string' || !d.query.trim() ||
      typeof d.comparison !== 'string' || (!d.loop && !d.comparison.trim())) return false;
  return [d.query, d.comparison].every(v => v.length <= 200 && !/[\r\n]/.test(v) && (d.loop || !v.includes(',')));
}

export default function ResearchSetup(props: ComponentProps<typeof Builder>) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [expired, setExpired] = useState(false);
  const [selected, choose] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  useEffect(() => {
    // A one-time key in the fragment keeps queries out of request logs and browser storage.
    const key = window.location.hash.slice(1);
    if (!/^[a-f0-9]{32}$/.test(key) || typeof BroadcastChannel === 'undefined') {
      setExpired(true);
      return;
    }
    const channel = new BroadcastChannel('research-' + key);
    const timeout = setTimeout(() => { channel.close(); setExpired(true); }, 30000);
    channel.onmessage = event => {
      if (!valid(event.data)) return;
      clearTimeout(timeout);
      setDraft(event.data);
      channel.postMessage('received');
      channel.close();
      window.history.replaceState(null, '', window.location.pathname);
    };
    channel.postMessage('ready');
    return () => { clearTimeout(timeout); channel.close(); };
  }, []);
  const site = props.sites.find(s => s.id === selected);
  if (draft && confirmed && site) {
    // Seed a transient copy only. Never update the saved business, create a scan or spend credits here.
    const text = draft.loop ? draft.query : [draft.query, draft.comparison].join('\n');
    const seeded = { ...site, keywords: [text, ...site.keywords] };
    const setup = { ...props, sites: [seeded], siteId: site.id, origin: site.id === props.siteId ? props.origin : null };
    return draft.loop ? <ConversationStudio {...setup} /> : <Builder {...setup} loopPath={CONVERSATION_SCAN_PATH} />;
  }
  return (
    <main className="mx-auto max-w-2xl p-6 text-slate-100">
      <a className="text-sky-300" href="/admin/research-library">← Research library</a>
      <h1 className="my-6 text-3xl font-bold">Review experiment</h1>
      {expired ? <p>This handoff has expired. Open the plan again from the library.</p> : !draft ?
        <p>Waiting for the private library…</p> :
        <div className="space-y-5 rounded-xl border border-slate-700 bg-slate-900 p-5">
          <h2 className="font-bold text-emerald-300">{draft.loop ? 'Four-turn conversation' : 'Mobile Chrome'}</h2>
          <p className="break-words">{draft.query}</p>
          {!draft.loop && <p className="break-words">{draft.comparison}</p>}
          <label className="block">Choose a saved business
            <select className="mt-2 block w-full rounded-lg bg-slate-800 p-3" value={selected} onChange={e => choose(e.target.value)}>
              <option value="">Select a location</option>
              {props.sites.map(s => <option value={s.id} key={s.id}>{s.name} · {s.centerLabel || s.id}</option>)}
            </select>
          </label>
          <p>Review {draft.loop ? 'follow-ups, ' : ''}coverage, timing and session cost in the builder. Only confirming a launch there uses phone sessions.</p>
          <button disabled={!site} onClick={() => setConfirmed(true)} className="rounded-lg bg-emerald-300 px-4 py-3 font-semibold text-slate-950 disabled:opacity-40">Continue to setup →</button>
        </div>}
    </main>
  );
}
