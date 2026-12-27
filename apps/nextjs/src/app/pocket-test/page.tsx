import type { Metadata } from 'next';
import Experience from '@/components/pocket/public/Experience';

export const metadata: Metadata = {
  title: 'The $1 Pocket Test | Stakeout Search',
  description: 'Compare your phone with a real Android Google search at your location. One recorded search for $1, with no subscription.',
  alternates: { canonical: 'https://www.stakeoutsearch.com/pocket-test' },
};
export const dynamic = 'force-dynamic';

export default async function PocketTestPage({searchParams}:{searchParams:Promise<{cancelled?:string}>}){
  return <Experience cancelled={(await searchParams).cancelled==='1'}/>;
}
