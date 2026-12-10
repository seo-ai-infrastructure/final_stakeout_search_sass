import { ARTIFACT_NAME, FINAL_XML_NAME, FINAL_XML_VERSION, SAFE_ID, TURN_IDS, type ConversationReceipt } from '@stakeout/core/conversationCapture';
import { phraseKey, type CandidateObservation } from '@stakeout/core/conversationObservations';
import type { ConversationUiEvidence } from './conversationUiEvidence';
import { reportOpen } from './conversationReport';
import type { InvestigatorScan } from './conversationScanAccess';

export type InvestigatorReceipt = { pinId: string; turn: number; name: string; label: string; sha256: string };
export type InvestigatorFinding = {
  id: string;
  kind: 'loss' | 'gain' | 'gap' | 'stable' | 'mention';
  pinId: string;
  point: number;
  turn: number;
  prompt: string | null;
  title: string;
  detail: string;
  receipts: InvestigatorReceipt[];
  xmlExcerpt?: string;
  screenEvidence?: Pick<ConversationUiEvidence, 'turn' | 'receiptName' | 'snippet'>[];
};
export type ConversationInvestigation = {
  totalPins: number;
  readableTurns: number;
  readFailureCount:number;
  comparablePairs: number;
  finalXmlPoints:number;
  lossCount: number;
  findings: InvestigatorFinding[];
  nextStep: string;
};

type Observations = { names: string[]; observations: CandidateObservation[]; readFailureCount?:number };
type TurnEvidence = {
  number: number;
  prompt: string | null;
  mentioned: boolean | null;
  otherNames: string[];
  reason: string;
  screenEvidence: NonNullable<InvestigatorFinding['screenEvidence']>;
  receipts: InvestigatorReceipt[];
};
type PointEvidence = { pinId: string; point: number; turns: TurnEvidence[]; sessionReceipt?: InvestigatorReceipt };
type ReportPin = InvestigatorScan['pins'][number];

function scopedFiles(scanId:string,pin:ReportPin) {
  const progress=pin.insights?.conversation?.progress;
  const attempt=progress?.attemptId;
  if (!attempt || ![scanId,pin.id,attempt].every(id=>SAFE_ID.test(id))) return [];
  const scope=`scans/${scanId}/conversation/${pin.id}/${attempt}/artifacts/`;
  return (progress.artifacts??[]).filter(file => ARTIFACT_NAME.test(file.name) &&
    file.key === scope+file.name && file.bytes>0 && /^[a-f0-9]{64}$/.test(file.sha256));
}

function usesFinalArchive(pin:ReportPin) {
  const c=pin.insights?.conversation;
  return (c?.progress?.templateVersion??c?.templateVersion)===FINAL_XML_VERSION ||
    c?.progress?.artifacts?.some(file=>file.name===FINAL_XML_NAME);
}

/** Final hierarchies may retain only fragments of older replies. Report positive literal
 * observations by turn and mark everything else unknown; absence cannot establish churn. */
