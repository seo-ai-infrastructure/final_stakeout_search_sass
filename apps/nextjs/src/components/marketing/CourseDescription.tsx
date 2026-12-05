import { Fragment, type ReactNode } from 'react';
import { Download, ExternalLink, FileText, FolderOpen } from 'lucide-react';
import type { CourseResource } from '@/lib/courseContent';

/** The description supports a small text format. All text is escaped by React; HTML is never rendered. */
function inline(text: string): ReactNode[] {
  const out: ReactNode[] = [];
  const tokens = /\*\*([^*\n]+)\*\*|\[([^\]\n]+)\]\((https:\/\/[^\s)]+)\)/g;
  let last = 0;
  for (const match of text.matchAll(tokens)) {
    const at = match.index ?? 0;
    if (at > last) out.push(text.slice(last, at));
    if (match[1]) {
      out.push(<strong key={at} className="font-semibold text-[#F4F5F7]">{match[1]}</strong>);
    } else {
      let href: string | null = null;
      try {
        const url = new URL(match[3]);
        if (url.protocol === 'https:' && !url.username && !url.password) href = url.href;
      } catch {}
      out.push(href ? <a key={at} href={href} target="_blank" rel="noopener noreferrer" className="text-[#FDBA74] underline underline-offset-4 hover:text-[#FFD4A6]">{match[2]}</a> : match[0]);
    }
    last = at + match[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function lines(text: string) {
  return text.split('\n').map((line, i) => <Fragment key={i}>{i > 0 && <br />}{inline(line)}</Fragment>);
}

export default function CourseDescription({ text, className = '' }: { text: string; className?: string }) {
  const source = text.replace(/\r\n?/g, '\n').split('\n');
  const blocks: ReactNode[] = [];
  let i = 0;
  while (i < source.length) {
    if (!source[i].trim()) { i++; continue; }
    const heading = /^(#{1,3})\s+(.+)$/.exec(source[i]);
    if (heading) {
      blocks.push(<h3 key={i} className={'font-bold leading-snug text-[#F4F5F7] ' + (heading[1].length === 1 ? 'text-xl' : 'text-lg')}>{inline(heading[2])}</h3>);
      i++;
      continue;
    }
    const list = /^\s*(?:([-*])|(\d+)[.)])\s+(.+)$/.exec(source[i]);
    if (list) {
      const ordered = Boolean(list[2]);
      const start = i;
      const items: ReactNode[] = [];
      while (i < source.length) {
        const item = /^\s*(?:([-*])|(\d+)[.)])\s+(.+)$/.exec(source[i]);
        if (!item || Boolean(item[2]) !== ordered) break;
        items.push(<li key={i}>{inline(item[3])}</li>);
        i++;
      }
      blocks.push(ordered ? <ol key={start} start={Number(list[2])} className="list-decimal space-y-1.5 pl-6 marker:text-[#FF9E70]">{items}</ol> : <ul key={start} className="list-disc space-y-1.5 pl-6 marker:text-[#FF9E70]">{items}</ul>);
      continue;
    }
    const start = i;
    const paragraph: string[] = [];
    while (i < source.length && source[i].trim() && !/^(#{1,3})\s+(.+)$/.test(source[i]) && !/^\s*(?:[-*]|\d+[.)])\s+(.+)$/.test(source[i])) paragraph.push(source[i++]);
    blocks.push(<p key={start}>{lines(paragraph.join('\n'))}</p>);
  }
  return <div className={'space-y-4 break-words text-base leading-[1.7] text-[#B6BEC9] ' + className}>{blocks}</div>;
}

export function resourceSize(size?: number) {
  if (!size) return '';
  return size < 1024 * 1024 ? Math.max(1, Math.round(size / 1024)) + ' KB' : (size / (1024 * 1024)).toFixed(size < 10 * 1024 * 1024 ? 1 : 0) + ' MB';
}

export function resourceType(resource: CourseResource) {
  if (resource.kind === 'link') return 'Online resource';
  const extension = resource.filename?.split('.').pop();
  return extension && extension.length <= 8 ? extension.toUpperCase() : 'File';
}

export function LessonResources({ lesson, resources, preview = false }: { lesson: number; resources: CourseResource[]; preview?: boolean }) {
  if (!resources.length) return null;
  return (
    <section aria-label="Lesson resources" className="mt-6 rounded-xl border border-white/[0.12] bg-[#111722] p-5">
      <div className="mb-4 flex items-center gap-2.5">
        <FolderOpen size={19} aria-hidden="true" className="text-[#FF9E70]" />
        <h3 className="text-[17px] font-bold text-[#F4F5F7]">Lesson resources</h3>
        <span className="ml-auto rounded-md bg-white/5 px-2 py-0.5 text-xs font-semibold text-[#B6BEC9]">{resources.length}</span>
      </div>
      <ul className="space-y-2">
        {resources.map((resource) => {
          const content = <>
            <FileText size={19} aria-hidden="true" className="mt-0.5 shrink-0 text-[#FF9E70]" />
            <span className="min-w-0 flex-1"><span className="block break-words text-[15px] font-semibold leading-snug text-[#F4F5F7]">{resource.title}</span><span className="mt-1 block text-xs text-[#9AA6B6]">{resourceType(resource)}{resource.size ? ' · ' + resourceSize(resource.size) : ''}</span></span>
            {resource.kind === 'link' ? <ExternalLink size={17} aria-hidden="true" className="shrink-0 text-[#B6BEC9]" /> : <Download size={17} aria-hidden="true" className="shrink-0 text-[#B6BEC9]" />}
          </>;
          const cls = 'flex items-start gap-3 rounded-lg border border-white/[0.08] bg-[#0B0F16] px-3.5 py-3';
          return <li key={resource.id}>{preview ? <div className={cls}>{content}</div> : <a href={'/api/course/resources/' + encodeURIComponent(resource.id) + '?lesson=' + lesson} target="_blank" rel="noopener noreferrer" className={cls + ' transition-colors hover:border-[#FF6A28]/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#FF9E70]'} aria-label={(resource.kind === 'link' ? 'Open ' : 'Download ') + resource.title}>{content}</a>}</li>;
        })}
      </ul>
    </section>
  );
}
