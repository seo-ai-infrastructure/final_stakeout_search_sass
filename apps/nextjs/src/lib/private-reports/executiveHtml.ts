import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server.node';
import { ExecutiveReport, type ExecutiveReportProps } from './ExecutiveReport';

const escapeHtml = (text: string) => text.replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[char]!);

export function executiveMarkup(props: ExecutiveReportProps): string {
  return renderToStaticMarkup(React.createElement(ExecutiveReport, props));
}

export function executiveDocument(markup: string, styles: string, business: string, nonce: string): string {
  if (!/^[A-Za-z0-9+/=]+$/.test(nonce)) throw new Error('Invalid report nonce');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow,noarchive"><title>${escapeHtml(business)} · Chrome Search · Executive Report</title><style>${styles}</style></head><body>${markup}<script nonce="${nonce}">
  document.querySelector('[data-executive-print]').addEventListener('click', async function () {
    await document.fonts.ready;
    await Promise.all(Array.from(document.images, image => image.decode().catch(() => undefined)));
    window.print();
  });
  document.documentElement.dataset.ready = 'true';
  </script></body></html>`;
}

/** Ctrl/Cmd+P and the dashboard export both use the dedicated pages, never its interactive widgets. */
export function appendExecutivePrintLayout(html: string, markup: string, styles: string): string {
  const printStyles = `<style>#private-executive-print{display:none}@media print{body>*{display:none!important}body>#private-executive-print{display:block!important}${styles}}</style>`;
  return html.replace('</head>', () => `${printStyles}</head>`)
    .replace('</body>', () => `<div id="private-executive-print">${markup}</div></body>`);
}
