import { forbidden } from 'next/navigation';
import { getSignedInUser } from '@/lib/auth';
import { isAgent } from '@/lib/acting';
import SprintDesk from './SprintDesk';
import './desk.css';

export const metadata = {title:'GBP sprint orders | Stakeout Search', robots:{index:false,follow:false}};
export const dynamic='force-dynamic';
export default async function Page() {
  if (isAgent() || (await getSignedInUser()).role!=='ADMIN') forbidden();
  return <SprintDesk />;
}
