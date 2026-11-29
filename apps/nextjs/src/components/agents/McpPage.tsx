import { ArrowRight, Check, KeyRound, MessageSquare, ShieldCheck, Terminal } from 'lucide-react';
import { PLAYBOOKS, TOOLS } from '@stakeout/core/agentTools';
import { Bet } from '../home/Bet';
import { LOOP } from '../home/GarbageIn';
import { SiteFoot } from '../marketing/SiteKit';
import { HREF } from '../marketing/links';
import PocketBanner from '../pocket/PocketBanner';
import '../marketing/site.css';
import { CopyButton } from './CopyButton';

const FONT = "Inter, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
const SO = { minHeight: 0, background: 'transparent' } as const;
const NAV = [['/#why-trackers-lie', 'Why Trackers Lie'], ['/#client-reports', 'Client & AI Reports'], [HREF.mcp, 'AI Agents & MCP'], ['/#founder-proof', 'Founder Proof'], ['/#pricing', 'Pricing']] as const;
const SERVER = 'https://www.stakeoutsearch.com/api/mcp';
const CONFIG = JSON.stringify({ mcpServers: { stakeout: { type: 'http', url: SERVER, headers: { Authorization: 'Bearer stk_YOUR_KEY' } } } }, null, 2);

/** Every tool the server offers, by what it is for, each in a line. `listing`: works on listings that are on the listing add-on. */
const GROUPS: { name: string; listing: boolean; tools: [name: string, does: string][] }[] = [
  { name: 'Start here', listing: false, tools: [
    ['get_workspace_briefing', 'What needs attention across the account: the latest scans and the phone sessions left, and for listings on the add-on, changes, unanswered reviews and posts.'],
    ['list_listings', 'The connected Google Business listings, each with the plan it is on.'],
  ] },
  { name: '5G phone scans', listing: false, tools: [
    ['start_scan', 'Starts a rank scan on real phones, one session a grid point. Once, or repeating every day or week.'],
    ['list_scans', 'The account’s scans, newest first, with share of local voice.'],
    ['get_scan', 'Where the business ranked at each point, where it is weak by direction and distance, who is first where it is not, and how often an AI answer cited it.'],
    ['get_scan_point', 'One point in full: every business Google showed there in order, the AI answer and the sites it cites, and the recording.'],
    ['wait_for_scan', 'Waits for a scan to finish and says how far it has got, so an agent does not have to keep checking.'],
    ['share_scan', 'A public link to a finished scan’s report and, on Agency and up, the live map embed for a client dashboard.'],
    ['compare_scans', 'Two scans of the same grid, point by point: what got better, what got worse, and who gained.'],
    ['set_scan_schedule', 'Pauses or resumes a repeating scan.'],
  ] },
  { name: 'Search Console and Analytics', listing: false, tools: [
    ['search_console', 'Clicks, impressions and position against the range before, by search, page, device, country or date. Searches by page shows two pages competing for one search.'],
    ['analytics', 'Visits, engaged visits and key events against the range before, by landing page, source, channel, campaign, device or city. Can be narrowed to visits sent by ChatGPT, Perplexity and other AI assistants.'],
    ['inspect_url', 'What Google’s own index says about one page: indexed or not, and why.'],
    ['website_properties', 'Which Search Console and Analytics properties the connected Google login has for a website.'],
    ['website_first_look', 'The searches one push from the top three, the pages losing clicks, and what to fix first. No listing or scan needed.'],
  ] },
  { name: 'Read a listing', listing: true, tools: [
    ['get_listing', 'A listing as Google has it now, with the edits made to it from Stakeout.'],
    ['get_listing_details', 'Attributes, services and booking links, with what Google allows for its categories.'],
    ['get_listing_insights', 'Google’s own numbers: calls, website clicks, direction requests, views and the searches behind them.'],
    ['search_gbp_categories', 'Looks up Google’s business categories and the services each one offers.'],
    ['list_media', 'A listing’s photos and videos.'],
  ] },
  { name: 'Edit a listing', listing: true, tools: [
    ['update_listing', 'Description, weekly hours, holiday hours, named hour sets or opening date.'],
    ['upsert_services', 'Adds services or rewrites their descriptions. Every other service stays as it is.'],
    ['remove_services', 'Removes the named services.'],
    ['update_attributes', 'Sets attributes such as payments, accessibility and service options.'],
    ['manage_action_links', 'Adds, changes or removes a booking, order or shop button.'],
    ['add_media', 'Adds a photo or video.'],
    ['delete_media', 'Removes one photo or video.'],
  ] },
  { name: 'Posts to Google, Facebook and LinkedIn', listing: true, tools: [
    ['list_posts', 'A listing’s Google posts sent from Stakeout, scheduled ones first.'],
    ['create_post', 'Publishes or schedules an update, an offer or an event on Google, and on the listing’s Facebook Page and LinkedIn company page when asked.'],
    ['update_post', 'Edits a post that has not gone out yet.'],
    ['delete_post', 'Cancels a scheduled post, or takes a published one off the listing.'],
    ['get_post_stats', 'The state of a listing’s recent posts and what was recorded for them.'],
    ['list_queues', 'The posting queues of the Google account a listing is in.'],
    ['create_queue', 'Makes a posting queue of weekly time slots.'],
    ['enqueue_post', 'Adds a post to a queue, which gives it the next open slot. Takes the same networks as create_post.'],
  ] },
  { name: 'Reviews', listing: true, tools: [
    ['list_reviews', 'Reviews, newest first, each with its reply and Google’s own check of that reply.'],
    ['reply_to_review', 'Answers a review. For 3 stars or fewer the reply is saved as a draft for a person.'],
  ] },
  { name: 'Change watchdog', listing: true, tools: [
    ['list_changes', 'Changes to your listings that nobody here made, waiting for a decision.'],
    ['resolve_change', 'Keeps a change, or puts the listing back as it was.'],
  ] },
  { name: 'Activity and undo', listing: false, tools: [
    ['list_agent_activity', 'Everything this account’s agents did, newest first: each change, scan and failed call.'],
    ['undo_change', 'Puts back a change an agent made: a description or hours go back to what they were, and a post is taken down.'],
  ] },
];
const grouped = new Set(GROUPS.flatMap((g) => g.tools.map(([t]) => t)));
// A tool added to the server later still shows, with its own description, until it is given a line here.
const more = TOOLS.filter((t) => !grouped.has(t.name)).map((t): [string, string] => [t.name, t.description.split('. ')[0] + '.']);
const ALL = more.length ? [...GROUPS, { name: 'More', listing: false, tools: more }] : GROUPS;

