import { getAuthenticatedUser, getSignedInUser, assertAccountOwner } from '@/lib/auth';
import { errorResponse } from '@/lib/api';
import { officeAccess, officeRequest, officeResponse } from '@/lib/officeAccess';
import { InputError } from '@stakeout/core/grid';
import { getOfficeModelSettings, saveOfficeModelSettings, revokeOfficeModelCredential } from '@stakeout/core/officeModelStore';
import type { OfficeModelProvider } from '@stakeout/core/officeModelTypes';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function provider(value: unknown): OfficeModelProvider {
  if (value !== 'openai' && value !== 'anthropic') throw new InputError('Choose OpenAI or Anthropic.');
  return value;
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
    if (body.action !== 'save') throw new InputError('Unsupported model settings action.');
    if (body.fundingMode !== 'managed' && body.fundingMode !== 'byok') throw new InputError('Choose how model usage is funded.');
    if (body.apiKey !== undefined && (typeof body.apiKey !== 'string' || body.apiKey.length > 4096)) throw new InputError('Enter a valid provider API key.');
    const settings = await saveOfficeModelSettings(user.id, {
      provider: selectedProvider, fundingMode: body.fundingMode,
      ...(typeof body.apiKey === 'string' && body.apiKey.trim() ? { apiKey: body.apiKey.trim() } : {}),
    });
    return officeResponse({ settings, canManage: true });
  } catch (error) { return errorResponse(error); }
}
