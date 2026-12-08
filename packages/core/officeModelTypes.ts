/** Hosted interpretation is optional and separate from verified scan measurements. */
export type OfficeModelProvider = 'openai' | 'anthropic' | 'google';
export type OfficeFundingMode = 'managed' | 'byok';
export type OfficeGoogleConnection = { mode: 'express' } | { mode: 'project'; projectId: string; location: 'global' };
export type OfficeAnthropicConnection = { workspaceId: string };
export type OfficeModelSelection = {
  profileVersion: 'office-model.v1'; fundingMode: OfficeFundingMode; provider: OfficeModelProvider;
  model: string; credentialId: string | null; credentialVersion: string;
  maxCostMicros: number; maxOutputTokens: number;
  google?: OfficeGoogleConnection;
  anthropic?: OfficeAnthropicConnection;
};
export type OfficeModelInterpretation = {
  summary: string;
  findings: { title: string; interpretation: string; recommendedAction: string; evidencePinIds: string[]; observationIds: string[] }[];
  limitations: string[]; inspectedPinIds: string[];
};
/** Fixed diagnostics only: rejected model prose and unknown property names are never retained. */
export const OFFICE_MODEL_VALIDATION_LABELS = {
  OUTPUT_OBJECT_REQUIRED: 'The answer must be a JSON object.',
  EXTRA_FIELDS: 'The answer contains fields outside the required format.',
  FINDINGS_COUNT: 'The answer must contain one to four findings.',
  FINDING_OBJECT_REQUIRED: 'Each finding must be a JSON object.',
  TEXT_REQUIRED: 'A required prose field is missing or empty.',
  TEXT_TOO_LONG: 'A prose field exceeds its length limit.',
  CONTROL_CHARACTER: 'A prose field contains unsupported control characters.',
  NUMERIC_PROSE: 'A prose field contains a digit, written number, ordinal, or percent measure. Keep prose qualitative; verified numbers belong in the metric table.',
  URL_EMAIL_OR_CREDENTIAL: 'A prose field contains a URL, email address, or credential pattern.',
  QUALIFIER_REQUIRED: 'The interpretation must be qualified as a hypothesis.',
  UNSUPPORTED_CERTAINTY: 'The answer claims an unsupported certainty or guarantee.',
  EXECUTED_ACTION_CLAIM: 'The answer describes an action as already executed.',
  PIN_REFERENCES_INVALID: 'Pin citations must use one to four inspected pin IDs.',
  OBSERVATION_REFERENCES_INVALID: 'Observation citations must use one to six loaded observation IDs.',
  PIN_NOT_LINKED_TO_OBSERVATION: 'A cited pin is not supported by a cited observation.',
  OBSERVATION_NOT_LINKED_TO_PIN: 'A cited observation is not linked to a cited pin.',
  OUTPUT_NOT_JSON: 'The provider answer is not valid JSON.',
  OUTPUT_INCOMPLETE: 'The provider did not finish a complete answer.',
  OUTPUT_FORMAT_INVALID: 'The provider returned an unsupported answer format.',
} as const;
export type OfficeModelValidationCode = keyof typeof OFFICE_MODEL_VALIDATION_LABELS;
type OfficeModelFindingPath = `findings[${0 | 1 | 2 | 3}]`;
export type OfficeModelValidationPath = '$' | 'findings' | OfficeModelFindingPath |
  `${OfficeModelFindingPath}.${'title' | 'interpretation' | 'recommendedAction' | 'evidencePinIds' | 'observationIds'}`;
export const OFFICE_MODEL_NUMERIC_GUIDANCE = {
  digit: 'Use qualitative wording instead of numeric characters. Leave measurements in the verified metric table.',
  cardinal: 'Avoid count words and counting phrases. Say "A possible explanation" rather than "one possible explanation", or "another" rather than "one another".',
  ordinal: 'Avoid ordered steps and rank positions. Use "leading local results" and "additional review"; the source categories first-party and third-party remain allowed.',
  fraction: 'Do not state fractions, ratios, or multipliers. Describe the supported difference qualitatively.',
  percent: 'Do not state or spell out percentages or percent units. Refer to the observed presence or absence instead.',
} as const;
export type OfficeModelNumericKind = keyof typeof OFFICE_MODEL_NUMERIC_GUIDANCE;
export type OfficeModelValidationIssue =
  | { code: 'NUMERIC_PROSE'; path: OfficeModelValidationPath; numericKind?: OfficeModelNumericKind }
  | { code: Exclude<OfficeModelValidationCode,'NUMERIC_PROSE'>; path: OfficeModelValidationPath; numericKind?: never };
