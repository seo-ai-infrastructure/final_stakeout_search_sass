import type { ServiceType } from './serviceCatalog';

export type ServiceDetailSlug = 'local-pack-demand-engine' | 'full-stack-ai-visibility' | 'local-authority-citations' | 'apple-maps-listing' | 'consultation';
export type ArchivedServiceDetailSlug = 'google-ads-ctr' | 'multi-platform-ai-recommendation-sprint';
export type ServiceDetail = {
  slug: ServiceDetailSlug | ArchivedServiceDetailSlug;
  service: ServiceType;
  category: string;
  title: string;
  lead: string;
  overview: string;
  image?: string;
  imageAlt?: string;
  imageCaption: string;
  illustration?: 'local_pack' | 'full_stack';
  highlights: string[];
  requirementsIntro?: string;
  requirements: { title: string; description: string }[];
  singlePackage?: { title: string; term: string; description: string };
  packages?: { key: string; title: string; term: string; description: string }[];
  approach?: { eyebrow?: string; title: string; description: string; items: { title: string; description: string }[]; note?: string; sources?: { label: string; href: string }[] };
  optimization?: { title: string; description: string; checklist: { title: string; description: string }[]; questions: { stage: string; question: string }[] };
  preview?: { title: string; description: string; rows: { title: string; description: string }[] };
  faqs: { question: string; answer: string }[];
};

