import { POST as handle } from '@/app/api/map-builder/coverage/route';
import { fromPilot } from '../pilot';

export const maxDuration = 180;
// Existing private tabs can finish their work. Never grant other accounts admin routes.
export async function POST(req: Request) {
  return fromPilot(req, handle);
}