const CONNECT = [
  { name: 'Claude', kind: 'Custom connector', text: 'Add Stakeout as a custom connector with the address below. Claude sends you to Stakeout to sign in and approve it. No key to copy.' },
  { name: 'ChatGPT', kind: 'Custom connector', text: 'The same address works in ChatGPT. Sign in once and it stays connected until you disconnect it from your account page.' },
  { name: 'Claude Code, Cursor or your own agent', kind: 'MCP over HTTP, with a key', text: 'Make a key on your Connected Accounts page and send it as a Bearer token. Any agent that speaks MCP over HTTP can use it.' },
];

const SAFETY = [
  ['Five things an agent can never change', 'A listing’s name, categories, phone, website and address stay with a person on the site. The agent tells you the exact change to make instead.'],
  ['Low-star replies wait for you', 'A reply to a review of 4 or 5 stars is sent. For 3 stars or fewer it is saved as a draft that a person reads and sends.'],
  ['Services are patched, never replaced', 'Adding a service leaves every other service exactly as it is. Nothing is sent as a whole list.'],
  ['A before copy of every edit', 'The listing as it was is saved before anything is sent. Each change goes in the edit log and is checked on Google afterwards.'],
  ['Outside changes can be put back', 'When the watchdog finds a change to the description or hours that nobody here made, the agent or a person can revert it in one step.'],
  ['Limits you set, apps you can cut off', 'Scans an agent starts count against a monthly phone-session limit of your choosing. Each connected app and key can be turned off from your account page.'],
];

/**
 * The server's playbooks, with a stand-in for the business's name. Every one of them reads or
 * changes a listing (its changes, reviews, own numbers or posts), so each is marked as taking the
 * listing add-on; one that works from scans and website data alone would be named here.
 */
