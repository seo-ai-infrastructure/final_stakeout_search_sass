import { getAuthenticatedUser } from '@/lib/auth';
import { notFound } from 'next/navigation';
import ConversationCanary from './ConversationCanary';
export const dynamic='force-dynamic';
export default async function Page({ searchParams }: { searchParams: Promise<{ scanId?: string; tab?: string }> }){
 const user=await getAuthenticatedUser();
 if(user.role!=='ADMIN')notFound();
 const { scanId, tab } = await searchParams;
 const initialId = typeof scanId === 'string' && /^[A-Za-z0-9_-]{1,96}$/.test(scanId) ? scanId : '';
 return <ConversationCanary initialId={initialId} initialCompetitors={tab === 'competitors'}/>;
}
