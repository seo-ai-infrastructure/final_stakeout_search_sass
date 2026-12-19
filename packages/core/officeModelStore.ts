import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Prisma } from '@stakeout/db';
import { InputError } from './grid';
import { OFFICE_MODEL_PROFILES, OFFICE_MODEL_LIMITS, OFFICE_MODEL_CATALOG, officeModelProfile, sanitizeOfficeModelValidation, type OfficeModelProvider, type OfficeFundingMode, type OfficeModelSelection, type OfficeModelSettings, type OfficeModelEnrichment, type OfficeGoogleConnection, type OfficeAnthropicConnection, type OfficeModelValidation } from './officeModelTypes';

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

/** Widen provider support without changing existing credentials or frozen assignments. */
export const OFFICE_GOOGLE_SCHEMA_SQL = [
  `ALTER TABLE "OfficeModelCredential" ADD COLUMN IF NOT EXISTS "connectionJson" JSONB`,
  `ALTER TABLE "OfficeModelSettings" ADD COLUMN IF NOT EXISTS "model" TEXT`,
  `ALTER TABLE "OfficeModelSettings" ADD COLUMN IF NOT EXISTS "modelChoicesJson" JSONB NOT NULL DEFAULT '{}'::jsonb`,
  `ALTER TABLE "OfficeModelCredential" DROP CONSTRAINT IF EXISTS "OfficeModelCredential_provider_check"`,
  `ALTER TABLE "OfficeModelCredential" ADD CONSTRAINT "OfficeModelCredential_provider_check" CHECK ("provider" IN ('openai','anthropic','google'))`,
  `ALTER TABLE "OfficeModelSettings" DROP CONSTRAINT IF EXISTS "OfficeModelSettings_provider_check"`,
  `ALTER TABLE "OfficeModelSettings" ADD CONSTRAINT "OfficeModelSettings_provider_check" CHECK ("provider" IN ('openai','anthropic','google'))`,
] as const;

