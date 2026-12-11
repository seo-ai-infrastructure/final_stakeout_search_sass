import 'server-only';

import { InputError } from '@stakeout/core/grid';
import { intelligenceLabAccess } from './intelligenceLab';
import { getAuthenticatedUser } from './auth';

/** The Lab seat belongs to the individual. Ownership, credits and concurrent work belong to their workspace. */
export async function requireLabConversationWorkspace() {
  const access = await intelligenceLabAccess();
  if (!access.member) throw new InputError('Active Intelligence Lab membership is required.', 403);
  return getAuthenticatedUser();
}
