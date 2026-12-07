import { getAuthenticatedUser, getSignedInUser, assertAccountOwner } from '@/lib/auth';
import { errorResponse } from '@/lib/api';
import { officeAccess, officeRequest, officeResponse } from '@/lib/officeAccess';
import { InputError } from '@stakeout/core/grid';
import { createOfficeAssignment, listOfficeAssignments, setOfficeAssignmentActive, OFFICE_AUTOMATION_DAILY_CAP } from '@stakeout/core/officeAutomation';
import { getOfficeWorkerHealth } from '@stakeout/core/officeRuntime';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function identifier(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 150) throw new InputError(`Choose a valid ${label}.`);
  return value;
}

export async function GET() {
  try {
    const [user, actor] = await Promise.all([getAuthenticatedUser(), getSignedInUser()]);
    return officeResponse({ assignments: await listOfficeAssignments(user.id), canManage: user.id === actor.id, limits: { dailyBriefs: OFFICE_AUTOMATION_DAILY_CAP } });
  } catch (error) { return errorResponse(error); }
}

export async function POST(req: Request) {
  try {
    const user = await getAuthenticatedUser();
    await assertAccountOwner();
    const actor = await getSignedInUser();
    if (actor.id !== user.id) throw new InputError('Only the account owner can manage automatic Office assignments.', 403);
    const body = await officeRequest(req);
    if (body.action !== 'create' && body.action !== 'pause' && body.action !== 'resume') throw new InputError('Unsupported automatic assignment action.');
    // Stopping a standing rule remains available even when access or worker availability changes.
    if (body.action === 'pause') {
      const assignment = await setOfficeAssignmentActive(user.id, identifier(body.id, 'assignment'), false);
      return officeResponse({ assignment });
    }
    const access = await officeAccess(user);
    if (!access.canAnalyze) throw new InputError(access.note, 403);
    const worker = await getOfficeWorkerHealth();
    if (worker.state !== 'available' || !worker.supportsAutomation) throw new InputError('Automatic reviews will be available when the updated Office worker connects.', 409);
    const assignment = body.action === 'create'
      ? await createOfficeAssignment({ userId: user.id, actorId: actor.id, scanId: identifier(body.scanId, 'completed scan') })
      : await setOfficeAssignmentActive(user.id, identifier(body.id, 'assignment'), true);
    return officeResponse({ assignment }, body.action === 'create' ? 201 : 200);
  } catch (error) { return errorResponse(error); }
}
