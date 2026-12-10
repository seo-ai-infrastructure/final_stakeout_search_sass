import type { TemplateVar } from './rpaRules';

export const CONVERSATION_SURFACE = 'mobile_conversation';
export const CONVERSATION_VERSION = 'conversation-google-native-1.8-video-first';
export const FINAL_XML_VERSION = 'conversation-google-native-1.9-final-xml';
export const FINAL_XML_NAME = 'conversation_final.xml';
export type ConversationVersion = typeof CONVERSATION_VERSION | typeof FINAL_XML_VERSION;

export function supportedConversationVersion(version: unknown): version is ConversationVersion {
  return version === CONVERSATION_VERSION || version === FINAL_XML_VERSION;
}
export const TURN_IDS = ['t01', 't02', 't03', 't04'] as const;
export type TurnId = typeof TURN_IDS[number];
export const PROMPT_KEYS = ['turn_01_prompt', 'turn_02_prompt', 'turn_03_prompt', 'turn_04_prompt'] as const;
export const SAFE_ID = /^[A-Za-z0-9_-]{1,96}$/;
/** Original jobs have no retry key. Retried jobs carry the identity of their accepted quote. */
export function conversationRetryKey(insights: unknown): string | null {
  const key = (insights as { conversation?: { retryKey?: unknown } } | null)?.conversation?.retryKey;
  return typeof key === 'string' && /^[a-f0-9]{64}$/.test(key) ? key : null;
}
export const ARTIFACT_NAME = /^(?:conversation_final\.xml|t0[1-4]\.(?:prompt|copy_candidate)\.txt|t0[1-4]_\d{4}_[a-z0-9_]{1,72}\.(?:png|xml)|video_\d{3}\.mp4)$/;
const UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

export function exactPrompts(value: unknown): [string, string, string, string] {
  if (!Array.isArray(value) || value.length !== 4 || value.some(p => typeof p !== 'string' || !p.trim() || p.length > 200 || /[\x00-\x1f\x7f]/.test(p)))
    throw new Error('CONVERSATION_FOUR_VALID_PROMPTS_REQUIRED');
  return value as [string, string, string, string];
}

export function validateConversationTemplate(vars: TemplateVar[]) {
  for (const key of [...PROMPT_KEYS, 'pin_id', 'template_version', 'evidence_video_mode']) {
    const v = vars.find(v => v.key === key);
    if (!v || !/^(string|textarea)$/i.test(v.type)) throw new Error('CONVERSATION_TEMPLATE_VARIABLE_MISSING ' + key);
  }
  if (vars.find(v => v.key === 'evidence_video_mode')?.value !== 'worker') throw new Error('CONVERSATION_WORKER_OBSERVER_REQUIRED');
  const version = vars.find(v => v.key === 'template_version')?.value;
  if (!supportedConversationVersion(version)) throw new Error('CONVERSATION_TEMPLATE_VERSION_MISMATCH');
  return version;
}

export function conversationVars(attempt: string, prompts: unknown, version: ConversationVersion = CONVERSATION_VERSION): Record<string, string> {
  if (!SAFE_ID.test(attempt)) throw new Error('CONVERSATION_INVALID_ATTEMPT');
  return {
    ...Object.fromEntries(PROMPT_KEYS.map((key, i) => [key, exactPrompts(prompts)[i]])),
    evidence_video_mode: 'worker',
    template_version: version,
  };
}

