/** The makeup course for the December 3 webinar: its videos, its sources and its price. No database here, so the page and tests can read it. */
export const COURSE = {
  slug: 'green-grids-dead-webinar',
  path: '/webinars/green-grids-dead-phones',
  title: 'Green Grids, Dead Webinar',
  subtitle: 'The 72-Hour Autonomous Local Monopoly Playbook',
  cents: 9700,
  /** The webinar whose registrants get the course free, and the moment that list closed. */
  webinar: 'green-grids-dead-phones',
  freeUntil: '2026-12-03T20:00:00Z',
} as const;

export const LESSONS: { title: string; blurb: string }[] = [
  { title: 'The Death of Traditional Local SEO and the Citywide AI Overview Takeover', blurb: 'Getting past proximity limits by winning a top-4 source slot in the AI Overview.' },
  { title: 'Passing the 2 MB HTML and Firewall Gauntlet', blurb: 'Unblocking search and AI crawlers, and getting pricing and core claims into plain server-rendered HTML.' },
  { title: 'Forcing the Contextual Bandit: Breaking Stagnant Markets', blurb: 'How NavBoost and Instant Glue treat a listing stuck at positions 5 to 8, and how to move it.' },
  { title: 'Patent-Consistent Engineering: 8 to 15 Verifiable Claim Blocks', blurb: 'Structuring pages around Google patent US11769017B1 so claims can be lifted and checked.' },
  { title: 'The IF-GEO Protocol and the 90-Day Sandbox Shield', blurb: 'Optimizing pages that already earn impressions without risking positions 1 to 3.' },
  { title: 'In-SERP Conversion Engineering and the APEX Phone Protocol', blurb: 'Getting the call from the results page, with one static tracked number in the HTML.' },
  { title: 'Agentic Defense: Google’s “Ask for Me” Calls and 2-Ring Dispatch', blurb: 'Preparing staff and voice receptionists for Google’s automated calls and booking.' },
  { title: 'Defensible Entity Architecture and Strict sameAs Hygiene', blurb: 'One master business record, matched across Google, Apple, Bing, Yelp and OpenStreetMap.' },
  { title: 'EcoGEO and TRACE: Off-Page Corroboration, Listicles and FTC-Compliant Review Mining', blurb: 'Building a TRACE asset cluster, a hub page that links to a review page that links to social posts, so an AI agent meets the same evidence at every step. Plus earning third-party citations and putting review wording to work.' },
  { title: 'Real-Device Truth and the Physical Mobile Capture Standard', blurb: 'Measuring real visibility on phones across AI Overviews, AI Mode and ChatGPT Search.' },
];

/** Every patent and paper the videos lean on. Each was checked against its source on December 3, 2026. */
export const SOURCES: { by: string; title: string; url: string; videos: string }[] = [
  { by: 'Google patent US11769017B1', title: 'Generative summaries for search results', url: 'https://patents.google.com/patent/US11769017B1', videos: 'Videos 1 and 4' },
  { by: 'Google application US20240289407A1', title: 'Search with stateful chat (pending application)', url: 'https://patents.google.com/patent/US20240289407A1', videos: 'Video 1' },
  { by: 'Google patent US12158907B1', title: 'Thematic search', url: 'https://patents.google.com/patent/US12158907B1', videos: 'Video 1' },
  { by: 'Xu, Iqbal and Montgomery, 2026', title: 'Measuring Google AI Overviews: Activation, Source Quality, Claim Fidelity, and Publisher Impact', url: 'https://arxiv.org/abs/2605.14021', videos: 'Videos 1 and 10' },
  { by: 'Zhou et al., 2026', title: 'IF-GEO: Conflict-Aware Instruction Fusion for Multi-Query Generative Engine Optimization', url: 'https://arxiv.org/abs/2601.13938', videos: 'Video 5' },
  { by: 'Liu and Xu, 2026', title: 'Think Before Writing: Feature-Level Multi-Objective Optimization for Generative Citation Visibility (FeatGEO)', url: 'https://arxiv.org/abs/2604.19113', videos: 'Videos 4 and 5' },
  { by: 'Ye, Mao, Guan and Tian, 2026', title: 'EcoGEO: Trajectory-Aware Evidence Ecosystems for Web-Enabled LLM Search Agents (TRACE)', url: 'https://arxiv.org/abs/2605.12887', videos: 'Video 9' },
  { by: 'Jin et al., 2026', title: 'Controlling Output Rankings in Generative Engines for LLM-based Search (CORE). Tested on product listings.', url: 'https://arxiv.org/abs/2602.03608', videos: 'Video 9' },
  { by: 'Aggarwal et al., 2023', title: 'GEO: Generative Engine Optimization', url: 'https://arxiv.org/abs/2311.09735', videos: 'Video 5' },
];
