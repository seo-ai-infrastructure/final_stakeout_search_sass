import Link from 'next/link';
import { ArrowLeft, ArrowRight, Check, ChevronDown, Clock3, FileText, LockKeyhole, Square } from 'lucide-react';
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
    description: detail.service === 'consultation' ? 'One-to-one with Brock, with your recording and action checklist.' : 'The complete build, indexing pass, and white-label handoff.',
  };
  const packages = detail.packages
    ? detail.packages.flatMap((item) => {
      const option = service.options?.find((option) => option.key === item.key);
      return option ? [{ ...item, cents: option.cents, href: serviceOrderHref(detail.service, item.key), deliverables: option.deliverables }] : [];
    })
    : [{ key: detail.service, ...singlePackage, cents: service.cents, href: serviceOrderHref(detail.service), deliverables: service.deliverables ?? [] }];
  const first = packages[0];
  const enhanced = packages.find((item) => item.key === 'optimized');
  const scope = detail.service === 'consultation'
    ? ['60-minute one-to-one session with Brock Misner', 'Unedited HD recording and action checklist', CONSULT_BOOKING_URL ? 'Choose your time on the calendar after payment' : 'Submit preferred times for confirmation by email']
    : first?.deliverables ?? service.deliverables ?? [];
  const timing = detail.service === 'consultation' && CONSULT_BOOKING_URL ? 'Choose your time after payment' : service.sla;
  const related = SERVICE_DETAILS.filter((item) => item.slug !== detail.slug && isServiceAvailable(item.service));

  return (
    <div className={"wld" + (detail.service === 'aio_package' ? ' wld-ai-sprint' : '')}>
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
            <p className="wld-eyebrow">{packages.length > 1 ? 'Choose your scope' : 'Your service'}</p>
            {first && <p className="wld-price">{packages.length > 1 && <span>From</span>}<strong>{dollars(first.cents)}</strong></p>}
            <p className="wld-price-note">One payment. No automatic renewal.</p>
            <a href="#packages" className="wld-button">{packages.length > 1 ? 'Compare the options' : 'Review your order'}<ArrowRight size={17} aria-hidden="true" /></a>
            <div className="wld-next-step"><FileText size={16} aria-hidden="true" /><p>Confirm the client brief in your workspace before continuing to checkout.</p></div>
            <p className="wld-account-note"><LockKeyhole size={13} aria-hidden="true" />For your signed-in Stakeout account</p>
          </aside>
        </header>

        <nav className="wld-section-nav" aria-label="On this page">
          <a href="#scope">What’s included</a>{detail.service === 'aio_package' && detail.approach && <a href="#approach">Timing</a>}{detail.optimization && <a href="#listing-optimization">Listing optimization</a>}<a href="#requirements">Your brief</a>{detail.preview && <a href="#delivery-preview">Delivery preview</a>}<a href="#packages">Pricing</a><a href="#questions">Questions</a>
        </nav>

        <section id="scope" className="wld-section wld-scope" aria-labelledby="scope-title">
          <div>
            <p className="wld-eyebrow">The work</p>
            <h2 id="scope-title">A defined scope.<br />A clear handoff.</h2>
            <ul className="wld-scope-list">{scope.map((item, index) => <li key={item}><span className="wld-number" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span><p>{item}</p></li>)}</ul>
            {detail.optimization && enhanced && <p className="wld-addon-link"><a href="#listing-optimization">Explore the AI Search Listing Optimization add-on<ArrowRight size={15} aria-hidden="true" /></a></p>}
            {timing && <p className="wld-timing"><Clock3 size={16} aria-hidden="true" /><span>{timing}</span></p>}
          </div>
          <figure className="wld-art"><img src={detail.image} alt={detail.imageAlt} width={1280} height={720} /><figcaption>{detail.imageCaption}</figcaption></figure>
        </section>

        {detail.approach && <section id="approach" className="wld-section wld-approach-section" aria-labelledby="approach-title">
          <div className="wld-section-heading"><div><p className="wld-eyebrow">{detail.approach.eyebrow ?? 'The process'}</p><h2 id="approach-title">{detail.approach.title}</h2></div><p>{detail.approach.description}</p></div>
          <div className="wld-approach-list">{detail.approach.items.map((item, index) => <article key={item.title}><span className="wld-number" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span><h3>{item.title}</h3><p>{item.description}</p></article>)}</div>
          {(detail.approach.note || detail.approach.sources?.length) && <div className="wld-method-note">{detail.approach.note && <p>{detail.approach.note}</p>}{detail.approach.sources?.length ? <div>{detail.approach.sources.map((source) => <a key={source.href} href={source.href} target="_blank" rel="noopener noreferrer">{source.label} ↗</a>)}</div> : null}</div>}
        </section>}

        {detail.optimization && enhanced && first && <section id="listing-optimization" className="wld-section wld-optimization" aria-labelledby="optimization-title">
          <div className="wld-section-heading"><div><p className="wld-eyebrow">One-time add-on · {dollars(enhanced.cents - first.cents)}</p><h2 id="optimization-title">{detail.optimization.title}</h2></div><p>{detail.optimization.description}</p></div>
          <div className="wld-optimization-grid"><div><h3 className="wld-checklist-heading">Optimization delivery checklist</h3><p className="wld-checklist-note">An outline of the work covered. This is not a completed client audit.</p><ul className="wld-checklist">{detail.optimization.checklist.map((item) => <li key={item.title}><Square size={17} aria-hidden="true" /><div><h4>{item.title}</h4><p>{item.description}</p></div></li>)}</ul></div><aside className="wld-buyer-questions" aria-label="Illustrative buyer questions"><p className="wld-eyebrow">From discovery to comparison</p><h3>Make the business details useful at each step.</h3><p>These are illustrative buyer questions, not captured AI answers.</p><ol>{detail.optimization.questions.map((item) => <li key={item.stage}><span>{item.stage}</span><p>{item.question}</p></li>)}</ol><a href="https://developers.google.com/search/docs/appearance/ai-features" target="_blank" rel="noopener noreferrer">Google’s AI search guidance ↗</a></aside></div>
          <div className="wld-optimization-purchase"><p><strong>{dollars(enhanced.cents)} total</strong><span>30-day sprint + one-time listing optimization</span></p><Link className="wld-button" href={enhanced.href}>Choose the sprint + optimization<ArrowRight size={16} aria-hidden="true" /></Link></div>
        </section>}

        <section id="requirements" className="wld-section" aria-labelledby="requirements-title">
          <div className="wld-section-heading"><div><p className="wld-eyebrow">Before checkout</p><h2 id="requirements-title">Bring the right brief.</h2></div><p>{detail.requirementsIntro ?? (detail.service === 'consultation' ? 'Tell us what you want to work through. You can book without selecting a client.' : detail.service === 'aio_package' ? 'Select your client and share the business facts below. The build begins when the brief, access, and assets are complete.' : 'Start with a client from your connected listings or previous scans. Review the details before you submit.')}</p></div>
          <div className="wld-requirements">{detail.requirements.map((item, index) => <article key={item.title}><span className="wld-number" aria-hidden="true">{String(index + 1).padStart(2, '0')}</span><h3>{item.title}</h3><p>{item.description}</p></article>)}</div>
        </section>

        {detail.preview && <section id="delivery-preview" className="wld-section wld-preview-section" aria-labelledby="preview-title">
          <div><p className="wld-eyebrow">Delivery preview</p><h2 id="preview-title">{detail.preview.title}</h2><p className="wld-section-copy">{detail.preview.description}</p><span className="wld-preview-label">Example structure</span></div>
          <div className="wld-preview"><div className="wld-preview-header"><FileText size={18} aria-hidden="true" /><span>{detail.service === 'consultation' ? 'Your session' : 'Your agency / Client delivery'}</span><span className="wld-draft-label">FORMAT PREVIEW</span></div><ol>{detail.preview.rows.map((item) => <li key={item.title}><h3>{item.title}</h3><p>{item.description}</p></li>)}</ol></div>
        </section>}

        <section id="packages" className="wld-section wld-packages-section" aria-labelledby="packages-title">
          <div className="wld-section-heading"><div><p className="wld-eyebrow">Simple billing</p><h2 id="packages-title">{packages.length > 1 ? 'Choose the scope you need.' : 'One service. One payment.'}</h2></div><p>Review your brief in the services workspace. Payment is taken at checkout; fulfillment and delivery stay with your order.</p></div>
          <div className={'wld-package-grid' + (packages.length === 1 ? ' wld-single-package' : '')}>{packages.map((item) => <article className="wld-package" key={item.key}><div><p className="wld-package-term">{item.term}</p><h3>{item.title}</h3><p className="wld-package-description">{item.description}</p></div><p className="wld-package-price"><strong>{dollars(item.cents)}</strong><span>one payment</span></p><p className="wld-package-billing">No automatic renewal</p><Link className="wld-button" href={item.href}>Continue with this option<ArrowRight size={16} aria-hidden="true" /></Link></article>)}</div>
          <p className="wld-fulfillment"><Check size={15} aria-hidden="true" />Your team handles the client relationship. Track fulfillment and access the delivery in your Stakeout services workspace.</p>
        </section>

        <section id="questions" className="wld-section wld-faq-section" aria-labelledby="questions-title"><div><p className="wld-eyebrow">Good to know</p><h2 id="questions-title">Before you order.</h2><p className="wld-section-copy">Questions about your client’s scope? <a href="mailto:support@stakeoutsearch.com">Contact support.</a></p></div><div className="wld-faqs">{detail.faqs.map((item) => <details key={item.question}><summary>{item.question}<ChevronDown size={18} aria-hidden="true" /></summary><p>{item.answer}</p></details>)}</div></section>

        {related.length > 0 && <section className="wld-related" aria-labelledby="related-title"><div><p className="wld-eyebrow">Agency services</p><h2 id="related-title">Explore another service.</h2></div><div>{related.map((item) => <Link href={'/services/' + item.slug} key={item.slug}><span>{item.title}</span><ArrowRight size={16} aria-hidden="true" /></Link>)}</div></section>}
      </div>
    </div>
  );
}