export function attemptDirectory(attempt: string, pointer: string, meta: string, version: ConversationVersion = CONVERSATION_VERSION): string {
  if (!SAFE_ID.test(attempt)) throw new Error('CONVERSATION_INVALID_ATTEMPT');
  const base = '/sdcard/stakeout/' + attempt + '_conversation/';
  const directory = pointer.trim();
  if (!directory.startsWith(base) || !/^run_\d+_\d+$/.test(directory.slice(base.length))) throw new Error('CONVERSATION_INVALID_DIRECTORY');
  const kv = Object.fromEntries(meta.split(/\r?\n/).filter(v => v.includes('=')).map(v => [v.slice(0, v.indexOf('=')), v.slice(v.indexOf('=') + 1)]));
  if (kv.pin_id !== attempt || kv.schema !== 'stakeout.conversation.raw.v2' || kv.surface !== 'GOOGLE_APP' || kv.template_version !== version || kv.video_mode !== 'worker')
    throw new Error('CONVERSATION_META_MISMATCH');
  return directory;
}

export function parseMarker(s: string) {
  const a = s.trim().split('\t');
  return a.length === 2 && UTC.test(a[0]) ? { at: a[0], state: a[1] } : null;
}
export function parseRecordingTerminal(s: string) {
  const a = s.trim().split('\t');
  return a.length === 4 && UTC.test(a[0]) && ['STOPPED','LIMIT','HEARTBEAT_TIMEOUT','RECORDER_ERROR'].includes(a[1]) && a.slice(2).every(n => /^\d+$/.test(n))
    ? {at:a[0],reason:a[1],completed:Number(a[2]),failed:Number(a[3])} : null;
}
export function artifactType(n: string) {
  return n.endsWith('.mp4') ? 'video/mp4' : n.endsWith('.png') ? 'image/png' : n.endsWith('.xml') ? 'application/xml' : 'text/plain; charset=utf-8';
}
export function parseConversationReceipt(name: string, raw: string) {
  const [at, sha256, size, filename, ...extra] = raw.trim().split('\t');
  if (!ARTIFACT_NAME.test(name) || extra.length || filename !== name || !UTC.test(at) || !/^[a-f0-9]{64}$/.test(sha256) || !/^\d+$/.test(size)) throw new Error('CONVERSATION_INVALID_RECEIPT');
  const bytes = Number(size), limit = (name.endsWith('.mp4') ? 40 : name.endsWith('.png') ? 12 : 4) * 1024 * 1024;
  if (!Number.isSafeInteger(bytes) || bytes <= 0 || bytes > limit) throw new Error('CONVERSATION_INVALID_ARTIFACT_SIZE');
  return {name, at, sha256, bytes, contentType:artifactType(name)};
}
export type ConversationReceipt = ReturnType<typeof parseConversationReceipt> & {key: string};
export type ConversationTurn = {
  turn: TurnId; prompt: string;
  state: 'NOT_OBSERVED' | 'SUBMITTED' | 'REPLY_OBSERVED' | 'REPLY_ARCHIVED' | 'CANDIDATE_UNVERIFIED' | 'CAPTURE_NOT_CONFIRMED' | 'UNKNOWN';
  submittedAt: string | null; terminalAt: string | null; candidateReview: string | null; exactPromptMatch: boolean | null;
  recommendations: null; citations: null; contactReadiness: null;
};
export function initialTurns(prompts: unknown): ConversationTurn[] {
  const p = exactPrompts(prompts);
  return TURN_IDS.map((turn,i) => ({turn,prompt:p[i],state:'NOT_OBSERVED',submittedAt:null,terminalAt:null,candidateReview:null,exactPromptMatch:null,recommendations:null,citations:null,contactReadiness:null}));
}
export function advanceTurn(turn: ConversationTurn, kind: 'submitted' | 'candidate_ready' | 'turn_ready' | 'observed', raw: string) {
  const mark = parseMarker(raw);
  if (!mark) return;
  if (kind === 'submitted') {
    turn.submittedAt = mark.at;
    if (turn.state === 'NOT_OBSERVED') turn.state = 'SUBMITTED';
  } else if (kind === 'observed') {
    if (turn.submittedAt && mark.at >= turn.submittedAt && mark.state === 'REPLY_VISIBLE') {
      turn.terminalAt = mark.at;
      turn.state = 'REPLY_OBSERVED';
    }
  } else if (kind === 'candidate_ready') {
    turn.candidateReview = mark.state;
    if (turn.state === 'SUBMITTED') turn.state = 'CANDIDATE_UNVERIFIED';
  } else {
    turn.terminalAt = mark.at;
    turn.state = mark.state === 'CANDIDATE_SAVED_UNVERIFIED' ? 'CANDIDATE_UNVERIFIED' : 'CAPTURE_NOT_CONFIRMED';
  }
}


