'use client';
import { useCallback, useEffect, useState } from 'react';

type Q = { id: string; body: string; name: string | null; votes: number; answered: boolean; hidden?: boolean };
type Person = { email: string; name: string | null; url: string | null; question: string | null; at: string; live: boolean; replay: boolean };
type View = { slug: string; title: string; when: string; stage: 'before' | 'live' | 'replay'; youtubeId: string | null; page: string; mailer: boolean; totals: Record<string, number>; people: Person[]; questions: Q[] };

const card = 'rounded-xl border border-slate-800 bg-slate-900 p-5';
const field = 'w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100 outline-none focus:border-slate-400';
const btn = 'rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-sm font-semibold text-slate-100 hover:border-slate-500 disabled:opacity-50';
const STAGES: [View['stage'], string, string][] = [['before', 'Before', 'Sign-up form and countdown'], ['live', 'Live now', 'Stream and question box'], ['replay', 'Replay', 'Recording and answered questions']];
const MAILS: [string, string, string][] = [['reminder', 'Morning reminder', 'reminded'], ['live', 'We’re live now', 'toldLive'], ['replay', 'Replay is up', 'sentReplay'], ['inspector', 'AI Inspector download', 'sentInspector'], ['course', 'Makeup course (free)', 'sentCourse']];

