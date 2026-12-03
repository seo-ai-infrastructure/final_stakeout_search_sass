'use client';
import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';

/**
 * The Learning Center: videos from the Stakeout Search YouTube channel on using the tools, local
 * SEO and AI SEO, free for every signed-in account. One plays at the top; the rest are a grid
 * filtered by topic or search. An admin adds, edits, orders and hides videos from this same page.
 */

type Video = { id: string; youtubeId: string; title: string; blurb: string; topic: string; level: string; minutes: string; startOrder: number | null; cta: string; hidden: boolean; sort: number; watched: boolean; isNew: boolean };
type Data = { admin: boolean; topics: Record<string, string>; levels: string[]; ctas: Record<string, { label: string; href: string }>; videos: Video[] };
type Draft = { id?: string; youtube: string; title: string; blurb: string; topic: string; level: string; minutes: string; startOrder: string; cta: string; hidden: boolean; sort: string };

const blank: Draft = { youtube: '', title: '', blurb: '', topic: 'tools', level: 'Beginner', minutes: '', startOrder: '', cta: '', hidden: false, sort: '0' };
const field = 'min-h-[46px] w-full rounded-[10px] border border-slate-700 bg-[#0b1017] px-3 text-[15px] text-slate-100';
const label = 'text-sm font-semibold text-slate-300';
const quiet = 'inline-flex min-h-[46px] items-center justify-center rounded-xl border border-slate-600 bg-[#131a24] px-5 text-[15px] font-semibold text-slate-100 hover:bg-[#1a2330]';
const primary = 'inline-flex min-h-[46px] items-center justify-center rounded-xl bg-[#FF6A28] px-5 text-[15px] font-bold text-[#1a0d05] hover:bg-[#ff7d45] disabled:opacity-60';

async function call<T>(body?: unknown): Promise<T> {
  const r = await fetch('/api/learning', body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { cache: 'no-store' });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((d as { error?: string }).error || 'That did not work. Try again.');
  return d as T;
}

function PlayMark({ size, fill }: { size: number; fill: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={fill} aria-hidden="true">
      <path d="M8 5v14l11-7z" />
    </svg>
  );
}