export function officeProvider(value: unknown): OfficeModelProvider {
  if (value !== 'openai' && value !== 'anthropic' && value !== 'google') throw new OfficeModelError('PROVIDER_INVALID', 'Choose OpenAI, Claude, or Google Cloud.', 400);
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
  if (provider === 'google') return typeof value === 'string' && /^AIza[A-Za-z0-9_-]{35}$/.test(value);
  return typeof value === 'string' && value.length >= 24 && value.length <= 4096 &&
    /^[A-Za-z0-9_-]+$/.test(value) && (provider === 'anthropic' ? value.startsWith('sk-ant-') : value.startsWith('sk-') && !value.startsWith('sk-ant-'));
}
export function normalizeOfficeGoogleConnection(value: unknown): OfficeGoogleConnection {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new OfficeModelError('GOOGLE_CONNECTION_INVALID','Choose Google Cloud express mode or a Google Cloud project.',400);
  const data = value as Record<string,unknown>;
  if (data.mode === 'express' && Object.keys(data).every(key=>key==='mode')) return { mode:'express' };
  if (data.mode === 'project' && Object.keys(data).every(key=>['mode','projectId','location'].includes(key))
    && typeof data.projectId === 'string' && /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(data.projectId)
    && data.location === 'global') return { mode:'project',projectId:data.projectId,location:'global' };
  throw new OfficeModelError('GOOGLE_CONNECTION_INVALID','Use a valid Google Cloud project ID and the global location, or choose express mode.',400);
}
function optionalGoogleConnection(value: unknown): OfficeGoogleConnection | undefined {
  try { return normalizeOfficeGoogleConnection(value); } catch { return undefined; }
}
export function sameOfficeGoogleConnection(a: unknown,b: unknown): boolean {
  const first=optionalGoogleConnection(a),second=optionalGoogleConnection(b);
  return Boolean(first && second && JSON.stringify(first)===JSON.stringify(second));
}
export function managedOfficeGoogleConnection(): OfficeGoogleConnection | undefined {
  const mode=process.env.OFFICE_GOOGLE_MODE ?? 'express';
  return optionalGoogleConnection(mode==='project'
    ? {mode,projectId:process.env.OFFICE_GOOGLE_PROJECT,location:'global'} : {mode});
}
export function normalizeOfficeAnthropicConnection(value:unknown):OfficeAnthropicConnection {
  if(value&&typeof value==='object'&&!Array.isArray(value)){
    const data=value as Record<string,unknown>;
    if(Object.keys(data).length===1&&Object.keys(data)[0]==='workspaceId'&&typeof data.workspaceId==='string'&&/^wrkspc_[A-Za-z0-9]{1,121}$/.test(data.workspaceId))return{workspaceId:data.workspaceId};
  }
  throw new OfficeModelError('ANTHROPIC_CONNECTION_INVALID','Enter a valid Claude workspace ID beginning with wrkspc_.',400);
}
function optionalAnthropicConnection(value:unknown):OfficeAnthropicConnection|undefined {
  try{return normalizeOfficeAnthropicConnection(value);}catch{return undefined;}
}
function validOptionalAnthropicConnection(value:unknown):boolean {return value===null||value===undefined||Boolean(optionalAnthropicConnection(value));}
export function sameOfficeAnthropicConnection(a:unknown,b:unknown):boolean {
  if(a==null&&b==null)return true;
  const first=optionalAnthropicConnection(a),second=optionalAnthropicConnection(b);
  return Boolean(first&&second&&first.workspaceId===second.workspaceId);
}
/** Omission preserves saved scope; null explicitly clears it. Invalid saved scope never silently disappears. */
export function resolveOfficeAnthropicConnectionInput(current:unknown,requested:unknown):OfficeAnthropicConnection|undefined {
  const value=requested===undefined?current:requested;
  return value===null||value===undefined?undefined:normalizeOfficeAnthropicConnection(value);
}
export function managedOfficeAnthropicConnection():OfficeAnthropicConnection|undefined {
  const workspaceId=process.env.OFFICE_ANTHROPIC_WORKSPACE_ID;
  return !workspaceId?undefined:normalizeOfficeAnthropicConnection({workspaceId});
}
function managedAnthropicScopeValid():boolean {try{managedOfficeAnthropicConnection();return true;}catch{return false;}}
function managedKey(provider: OfficeModelProvider): string | null {
  const value = process.env[OFFICE_MODEL_PROFILES[provider].env];
  return value && validOfficeApiKey(value, provider) ? value : null;
}
const fingerprint = (value: string,google?: OfficeGoogleConnection,anthropic?:OfficeAnthropicConnection) => createHash('sha256').update('stakeout-office-managed:' + value + (google ? ':'+JSON.stringify(google) : '') + (anthropic?':anthropic:'+JSON.stringify(anthropic):'')).digest('hex');
export function dailyLimit(): number {
  const value = Number(process.env.OFFICE_MODEL_DAILY_LIMIT_MICROS);
  return Number.isSafeInteger(value) && value >= 0 ? Math.min(value, OFFICE_MODEL_LIMITS.dailyCostMicros) : OFFICE_MODEL_LIMITS.dailyCostMicros;
}
function validSelection(selection: OfficeModelSelection): boolean {
  const p = selection && (selection.provider === 'openai' || selection.provider === 'anthropic' || selection.provider === 'google') ? officeModelProfile(selection.provider,selection.model) : null;
  const google=selection?.provider==='google'?optionalGoogleConnection(selection.google):undefined;
  return Boolean(p && selection.profileVersion === 'office-model.v1' && typeof selection.model === 'string' && selection.model === p.model &&
    ['managed','byok'].includes(selection.fundingMode) && selection.maxCostMicros === OFFICE_MODEL_LIMITS.maxCostMicros &&
    selection.maxOutputTokens === p.maxOutputTokens && typeof selection.credentialVersion === 'string' && selection.credentialVersion.length >= 16 &&
    (selection.provider === 'google' ? Boolean(google&&p.googleModes?.includes(google.mode)) : selection.google === undefined) &&
    (selection.provider === 'anthropic' ? selection.anthropic===undefined||Boolean(optionalAnthropicConnection(selection.anthropic)) : selection.anthropic===undefined) &&
    (selection.fundingMode === 'byok' ? typeof selection.credentialId === 'string' && selection.credentialId.length > 0 : selection.credentialId === null));
}
export { validSelection as validOfficeModelSelection };
type Credential = { id: string; provider: OfficeModelProvider; sealedKey: string | null; last4: string; version: string; revokedAt: Date | null; connectionJson: OfficeGoogleConnection | OfficeAnthropicConnection | null };
type SavedSettings = { fundingMode:OfficeFundingMode;provider:OfficeModelProvider;model:string|null;modelChoicesJson:Record<string,unknown> };
export function officeChosenModel(provider:OfficeModelProvider,requested:unknown):string {
  const profile=typeof requested==='string'?officeModelProfile(provider,requested):requested===undefined||requested===null?officeModelProfile(provider):null;
  if(!profile)throw new OfficeModelError('MODEL_INVALID','Choose one of the available models for this provider.',400);
  return profile.model;
}
function rememberedModel(settings:SavedSettings|undefined,provider:OfficeModelProvider):string {
  const requested=settings?.provider===provider?(settings.model??settings.modelChoicesJson?.[provider]):settings?.modelChoicesJson?.[provider];
  return officeChosenModel(provider,requested);
}
function requireGoogleModelMode(provider:OfficeModelProvider,model:string,google:OfficeGoogleConnection|undefined):void {
  if(provider==='google'&&(!google||!officeModelProfile(provider,model)?.googleModes?.includes(google.mode)))
    throw new OfficeModelError('GOOGLE_MODEL_MODE','This Google Cloud model requires a supported connection mode. Gemini 3.5 Flash-Lite requires a Google Cloud project.',400);
}
/** Both Office workflows share a UTC account budget. Unknown provider outcomes
 * hold their allowance across days. Older installations have no blueprints yet. */
