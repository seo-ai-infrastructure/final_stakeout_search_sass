import { XMLParser, XMLValidator } from 'fast-xml-parser';

export type FocusUiNode = { node?: FocusUiNode[]; [key: string]: unknown };
type UiNode = FocusUiNode;
const FOCUS = 'org.mozilla.focus';
// Observed native Firefox Focus toolbar, not an Apple page heading or DOM label.
const URL_VIEW = FOCUS + ':id/mozac_browser_toolbar_url_view';
const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '', isArray: (tag) => tag === 'node' });
const label = (n: UiNode) => String(n.text || n['content-desc'] || '').replace(/\s+/g, ' ').trim();
const wrongOrigin = (reason: string, transportError?: 'https_only' | 'connection_error'): never => {
  const error = new Error('APPLE_CAPTURE_WRONG_ORIGIN ' + reason);
  if (transportError) Object.assign(error, { transportError });
  throw error;
};

const keyboards = new Set(['com.google.android.inputmethod.latin', 'com.android.inputmethod.latin']);

function screen(xml: string, queryEntry: boolean) {
  if (xml.length > 4000000 || /<!DOCTYPE/i.test(xml) || XMLValidator.validate(xml) !== true) return wrongOrigin('invalid UI XML');
  const roots = parser.parse(xml)?.hierarchy?.node as UiNode[] | undefined;
  if (!Array.isArray(roots) || !roots.length) return wrongOrigin('empty UI XML');
  const nodes: UiNode[] = [], native: UiNode[] = [], modal: UiNode[] = [], webNodes: UiNode[] = [];
  const walk = (n: UiNode, inWeb: boolean, inModal: boolean) => {
    // A hidden native toolbar cannot establish provenance through its children.
    if (n['visible-to-user'] === 'false') return;
    const web = inWeb || /WebView|GeckoView/.test(String(n.class ?? '')) || n['resource-id'] === FOCUS + ':id/engineView';
    const dialog = inModal || /(?:^|\.)Dialog$/.test(String(n.class ?? '')) || /^(?:dialog|alertdialog)$/.test(String(n.role ?? ''));
    // A focused field can bring up the keyboard. Its labels cannot witness a URL or a keyword.
    if (!queryEntry || !keyboards.has(String(n.package))) {
      nodes.push(n);
      if (web) webNodes.push(n); else native.push(n);
      if (dialog) modal.push(n);
    }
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
  // Observed Focus HTTPS-only interstitial: a maps.apple.com toolbar is still present.
  // These screens must never become results or cause a click on the HTTP bypass.
  if (labels.some((s) => /^(?:This site doesn[’']t support HTTPS|Continue to HTTP Site|fx-fenix_error_5)$/i.test(s)))
    return wrongOrigin('a browser HTTPS-only warning is visible', 'https_only');
  if (labels.some((s) => /^(?:Cannot Complete Request|Secure Connection Failed|Unable to connect|Server Not Found|Problem loading page|The connection was reset|The connection has timed out|This site can.t be reached)$/i.test(s) || /^ERR_[A-Z_]+$/.test(s)))
    return wrongOrigin('a browser connection error is visible', 'connection_error');
  if (labels.some((s) => /^Access denied$/i.test(s) || /captcha|verify (?:that )?you(?: are|'re) human|unusual traffic|not a robot/i.test(s)))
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
  return { nativeAppleOrigin: urls.length > 0, nativeUrls: urls, nativePromptLabels, nodes, webNodes, labels };
}

/** Inspect one visible Focus screen without interacting with the browser. */
export function validatedAppleFocusScreen(xml: string, previouslyVerifiedOrigin = false, queryEntry = false): {
  originVerified: boolean; nativeUrls: string[]; nodes: FocusUiNode[]; webNodes: FocusUiNode[]; labels: string[];
} {
  const observed = screen(xml, queryEntry);
  // URL query words are not prompts. The native URL field was excluded when
  // collecting these native/dialog labels; ordinary page text is not a prompt.
  if (observed.nativePromptLabels.some((s) => /terms of use|by continuing|set as default|make .{0,40}default|allow|permission/i.test(s)))
    return wrongOrigin('an unresolved native or modal choice is visible');
  return {
    originVerified: previouslyVerifiedOrigin || observed.nativeAppleOrigin,
    nativeUrls: observed.nativeUrls,
    nodes: observed.nodes,
    webNodes: observed.webNodes,
    labels: observed.labels,
  };
}

/** The requested URL is open in Focus; this says nothing about consent or loaded results. */
export function focusShowsExactAppleUrl(xml: string, expectedUrl: string): boolean {
  try {
    const expected = new URL(expectedUrl);
    if (expected.origin !== 'https://maps.apple.com' || expected.pathname !== '/search') return false;
    const observed = validatedAppleFocusScreen(xml);
    return observed.nativeUrls.length === 1 && observed.nativeUrls[0] === expectedUrl;
  } catch {
    return false;
  }
}

const appleQueryFailure = (message: string): never => { throw new Error('APPLE_CAPTURE_QUERY_UNVERIFIED ' + message); };

const inputFields = (nodes: FocusUiNode[]) => nodes.filter(n =>
  n.package === FOCUS && n['resource-id'] === 'mw-search-input' && n.class === 'android.widget.EditText',
);

/** The text as typed in Apple's editable field before the template presses Enter. */
export function assertAppleQueryEntry(xml: string | null, keyword: string) {
  if (!xml || !keyword.trim()) return appleQueryFailure('missing Apple query-entry receipt or keyword');
  const observed = validatedAppleFocusScreen(xml, false, true);
  const inputs = inputFields(observed.webNodes);
  if (!observed.originVerified || inputs.length !== 1 || inputs[0].text !== keyword || inputs[0].focused !== 'true')
    return appleQueryFailure('the focused Apple search field does not show the exact requested keyword');
}

/** A first post-submit frame needs its own origin and query. Reject stale or conflicting queries on later frames. */
function assertAppleResultQuery(observed: ReturnType<typeof validatedAppleFocusScreen>, keyword: string, first: boolean) {
  if (observed.webNodes.some(n => /^(?:Search suggestions|Suggestions)$/i.test(label(n))))
    return appleQueryFailure('the Apple search suggestions are still visible');
  const values = inputFields(observed.webNodes).map(n => String(n.text || '')).filter(Boolean);
  let witnessed = values.includes(keyword);
  for (const address of observed.nativeUrls) {
    const url = new URL(address.includes('://') ? address : 'https://' + address);
    const queries = [...url.searchParams.getAll('q'), ...url.searchParams.getAll('query')];
    values.push(...queries);
    if (/^\/search\/?$/.test(url.pathname) && queries.includes(keyword)) witnessed = true;
  }
  if (values.some(value => value !== keyword) || (first && (!observed.nativeUrls.length || !witnessed)))
    return appleQueryFailure('the Apple results do not confirm the requested search');
}

/**
 * Only snapshots taken after a native Focus Apple URL can contribute ranked cards.
 * A toolbar hidden by later scrolling retains that verified origin. Any explicit
 * foreign URL, welcome, legal or error screen invalidates the whole capture batch.
 * Original indices keep matchedDumpIndex tied to the original evidence/video.
 */
export function validatedAppleFocusDumps(dumps: string[], homepageKeyword?: string): { dumps: string[]; originalIndices: number[] } {
  const accepted: string[] = [], originalIndices: number[] = [];
  let verified = false;
  dumps.forEach((xml, index) => {
    const observed = validatedAppleFocusScreen(xml, verified);
    if (homepageKeyword !== undefined) assertAppleResultQuery(observed, homepageKeyword, index === 0);
    verified = observed.originVerified;
    if (verified) { accepted.push(xml); originalIndices.push(index); }
  });
  if (!verified) return wrongOrigin('no snapshot has a native Focus maps.apple.com address bar');
  return { dumps: accepted, originalIndices };
}
