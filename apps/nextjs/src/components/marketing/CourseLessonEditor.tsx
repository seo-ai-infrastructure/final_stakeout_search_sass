'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Bold, Check, ChevronDown, Eye, FileText, Heading2, Link as LinkIcon, List, Loader2, Pencil, Plus, Save, Settings2, Trash2, Upload, X } from 'lucide-react';
import { COURSE_FILE_ACCEPT, COURSE_FILE_TYPES, MAX_COURSE_DESCRIPTION, MAX_COURSE_FILE_BYTES, MAX_COURSE_RESOURCES, type CourseLesson, type CourseResource, type CourseView } from '@/lib/courseContent';
import CourseDescription, { LessonResources, resourceSize, resourceType } from './CourseDescription';

type Draft = { youtube: string; description: string; resources: CourseResource[]; revision: string | null };
type UploadProgress = { lesson: number; name: string; percent: number; index: number; total: number };
const field = 'w-full rounded-lg border border-white/[0.14] bg-[#0B0F16] px-3.5 py-2.5 text-[15px] text-[#F4F5F7] outline-none transition-colors placeholder:text-[#69778A] focus:border-[#FF9E70] focus:ring-1 focus:ring-[#FF9E70]/30 disabled:opacity-60';
const button = 'inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg border border-white/[0.14] px-3 text-sm font-semibold text-[#D9E0EA] hover:border-white/30 hover:bg-white/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF9E70] disabled:cursor-not-allowed disabled:opacity-40';
const iconButton = 'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-white/[0.12] text-[#B6BEC9] hover:bg-white/5 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#FF9E70] disabled:cursor-not-allowed disabled:opacity-30';

function draftOf(lesson: CourseLesson): Draft {
  return { youtube: lesson.youtubeId ? 'https://youtu.be/' + lesson.youtubeId : '', description: lesson.description ?? lesson.blurb, resources: lesson.resources ?? [], revision: lesson.revision ?? null };
}

function changed(a: Draft, b: Draft) {
  return a.youtube !== b.youtube || a.description !== b.description || JSON.stringify(a.resources) !== JSON.stringify(b.resources);
}

async function json<T>(url: string, body: Record<string, unknown>): Promise<T> {
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof data.error === 'string' ? data.error : 'The change could not be saved. Please try again.');
  return data as T;
}

/** Isolated from the editor so uploads can report progress without changing the lesson until Save. */
async function uploadFile(lesson: number, file: File, onProgress: (percent: number) => void, onRequest: (xhr: XMLHttpRequest | null) => void) {
  const started = await json<{ uploadId: string; uploadUrl: string; headers: Record<string, string> }>('/api/course/resources', { lesson, filename: file.name, size: file.size, contentType: file.type });
  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    onRequest(xhr);
    xhr.open('PUT', started.uploadUrl);
    xhr.timeout = 10 * 60 * 1000;
    for (const [name, value] of Object.entries(started.headers ?? {})) xhr.setRequestHeader(name, value);
    xhr.upload.onprogress = (event) => { if (event.lengthComputable) onProgress(Math.round(event.loaded * 100 / event.total)); };
    xhr.onload = () => { onRequest(null); if (xhr.status >= 200 && xhr.status < 300) resolve(); else reject(new Error('The file upload failed. Your other lesson changes are still here. Try this file again.')); };
    xhr.onerror = () => { onRequest(null); reject(new Error('The file could not reach storage. Check your connection and try again.')); };
    xhr.ontimeout = () => { onRequest(null); reject(new Error('The file upload timed out. Please try again.')); };
    xhr.onabort = () => { onRequest(null); reject(new Error('Upload canceled.')); };
    xhr.send(file);
  });
  return json<CourseResource>('/api/course/resources', { lesson, complete: started.uploadId });
}

