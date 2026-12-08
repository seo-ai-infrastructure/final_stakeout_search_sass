import { getAuthenticatedUser } from '@/lib/auth';
import { notFound } from 'next/navigation';
import ConversationCanary from './ConversationCanary';
export const dynamic='force-dynamic';
export default async function Page(){
 const user=await getAuthenticatedUser();
 if(user.role!=='ADMIN')notFound();
 return <ConversationCanary/>;
}
