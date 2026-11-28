import { ArrowRight, Check, X } from 'lucide-react';
import { HREF } from '../marketing/links';

const ROWS = [
  { cap: 'What the agent sees', legacy: 'Ranks from a Maps API or a headless browser', us: 'The results real 5G Android phones got at every grid point, each recorded on video' },
  { cap: 'Above the map pack', legacy: 'Blind to AI Overviews, LSAs and 1-Box hijacks', us: 'How often an AI Overview appeared, whether it cited you, and the sites it cited instead' },
  { cap: 'Your own traffic and leads', legacy: 'Disconnected from real traffic and leads', us: 'Search Console by search and page (two pages competing for one search show up at once), Analytics with the leads ChatGPT and Perplexity send, and, with the listing add-on, the listing’s own calls and clicks' },
  { cap: 'What Claude or ChatGPT can do', legacy: 'Read-only answers, or edits made on fake ranks', us: 'The whole loop: find the leak, scan it on 5G, compare the rival, fix the listing, re-scan' },
];
/** The loop an agent runs, with the tools each step calls. Also drawn on the MCP page. */
export const LOOP = [
  { step: 'Find the leak', text: 'Which searches lost clicks, which pages compete for them, and what AI assistants sent.', tools: ['search_console', 'analytics'] },
  { step: 'Scan it on 5G', text: 'A grid of real phones searches that keyword around the business.', tools: ['start_scan'] },
  { step: 'Compare the rival', text: 'Who holds the top three and the AI Overview, with their categories, rating and reviews.', tools: ['get_scan'] },
  { step: 'Fix the listing', text: 'Missing services, attributes and hours written to Google, and a post sent to Google, Facebook and LinkedIn.', tools: ['upsert_services', 'update_attributes'] },
  { step: 'Re-scan to verify', text: 'The same grid again, compared point by point.', tools: ['compare_scans'] },
];

/** Under the hero: why an agent needs real results before it touches a listing, and the loop it runs. */
export function GarbageIn() {
  return (
    <section id="ai-agents" className="scroll-mt-16 py-16 lg:py-20 border-b border-[#1E2B38] bg-[#0B1119]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="max-w-3xl">
          <span className="font-mono text-[11px] font-bold uppercase tracking-[0.12em] text-[#FF8A4F]">Ground-Truth Execution • Claude • ChatGPT • MCP</span>
          <h2 className="mt-2 text-3xl sm:text-4xl font-extrabold tracking-tight text-white">Garbage In = Wrecked Listings Out.</h2>
          <p className="mt-3 text-slate-300 text-base sm:text-lg leading-relaxed">Never let an AI edit a client’s Google Business Profile on fake scraper data. Stakeout’s MCP server hands Claude and ChatGPT the real 5G phone results, Search Console, Analytics and the listing itself, in one chat.</p>
        </div>

        <div className="mt-8 md:hidden space-y-3">
          {ROWS.map((r) => (
            <div key={r.cap} className="rounded-xl bg-[#090E14] border border-[#1E2B38] overflow-hidden">
              <p className="px-4 pt-3.5 pb-2.5 text-[15px] font-semibold text-white">{r.cap}</p>
              <p className="flex items-start gap-2.5 px-4 py-2.5 border-t border-[#1E2B38] text-[13px] text-slate-400"><X className="w-4 h-4 text-rose-400/80 shrink-0 mt-0.5" aria-hidden="true" /><span><span className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-slate-500">Legacy trackers + bolted-on MCPs</span>{r.legacy}</span></p>
              <p className="flex items-start gap-2.5 px-4 py-3 border-t border-emerald-500/25 bg-emerald-500/[0.07] text-[13px] font-medium text-emerald-300"><Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" /><span><span className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-emerald-400">Stakeout phones + MCP</span>{r.us}</span></p>
            </div>
          ))}
        </div>
        <div className="mt-8 hidden md:block rounded-2xl bg-[#090E14] border border-[#1E2B38] overflow-hidden">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-[#1E2B38] bg-[#111923] font-mono text-[10.5px] font-semibold uppercase tracking-wider text-slate-400">
                <th scope="col" className="py-4 pl-6 pr-4 w-[22%]">Capability</th>
                <th scope="col" className="px-4 py-4 w-[34%]">Legacy trackers + bolted-on MCPs</th>
                <th scope="col" className="bg-emerald-500/10 py-4 pl-4 pr-6 text-emerald-300">Stakeout phones + MCP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E2B38]">
              {ROWS.map((r) => (
                <tr key={r.cap}>
                  <th scope="row" className="py-4 pl-6 pr-4 font-semibold text-white align-top">{r.cap}</th>
                  <td className="px-4 py-4 text-slate-400 align-top"><span className="flex items-start gap-2"><X className="w-4 h-4 text-rose-400/80 shrink-0 mt-0.5" aria-hidden="true" />{r.legacy}</span></td>
                  <td className="bg-emerald-500/[0.05] py-4 pl-4 pr-6 font-medium text-emerald-300 align-top"><span className="flex items-start gap-2"><Check className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />{r.us}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <ol className="mt-8 grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
          {LOOP.map((l, i) => (
            <li key={l.step} className="rounded-xl bg-[#111923] border border-[#1E2B38] p-4">
              <p className="flex items-center gap-2 text-sm font-bold text-white"><span aria-hidden="true" className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[#FF6A28]/15 border border-[#FF6A28]/40 font-mono text-[11px] text-[#FF8A4F]">{i + 1}</span>{l.step}</p>
              <p className="mt-2 text-[13px] text-slate-300 leading-relaxed">{l.text}</p>
              <p className="mt-2.5 flex flex-wrap gap-1.5">{l.tools.map((t) => <code key={t} className="rounded bg-[#090E14] border border-[#243444] px-1.5 py-0.5 font-mono text-[10.5px] text-emerald-300">{t}</code>)}</p>
            </li>
          ))}
        </ol>

        <div className="mt-7 flex flex-wrap items-center justify-between gap-3">
          <p className="text-[13px] text-slate-400">Works in Claude, ChatGPT, Claude Code, Cursor or an agent you built. Steps 1, 2, 3 and 5 come with every plan; fixing a listing takes the listing add-on. The agent can never change a listing’s name, categories, phone, website or address.</p>
          <a href={HREF.mcp} className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#FF8A4F] hover:text-white transition-colors">See the MCP server, every tool and the playbooks <ArrowRight className="w-4 h-4" aria-hidden="true" /></a>
        </div>
      </div>
    </section>
  );
}
