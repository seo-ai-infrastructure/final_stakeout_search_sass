import type { Metadata } from 'next';
import '@/components/marketing/fonts';
import '@fontsource/instrument-serif/latin-400.css';
import '@fontsource/instrument-serif/latin-400-italic.css';
import StakeoutOfficePage from '@/components/marketing/StakeoutOfficePage';
import { OFFICE_PLAN, officeYearCents } from '@stakeout/core/officePlan';
import { usd } from '@/lib/pricing';

export const metadata: Metadata = {
  title: 'Stakeout Office | Proprietary AI Search Infrastructure',
  description: `Stop shipping blind AI rewrites on rented scrapers. Real 5G Android device captures, pre-deploy ColBERT + reranker kill-gates, contextual Dual-UCB / LinUCB selection, and 14-day isolated DiD attribution. ${usd(OFFICE_PLAN.monthlyCents)}/month (${usd(officeYearCents())}/year) or included free with Agency Max.`,
};

const FAQ_SCHEMA = {
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  mainEntity: [
    {
      '@type': 'Question',
      name: 'What runs for 0 extra phone sessions and 0 metered platform tokens?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'Deterministic briefs (up to 20 briefs/day), GBP audits, and client reports charge 0 extra phone sessions and 0 metered platform tokens. The system evaluates structured state, rules, and pre-captured telemetry without burning extra phone sessions or metered token credits.',
      },
    },
    {
      '@type': 'Question',
      name: 'When do BYOK keys or plan allowances apply?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'Whenever a step calls an LLM for generative drafting—such as AI-written copy variations or review reply drafts routed into the Needs You approval queue—it uses your configured BYOK model key or plan allowance. Deterministic scoring and kill-gates (BGE-M3 late-interaction MaxSim and BGE reranking) handle pre-deploy checks without turning every candidate edit into an unvetted LLM rewrite.',
      },
    },
    {
      '@type': 'Question',
      name: 'Why lock a URL or listing to one isolated arm for 14 days?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'Changing five levers at once makes it impossible to tell what lifted rankings or what broke them. Locking a target URL or listing to one isolated arm for 14 days measures causal Difference-in-Differences (DiD) performance on real 5G Android devices against neighborhood rivals, filtering out broad SERP shifts and algorithm noise.',
      },
    },
    {
      '@type': 'Question',
      name: 'How does the system protect live rankings during a test?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'Every edit first clears the Fast Loop hard vetoes—blocking any candidate with a reranker drop greater than 0.04, EEAT-R regression greater than 0.08, fidelity below 0.85, or altered NAP/structured schema. During the 14-day window, an organic ranking drop greater than 2 spots triggers a hard penalty and veto so risky changes do not silently cost calls.',
      },
    },
    {
      '@type': 'Question',
      name: 'Does pooling by vertical × search intent leak client data?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'No. Contextual Dual-UCB / LinUCB pools anonymized outcome priors by vertical × search intent so new clients benefit from stronger starting priors, while keeping private client data isolated.',
      },
    },
    {
      '@type': 'Question',
      name: 'Should I start with the $97/mo Stakeout Office plan or Agency Max ($497/mo)?',
      acceptedAnswer: {
        '@type': 'Answer',
        text: 'Choose Stakeout Office ($97/mo standalone or add-on, or $970/yr) if you want all seven specialist desks live immediately, approval-gated GBP assets, and up to 20 deterministic briefs/day without committing to high-volume phone session quotas. Choose Agency Max ($497/mo) if you manage multi-client portfolios at scale and want Stakeout Office included free alongside unlimited clients and seats, 6,500 real-phone sessions/month (with 2-month rollover), 40 Revenue Reports/month, white-label custom domains, priority 5G queue access, live embeds, and webhooks.',
      },
    },
  ],
};

export default function Page() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(FAQ_SCHEMA) }}
      />
      <StakeoutOfficePage />
    </>
  );
}