/** The host's screen for one webinar: where the page stands, the emails, the questions as they come in, and who signed up. */
export default function WebinarHost({ slug }: { slug: string }) {
  const [v, setV] = useState<View | null>(null);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState('');
  const [link, setLink] = useState('');
  const read = useCallback(async () => {
    const r = await fetch('/api/webinar/host?slug=' + slug, { cache: 'no-store' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'The webinar could not be read.');
    setV(j as View);
  }, [slug]);
  const fail = (e: unknown) => setError(e instanceof Error ? e.message : 'That did not work.');
  useEffect(() => { read().catch(fail); const t = setInterval(() => read().catch(() => {}), 8000); return () => clearInterval(t); }, [read]);

  const post = async (what: string, body: Record<string, unknown>) => {
    setBusy(what); setError(''); setNote('');
    try {
      const r = await fetch('/api/webinar/host', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ slug, ...body }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'That did not work.');
      await read();
      return j as Record<string, number>;
    } catch (e) { fail(e); return null; } finally { setBusy(''); }
  };
  const send = async (kind: string, label: string) => {
    if (!v || !window.confirm(`Send “${label}” to everyone who has not had it yet?`)) return;
    const j = await post('send-' + kind, { send: kind });
    if (j) setNote(`${label}: ${j.sent} sent${j.failed ? `, ${j.failed} failed` : ''}${j.left ? `, ${j.left} still to go. Press again to continue.` : '.'}`);
  };

  if (!v) return error ? <p role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-rose-200">{error}</p> : <p className="text-slate-500">Reading the webinar…</p>;
  const t = v.totals;
  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-bold text-slate-50">{v.title}</h1>
        <p className="text-slate-400">{v.when} · <a className="underline" href={v.page} target="_blank" rel="noreferrer">open the public page</a></p>
      </div>
      {error && <p role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-rose-200">{error}</p>}
      {note && <p role="status" className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-emerald-200">{note}</p>}

      <div className="grid gap-3 sm:grid-cols-4">
        {[['Signed up', t.signups], ['Sent a business or URL', t.urls], ['Watched live', t.watchedLive], ['Watched the replay', t.watchedReplay]].map(([l, n]) => (
          <div key={l as string} className={card}><div className="text-3xl font-bold tabular-nums text-slate-50">{n as number}</div><div className="text-sm text-slate-400">{l as string}</div></div>
        ))}
      </div>

      <div className={card}>
        <h2 className="mb-1 text-lg font-semibold text-slate-50">What the public page shows</h2>
        <p className="mb-3 text-sm text-slate-400">Changes reach open pages within about ten seconds.</p>
        <div className="mb-4 flex flex-wrap gap-2">
          {STAGES.map(([s, label, what]) => (
            <button key={s} type="button" disabled={busy !== ''} onClick={() => post('stage', { stage: s })} aria-pressed={v.stage === s}
              className={'rounded-lg border px-4 py-2 text-left text-sm ' + (v.stage === s ? 'border-orange-500 bg-orange-500/10 text-orange-100' : 'border-slate-700 bg-slate-800 text-slate-200 hover:border-slate-500')}>
              <span className="block font-semibold">{label}</span><span className="block text-xs text-slate-400">{what}</span>
            </button>
          ))}
        </div>
        <label className="mb-1 block text-sm font-semibold text-slate-200" htmlFor="yt">YouTube link for the stream</label>
        <div className="flex flex-wrap gap-2">
          <input id="yt" className={field + ' max-w-xl'} placeholder={v.youtubeId ? 'Saved: ' + v.youtubeId : 'https://www.youtube.com/watch?v=…'} value={link} onChange={(e) => setLink(e.target.value)} />
          <button type="button" className={btn} disabled={busy !== '' || !link.trim()} onClick={async () => { if (await post('yt', { youtube: link.trim() })) setLink(''); }}>Save link</button>
        </div>
        <p className="mt-2 text-sm text-slate-400">{v.youtubeId ? 'A video is saved. The same link becomes the replay.' : 'No video saved yet. Live and Replay need one.'}</p>
      </div>

      <div className={card}>
        <h2 className="mb-1 text-lg font-semibold text-slate-50">Emails</h2>
        <p className="mb-3 text-sm text-slate-400">{v.mailer ? `The confirmation goes out by itself at sign-up (${t.confirmed} of ${t.signups} sent). These go when you press them, once per person.` : 'Email is not set up on the site, so nothing can be sent.'}</p>
        <div className="flex flex-wrap gap-2">
          {MAILS.map(([kind, label, key]) => (
            <button key={kind} type="button" className={btn} disabled={busy !== '' || !v.mailer || t.signups === 0} onClick={() => send(kind, label)}>
              {busy === 'send-' + kind ? 'Sending…' : label} <span className="font-normal text-slate-400">· {t[key]} of {t.signups} sent</span>
            </button>
          ))}
        </div>
      </div>

      <div className={card}>
        <h2 className="mb-3 text-lg font-semibold text-slate-50">Questions <span className="text-sm font-normal text-slate-400">· most wanted first</span></h2>
        {v.questions.length === 0 ? <p className="text-slate-400">No questions yet.</p> : (
          <ul className="flex flex-col gap-2">
            {v.questions.map((q) => (
              <li key={q.id} className={'flex flex-wrap items-start gap-3 rounded-lg border border-slate-800 p-3 ' + (q.hidden ? 'opacity-50' : '')}>
                <span className="w-10 shrink-0 text-center text-lg font-bold tabular-nums text-slate-50">{q.votes}</span>
                <span className="min-w-0 flex-1"><span className={'block text-slate-100 ' + (q.answered ? 'line-through' : '')}>{q.body}</span><span className="text-xs text-slate-500">{q.name ?? 'Someone'}{q.hidden ? ' · hidden from the page' : ''}{q.answered ? ' · answered' : ''}</span></span>
                <button type="button" className={btn} disabled={busy !== ''} onClick={() => post('q', { question: q.id, answered: !q.answered })}>{q.answered ? 'Not answered' : 'Answered'}</button>
                <button type="button" className={btn} disabled={busy !== ''} onClick={() => post('q', { question: q.id, hidden: !q.hidden })}>{q.hidden ? 'Show' : 'Hide'}</button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className={card}>
        <h2 className="mb-3 text-lg font-semibold text-slate-50">Sign-ups</h2>
        {v.people.length === 0 ? <p className="text-slate-400">Nobody has signed up yet.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-slate-400"><tr><th className="py-2 pr-4 font-medium">Name</th><th className="py-2 pr-4 font-medium">Email</th><th className="py-2 pr-4 font-medium">Business or URL</th><th className="py-2 pr-4 font-medium">Question</th><th className="py-2 pr-4 font-medium">Watched</th><th className="py-2 font-medium">Signed up</th></tr></thead>
              <tbody>
                {v.people.map((p) => (
                  <tr key={p.email} className="border-t border-slate-800 align-top text-slate-200">
                    <td className="py-2 pr-4">{p.name ?? '–'}</td><td className="py-2 pr-4">{p.email}</td><td className="max-w-[16rem] break-words py-2 pr-4">{p.url ?? '–'}</td><td className="max-w-[20rem] break-words py-2 pr-4">{p.question ?? '–'}</td>
                    <td className="py-2 pr-4">{p.live ? 'Live' : p.replay ? 'Replay' : '–'}</td><td className="whitespace-nowrap py-2">{new Date(p.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
