import { notFound, redirect } from 'next/navigation';
import { pilot } from './pilot';

export const dynamic = 'force-dynamic';
export default async function PrivateMapScan() {
  if (!(await pilot())) notFound();
  redirect('/new-scan');
}
