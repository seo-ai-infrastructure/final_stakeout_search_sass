'use strict';
const viewport = document.getElementById('viewport');
const page = document.getElementById('page');
const frameHeight = document.getElementById('height');
const status = document.getElementById('review-status');
const frames = [
  { frame: document.getElementById('catalog-frame'), output: document.getElementById('catalog-measure') },
  { frame: document.getElementById('detail-frame'), output: document.getElementById('detail-measure') },
  { frame: document.getElementById('ai-detail-frame'), output: document.getElementById('ai-detail-measure') },
  { frame: document.getElementById('ai-order-frame'), output: document.getElementById('ai-order-measure') },
];
function measure() {
  for (const { frame, output } of frames) {
    const doc = frame.contentDocument;
    if (!doc || !doc.body) continue;
    const viewportWidth = frame.contentWindow.innerWidth;
    const contentWidth = Math.max(doc.documentElement.scrollWidth, doc.body.scrollWidth);
    const contentHeight = Math.max(doc.documentElement.scrollHeight, doc.body.scrollHeight);
    if (frameHeight.value === 'full') frame.style.height = contentHeight + 'px';
    output.textContent = viewportWidth + ' px viewport · ' + contentWidth + ' px content · ' + contentHeight + ' px page height' + (contentWidth > viewportWidth ? ' · HORIZONTAL OVERFLOW' : ' · no horizontal overflow');
    output.dataset.overflow = String(contentWidth > viewportWidth);
  }
}
function apply() {
  const width = Number(viewport.value);
  if (![320, 390, 768, 1280].includes(width)) return;
  for (const { frame } of frames) { frame.style.width = (width + 2) + 'px'; frame.style.height = '900px'; }
  for (const section of document.querySelectorAll('[data-page]')) section.hidden = page.value !== 'both' && section.dataset.page !== page.value;
  requestAnimationFrame(() => requestAnimationFrame(measure));
}
for (const { frame } of frames) {
  frame.addEventListener('load', () => {
    const doc = frame.contentDocument;
    if (!doc) return;
    doc.addEventListener('click', (event) => {
      const anchor = event.target.closest('a');
      if (anchor && !anchor.getAttribute('href').startsWith('#')) { event.preventDefault(); status.textContent = 'Static snapshot: navigation to ' + anchor.getAttribute('href') + ' is disabled.'; }
      if (event.target.closest('button, input, select, textarea')) { event.preventDefault(); status.textContent = 'Static snapshot: ordering and field changes do not run. AI scope is the $797 core sprint; the CTR default is $297.'; }
    }, true);
    doc.addEventListener('submit', (event) => event.preventDefault(), true);
    doc.addEventListener('toggle', () => requestAnimationFrame(measure), true);
    if (doc.fonts) doc.fonts.ready.then(measure);
    for (const image of doc.images) if (!image.complete) image.addEventListener('load', measure, { once: true });
    apply();
  });
}
viewport.addEventListener('change', apply);
page.addEventListener('change', apply);
frameHeight.addEventListener('change', apply);
window.addEventListener('resize', measure);
apply();
