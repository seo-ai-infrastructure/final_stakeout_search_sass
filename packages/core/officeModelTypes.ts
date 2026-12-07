/** Hosted interpretation is optional and separate from verified scan measurements. */
export type OfficeModelProvider = 'openai' | 'anthropic';
export type OfficeFundingMode = 'managed' | 'byok';
export type OfficeModelSelection = {
  profileVersion: 'office-model.v1'; fundingMode: OfficeFundingMode; provider: OfficeModelProvider;
  model: string; credentialId: string | null; credentialVersion: string;
  maxCostMicros: number; maxOutputTokens: number;
};
export type OfficeModelInterpretation = {
  summary: string;
  findings: { title: string; interpretation: string; recommendedAction: string; evidencePinIds: string[]; observationIds: string[] }[];
  limitations: string[]; inspectedPinIds: string[];
};
export type OfficeModelEnrichment = {
  status: 'succeeded' | 'blocked' | 'failed' | 'unknown';
  interpretation?: OfficeModelInterpretation;
  usage: { inputTokens: number; outputTokens: number; costMicros: number; reservedMicros: number };
  reason?: string; retryable: boolean;
  provider: OfficeModelProvider; model: string; fundingMode: OfficeFundingMode;
};
export type OfficeModelSettings = {
  fundingMode: OfficeFundingMode; provider: OfficeModelProvider; ready: boolean; vaultReady: boolean;
  providers: { id: OfficeModelProvider; label: string; model: string; managedAvailable: boolean; hasKey: boolean; keyLast4: string | null }[];
  limits: { maxCostMicros: number; dailyCostMicros: number; maxOutputTokens: number };
  usageToday: { costMicros: number; reservedMicros: number; inputTokens: number; outputTokens: number };
  note: string;
};

/** USD micros: 1,000,000 units = one US dollar. Frozen prices exclude discounts. */
export const OFFICE_MODEL_PROFILES = {
  openai: { label: 'OpenAI', model: 'gpt-5.4-mini-2026-03-17', inputMicrosPerToken: 0.75, outputMicrosPerToken: 4.5, env: 'OFFICE_OPENAI_API_KEY' },
  anthropic: { label: 'Claude', model: 'claude-haiku-4-5-20251001', inputMicrosPerToken: 1, outputMicrosPerToken: 5, env: 'OFFICE_ANTHROPIC_API_KEY' },
} as const;
export const OFFICE_MODEL_LIMITS = { maxCostMicros: 100_000, dailyCostMicros: 3_000_000, maxOutputTokens: 1600, maxRequests: 3, maxInputBytes: 24_000 } as const;