export type OfficeModelValidation = { issues: OfficeModelValidationIssue[] };
/** Re-read saved feedback through the same allowlist before placing it in a repair request. */
export function sanitizeOfficeModelValidation(value: unknown): OfficeModelValidation | undefined {
  if (!value || typeof value !== 'object' || !Array.isArray((value as { issues?: unknown }).issues)) return undefined;
  const issues: OfficeModelValidation['issues'] = [];
  for (const item of (value as { issues: unknown[] }).issues.slice(0,8)) {
    if (!item || typeof item !== 'object') continue;
    const { code, path, numericKind } = item as { code?: unknown; path?: unknown; numericKind?: unknown };
    if (typeof code !== 'string' || !Object.hasOwn(OFFICE_MODEL_VALIDATION_LABELS,code) || typeof path !== 'string' ||
      !/^(?:\$|findings|findings\[[0-3]\](?:\.(?:title|interpretation|recommendedAction|evidencePinIds|observationIds))?)$/.test(path)) continue;
    if (!issues.some(i => i.code === code && i.path === path)) {
      const safePath=path as OfficeModelValidationPath;
      if(code==='NUMERIC_PROSE')issues.push({code,path:safePath,...(typeof numericKind==='string'&&Object.hasOwn(OFFICE_MODEL_NUMERIC_GUIDANCE,numericKind)?{numericKind:numericKind as OfficeModelNumericKind}:{})});
      else issues.push({code:code as Exclude<OfficeModelValidationCode,'NUMERIC_PROSE'>,path:safePath});
    }
  }
  return issues.length ? {issues} : undefined;
}
/** Safe diagnostics only: never persist a provider's free-form error payload. */
export type OfficeProviderError = {
  httpStatus: number;
  category: 'CREDIT_REQUIRED' | 'SPEND_LIMIT' | 'AUTHENTICATION' | 'PERMISSION_DENIED' | 'MODEL_UNAVAILABLE' |
    'SCHEMA_INVALID' | 'REQUEST_INVALID' | 'REQUEST_TOO_LARGE' | 'RATE_LIMIT' | 'PROVIDER_UNCERTAIN' | 'HTTP_REJECTED' |
    'WORKSPACE_REQUIRED' | 'WORKSPACE_UNAVAILABLE' | 'CREDENTIAL_UNSUPPORTED' | 'ORGANIZATION_BLOCKED';
  contentType?: 'JSON' | 'HTML' | 'TEXT' | 'OTHER' | 'MISSING';
  responseState?: 'JSON' | 'NON_JSON' | 'EMPTY' | 'OVERSIZE' | 'READ_ERROR';
  errorType?: 'invalid_request_error' | 'authentication_error' | 'billing_error' | 'permission_error' | 'not_found_error' | 'request_too_large' | 'rate_limit_error' | 'api_error' | 'timeout_error' | 'overloaded_error' | 'OTHER';
  errorCode?: 'enforced_spend_limit_reached' | 'insufficient_quota' | 'insufficient_credits' | 'billing_hard_limit_reached' | 'billing_not_active' | 'model_not_found' | 'invalid_json_schema' | 'invalid_schema' | 'organization_on_hold' | 'claude_code_key_creator_not_member' | 'OTHER';
  hints?: ('OUTPUT_FORMAT' | 'SCHEMA_COMPLEXITY' | 'UNSUPPORTED' | 'API_VERSION' | 'MODEL' | 'MAX_TOKENS' | 'MESSAGES' | 'BETA' | 'BILLING' | 'QUOTA' | 'USAGE_LIMIT')[];
};
export type OfficeConnectionCheck = {
  status: 'accessible' | 'blocked' | 'failed' | 'unavailable';
  reason: string; provider: OfficeModelProvider; model: string; checkedAt: string;
  providerError?: OfficeProviderError; inferenceTested: false;
};
export type OfficeModelEnrichment = {
  status: 'succeeded' | 'blocked' | 'failed' | 'unknown';
  interpretation?: OfficeModelInterpretation;
  usage: { inputTokens: number; outputTokens: number; costMicros: number; reservedMicros: number };
  reason?: string; retryable: boolean;
  providerError?: OfficeProviderError;
  validation?: OfficeModelValidation;
  provider: OfficeModelProvider; model: string; fundingMode: OfficeFundingMode;
};
export type OfficeModelSettings = {
  fundingMode: OfficeFundingMode; provider: OfficeModelProvider; model: string; ready: boolean; vaultReady: boolean;
  /** Selected Google scope: environment configuration for managed, credential metadata for BYOK. */
  google?: OfficeGoogleConnection;
  anthropic?: OfficeAnthropicConnection;
  providers: { id: OfficeModelProvider; label: string; model: string; models: { id: string; label: string; maxOutputTokens: number; googleModes?: ('express'|'project')[] }[]; managedAvailable: boolean; hasKey: boolean; keyLast4: string | null; google?: OfficeGoogleConnection; anthropic?: OfficeAnthropicConnection }[];
  limits: { maxCostMicros: number; dailyCostMicros: number; maxOutputTokens: number };
  usageToday: { costMicros: number; reservedMicros: number; inputTokens: number; outputTokens: number };
  note: string;
};

