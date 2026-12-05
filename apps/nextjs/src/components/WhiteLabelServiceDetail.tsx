import Link from 'next/link';
import { ArrowLeft, ArrowRight, Check, ChevronDown, Clock3, FileText, LockKeyhole, MapPin, Radio, Repeat2 } from 'lucide-react';
import { CONSULT_BOOKING_URL, SERVICES, isServiceAvailable } from '@/lib/serviceCatalog';
import { SERVICE_DETAILS, serviceOrderHref, type ServiceDetail } from '@/lib/serviceDetails';
import './white-label-service-detail.css';

const dollars = (cents: number) => '$' + (cents / 100).toLocaleString('en-US', { maximumFractionDigits: cents % 100 ? 2 : 0 });

/** Account-only explanations. Prices and scope are read from the same catalog as checkout. */
export default function WhiteLabelServiceDetail({ detail }: { detail: ServiceDetail }) {
  const service = SERVICES[detail.service];
  const singlePackage = detail.singlePackage ?? {
    title: detail.service === 'consultation' ? 'Private consultation' : 'Complete citation build',
    term: detail.service === 'consultation' ? 'One 60-minute session' : 'One-time project',
    description: detail.service === 'consultation' ? 'One-to-one with Brock, with your recording and action checklist.' : 'The complete build, indexing pass, and unbranded handoff.',
  };
  const packages = detail.packages
    ? detail.packages.flatMap((item) => {
      const option = service.options?.find((option) => option.key === item.key);
      return option ? [{ ...item, cents: option.cents, recurringCents: option.recurringCents, monthly: option.monthly, href: serviceOrderHref(detail.service, item.key, 'one_time'), deliverables: option.deliverables }] : [];
    })
    : [{ key: detail.service, ...singlePackage, cents: service.cents, recurringCents: undefined, monthly: service.monthly, href: serviceOrderHref(detail.service, undefined, 'one_time'), deliverables: service.deliverables ?? [] }];
  const first = packages[0];
  const hasRenewal = packages.some((item) => typeof item.recurringCents === 'number' && item.recurringCents > 0);
  const billingChoices = packages.flatMap((item) => [
    { ...item, choiceKey: item.key + '-one-time', renews: false, label: item.monthly ? 'One month, paid once' : item.title, savings: 0 },
    ...(typeof item.recurringCents === 'number' && item.recurringCents > 0 ? [{ ...item, choiceKey: item.key + '-monthly', renews: true, label: 'Monthly auto-renew', cents: item.recurringCents, href: serviceOrderHref(detail.service, item.key, 'monthly'), savings: Math.max(0, item.cents - item.recurringCents) }] : []),
  ]);
  const scope = detail.service === 'consultation'
    ? ['60-minute one-to-one session with Brock Misner', 'Unedited HD recording and action checklist', CONSULT_BOOKING_URL ? 'Choose your time on the calendar after payment' : 'Submit preferred times for confirmation by email']
    : first?.deliverables ?? service.deliverables ?? [];
  const timing = detail.service === 'consultation' && CONSULT_BOOKING_URL ? 'Choose your time after payment' : service.sla;
  const related = SERVICE_DETAILS.filter((item) => item.slug !== detail.slug && isServiceAvailable(item.service));
  const fullStack = SERVICES.aio_package.options?.find((option) => option.key === 'full_stack');
  const upgrade = detail.service === 'traffic_boost' && first && fullStack && isServiceAvailable('aio_package') ? {
    once: fullStack.cents - first.cents,
    monthly: typeof fullStack.recurringCents === 'number' && typeof first.recurringCents === 'number' ? fullStack.recurringCents - first.recurringCents : null,
  } : null;

  return (
    <div className={"wld" + (detail.service === 'aio_package' ? ' wld-full-stack' : '')}>
      <div className="wld-wrap">
        <nav className="wld-breadcrumb" aria-label="Breadcrumb">
          <Link href="/services"><ArrowLeft size={15} aria-hidden="true" />Agency Partner Fulfillment</Link>
          <span aria-hidden="true">/</span><span aria-current="page">{detail.category}</span>
        </nav>

        <header className="wld-hero">
          <div className="wld-hero-copy">
            <p className="wld-eyebrow">Stakeout / {detail.category}</p>
            <h1>{detail.title}</h1>
            <p className="wld-lead">{detail.lead}</p>
            <p className="wld-overview">{detail.overview}</p>
            <ul className="wld-highlights">{detail.highlights.map((item) => <li key={item}><Check size={15} aria-hidden="true" />{item}</li>)}</ul>
          </div>
          <aside className="wld-purchase" aria-label="Price and next step">
            <p className="wld-eyebrow">{detail.service === 'aio_package' ? 'The complete monthly scope' : 'Your service'}</p>
            {first && <p className="wld-price"><strong>{dollars(first.cents)}</strong><span>{first.monthly ? 'one location · one month · paid once' : 'one payment'}</span></p>}
            <p className="wld-price-note">{hasRenewal && first?.recurringCents ? <><strong>{dollars(first.recurringCents)} / location / month</strong> with optional auto-renew. Choose your billing below.</> : 'No automatic renewal.'}</p>
            <a href="#packages" className="wld-button">{hasRenewal ? 'Choose your billing' : 'Review your order'}<ArrowRight size={17} aria-hidden="true" /></a>
            <div className="wld-next-step"><FileText size={16} aria-hidden="true" /><p>Confirm the client brief in your workspace before continuing to checkout.</p></div>
            <p className="wld-account-note"><LockKeyhole size={13} aria-hidden="true" />For your signed-in Stakeout account</p>
          </aside>
        </header>

        <nav className="wld-section-nav" aria-label="On this page">
          <a href="#scope">What’s included</a>{detail.approach && <a href="#approach">How it works</a>}<a href="#requirements">Your brief</a>{detail.preview && <a href="#delivery-preview">Delivery preview</a>}<a href="#packages">Pricing</a><a href="#questions">Questions</a>
        </nav>

        <section id="scope" className="wld-section wld-scope" aria-labelledby="scope-title">
          <div>
            <p className="wld-eyebrow">The work</p>
            <h2 id="scope-title">A defined scope.<br />A clear handoff.</h2>
            <ul className="wld-scope-list">{scope.map((item, index) => <li key={item}><span className="wld-number" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span><p>{item}</p></li>)}</ul>
            {timing && <p className="wld-timing"><Clock3 size={16} aria-hidden="true" /><span>{timing}</span></p>}
          </div>
          <figure className="wld-art">{detail.illustration ? <ServiceIllustration kind={detail.illustration} /> : detail.image ? <img src={detail.image} alt={detail.imageAlt ?? detail.title} width={1280} height={720} /> : null}<figcaption>{detail.imageCaption}</figcaption></figure>
        </section>

        {detail.approach && <section id="approach" className="wld-section wld-approach-section" aria-labelledby="approach-title">
          <div className="wld-section-heading"><div><p className="wld-eyebrow">{detail.approach.eyebrow ?? 'The process'}</p><h2 id="approach-title">{detail.approach.title}</h2></div><p>{detail.approach.description}</p></div>
          <div className="wld-approach-list">{detail.approach.items.map((item, index) => <article key={item.title}><span className="wld-number" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span><h3>{item.title}</h3><p>{item.description}</p></article>)}</div>
          {(detail.approach.note || detail.approach.sources?.length) && <div className="wld-method-note">{detail.approach.note && <p>{detail.approach.note}</p>}{detail.approach.sources?.length ? <div>{detail.approach.sources.map((source) => <a key={source.href} href={source.href} target="_blank" rel="noopener noreferrer">{source.label} ↗</a>)}</div> : null}</div>}
        </section>}

        <section id="requirements" className="wld-section" aria-labelledby="requirements-title">
          <div className="wld-section-heading"><div><p className="wld-eyebrow">Before checkout</p><h2 id="requirements-title">Bring the right brief.</h2></div><p>{detail.requirementsIntro ?? (detail.service === 'consultation' ? 'Tell us what you want to work through. You can book without selecting a client.' : 'Start with a client from your connected listings or previous scans. Review the details before you submit.')}</p></div>
          <div className="wld-requirements">{detail.requirements.map((item, index) => <article key={item.title}><span className="wld-number" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span><h3>{item.title}</h3><p>{item.description}</p></article>)}</div>
        </section>

        {detail.preview && <section id="delivery-preview" className="wld-section wld-preview-section" aria-labelledby="preview-title">
          <div><p className="wld-eyebrow">Delivery preview</p><h2 id="preview-title">{detail.preview.title}</h2><p className="wld-section-copy">{detail.preview.description}</p><span className="wld-preview-label">Example structure</span></div>
          <div className="wld-preview"><div className="wld-preview-header"><FileText size={18} aria-hidden="true" /><span>{detail.service === 'consultation' ? 'Your session' : 'Your agency / Client delivery'}</span><span className="wld-draft-label">FORMAT PREVIEW</span></div><ol>{detail.preview.rows.map((item) => <li key={item.title}><h3>{item.title}</h3><p>{item.description}</p></li>)}</ol></div>
        </section>}

        <section id="packages" className="wld-section wld-packages-section" aria-labelledby="packages-title">
          <div className="wld-section-heading"><div><p className="wld-eyebrow">Clear billing</p><h2 id="packages-title">{hasRenewal ? 'The same monthly scope. Your choice of billing.' : 'One service. One payment.'}</h2></div><p>{hasRenewal ? 'Both choices cover one location and the complete monthly scope above. A one-month purchase does not renew. Auto-renew continues monthly until you cancel.' : 'Review your brief in the services workspace. Payment is taken at checkout; fulfillment and delivery stay with your order.'}</p></div>
          <div className={'wld-package-grid' + (billingChoices.length === 1 ? ' wld-single-package' : '')}>{billingChoices.map((item) => (
            <article className={'wld-package' + (item.renews ? ' wld-package-renewal' : '')} key={item.choiceKey}>
              <div className="wld-package-heading"><p className="wld-package-term">{item.renews ? <><Repeat2 size={14} aria-hidden="true" />Optional monthly renewal</> : item.term}</p>{item.savings > 0 && <span className="wld-savings">Save {dollars(item.savings)} / month</span>}</div>
              <h3>{item.label}</h3>
              <p className="wld-package-description">{item.description}</p>
              <p className="wld-package-price"><strong>{dollars(item.cents)}</strong><span>{item.renews ? '/ location / month' : item.monthly ? '/ location · one month' : 'one payment'}</span></p>
              <p className="wld-package-billing">{item.renews ? 'Renews each month. Cancel renewal at any time; cancellation takes effect at the end of the paid billing period.' : 'One payment. No automatic renewal.'}</p>
              <Link className="wld-button" href={item.href}>{item.renews ? 'Choose monthly auto-renew' : item.monthly ? 'Choose one month' : 'Continue with this option'}<ArrowRight size={16} aria-hidden="true" /></Link>
            </article>
          ))}</div>
          {upgrade && upgrade.once > 0 && <aside className="wld-upgrade"><div><p className="wld-eyebrow">Room to expand</p><h3>Add the complete AI visibility scope.</h3><p>Full-Stack includes this tier. The difference is {dollars(upgrade.once)} for a one-month purchase{upgrade.monthly !== null && upgrade.monthly > 0 ? ` or ${dollars(upgrade.monthly)} per month with auto-renew` : ''}. <a href="mailto:support@stakeoutsearch.com">Contact support</a> to coordinate an upgrade for an existing order.</p></div><Link href="/services/full-stack-ai-visibility">Explore Full-Stack<ArrowRight size={16} aria-hidden="true" /></Link></aside>}
          <p className="wld-fulfillment"><Check size={15} aria-hidden="true" />Your team handles the client relationship. Track fulfillment and access the delivery in your Stakeout services workspace.</p>
        </section>

        <section id="questions" className="wld-section wld-faq-section" aria-labelledby="questions-title"><div><p className="wld-eyebrow">Good to know</p><h2 id="questions-title">Before you order.</h2><p className="wld-section-copy">Questions about your client’s scope? <a href="mailto:support@stakeoutsearch.com">Contact support.</a></p></div><div className="wld-faqs">{detail.faqs.map((item) => <details key={item.question}><summary>{item.question}<ChevronDown size={18} aria-hidden="true" /></summary><p>{item.answer}</p></details>)}</div></section>

        {related.length > 0 && <section className="wld-related" aria-labelledby="related-title"><div><p className="wld-eyebrow">Agency services</p><h2 id="related-title">Explore another service.</h2></div><div>{related.map((item) => <Link href={'/services/' + item.slug} key={item.slug}><span>{item.title}</span><ArrowRight size={16} aria-hidden="true" /></Link>)}</div></section>}
      </div>
    </div>
  );
}