export default function CourseLessonEditor({ lessons, initialLesson = 1, onSaved }: { lessons: CourseLesson[]; initialLesson?: number; onSaved: (view: CourseView) => void }) {
  const [selected, setSelected] = useState(initialLesson);
  const [drafts, setDrafts] = useState<Record<number, Draft>>({});
  const [preview, setPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<UploadProgress | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [showLink, setShowLink] = useState(false);
  const [linkTitle, setLinkTitle] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const descriptionRef = useRef<HTMLTextAreaElement>(null);
  const uploadRef = useRef<HTMLInputElement>(null);
  const replaceRef = useRef<HTMLInputElement>(null);
  const replaceId = useRef<string | null>(null);
  const xhrRef = useRef<XMLHttpRequest | null>(null);
  const lesson = lessons.find((l) => l.n === selected) ?? lessons[0];
  const draft: Draft = lesson ? drafts[lesson.n] ?? draftOf(lesson) : { youtube: '', description: '', resources: [], revision: null };
  const dirtyLessons = lessons.filter((l) => drafts[l.n] && changed(drafts[l.n], draftOf(l))).length;
  const dirty = Boolean(lesson && changed(draft, draftOf(lesson)));
  const working = saving || Boolean(uploading);

  useEffect(() => {
    if (!dirtyLessons && !uploading) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirtyLessons, uploading]);

  useEffect(() => () => { xhrRef.current?.abort(); }, []);

  if (!lesson) return null;

  function update(patch: Partial<Draft>) {
    setDrafts((all) => ({ ...all, [lesson.n]: { ...(all[lesson.n] ?? draftOf(lesson)), ...patch } }));
    setMessage('');
  }

  function changeResource(id: string, patch: Partial<CourseResource>) {
    update({ resources: draft.resources.map((resource) => resource.id === id ? { ...resource, ...patch } : resource) });
  }

  function moveResource(index: number, direction: -1 | 1) {
    const next = [...draft.resources];
    [next[index], next[index + direction]] = [next[index + direction], next[index]];
    update({ resources: next });
  }

  function format(kind: 'heading' | 'bold' | 'list' | 'link') {
    const area = descriptionRef.current;
    if (!area) return;
    const start = area.selectionStart, end = area.selectionEnd;
    const selection = draft.description.slice(start, end);
    let insert = '';
    if (kind === 'bold') insert = '**' + (selection || 'bold text') + '**';
    if (kind === 'link') insert = '[' + (selection || 'link text') + '](https://example.com)';
    if (kind === 'heading') insert = (start && draft.description[start - 1] !== '\n' ? '\n' : '') + '## ' + (selection || 'Heading') + '\n';
    if (kind === 'list') insert = (start && draft.description[start - 1] !== '\n' ? '\n' : '') + (selection || 'List item').split('\n').map((line) => '- ' + line).join('\n') + '\n';
    update({ description: draft.description.slice(0, start) + insert + draft.description.slice(end) });
    requestAnimationFrame(() => { area.focus(); area.setSelectionRange(start, start + insert.length); });
  }

  function addLink() {
    setError('');
    if (!linkTitle.trim()) { setError('Give the resource a name.'); return; }
    if (draft.resources.length >= MAX_COURSE_RESOURCES) { setError('Each lesson can have up to ' + MAX_COURSE_RESOURCES + ' resources.'); return; }
    let url: URL;
    try { url = new URL(linkUrl.trim()); } catch { setError('Enter a complete https:// link.'); return; }
    if (url.protocol !== 'https:' || url.username || url.password) { setError('Use an https:// link without a username or password.'); return; }
    update({ resources: [...draft.resources, { id: crypto.randomUUID(), kind: 'link', title: linkTitle.trim(), url: url.href }] });
    setLinkTitle(''); setLinkUrl(''); setShowLink(false);
  }

  async function upload(files: FileList | null, replacing?: string | null) {
    if (!files?.length || working) return;
    const picked = Array.from(files);
    const n = lesson.n;
    const base = draft;
    setError(''); setMessage('');
    if (base.resources.length + picked.length - (replacing ? 1 : 0) > MAX_COURSE_RESOURCES) { setError('Each lesson can have up to ' + MAX_COURSE_RESOURCES + ' resources.'); return; }
    for (const file of picked) {
      if (!file.size) { setError(file.name + ' is empty. Choose a file with content.'); return; }
      if (file.size > MAX_COURSE_FILE_BYTES) { setError(file.name + ' is too large. The limit is ' + resourceSize(MAX_COURSE_FILE_BYTES) + ' per file.'); return; }
      const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
      if (!Object.prototype.hasOwnProperty.call(COURSE_FILE_TYPES, extension)) { setError(file.name + ' is not a supported file type. Choose a document, spreadsheet, presentation, ZIP or image.'); return; }
    }
    let added = 0;
    const failures: string[] = [];
    for (const [index, file] of picked.entries()) {
      setUploading({ lesson: n, name: file.name, percent: 0, index: index + 1, total: picked.length });
      try {
        const resource = await uploadFile(n, file, (percent) => setUploading({ lesson: n, name: file.name, percent, index: index + 1, total: picked.length }), (xhr) => { xhrRef.current = xhr; });
        setDrafts((all) => {
          const next = all[n] ?? base;
          const old = replacing ? next.resources.find((r) => r.id === replacing) : undefined;
          return { ...all, [n]: { ...next, resources: replacing ? next.resources.map((r) => r.id === replacing ? { ...resource, title: old?.title ?? resource.title } : r) : [...next.resources, resource] } };
        });
        added++;
      } catch (e) { failures.push(file.name + ': ' + (e as Error).message); }
    }
    setUploading(null);
    if (added) setMessage((replacing ? 'Replacement ready.' : added + (added === 1 ? ' file added.' : ' files added.')) + ' Save this lesson to publish the changes.');
    if (failures.length) setError(failures.join(' '));
  }

  async function save() {
    if (working) return;
    setError(''); setMessage('');
    if (draft.resources.some((resource) => !resource.title.trim())) { setError('Give every resource a display name before saving.'); return; }
    setSaving(true);
    const n = lesson.n;
    try {
      const view = await json<CourseView>('/api/course', { lesson: n, ...draft, youtube: draft.youtube.trim(), resources: draft.resources.map((r) => ({ ...r, title: r.title.trim() })) });
      const saved = view.lessons.find((l) => l.n === n);
      onSaved(view);
      setDrafts((all) => { const next = { ...all }; if (saved) next[n] = draftOf(saved); else delete next[n]; return next; });
      setMessage('Lesson ' + n + ' saved. Your students can see the update now.');
    } catch (e) { setError((e as Error).message); }
    finally { setSaving(false); }
  }

  return (
    <section aria-labelledby="course-editor-title" className="overflow-hidden rounded-2xl border border-[#FF6A28]/30 bg-[#111722] shadow-[0_16px_60px_-28px_rgba(0,0,0,0.7)]">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.1] bg-[#FF6A28]/[0.04] px-5 py-5 sm:px-6">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#FF6A28]/20 bg-[#FF6A28]/10 text-[#FF9E70]"><Settings2 size={20} aria-hidden="true" /></span>
          <div><p className="mb-1 text-[11px] font-bold uppercase tracking-[0.13em] text-[#FF9E70]">Admin only</p><h2 id="course-editor-title" className="text-xl font-bold leading-tight">Lesson editor</h2><p className="mt-1 text-sm text-[#9AA6B6]">Manage each video, its description and its resources.</p></div>
        </div>
        {dirtyLessons > 0 && <span className="rounded-full border border-amber-300/20 bg-amber-300/5 px-3 py-1.5 text-xs font-semibold text-amber-200">{dirtyLessons} unsaved {dirtyLessons === 1 ? 'lesson' : 'lessons'}</span>}
      </div>

      <div className="p-5 sm:p-6">
        <label htmlFor="course-editor-lesson" className="mb-2 block text-sm font-semibold">Choose a lesson</label>
        <div className="relative">
          <select id="course-editor-lesson" value={lesson.n} disabled={working} onChange={(event) => { setSelected(Number(event.target.value)); setError(''); setMessage(''); setPreview(false); setShowLink(false); }} className={field + ' min-h-[48px] appearance-none pr-10'}>
            {lessons.map((item) => <option key={item.n} value={item.n}>{item.n}. {item.title}{drafts[item.n] && changed(drafts[item.n], draftOf(item)) ? ' · Unsaved' : ''}</option>)}
          </select>
          <ChevronDown size={18} aria-hidden="true" className="pointer-events-none absolute right-3 top-3.5 text-[#9AA6B6]" />
        </div>
        <p className="mt-2 text-xs text-[#9AA6B6]">You can switch lessons without losing your unsaved work. Save each lesson when it is ready.</p>

        <div className="mt-6">
          <label htmlFor="course-editor-youtube" className="mb-2 block text-sm font-semibold">YouTube video link</label>
          <input id="course-editor-youtube" type="url" value={draft.youtube} onChange={(event) => update({ youtube: event.target.value })} disabled={working} placeholder="https://youtu.be/…" autoComplete="off" className={field} aria-describedby="course-editor-video-help" />
          <p id="course-editor-video-help" className="mt-2 text-xs text-[#9AA6B6]">Paste a YouTube link. Clear it and save to show “Coming soon” for this lesson.</p>
        </div>

        <div className="mt-6">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
            <label htmlFor="course-editor-description" className="text-sm font-semibold">Description below the video</label>
            <div className="flex rounded-lg border border-white/[0.12] bg-[#0B0F16] p-1" aria-label="Description view">
              <button type="button" aria-pressed={!preview} onClick={() => setPreview(false)} className={'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#FF9E70] ' + (!preview ? 'bg-white/10 text-white' : 'text-[#9AA6B6]')}><Pencil size={13} aria-hidden="true" />Edit</button>
              <button type="button" aria-pressed={preview} onClick={() => setPreview(true)} className={'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#FF9E70] ' + (preview ? 'bg-white/10 text-white' : 'text-[#9AA6B6]')}><Eye size={14} aria-hidden="true" />Preview</button>
            </div>
          </div>
          {preview ? (
            <div className="min-h-[250px] rounded-xl border border-white/[0.12] bg-[#0B0F16] p-5">
              <p className="mb-4 text-[11px] font-bold uppercase tracking-[0.12em] text-[#9AA6B6]">Student preview · Lesson {lesson.n}</p>
              {draft.description.trim() ? <CourseDescription text={draft.description} /> : <p className="text-sm text-[#9AA6B6]">No description added.</p>}
              <LessonResources lesson={lesson.n} resources={draft.resources} preview />
            </div>
          ) : (
            <div className="overflow-hidden rounded-xl border border-white/[0.14] focus-within:border-[#FF9E70]">
              <div className="flex flex-wrap items-center gap-1 border-b border-white/[0.1] px-2 py-2" role="toolbar" aria-label="Description formatting">
                <button type="button" onClick={() => format('heading')} disabled={working} className={button + ' !min-h-[34px] !border-0 !px-2.5'} title="Add heading"><Heading2 size={17} aria-hidden="true" /><span className="sr-only">Add heading</span></button>
                <button type="button" onClick={() => format('bold')} disabled={working} className={button + ' !min-h-[34px] !border-0 !px-2.5'} title="Bold text"><Bold size={16} aria-hidden="true" /><span className="sr-only">Bold text</span></button>
                <button type="button" onClick={() => format('list')} disabled={working} className={button + ' !min-h-[34px] !border-0 !px-2.5'} title="Add bullet list"><List size={18} aria-hidden="true" /><span className="sr-only">Add bullet list</span></button>
                <button type="button" onClick={() => format('link')} disabled={working} className={button + ' !min-h-[34px] !border-0 !px-2.5'} title="Add link"><LinkIcon size={16} aria-hidden="true" /><span className="sr-only">Add link</span></button>
                <span className="ml-auto px-2 text-[11px] text-[#9AA6B6]">Headings · Bold · Lists · Links</span>
              </div>
              <textarea ref={descriptionRef} id="course-editor-description" value={draft.description} onChange={(event) => update({ description: event.target.value })} disabled={working} rows={9} maxLength={MAX_COURSE_DESCRIPTION} className="block min-h-[230px] w-full resize-y border-0 bg-[#0B0F16] p-4 text-[15px] leading-relaxed text-[#F4F5F7] outline-none placeholder:text-[#69778A] disabled:opacity-60" placeholder="Explain this lesson, add action steps, and point students to the resources below." />
            </div>
          )}
        </div>

        <div className="mt-7">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div><h3 className="text-sm font-semibold">Lesson resources <span className="ml-1 text-xs font-normal text-[#9AA6B6]">{draft.resources.length}/{MAX_COURSE_RESOURCES}</span></h3><p className="mt-1 text-xs text-[#9AA6B6]">SOPs, workbooks, spreadsheets and useful links for this lesson.</p></div>
            <button type="button" onClick={() => setShowLink(!showLink)} disabled={working || draft.resources.length >= MAX_COURSE_RESOURCES} className={button}><LinkIcon size={14} aria-hidden="true" />Add link</button>
          </div>

          <input ref={uploadRef} type="file" multiple accept={COURSE_FILE_ACCEPT} className="hidden" tabIndex={-1} onChange={(event) => { void upload(event.target.files); event.target.value = ''; }} />
          <input ref={replaceRef} type="file" accept={COURSE_FILE_ACCEPT} className="hidden" tabIndex={-1} onChange={(event) => { void upload(event.target.files, replaceId.current); event.target.value = ''; replaceId.current = null; }} />
          <button type="button" onClick={() => uploadRef.current?.click()} disabled={working || draft.resources.length >= MAX_COURSE_RESOURCES} className="flex w-full flex-col items-center gap-2 rounded-xl border border-dashed border-white/20 bg-[#0B0F16] px-5 py-6 text-center transition-colors hover:border-[#FF9E70]/70 hover:bg-[#FF6A28]/[0.03] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF9E70] disabled:cursor-not-allowed disabled:opacity-50">
            <Upload size={22} aria-hidden="true" className="text-[#FF9E70]" /><span className="text-sm font-semibold">Choose files to upload</span><span className="text-xs leading-relaxed text-[#9AA6B6]">PDF, Word, Excel, PowerPoint, CSV, text, ZIP and images<br />Up to {resourceSize(MAX_COURSE_FILE_BYTES)} per file</span>
          </button>

          {uploading && <div role="status" aria-live="polite" className="mt-3 rounded-lg border border-[#FF6A28]/25 bg-[#FF6A28]/5 p-3.5"><div className="mb-2 flex items-center gap-2 text-sm"><Loader2 size={15} aria-hidden="true" className="shrink-0 animate-spin text-[#FF9E70]" /><span className="min-w-0 flex-1 truncate">{uploading.percent === 100 ? 'Finishing ' : 'Uploading '}{uploading.name}</span><span className="shrink-0 text-xs text-[#B6BEC9]">{uploading.index}/{uploading.total} · {uploading.percent}%</span></div><progress className="block h-1.5 w-full accent-[#FF6A28]" value={uploading.percent} max={100} aria-label={'Uploading ' + uploading.name} /></div>}

          {showLink && <div className="mt-3 rounded-xl border border-white/[0.14] bg-[#0B0F16] p-4"><div className="mb-3 flex items-center justify-between gap-2"><h4 className="text-sm font-semibold">Add an online resource</h4><button type="button" onClick={() => setShowLink(false)} className={iconButton} aria-label="Close link form"><X size={16} /></button></div><label htmlFor="course-resource-link-name" className="mb-1.5 block text-xs font-semibold text-[#B6BEC9]">Display name</label><input id="course-resource-link-name" value={linkTitle} onChange={(event) => setLinkTitle(event.target.value)} maxLength={160} placeholder="Implementation spreadsheet" className={field} disabled={working} /><label htmlFor="course-resource-link-url" className="mb-1.5 mt-3 block text-xs font-semibold text-[#B6BEC9]">Resource URL</label><input id="course-resource-link-url" value={linkUrl} onChange={(event) => setLinkUrl(event.target.value)} type="url" placeholder="https://docs.google.com/…" className={field} disabled={working} /><button type="button" onClick={addLink} disabled={working} className={button + ' mt-3'}><Plus size={15} aria-hidden="true" />Add resource</button></div>}

          {draft.resources.length > 0 && <ol className="mt-4 space-y-3">{draft.resources.map((resource, index) => <li key={resource.id} className="rounded-xl border border-white/[0.1] bg-[#0B0F16] p-3.5"><div className="flex items-start gap-3"><span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/5 text-[#FF9E70]">{resource.kind === 'link' ? <LinkIcon size={17} aria-hidden="true" /> : <FileText size={18} aria-hidden="true" />}</span><div className="min-w-0 flex-1"><label htmlFor={'course-resource-name-' + resource.id} className="sr-only">Display name for resource {index + 1}</label><input id={'course-resource-name-' + resource.id} value={resource.title} onChange={(event) => changeResource(resource.id, { title: event.target.value })} disabled={working} maxLength={160} className={field + ' !px-2.5 !py-1.5 !text-sm'} /><p className="mt-1.5 break-all text-xs text-[#9AA6B6]">{resourceType(resource)}{resource.size ? ' · ' + resourceSize(resource.size) : ''}{resource.filename ? ' · ' + resource.filename : ''}</p>{resource.kind === 'link' && <><label htmlFor={'course-resource-url-' + resource.id} className="sr-only">URL for resource {index + 1}</label><input id={'course-resource-url-' + resource.id} value={resource.url ?? ''} onChange={(event) => changeResource(resource.id, { url: event.target.value })} disabled={working} type="url" className={field + ' mt-2 !px-2.5 !py-1.5 !text-xs'} /></>}</div></div><div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.08] pt-3"><div className="flex gap-1.5"><button type="button" onClick={() => moveResource(index, -1)} disabled={working || index === 0} className={iconButton} aria-label={'Move ' + resource.title + ' up'}><ArrowUp size={15} /></button><button type="button" onClick={() => moveResource(index, 1)} disabled={working || index === draft.resources.length - 1} className={iconButton} aria-label={'Move ' + resource.title + ' down'}><ArrowDown size={15} /></button></div><div className="flex gap-2">{resource.kind === 'file' && <button type="button" disabled={working} onClick={() => { replaceId.current = resource.id; replaceRef.current?.click(); }} className={button + ' !min-h-9 !text-xs'}><Upload size={13} aria-hidden="true" />Replace</button>}<button type="button" onClick={() => update({ resources: draft.resources.filter((r) => r.id !== resource.id) })} disabled={working} className={button + ' !min-h-9 !text-xs hover:!border-rose-400/40 hover:!text-rose-200'} aria-label={'Remove ' + resource.title}><Trash2 size={13} aria-hidden="true" />Remove</button></div></div></li>)}</ol>}
          <p className="mt-3 text-xs leading-relaxed text-[#9AA6B6]">Resources appear under this lesson when you save. Downloads follow the course’s access rules.</p>
        </div>

        {error && <p role="alert" className="mt-5 rounded-lg border border-rose-400/30 bg-rose-400/10 p-3.5 text-sm leading-relaxed text-rose-100">{error}</p>}
        {message && <p role="status" className="mt-5 flex items-start gap-2 rounded-lg border border-emerald-400/20 bg-emerald-400/5 p-3.5 text-sm leading-relaxed text-emerald-100"><Check size={17} aria-hidden="true" className="mt-0.5 shrink-0" />{message}</p>}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.1] bg-[#0B0F16]/50 px-5 py-4 sm:px-6"><p className="text-xs text-[#9AA6B6]">{dirty ? 'This lesson has unsaved changes.' : 'You are viewing the saved lesson.'}</p><div className="flex flex-wrap gap-2"><button type="button" disabled={!dirty || working} onClick={() => { setDrafts((all) => { const next = { ...all }; delete next[lesson.n]; return next; }); setMessage('Changes discarded for this lesson.'); setError(''); }} className={button}>Discard changes</button><button type="button" onClick={save} disabled={!dirty || working} className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#FF6A28] px-5 text-sm font-bold text-[#1a0d05] hover:bg-[#ff7d45] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF9E70] disabled:cursor-not-allowed disabled:opacity-45">{saving ? <Loader2 size={16} aria-hidden="true" className="animate-spin" /> : <Save size={16} aria-hidden="true" />}{saving ? 'Saving…' : 'Save lesson ' + lesson.n}</button></div></div>
    </section>
  );
}