/** USD micros: 1,000,000 units = one US dollar. Estimates exclude discounts and promotional credits. */
export const OFFICE_MODEL_PROFILES = {
  openai: { label: 'OpenAI', model: 'gpt-5.4-mini-2026-03-17', inputMicrosPerToken: 0.75, outputMicrosPerToken: 4.5, env: 'OFFICE_OPENAI_API_KEY', maxOutputTokens: 1600 },
  anthropic: { label: 'Claude', model: 'claude-haiku-4-5-20251001', inputMicrosPerToken: 1, outputMicrosPerToken: 5, env: 'OFFICE_ANTHROPIC_API_KEY', maxOutputTokens: 1600 },
  google: { label: 'Google Cloud', model: 'gemini-3.8-flash', inputMicrosPerToken: 1.5, outputMicrosPerToken: 7.5, env: 'OFFICE_GOOGLE_API_KEY', maxOutputTokens: 4096 },
} as const;
export type OfficeModelProfile = {
  provider: OfficeModelProvider; label: string; model: string; inputMicrosPerToken: number;
  outputMicrosPerToken: number; env: string; maxOutputTokens: number;
  googleModes?: readonly ('express'|'project')[];
};
/** Callable, tested profiles only. Provider credentials never authorize arbitrary Model Garden IDs. */
export const OFFICE_MODEL_CATALOG: readonly OfficeModelProfile[] = [
  { ...OFFICE_MODEL_PROFILES.openai, provider:'openai',label:'GPT-5.4 mini' },
  { ...OFFICE_MODEL_PROFILES.anthropic, provider:'anthropic',label:'Claude Haiku 4.5' },
  { ...OFFICE_MODEL_PROFILES.google, provider:'google',label:'Gemini 3.8 Flash',googleModes:['express','project'] },
  { ...OFFICE_MODEL_PROFILES.google, provider:'google',model:'gemini-3.5-flash-lite',label:'Gemini 3.5 Flash-Lite',inputMicrosPerToken:0.3,outputMicrosPerToken:2.5,googleModes:['project'] },
];
export function officeModelProfile(provider:OfficeModelProvider,model?:string):OfficeModelProfile|null {
  const id=model??OFFICE_MODEL_PROFILES[provider]?.model;
  return OFFICE_MODEL_CATALOG.find(profile=>profile.provider===provider&&profile.model===id)??null;
}
export const OFFICE_MODEL_LIMITS = { maxCostMicros: 100_000, dailyCostMicros: 3_000_000, maxOutputTokens: 1600, maxRequests: 3, maxInputBytes: 24_000 } as const;
