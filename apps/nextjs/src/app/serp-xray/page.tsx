import type { Metadata } from 'next';
import { ArrowUpRight, FileDown, Globe2, MapPin, ShieldCheck, Sparkles, ChartNoAxesCombined } from 'lucide-react';
import { SiteHeader, SiteFooter } from '@/components/marketing/SiteChrome';
import XrayForm from './XrayForm';
import { LAB, labOpen } from '@/lib/labOffer';
import styles from './xray.module.css';

// The enrollment offer must disappear automatically when the Lab closes.
export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Free SERP X-Ray & Poison Check Chrome Extension | Stakeout Search',
  description: 'Inspect Google’s search results in real time. Detect location mismatches, flag suspicious SERPs, track local and organic rankings, and export evidence for free.',
  alternates: { canonical: 'https://www.stakeoutsearch.com/serp-xray' },
};

const features = [
  { icon: ShieldCheck, title: 'Poison check', body: 'Flag suspicious search conditions and changes that could make a ranking observation unreliable.' },
  { icon: MapPin, title: 'Location verification', body: 'Compare your target market with the location Google actually displays, and surface mismatches.' },
  { icon: Sparkles, title: 'AI & local visibility', body: 'See whether an AI Overview or local pack is present, with rank and inclusion signals for your tracked domains.' },
  { icon: ChartNoAxesCombined, title: 'Rank history & reports', body: 'Save snapshots for tracked keywords, explore geo-grid observations and export CSV, JSON or client reports.' },
];

function ProductPreview() {
  return <figure className={styles.actualPreview}>
    <div className={styles.actualBrowser}>
      <div className={styles.actualBar}><span className={styles.windowDots}><i/><i/><i/></span><span>Google Search · SERP X-Ray</span><img src="/brand/serp-xray-icon.png" width="24" height="24" alt="" /></div>
      <img className={styles.actualSearch} src="/serp-xray/search.webp" alt="SERP X-Ray settings open beside a Google AI Overview for emergency plumber near me"/>
    </div>
    <img className={styles.actualHud} src="/serp-xray/hud.webp" alt="SERP X-Ray HUD showing the local pack, review comparison, target market mismatch, device integrity and network telemetry"/>
    <figcaption>Actual SERP X-Ray capture · Google Search on desktop Chrome</figcaption>
  </figure>;
}

export default function Page() {
  return <div className={styles.page}>
    <SiteHeader current="serp-xray"/>
    <main>
      <section className={styles.hero}>
        <div className={styles.heroContent}>
          <div className={styles.eyebrow}><img src="/brand/serp-xray-icon.png" width="25" height="25" alt="" /> FREE CHROME EXTENSION <span>V1.5.1</span></div>
          <h1>Don’t just track rankings.<br/><em>X-ray the search.</em></h1>
          <p className={styles.lead}>See what Google is actually showing you. Catch location mismatches, suspicious SERPs, AI Overviews and local ranking signals without leaving the search results.</p>
          <XrayForm />
          <div className={styles.compat}><Globe2 size={15}/> Desktop Chrome <span/> <FileDown size={15}/> 95 KB ZIP <span/> No credit card</div>
        </div>
        <ProductPreview />
      </section>
      {labOpen() && <section className={styles.labPromo} aria-label="Test Lab enrollment">
        <div className={styles.labPromoCopy}><span className={styles.labKicker}>TEST LAB · ENROLLMENT REOPENED</span><h2>Take your research beyond the extension.</h2><p>Prepay three months of any Stakeout Search plan and get the three-month mastermind, private Intelligence Vault, mobile testing and Office beta access included at no extra cost.</p><p className={styles.labDeadline}><strong>First mastermind: {LAB.firstMeetingLabel}.</strong> Enrollment closes {LAB.closesLabel}.</p></div>
        <a className={styles.labButton} href="/lab#options">Choose your 3-month plan <ArrowUpRight size={18}/></a>
      </section>}
      <section className={styles.details}>
        <div className={styles.sectionHead}><h2>Know what you’re looking at.</h2><p>Turn a Google search into a real diagnostic for your local SEO work.</p></div>
        <div className={styles.features}>{features.map(({icon: Icon,title,body}) => <article key={title}><Icon size={24} strokeWidth={1.7}/><h3>{title}</h3><p>{body}</p></article>)}</div>
      </section>
      <section className={styles.details}>
        <div className={styles.sectionHead}><h2>From a search to a client-ready report.</h2><p>Run desktop geo-grid checks and turn your saved observations into a shareable visibility report.</p></div>
        <div className={styles.examples}>
          <article><div className={styles.exampleMedia}><img src="/serp-xray/geo-grid.webp" alt="Actual 3 by 3 SERP X-Ray geo-grid with nine local pack observations and rank summary"/></div><div className={styles.exampleCopy}><h3>See visibility across a market</h3><p>Explore 3×3 and 5×5 grid observations, map-pack rank and organic results. Desktop observations are not real-device mobile receipts.</p></div></article>
          <article><div className={styles.exampleMedia}><img className={styles.reportShot} src="/serp-xray/report.webp" alt="First page of a sample SERP X-Ray client report, with a rank map and summary metrics"/></div><div className={styles.exampleCopy}><h3>Export the evidence</h3><p>Bring tracked keywords, grid visibility and SERP trust diagnostics together in a client-ready PDF.</p><a className={styles.sampleLink} href="/serp-xray/sample-report.pdf" target="_blank" rel="noopener noreferrer"><FileDown size={16}/> View sample PDF <ArrowUpRight size={14}/></a></div></article>
        </div>
      </section>
      <section className={styles.install} id="install">
        <div className={styles.sectionHead}><h2>Get started in a few minutes.</h2><p>Install the ZIP manually on desktop Chrome. This version is not a Chrome Web Store listing.</p></div>
        <ol><li><strong>Open your email</strong><p>Download the ZIP and extract it to a permanent folder.</p></li><li><strong>Load the extension</strong><p>Visit <code>chrome://extensions</code>, enable Developer mode and select Load unpacked.</p></li><li><strong>Start searching</strong><p>Select the folder containing manifest.json, pin SERP X-Ray, and reload Google.</p></li></ol>
        <a href="/pocket-test" className={styles.more}>Need to see what customers in another location see? Run a real-device Pocket Test <ArrowUpRight size={16}/></a>
      </section>
    </main>
    <SiteFooter note="SERP X-Ray is a desktop Chrome extension; it does not replace Stakeout Search’s real-device mobile scans."/>
  </div>;
}