type FinalXmlProgress = {
  templateVersion?: string; session?: string; safeToRelease?: boolean; finalReplyMatched?: boolean; finalXmlMatchedTurns?: TurnId[];
  sessionTerminal?: { state?: string }; recordingTerminal?: { reason?: string; completed?: number; failed?: number };
  turns?: Partial<ConversationTurn>[]; errors?: unknown[]; artifacts?: Partial<ConversationReceipt>[];
};

/** Check the final archive and video transfer separately from four-turn semantic coverage. */
export function canCleanFinalXmlCapture(progress: unknown): boolean {
  const p = progress as FinalXmlProgress | null;
  if (p?.templateVersion !== FINAL_XML_VERSION || p.session !== 'TERMINAL' || p.safeToRelease !== true ||
      !['FINAL_XML_SAVED', 'PARTIAL'].includes(p.sessionTerminal?.state ?? '') ||
      !Array.isArray(p.errors) || p.errors.length || !Array.isArray(p.artifacts) ||
      p.recordingTerminal?.reason !== 'STOPPED' || p.recordingTerminal.failed !== 0) return false;
  const videos = p.artifacts.filter(a => a?.contentType === 'video/mp4');
  return videos.length > 0 && p.recordingTerminal.completed === videos.length &&
    videos.every((_, index) => videos.some(r => r.name === 'video_' + String(index + 1).padStart(3, '0') + '.mp4')) &&
    p.artifacts.filter(a => a?.name === FINAL_XML_NAME && a.contentType === 'application/xml').length === 1;
}

/** Used by final settlement and by multi-point admission against a stored single-pin run. */
export function isFinalXmlCaptureComplete(progress: unknown): boolean {
  if (!canCleanFinalXmlCapture(progress)) return false;
  const p = progress as FinalXmlProgress;
  if (p.finalReplyMatched !== true || p.sessionTerminal?.state !== 'FINAL_XML_SAVED' ||
      !Array.isArray(p.turns) || p.turns.length !== TURN_IDS.length ||
      !Array.isArray(p.finalXmlMatchedTurns) || !p.finalXmlMatchedTurns.includes('t04')) return false;
  const turns = p.turns;
  const prompts = turns.map(t => typeof t?.prompt === 'string' ? t.prompt.normalize('NFC').replace(/\s+/gu, ' ').trim().toLowerCase() : '');
  if (prompts.includes('') || new Set(prompts).size !== TURN_IDS.length) return false;
  const archiveTime = p.artifacts!.find(a => a?.name === FINAL_XML_NAME)?.at;
  if (!archiveTime || !UTC.test(archiveTime)) return false;
  return TURN_IDS.every((id, index) => {
    const t = turns[index];
    if (t?.turn !== id || t.exactPromptMatch !== true || typeof t.submittedAt !== 'string' || !UTC.test(t.submittedAt) ||
        t.submittedAt > archiveTime || (index > 0 && t.submittedAt < (turns[index-1]?.submittedAt ?? '')) ||
        !p.artifacts!.some(a => a?.name === id + '.prompt.txt')) return false;
    if (p.finalXmlMatchedTurns!.includes(id)) return true;
    const until = turns[index+1]?.submittedAt ?? archiveTime;
    return t.state === 'REPLY_OBSERVED' && typeof t.terminalAt === 'string' && UTC.test(t.terminalAt) &&
      t.terminalAt >= t.submittedAt && t.terminalAt <= until;
  });
}
