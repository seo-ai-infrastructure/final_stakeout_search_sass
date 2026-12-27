import {getSignedInUser} from '@/lib/auth';
import {catalogFor} from '@/lib/billing';
import {stripeConfigured} from '@/lib/stripe';
import {errorResponse} from '@/lib/api';

export const dynamic='force-dynamic';
const send=(value:unknown)=>Response.json(value,{headers:{'Cache-Control':'private, no-store',Vary:'Cookie'}});

/** An authenticated buyer can review the account that will receive the pack before opening Stripe. */
export async function GET(){
  try{
    const user=await getSignedInUser();
    if(user.teamOf)return send({signedIn:true,team:true});
    const eligible=(await catalogFor(user)).some(p=>p.key==='closer' && p.cents===1900 && p.credits===50 && p.briefs===1);
    return send({signedIn:true,email:user.email,eligible,ready:stripeConfigured()});
  }catch(e){
    if(e instanceof Error && e.message==='UNAUTHORIZED')return send({signedIn:false});
    return errorResponse(e);
  }
}
