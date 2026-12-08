import { getAuthenticatedUser, getSignedInUser, assertAccountOwner } from '@/lib/auth';
import { errorResponse } from '@/lib/api';
import { officeAccess, officeRequest, officeResponse } from '@/lib/officeAccess';
import { InputError } from '@stakeout/core/grid';
import { getOfficeModelSettings, saveOfficeModelSettings, revokeOfficeModelCredential, normalizeOfficeAnthropicConnection } from '@stakeout/core/officeModelStore';
import { checkOfficeModelConnection } from '@stakeout/core/officeConnection';
import type { OfficeGoogleConnection, OfficeModelProvider } from '@stakeout/core/officeModelTypes';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function provider(value: unknown): OfficeModelProvider {
  if (value !== 'openai' && value !== 'anthropic' && value !== 'google') throw new InputError('Choose OpenAI, Claude, or Google Cloud.');
  return value;
}

function googleConnection(value: unknown): OfficeGoogleConnection {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new InputError('Choose the Google connection type that matches your API key.');
  const connection = value as Record<string, unknown>;
  if (connection.mode === 'express') return { mode: 'express' };
  if (connection.mode !== 'project') throw new InputError('Choose an Express API key or a Google Cloud project API key.');
  if (typeof connection.projectId !== 'string' || !connection.projectId.trim() || connection.projectId.length > 100) throw new InputError('Enter the Google Cloud project ID that matches your API key.');
  if (connection.location !== 'global') throw new InputError('Google Cloud project connections currently use the global location.');
  return { mode: 'project', projectId: connection.projectId.trim(), location: 'global' };
}

export async function GET() {
  try {
    const [user, actor] = await Promise.all([getAuthenticatedUser(), getSignedInUser()]);
    return officeResponse({ settings: await getOfficeModelSettings(user.id), canManage: user.id === actor.id });
  } catch (error) { return errorResponse(error); }
}

export async function POST(req: Request) {
  try {
    const user = await getAuthenticatedUser();
    await assertAccountOwner();
    const actor = await getSignedInUser();
    if (actor.id !== user.id) throw new InputError('Only the account owner can manage model connections.', 403);
    const body = await officeRequest(req);
    const selectedProvider = provider(body.provider);
    // Losing a product entitlement must never prevent an owner from revoking a saved secret.
    if (body.action === 'revoke') {
      return officeResponse({ settings: await revokeOfficeModelCredential(user.id, selectedProvider), canManage: true });
    }
    const access = await officeAccess(user);
    if (!access.canAnalyze) throw new InputError(access.note, 403);
    if (body.action === 'check') {
      if (selectedProvider !== 'anthropic') throw new InputError('Connection checks currently support Claude.');
      if (Object.keys(body).some((key) => key !== 'action' && key !== 'provider')) throw new InputError('Save model settings before checking the stored connection.');
      return officeResponse({ check: await checkOfficeModelConnection(user.id) });
    }
    if (body.action !== 'save') throw new InputError('Unsupported model settings action.');
    if (body.fundingMode !== 'managed' && body.fundingMode !== 'byok') throw new InputError('Choose how model usage is funded.');
    if (body.model !== undefined && (typeof body.model !== 'string' || !body.model.trim() || body.model.length > 200)) throw new InputError('Choose a supported model for this provider.');
    if (body.apiKey !== undefined && (typeof body.apiKey !== 'string' || body.apiKey.length > 4096)) throw new InputError('Enter a valid provider API key.');
    const google = selectedProvider === 'google' && body.fundingMode === 'byok' ? googleConnection(body.google) : undefined;
    if (body.google !== undefined && !google) throw new InputError('Google connection details apply to a Google agency API key.');
    if (body.anthropic !== undefined && (selectedProvider !== 'anthropic' || body.fundingMode !== 'byok')) throw new InputError('Claude workspace details apply to a Claude agency API key.');
    const anthropic = body.anthropic === undefined ? undefined : body.anthropic === null ? null : normalizeOfficeAnthropicConnection(body.anthropic);
    const settings = await saveOfficeModelSettings(user.id, {
      provider: selectedProvider, fundingMode: body.fundingMode,
      ...(typeof body.model === 'string' ? { model: body.model.trim() } : {}),
      ...(google ? { google } : {}),
      ...(anthropic !== undefined ? { anthropic } : {}),
      ...(typeof body.apiKey === 'string' && body.apiKey.trim() ? { apiKey: body.apiKey.trim() } : {}),
    });
    return officeResponse({ settings, canManage: true });
  } catch (error) { return errorResponse(error); }
}
