'use client';

import { useEffect } from 'react';
import type { ArticleScript } from '@/lib/staticArticle';

/** Preserve the standalone explorer's script order and document lifecycle inside its Next shell. */
export default function StaticArticleRuntime({ scripts }: { scripts: ArticleScript[] }) {
  useEffect(() => {
    const nodes: HTMLScriptElement[] = [];
    let disposed = false;
    const append = (item: ArticleScript) => new Promise<void>((resolve, reject) => {
      if (disposed) { resolve(); return; }
      const node = document.createElement('script');
      node.async = false;
      if (item.type) node.type = item.type;
      if (item.id) node.id = item.id;
      if (item.src) node.src = item.src;
      else node.textContent = item.code ?? '';
      node.onload = () => resolve();
      node.onerror = () => reject(new Error('The page explorer could not load its script.'));
      nodes.push(node);
      document.body.appendChild(node);
      if (!item.src && item.type !== 'module') resolve();
    });
    const frame = window.requestAnimationFrame(() => {
      // Classic scripts download together and execute in insertion order. The original scripts
      // expect their JSON receipts and all article markup to be mounted before they initialize.
      // The other standalone pages have small inline runtimes, including one module. Their
      // explicit adapter executes these in source order after the shared shell has hydrated.
      const ready = scripts.some((item) => !item.src)
        ? scripts.reduce((chain, item) => chain.then(() => append(item)), Promise.resolve())
        : Promise.all(scripts.map(append));
      void ready.catch((error) => { if (!disposed) console.error(error); });
    });
    const navigate = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null;
      if (!target || target.hasAttribute('download') || (target.target && target.target !== '_self')) return;
      const url = new URL(target.href, window.location.href);
      if (!['http:', 'https:'].includes(url.protocol)) return;
      if (url.origin === location.origin && url.pathname === location.pathname && url.search === location.search) return;
      // These legacy explorers own window listeners and a large archive. A document navigation
      // releases both; on-page receipt controls, anchors, downloads and new tabs work normally.
      event.preventDefault();
      event.stopPropagation();
      window.location.assign(url.href);
    };
    document.addEventListener('click', navigate, true);
    return () => {
      disposed = true;
      window.cancelAnimationFrame(frame);
      document.removeEventListener('click', navigate, true);
      nodes.forEach((node) => node.remove());
    };
  }, [scripts]);
  return null;
}
