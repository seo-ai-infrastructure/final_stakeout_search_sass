/**
 * SI-004: the Huntington call-click forecast. The article's own words, proofread; its figures are
 * drawn here from the same numbers (the weekly forecast values are read off the original figure).
 * Charts: grey for what Google recorded, the site orange for the forecast, blue against orange
 * where the forecast ran under or over. Every series is labelled in words as well as colour.
 */
const mono = "font-['JetBrains_Mono',ui-monospace,monospace]";
const muted = 'text-[#a1a1aa]';
const dim = 'text-[#8e8e99]';
const line = 'border-[#27272a]';
const OR = '#FF6A28', BLUE = '#60a5fa', BAR = '#71717a', GRID = '#27272a', INK = '#f4f4f5', SUB = '#a1a1aa';

const WEEKS = ['Aug 10', 'Aug 17', 'Aug 24', 'Aug 31', 'Sep 7', 'Sep 14', 'Sep 21', 'Sep 28', 'Oct 5', 'Oct 12', 'Oct 19', 'Oct 26', 'Nov 2', 'Nov 9', 'Nov 16', 'Nov 23'];
const RECORDED = [2, 3, 0, 1, 1, 6, 2, 1, 0, 0, 0, 0, 2, 1, 1, 1];
const FORECAST = [1.13, 1.27, 1.61, 1.93, 1.83, 1.52, 1.41, 1.84, 1.52, 1.29, 0.98, 0.96, 0.89, 0.88, 0.97, 0.96];
const METHODS: [string, string, number][] = [
  ['Average of all eligible earlier weeks', '19.59', 1.04],
  ['Most recent four-week average', '21.25', 1.33],
  ['Business Profile model', '22.19', 1.11],
  ['Business Profile + Search Console + GA4 model', '20.97', 1.12],
];

const H2 = ({ children }: { children: React.ReactNode }) => <h2 className="mt-11 text-[26px] font-extrabold leading-[1.2]">{children}</h2>;
const P = ({ children }: { children: React.ReactNode }) => <p className={`mt-3.5 text-[17px] leading-[1.65] ${muted}`}>{children}</p>;
const B = ({ children }: { children: React.ReactNode }) => <strong className="font-bold text-[#f4f4f5]">{children}</strong>;
const A = ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href} target="_blank" rel="noopener" className="text-[#ff8a57] underline underline-offset-4 hover:text-white">{children}</a>;
const Fig = ({ title, caption, children }: { title: string; caption: string; children: React.ReactNode }) => (
  <figure className={`mt-6 rounded-[14px] border ${line} bg-[#18181b] p-5`}>
    <p className={`${mono} text-xs tracking-[0.06em] text-[#FF6A28]`}>{title}</p>
    <div className="mt-3">{children}</div>
    <figcaption className={`mt-3 text-sm leading-[1.5] ${dim}`}>{caption}</figcaption>
  </figure>
);
const Key = ({ items }: { items: [string, string, 'bar' | 'line'][] }) => (
  <div className={`flex flex-wrap gap-x-5 gap-y-1 text-[13px] ${muted}`}>
    {items.map(([c, t, k]) => (
      <span key={t} className="inline-flex items-center gap-2"><span aria-hidden="true" style={{ background: c, width: k === 'bar' ? 12 : 18, height: k === 'bar' ? 12 : 3, borderRadius: 2, display: 'inline-block' }} />{t}</span>
    ))}
  </div>
);