export async function blueprintStoreExists(tx: Pick<Tx, '$queryRaw'>): Promise<boolean> {
  const [row] = await tx.$queryRaw<{ installed: boolean }[]>`
    SELECT to_regclass('"OfficeBlueprintAttempt"') IS NOT NULL AS installed`;
  return row.installed;
}

export async function officeDailyUsage(tx: Pick<Tx, '$queryRaw'>, userId: string): Promise<OfficeModelUsageTotals> {
  type Totals = { cost: bigint; reserved: bigint; input: bigint; output: bigint };
  const [regular] = await tx.$queryRaw<Totals[]>`
    SELECT COALESCE(SUM("costMicros") FILTER (WHERE today),0) AS cost,
      COALESCE(SUM("reservedMicros") FILTER (WHERE "state" IN ('RESERVED','HELD_UNCERTAIN')),0) AS reserved,
      COALESCE(SUM("inputTokens") FILTER (WHERE today),0) AS input,
      COALESCE(SUM("outputTokens") FILTER (WHERE today),0) AS output
    FROM (SELECT *, "createdAt">=(date_trunc('day',NOW() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') AS today
      FROM "OfficeModelUsage" WHERE "userId"=${userId}) AS ledger`;
  const [blueprint] = await blueprintStoreExists(tx) ? await tx.$queryRaw<Totals[]>`
    SELECT COALESCE(SUM("costMicros") FILTER (WHERE today),0) AS cost,
      COALESCE(SUM("reservedMicros") FILTER (WHERE "state" IN ('RESERVED','HELD_UNCERTAIN')),0) AS reserved,
      COALESCE(SUM("inputTokens") FILTER (WHERE today),0) AS input,
      COALESCE(SUM("outputTokens") FILTER (WHERE today),0) AS output
    FROM (SELECT *, "createdAt">=(date_trunc('day',NOW() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') AS today
      FROM "OfficeBlueprintAttempt" WHERE "userId"=${userId}) AS ledger` : [];
  return {
    costMicros: Number(regular.cost) + Number(blueprint?.cost ?? 0),
    reservedMicros: Number(regular.reserved) + Number(blueprint?.reserved ?? 0),
    inputTokens: Number(regular.input) + Number(blueprint?.input ?? 0),
    outputTokens: Number(regular.output) + Number(blueprint?.output ?? 0),
  };
}

