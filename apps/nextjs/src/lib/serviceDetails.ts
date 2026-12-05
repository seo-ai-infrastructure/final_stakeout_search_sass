import type { ServiceType } from './serviceCatalog';

export type ServiceDetailSlug = 'google-ads-ctr' | 'ai-search-visibility' | 'local-authority-citations' | 'consultation';
export type ServiceDetail = {
  slug: ServiceDetailSlug;
  service: ServiceType;
  category: string;
  title: string;
  lead: string;
  overview: string;
  image: string;
  imageAlt: string;
  imageCaption: string;
  highlights: string[];
  requirements: { title: string; description: string }[];
  packages?: { key: string; title: string; term: string; description: string }[];
  approach?: { title: string; description: string; items: { title: string; description: string }[] };
  optimization?: { title: string; description: string; checklist: { title: string; description: string }[]; questions: { stage: string; question: string }[] };
  preview?: { title: string; description: string; rows: { title: string; description: string }[] };
  faqs: { question: string; answer: string }[];
};

/** Product explanations only. The checkout catalog remains the source of every price. */
export const SERVICE_DETAILS: ServiceDetail[] = [
  {
    slug: 'google-ads-ctr', service: 'traffic_boost', category: 'Local advertising',
    title: 'CTR Visibility Booster',
    lead: 'A 30-day sprint to reach local buyers and measure what works.',
    overview: 'Focused Google Ads, local intent, and structured testing of the creatives and targets that earn engagement. Ad spend is included. Add AI Search Listing Optimization to improve the completeness and consistency of your client’s business information.',
    image: '/services/wl-ctr.webp',
    imageAlt: 'Illustration of a local targeting area beside a phone displaying a sponsored result.',
    imageCaption: 'Service illustration. This is not a client campaign or a results report.',
    highlights: ['30-day sprint', 'Ad spend included', 'One payment'],
    packages: [
      { key: 'starter', title: 'CTR Visibility Booster', term: '30-day sprint', description: 'The managed Google Ads CTR sprint, including ad spend, testing, and reporting.' },
      { key: 'optimized', title: 'Booster + listing optimization', term: '30 days + one-time optimization', description: 'The sprint plus AI Search Listing Optimization for your Google Business Profile and key business listings.' },
    ],
    approach: {
      title: 'How the sprint is managed.',
      description: 'Five areas of campaign work, organized around your client’s services, local market, and observed performance.',
      items: [
        { title: 'Focus the local intent', description: 'Use a tight local radius or ZIP targeting, with exact- and phrase-match searches aligned to core services and service areas.' },
        { title: 'Structure the campaign', description: 'Organize campaigns and ad groups around the intent being tested. Use negative keywords to narrow irrelevant searches.' },
        { title: 'Balance discovery and allocation', description: 'Use Thompson Sampling, a Bayesian testing approach, to balance exploring new creatives, angles, and search targets with allocating more toward choices supported by observed engagement and conversion data.' },
        { title: 'Refine delivery and measurement', description: 'Review placement and location exclusions, ad schedules, and tracking alignment as part of campaign management.' },
        { title: 'Report the next decision', description: 'Report impressions, clicks, CPC, cost per action, the strongest observed angles, and next steps, alongside the before-and-after phone evidence.' },
      ],
    },
    optimization: {
      title: 'AI Search Listing Optimization',
      description: 'A one-time add-on that makes the business facts clearer and more consistent across the Google Business Profile and key directory and review profiles.',
      checklist: [
        { title: 'Services and descriptions', description: 'Organize core services and relevant subservices with clear descriptions of what the business actually provides.' },
        { title: 'Products and offers', description: 'Clarify the products or offers presented on the profile, including their terms.' },
        { title: 'Business description', description: 'Use concrete information about hours, service areas, dispatch, and specialties where it applies to the business.' },
        { title: 'Cover and work photos', description: 'Audit the cover and photo presentation using authentic business and work photos.' },
        { title: 'Business-detail consistency', description: 'Review and improve service, hours, phone, and other business details across the profile and key directory and review profiles.' },
      ],
      questions: [
        { stage: 'Turn 1 · Broad search', question: '“Plumber near me”' },
        { stage: 'Turn 2 · Specific need', question: '“Who can replace a water heater today in my area?”' },
        { stage: 'Turn 3 · Compare options', question: '“Which option fits the job, availability, and budget?”' },
      ],
    },
    requirements: [
      { title: 'Choose your client', description: 'Select a business from your connected Google listings or previous Stakeout scans.' },
      { title: 'Set the target market', description: 'Provide the ZIP codes to target and the buyer keywords people search. The latest client scan can prefill these.' },
      { title: 'Choose the destination', description: 'Provide the client’s Google Maps listing link or the local landing page where the ads should send people.' },
    ],
    preview: {
      title: 'A report built for the next decision.',
      description: 'Sample delivery outline. These are the report sections and fields; no client performance figures or completed results are shown.',
      rows: [
        { title: 'Campaign scope', description: 'The services, locations, search intent, and campaign period covered.' },
        { title: 'Traffic and cost', description: 'Impressions, clicks, and cost per click, alongside campaign spend.' },
        { title: 'Tracked actions', description: 'The actions recorded through aligned tracking and the resulting cost per action.' },
        { title: 'Top-performing angles', description: 'The creatives, angles, and targets supported by the observed campaign data.' },
        { title: 'Phone evidence and next steps', description: 'Before-and-after real-phone captures, observed visibility, and the recommended next campaign decisions.' },
      ],
    },
    faqs: [
      { question: 'Is ad spend included?', answer: 'Yes. Ad spend is included in both sprint options shown here.' },
      { question: 'What does the listing optimization add?', answer: 'It adds the one-time optimization checklist shown on this page: services, products and offers, business description, authentic photos, and business-detail consistency. Review-profile work concerns business information, not editing customer reviews.' },
      { question: 'Will this renew automatically?', answer: 'No. You pay once for the 30-day sprint. There is no automatic renewal.' },
      { question: 'What do the ads and phone scans measure?', answer: 'The campaign report measures paid impressions, clicks, costs, and tracked actions. Before-and-after phone scans document observed search visibility. Paid clicks alone do not establish that an organic ranking change was caused by the campaign.' },
    ],
  },
  {
    slug: 'ai-search-visibility', service: 'aio_package', category: 'AI search',
    title: 'AI Search Visibility',
    lead: 'Build around the questions your buyers ask next.',
    overview: 'Content and schema work, external citation sources, and real-phone AI Overview captures. Bring your client’s buyer questions; the work is organized around the initial answer and its follow-up comparisons.',
    image: '/services/wl-ai.webp',
    imageAlt: 'Illustration of local business information appearing across AI search surfaces.',
    imageCaption: 'Service illustration. AI responses and results shown in artwork are not client evidence.',
    highlights: ['Content + schema', 'External source work', 'Before-and-after captures'],
    packages: [
      { key: 'monthly', title: 'One-month service', term: 'One month', description: 'One month of the AI Search Visibility scope listed below. Paid once.' },
      { key: 'sprint', title: '30-day setup sprint', term: '30-day project', description: 'A one-time 30-day setup project for AI Search Visibility.' },
    ],
    requirements: [
      { title: 'A client business', description: 'Select the client from your connected listings or previous scans, then confirm the business name.' },
      { title: 'Buyer keywords and prompts', description: 'Provide at least one priority buyer question. The brief accepts up to 25 keywords or prompts.' },
      { title: 'Website and context', description: 'Add the website and any useful fulfillment notes, such as the services or buyer questions you want the work to focus on.' },
    ],
    preview: {
      title: 'What the delivery brings together',
      description: 'An example structure for understanding the work and its supporting captures. This is a format preview, not a completed client report.',
      rows: [
        { title: 'Buyer questions', description: 'The initial search and the follow-up comparisons included in the brief.' },
        { title: 'Content and schema', description: 'The relevant content architecture and JSON-LD schema work.' },
        { title: 'External sources', description: 'The city and niche source work included in fulfillment.' },
        { title: 'Phone evidence', description: 'Before-and-after AI Overview captures for reviewing what appeared.' },
      ],
    },
    faqs: [
      { question: 'What work is included?', answer: 'The scope brings together content and schema work, external citation source fulfillment, and before-and-after AI Overview scans. The full list is shown above, and your client brief sets the context for the work.' },
      { question: 'What does “Turn 1–3” mean?', answer: 'The first buyer question and the follow-up questions or comparisons that come after it. Your priority prompts define the context for the work.' },
      { question: 'Does the one-month option renew?', answer: 'No. Both options are one-time purchases. You place another order if you want additional work.' },
      { question: 'Where do I receive the delivery?', answer: 'Your order stays in the services workspace. The team updates its fulfillment status and adds the white-label proof report there when it is ready.' },
    ],
  },
  {
    slug: 'local-authority-citations', service: 'citation_sync', category: 'Local citations',
    title: 'Local Authority Citations',
    lead: 'A consistent business footprint. A usable handoff.',
    overview: 'An existing-listing audit followed by 100 manual directory submissions for your client’s niche and local market. The build includes an indexing pass, an unbranded delivery report, and account logins.',
    image: '/services/wl-citations.webp',
    imageAlt: 'Illustration of a business connected to local, niche, and industry directory listings.',
    imageCaption: 'Service illustration. The directories and connections shown are illustrative.',
    highlights: ['100 manual submissions', 'Existing listings checked', 'Report + account logins'],
    requirements: [
      { title: 'Business identity', description: 'Provide the business name, address, and phone number. Include old names, addresses, or phone numbers that the audit should look for.' },
      { title: 'Listing details', description: 'Add the website, primary category, hours, and a business description. Connected Google listing details can prefill the brief.' },
      { title: 'Logo and photos', description: 'Supply the logo link and up to ten public HTTPS photo links. Existing Google listing photos can be selected in the brief.' },
    ],
    preview: {
      title: 'A handoff your agency can use',
      description: 'An example of the information organized in the delivery. The entries below describe the structure; they are not live listings or a finished submission report.',
      rows: [
        { title: 'Audit notes', description: 'Existing listings and business-detail variations reviewed before the build.' },
        { title: 'Directory records', description: 'Directory names, listing links, and submission information for the build.' },
        { title: 'Indexing pass', description: 'The indexing work included with the new submissions.' },
        { title: 'Account handoff', description: 'An unbranded credential sheet and the account logins for your client.' },
      ],
    },
    faqs: [
      { question: 'Are existing listings checked first?', answer: 'Yes. The pre-build audit checks existing listings and the identity variations you provide before new directory submissions are made.' },
      { question: 'What happens to the account logins?', answer: 'Full account logins are included in the unbranded white-label handoff so your client can access the listings.' },
      { question: 'Does this include an indexing pass?', answer: 'Yes. An indexing pass is part of the build. It is a submission and indexing service; search engines decide what they index.' },
      { question: 'Is this an ongoing subscription?', answer: 'No. It is one payment for the citation build. The delivery report appears in your services workspace when it is ready.' },
    ],
  },
  {
    slug: 'consultation', service: 'consultation', category: 'Strategy with Brock',
    title: 'One focused hour with Brock.',
    lead: 'Your market. Your questions. A practical next step.',
    overview: 'A 60-minute private session with Brock Misner to work through a client account or your agency’s offer. Bring the search evidence, the questions, and the decisions you need to make.',
    image: '/services/wl-consult.webp',
    imageAlt: 'Promotional artwork for a 60-minute private strategy session with Brock Misner.',
    imageCaption: 'Consultation artwork. An HD session recording and action checklist are included.',
    highlights: ['60 minutes, one-to-one', 'HD recording', 'Action checklist'],
    requirements: [
      { title: 'The problem to work through', description: 'Tell Brock about the account or agency question. Add useful context in the optional notes before checkout.' },
      { title: 'Your evidence', description: 'Have the relevant scan and client information ready for the conversation.' },
      { title: 'Your preferred focus', description: 'A selected client is optional. You can book the consultation around your agency’s own offer or strategy.' },
    ],
    preview: {
      title: 'An example session flow',
      description: 'An illustrative agenda. The session focuses on the questions you bring, and your recording and action checklist preserve the discussion.',
      rows: [
        { title: 'Review the evidence', description: 'Work through what the phone captures and client context show.' },
        { title: 'Choose the priorities', description: 'Discuss what to address first and why it matters for the account.' },
        { title: 'Shape the next step', description: 'Work through the client explanation, proposed work, or agency offer.' },
      ],
    },
    faqs: [
      { question: 'Do I need a client selected?', answer: 'No. You can book a consultation without selecting a client. Use the brief to describe your agency or the account you want to discuss.' },
      { question: 'What comes with the session?', answer: 'The 60-minute one-to-one session includes an unedited HD recording and an action checklist.' },
      { question: 'When do I choose a time?', answer: 'Booking instructions are provided after payment. When the booking calendar is available, the paid order links directly to it.' },
      { question: 'Is there a recurring charge?', answer: 'No. This is a one-time payment for one consultation.' },
    ],
  },
];

export const serviceDetailBySlug = (slug: string) => SERVICE_DETAILS.find((detail) => detail.slug === slug) ?? null;

/** Returns to the account workspace with the chosen service and option selected. */
export function serviceOrderHref(service: ServiceType, option?: string) {
  const query = new URLSearchParams({ service });
  if (option) query.set('option', option);
  return '/services?' + query.toString() + '#services';
}