/** Previous product explanations are retained for reference, never used to rewrite a purchased order. */
export const ARCHIVED_SERVICE_DETAILS: ServiceDetail[] = [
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
      eyebrow: 'Campaign method',
      title: 'How the sprint is managed.',
      description: 'Five areas of campaign work, organized around your client’s services, local market, and observed performance.',
      items: [
        { title: 'Focus the local intent', description: 'Use a tight local radius or ZIP targeting, with exact- and phrase-match searches aligned to core services and service areas.' },
        { title: 'Structure the campaign', description: 'Organize campaigns and ad groups around the intent being tested. Use negative keywords to narrow irrelevant searches.' },
        { title: 'Balance discovery and allocation', description: 'Use Thompson Sampling, a Bayesian testing approach, to balance exploring new creatives, angles, and search targets with allocating more toward choices supported by observed engagement and conversion data.' },
        { title: 'Refine delivery and measurement', description: 'Review placement and location exclusions, ad schedules, and tracking alignment as part of campaign management.' },
        { title: 'Report the next decision', description: 'Report impressions, clicks, CPC, cost per action, the strongest observed angles, and next steps, alongside the before-and-after phone evidence.' },
      ],
      note: 'The allocation method guides our managed campaign testing. Google’s auction determines ad selection and placement.',
      sources: [
        { label: 'About Thompson Sampling', href: 'https://web.stanford.edu/~bvr/pubs/TS_Tutorial.pdf' },
        { label: 'How Google’s ad auction works', href: 'https://support.google.com/google-ads/answer/1722122' },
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
    slug: 'multi-platform-ai-recommendation-sprint', service: 'aio_package', category: 'Multi-platform AI',
    title: 'Multi-Platform AI Recommendation Sprint',
    lead: 'Give buyers a clearer reason to choose you, from the first question to the follow-up.',
    overview: 'A focused sprint for a single-location business. Audit how Google and ChatGPT present your business, build one AI Discovery & Comparison Hub, and align your website and Google Business Profile around the facts buyers use to choose. A follow-up audit 30 days after deployment is included.',
    image: '/services/wl-ai-recommendation.webp',
    imageAlt: 'Illustration of a business being discovered and compared across Google AI and ChatGPT.',
    imageCaption: 'Service illustration. The artwork is not a captured AI answer or a client results report.',
    highlights: ['Google AI + ChatGPT', '1 discovery & comparison hub', '30-day re-test included'],
    packages: [
      { key: 'core', title: 'Core Entity & Discovery Sprint', term: 'One-time sprint', description: 'One single-location engagement: a baseline audit, one hub, consistent business facts, listing optimization, and the 30-day post-deploy re-test.' },
    ],
    approach: {
      eyebrow: 'Your sprint',
      title: 'A clear build. A scheduled follow-up.',
      description: 'The build runs for 7–10 business days once the brief, required access, and assets are complete. The follow-up audit takes place 30 days after deployment.',
      items: [
        { title: 'Start with live evidence', description: 'Capture the initial buyer question and two follow-ups across Google AI Overviews / AI Mode and ChatGPT. Document where your business and competitors appear at each turn.' },
        { title: 'Build the comparison hub', description: 'Create one page around the buyer’s decision criteria, service fit, fees, timelines, and other verified facts that help them compare their options.' },
        { title: 'Align the business facts', description: 'Standardize the confirmed business information across the website and primary listing. Optimize GBP Services, descriptions, Products / Offers, and the authentic cover and work-photo gallery.' },
        { title: 'Verify, hand off, and re-test', description: 'Review the published work and crawl / index status, then hand over the updated business-fact map and delivery record. Repeat the three-turn Google and ChatGPT audit 30 days after deployment with a plain-English readout.' },
      ],
      note: 'The 30-day follow-up is part of your one-time purchase.',
    },
    requirements: [
      { title: 'Business identity and access', description: 'Bring the exact business name, address, primary and dispatch phones, hours, priority cities / ZIPs, website and money pages, highest-priority services, and buyer questions. Include GBP and directory links so the team can coordinate the access needed for the work.' },
      { title: 'Facts that help buyers choose', description: 'Confirm pricing and fee rules, realistic response times and capacity, current offers, your three strongest differentiators, and the jobs or locations you do not serve. These details keep the hub and profile accurate.' },
      { title: 'Photos and existing proof', description: 'Share a folder with one high-resolution cover photo, five to ten authentic work, team, or office photos, and any existing case studies, press mentions, or standout customer reviews.' },
    ],
    preview: {
      title: 'See what your agency receives.',
      description: 'A sample delivery structure for this sprint. These are the handoff sections and fields, not a completed client audit or performance claim.',
      rows: [
        { title: 'Baseline 3-Turn Audit', description: 'The dated prompt sequence, Google and ChatGPT captures, and observed business and competitor appearances across all three turns.' },
        { title: 'AI Discovery & Comparison Hub', description: 'The published page, buyer comparison criteria, and the verified service and business facts used in the content.' },
        { title: 'Zero-Drift Entity Lock', description: 'A before-and-after consistency map for the business name, contact details, service areas, fee rules, and core differentiators across the website and primary listing.' },
        { title: 'GBP & Core Profile Alignment', description: 'A change log for Services and descriptions, Products / Offers, Business Description, and the cover and work-photo gallery.' },
        { title: '30-Day Post-Deploy Parity Check', description: 'The follow-up three-turn captures on Google and ChatGPT, a comparison with the baseline, and a plain-English explanation of what changed.' },
      ],
    },
    faqs: [
      { question: 'Which platforms are included?', answer: 'The baseline and 30-day follow-up cover Google AI Overviews / AI Mode and ChatGPT. The sprint is built around one single-location business and one AI Discovery & Comparison Hub.' },
      { question: 'Is the listing optimization included?', answer: 'Yes. GBP Services and descriptions, Business Description, Products / Offers, and the cover and authentic work-photo gallery are included in this sprint. You do not need the separate CTR listing add-on for this work.' },
      { question: 'When does the sprint start, and when is the follow-up?', answer: 'The 7–10-business-day build starts once the client brief, required access, and assets are complete. The included three-turn follow-up runs 30 days after deployment.' },
      { question: 'What does “Turn 1–3” mean?', answer: 'The first buyer question, followed by two questions that narrow the need or compare options. The audit records how the business appears through that sequence on each included platform.' },
      { question: 'Does the sprint guarantee an AI recommendation?', answer: 'The deliverable is the defined audit, hub, business-fact alignment, profile optimization, and follow-up measurement. Recommendations, rankings, and indexing are determined by the platforms and are not guaranteed.' },
      { question: 'Is there a subscription or another charge for the re-test?', answer: 'No. The price shown is one payment for the complete sprint, including the 30-day post-deploy re-test. There is no automatic renewal.' },
      { question: 'Where do I receive the delivery?', answer: 'Your order stays in the services workspace. The team updates its fulfillment status and adds the white-label delivery there when it is ready.' },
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
    slug: 'apple-maps-listing', service: 'apple_maps', category: 'Apple Maps',
    title: 'Apple Maps Listing Setup',
    lead: 'Put your client on the map. Bring back a live listing.',
    overview: 'A focused listing service for one business location. We check its existing Apple Maps presence, prepare the business details, and follow the listing through publication. Your agency receives the live Apple Maps link and a white-label delivery report.',
    image: '/services/wl-apple-maps-v2.webp',
    imageAlt: 'Apple Maps Listing Setup: a smartphone map illustration and $97 one-time price per business location.',
    imageCaption: 'Illustrative service artwork. The phone, map, and business card are examples, not a live client listing.',
    highlights: ['1 business location', 'Live Apple Maps link', 'White-label handoff'],
    singlePackage: {
      title: 'Apple Maps Listing Setup',
      term: 'One business location · One-time setup',
      description: 'An existing-listing check, business-detail preparation, publication follow-through, and a white-label report with the live Apple Maps link.',
    },
    approach: {
      eyebrow: 'From brief to delivery',
      title: 'A clear path to a published listing.',
      description: 'Your agency supplies the business facts. We handle the listing work and keep its progress with your order.',
      items: [
        { title: 'Check the existing presence', description: 'Review Apple Maps for an existing listing before creating a new record. If the business already appears, we identify the appropriate listing and any business-detail corrections needed.' },
        { title: 'Prepare and submit the business', description: 'Organize the business name, address, phone, primary category, website, and hours around the details you confirm in the brief.' },
        { title: 'Follow publication and deliver', description: 'Track the listing through publication, check its public Apple Maps page, and add the live link and confirmed business details to your white-label handoff.' },
      ],
      note: 'Timing is confirmed after intake. Apple’s publication timing varies; a pending submission remains in progress.',
    },
    requirementsIntro: 'Enter a new business directly, or prefill the brief from a client already in your workspace. A connected Google listing or previous Stakeout scan is optional.',
    requirements: [
      { title: 'Business identity', description: 'Provide the exact business name, full business address, phone number, and primary category for the location being ordered.' },
      { title: 'Customer-facing details', description: 'Add the website and opening hours when available. Review the details before checkout so the published listing reflects the business accurately.' },
      { title: 'Existing Apple Maps presence', description: 'If you have an existing Apple Maps link, include it with any corrections or useful notes. A business with no existing listing can start with the same brief.' },
    ],
    preview: {
      title: 'A live link your agency can hand over.',
      description: 'An example of the delivery report structure. These fields show what is recorded; they are not a completed order or a real client result.',
      rows: [
        { title: 'Business and location', description: 'The business name and location covered, with the existing-listing check and any relevant correction notes.' },
        { title: 'Published business details', description: 'The name, address, phone, category, website, and opening hours confirmed for the listing.' },
        { title: 'Live Apple Maps URL', description: 'The public listing link and the date it was checked, so your team and client can open the published place card.' },
        { title: 'White-label handoff', description: 'A client-ready record of the work and delivery, available with the order in your services workspace.' },
      ],
    },
    faqs: [
      { question: 'What does the one-time price cover?', answer: 'One business location: an existing-listing check, business-detail preparation, submission and publication follow-through, and a white-label handoff with the live Apple Maps link. There is no automatic renewal.' },
      { question: 'Can I order for a brand-new business?', answer: 'Yes. Enter the business details directly in the order brief. You do not need a connected Google Business Profile or a previous Stakeout scan.' },
      { question: 'What if the business is already on Apple Maps?', answer: 'Include the existing listing link in your brief. We check the business’s current presence before creating a new record and review the corrections needed for the appropriate listing.' },
      { question: 'How long does publication take?', answer: 'Timing is confirmed after we review the completed brief. Publication timing varies with Apple, and progress stays visible with your order. We do not promise a fixed publication date.' },
      { question: 'What counts as delivered?', answer: 'The handoff includes the publicly live Apple Maps URL and a white-label record of the business details checked. A submission that is still pending remains in progress. If publication cannot proceed, the team will explain the issue and next steps on your order.' },
      { question: 'Are Bing, Yelp, or Google listings included?', answer: 'The scope of this order is Apple Maps for one business location. Bing, Yelp, Google listings, and ongoing listing management are not included.' },
      { question: 'Does this guarantee a ranking position?', answer: 'The service covers the listing work and live-link handoff. Apple determines publication and ranking; a specific ranking position is not part of the offer.' },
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

/** Current explanations only. Prices and the purchased scope come from the checkout catalog. */
export const SERVICE_DETAILS: ServiceDetail[] = [
  {
    slug: 'local-pack-demand-engine', service: 'traffic_boost', category: 'Tier 1 · Local Pack',
    title: 'Local Pack Demand Engine',
    lead: 'Local demand execution. Real-device evidence your agency can use.',
    overview: 'A month of managed local-demand traffic for one client location, focused on its services, proximity, and grid coverage. Your agency receives a monthly real-device grid and telemetry summary to explain the work and the visibility observed.',
    illustration: 'local_pack',
    imageCaption: 'Illustrative workflow. Grid points and receipt fields explain the delivery format; they are not a client scan or performance result.',
    highlights: ['One client location', 'Managed local demand', 'Monthly grid + telemetry'],
    packages: [
      { key: 'local_pack', title: 'Local Pack Demand Engine', term: 'One location · One month', description: 'Managed local-demand traffic, proximity and grid coverage work, and a monthly real-device grid with a telemetry summary.' },
    ],
    approach: {
      eyebrow: 'Monthly execution',
      title: 'A clear market. A visible record of the work.',
      description: 'The work follows your client’s location, priority services, and target market. The monthly handoff connects delivery activity with what was observed on real devices.',
      items: [
        { title: 'Confirm the location and demand', description: 'Review the business, target ZIP codes, priority buyer searches, and destination with your agency before execution.' },
        { title: 'Manage local-demand traffic', description: 'Run the local-demand campaign around the agreed services and market, with media included in the package.' },
        { title: 'Review proximity and grid coverage', description: 'Use real-device grid observations to document the client’s search visibility across the target area.' },
        { title: 'Deliver the monthly receipts', description: 'Provide the real-device grid and telemetry summary for your agency’s client reporting and next-step decisions.' },
      ],
      note: 'The receipts document execution and observed visibility. Rankings and customer outcomes are not guaranteed.',
    },
    requirementsIntro: 'Choose one client location and confirm the market and campaign brief. The team coordinates any remaining access and launch details with your agency.',
    requirements: [
      { title: 'Client and location', description: 'Select a business from your connected listings or previous Stakeout scans, and confirm the location covered by this order.' },
      { title: 'Local market and searches', description: 'Provide the target ZIP codes and priority service keywords. Review any values prefilled from a previous scan.' },
      { title: 'Campaign destination', description: 'Provide the client’s Google Maps listing or local landing page, plus any access or approval details the team needs to coordinate.' },
    ],
    preview: {
      title: 'A monthly handoff built for your client conversation.',
      description: 'Example report structure. The sections below show what the handoff covers; no client results or sample performance numbers are presented.',
      rows: [
        { title: 'Location and campaign scope', description: 'The business location, target market, priority searches, destination, and service period.' },
        { title: 'Real-device grid', description: 'The captured grid and observed local search visibility, with the query and location context needed to interpret it.' },
        { title: 'Telemetry summary', description: 'A monthly record of the delivered local-demand activity and the available supporting receipts.' },
        { title: 'Readout and next steps', description: 'A clear explanation of the observations and the priorities your agency can discuss with its client.' },
      ],
    },
    faqs: [
      { question: 'What does one location cover?', answer: 'One client business location and the target market agreed in its brief. Additional client locations need their own package.' },
      { question: 'Is media included?', answer: 'Yes. The managed local-demand package includes media. Review the location, target searches, and campaign destination in the order brief.' },
      { question: 'Can I buy only one month?', answer: 'Yes. Choose the one-month purchase for one payment with no automatic renewal. The optional auto-renew choice provides the same scope each month at the recurring price shown below.' },
      { question: 'How does cancellation work with auto-renew?', answer: 'You can cancel renewal at any time. Cancellation takes effect at the end of the current paid billing period.' },
      { question: 'What can the receipts demonstrate?', answer: 'They show the delivered activity and the search visibility observed on real devices. They do not guarantee a ranking position or establish that a change in organic rankings was caused by the traffic.' },
      { question: 'Does this include the full AI visibility work?', answer: 'Full-Stack AI & Multi-Turn Visibility includes this package and adds the AI platform, multi-turn, and executive reporting work. Contact support to coordinate an upgrade for an existing order.' },
    ],
  },
  {
    slug: 'full-stack-ai-visibility', service: 'aio_package', category: 'Tier 2 · Full-Stack AI',
    title: 'Full-Stack AI & Multi-Turn Visibility',
    lead: 'Connect local demand with the answers your client’s buyers see next.',
    overview: 'Everything in Local Pack Demand Engine, plus Google AI Overview entity, content, and source work; multi-turn visibility across Google, ChatGPT, Claude, Perplexity, and Gemini; and an executive proof deck your agency can present as its own.',
    illustration: 'full_stack',
    imageCaption: 'Illustrative coverage and reporting workflow. Platform names and turn stages show the scope; they are not captured answers, recommendations, or client results.',
    highlights: ['Local Pack Demand Engine included', 'Five platforms · Turns 1–3', 'Device captures every two weeks'],
    packages: [
      { key: 'full_stack', title: 'Full-Stack AI & Multi-Turn Visibility', term: 'One location · One month', description: 'The complete local-demand package plus AI entity, content, and source work, multi-turn captures, citation snapshots, and an unbranded executive proof deck.' },
    ],
    approach: {
      eyebrow: 'One connected scope',
      title: 'From local discovery to the follow-up questions.',
      description: 'Local-demand execution and AI visibility work run within the same monthly package. The reporting shows the questions, sources, and device observations behind the readout.',
      items: [
        { title: 'Include the complete local-demand tier', description: 'Carry out the Local Pack Demand Engine scope for the same client location, including the monthly real-device grid and telemetry summary.' },
        { title: 'Work on the business facts and sources', description: 'Review and improve the entity information, relevant content, and source consistency that support the client’s Google AI Overview visibility.' },
        { title: 'Follow the buyer through three turns', description: 'Capture an initial buyer question and two follow-ups across Google, ChatGPT, Claude, Perplexity, and Gemini. Record how the business and cited sources appear as the question becomes more specific.' },
        { title: 'Return device evidence and an executive readout', description: 'Provide unrooted 5G real-phone captures every two weeks, citation audit snapshots, and an unbranded executive proof deck for your agency’s reporting.' },
      ],
      note: 'The scope covers execution, observation, and reporting. A recommendation, citation, or ranking on any platform is not guaranteed.',
    },
    requirementsIntro: 'Use one client location for the local-demand and AI work. Share the campaign target, confirmed business facts, buyer questions, and access coordination in the same brief.',
    requirements: [
      { title: 'Location, services, and campaign target', description: 'Confirm the business location, priority ZIP codes or cities, high-value services, buyer searches, and the campaign destination for the included local-demand work.' },
      { title: 'Business facts and access', description: 'Provide the website and profile links, hours, service areas, fee rules, availability, differentiators, and exclusions. Identify who can grant access or approve changes; do not submit passwords.' },
      { title: 'Buyer questions and supporting proof', description: 'Share the questions customers ask before choosing, along with relevant photos, case studies, reviews, and other authentic business evidence the team can use.' },
    ],
    preview: {
      title: 'Evidence your agency can bring to the decision-maker.',
      description: 'Example executive proof-deck structure. These are delivery sections, not a completed client audit or a promise of placement.',
      rows: [
        { title: 'Local-demand grid and telemetry', description: 'The monthly grid, local campaign scope, and telemetry summary included in Tier 1.' },
        { title: 'Turn 1–3 visibility captures', description: 'The initial buyer question and two follow-ups across the five included platforms, with the observed answers and sources.' },
        { title: 'Every-two-week device receipts', description: 'Unrooted 5G real-phone captures with the query, platform, and location context needed to interpret the observations.' },
        { title: 'Citation audit and snapshots', description: 'The sources and business references observed in the captured answers, along with the relevant entity, content, and source-work notes.' },
        { title: 'Executive proof deck', description: 'An unbranded account of the work, evidence, and next priorities that your agency can present as its own.' },
      ],
    },
    faqs: [
      { question: 'Is Local Pack Demand Engine included?', answer: 'Yes. Full-Stack includes the complete Tier 1 scope for the same location. You do not need to buy both tiers for that location.' },
      { question: 'Which platforms are covered?', answer: 'Google, ChatGPT, Claude, Perplexity, and Gemini. Google AI Overview entity, content, and source work is included alongside the multi-turn visibility captures.' },
      { question: 'What do Turns 1–3 mean?', answer: 'An initial buyer question followed by two questions that narrow the need or compare options. The captures document the answers and sources observed across that sequence.' },
      { question: 'How often do I receive device evidence?', answer: 'Unrooted 5G real-phone captures are provided every two weeks during the service period. The monthly scope also includes the local grid and telemetry summary, citation snapshots, and executive proof deck.' },
      { question: 'Can my agency present the delivery as its own?', answer: 'Yes. The executive proof deck is unbranded so your agency can use it in its client reporting.' },
      { question: 'Does this guarantee an AI recommendation?', answer: 'No. The package delivers the defined execution, visibility captures, citation audit, and reporting. Platforms determine their own answers, citations, and rankings.' },
      { question: 'How do the billing choices differ?', answer: 'Both choices include the same monthly scope for one location. The one-month purchase does not renew. Optional auto-renew bills monthly at the recurring price shown below; you can cancel renewal at any time, effective at the end of the paid billing period.' },
    ],
  },
  ...ARCHIVED_SERVICE_DETAILS.filter((detail) => detail.service !== 'traffic_boost' && detail.service !== 'aio_package'),
];

export const SERVICE_DETAIL_ALIASES: Readonly<Record<string, ServiceDetailSlug>> = {
  'google-ads-ctr': 'local-pack-demand-engine',
  'multi-platform-ai-recommendation-sprint': 'full-stack-ai-visibility',
  'ai-search-visibility': 'full-stack-ai-visibility',
};
export const canonicalServiceDetailSlug = (slug: string) => SERVICE_DETAIL_ALIASES[slug] ?? slug;
export const serviceDetailBySlug = (slug: string) => SERVICE_DETAILS.find((detail) => detail.slug === slug) ?? null;

/** Returns to the account workspace with the chosen service and option selected. */
export function serviceOrderHref(service: ServiceType, option?: string, billing?: 'one_time' | 'monthly') {
  const query = new URLSearchParams({ service });
  if (option) query.set('option', option);
  if (billing) query.set('billing', billing);
  return '/services?' + query.toString() + '#services';
}
