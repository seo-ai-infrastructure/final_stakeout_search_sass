import { InputError } from '@stakeout/core/grid';
import { getSignedInUser } from '@/lib/auth';
import { isAgent } from '@/lib/acting';
import { serviceResponse, serviceErrorResponse } from '@/lib/serviceAccess';
import { readSprintScan } from '@/lib/sprintEvidence';
import { sprintOrders, updateSprint, checkSprintPayment } from '@/lib/sprintOrders';

export const dynamic='force-dynamic';
async function admin() {
  const user=await getSignedInUser();
  if (isAgent() || user.role!=='ADMIN') throw new InputError('Admins only.',403);
  return user;
}

export async function GET() {
  try {
    await admin();
    return serviceResponse({orders:await sprintOrders()});
  } catch (e) {return serviceErrorResponse(e);}
}

export async function POST(req:Request) {
  try {
    const user=await admin();
    if (!req.headers.get('content-type')?.startsWith('application/json') ||
        req.headers.get('origin')!==new URL(req.url).origin ||
        (req.headers.has('sec-fetch-site') && req.headers.get('sec-fetch-site')!=='same-origin'))
      throw new InputError('Send this request from the admin dashboard.',403);
    if (Number(req.headers.get('content-length'))>90000) throw new InputError('Request too large.',413);
    const data=await req.json();
    if (data?.action==='scan') return serviceResponse(await readSprintScan(data.id));
    if (data?.action==='check') return serviceResponse(await checkSprintPayment(data.reference));
    if (data?.action==='save') return serviceResponse(await updateSprint(data,user.email));
    throw new InputError('Unknown action.');
  } catch (e) {return serviceErrorResponse(e);}
}