const EVERY_PLAN_BOOKS = new Set<string>(['first_look']);
const BOOKS = PLAYBOOKS.map((p) => ({ ...p, text: p.text.replace(/\{business\}/g, '[Client]'), listing: !EVERY_PLAN_BOOKS.has(p.name) }));
/** The prompt the example card opens with: the loop on the homepage, asked for in one go. */
const EXAMPLE = 'Check Search Console and Analytics for [Client], find the search that lost the most clicks, scan it on 5G, compare us with whoever holds the top of the page, add the services we are missing, and scan again next week.';

/** The MCP page: what the server is, how to connect an AI app to it, every tool, the playbooks and the limits. */
/** Prospecting's tools, shown once prospecting is open to everyone. */
const PROSPECTING = { name: 'Prospecting', listing: false, tools: [
  ['list_scan_prospects', 'The businesses one of your scans saw that are worth pitching: those ranking 4 to 10, and those paying for ads while barely ranking. Free.'],
  ['unlock_prospect_brief', 'Unlocks one prospect for 1 Prospect Brief: its 90-day brief, a draft message, and the emails and contact pages found on its website.'],
  ['update_prospect_status', 'Marks a prospect contacted, replied, won or skipped, with notes.'],
  ['get_prospecting_pipeline', 'Every unlocked prospect across your scans, with its status and whether its brief was opened or a recording played. Free.'],
] as [string, string][] };

