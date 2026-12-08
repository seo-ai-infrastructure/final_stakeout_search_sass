import type { TemplateVar } from './rpaRules';

export const CONVERSATION_SURFACE = 'mobile_conversation';
export const CONVERSATION_VERSION = 'conversation-google-native-1.7-worker-observer';
export const TURN_IDS = ['t01', 't02', 't03', 't04'] as const;
export type TurnId = typeof TURN_IDS[number];
export const PROMPT_KEYS = ['turn_01_prompt', 'turn_02_prompt', 'turn_03_prompt', 'turn_04_prompt'] as const;
export const SAFE_ID = /^[A-Za-z0-9_-]{1,96}$/;
export const ARTIFACT_NAME = /^(?:t0[1-4]\.(?:prompt|copy_candidate)\.txt|t0[1-4]_\d{4}_[a-z0-9_]{1,72}\.(?:png|xml)|video_\d{3}\.mp4)$/;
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
  if (vars.find(v => v.key === 'template_version')?.value !== CONVERSATION_VERSION)
    throw new Error('CONVERSATION_TEMPLATE_VERSION_MISMATCH');
}

export function conversationVars(attempt: string, prompts: unknown): Record<string, string> {
  if (!SAFE_ID.test(attempt)) throw new Error('CONVERSATION_INVALID_ATTEMPT');
  return {
    ...Object.fromEntries(PROMPT_KEYS.map((key, i) => [key, exactPrompts(prompts)[i]])),
    evidence_video_mode: 'worker',
    template_version: CONVERSATION_VERSION,
  };
}

export function attemptDirectory(attempt: string, pointer: string, meta: string): string {
  if (!SAFE_ID.test(attempt)) throw new Error('CONVERSATION_INVALID_ATTEMPT');
  const base = '/sdcard/stakeout/' + attempt + '_conversation/';
  const directory = pointer.trim();
  if (!directory.startsWith(base) || !/^run_\d+_\d+$/.test(directory.slice(base.length))) throw new Error('CONVERSATION_INVALID_DIRECTORY');
  const kv = Object.fromEntries(meta.split(/\r?\n/).filter(v => v.includes('=')).map(v => [v.slice(0, v.indexOf('=')), v.slice(v.indexOf('=') + 1)]));
  if (kv.pin_id !== attempt || kv.schema !== 'stakeout.conversation.raw.v2' || kv.surface !== 'GOOGLE_APP' || kv.template_version !== CONVERSATION_VERSION || kv.video_mode !== 'worker')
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
  state: 'NOT_OBSERVED' | 'SUBMITTED' | 'CANDIDATE_UNVERIFIED' | 'CAPTURE_NOT_CONFIRMED' | 'UNKNOWN';
  submittedAt: string | null; terminalAt: string | null; candidateReview: string | null; exactPromptMatch: boolean | null;
  recommendations: null; citations: null; contactReadiness: null;
};
export function initialTurns(prompts: unknown): ConversationTurn[] {
  const p = exactPrompts(prompts);
  return TURN_IDS.map((turn,i) => ({turn,prompt:p[i],state:'NOT_OBSERVED',submittedAt:null,terminalAt:null,candidateReview:null,exactPromptMatch:null,recommendations:null,citations:null,contactReadiness:null}));
}
export function advanceTurn(turn: ConversationTurn, kind: 'submitted' | 'candidate_ready' | 'turn_ready', raw: string) {
  const mark = parseMarker(raw);
  if (!mark) return;
  if (kind === 'submitted') {
    turn.submittedAt = mark.at;
    if (turn.state === 'NOT_OBSERVED') turn.state = 'SUBMITTED';
  } else if (kind === 'candidate_ready') {
    turn.candidateReview = mark.state;
    if (turn.state === 'SUBMITTED') turn.state = 'CANDIDATE_UNVERIFIED';
  } else {
    turn.terminalAt = mark.at;
    turn.state = mark.state === 'CANDIDATE_SAVED_UNVERIFIED' ? 'CANDIDATE_UNVERIFIED' : 'CAPTURE_NOT_CONFIRMED';
  }
}
