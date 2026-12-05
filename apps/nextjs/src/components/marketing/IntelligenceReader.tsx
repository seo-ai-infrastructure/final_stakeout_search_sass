'use client';

import { useEffect, useRef, useState } from 'react';
import s from './Intelligence.module.css';

type ReaderProps = {
  toc: { id: string; label: string }[];
  articleId: string;
  canonical: string;
  citation: string;
};

/** A small reader enhancement; the article and all section links remain server-rendered. */
export default function IntelligenceReader({ toc, articleId, canonical, citation }: ReaderProps) {
  const [active, setActive] = useState(toc[0]?.id ?? '');
  const [progress, setProgress] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [message, setMessage] = useState('');
  const [fallback, setFallback] = useState<{ label: string; value: string } | null>(null);
  const copyField = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const article = document.getElementById(articleId);
    if (!article) return;
    const sections = toc.map(item => document.getElementById(item.id)).filter((node): node is HTMLElement => Boolean(node));
    let frame = 0;
    const update = () => {
      frame = 0;
      const rect = article.getBoundingClientRect();
      const distance = Math.max(1, article.offsetHeight - window.innerHeight);
      const nextProgress = Math.round(Math.max(0, Math.min(1, -rect.top / distance)) * 100);
      let nextActive = sections[0]?.id ?? '';
      for (const section of sections) {
        if (section.getBoundingClientRect().top <= 160) nextActive = section.id;
      }
      setProgress(nextProgress);
      setActive(nextActive);
    };
    const schedule = () => { if (!frame) frame = window.requestAnimationFrame(update); };
    update();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, [articleId, toc]);

  useEffect(() => {
    if (fallback) { copyField.current?.focus(); copyField.current?.select(); }
  }, [fallback]);

  async function copy(kind: 'link' | 'citation') {
    const value = kind === 'link' ? canonical : citation;
    setMessage('');
    try {
      await navigator.clipboard.writeText(value);
      setFallback(null);
      setMessage(kind === 'link' ? 'Study link copied.' : 'Citation copied.');
    } catch {
      setFallback({ label: kind === 'link' ? 'Study link' : 'Citation', value });
      setMessage('Select and copy the text below.');
    }
  }

  return <aside className={s.reader} aria-label="Study reading tools">
    <div className={s.readerTop}><span className={s.eyebrow}>In this study</span><span className={s.progressLabel}>{progress}%</span></div>
    <div className={s.readingTrack} role="progressbar" aria-label="Page progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}><span style={{ width: `${progress}%` }} /></div>
    <button type="button" className={s.readerToggle} aria-expanded={expanded} aria-controls="study-reader-content" onClick={() => setExpanded(value => !value)}>On this page <span aria-hidden="true">{expanded ? '−' : '+'}</span></button>
    <div id="study-reader-content" className={s.readerContent} data-expanded={expanded}>
      <nav className={s.toc} aria-label="Table of contents"><ol>{toc.map((item, i) => <li key={item.id}><a href={'#' + item.id} aria-current={active === item.id ? 'location' : undefined} onClick={() => setExpanded(false)}><span aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>{item.label}</a></li>)}</ol></nav>
      <div className={s.readerActions}><button type="button" onClick={() => copy('link')}>Copy link</button><button type="button" onClick={() => copy('citation')}>Cite study</button></div>
      <p role="status" className={s.copyMessage}>{message}</p>
      {fallback && <label className={s.copyFallback}>{fallback.label}<textarea ref={copyField} value={fallback.value} readOnly rows={5} onFocus={event => event.currentTarget.select()} /></label>}
    </div>
  </aside>;
}