/** A scope diagram, deliberately without invented rankings, captured answers, or client metrics. */
function ServiceIllustration({ kind }: { kind: 'local_pack' | 'full_stack' }) {
  if (kind === 'local_pack') return (
    <div className="wld-diagram wld-local-diagram">
      <div className="wld-diagram-topline"><span><Radio size={13} aria-hidden="true" />Local demand / Device evidence</span><span>Illustrative workflow</span></div>
      <div className="wld-diagram-title"><p>One location.<br /><strong>A visible local footprint.</strong></p><span className="wld-diagram-number" aria-hidden="true">01</span></div>
      <div className="wld-grid-canvas" aria-hidden="true">
        <svg viewBox="0 0 440 270" fill="none">
          <defs><linearGradient id="wld-grid-area" x1="55" y1="35" x2="385" y2="235" gradientUnits="userSpaceOnUse"><stop stopColor="#f98e44" stopOpacity=".16" /><stop offset="1" stopColor="#f98e44" stopOpacity=".025" /></linearGradient></defs>
          <path d="M0 47H440M0 103H440M0 159H440M0 215H440M55 0V270M121 0V270M187 0V270M253 0V270M319 0V270M385 0V270" stroke="#293238" strokeWidth="1" />
          <path d="M-12 231L130 86L249 196L454 30" stroke="#35434a" strokeWidth="16" /><path d="M-12 231L130 86L249 196L454 30" stroke="#142026" strokeWidth="10" />
          <rect x="55" y="35" width="330" height="200" rx="13" fill="url(#wld-grid-area)" stroke="#b87545" strokeOpacity=".7" strokeDasharray="5 6" />
          {Array.from({ length: 25 }, (_, index) => <circle key={index} cx={88 + (index % 5) * 66} cy={55 + Math.floor(index / 5) * 40} r={index === 12 ? 10 : 4} fill={index === 12 ? '#ff963f' : '#e8ae7d'} fillOpacity={index === 12 ? 1 : .7} />)}
          <circle cx="220" cy="135" r="24" stroke="#ff963f" strokeOpacity=".35" /><circle cx="220" cy="135" r="43" stroke="#ff963f" strokeOpacity=".16" />
        </svg>
        <span className="wld-grid-location"><MapPin size={14} />Client location</span>
        <span className="wld-grid-label">Target market / Capture grid</span>
      </div>
      <div className="wld-receipt-fields" aria-label="Monthly receipt contents">
        <div><span>Capture</span><strong>Real-device grid</strong></div>
        <div><span>Context</span><strong>Location + query</strong></div>
        <div><span>Handoff</span><strong>Monthly telemetry</strong></div>
      </div>
      <div className="wld-diagram-footer"><FileText size={16} aria-hidden="true" /><span>Evidence for your agency’s client reporting</span></div>
    </div>
  );

  return (
    <div className="wld-diagram wld-ai-diagram">
      <div className="wld-diagram-topline"><span><Radio size={13} aria-hidden="true" />Five platforms / Three turns</span><span>Illustrative workflow</span></div>
      <div className="wld-diagram-title"><p>Follow the question.<br /><strong>Document the answer.</strong></p><span className="wld-diagram-number" aria-hidden="true">02</span></div>
      <ul className="wld-platforms" aria-label="Included platforms">{['Google', 'ChatGPT', 'Claude', 'Perplexity', 'Gemini'].map((platform) => <li key={platform}>{platform}</li>)}</ul>
      <ol className="wld-turn-path">
        <li><span className="wld-turn-marker">1</span><div><strong>Discover</strong><p>The initial buyer question</p></div><span className="wld-turn-stage">Turn 1</span></li>
        <li><span className="wld-turn-marker">2</span><div><strong>Narrow the need</strong><p>Service, area, and requirements</p></div><span className="wld-turn-stage">Turn 2</span></li>
        <li><span className="wld-turn-marker">3</span><div><strong>Compare the options</strong><p>Fit, evidence, and next questions</p></div><span className="wld-turn-stage">Turn 3</span></li>
      </ol>
      <div className="wld-ai-receipts"><div><Radio size={16} aria-hidden="true" /><span><strong>Every two weeks</strong>Unrooted 5G phone captures</span></div><div><FileText size={16} aria-hidden="true" /><span><strong>Executive proof deck</strong>Citation audit + snapshots</span></div></div>
      <div className="wld-diagram-footer"><Check size={15} aria-hidden="true" /><span>Local Pack Demand Engine included</span></div>
    </div>
  );
}
