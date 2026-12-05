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
  { title: 'Green Grids, Dead Phones: The Citywide AI Overview Takeover', blurb: 'Why a green grid no longer means a ringing phone, and what the AI Overview now shows across a whole city.' },
  { title: 'Feeding the Local Graph: Structured GBP Services & Booking Endpoints', blurb: 'Listing every service, category and attribute, and wiring the booking link, so the listing matches specific searches.' },
  { title: 'The “Linkify” Trigger: Getting Your Phone Number Tappable at the Top of AI Overviews', blurb: 'What the listings whose number shows as a tap-to-call link have in common, and how to set yours up the same way.' },
  { title: 'The Asymmetric URL Silo & How RAG Retrievers Score Pages', blurb: 'How to lay out service pages and URLs, and how retrieval systems choose which page to read.' },
  { title: 'Winning Turn 2 & Turn 3 (The Conversational Re-Rank)', blurb: 'What the answer asks next, and the facts that keep a business in it at the second and third question.' },
  { title: 'Penny Local Clicks: Google Ads Setup for Dirt-Cheap Geo-Targeted Traffic', blurb: 'Setting up a small, tightly targeted Google Ads campaign for low-cost clicks from real local searchers.' },
  { title: 'Conversion Tracking + GTM Lead Telemetry', blurb: 'Tracking calls, forms and bookings with Google Tag Manager so every lead is counted.' },
  { title: 'Beyond Google & The Directional RAG Feeder Stack (ChatGPT, Claude, Perplexity & AIO Drawers)', blurb: 'Getting named in ChatGPT, Claude, Perplexity and the AI Overview source drawer, and the sites those answers draw from.' },
  { title: 'Verify on Real Glass, and Your 7-Day Rollout Checklist', blurb: 'Checking the result on a real phone, then a day-by-day checklist for the first week.' },
];

/** Every patent and paper the videos lean on. Each was checked against its source on December 3, 2026. */
export const SOURCES: { by: string; title: string; url: string; videos: string }[] = [
  { by: 'Google patent US11769017B1', title: 'Generative summaries for search results', url: 'https://patents.google.com/patent/US11769017B1', videos: 'Videos 1 and 4' },
  { by: 'Google application US20240289407A1', title: 'Search with stateful chat (pending application)', url: 'https://patents.google.com/patent/US20240289407A1', videos: 'Video 1' },
  { by: 'Google patent US12158907B1', title: 'Thematic search', url: 'https://patents.google.com/patent/US12158907B1', videos: 'Video 1' },
  { by: 'Xu, Iqbal and Montgomery, 2026', title: 'Measuring Google AI Overviews: Activation, Source Quality, Claim Fidelity, and Publisher Impact', url: 'https://arxiv.org/abs/2605.14021', videos: 'Videos 1 and 9' },
  { by: 'Zhou et al., 2026', title: 'IF-GEO: Conflict-Aware Instruction Fusion for Multi-Query Generative Engine Optimization', url: 'https://arxiv.org/abs/2601.13938', videos: 'Video 4' },
  { by: 'Liu and Xu, 2026', title: 'Think Before Writing: Feature-Level Multi-Objective Optimization for Generative Citation Visibility (FeatGEO)', url: 'https://arxiv.org/abs/2604.19113', videos: 'Video 4' },
  { by: 'Ye, Mao, Guan and Tian, 2026', title: 'EcoGEO: Trajectory-Aware Evidence Ecosystems for Web-Enabled LLM Search Agents (TRACE)', url: 'https://arxiv.org/abs/2605.12887', videos: 'Video 8' },
  { by: 'Jin et al., 2026', title: 'Controlling Output Rankings in Generative Engines for LLM-based Search (CORE). Tested on product listings.', url: 'https://arxiv.org/abs/2602.03608', videos: 'Video 8' },
  { by: 'Aggarwal et al., 2023', title: 'GEO: Generative Engine Optimization', url: 'https://arxiv.org/abs/2311.09735', videos: 'Video 4' },
];
