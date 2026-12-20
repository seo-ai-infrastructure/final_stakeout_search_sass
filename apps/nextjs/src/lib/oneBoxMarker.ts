import { combinedHalves, type CombinedReading } from './combinedMap';

/** MapLibre owns the button. Clone the shared React artwork without mounting a React root for every pin. */
export function paintOneBoxMarker(el: HTMLElement, templates: HTMLElement | null, own: boolean, combined: CombinedReading | null) {
  const badge = templates?.querySelector(own ? '.ov-you' : '.ov-them');
  if (!badge) return;
  el.replaceChildren(badge.cloneNode(true));
  el.classList.add('report-onebox-pin');
  el.style.backgroundColor = 'transparent';
  el.style.border = 'none';
  // Keep the AI placement visible alongside the local result on the combined map.
  if (combined && combined.ai !== null) {
    const top = combinedHalves(combined).top;
    const placement = el.ownerDocument.createElement('span');
    placement.className = 'report-onebox-ai';
    placement.textContent = top.text;
    placement.style.backgroundColor = top.fill;
    placement.style.color = top.ink;
    el.append(placement);
  }
}
