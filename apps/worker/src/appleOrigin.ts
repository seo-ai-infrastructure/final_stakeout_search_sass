import { XMLParser, XMLValidator } from 'fast-xml-parser';

type UiNode = { node?: UiNode[]; [key: string]: unknown };
const FOCUS = 'org.mozilla.focus';
// Observed native Firefox Focus toolbar, not an Apple page heading or DOM label.
const URL_VIEW = FOCUS + ':id/mozac_browser_toolbar_url_view';
const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '', isArray: (tag) => tag === 'node' });
const label = (n: UiNode) => String(n.text || n['content-desc'] || '').replace(/\s+/g, ' ').trim();
const wrongOrigin = (reason: string): never => { throw new Error('APPLE_CAPTURE_WRONG_ORIGIN ' + reason); };

function screen(xml: string) {
  if (xml.length > 4000000 || /<!DOCTYPE/i.test(xml) || XMLValidator.validate(xml) !== true) return wrongOrigin('invalid UI XML');
  const roots = parser.parse(xml)?.hierarchy?.node as UiNode[] | undefined;
  if (!Array.isArray(roots) || !roots.length) return wrongOrigin('empty UI XML');
  const nodes: UiNode[] = [], native: UiNode[] = [], modal: UiNode[] = [];
  const walk = (n: UiNode, inWeb: boolean, inModal: boolean) => {
    // A hidden native toolbar cannot establish provenance through its children.
    if (n['visible-to-user'] === 'false') return;
    const web = inWeb || /WebView|GeckoView/.test(String(n.class ?? '')) || n['resource-id'] === FOCUS + ':id/engineView';
    const dialog = inModal || /(?:^|\.)Dialog$/.test(String(n.class ?? '')) || /^(?:dialog|alertdialog)$/.test(String(n.role ?? ''));
    nodes.push(n);
    if (!web) native.push(n);
    if (dialog) modal.push(n);
    (n.node ?? []).forEach((child) => walk(child, web, dialog));
  };
  roots.forEach((n) => walk(n, false, false));
  if (!nodes.some((n) => n.package === FOCUS)) return wrongOrigin('Firefox Focus is not the observed browser');
  if (nodes.some((n) => n.package && n.package !== FOCUS && n.package !== 'com.android.systemui'))
    return wrongOrigin('another app or permission window is visible');
  if (native.some((n) => /(?:permissioncontroller|packageinstaller)$/.test(String(n.package ?? ''))))
    return wrongOrigin('an unresolved permission screen is visible');
  const labels = nodes.map(label).filter(Boolean);
  const legalControls = [...native, ...modal].map(label).filter(Boolean);
  if (labels.some((s) => /^(?:Welcome to Firefox Focus|Firefox Focus and Klar (?:Terms of Use|Privacy Notice)|Firefox: About Your Rights [—-] Mozilla)$/i.test(s)) ||
    legalControls.some((s) => /^Terms (?:of Use|of Service|and Conditions)$/i.test(s) ||
      /^(?:By continuing,? you agree|Please review .{0,100}(?:terms|agreement).{0,80} to continue|Agree and continue|Accept and continue|I agree to)/i.test(s)))
    return wrongOrigin('a welcome or legal agreement screen is visible');
  if (labels.some((s) => /^(?:Cannot Complete Request|Secure Connection Failed|Unable to connect|Server Not Found|Problem loading page|The connection was reset|The connection has timed out|This site can.t be reached|Access denied)$/i.test(s) ||
    /^ERR_[A-Z_]+$/.test(s) || /captcha|verify (?:that )?you(?: are|'re) human|unusual traffic|not a robot/i.test(s)))
    return wrongOrigin('a browser error or verification screen is visible');
  const urls = native.filter((n) => n.package === FOCUS && n['resource-id'] === URL_VIEW).map(label);
  for (const value of urls) {
    if (!value) return wrongOrigin('the visible Focus address bar is empty');
    let url: URL;
    // Focus elides the scheme in its native address bar. This accepts the observed
    // bare host; it does not claim that an omitted scheme was displayed as HTTPS.
    try { url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : 'https://' + value); }
    catch { return wrongOrigin('the visible Focus address bar is unreadable'); }
    if (url.origin !== 'https://maps.apple.com' || url.username || url.password)
      return wrongOrigin('the visible Focus address bar is not maps.apple.com');
  }
  const nativePromptLabels = [...native, ...modal].filter((n) => n['resource-id'] !== URL_VIEW).map(label).filter(Boolean);
  return { nativeAppleOrigin: urls.length > 0, nativeUrls: urls, nativePromptLabels };
}

/** The requested URL is open in Focus; this says nothing about consent or loaded results. */
export function focusShowsExactAppleUrl(xml: string, expectedUrl: string): boolean {
  try {
    const expected = new URL(expectedUrl);
    if (expected.origin !== 'https://maps.apple.com' || expected.pathname !== '/search') return false;
    const observed = screen(xml);
    // Match the setup editor's unresolved-choice guard. URL query words themselves
    // are not prompts, so the native URL field is excluded from these labels.
    if (observed.nativePromptLabels.some((s) => /terms of use|by continuing|set as default|make .{0,40}default|allow|permission/i.test(s))) return false;
    return observed.nativeUrls.length === 1 && observed.nativeUrls[0] === expectedUrl;
  } catch {
    return false;
  }
}

/**
 * Only snapshots taken after a native Focus Apple URL can contribute ranked cards.
 * A toolbar hidden by later scrolling retains that verified origin. Any explicit
 * foreign URL, welcome, legal or error screen invalidates the whole capture batch.
 * Original indices keep matchedDumpIndex tied to the original evidence/video.
 */
export function validatedAppleFocusDumps(dumps: string[]): { dumps: string[]; originalIndices: number[] } {
  const accepted: string[] = [], originalIndices: number[] = [];
  let verified = false;
  dumps.forEach((xml, index) => {
    const observed = screen(xml);
    verified ||= observed.nativeAppleOrigin;
    if (verified) { accepted.push(xml); originalIndices.push(index); }
  });
  if (!verified) return wrongOrigin('no snapshot has a native Focus maps.apple.com address bar');
  return { dumps: accepted, originalIndices };
}