function finalFindings(scanId:string,pin:ReportPin,point:number,names:string[],rows:Map<string,CandidateObservation>) {
  const conversation=pin.insights?.conversation;
  const files=scopedFiles(scanId,pin);
  const archive=files.find(file=>file.name===FINAL_XML_NAME && file.contentType==='application/xml');
  const recording=files.find(file=>file.name==='video_001.mp4');
  let readable=0;
  const findings=TURN_IDS.map((id,index):InvestigatorFinding=>{
    const turn=index+1;
    const record=conversation?.progress?.turns?.find(t=>t.turn===id);
    const observation=rows.get(pin.id+':'+turn);
    const prompt=record?.prompt??conversation?.prompts?.[index]??null;
    const bound=!!archive && !!record?.submittedAt && record.exactPromptMatch===true &&
      observation?.state==='XML_REPLY' && observation.sha256===archive.sha256 &&
      observation.finalXml?.name===archive.name && observation.finalXml.sha256===archive.sha256;
    if (bound) readable++;
    const found=bound && observation.mentions?.[0]===true;
    const tracked=bound ? names.slice(1).filter((_,i)=>observation.mentions?.[i+1]===true) : [];
    const receipts:InvestigatorReceipt[]=[];
    if (archive) receipts.push({pinId:pin.id,turn,name:archive.name,sha256:archive.sha256,label:'Open final conversation XML'});
    if (recording) receipts.push({pinId:pin.id,turn,name:recording.name,sha256:recording.sha256,label:'Point recording · segment 1'});
    const detail=found ? `The captured reply to this exact prompt names ${names[0]}.`
      : bound ? 'Part of this reply is available. Its retained passage does not establish a mention of the tracked business.'
      : observation?.readError ? 'The final XML receipt could not be read or verified. Retry the evidence check to inspect this turn.'
      : archive ? 'The archive could not establish a readable reply for this exact submitted prompt.'
      : 'There is no final conversation XML receipt for this point.';
    return { id:`${pin.id}:${turn}:xml`, pinId:pin.id,point,turn,prompt,
      kind: found?'mention':'gap', title:found?`Name found in T${turn} reply`:`T${turn} name status unknown`,
      detail:detail+(tracked.length ? ` The retained text names ${tracked.join(', ')}.` : ''),
      receipts, ...(bound && observation.finalXml?.excerpt ? {xmlExcerpt:observation.finalXml.excerpt} : {}) };
  });
  return {findings,readable};
}

function collectPoint(
  scanId: string, pin: ReportPin, point: number, names: string[], observations: Map<string, CandidateObservation>,
  uiEvidence: ConversationUiEvidence[],
): PointEvidence {
  const conversation = pin.insights?.conversation;
  const progress = conversation?.progress;
  const files = scopedFiles(scanId,pin);
  const receipt = (file: ConversationReceipt, turn: number, label: string): InvestigatorReceipt =>
    ({ pinId: pin.id, turn, name: file.name, label, sha256: file.sha256 });
  const turns = TURN_IDS.map((id, index): TurnEvidence => {
    const number = index + 1;
    const turn = progress?.turns?.find(row => row.turn === id);
    const observation = observations.get(pin.id + ':' + number);
    const candidate = files.find(file => file.name === id + '.copy_candidate.txt');
    const captures = files.filter(file => file.name.startsWith(id + '_'))
      .sort((a, b) => b.name.localeCompare(a.name));
    const checkpoint = captures.find(file => file.name.endsWith('_turn_complete.xml'));
    // Numbered capture stems order historical screen states within a turn. Prefer the
    // completion screen, then the latest available screen from that same turn.
    const screenshot = captures.find(file => file.name.endsWith('_turn_complete.png'))
      ?? captures.find(file => file.name.endsWith('.png'));
    const xml = checkpoint ?? captures.find(file => file.name.endsWith('.xml'));
    const mentions = observation?.mentions;
    const readable = !!candidate && !!checkpoint && !!turn?.submittedAt && turn.exactPromptMatch === true
      && turn.state === 'CANDIDATE_UNVERIFIED' && turn.candidateReview === 'UNVERIFIED_CLIPBOARD_CANDIDATE'
      && observation?.state === 'READABLE_CANDIDATE' && candidate.sha256 === observation.sha256
      && typeof mentions?.[0] === 'boolean';
    const receipts: InvestigatorReceipt[] = [];
    const screenEvidence: TurnEvidence['screenEvidence'] = [];
    if (candidate) receipts.push(receipt(candidate, number, `T${number} saved text`));
    if (screenshot) receipts.push(receipt(screenshot, number, `T${number} screenshot`));
    if (xml) receipts.push(receipt(xml, number, `T${number} screen XML`));
    for (const item of uiEvidence) {
      if (item.pinId !== pin.id || item.turn !== number || !item.snippet) continue;
      const proof = captures.find(file => file.name === item.receiptName && file.name.endsWith('.xml')
        && file.sha256 === item.sha256);
      if (!proof || screenEvidence.some(row => row.receiptName === proof.name)) continue;
      screenEvidence.push({ turn: number, receiptName: proof.name, snippet: item.snippet });
      if (xml?.name !== proof.name) receipts.push(receipt(proof, number, `T${number} name on screen`));
    }
    if (!receipts.length) {
      const promptFile = files.find(file => file.name === id + '.prompt.txt');
      if (promptFile) receipts.push(receipt(promptFile, number, `T${number} prompt`));
    }
    let reason = observation?.readError ? 'the saved text receipt could not be read or verified' : 'the saved text could not be verified';
    if (!turn?.submittedAt) reason = 'submission was unconfirmed';
    else if (turn.exactPromptMatch !== true) reason = 'the submitted prompt could not be matched';
    else if (!candidate) reason = 'the text receipt is missing';
    else if (!checkpoint) reason = 'the completion screen is missing';
    else if (turn.candidateReview === 'REPEATED_CANDIDATE_REVIEW_REQUIRED') reason = 'the clipboard repeated earlier text';
    return {
      number, prompt: turn?.prompt ?? conversation?.prompts?.[index] ?? null,
      mentioned: readable ? mentions[0] : null,
      otherNames: readable ? names.slice(1).filter((_, i) => mentions[i + 1] === true) : [],
      reason, receipts, screenEvidence,
    };
  });
  const segment = files.find(file => file.name === 'video_001.mp4');
  return { pinId: pin.id, point, turns, sessionReceipt: segment ? receipt(segment, 1, 'Point recording · segment 1') : undefined };
}

