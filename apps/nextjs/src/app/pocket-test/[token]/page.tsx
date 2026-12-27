import type { Metadata } from 'next';
import Experience from '@/components/pocket/public/Experience';

export const metadata: Metadata = {
  title: 'Your Pocket Test | Stakeout Search',
  robots: { index:false, follow:false }, referrer:'no-referrer'
};
export const dynamic='force-dynamic';

export default async function PocketTestResult({params,searchParams}:{
  params:Promise<{token:string}>;searchParams:Promise<{paid?:string}>;
}){
  const {token}=await params;
  const {paid}=await searchParams;
  return <Experience key={token} token={token} paid={typeof paid==='string'?paid:''}/>;
}