/** Recorded call clicks (bars) against the three-source forecast (line), one axis. */
function WeeklyChart() {
  const W = 760, Hh = 330, L = 34, R = 12, T = 34, Bm = 46, max = 7;
  const step = (W - L - R) / WEEKS.length, x = (i: number) => L + step * i + step / 2, y = (v: number) => T + (Hh - T - Bm) * (1 - v / max);
  const bw = Math.min(26, step - 10);
  return (
    <svg viewBox={`0 0 ${W} ${Hh}`} role="img" aria-label="Recorded call clicks and the three-source forecast for the 16 test weeks. The forecast stayed between about 0.9 and 1.9 clicks every week; it missed the six-click week of September 14 and over-forecast four zero weeks in October." className="block h-auto w-full">
      {[0, 2, 4, 6].map((v) => (
        <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke={GRID} strokeWidth="1" /><text x={L - 8} y={y(v) + 4} textAnchor="end" fontSize="12" fill={SUB}>{v}</text></g>
      ))}
      {RECORDED.map((v, i) => (
        <g key={i}>
          <rect x={x(i) - bw / 2} y={y(v)} width={bw} height={Math.max(0, y(0) - y(v))} rx="4" fill={i === 5 ? '#d4d4d8' : BAR}><title>{`Week of ${WEEKS[i]}: ${v} recorded, ${FORECAST[i].toFixed(2)} forecast`}</title></rect>
          {v === 0 && <rect x={x(i) - bw / 2} y={y(0) - 2} width={bw} height="2" fill={BAR}><title>{`Week of ${WEEKS[i]}: 0 recorded, ${FORECAST[i].toFixed(2)} forecast`}</title></rect>}
          {i % 2 === 0 && <text x={x(i)} y={Hh - 24} textAnchor="middle" fontSize="12" fill={SUB}>{WEEKS[i]}</text>}
        </g>
      ))}
      <polyline points={FORECAST.map((v, i) => `${x(i)},${y(v)}`).join(' ')} fill="none" stroke={OR} strokeWidth="2.5" strokeLinejoin="round" />
      {FORECAST.map((v, i) => <circle key={i} cx={x(i)} cy={y(v)} r="4.5" fill={OR} stroke="#18181b" strokeWidth="2"><title>{`Week of ${WEEKS[i]}: forecast ${v.toFixed(2)}`}</title></circle>)}
      <text x={x(5)} y={y(6) - 10} textAnchor="middle" fontSize="13" fontWeight="700" fill={INK}>6 recorded</text>
      <line x1={x(5) + 6} y1={y(1.52) - 7} x2={x(5) + 30} y2={y(3.35) + 6} stroke={SUB} strokeWidth="1" />
      <text x={x(5) + 34} y={y(3.35)} fontSize="13" fontWeight="700" fill={INK}>1.52 forecast</text>
      <line x1={x(8) - bw / 2} x2={x(11) + bw / 2} y1={y(2.55)} y2={y(2.55)} stroke={SUB} strokeWidth="1" />
      <text x={(x(8) + x(11)) / 2} y={y(2.55) - 8} textAnchor="middle" fontSize="13" fontWeight="700" fill={INK}>Four weeks at zero</text>
      <text x={L} y={14} fontSize="12" fill={SUB}>Call-button clicks per week</text>
      <text x={W - R} y={Hh - 6} textAnchor="end" fontSize="12" fill={SUB}>Week beginning, 2026</text>
    </svg>
  );
}

/** How far each forecast was from the week it predicted: over in orange above the line, under in blue below. */
function MissChart() {
  const W = 760, Hh = 300, L = 40, R = 12, T = 22, Bm = 40, lo = -5, hi = 2;
  const step = (W - L - R) / WEEKS.length, x = (i: number) => L + step * i + step / 2, y = (v: number) => T + (Hh - T - Bm) * ((hi - v) / (hi - lo));
  const bw = Math.min(26, step - 10), miss = FORECAST.map((f, i) => f - RECORDED[i]);
  return (
    <svg viewBox={`0 0 ${W} ${Hh}`} role="img" aria-label="Forecast minus recorded clicks for each of the 16 weeks. The largest miss is the week of September 14, 4.48 clicks under. The four October weeks are each about one to one and a half clicks over." className="block h-auto w-full">
      {[-4, -2, 0, 2].map((v) => (
        <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke={v === 0 ? '#52525b' : GRID} strokeWidth="1" /><text x={L - 8} y={y(v) + 4} textAnchor="end" fontSize="12" fill={SUB}>{v > 0 ? '+' + v : v}</text></g>
      ))}
      {miss.map((v, i) => (
        <g key={i}>
          <rect x={x(i) - bw / 2} y={v >= 0 ? y(v) : y(0) + 1} width={bw} height={Math.max(1.5, Math.abs(y(v) - y(0)) - 1)} rx="4" fill={v >= 0 ? OR : BLUE}><title>{`Week of ${WEEKS[i]}: forecast ${v >= 0 ? 'over' : 'under'} by ${Math.abs(v).toFixed(2)}`}</title></rect>
          {i % 2 === 0 && <text x={x(i)} y={Hh - 16} textAnchor="middle" fontSize="12" fill={SUB}>{WEEKS[i]}</text>}
        </g>
      ))}
      <text x={x(5) + bw / 2 + 8} y={y(-4.2)} fontSize="13" fontWeight="700" fill={INK}>4.48 under: the busiest week</text>
      <text x={(x(8) + x(11)) / 2} y={y(1.52) - 9} textAnchor="middle" fontSize="13" fontWeight="700" fill={INK}>4.76 over, across October</text>
    </svg>
  );
}

