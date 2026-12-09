import { XMLParser, XMLValidator } from 'fast-xml-parser';

/** A final Android hierarchy can contain earlier replies, including offscreen text. */
export type FinalXmlReply = { matched: boolean; bounded: boolean; latest: boolean; passages: string[] };
export const FINAL_XML_BYTE_LIMIT = 4 * 1024 * 1024;
const google = 'com.google.android.googlequicksearchbox';
const parser = new XMLParser({
  ignoreAttributes: false, attributeNamePrefix: '@', trimValues: false,
  parseAttributeValue: false, maxNestedTags: 160, isArray: (tag: string) => tag === 'node',
});
type AndroidNode = { node?: AndroidNode[]; [attribute: `@${string}`]: string | undefined };
type Item = { position: number; boundary?: 'reply' | 'end' | 'ambiguous'; prompt?: string; body?: string; pending?: boolean };
const key = (value: string) => value.normalize('NFC').replace(/\s+/gu,' ').trim().toLowerCase();
const role = /^(ai mode reply for |more options for response:\s*)(.+)$/iu;
const pendingStatus = /^(?:(?:loading|generating(?: (?:a |your )?(?:answer|response))?|thinking|searching|still working)(?:[.\s…]*)|something went wrong[.!]?(?: (?:please )?try again[.!]?)?|couldn.t generate (?:a |an )?(?:response|answer)[.!]?)$/iu;
const excludedControl = /^(?:ai mode conversation:|you asked:|ask a follow.up|ask anything$|(?:copy|share|listen|good response|bad response|show more|sources|learn more|try again|ai responses may include mistakes[.]?)$)/iu;

function replyItems(nodes: AndroidNode[], configured: string[]): Item[] {
  const elements: Item[] = [];
  const stack = [...nodes].reverse();
  while (stack.length) {
    const node = stack.pop()!;
    const cls = node['@class'] ?? '';
    if (node['@password'] === 'true' || node['@editable'] === 'true' || /EditText|AutoCompleteTextView|Toolbar/.test(cls) ||
        /(?:^|[/:_])(?:composer|search_box|clipboard|keyboard|user_message|user_query|query_input)(?:$|_)/i.test(node['@resource-id'] ?? '')) continue;
    if (node.node) for (let i = node.node.length - 1; i >= 0; i--) stack.push(node.node[i]);
    if (node['@package'] !== google) continue;
    const labels = [node['@text'], node['@content-desc']].filter((v): v is string => !!v?.trim());
    const position = elements.length;
    const roles = [...new Set(labels.map(key))].map(label => role.exec(label)).filter(match => match !== null);
    if (roles.length) {
      const [match] = roles;
      const reply = match[1].startsWith('ai mode reply');
      const expectedClass = reply ? 'android.widget.TextView' : 'android.widget.Button';
      const boundary = roles.length === 1 && cls === expectedClass ? (reply ? 'reply' : 'end') : 'ambiguous';
      elements.push({position, boundary, prompt: key(match[2])});
      continue;
    }
    if (cls === 'android.widget.ProgressBar' || labels.some(label => pendingStatus.test(label.trim()))) {
      elements.push({position, pending:true});
      continue;
    }
    const label = labels[0];
    if (label && ['android.widget.TextView', 'android.view.View'].includes(cls) &&
        !configured.includes(key(label)) && !excludedControl.test(label.trim())) {
      elements.push({position, body: label.trim()});
    }
  }
  return elements;
}

/**
 * A unique native Google heading can identify the turn. Only text between it and its own
 * trailing menu can be attributed to that reply. For terminal proof the role must also be
 * the latest one in a native conversation whose retained turns follow the configured order.
 */
export function readFinalConversationXml(xml: string, prompts: readonly string[]): FinalXmlReply[] {
  if (Buffer.byteLength(xml) > FINAL_XML_BYTE_LIMIT || /<!DOCTYPE|<!ENTITY/i.test(xml) || XMLValidator.validate(xml) !== true)
    throw new Error('INVALID_FINAL_XML');
  const parsed = parser.parse(xml);
  const root = parsed?.hierarchy;
  if (Object.keys(parsed).some(tag => tag !== '?xml' && tag !== 'hierarchy') || !Array.isArray(root?.node) || !root.node.length)
    throw new Error('INVALID_FINAL_XML');
  const configured = prompts.map(key);
  const elements = replyItems(root.node, configured);
  const boundaries = elements.filter(item => item.boundary);
  const heads = boundaries.filter(item => item.boundary === 'reply');
  const turnIndexes = heads.map(item => configured.indexOf(item.prompt!));
  const ordered = turnIndexes.every((index, i) => index >= 0 && (!i || index > turnIndexes[i - 1]));
  const coherent = ordered && boundaries.every(item =>
    item.boundary !== 'ambiguous' && configured.includes(item.prompt!) &&
    configured.indexOf(item.prompt!) === configured.lastIndexOf(item.prompt!));

  return configured.map(prompt => {
    const result: FinalXmlReply = {matched:false, bounded:false, latest:false, passages:[]};
    if (!prompt || configured.filter(q => q === prompt).length !== 1) return result;
    const matching = heads.filter(item => item.prompt === prompt);
    if (matching.length !== 1) return result;
    result.matched = true;
    const head = matching[0];
    const close = boundaries.find(item => item.position > head.position);
    if (close?.boundary !== 'end' || close.prompt !== prompt ||
        boundaries.filter(item => item.boundary === 'end' && item.prompt === prompt).length !== 1) return result;
    result.bounded = true;
    result.latest = coherent && close === boundaries.at(-1) && head === heads.at(-1);
    const scope = elements.slice(head.position + 1, close.position);
    if (!scope.some(item => item.pending)) {
      result.passages = [...new Set(scope.flatMap(item => item.body ? [item.body] : []))];
    }
    return result;
  });
}