// A changed prompt earlier in the conversation can change the follow-up answer.
function sameContext(point: PointEvidence, other: PointEvidence, through: number) {
  return point.turns.slice(0, through).every((turn, i) => !!turn.prompt && turn.prompt === other.turns[i].prompt);
}

export function investigateConversation(
  report: InvestigatorScan, data: Observations, uiEvidence: ConversationUiEvidence[] = [],
): ConversationInvestigation {
  const rows = new Map<string, CandidateObservation>();
  if (phraseKey(data.names[0] ?? '') === phraseKey(report.targetBusiness) && phraseKey(report.targetBusiness)) {
    for (const row of data.observations) rows.set(row.pinId + ':' + row.turn, row);
  }
  const points = report.pins.flatMap((pin,i)=>usesFinalArchive(pin) ? [] :
    [collectPoint(report.id,pin,i+1,data.names,rows,uiEvidence)]);
  const finalPoints = report.pins.flatMap((pin,i)=>usesFinalArchive(pin) ?
    [finalFindings(report.id,pin,i+1,data.names,rows)] : []);
  const findings = finalPoints.flatMap(point=>point.findings);
  let readableTurns = finalPoints.reduce((sum,point)=>sum+point.readable,0);
  let comparablePairs = 0;
  for (const point of points) {
    const { turns } = point;
    readableTurns += turns.filter(turn => turn.mentioned !== null).length;
    function add(kind: InvestigatorFinding['kind'], context: TurnEvidence[], title: string, detail: string, turn = context[context.length - 1]) {
      const receipts = context.flatMap(row => row.receipts);
      if (point.sessionReceipt) receipts.push({ ...point.sessionReceipt, turn: turn.number });
      const screenEvidence = context.flatMap(row => row.screenEvidence);
      findings.push({ id: `${point.pinId}:${turn.number}:${kind}`, kind, pinId: point.pinId, point: point.point,
        turn: turn.number, prompt: turn.prompt, title, detail, receipts, ...(screenEvidence.length ? { screenEvidence } : {}) });
    }
    let changes = 0;
    let firstComparable = 0;
    for (let i = 1; i < turns.length; i++) {
      const before = turns[i - 1], after = turns[i];
      if (before.mentioned === null || after.mentioned === null) continue;
      comparablePairs++;
      if (!firstComparable) firstComparable = i;
      if (before.mentioned === after.mentioned) continue;
      changes++;
      const loss = before.mentioned;
      const title = loss ? `Name dropped from T${i} to T${i + 1}` : `Name appeared from T${i} to T${i + 1}`;
      const parts = [loss
        ? `${report.targetBusiness} appeared in the T${i} text and was absent from the T${i + 1} text.`
        : `${report.targetBusiness} was absent from the T${i} text and appeared in the T${i + 1} text.`];
      if (loss && after.screenEvidence.length)
        parts.push(`The T${i + 1} screen still shows the name. Compare the screen and saved text before interpreting this change.`);
      if (after.otherNames.length) parts.push(`The T${i + 1} text also names ${after.otherNames.join(', ')}.`);
      const matched = points.filter(other => sameContext(point, other, i + 1)
        && other.turns[i - 1].mentioned === before.mentioned && other.turns[i].mentioned !== null);
      if (matched.length > 1) {
        const repeats = matched.filter(other => other.turns[i].mentioned === after.mentioned).length;
        parts.push(`The same change occurred at ${repeats} of ${matched.length} points with this prompt chain and the same starting mention status.`);
      }
      add(loss ? 'loss' : 'gain', [before, after], title, parts.join(' '));
    }
    const gaps = turns.filter(turn => turn.mentioned === null);
    if (gaps.length) {
      // Group one point's consecutive or disjoint unknowns without comparing across them.
      const selected = gaps[0];
      const labels = gaps.map(turn => 'T' + turn.number).join(', ');
      const title = gaps.length === 4 ? 'All four turns lack readable text' : `Unknown text mention at ${labels}`;
      const context = turns.filter(turn => turn.mentioned === null
        || gaps.some(gap => Math.abs(turn.number - gap.number) === 1));
      const detail = context.map(turn => turn.mentioned === null
        ? `T${turn.number} is unknown because ${turn.reason}.`
        : `The saved T${turn.number} text ${turn.mentioned ? 'mentions' : 'does not mention'} ${report.targetBusiness}.`).join(' ');
      add('gap', context, title, detail, selected);
    }
    if (!changes && firstComparable) {
      const first = turns[firstComparable - 1];
      const range = [first];
      for (const turn of turns.slice(firstComparable)) {
        if (turn.mentioned !== first.mentioned) break;
        range.push(turn);
      }
      const last = range[range.length - 1];
      add('stable', range, `Name ${first.mentioned ? 'present' : 'absent'} from T${first.number} through T${last.number}`,
        'These consecutive saved texts agree on the tracked name. Review the text or screen for recommendation context.');
    }
  }
  const order = { loss: 0, gain: 1, mention:2, gap: 3, stable: 4 };
  findings.sort((a, b) => order[a.kind] - order[b.kind] || a.point - b.point || a.turn - b.turn);
  const loss = findings.find(finding => finding.kind === 'loss');
  const gap = findings.find(finding => finding.kind === 'gap');
  let nextStep = 'Review a pair of saved texts alongside the screen receipts to check how the business was described.';
  if(data.readFailureCount) nextStep='Retry the evidence check for the unreadable receipts before interpreting these gaps.';
  else if (loss) nextStep = `Review both texts at point ${loss.point}, T${loss.turn - 1} and T${loss.turn}, including alternate names. To test repeatability, repeat that point with the same question chain.`;
  else if (reportOpen(report.status) && gap) nextStep = 'Reopen the investigation when the active scan finishes and more receipts are available.';
  else if (gap?.xmlExcerpt) nextStep = `Inspect point ${gap.point} at T${gap.turn}. Compare the retained reply with the recording to check whether the business was named.`;
  else if (gap) nextStep = `Inspect point ${gap.point} at T${gap.turn}. If its receipts cannot resolve the missing answer, rerun that point with the same question chain.`;
  else if (finalPoints.length) nextStep = 'Open the XML beside a reply and compare its retained passage with the captured conversation.';
  else if (!findings.length) nextStep = 'There are no captured points available to investigate.';
  return { totalPins: report.totalPins ?? report.pins.length, finalXmlPoints: finalPoints.length, readableTurns, readFailureCount:data.readFailureCount??0, comparablePairs,
    lossCount: findings.filter(finding => finding.kind === 'loss').length, findings, nextStep };
}
