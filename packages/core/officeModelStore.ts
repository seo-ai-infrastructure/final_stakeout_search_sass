import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Prisma } from '@stakeout/db';
import { InputError } from './grid';
import { OFFICE_MODEL_PROFILES, OFFICE_MODEL_LIMITS, type OfficeModelProvider, type OfficeFundingMode, type OfficeModelSelection, type OfficeModelSettings, type OfficeModelEnrichment } from './officeModelTypes';

const database = async () => (await import('@stakeout/db')).db;
type Tx = Prisma.TransactionClient;
export class OfficeModelError extends InputError {
  constructor(public code: string, message: string, status = 409) { super(message, status); this.name = 'OfficeModelError'; }
}
export const OFFICE_MODEL_SCHEMA_SQL = [
  `CREATE TABLE IF NOT EXISTS "OfficeModelCredential" (
    "id" TEXT PRIMARY KEY,"userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
    "provider" TEXT NOT NULL CHECK ("provider" IN ('openai','anthropic')),"sealedKey" TEXT,"last4" TEXT NOT NULL,
    "version" TEXT NOT NULL,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),"revokedAt" TIMESTAMPTZ
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "OfficeModelCredential_active" ON "OfficeModelCredential" ("userId","provider") WHERE "revokedAt" IS NULL`,
  `CREATE TABLE IF NOT EXISTS "OfficeModelSettings" (
    "userId" TEXT PRIMARY KEY REFERENCES "User"("id") ON DELETE CASCADE,
    "fundingMode" TEXT NOT NULL CHECK ("fundingMode" IN ('managed','byok')),
    "provider" TEXT NOT NULL CHECK ("provider" IN ('openai','anthropic')),
    "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,
  `CREATE TABLE IF NOT EXISTS "OfficeModelUsage" (
    "id" TEXT PRIMARY KEY,"userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
    "workOrderId" TEXT NOT NULL REFERENCES "OfficeWorkOrder"("id") ON DELETE CASCADE,
    "stepId" TEXT NOT NULL REFERENCES "OfficeWorkOrderStep"("id") ON DELETE CASCADE,
    "attempt" INTEGER NOT NULL CHECK ("attempt">0 AND "attempt"<=3),"fence" INTEGER NOT NULL,
    "provider" TEXT NOT NULL,"model" TEXT NOT NULL,"fundingMode" TEXT NOT NULL,"credentialId" TEXT,
    "credentialVersion" TEXT NOT NULL,"profileVersion" TEXT NOT NULL,
    "state" TEXT NOT NULL CHECK ("state" IN ('RESERVED','SETTLED','RELEASED','HELD_UNCERTAIN')),
    "reservedMicros" BIGINT NOT NULL CHECK ("reservedMicros">=0),"costMicros" BIGINT NOT NULL DEFAULT 0 CHECK ("costMicros">=0),
    "inputTokens" INTEGER NOT NULL DEFAULT 0 CHECK ("inputTokens">=0),"outputTokens" INTEGER NOT NULL DEFAULT 0 CHECK ("outputTokens">=0),
    "outcome" TEXT,"providerRequestId" TEXT,"resultJson" JSONB,"createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),"finishedAt" TIMESTAMPTZ,
    UNIQUE ("stepId","attempt")
  )`,
  `CREATE INDEX IF NOT EXISTS "OfficeModelUsage_owner_time" ON "OfficeModelUsage" ("userId","createdAt")`,
  `CREATE INDEX IF NOT EXISTS "OfficeModelUsage_order" ON "OfficeModelUsage" ("workOrderId","stepId")`,
] as const;

export function officeProvider(value: unknown): OfficeModelProvider {
  if (value !== 'openai' && value !== 'anthropic') throw new OfficeModelError('PROVIDER_INVALID', 'Choose OpenAI or Claude.', 400);
  return value;
}
function funding(value: unknown): OfficeFundingMode {
  if (value !== 'managed' && value !== 'byok') throw new OfficeModelError('FUNDING_INVALID', 'Choose managed usage or your own API key.', 400);
  return value;
}
function vaultKey(secret = process.env.OFFICE_VAULT_KEY ?? ''): Buffer {
  if (!/^[A-Za-z0-9+/]{43}=$/.test(secret)) throw new OfficeModelError('VAULT_UNAVAILABLE', 'The Office key vault is not configured. Your verified scan briefs remain available.');
  const key = Buffer.from(secret, 'base64');
  if (key.length !== 32) throw new OfficeModelError('VAULT_UNAVAILABLE', 'The Office key vault is not configured.');
  return key;
}
export function officeVaultReady(): boolean { try { vaultKey(); return true; } catch { return false; } }
function aad(userId: string, provider: OfficeModelProvider, version: string): Buffer { return Buffer.from(JSON.stringify(['stakeout-office-key-v1', userId, provider, version])); }
export function sealOfficeKey(key: string, userId: string, provider: OfficeModelProvider, version: string, secret?: string): string {
  const nonce = randomBytes(12), cipher = createCipheriv('aes-256-gcm', vaultKey(secret), nonce);
  cipher.setAAD(aad(userId, provider, version));
  const body = Buffer.concat([cipher.update(key, 'utf8'), cipher.final()]);
  return ['v1', nonce.toString('base64url'), cipher.getAuthTag().toString('base64url'), body.toString('base64url')].join('.');
}
export function openOfficeKey(sealed: string, userId: string, provider: OfficeModelProvider, version: string, secret?: string): string | null {
  try {
    const [format, iv, tag, data, extra] = sealed.split('.');
    if (format !== 'v1' || extra !== undefined || !iv || !tag || !data) return null;
    const nonce = Buffer.from(iv, 'base64url'), authTag = Buffer.from(tag, 'base64url');
    if (nonce.length !== 12 || authTag.length !== 16) return null;
    const decipher = createDecipheriv('aes-256-gcm', vaultKey(secret), nonce);
    decipher.setAAD(aad(userId, provider, version)); decipher.setAuthTag(authTag);
    return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
  } catch { return null; }
}
export function validOfficeApiKey(value: unknown, provider: OfficeModelProvider): value is string {
  return typeof value === 'string' && value.length >= 24 && value.length <= 4096 &&
    /^[A-Za-z0-9_-]+$/.test(value) && (provider === 'anthropic' ? value.startsWith('sk-ant-') : value.startsWith('sk-') && !value.startsWith('sk-ant-'));
}
function managedKey(provider: OfficeModelProvider): string | null {
  const value = process.env[OFFICE_MODEL_PROFILES[provider].env];
  return value && validOfficeApiKey(value, provider) ? value : null;
}
const fingerprint = (value: string) => createHash('sha256').update('stakeout-office-managed:' + value).digest('hex');
function dailyLimit(): number {
  const value = Number(process.env.OFFICE_MODEL_DAILY_LIMIT_MICROS);
  return Number.isSafeInteger(value) && value >= 0 ? Math.min(value, OFFICE_MODEL_LIMITS.dailyCostMicros) : OFFICE_MODEL_LIMITS.dailyCostMicros;
}
function validSelection(selection: OfficeModelSelection): boolean {
  const p = selection && (selection.provider === 'openai' || selection.provider === 'anthropic') ? OFFICE_MODEL_PROFILES[selection.provider] : null;
  return Boolean(p && selection.profileVersion === 'office-model.v1' && typeof selection.model === 'string' && selection.model === p.model &&
    ['managed','byok'].includes(selection.fundingMode) && selection.maxCostMicros === OFFICE_MODEL_LIMITS.maxCostMicros &&
    selection.maxOutputTokens === OFFICE_MODEL_LIMITS.maxOutputTokens && typeof selection.credentialVersion === 'string' && selection.credentialVersion.length >= 16 &&
    (selection.fundingMode === 'byok' ? typeof selection.credentialId === 'string' && selection.credentialId.length > 0 : selection.credentialId === null));
}
export { validSelection as validOfficeModelSelection };
type Credential = { id: string; provider: OfficeModelProvider; sealedKey: string | null; last4: string; version: string; revokedAt: Date | null };
export async function getOfficeModelSettings(userId: string): Promise<OfficeModelSettings> {
  const db = await database();
  const [settings, credentials, usage] = await Promise.all([
    db.$queryRaw<{ fundingMode: OfficeFundingMode; provider: OfficeModelProvider }[]>`SELECT "fundingMode","provider" FROM "OfficeModelSettings" WHERE "userId"=${userId}`,
    db.$queryRaw<Credential[]>`SELECT "id","provider","last4","version" FROM "OfficeModelCredential" WHERE "userId"=${userId} AND "revokedAt" IS NULL`,
    db.$queryRaw<{ cost: bigint; reserved: bigint; input: bigint; output: bigint }[]>`SELECT COALESCE(SUM(CASE WHEN "createdAt">=(date_trunc('day',NOW() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') THEN "costMicros" ELSE 0 END),0) AS cost,
      COALESCE(SUM(CASE WHEN "state" IN ('RESERVED','HELD_UNCERTAIN') THEN "reservedMicros" ELSE 0 END),0) AS reserved,
      COALESCE(SUM(CASE WHEN "createdAt">=(date_trunc('day',NOW() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') THEN "inputTokens" ELSE 0 END),0) AS input,
      COALESCE(SUM(CASE WHEN "createdAt">=(date_trunc('day',NOW() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') THEN "outputTokens" ELSE 0 END),0) AS output
      FROM "OfficeModelUsage" WHERE "userId"=${userId}`,
  ]);
  const selected = settings[0] ?? { fundingMode: 'byok' as const, provider: 'openai' as const };
  const vaultReady = officeVaultReady();
  const providers = (['openai','anthropic'] as const).map(id => ({ id, label: OFFICE_MODEL_PROFILES[id].label, model: OFFICE_MODEL_PROFILES[id].model,
    managedAvailable: Boolean(managedKey(id)), hasKey: credentials.some(c => c.provider === id), keyLast4: credentials.find(c => c.provider === id)?.last4 ?? null }));
  const provider = providers.find(p => p.id === selected.provider)!;
  const enabled = process.env.OFFICE_MODEL_ENABLED === 'true';
  const ready = enabled && (selected.fundingMode === 'managed' ? provider.managedAvailable : vaultReady && provider.hasKey);
  return { ...selected, ready, vaultReady, providers,
    limits: { maxCostMicros: OFFICE_MODEL_LIMITS.maxCostMicros, dailyCostMicros: dailyLimit(), maxOutputTokens: OFFICE_MODEL_LIMITS.maxOutputTokens },
    usageToday: { costMicros: Number(usage[0]?.cost ?? 0), reservedMicros: Number(usage[0]?.reserved ?? 0), inputTokens: Number(usage[0]?.input ?? 0), outputTokens: Number(usage[0]?.output ?? 0) },
    note: !enabled ? 'AI interpretation is being enabled. You can save a key now; verified scan briefs remain available.' : ready ? 'Ready to try. Provider access is checked when an assignment runs. API usage stays separate from phone sessions.' : 'Connect an API key to add optional AI interpretation. Verified scan briefs are available without a model connection.' };
}
export async function saveOfficeModelSettings(userId: string, input: { fundingMode: unknown; provider: unknown; apiKey?: unknown }): Promise<OfficeModelSettings> {
  const provider = officeProvider(input.provider), fundingMode = funding(input.fundingMode);
  if (input.apiKey !== undefined && (typeof input.apiKey !== 'string' || (input.apiKey && !validOfficeApiKey(input.apiKey, provider)))) throw new OfficeModelError('KEY_INVALID', 'Enter a valid API key for the selected provider.', 400);
  if (input.apiKey && fundingMode !== 'byok') throw new OfficeModelError('KEY_MODE', 'Select your own API key funding before saving a key.', 400);
  if (fundingMode === 'managed' && !managedKey(provider)) throw new OfficeModelError('MANAGED_UNAVAILABLE', 'Managed usage is not enabled for this provider. Use your own API key.');
  if (fundingMode === 'byok') vaultKey();
  const db = await database();
  await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext('stakeout-office-model-settings'),hashtext(${userId}))`;
    if (input.apiKey) {
      const id = randomUUID(), version = randomUUID();
      const sealed = sealOfficeKey(input.apiKey as string, userId, provider, version);
      await tx.$executeRaw`UPDATE "OfficeModelCredential" SET "revokedAt"=NOW(),"sealedKey"=NULL WHERE "userId"=${userId} AND "provider"=${provider} AND "revokedAt" IS NULL`;
      await tx.$executeRaw`INSERT INTO "OfficeModelCredential" ("id","userId","provider","sealedKey","last4","version") VALUES (${id},${userId},${provider},${sealed},${(input.apiKey as string).slice(-4)},${version})`;
    }
    if (fundingMode === 'byok') {
      const rows = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "OfficeModelCredential" WHERE "userId"=${userId} AND "provider"=${provider} AND "revokedAt" IS NULL`;
      if (!rows.length) throw new OfficeModelError('KEY_REQUIRED', 'Add your API key for the selected provider.', 400);
    }
    await tx.$executeRaw`INSERT INTO "OfficeModelSettings" ("userId","fundingMode","provider") VALUES (${userId},${fundingMode},${provider})
      ON CONFLICT ("userId") DO UPDATE SET "fundingMode"=EXCLUDED."fundingMode","provider"=EXCLUDED."provider","updatedAt"=NOW()`;
  });
  return getOfficeModelSettings(userId);
}
export async function revokeOfficeModelCredential(userId: string, providerInput: unknown): Promise<OfficeModelSettings> {
  const provider = officeProvider(providerInput);
  await (await database()).$executeRaw`UPDATE "OfficeModelCredential" SET "revokedAt"=NOW(),"sealedKey"=NULL WHERE "userId"=${userId} AND "provider"=${provider} AND "revokedAt" IS NULL`;
  return getOfficeModelSettings(userId);
}
export async function resolveOfficeModelSelection(userId: string): Promise<OfficeModelSelection> {
  if (process.env.OFFICE_MODEL_ENABLED !== 'true') throw new OfficeModelError('MODEL_DISABLED', 'AI interpretation is being enabled. Verified scan briefs remain available.');
  const db = await database();
  const s = (await db.$queryRaw<{ fundingMode: OfficeFundingMode; provider: OfficeModelProvider }[]>`SELECT "fundingMode","provider" FROM "OfficeModelSettings" WHERE "userId"=${userId}`)[0];
  if (!s) throw new OfficeModelError('MODEL_NOT_CONFIGURED', 'Choose your model connection before adding AI interpretation.');
  let credentialId: string | null = null, credentialVersion: string;
  if (s.fundingMode === 'managed') {
    const key = managedKey(s.provider); if (!key) throw new OfficeModelError('MANAGED_UNAVAILABLE', 'Managed usage is unavailable. Your saved scan brief can run without AI interpretation.');
    credentialVersion = fingerprint(key);
  } else {
    const c = (await db.$queryRaw<Credential[]>`SELECT * FROM "OfficeModelCredential" WHERE "userId"=${userId} AND "provider"=${s.provider} AND "revokedAt" IS NULL`)[0];
    if (!c?.sealedKey || !openOfficeKey(c.sealedKey,userId,s.provider,c.version)) throw new OfficeModelError('KEY_UNAVAILABLE', 'Reconnect your API key before adding AI interpretation.');
    credentialId = c.id; credentialVersion = c.version;
  }
  return { profileVersion: 'office-model.v1', ...s, model: OFFICE_MODEL_PROFILES[s.provider].model, credentialId, credentialVersion,
    maxCostMicros: OFFICE_MODEL_LIMITS.maxCostMicros, maxOutputTokens: OFFICE_MODEL_LIMITS.maxOutputTokens };
}
/** Server-only secret resolution. A BYOK selection can never reach a managed key path. */
export async function loadOfficeModelKey(userId: string, selection: OfficeModelSelection): Promise<string> {
  if (process.env.OFFICE_MODEL_ENABLED !== 'true') throw new OfficeModelError('MODEL_DISABLED', 'AI interpretation is paused. Your verified scan brief remains available.');
  if (!validSelection(selection)) throw new OfficeModelError('PROFILE_CHANGED', 'The saved model configuration is not supported. Create a new assignment.');
  if (selection.fundingMode === 'managed') {
    const key = managedKey(selection.provider);
    if (!key || fingerprint(key) !== selection.credentialVersion) throw new OfficeModelError('KEY_CHANGED', 'The managed connection changed. Create a new assignment after the connection is ready.');
    return key;
  }
  const row = (await (await database()).$queryRaw<Credential[]>`SELECT * FROM "OfficeModelCredential" WHERE "id"=${selection.credentialId} AND "userId"=${userId} AND "provider"=${selection.provider} AND "version"=${selection.credentialVersion} AND "revokedAt" IS NULL`)[0];
  const key = row?.sealedKey ? openOfficeKey(row.sealedKey,userId,selection.provider,selection.credentialVersion) : null;
  if (!key) throw new OfficeModelError('KEY_UNAVAILABLE', 'Your API key was disconnected, replaced, or cannot be read. No managed-funding fallback was used.');
  return key;
}

export type OfficeModelUsageTotals = { inputTokens: number; outputTokens: number; costMicros: number; reservedMicros: number };
export async function readOfficeModelUsage(userId: string, workOrderIds: string[]): Promise<Record<string, OfficeModelUsageTotals>> {
  if (!workOrderIds.length) return {};
  if (workOrderIds.length > 50 || workOrderIds.some(id => typeof id !== 'string' || id.length > 160)) throw new OfficeModelError('USAGE_SCOPE', 'Invalid assignment usage scope.', 400);
  const rows = await (await database()).$queryRaw<{ workOrderId: string; input: bigint; output: bigint; cost: bigint; reserved: bigint }[]>`
    SELECT "workOrderId",SUM("inputTokens") AS input,SUM("outputTokens") AS output,SUM("costMicros") AS cost,
      SUM(CASE WHEN "state" IN ('RESERVED','HELD_UNCERTAIN') THEN "reservedMicros" ELSE 0 END) AS reserved
    FROM "OfficeModelUsage" WHERE "userId"=${userId} AND "workOrderId"=ANY(${workOrderIds}::text[]) GROUP BY "workOrderId"`;
  return Object.fromEntries(rows.map(r => [r.workOrderId,{ inputTokens:Number(r.input),outputTokens:Number(r.output),costMicros:Number(r.cost),reservedMicros:Number(r.reserved) }]));
}
export type ModelReservationInput = { userId: string; workOrderId: string; stepId: string; fence: number; attempt: number; selection: OfficeModelSelection; reservedMicros: number };
export type ModelReservation = { kind: 'reserved'; id: string } | { kind: 'cached'; result: OfficeModelEnrichment } | { kind: 'blocked'; reason: string; unknown?: boolean };
export function officeBudgetAllows(spent: number, reserved: number, next: number, cap: number): boolean {
  return [spent,reserved,next,cap].every(n => Number.isSafeInteger(n) && n >= 0) && next > 0 && spent + reserved + next <= cap;
}
export async function reserveOfficeModelUsage(input: ModelReservationInput): Promise<ModelReservation> {
  if (!validSelection(input.selection) || !Number.isInteger(input.attempt) || input.attempt < 1 || input.attempt > 3 || !Number.isSafeInteger(input.reservedMicros) || input.reservedMicros <= 0) return {kind:'blocked',reason:'The saved model limits are invalid.'};
  const db = await database();
  return db.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext('stakeout-office-model-budget'),hashtext(${input.userId}))`;
    const claim = (await tx.$queryRaw<{ id: string }[]>`SELECT s."id" FROM "OfficeWorkOrderStep" s JOIN "OfficeWorkOrder" w ON w."id"=s."workOrderId"
      WHERE s."id"=${input.stepId} AND s."workOrderId"=${input.workOrderId} AND w."userId"=${input.userId} AND w."status"='RUNNING'
        AND s."key"='ENRICH' AND s."status"='RUNNING' AND s."fence"=${input.fence} AND s."leaseUntil">NOW() FOR UPDATE OF w,s`)[0];
    if (!claim) return {kind:'blocked',reason:'This assignment is no longer allowed to call a model.'};
    const prior = await tx.$queryRaw<{ state: string; outcome: string | null; resultJson: OfficeModelEnrichment | null }[]>`
      SELECT "state","outcome","resultJson" FROM "OfficeModelUsage" WHERE "userId"=${input.userId} AND "workOrderId"=${input.workOrderId} AND "stepId"=${input.stepId} ORDER BY "createdAt"`;
    const cached = prior.find(p => p.state === 'SETTLED' && p.outcome === 'SUCCEEDED' && p.resultJson?.status === 'succeeded');
    if (cached?.resultJson) return {kind:'cached',result:cached.resultJson};
    if (prior.some(p => p.state === 'RESERVED' || p.state === 'HELD_UNCERTAIN')) return {kind:'blocked',unknown:true,reason:'An earlier model request has an unresolved outcome. Its allowance remains reserved; it will not be sent again.'};
    if (prior.length >= 3 || prior.filter(p => p.outcome === 'INVALID_OUTPUT').length >= 2) return {kind:'blocked',reason:'This assignment reached its model request or output-repair limit.'};
    const duplicate = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "OfficeModelUsage" WHERE "stepId"=${input.stepId} AND "attempt"=${input.attempt}`;
    if (duplicate.length) return {kind:'blocked',reason:'This model attempt has already been recorded.'};
    const totals = (await tx.$queryRaw<{ spent: bigint; reserved: bigint; dailySpent: bigint; dailyReserved: bigint }[]>`
      SELECT COALESCE(SUM(CASE WHEN "workOrderId"=${input.workOrderId} THEN "costMicros" ELSE 0 END),0) AS spent,
      COALESCE(SUM(CASE WHEN "workOrderId"=${input.workOrderId} AND "state" IN ('RESERVED','HELD_UNCERTAIN') THEN "reservedMicros" ELSE 0 END),0) AS reserved,
      COALESCE(SUM(CASE WHEN "createdAt">=(date_trunc('day',NOW() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') THEN "costMicros" ELSE 0 END),0) AS "dailySpent",
      COALESCE(SUM(CASE WHEN "state" IN ('RESERVED','HELD_UNCERTAIN') THEN "reservedMicros" ELSE 0 END),0) AS "dailyReserved"
      FROM "OfficeModelUsage" WHERE "userId"=${input.userId}`)[0];
    // Unknown reservations carry across days until reconciled; time alone never makes them free.
    if (!officeBudgetAllows(Number(totals.spent),Number(totals.reserved),input.reservedMicros,input.selection.maxCostMicros) ||
        !officeBudgetAllows(Number(totals.dailySpent),Number(totals.dailyReserved),input.reservedMicros,dailyLimit())) return {kind:'blocked',reason:'The Office model allowance for this assignment or account has been reached. Phone sessions are unaffected.'};
    const id = randomUUID();
    await tx.$executeRaw`INSERT INTO "OfficeModelUsage" ("id","userId","workOrderId","stepId","attempt","fence","provider","model","fundingMode","credentialId","credentialVersion","profileVersion","state","reservedMicros")
      VALUES (${id},${input.userId},${input.workOrderId},${input.stepId},${input.attempt},${input.fence},${input.selection.provider},${input.selection.model},${input.selection.fundingMode},${input.selection.credentialId},${input.selection.credentialVersion},${input.selection.profileVersion},'RESERVED',${input.reservedMicros})`;
    return {kind:'reserved',id};
  }, {timeout:15_000});
}
export async function settleOfficeModelUsage(id: string, userId: string, outcome: {
  state: 'SETTLED'|'RELEASED'|'HELD_UNCERTAIN'; code: string; inputTokens?: number; outputTokens?: number; costMicros?: number; providerRequestId?: string | null; result?: OfficeModelEnrichment;
}): Promise<void> {
  const inputTokens=outcome.inputTokens??0, outputTokens=outcome.outputTokens??0, cost=outcome.costMicros??0;
  if (![inputTokens,outputTokens,cost].every(n=>Number.isSafeInteger(n)&&n>=0)) throw new OfficeModelError('USAGE_INVALID','Provider usage could not be reconciled.');
  const requestId = outcome.providerRequestId && /^[A-Za-z0-9_-]{1,200}$/.test(outcome.providerRequestId) ? outcome.providerRequestId : null;
  await (await database()).$executeRaw`UPDATE "OfficeModelUsage" SET "state"=${outcome.state},"outcome"=${outcome.code},"inputTokens"=${inputTokens},"outputTokens"=${outputTokens},"costMicros"=${cost},
    "providerRequestId"=${requestId},"resultJson"=${outcome.result ? JSON.stringify(outcome.result) : null}::jsonb,"finishedAt"=NOW()
    WHERE "id"=${id} AND "userId"=${userId} AND "state"='RESERVED'`;
}
