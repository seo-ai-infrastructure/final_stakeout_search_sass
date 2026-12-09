import type {Metadata} from 'next';
import Link from 'next/link';
import {intelligenceLabAccess} from '@/lib/intelligenceLab';
import {IntelligenceLab} from '@/components/IntelligenceLab';
export const metadata:Metadata={title:'Stakeout Search Intelligence Lab',robots:{index:false,follow:false}};
export const dynamic='force-dynamic';
export default async function Page(){
 const access=await intelligenceLabAccess().catch(()=>null);
 if(!access?.member)return <main className="mx-auto max-w-3xl p-8"><h1 className="text-3xl font-semibold">Stakeout Search Intelligence Lab</h1><p className="mt-4 text-slate-300">The private research community is available to activated Lab members. {access?'If you have a paid Test Lab seat, contact support to activate your verified account.':'Membership could not be verified.'}</p><Link className="mt-6 inline-block text-slate-200 underline" href="/lab">View Lab enrollment information</Link><p className="mt-3 text-sm text-slate-400">support@stakeoutsearch.com</p></main>;
 return <IntelligenceLab/>;
}
