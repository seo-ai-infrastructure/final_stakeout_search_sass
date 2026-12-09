import {NextRequest,NextResponse} from 'next/server';
import {getAuthenticatedUser} from '@/lib/auth';
import {readScanDynamics,readFleetDynamics} from '@stakeout/core/searchDynamicsStore';
const reply=(v:unknown,status=200)=>NextResponse.json(v,{status,headers:{'Cache-Control':'private, no-store'}});
export async function GET(req:NextRequest){
 let user;try{user=await getAuthenticatedUser();}catch{return reply({error:'Unauthorized'},401);}
 const scanId=req.nextUrl.searchParams.get('scanId');if(!scanId)return reply({error:'Scan required'},400);
 const report=await readScanDynamics(scanId,user.id);if(!report)return reply({error:'Not found'},404);
 const fleet=await readFleetDynamics(report.surface,report.network,report.trackAi).catch(()=>null);
 return reply({...report,fleet});
}