function MethodBars() {
  const max = 1.5;
  return (
    <div className="flex flex-col gap-3">
      {METHODS.map(([name, , miss]) => (
        <div key={name} className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className={`flex-[1_1_250px] text-sm ${miss === 1.04 ? 'font-bold text-[#f4f4f5]' : muted}`}>{name}</span>
          <span className="h-6 flex-[2_1_260px] overflow-hidden rounded-[5px] bg-[#27272a]"><span className="block h-full rounded-[5px]" style={{ width: (miss / max) * 100 + '%', background: miss === 1.04 ? OR : BAR }} /></span>
          <span className={`${mono} w-[52px] text-right text-sm font-bold`}>{miss.toFixed(2)}</span>
        </div>
      ))}
    </div>
  );
}

/** The 24 November grid as counts: 25 searches sorted by what the firm earned at each. Not a map. */
function GridCounts() {
  const kinds = [...Array(17).fill('both'), ...Array(4).fill('cited'), ...Array(4).fill('none')] as ('both' | 'cited' | 'none')[];
  const sw = (k: string) => (k === 'both' ? 'bg-[#FF6A28]' : k === 'cited' ? 'border-2 border-[#FF6A28] bg-[#FF6A28]/15' : 'bg-[#3f3f46]');
  return (
    <div className="flex flex-wrap items-center gap-x-8 gap-y-5">
      <div role="img" aria-label="25 searches: 17 in the top three and cited in the AI answer, 4 cited in the AI answer only, 4 neither" className="grid grid-cols-5 gap-2">
        {kinds.map((k, i) => <span key={i} className={'h-7 w-7 rounded-md ' + sw(k)} />)}
      </div>
      <ul className={`flex flex-col gap-2.5 text-[15px] ${muted}`}>
        {([['both', '17', 'in the map pack’s top three, and cited in the AI answer'], ['cited', '4', 'cited in the AI answer, outside the top three'], ['none', '4', 'neither']] as const).map(([k, n, t]) => (
          <li key={k} className="flex items-center gap-3"><span aria-hidden="true" className={'h-4 w-4 flex-none rounded ' + sw(k)} /><span><span className={`${mono} font-bold text-[#f4f4f5]`}>{n}</span> {t}</span></li>
        ))}
      </ul>
    </div>
  );
}

const Tile = ({ n, t }: { n: string; t: string }) => (
  <div className={`flex-[1_1_150px] rounded-xl border ${line} bg-[#18181b] px-4 py-3.5`}><p className={`${mono} text-[26px] font-bold leading-none`}>{n}</p><p className={`mt-2 text-sm ${muted}`}>{t}</p></div>
);