export default function LearningCenter() {
  const [data, setData] = useState<Data | null>(null);
  const [problem, setProblem] = useState('');
  const [topic, setTopic] = useState('all');
  const [q, setQ] = useState('');
  const [nowId, setNowId] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const load = () => call<Data>().then(setData).catch((e) => setProblem((e as Error).message));
  useEffect(() => {
    load();
  }, []);

  const videos = data?.videos ?? [];
  const path = useMemo(() => videos.filter((v) => v.startOrder && !v.hidden).sort((a, b) => (a.startOrder ?? 0) - (b.startOrder ?? 0)), [videos]);
  const now = videos.find((v) => v.id === nowId) ?? path.find((v) => !v.watched) ?? path[0] ?? videos.find((v) => !v.hidden) ?? videos[0] ?? null;
  const shown = videos.filter((v) => (topic === 'all' || v.topic === topic) && (!q.trim() || (v.title + ' ' + v.blurb).toLowerCase().includes(q.trim().toLowerCase())));
  const count = (t: string) => videos.filter((v) => t === 'all' || v.topic === t).length;

  const play = (id: string) => {
    setNowId(id);
    setPlaying(true);
    document.getElementById('learning-player')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };
  const toggleWatched = async (v: Video) => {
    setData((d) => (d ? { ...d, videos: d.videos.map((x) => (x.id === v.id ? { ...x, watched: !v.watched } : x)) } : d));
    await call({ watched: v.id, on: !v.watched }).catch(() => load());
  };
  const edit = (v: Video) => {
    setFormError('');
    setDraft({ id: v.id, youtube: 'https://youtu.be/' + v.youtubeId, title: v.title, blurb: v.blurb, topic: v.topic, level: v.level, minutes: v.minutes, startOrder: v.startOrder ? String(v.startOrder) : '', cta: v.cta, hidden: v.hidden, sort: String(v.sort) });
  };
  const save = async () => {
    if (!draft) return;
    setSaving(true);
    setFormError('');
    const body = { ...draft, startOrder: draft.startOrder === '' ? null : Number(draft.startOrder), sort: Number(draft.sort) || 0 };
    try {
      await call(draft.id ? { update: draft.id, ...body } : { add: body });
      setDraft(null);
      await load();
    } catch (e) {
      setFormError((e as Error).message);
    }
    setSaving(false);
  };
  const remove = async () => {
    if (!draft?.id) return;
    setSaving(true);
    try {
      await call({ remove: draft.id });
      setDraft(null);
      await load();
    } catch (e) {
      setFormError((e as Error).message);
    }
    setSaving(false);
  };

  const cta = now && data ? data.ctas[now.cta] : undefined;
  const watchedInPath = path.filter((v) => v.watched).length;

  return (
    <div className="mx-auto flex max-w-[1180px] flex-col gap-7 px-6 pb-16 pt-8 text-slate-200">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex min-w-0 flex-[1_1_520px] flex-col gap-2">
          <h1 className="m-0 text-[32px] font-extrabold leading-tight text-slate-50">Learning Center</h1>
          <p className="m-0 max-w-[700px] text-[17px] leading-relaxed text-slate-300">Short videos on using the tools, plus local SEO and AI SEO tutorials and hacks. Every one of them is 100% free with your account.</p>
        </div>
        <div className="flex flex-[0_1_320px] flex-col gap-1.5">
          <label htmlFor="learn-q" className="text-[13.5px] font-semibold text-slate-400">Search the videos</label>
          <input id="learn-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="AI Overview, grid, citations…" className={field} />
        </div>
      </div>

      {problem && <p className="m-0 rounded-xl border border-red-500/40 bg-red-500/10 p-4 text-[15px] text-red-200">{problem}</p>}

      {data && !videos.length && (
        <div className="rounded-2xl border border-slate-800 bg-[#111823] p-8 text-center">
          <h2 className="m-0 text-xl font-bold text-slate-50">The first videos are on their way</h2>
          <p className="m-0 mt-2 text-[15.5px] text-slate-300">{data.admin ? 'Add the first one with the button below.' : 'Check back soon: walkthroughs and tutorials are being recorded now.'}</p>
        </div>
      )}

      {now && (
        <section id="learning-player" className="grid scroll-mt-24 grid-cols-1 items-stretch gap-5 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
          <div className="flex flex-col gap-3">
            <div className="relative aspect-video overflow-hidden rounded-2xl border border-slate-700 bg-black">
              {playing ? (
                <iframe
                  key={now.id}
                  src={`https://www.youtube-nocookie.com/embed/${now.youtubeId}?autoplay=1&rel=0`}
                  title={now.title}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                  referrerPolicy="strict-origin-when-cross-origin"
                  className="absolute inset-0 h-full w-full border-0"
                />
              ) : (
                <button type="button" onClick={() => setPlaying(true)} aria-label={'Play: ' + now.title} className="absolute inset-0 flex h-full w-full items-center justify-center border-0 bg-cover bg-center" style={{ backgroundImage: `url(https://i.ytimg.com/vi/${now.youtubeId}/hqdefault.jpg)` }}>
                  <span className="flex h-[76px] w-[76px] items-center justify-center rounded-full bg-[#FF6A28]"><PlayMark size={30} fill="#1a0d05" /></span>
                  {now.minutes && <span className="absolute bottom-3 right-3 rounded-md bg-black/80 px-2 py-0.5 text-[13px] font-semibold text-slate-100">{now.minutes}</span>}
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2.5 text-[13px]">
              <span className="font-bold text-orange-300">{data?.topics[now.topic]}</span>
              <span className="text-slate-400">{now.level}</span>
              {now.hidden && <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-amber-200">Hidden</span>}
            </div>
            <h2 className="m-0 text-2xl font-extrabold leading-snug text-slate-50">{now.title}</h2>
            {now.blurb && <p className="m-0 text-[15.5px] leading-relaxed text-slate-300">{now.blurb}</p>}
            <div className="flex flex-wrap gap-3">
              {cta && <Link href={cta.href} className={primary + ' no-underline'}>{cta.label}</Link>}
              <button type="button" onClick={() => toggleWatched(now)} aria-pressed={now.watched} className={quiet}>{now.watched ? 'Watched ✓' : 'Mark as watched'}</button>
              {data?.admin && <button type="button" onClick={() => edit(now)} className={quiet}>Edit this video</button>}
            </div>
          </div>
          {path.length > 0 && (
            <div className="flex flex-col gap-3.5 rounded-2xl border border-slate-800 bg-[#111823] p-5">
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="m-0 text-lg font-bold text-slate-50">Start here</h2>
                <span className="text-[13.5px] text-slate-400">{watchedInPath} of {path.length} watched</span>
              </div>
              <div className="h-2 rounded-full bg-slate-800"><div className="h-2 rounded-full bg-green-300" style={{ width: Math.round((watchedInPath / path.length) * 100) + '%' }} /></div>
              {path.map((v, i) => (
                <button key={v.id} type="button" onClick={() => play(v.id)} aria-current={v.id === now.id ? 'true' : undefined} className={'flex min-h-[52px] items-center gap-3 rounded-[10px] border px-2.5 py-2 text-left text-slate-100 ' + (v.id === now.id ? 'border-[#FF6A28] bg-[#1a120c]' : 'border-transparent hover:bg-slate-800/50')}>
                  <span className={'flex h-[26px] w-[26px] flex-none items-center justify-center rounded-full border text-[13px] font-bold ' + (v.watched ? 'border-green-300 bg-green-300 text-green-950' : 'border-slate-600 text-slate-300')}>{v.watched ? '✓' : i + 1}</span>
                  <span className="min-w-0 flex-auto text-[14.5px] font-semibold leading-snug">{v.title}</span>
                  {v.minutes && <span className="flex-none text-[13px] text-slate-400">{v.minutes}</span>}
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {videos.length > 0 && (
        <div role="group" aria-label="Filter by topic" className="flex flex-wrap gap-2.5">
          {['all', ...Object.keys(data?.topics ?? {})].map((t) => (
            <button key={t} type="button" onClick={() => setTopic(t)} aria-pressed={topic === t} className={'min-h-[44px] rounded-full px-4 text-[14.5px] font-semibold ' + (topic === t ? 'bg-[#FF6A28] text-[#1a0d05]' : 'border border-slate-700 bg-[#111823] text-slate-200 hover:bg-slate-800')}>
              {t === 'all' ? 'All' : data?.topics[t]} <span className="font-medium opacity-75">{count(t)}</span>
            </button>
          ))}
        </div>
      )}

      {videos.length > 0 && !shown.length && <p className="m-0 text-[15px] text-slate-400">No videos match that yet.</p>}

      <div className="grid grid-cols-1 gap-[18px] sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((v) => (
          <button key={v.id} type="button" onClick={() => play(v.id)} className={'flex flex-col gap-2.5 rounded-2xl border bg-[#111823] p-3.5 text-left text-slate-200 hover:border-slate-600 ' + (v.hidden ? 'border-amber-500/40 opacity-70' : 'border-slate-800')}>
            <span className="relative flex aspect-video items-center justify-center rounded-[10px] border border-slate-800 bg-black bg-cover bg-center" style={{ backgroundImage: `url(https://i.ytimg.com/vi/${v.youtubeId}/mqdefault.jpg)` }}>
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-black/70"><PlayMark size={22} fill="#f1f5f9" /></span>
              {v.minutes && <span className="absolute bottom-2 right-2 rounded-md bg-black/80 px-1.5 py-0.5 text-[12.5px] font-semibold text-slate-100">{v.minutes}</span>}
              {v.isNew && <span className="absolute left-2 top-2 rounded-full bg-orange-300 px-2 py-0.5 text-xs font-bold text-[#1a0d05]">New</span>}
              {v.watched && <span className="absolute right-2 top-2 rounded-full bg-green-300 px-2 py-0.5 text-xs font-bold text-green-950">Watched</span>}
            </span>
            <span className="flex items-center justify-between gap-2 text-[13px]">
              <span className="font-bold text-orange-300">{data?.topics[v.topic]}</span>
              <span className="text-slate-400">{v.hidden ? 'Hidden' : v.level}</span>
            </span>
            <span className="text-[17px] font-bold leading-snug text-slate-50">{v.title}</span>
            {v.blurb && <span className="text-[14.5px] leading-normal text-slate-300">{v.blurb}</span>}
          </button>
        ))}
      </div>

      <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-[#111823] p-[22px]">
        <div className="flex min-w-0 flex-[1_1_520px] flex-col gap-1.5">
          <h2 className="m-0 text-[19px] font-bold text-slate-50">Want a video on something that isn’t here?</h2>
          <p className="m-0 text-[15px] leading-relaxed text-slate-300">Tell us what you’re stuck on. The most requested topics get recorded next.</p>
        </div>
        <a href="mailto:support@stakeoutsearch.com?subject=Learning%20Center%20video%20request" className={quiet + ' no-underline'}>Request a video</a>
      </section>

      {data?.admin && (
        <section className="flex flex-col gap-4 rounded-2xl border border-slate-700 bg-[#0f141c] p-[22px]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="m-0 text-[19px] font-bold text-slate-50">Manage videos <span className="ml-2 rounded-full border border-slate-600 px-2 py-0.5 text-xs font-semibold text-slate-300">Admin only</span></h2>
            {!draft && <button type="button" onClick={() => { setFormError(''); setDraft({ ...blank }); }} className={primary}>Add a video</button>}
          </div>
          {!draft && <p className="m-0 text-[14.5px] text-slate-400">To change a video, play it and press “Edit this video”. Hidden videos show only to you.</p>}
          {draft && (
            <div className="flex flex-col gap-4">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <div className="flex flex-col gap-1.5"><label htmlFor="lv-yt" className={label}>YouTube link</label><input id="lv-yt" value={draft.youtube} onChange={(e) => setDraft({ ...draft, youtube: e.target.value })} placeholder="https://youtu.be/…" className={field} /></div>
                <div className="flex flex-col gap-1.5"><label htmlFor="lv-title" className={label}>Title</label><input id="lv-title" value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} maxLength={120} className={field} /></div>
                <div className="flex flex-col gap-1.5 md:col-span-2"><label htmlFor="lv-blurb" className={label}>One-line description</label><input id="lv-blurb" value={draft.blurb} onChange={(e) => setDraft({ ...draft, blurb: e.target.value })} maxLength={240} className={field} /></div>
                <div className="flex flex-col gap-1.5"><label htmlFor="lv-topic" className={label}>Topic</label><select id="lv-topic" value={draft.topic} onChange={(e) => setDraft({ ...draft, topic: e.target.value })} className={field}>{Object.entries(data.topics).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></div>
                <div className="flex flex-col gap-1.5"><label htmlFor="lv-level" className={label}>Level</label><select id="lv-level" value={draft.level} onChange={(e) => setDraft({ ...draft, level: e.target.value })} className={field}>{data.levels.map((l) => <option key={l}>{l}</option>)}</select></div>
                <div className="flex flex-col gap-1.5"><label htmlFor="lv-min" className={label}>Length (like 6:10, optional)</label><input id="lv-min" value={draft.minutes} onChange={(e) => setDraft({ ...draft, minutes: e.target.value })} placeholder="6:10" className={field} /></div>
                <div className="flex flex-col gap-1.5"><label htmlFor="lv-cta" className={label}>Button under the video</label><select id="lv-cta" value={draft.cta} onChange={(e) => setDraft({ ...draft, cta: e.target.value })} className={field}><option value="">No button</option>{Object.entries(data.ctas).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></div>
                <div className="flex flex-col gap-1.5"><label htmlFor="lv-start" className={label}>Place in “Start here” (1, 2, 3… or leave empty)</label><input id="lv-start" inputMode="numeric" value={draft.startOrder} onChange={(e) => setDraft({ ...draft, startOrder: e.target.value.replace(/\D/g, '') })} className={field} /></div>
                <div className="flex flex-col gap-1.5"><label htmlFor="lv-sort" className={label}>Order in the grid (lower shows first)</label><input id="lv-sort" inputMode="numeric" value={draft.sort} onChange={(e) => setDraft({ ...draft, sort: e.target.value.replace(/\D/g, '') })} className={field} /></div>
              </div>
              <label className="flex min-h-[44px] items-center gap-2.5 text-[15px] text-slate-200"><input type="checkbox" checked={draft.hidden} onChange={(e) => setDraft({ ...draft, hidden: e.target.checked })} className="h-5 w-5" />Hidden (only admins see it)</label>
              {formError && <p className="m-0 text-[14.5px] text-red-300">{formError}</p>}
              <div className="flex flex-wrap gap-3">
                <button type="button" onClick={save} disabled={saving} className={primary}>{saving ? 'Saving…' : draft.id ? 'Save changes' : 'Add video'}</button>
                <button type="button" onClick={() => setDraft(null)} className={quiet}>Cancel</button>
                {draft.id && <button type="button" onClick={remove} disabled={saving} className="inline-flex min-h-[46px] items-center justify-center rounded-xl border border-red-500/50 px-5 text-[15px] font-semibold text-red-200 hover:bg-red-500/10">Delete video</button>}
              </div>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
