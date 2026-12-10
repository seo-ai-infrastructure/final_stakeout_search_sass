import { FINAL_XML_NAME, FINAL_XML_VERSION } from '@stakeout/core/conversationCapture';
import type { CandidateObservation } from '@stakeout/core/conversationObservations';
import type { ConversationReport } from './conversationReport';

type Point = ConversationReport['pins'][number];

export function finalXmlReceipt(point?: Point) {
  return point?.insights?.conversation?.progress?.artifacts?.find(file => file.name === FINAL_XML_NAME);
}

export function usesFinalXml(point?: Point) {
  const conversation = point?.insights?.conversation;
  return (conversation?.progress?.templateVersion ?? conversation?.templateVersion) === FINAL_XML_VERSION || !!finalXmlReceipt(point);
}

/** Reruns can replace a point's capture. Only use observations from its current receipt. */
export function receiptObservation(data: {observations: CandidateObservation[]} | null, point: Point | undefined, turn: number) {
  const sha = finalXmlReceipt(point)?.sha256;
  if (!point || !sha) return undefined;
  return data?.observations.find(o => o.pinId === point.id && o.turn === turn && o.sha256 === sha &&
    (o.finalXml ? o.finalXml.name === FINAL_XML_NAME && o.finalXml.sha256 === sha : o.state === 'UNAVAILABLE'));
}

export type XmlReadState = 'readable' | 'noExcerpt' | 'unread' | 'failed' | 'noArchive';

export function xmlReadState(point:Point, observation:CandidateObservation|undefined):XmlReadState {
  if (!finalXmlReceipt(point)) return 'noArchive';
  if (!observation) return 'unread';
  if (observation.readError==='RECEIPT_READ_FAILED') return 'failed';
  if (observation.state==='XML_REPLY'&&observation.finalXml?.excerpt) return 'readable';
  return observation.finalXml ? 'noExcerpt' : 'failed';
}

export type MatrixCaptureStatus = 'Read' | 'Unread' | 'Error' | 'No text' | 'Live' | 'Saved' | 'S' | '—';

export function captureMatrixStatus(readState: XmlReadState | undefined, t: {state:string; submittedAt:string|null}): [MatrixCaptureStatus,string] {
  return readState==='readable'?['Read','Readable reply, business mention unknown']:
    readState==='unread'?['Unread','XML available, still unread']:
    readState==='failed'?['Error','Could not read the XML receipt']:
    readState==='noExcerpt'?['No text','No attributable reply excerpt']:
    t.state==='REPLY_OBSERVED'?['Live','Live reply checkpoint, no verified receipt']:
    t.state==='REPLY_ARCHIVED'?['Saved','Reply archived, no verified receipt']:t.submittedAt?['S','Submission recorded']:['—','No submission recorded'];
}
