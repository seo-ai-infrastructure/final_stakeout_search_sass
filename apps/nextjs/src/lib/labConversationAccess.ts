import 'server-only';
import { InputError } from '@stakeout/core/grid';
import { isAgent } from './acting';
import { getAuthenticatedUser } from './auth';

// Conversation scans and reports belong to the active signed-in workspace.
// Lab content and admin evidence retain their own, separate access checks.
export async function requireLabConversationWorkspace() {
  if (isAgent()) throw new InputError('Sign in to use Conversation Loop.', 403);
  const owner = await getAuthenticatedUser();
  if (owner.role === 'BLOCKED') throw new InputError('Account unavailable.', 403);
  return owner;
}
