import { cookies } from 'next/headers';
import { fulfilSprint } from '@/lib/gbpSprint';
import { price, sprintPages } from '@/lib/gbpSprintOffer';
import '@/components/marketing/siteFonts';
import '../sprint.css';
import './intake.css';
import LocationForm from './LocationForm';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Your profile intake | Stakeout Search', robots: {index:false, follow:false}, referrer: 'no-referrer' };

export default async function Intake() {
  const id = (await cookies()).get('sp_receipt')?.value;
  const order = id ? await fulfilSprint(id, {allowDelayedEmail:true}).catch(() => null) : null;
  return <main className="sp">
    <div className="sp-intake">
      <a href="/gbp-sprint"><img src="/brand/stakeout-header-3d.svg" width={159} height={43} alt="Stakeout Search" /></a>
      {order ? <>
        <p className="sp-label">Order confirmed · {price(order.cents)} one time</p>
        <h1>Your GBP sprint</h1>
        <p className="sp-reference">{order.reference}</p>
        <p>{sprintPages} We’ll use your answers to optimize your categories, services, service area and eligible product pages directly on your profile.</p>
        <p>Brock will check each listing before making edits. If a profile doesn’t qualify, he’ll refund it in full. Wait for him to confirm the Manager email before sending an invitation. Keep primary ownership and never send passwords.</p>
        {order.count > 1 && <p>Use the private link in your email to come back. Submit your {order.count} locations within 90 days of purchase.</p>}
        <LocationForm order={order} />
      </> : <>
        <p className="sp-label">Private intake</p>
        <h1>Open your order link</h1>
        <p>We couldn’t verify a paid sprint in this browser. Use the private link in your confirmation email. If you just paid, wait a moment and <a href="/gbp-sprint/intake">refresh this page</a>. Please don’t pay again.</p>
      </>}
      <p>Need help? <a href="mailto:support@stakeoutsearch.com">support@stakeoutsearch.com</a></p>
    </div>
  </main>;
}
