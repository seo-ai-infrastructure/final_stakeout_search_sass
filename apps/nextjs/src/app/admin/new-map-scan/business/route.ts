import { POST as handle } from '@/app/api/map-builder/business/route';
import { fromPilot } from '../pilot';

export const maxDuration = 90;
// Existing private tabs can finish their work. Never grant other accounts admin routes.
export async function POST(req: Request) {
  return fromPilot(req, handle);
}