export default function HuntingtonForecast() {
  return (
    <>
      <P>In the week of September 14, Google recorded six taps on the call button for Brandon J. Broderick’s Huntington office. Our model had forecast 1.52. It was the busiest week in our test, and the model barely moved.</P>
      <P>Zoom out to the full 16 weeks and the same forecast looks remarkably good. Add up the predictions and you get <B>20.97 clicks. Google recorded 21.</B> An agency reporting only the total could walk a client through that result and miss the most important thing about it.</P>

      <H2>Could we have seen a busy week coming?</H2>
      <P>We used Stakeout Search to pull 540 days of Google Business Profile history for the personal injury law firm’s office at 215 E. Main Street. From June 11, 2025 through December 2, 2026, the profile recorded 10,507 views, 226 website clicks and 97 taps on the call button. A tap is as far as this data follows the customer. Answered calls, consultations and signed cases would require intake records. See <A href="https://support.google.com/business/answer/9918094">Google’s metric definitions</A>.</P>
      <div className="mt-5 flex flex-wrap gap-3"><Tile n="540" t="days of profile history" /><Tile n="10,507" t="profile views" /><Tile n="226" t="website clicks" /><Tile n="97" t="taps on the call button" /></div>
      <P>We paired the profile with two sources for the <A href="https://www.brandonjbroderick.com/new-york/personal-injury-lawyer-huntington">Huntington office page</A>. Search Console supplied Google search impressions and clicks. GA4 supplied sessions that began on that page, across traffic sources. That gave us a question we could actually test. If more people had recently seen the office in search, visited its page or interacted with its profile, could we make a better estimate of next week’s call clicks?</P>
      <P>Each forecast used four weeks of activity ending on the Tuesday before the forecast week. We tested the final 16 complete Monday-to-Sunday weeks in order, using only earlier observations to fit each model. Two simple forecasts gave the models something to beat.</P>

      <H2>The office average was hard to beat</H2>
      <Fig title="FIG 1 // AVERAGE WEEKLY MISS, IN CLICKS (LOWER IS BETTER)" caption="The plain average of all earlier weeks had the smallest weekly miss of the four methods.">
        <MethodBars />
      </Fig>
      <div className="mt-5 overflow-x-auto">
        <table className={`${mono} w-full min-w-[520px] border-collapse text-[13px]`}>
          <thead><tr className={`border-b ${line} text-left ${dim}`}><th scope="col" className="py-2.5 pr-3 font-normal">Forecast method</th><th scope="col" className="px-3 py-2.5 text-right font-normal">Predicted clicks over 16 weeks</th><th scope="col" className="py-2.5 pl-3 text-right font-normal">Average weekly miss</th></tr></thead>
          <tbody>
            {METHODS.map(([name, total, miss]) => (
              <tr key={name} className={`border-b ${line}`}><td className="py-2.5 pr-3 font-sans text-[15px]">{name}</td><td className="px-3 py-2.5 text-right">{total}</td><td className={'py-2.5 pl-3 text-right' + (miss === 1.04 ? ' font-bold text-[#FF6A28]' : '')}>{miss.toFixed(2)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <P>The three-source model cut average weekly error by about 16% compared with the recent four-week average. Yet the longer-running office average missed by just 1.04 clicks per week, the smallest error of the four. Adding search impressions, organic clicks and page sessions to the profile model barely changed its weekly error.</P>

      <Fig title="FIG 2 // RECORDED CALL CLICKS AND THE THREE-SOURCE FORECAST" caption="Each bar is one week of recorded call-button clicks. The line is the forecast that used all three Google sources. The four October weeks sit at zero.">
        <Key items={[[BAR, 'Recorded call clicks', 'bar'], [OR, 'Three-source forecast', 'line']]} />
        <div className="mt-3"><WeeklyChart /></div>
      </Fig>
      <P>October shows how the total came out so close. For the four weeks beginning October 5, 12, 19 and 26, the office recorded zero call clicks. The model forecast a combined 4.76. Those extra clicks on paper almost canceled out its 4.48-click underestimate for the September peak. The two errors have very different implications for someone planning a week at the office.</P>
      <Fig title="FIG 3 // HOW FAR OFF EACH WEEK WAS (FORECAST MINUS RECORDED)" caption="Above the line the forecast ran over; below it, under. One large miss under and four small misses over add up to a total that looks nearly exact.">
        <Key items={[[OR, 'Forecast over', 'bar'], [BLUE, 'Forecast under', 'bar']]} />
        <div className="mt-3"><MissChart /></div>
      </Fig>

      <H2>What a map grid adds to the story</H2>
      <P>On November 24, Stakeout Search captured 25 mobile Google searches for “personal injury lawyer near me” on a grid centered in nearby Centerport. The firm appeared in the map pack’s top three at 17 points. Google showed an AI answer at all 25. Stakeout marked the business as cited in 21 of those answers, while its own website was cited at seven.</P>
      <Fig title="FIG 4 // THE NOVEMBER 24 GRID, BY WHAT THE FIRM EARNED AT EACH POINT" caption="Counts from the scan, sorted by outcome. This is not a map of where the points were.">
        <GridCounts />
      </Fig>
      <P>The individual search results explain why the distinction matters. All 17 top-three points also had an AI citation for the business. At four of the remaining eight points, it still earned that citation. One was in Commack, where the scan returned no map rank for the firm. A map-only report would have missed the firm’s appearance there.</P>
      <P>The Huntington profile recorded one call click that entire week. Google’s daily totals cannot tie that tap to Commack, a particular query or an AI answer. The available scans covered November 19 through December 4 and varied by keyword and grid. They document what a searcher could see in those places. A consistent series of repeat scans would let us test whether changes in visibility improve a future forecast.</P>

      <H2>What we would put in the client report</H2>
      <P>For December 7–13, the office’s long-run average projects <B>1.21 call clicks</B> and the three-source model projects <B>0.94</B>. We’d report that as “about one tap on the profile’s phone button.” We’d show the September spike and the October zeros beside it so the client can see what a weekly estimate leaves out.</P>
      <P>For this office, the most informative reporting pairs an ordinary weekly benchmark for call clicks with a specific search result showing where the firm appeared. If the question changes to “Which searches brought in signed cases?”, the next dataset to connect is the firm’s call tracking and intake history.</P>

      <section className={`mt-11 rounded-[14px] border ${line} bg-[#0c0c0e] px-6 pb-6 pt-1`}>
        <h2 className="mt-5 text-[22px] font-extrabold">How we ran the test</h2>
        <p className={`mt-3 text-[15px] leading-[1.65] ${muted}`}>We retrieved the data on December 4, 2026. The common daily window ran from August 11, 2025 through December 1, 2026. Daily GA4 session rows counted sessions by date, with unreturned dates treated as zero. Both website reports used a landing-page or page-URL filter containing the Huntington office path. The analysis covers one office.</p>
        <p className={`mt-3 text-[15px] leading-[1.65] ${muted}`}>The first eligible forecast week began September 15, 2025, after the initial 28-day observation window. We used 63 complete target weeks in all. The last 16 ran from August 10 through November 29, 2026. Each forecast used an expanding training window ending with the last complete target week available by its Tuesday cutoff. This simulates the reporting delay using data retrieved in December. Historic revisions may differ from figures visible at the time.</p>
        <p className={`mt-3 text-[15px] leading-[1.65] ${muted}`}>Both fitted models used regularized Poisson regression with training-set standardization and a fixed L2 penalty (alpha = 1). The profile model used prior 28-day sums of call clicks, profile views, website clicks and direction requests. The three-source model added page impressions, search clicks and GA4 landing sessions. We scored mean absolute error, so a one-click overestimate and a one-click underestimate count equally. Sixteen test weeks at a single low-volume office are too few to establish a reliable advantage of a few hundredths of a click.</p>
      </section>
    </>
  );
}

/** The hub's lead card: the 16 weeks in miniature. */
export function ForecastMini() {
  const W = 300, Hh = 150, step = W / WEEKS.length, y = (v: number) => 12 + (Hh - 24) * (1 - v / 7);
  return (
    <svg viewBox={`0 0 ${W} ${Hh}`} width="300" height="150" role="img" aria-label="Sixteen weeks of recorded call clicks as bars with the forecast as a line; the forecast misses the six-click peak" className="block h-auto max-w-full">
      {RECORDED.map((v, i) => <rect key={i} x={step * i + 3} y={y(v)} width={step - 6} height={Math.max(2, y(0) - y(v))} rx="2.5" fill={i === 5 ? '#d4d4d8' : BAR} />)}
      <polyline points={FORECAST.map((v, i) => `${step * i + step / 2},${y(v)}`).join(' ')} fill="none" stroke={OR} strokeWidth="2.5" strokeLinejoin="round" />
    </svg>
  );
}
