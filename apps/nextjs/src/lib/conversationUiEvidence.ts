import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { ARTIFACT_NAME, FINAL_XML_VERSION, type ConversationReceipt } from '@stakeout/core/conversationCapture';
import { phraseKey, type CandidateObservation } from '@stakeout/core/conversationObservations';
import type { InvestigatorScan } from './conversationScanAccess';

export type ConversationUiEvidence = {
  pinId: string;
  turn: number;
  receiptName: string;
  sha256: string;
  snippet: string;
};

type ReadReceipt = (
  scanId: string, pinId: string, attemptId: string, receipt: ConversationReceipt,
  options: { maxBytes: number; signal?: AbortSignal },
) => Promise<string>;

const XML_BYTE_LIMIT = 512 * 1024;
const parser = new XMLParser({
  ignoreAttributes: false, attributeNamePrefix: '@', parseAttributeValue: false,
  maxNestedTags: 100, trimValues: false,
});

type AndroidNode = {
  [attribute: `@${string}`]: string | undefined;
  node?: AndroidNode | AndroidNode[];
};
const GOOGLE_APP = 'com.google.android.googlequicksearchbox';
const CHROME_RESOURCE = /(?:^|[/:_])(?:search_box|query|input|omnibox|url_bar|toolbar|keyboard|suggestion|history|user_message|user_query|composer|clipboard|menu)(?:$|_)/i;

function visibleBounds(raw: string | undefined) {
  const box = /^\[(\d+),(\d+)\]\[(\d+),(\d+)\]$/.exec(raw ?? '');
  return box !== null && Number(box[3]) > Number(box[1]) && Number(box[4]) > Number(box[2]);
}

/** A literal observation on screen. A later-turn screen can still show an earlier message. */
export function displayedBusinessSnippet(xml: string, name: string, prompts: string[]): string | null {
  const tokens = phraseKey(name).split(' ').filter(Boolean);
  if (!tokens.length || Buffer.byteLength(xml) > XML_BYTE_LIMIT || /<!DOCTYPE|<!ENTITY/i.test(xml)) return null;
  // Tokens contain only letters and digits after phraseKey. Keep offsets in the original text.
  const namePattern = new RegExp('(?<![\\p{L}\\p{N}])' + tokens.join('[^\\p{L}\\p{N}]+') + '(?![\\p{L}\\p{N}])', 'iu');
  const questions = prompts.map(phraseKey).filter(Boolean);
  if (XMLValidator.validate(xml) !== true) return null;
  const nodes: AndroidNode[] = [];
  function queue(children?: AndroidNode | AndroidNode[]) {
    if (Array.isArray(children)) for (let i = children.length - 1; i >= 0; i--) nodes.push(children[i]);
    else if (children) nodes.push(children);
  }
  try { queue(parser.parse(xml)?.hierarchy?.node); } catch { return null; }
  while (nodes.length) {
    const node = nodes.pop()!;
    const cls = node['@class'] ?? '';
    if (node['@visible-to-user'] === 'false' || node['@displayed'] === 'false' ||
        node['@password'] === 'true' || node['@editable'] === 'true' ||
        /(?:EditText|AutoCompleteTextView|Toolbar|Button)$/.test(cls) ||
        CHROME_RESOURCE.test(node['@resource-id'] ?? '') ||
        (node['@package'] && node['@package'] !== GOOGLE_APP)) continue;
    queue(node.node);
    if (node['@package'] !== GOOGLE_APP || !visibleBounds(node['@bounds']) ||
        !/^(?:android\.widget\.TextView|android\.view\.View)$/.test(cls)) continue;
    for (const raw of [node['@text'], node['@content-desc']]) {
      if (!raw || raw.length > 24000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(raw)) continue;
      const hit = namePattern.exec(raw);
      if (!hit || hit[0].length > 200) continue;
      const words = phraseKey(raw);
      if (questions.some(q => q.includes(words) || (' ' + words + ' ').includes(' ' + q + ' '))) continue;
      // Bound the excerpt around the observed name; preserve case, punctuation and spacing.
      const start = Math.max(0, hit.index - 48);
      return raw.slice(start, Math.min(raw.length, start + Math.max(200, hit[0].length + 48)));
    }
  }
  return null;
}

function turnScreenReceipt(files: ConversationReceipt[], turn: number) {
  const eligible = files.filter(file => file.contentType === 'application/xml' && ARTIFACT_NAME.test(file.name) &&
    file.name.startsWith('t0' + turn + '_') && file.bytes > 0 && file.bytes <= XML_BYTE_LIMIT);
  // Older captures include multiple viewport dumps, while v1.8 normally has one completion screen.
  function priority(name: string) {
    if (name.endsWith('_turn_complete.xml')) return 0;
    if (name.endsWith('_expanded_aio.xml')) return 1;
    if (/(?:answer|initial_response)/.test(name)) return 2;
    if (name.endsWith('_scroll_viewport.xml')) return 3;
    return 4;
  }
  return eligible.sort((a,b) => priority(a.name) - priority(b.name) || b.name.localeCompare(a.name))[0];
}

export async function collectConversationUiEvidence(report: InvestigatorScan, observations: CandidateObservation[],
  read: ReadReceipt, signal?: AbortSignal, onReadFailure?:()=>void): Promise<ConversationUiEvidence[]> {
  const jobs = report.pins.flatMap(pin => {
    const progress = pin.insights?.conversation?.progress;
    if (!progress?.attemptId || progress.templateVersion === FINAL_XML_VERSION || !['COMPLETED','FAILED','PARTIAL','CANCELLED','CANCELED'].includes(pin.status)) return [];
    const { attemptId } = progress;
    const prompts = [...(pin.insights?.conversation?.prompts ?? []), ...(progress.turns ?? []).map(t => t.prompt)].filter(Boolean);
    return (progress.turns ?? []).flatMap(record => {
      if (!/^t0[1-4]$/.test(record.turn) || !record.submittedAt || record.exactPromptMatch !== true) return [];
      const turn = Number(record.turn.slice(-1));
      const observation = observations.find(o => o.pinId === pin.id && o.turn === turn);
      if (observation?.state === 'READABLE_CANDIDATE' && observation.mentions?.[0] === true) return [];
      const receipt = turnScreenReceipt(progress.artifacts ?? [], turn);
      return receipt ? [{ pinId: pin.id, turn, attemptId, receipt, prompts }] : [];
    });
  });
  const results: ConversationUiEvidence[] = [];
  for (let i = 0; i < jobs.length; i += 8) {
    signal?.throwIfAborted();
    const checked = await Promise.all(jobs.slice(i, i + 8).map(async job => {
      try {
        const xml = await read(report.id, job.pinId, job.attemptId, job.receipt, { maxBytes: XML_BYTE_LIMIT, signal });
        const snippet = displayedBusinessSnippet(xml, report.targetBusiness, job.prompts);
        return snippet ? { pinId: job.pinId, turn: job.turn, receiptName: job.receipt.name, sha256: job.receipt.sha256, snippet } : null;
      } catch { onReadFailure?.(); return null; }
    }));
    signal?.throwIfAborted();
    for (const observation of checked) if (observation) results.push(observation);
  }
  return results;
}