export async function getOfficeModelSettings(userId: string): Promise<OfficeModelSettings> {
  const db = await database();
  const [settings, credentials, usage] = await Promise.all([
    db.$queryRaw<SavedSettings[]>`SELECT "fundingMode","provider","model","modelChoicesJson" FROM "OfficeModelSettings" WHERE "userId"=${userId}`,
    db.$queryRaw<Credential[]>`SELECT "id","provider","last4","version","connectionJson" FROM "OfficeModelCredential" WHERE "userId"=${userId} AND "revokedAt" IS NULL`,
    officeDailyUsage(db, userId),
  ]);
  const saved=settings[0];
  const selected = saved ? {fundingMode:saved.fundingMode,provider:saved.provider} : { fundingMode: 'byok' as const, provider: 'openai' as const };
  const selectedModel=rememberedModel(saved,selected.provider);
  const vaultReady = officeVaultReady();
  const providers = (['openai','anthropic','google'] as const).map(id => {
    const credential=credentials.find(c=>c.provider===id);
    const google=id==='google'?optionalGoogleConnection(credential?.connectionJson):undefined;
    const anthropic=id==='anthropic'?optionalAnthropicConnection(credential?.connectionJson):undefined;
    return { id, label: OFFICE_MODEL_PROFILES[id].label, model: rememberedModel(saved,id),models:OFFICE_MODEL_CATALOG.filter(profile=>profile.provider===id).map(profile=>({id:profile.model,label:profile.label,maxOutputTokens:profile.maxOutputTokens,...(profile.googleModes?{googleModes:[...profile.googleModes]}:{})})),
      managedAvailable: Boolean(managedKey(id)) && (id!=='google'||Boolean(managedOfficeGoogleConnection())) && (id!=='anthropic'||managedAnthropicScopeValid()), hasKey: Boolean(credential), keyLast4: credential?.last4 ?? null,
      ...(google?{google}:{}),...(anthropic?{anthropic}:{}),
    };
  });
  const provider = providers.find(p => p.id === selected.provider)!;
  const google=selected.provider==='google'?(selected.fundingMode==='managed'?managedOfficeGoogleConnection():provider.google):undefined;
  const anthropicScopeValid=selected.provider!=='anthropic'||(selected.fundingMode==='managed'?managedAnthropicScopeValid():validOptionalAnthropicConnection(credentials.find(c=>c.provider==='anthropic')?.connectionJson));
  const anthropic=selected.provider==='anthropic'&&anthropicScopeValid?(selected.fundingMode==='managed'?managedOfficeAnthropicConnection():provider.anthropic):undefined;
  const compatibleMode=selected.provider!=='google'||Boolean(google&&officeModelProfile(selected.provider,selectedModel)?.googleModes?.includes(google.mode));
  const enabled = process.env.OFFICE_MODEL_ENABLED === 'true' && (selected.provider!=='google'||process.env.OFFICE_GOOGLE_ENABLED==='true');
  const ready = enabled && compatibleMode && anthropicScopeValid && (selected.fundingMode === 'managed' ? provider.managedAvailable : vaultReady && provider.hasKey);
  return { ...selected, model:selectedModel,ready, vaultReady, providers,...(google?{google}:{}),...(anthropic?{anthropic}:{}),
    limits: { maxCostMicros: OFFICE_MODEL_LIMITS.maxCostMicros, dailyCostMicros: dailyLimit(), maxOutputTokens: officeModelProfile(selected.provider,selectedModel)!.maxOutputTokens },
    usageToday: usage,
    note: !enabled ? `${selected.provider==='google'?'Google Cloud':'AI'} interpretation is being enabled. You can save a key now; verified scan briefs remain available.` : !anthropicScopeValid ? 'The saved Claude workspace configuration is invalid. Update it before checking the connection or running AI interpretation.' : !compatibleMode&&google ? 'The selected model is not supported by this Google Cloud connection mode. Choose Gemini 3.8 Flash or connect a Google Cloud project.' : ready ? 'Ready to try. Provider access is checked when an assignment runs. API usage stays separate from phone sessions.' : 'Connect an API key to add optional AI interpretation. Verified scan briefs are available without a model connection.' };
}
export async function saveOfficeModelSettings(userId: string, input: { fundingMode: unknown; provider: unknown; apiKey?: unknown; google?: unknown; anthropic?: unknown; model?: unknown }): Promise<OfficeModelSettings> {
  const provider = officeProvider(input.provider), fundingMode = funding(input.fundingMode);
  if(input.anthropic!==undefined){
    if(provider!=='anthropic'||fundingMode!=='byok')throw new OfficeModelError('ANTHROPIC_SCOPE_INPUT','Claude workspace settings may only be supplied for your own Claude API key.',400);
    if(input.anthropic!==null)normalizeOfficeAnthropicConnection(input.anthropic);
  }
  if (input.apiKey !== undefined && (typeof input.apiKey !== 'string' || (input.apiKey && !validOfficeApiKey(input.apiKey, provider)))) throw new OfficeModelError('KEY_INVALID', 'Enter a valid API key for the selected provider.', 400);
  if (input.apiKey && fundingMode !== 'byok') throw new OfficeModelError('KEY_MODE', 'Select your own API key funding before saving a key.', 400);
  if (fundingMode === 'managed' && !managedKey(provider)) throw new OfficeModelError('MANAGED_UNAVAILABLE', 'Managed usage is not enabled for this provider. Use your own API key.');
  if (provider!=='google'&&input.google!==undefined)throw new OfficeModelError('GOOGLE_CONNECTION_INVALID','Google Cloud connection settings apply only to the Google Cloud provider.',400);
  const google=provider==='google'?(fundingMode==='managed'?managedOfficeGoogleConnection():normalizeOfficeGoogleConnection(input.google??{mode:'express'})):undefined;
  if(provider==='google'&&!google)throw new OfficeModelError('MANAGED_UNAVAILABLE','The managed Google Cloud connection is not configured. Use your own API key.');
  if(provider==='google'&&fundingMode==='managed'&&input.google!==undefined&&!sameOfficeGoogleConnection(input.google,google))
    throw new OfficeModelError('GOOGLE_MANAGED_SCOPE','Managed Google Cloud uses the platform connection. Choose your own API key to use a different project.',400);
  if(provider==='anthropic'&&fundingMode==='managed')managedOfficeAnthropicConnection();
  if (fundingMode === 'byok') vaultKey();
  const db = await database();
  await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext('stakeout-office-model-settings'),hashtext(${userId}))`;
    const existingSettings=(await tx.$queryRaw<SavedSettings[]>`SELECT "fundingMode","provider","model","modelChoicesJson" FROM "OfficeModelSettings" WHERE "userId"=${userId}`)[0];
    const model=input.model===undefined?rememberedModel(existingSettings,provider):officeChosenModel(provider,input.model);
    requireGoogleModelMode(provider,model,google);
    let replacementKey=typeof input.apiKey==='string'&&input.apiKey?input.apiKey:undefined;
    let anthropic:OfficeAnthropicConnection|undefined;
    if(provider==='anthropic'&&fundingMode==='byok'){
      const existing=(await tx.$queryRaw<Credential[]>`SELECT * FROM "OfficeModelCredential" WHERE "userId"=${userId} AND "provider"='anthropic' AND "revokedAt" IS NULL`)[0];
      anthropic=resolveOfficeAnthropicConnectionInput(existing?.connectionJson,input.anthropic);
      if(existing&&!replacementKey&&!sameOfficeAnthropicConnection(existing.connectionJson,anthropic)){
        const savedKey=existing.sealedKey?openOfficeKey(existing.sealedKey,userId,'anthropic',existing.version):null;
        if(!savedKey)throw new OfficeModelError('KEY_UNAVAILABLE','The saved Claude API key could not be read. Reconnect it before changing workspace.');
        replacementKey=savedKey;
      }
    }
    if(provider==='google'&&fundingMode==='byok'&&!input.apiKey){
      const existing=(await tx.$queryRaw<Credential[]>`SELECT "id","connectionJson" FROM "OfficeModelCredential" WHERE "userId"=${userId} AND provider='google' AND "revokedAt" IS NULL`)[0];
      if(existing&&!sameOfficeGoogleConnection(existing.connectionJson,google))
        throw new OfficeModelError('GOOGLE_SCOPE_KEY_REQUIRED','Changing Google Cloud mode or project requires a replacement API key. Existing queued work keeps its original scope.',400);
    }
    if (replacementKey) {
      const id = randomUUID(), version = randomUUID();
      const sealed = sealOfficeKey(replacementKey, userId, provider, version);
      const connection=provider==='google'?google:provider==='anthropic'?anthropic:undefined;
      await tx.$executeRaw`UPDATE "OfficeModelCredential" SET "revokedAt"=NOW(),"sealedKey"=NULL WHERE "userId"=${userId} AND "provider"=${provider} AND "revokedAt" IS NULL`;
      await tx.$executeRaw`INSERT INTO "OfficeModelCredential" ("id","userId","provider","sealedKey","last4","version","connectionJson") VALUES (${id},${userId},${provider},${sealed},${replacementKey.slice(-4)},${version},${connection?JSON.stringify(connection):null}::jsonb)`;
      replacementKey=undefined;
    }
    if (fundingMode === 'byok') {
      const rows = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "OfficeModelCredential" WHERE "userId"=${userId} AND "provider"=${provider} AND "revokedAt" IS NULL`;
      if (!rows.length) throw new OfficeModelError('KEY_REQUIRED', 'Add your API key for the selected provider.', 400);
    }
    await tx.$executeRaw`INSERT INTO "OfficeModelSettings" ("userId","fundingMode","provider","model","modelChoicesJson") VALUES (${userId},${fundingMode},${provider},${model},${JSON.stringify({[provider]:model})}::jsonb)
      ON CONFLICT ("userId") DO UPDATE SET "fundingMode"=EXCLUDED."fundingMode","provider"=EXCLUDED."provider","model"=EXCLUDED."model",
      "modelChoicesJson"="OfficeModelSettings"."modelChoicesJson"||EXCLUDED."modelChoicesJson","updatedAt"=NOW()`;
  });
  return getOfficeModelSettings(userId);
}
export async function revokeOfficeModelCredential(userId: string, providerInput: unknown): Promise<OfficeModelSettings> {
  const provider = officeProvider(providerInput);
  await (await database()).$transaction(async tx=>{
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext('stakeout-office-model-settings'),hashtext(${userId}))`;
    await tx.$executeRaw`UPDATE "OfficeModelCredential" SET "revokedAt"=NOW(),"sealedKey"=NULL WHERE "userId"=${userId} AND "provider"=${provider} AND "revokedAt" IS NULL`;
  });
  return getOfficeModelSettings(userId);
}
export async function resolveOfficeModelSelection(userId: string): Promise<OfficeModelSelection> {
  if (process.env.OFFICE_MODEL_ENABLED !== 'true') throw new OfficeModelError('MODEL_DISABLED', 'AI interpretation is being enabled. Verified scan briefs remain available.');
  const db = await database();
  const s = (await db.$queryRaw<SavedSettings[]>`SELECT "fundingMode","provider","model","modelChoicesJson" FROM "OfficeModelSettings" WHERE "userId"=${userId}`)[0];
  if (!s) throw new OfficeModelError('MODEL_NOT_CONFIGURED', 'Choose your model connection before adding AI interpretation.');
  if(s.provider==='google'&&process.env.OFFICE_GOOGLE_ENABLED!=='true')throw new OfficeModelError('GOOGLE_DISABLED','Google Cloud interpretation is being enabled. Your verified scan brief remains available.');
  const model=rememberedModel(s,s.provider),profile=officeModelProfile(s.provider,model)!;
  let credentialId: string | null = null, credentialVersion: string;
  let google:OfficeGoogleConnection|undefined;
  let anthropic:OfficeAnthropicConnection|undefined;
  if (s.fundingMode === 'managed') {
    const key = managedKey(s.provider); if (!key) throw new OfficeModelError('MANAGED_UNAVAILABLE', 'Managed usage is unavailable. Your saved scan brief can run without AI interpretation.');
    google=s.provider==='google'?managedOfficeGoogleConnection():undefined;
    if(s.provider==='google'&&!google)throw new OfficeModelError('GOOGLE_CONNECTION_INVALID','The managed Google Cloud connection is not configured.');
    anthropic=s.provider==='anthropic'?managedOfficeAnthropicConnection():undefined;
    credentialVersion = fingerprint(key,google,anthropic);
  } else {
    const c = (await db.$queryRaw<Credential[]>`SELECT * FROM "OfficeModelCredential" WHERE "userId"=${userId} AND "provider"=${s.provider} AND "revokedAt" IS NULL`)[0];
    if (!c?.sealedKey || !openOfficeKey(c.sealedKey,userId,s.provider,c.version)) throw new OfficeModelError('KEY_UNAVAILABLE', 'Reconnect your API key before adding AI interpretation.');
    google=s.provider==='google'?optionalGoogleConnection(c.connectionJson):undefined;
    if(s.provider==='google'&&!google)throw new OfficeModelError('GOOGLE_CONNECTION_INVALID','Reconnect Google Cloud with a valid connection mode and project.');
    anthropic=s.provider==='anthropic'?resolveOfficeAnthropicConnectionInput(c.connectionJson,undefined):undefined;
    credentialId = c.id; credentialVersion = c.version;
  }
  requireGoogleModelMode(s.provider,model,google);
  return { profileVersion: 'office-model.v1',fundingMode:s.fundingMode,provider:s.provider, model, credentialId, credentialVersion,...(google?{google}:{}),...(anthropic?{anthropic}:{}),
    maxCostMicros: OFFICE_MODEL_LIMITS.maxCostMicros, maxOutputTokens: profile.maxOutputTokens };
}
/** Server-only secret resolution. A BYOK selection can never reach a managed key path. */
export async function loadOfficeModelKey(userId: string, selection: OfficeModelSelection): Promise<string> {
  if (process.env.OFFICE_MODEL_ENABLED !== 'true') throw new OfficeModelError('MODEL_DISABLED', 'AI interpretation is paused. Your verified scan brief remains available.');
  if (!validSelection(selection)) throw new OfficeModelError('PROFILE_CHANGED', 'The saved model configuration is not supported. Create a new assignment.');
  if(selection.provider==='google'&&process.env.OFFICE_GOOGLE_ENABLED!=='true')throw new OfficeModelError('GOOGLE_DISABLED','Google Cloud interpretation is paused. The verified brief remains available.');
  if (selection.fundingMode === 'managed') {
    const key = managedKey(selection.provider);
    const google=selection.provider==='google'?managedOfficeGoogleConnection():undefined;
    const anthropic=selection.provider==='anthropic'?managedOfficeAnthropicConnection():undefined;
    if (selection.provider==='google'&&!sameOfficeGoogleConnection(google,selection.google))throw new OfficeModelError('GOOGLE_SCOPE_CHANGED','The managed Google Cloud mode or project changed. Create a new assignment with the current connection.');
    if(selection.provider==='anthropic'&&!sameOfficeAnthropicConnection(anthropic,selection.anthropic))throw new OfficeModelError('ANTHROPIC_SCOPE_CHANGED','The managed Claude workspace changed. Create a new assignment with the current connection.');
    if (!key || fingerprint(key,google,anthropic) !== selection.credentialVersion) throw new OfficeModelError('KEY_CHANGED', 'The managed connection changed. Create a new assignment after the connection is ready.');
    return key;
  }
  const row = (await (await database()).$queryRaw<Credential[]>`SELECT * FROM "OfficeModelCredential" WHERE "id"=${selection.credentialId} AND "userId"=${userId} AND "provider"=${selection.provider} AND "version"=${selection.credentialVersion} AND "revokedAt" IS NULL`)[0];
  if (selection.provider==='google'&&(!row||!sameOfficeGoogleConnection(row.connectionJson,selection.google)))
    throw new OfficeModelError('GOOGLE_SCOPE_CHANGED','The Google Cloud connection changed or was disconnected. No alternate project or provider was used.');
  if(selection.provider==='anthropic'&&(!row||!sameOfficeAnthropicConnection(row.connectionJson,selection.anthropic)))
    throw new OfficeModelError('ANTHROPIC_SCOPE_CHANGED','The Claude connection changed or was disconnected. Create a new assignment with the current workspace.');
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
export type ModelReservation = { kind: 'reserved'; id: string; priorInvalidOutputCount: number; priorRequestCount: number } | { kind: 'cached'; result: OfficeModelEnrichment } | { kind: 'blocked'; reason: string; unknown?: boolean };
export type OfficeModelRepairState = { invalidOutputCount: number; validation?: OfficeModelValidation };
/** Only bounded, allowlisted feedback from this exact account, assignment and step can enter a repair. */
export async function readOfficeModelRepairState(input: Pick<ModelReservationInput,'userId'|'workOrderId'|'stepId'|'attempt'>):Promise<OfficeModelRepairState> {
  if(!Number.isInteger(input.attempt)||input.attempt<1||input.attempt>OFFICE_MODEL_LIMITS.maxRequests)throw new OfficeModelError('REPAIR_SCOPE','The model repair scope is invalid.');
  const rows=await (await database()).$queryRaw<{validation:unknown}[]>`
    SELECT "resultJson"->'validation' AS validation FROM "OfficeModelUsage"
    WHERE "userId"=${input.userId} AND "workOrderId"=${input.workOrderId} AND "stepId"=${input.stepId}
      AND "attempt"<${input.attempt} AND "outcome"='INVALID_OUTPUT' ORDER BY "attempt" DESC LIMIT 2`;
  return {invalidOutputCount:rows.length,...(rows.length?{validation:sanitizeOfficeModelValidation(rows[0].validation)}:{})};
}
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
    const priorInvalidOutputCount=prior.filter(p => p.outcome === 'INVALID_OUTPUT').length;
    if (prior.length >= 3 || priorInvalidOutputCount >= 2) return {kind:'blocked',reason:'This assignment reached its model request or output-repair limit.'};
    const duplicate = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "OfficeModelUsage" WHERE "stepId"=${input.stepId} AND "attempt"=${input.attempt}`;
    if (duplicate.length) return {kind:'blocked',reason:'This model attempt has already been recorded.'};
    const totals = (await tx.$queryRaw<{ spent: bigint; reserved: bigint }[]>`
      SELECT COALESCE(SUM("costMicros"),0) AS spent,
        COALESCE(SUM("reservedMicros") FILTER (WHERE "state" IN ('RESERVED','HELD_UNCERTAIN')),0) AS reserved
      FROM "OfficeModelUsage" WHERE "userId"=${input.userId} AND "workOrderId"=${input.workOrderId}`)[0];
    const daily = await officeDailyUsage(tx, input.userId);
    // Unknown reservations carry across days until reconciled; time alone never makes them free.
    if (!officeBudgetAllows(Number(totals.spent),Number(totals.reserved),input.reservedMicros,input.selection.maxCostMicros) ||
        !officeBudgetAllows(daily.costMicros,daily.reservedMicros,input.reservedMicros,dailyLimit())) return {kind:'blocked',reason:'The Office model allowance for this assignment or account has been reached. Phone sessions are unaffected.'};
    const id = randomUUID();
    await tx.$executeRaw`INSERT INTO "OfficeModelUsage" ("id","userId","workOrderId","stepId","attempt","fence","provider","model","fundingMode","credentialId","credentialVersion","profileVersion","state","reservedMicros")
      VALUES (${id},${input.userId},${input.workOrderId},${input.stepId},${input.attempt},${input.fence},${input.selection.provider},${input.selection.model},${input.selection.fundingMode},${input.selection.credentialId},${input.selection.credentialVersion},${input.selection.profileVersion},'RESERVED',${input.reservedMicros})`;
    return {kind:'reserved',id,priorInvalidOutputCount,priorRequestCount:prior.length};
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