export default function McpPage({ pocket, prospecting = false }: { pocket: boolean; prospecting?: boolean }) {
  const groups = prospecting ? [...ALL, PROSPECTING] : ALL, toolCount = TOOLS.length + (prospecting ? PROSPECTING.tools.length : 0);
  const orange = 'inline-flex items-center justify-center gap-2 bg-[#FF6A28] hover:bg-[#ff7b40] text-white font-bold shadow-xl shadow-[#FF6A28]/25 transition-all cursor-pointer';
  return (
    <div className="min-h-screen bg-[#090E14] text-slate-100 antialiased selection:bg-[#FF6A28]/30 selection:text-white overflow-x-clip" style={{ fontFamily: FONT }}>
      <header className="sticky top-0 z-40 bg-[#090E14]/90 backdrop-blur-md border-b border-[#1E2B38]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <a href="/" aria-label="Stakeout Search home" className="flex items-center gap-2.5 group">
            <img src="/brand/stakeout-mark.png" alt="" width={28} height={28} className="w-7 h-7 group-hover:scale-105 transition-transform" />
            <div className="leading-none">
              <span className="font-extrabold tracking-tight text-white text-[17px]">STAKEOUT</span>
              <span className="block font-mono text-[8.5px] tracking-[0.38em] text-[#FF8A4F] font-bold mt-0.5">SEARCH</span>
            </div>
          </a>
          <nav aria-label="Sections" className="hidden lg:flex items-center gap-6 text-[13.5px] font-medium text-slate-300">
            {NAV.map(([href, label]) => <a key={href} href={href} className={'inline-flex items-center gap-1.5 hover:text-white transition-colors' + (href === HREF.mcp ? ' text-white' : '')}>{label}{href === HREF.mcp && <span className="rounded bg-[#FF6A28] px-1 py-px font-mono text-[9px] font-bold uppercase tracking-wider text-white">New</span>}</a>)}
          </nav>
          <div className="flex items-center gap-4">
            <a href={HREF.login} className="hidden sm:inline-block text-[13px] font-medium text-slate-400 hover:text-white transition-colors">Log in</a>
            <Bet pocket={pocket} href="/#pricing" off={<>See plans</>} className="inline-flex items-center gap-1.5 bg-[#FF6A28] hover:bg-[#ff7b40] text-white font-semibold text-[13px] px-4 py-2 min-h-[40px] rounded-lg shadow-lg shadow-[#FF6A28]/25 transition-all active:scale-[0.99] cursor-pointer whitespace-nowrap">
              <span>Test Your Pocket · $1</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Bet>
          </div>
        </div>
      </header>

      <main>
        <section className="relative pt-12 pb-14 lg:pt-20 lg:pb-20 overflow-hidden border-b border-[#1E2B38]">
          <div aria-hidden="true" className="pointer-events-none absolute -top-36 left-1/4 w-[620px] h-[420px] rounded-full bg-[#FF6A28]/[0.08] blur-[130px]" />
          <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid lg:grid-cols-12 gap-10 items-center">
            <div className="lg:col-span-7">
              <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-[#111923] border border-[#1E2B38]">
                <Terminal className="w-3.5 h-3.5 shrink-0 text-[#FF6A28]" aria-hidden="true" />
                <span className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.11em] text-[#FF8A4F]">MCP Server • Claude • ChatGPT • Cursor</span>
              </div>
              <h1 className="mt-5 text-[30px] sm:text-[42px] lg:text-[46px] font-extrabold tracking-[-0.035em] leading-[1.07] text-white">
                Never Let an AI Edit a Client’s Google Business Profile on <span className="text-[#FF6A28]">Fake Scraper Data.</span>
              </h1>
              <p className="mt-5 max-w-2xl text-[15.5px] sm:text-[17px] text-slate-300 leading-[1.6]">
                Stakeout’s MCP server gives Claude, ChatGPT or your own agent what real 5G Android phones saw, plus Search Console, Analytics and the listing itself. Then it lets the agent fix what it finds, inside limits you set.
              </p>
              <div className="mt-7 flex flex-col sm:flex-row gap-3">
                <a href={HREF.agents} className={`${orange} text-[15px] px-6 py-3.5 rounded-xl`}>Connect Your AI App <ArrowRight className="w-4 h-4" aria-hidden="true" /></a>
                <a href="#playbooks" className="inline-flex items-center justify-center bg-[#111923] hover:bg-[#182330] text-slate-200 border border-[#273646] font-semibold text-[14.5px] px-5 py-3.5 rounded-xl transition-colors">Copy a Playbook Prompt</a>
              </div>
              <dl className="mt-8 flex flex-wrap gap-x-8 gap-y-3 text-sm">
                <div><dt className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">Tools</dt><dd className="mt-0.5 text-xl font-bold text-white">{toolCount}</dd></div>
                <div><dt className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">Built-in playbooks</dt><dd className="mt-0.5 text-xl font-bold text-white">{BOOKS.length}</dd></div>
                <div><dt className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-slate-500">Data behind every answer</dt><dd className="mt-0.5 text-xl font-bold text-white">5G phones + Search Console + Analytics</dd></div>
              </dl>
            </div>

            <div className="lg:col-span-5">
              <div className="rounded-2xl bg-[#111923] border border-[#1E2B38] overflow-hidden shadow-2xl shadow-black/40">
                <p className="flex items-center gap-2 px-5 py-3 border-b border-[#1E2B38] bg-[#0C121A] font-mono text-[10.5px] font-bold uppercase tracking-wider text-slate-400"><MessageSquare className="w-3.5 h-3.5 text-[#FF8A4F]" aria-hidden="true" /> One prompt, and the tools it sets off</p>
                <div className="p-5">
                  <p className="rounded-xl bg-[#090E14] border border-[#243444] px-4 py-3 text-[13px] text-slate-200 leading-relaxed"><span className="block mb-1 font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-500">Example prompt</span>{EXAMPLE}</p>
                  <ol className="mt-4 space-y-2.5">
                    {LOOP.map((l, i) => (
                      <li key={l.step} className="flex items-start gap-3">
                        <span aria-hidden="true" className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[#FF6A28]/15 border border-[#FF6A28]/40 font-mono text-[11px] text-[#FF8A4F] shrink-0">{i + 1}</span>
                        <span className="min-w-0 text-[13px] text-slate-300"><span className="font-semibold text-white">{l.step}</span> <span className="inline-flex flex-wrap gap-1.5 align-middle">{l.tools.map((t) => <code key={t} className="rounded bg-[#090E14] border border-[#243444] px-1.5 py-0.5 font-mono text-[10.5px] text-emerald-300">{t}</code>)}</span></span>
                      </li>
                    ))}
                  </ol>
                  <p className="mt-4 text-xs text-slate-500 leading-relaxed">Your AI app asks before it writes to Google, and the limits below hold whatever the prompt says.</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section id="connect" className="scroll-mt-16 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 lg:py-20">
          <div className="max-w-3xl">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">Three Ways to Connect</h2>
            <p className="mt-3 text-slate-400 leading-relaxed">One server address for all of them, and it comes with every plan. Sign in from Claude or ChatGPT, or use a key from your account page.</p>
          </div>
          <div className="mt-8 grid lg:grid-cols-3 gap-5">
            {CONNECT.map((c) => (
              <article key={c.name} className="rounded-2xl bg-[#111923] border border-[#1E2B38] p-6">
                <p className="font-mono text-[10.5px] font-bold uppercase tracking-wider text-emerald-400">{c.kind}</p>
                <h3 className="mt-1.5 text-lg font-bold text-white">{c.name}</h3>
                <p className="mt-2 text-sm text-slate-300 leading-relaxed">{c.text}</p>
              </article>
            ))}
          </div>
          <div className="mt-5 grid lg:grid-cols-2 gap-5">
            <div className="rounded-2xl bg-[#090E14] border border-[#1E2B38] p-5">
              <p className="font-mono text-[10.5px] font-bold uppercase tracking-wider text-slate-400">Server address</p>
              <div className="mt-2.5 flex items-center gap-2 rounded-lg bg-[#111923] border border-[#243444] px-3 py-2.5">
                <code className="min-w-0 flex-1 truncate font-mono text-[13px] text-emerald-300">{SERVER}</code>
                <CopyButton text={SERVER} />
              </div>
              <ol className="mt-4 space-y-2 text-[13px] text-slate-300">
                {['In Claude or ChatGPT, add a custom connector.', 'Paste the server address.', 'Sign in to Stakeout and approve the app.'].map((t, i) => <li key={t} className="flex items-start gap-2.5"><span aria-hidden="true" className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-[#FF6A28]/15 border border-[#FF6A28]/40 font-mono text-[10px] text-[#FF8A4F] shrink-0">{i + 1}</span>{t}</li>)}
              </ol>
              <p className="mt-4 text-xs text-slate-400 leading-relaxed">Streamable HTTP. The app is sent to Stakeout to sign in, or sends a key as a Bearer token.</p>
            </div>
            <div className="rounded-2xl bg-[#090E14] border border-[#1E2B38] p-5">
              <p className="flex items-center gap-1.5 font-mono text-[10.5px] font-bold uppercase tracking-wider text-slate-400"><KeyRound className="w-3.5 h-3.5" aria-hidden="true" /> For an agent that reads an MCP settings file</p>
              <pre className="mt-2.5 overflow-x-auto rounded-lg bg-[#111923] border border-[#243444] p-3 font-mono text-[11.5px] leading-relaxed text-slate-300">{CONFIG}</pre>
            </div>
          </div>
        </section>

        <section id="playbooks" className="scroll-mt-16 border-y border-[#1E2B38] bg-[#0C121A] py-16 lg:py-20">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="max-w-3xl">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">{BOOKS.length} Playbooks You Can Run on Day One</h2>
            <p className="mt-3 text-slate-400 leading-relaxed">Each one ships inside the server, so it shows up in your AI app as a ready-made prompt. Or copy it from here and swap in the business name. A playbook marked Listing add-on reads or changes a listing, so that listing needs the add-on.</p>
          </div>
          <div className="mt-8 grid lg:grid-cols-2 gap-5">
            {BOOKS.map((p) => (
              <article key={p.name} className="rounded-2xl bg-[#111923] border border-[#1E2B38] p-5 sm:p-6 flex flex-col">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="flex flex-wrap items-center gap-2 text-lg font-bold text-white">{p.title}{p.listing ? <span className="rounded bg-[#FF6A28]/15 border border-[#FF6A28]/40 px-1.5 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#FF8A4F]">Listing add-on</span> : <span className="rounded bg-emerald-500/10 border border-emerald-500/30 px-1.5 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider text-emerald-300">Every plan</span>}</h3>
                    <p className="mt-1 text-sm text-slate-400">{p.description}</p>
                  </div>
                  <CopyButton text={p.text} label="Copy prompt" />
                </div>
                <p className="mt-4 max-h-40 overflow-y-auto rounded-lg bg-[#090E14] border border-[#243444] p-3.5 font-mono text-[12px] leading-relaxed text-slate-300">{p.text}</p>
              </article>
            ))}
          </div>
          </div>
        </section>

        <section id="tools" className="scroll-mt-16 max-w-none py-16 lg:py-20">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="max-w-3xl">
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">All {toolCount} Tools, by Name</h2>
              <p className="mt-3 text-slate-400 leading-relaxed">This is the server’s own list. Scans, Search Console and Analytics come with every plan. Through an agent, reading a listing takes the listing add-on just as editing it does, so every listing group is marked Listing add-on.</p>
            </div>
            <div className="mt-8 grid lg:grid-cols-2 gap-5">
              {groups.map((g) => (
                <div key={g.name} className="rounded-2xl bg-[#090E14] border border-[#1E2B38] overflow-hidden">
                  <p className="flex items-center justify-between gap-3 px-5 py-3 border-b border-[#1E2B38] bg-[#111923] text-sm font-semibold text-white">{g.name}{g.listing ? <span className="rounded bg-[#FF6A28]/15 border border-[#FF6A28]/40 px-1.5 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#FF8A4F]">Listing add-on</span> : <span className="rounded bg-emerald-500/10 border border-emerald-500/30 px-1.5 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider text-emerald-300">Every plan</span>}</p>
                  <dl className="divide-y divide-[#1E2B38]">
                    {g.tools.map(([t, does]) => (
                      <div key={t} className="px-5 py-3 sm:grid sm:grid-cols-[210px_1fr] sm:gap-4">
                        <dt><code className="font-mono text-[12.5px] font-semibold text-emerald-300">{t}</code></dt>
                        <dd className="mt-1 sm:mt-0 text-[13px] text-slate-400 leading-relaxed">{does}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="safety" className="scroll-mt-16 border-y border-[#1E2B38] bg-[#0C121A] py-16 lg:py-20">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="max-w-3xl">
              <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-[0.12em] text-emerald-400"><ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" /> A person stays in charge</span>
              <h2 className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-white">What the Agent Can’t Do to a Client’s Listing</h2>
              <p className="mt-3 text-slate-400 leading-relaxed">Reading and scanning run at once. Writing to Google runs inside these limits, whatever the prompt says.</p>
            </div>
            <ul className="mt-8 grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {SAFETY.map(([title, text]) => (
                <li key={title} className="rounded-xl bg-[#111923] border border-[#1E2B38] p-5">
                  <p className="flex items-start gap-2 text-sm font-bold text-white"><Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />{title}</p>
                  <p className="mt-2 text-[13px] text-slate-300 leading-relaxed">{text}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-16 sm:py-20">
          <div className="rounded-3xl bg-gradient-to-b from-[#15202D] to-[#111923] border border-[#FF6A28]/35 p-8 sm:p-12 text-center">
            <span className="inline-block rounded-full bg-[#FF6A28]/15 border border-[#FF6A28]/40 px-3 py-1 font-mono text-[10.5px] font-bold uppercase tracking-wider text-[#FF8A4F]">Included With Every Plan</span>
            <h2 className="mt-4 text-2xl sm:text-4xl font-extrabold tracking-tight text-white"><span className="block">Give Your Agent Real Phones.</span> <span className="block">Not Green Dots.</span></h2>
            <p className="mx-auto mt-4 max-w-2xl text-base sm:text-lg text-slate-300 leading-relaxed">Search Console, Analytics and 5G scans from Claude or ChatGPT come with every plan. Add a listing for $29 a month when you want the agent to read it, edit it, post for it and reply to its reviews.</p>
            <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3 sm:gap-4">
              <a href="/#pricing" className={`${orange} w-full sm:w-auto text-[15px] px-7 py-3.5 rounded-xl`}>See Monthly Plans <ArrowRight className="w-4 h-4" aria-hidden="true" /></a>
              <Bet pocket={pocket} href="/#pricing" off={<>View Plans</>} className="inline-flex w-full sm:w-auto items-center justify-center bg-[#111923] hover:bg-[#182330] text-slate-200 border border-[#273646] font-semibold text-[14.5px] px-6 py-3.5 rounded-xl transition-colors cursor-pointer">First, test the phones for $1</Bet>
            </div>
          </div>
        </section>
      </main>

      <div className="so" style={SO}>
        <SiteFoot note={<>The playbooks on this page are read from the MCP server itself.</>} />
        {pocket && <PocketBanner bar={false} />}
      </div>
    </div>
  );
}
