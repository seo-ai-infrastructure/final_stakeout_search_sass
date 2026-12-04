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

/** Poisson quantile: the smallest count whose cumulative probability reaches p, for a mean of lambda. */
function poissonQ(lambda: number, p: number) {
  let k = 0, term = Math.exp(-lambda), cum = term;
  while (cum < p && k < 50) { k += 1; term *= lambda / k; cum += term; }
  return k;
}
const RMSE = Math.sqrt(FORECAST.reduce((a, f, i) => a + (f - RECORDED[i]) ** 2, 0) / FORECAST.length);

/**
 * Two decks on one time axis. Top: running totals, where the gap that opens in September closes
 * across October. Bottom: each week's count against the forecast and the range a Poisson count
 * with that mean falls in 8 times out of 10.
 */
function TwoDeck() {
  const W = 760, L = 40, R = 14, T1 = 30, B1 = 200, T2 = 250, B2 = 410, Hh = 452;
  const step = (W - L - R) / WEEKS.length, x = (i: number) => L + step * i + step / 2;
  const cumA = RECORDED.reduce<number[]>((a, v) => [...a, (a[a.length - 1] ?? 0) + v], []);
  const cumF = FORECAST.reduce<number[]>((a, v) => [...a, (a[a.length - 1] ?? 0) + v], []);
  const y1 = (v: number) => T1 + (B1 - T1) * (1 - v / 22), y2 = (v: number) => T2 + (B2 - T2) * (1 - v / 7);
  const bw = Math.min(26, step - 10);
  // the recorded total as steps: flat through each week, jumping at its end
  const stepPath = cumA.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i) - step / 2},${y1(i === 0 ? 0 : cumA[i - 1])} L${x(i) - step / 2},${y1(v)} L${x(i) + step / 2},${y1(v)}`).join(' ');
  const gap = `M${x(0)},${y1(cumF[0])} ` + cumF.map((v, i) => `L${x(i)},${y1(v)}`).join(' ') + ' ' + [...cumA].map((v, i) => [x(i), y1(v)] as const).reverse().map(([a, b]) => `L${a},${b}`).join(' ') + ' Z';
  return (
    <svg viewBox={`0 0 ${W} ${Hh}`} role="img" aria-label="Top: running totals of recorded call clicks and the forecast over 16 weeks. Recorded clicks jump ahead in the week of September 14, the forecast catches up across four zero weeks in October, and the two end at 21 and 20.97. Bottom: weekly recorded clicks, the forecast, and the range a Poisson count with the forecast mean falls in 8 times out of 10. The six-click week sits far above that range." className="block h-auto w-full">
      <text x={L} y={14} fontSize="12" fill={SUB}>Running total of call clicks</text>
      {[0, 10, 20].map((v) => (<g key={v}><line x1={L} x2={W - R} y1={y1(v)} y2={y1(v)} stroke={GRID} /><text x={L - 8} y={y1(v) + 4} textAnchor="end" fontSize="12" fill={SUB}>{v}</text></g>))}
      <path d={gap} fill={OR} opacity="0.14" />
      <path d={stepPath} fill="none" stroke="#d4d4d8" strokeWidth="2.5" strokeLinejoin="round" />
      <polyline points={cumF.map((v, i) => `${x(i)},${y1(v)}`).join(' ')} fill="none" stroke={OR} strokeWidth="2.5" strokeLinejoin="round" />
      <text x={x(15) + 2} y={y1(21) - 9} textAnchor="end" fontSize="13" fontWeight="700" fill={INK}>21 recorded · 20.97 forecast</text>
      <line x1={x(5) + step / 2 + 4} x2={x(5) + step / 2 + 4} y1={y1(cumA[5])} y2={y1(cumF[5])} stroke={SUB} />
      <text x={x(5) + step / 2 + 10} y={(y1(cumA[5]) + y1(cumF[5])) / 2 - 3} fontSize="13" fontWeight="700" fill={INK}>Gap opens: 4.48 under</text>
      <text x={x(9) + step / 2} y={y1(cumF[9]) + 34} textAnchor="middle" fontSize="13" fontWeight="700" fill={INK}>Gap closes: 4.76 over</text>
      <text x={x(9) + step / 2} y={y1(cumF[9]) + 50} textAnchor="middle" fontSize="12" fill={SUB}>four zero weeks</text>

      <text x={L} y={T2 - 16} fontSize="12" fill={SUB}>Call clicks per week</text>
      {[0, 2, 4, 6].map((v) => (<g key={v}><line x1={L} x2={W - R} y1={y2(v)} y2={y2(v)} stroke={GRID} /><text x={L - 8} y={y2(v) + 4} textAnchor="end" fontSize="12" fill={SUB}>{v}</text></g>))}
      {FORECAST.map((f, i) => { const lo = poissonQ(f, 0.1), hi = poissonQ(f, 0.9); return <rect key={i} x={x(i) - step / 2} y={y2(hi)} width={step} height={y2(lo) - y2(hi)} fill={OR} opacity="0.16"><title>{`Week of ${WEEKS[i]}: 8 in 10 weeks with this forecast would record ${lo} to ${hi}`}</title></rect>; })}
      {RECORDED.map((v, i) => (
        <g key={i}>
          <rect x={x(i) - bw / 2} y={v ? y2(v) : y2(0) - 2} width={bw} height={v ? y2(0) - y2(v) : 2} rx={v ? 4 : 0} fill={i === 5 ? '#d4d4d8' : BAR}><title>{`Week of ${WEEKS[i]}: ${v} recorded, ${FORECAST[i].toFixed(2)} forecast`}</title></rect>
          {i % 2 === 0 && <text x={x(i)} y={B2 + 20} textAnchor="middle" fontSize="12" fill={SUB}>{WEEKS[i]}</text>}
        </g>
      ))}
      <polyline points={FORECAST.map((v, i) => `${x(i)},${y2(v)}`).join(' ')} fill="none" stroke={OR} strokeWidth="2.5" strokeLinejoin="round" />
      {FORECAST.map((v, i) => <circle key={i} cx={x(i)} cy={y2(v)} r="4" fill={OR} stroke="#18181b" strokeWidth="2" />)}
      <text x={x(5) + bw / 2 + 8} y={y2(6) + 12} fontSize="13" fontWeight="700" fill={INK}>6 recorded, against a range of 0 to 3</text>
      <text x={W - R} y={Hh - 6} textAnchor="end" fontSize="12" fill={SUB}>Week beginning, 2026</text>
    </svg>
  );
}

/** How each forecast was made, for three of the sixteen test weeks: only earlier data, with a gap before the week forecast. */
function WalkForward() {
  const W = 760, L = 96, R = 14, rowH = 46, T = 30, total = 69; // weeks from 11 Aug 2025
  const x = (wk: number) => L + ((W - L - R) * wk) / total;
  const folds: [string, number][] = [['Test week 1', 52], ['Test week 6', 57], ['Test week 16', 67]];
  const months: [string, number][] = [['Sep 2025', 3], ['Dec', 16], ['Mar 2026', 29], ['Jun', 42], ['Sep', 55], ['Nov', 64]];
  return (
    <svg viewBox={`0 0 ${W} ${T + rowH * 3 + 34}`} role="img" aria-label="Three of the sixteen test weeks. For each, the model is fitted on every earlier week since September 15, 2025; its inputs are the 28 days ending on the Tuesday before the test week; then a five-day gap; then the seven-day week being forecast. The training history grows with each test week." className="block h-auto w-full">
      <defs><pattern id="wf-gap" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="#18181b" /><line x1="0" y1="0" x2="0" y2="6" stroke="#a1a1aa" strokeWidth="2" /></pattern></defs>
      {months.map(([m, wk]) => (<g key={m}><line x1={x(wk)} x2={x(wk)} y1={T - 6} y2={T + rowH * 3} stroke={GRID} /><text x={x(wk)} y={T - 12} textAnchor="middle" fontSize="12" fill={SUB}>{m}</text></g>))}
      {folds.map(([name, t], r) => {
        const y = T + r * rowH + 6;
        return (
          <g key={name}>
            <text x={L - 10} y={y + 15} textAnchor="end" fontSize="13" fontWeight="700" fill={INK}>{name}</text>
            <text x={L - 10} y={y + 30} textAnchor="end" fontSize="11" fill={SUB}>{WEEKS[t - 52]}</text>
            <rect x={x(5)} y={y} width={x(t - 1) - x(5)} height="14" rx="3" fill="#52525b"><title>Training history: every earlier target week</title></rect>
            <rect x={x(t - 4.7)} y={y + 18} width={x(t - 0.7) - x(t - 4.7)} height="14" rx="3" fill={BLUE}><title>Inputs: the 28 days ending on the Tuesday before</title></rect>
            <rect x={x(t - 0.7)} y={y + 18} width={x(t) - x(t - 0.7)} height="14" fill="url(#wf-gap)"><title>Gap: five days between the cutoff and the week forecast</title></rect>
            <rect x={x(t)} y={y} width={x(t + 1) - x(t)} height="32" rx="3" fill={OR}><title>The week being forecast</title></rect>
          </g>
        );
      })}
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

/** The 24 November scan as it was laid out: five rows, five columns, the firm's map rank at each point (none: no rank returned). */
const GRID_RANK: (number | null)[][] = [[2, 1, 1, 1, 1], [1, 1, 1, 2, 2], [3, 1, 1, 1, 2], [null, 6, 2, 2, 8], [null, null, null, null, null]];
const GRID_CITED: boolean[][] = [[true, true, true, true, true], [true, true, true, true, true], [true, true, true, true, true], [false, true, true, true, false], [false, true, false, true, true]];
function SpatialMatrix() {
  const kind = (r: number, c: number) => { const k = GRID_RANK[r][c]; return k !== null && k <= 3 ? 'both' : GRID_CITED[r][c] ? 'cited' : 'none'; };
  const sw = (k: string) => (k === 'both' ? 'bg-[#FF6A28] text-[#160a04]' : k === 'cited' ? 'border-2 border-[#FF6A28] bg-[#FF6A28]/15 text-[#f4f4f5]' : 'bg-[#3f3f46] text-[#d4d4d8]');
  const cell = `border ${line} px-3 py-2.5 text-right`;
  return (
    <div className="flex flex-wrap items-start gap-x-9 gap-y-6">
      <div>
        <div role="img" aria-label="The 5 by 5 grid. The top three rows are all in the map pack's top three and cited in the AI answer. In the fourth row the firm is unranked and not cited at the west end, ranked sixth but cited next to it, second at two points, and eighth and not cited at the east end. In the bottom row the firm has no map rank at any point, and is cited at three of the five, including Commack at the east end." className="grid grid-cols-5 gap-1.5">
          {GRID_RANK.flatMap((row, r) => row.map((k, c) => <span key={r + '-' + c} className={`${mono} flex h-11 w-11 items-center justify-center rounded-md text-sm font-bold ${sw(kind(r, c))}`}>{k ?? '–'}</span>))}
        </div>
        <p className={`${mono} mt-2 text-[11px] ${dim}`}>North at the top · number = map rank · – = no rank returned · bottom right: Commack</p>
      </div>
      <div className="min-w-0 flex-[1_1_300px]">
        <ul className={`flex flex-col gap-2 text-[15px] ${muted}`}>
          {([['both', '17', 'top three in the map pack, and cited in the AI answer'], ['cited', '4', 'outside the top three, still cited in the AI answer'], ['none', '4', 'outside the top three, not cited']] as const).map(([k, n, t]) => (
            <li key={k} className="flex items-center gap-3"><span aria-hidden="true" className={'h-4 w-4 flex-none rounded ' + sw(k).split(' text-')[0]} /><span><span className={`${mono} font-bold text-[#f4f4f5]`}>{n}</span> {t}</span></li>
          ))}
        </ul>
        <table className={`${mono} mt-4 w-full border-collapse text-[13px]`}>
          <thead><tr className={dim}><th scope="col" className={`border ${line} px-3 py-2.5 text-left font-normal`}>Map pack</th><th scope="col" className={cell + ' font-normal'}>Cited in AI answer</th><th scope="col" className={cell + ' font-normal'}>Not cited</th><th scope="col" className={cell + ' font-normal'}>Share cited</th></tr></thead>
          <tbody>
            <tr><th scope="row" className={`border ${line} px-3 py-2.5 text-left font-sans text-[15px] font-normal`}>Top three</th><td className={cell}>17</td><td className={cell}>0</td><td className={cell + ' font-bold text-[#FF6A28]'}>17 of 17</td></tr>
            <tr><th scope="row" className={`border ${line} px-3 py-2.5 text-left font-sans text-[15px] font-normal`}>Outside the top three</th><td className={cell}>4</td><td className={cell}>4</td><td className={cell + ' font-bold text-[#FF6A28]'}>4 of 8</td></tr>
          </tbody>
        </table>
      </div>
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
      <Fig title="FIG 1 // HOW EACH FORECAST WAS MADE: ONLY EARLIER DATA, WITH A GAP" caption="Three of the 16 test weeks. The training history grows with each one. Nothing from the week being forecast, or the five days before it, reaches the model.">
        <Key items={[['#52525b', 'Training history', 'bar'], [BLUE, '28 days of inputs', 'bar'], ['#a1a1aa', 'Gap after the Tuesday cutoff', 'bar'], [OR, 'Week forecast', 'bar']]} />
        <div className="mt-3"><WalkForward /></div>
      </Fig>

      <H2>The office average was hard to beat</H2>
      <Fig title="FIG 2 // AVERAGE WEEKLY MISS, IN CLICKS (LOWER IS BETTER)" caption="The plain average of all earlier weeks had the smallest weekly miss of the four methods.">
        <MethodBars />
      </Fig>
      <div className="mt-5 overflow-x-auto">
        <table className={`${mono} w-full min-w-[520px] border-collapse text-[13px]`}>
          <thead><tr className={`border-b ${line} text-left ${dim}`}><th scope="col" className="py-2.5 pr-3 font-normal">Forecast method</th><th scope="col" className="px-3 py-2.5 text-right font-normal">Predicted clicks over 16 weeks</th><th scope="col" className="px-3 py-2.5 text-right font-normal">Total against 21 recorded</th><th scope="col" className="py-2.5 pl-3 text-right font-normal">Average weekly miss</th></tr></thead>
          <tbody>
            {METHODS.map(([name, total, miss]) => (
              <tr key={name} className={`border-b ${line}`}><td className="py-2.5 pr-3 font-sans text-[15px]">{name}</td><td className="px-3 py-2.5 text-right">{total}</td><td className="px-3 py-2.5 text-right">{(Number(total) - 21 >= 0 ? '+' : '−') + Math.abs(Number(total) - 21).toFixed(2)}</td><td className={'py-2.5 pl-3 text-right' + (miss === 1.04 ? ' font-bold text-[#FF6A28]' : '')}>{miss.toFixed(2)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <P>The three-source model cut average weekly error by about 16% compared with the recent four-week average. Yet the longer-running office average missed by just 1.04 clicks per week, the smallest error of the four. Adding search impressions, organic clicks and page sessions to the profile model barely changed its weekly error.</P>

      <P>October shows how the total came out so close. For the four weeks beginning October 5, 12, 19 and 26, the office recorded zero call clicks. The model forecast a combined 4.76. Those extra clicks on paper almost canceled out its 4.48-click underestimate for the September peak. The two errors have very different implications for someone planning a week at the office.</P>
      <Fig title="FIG 3 // THE TOTAL CONVERGES WHILE THE WEEKS DO NOT" caption="Top: running totals. The shaded gap opens in the week of September 14 and closes across October. Bottom: each week against the forecast. The shaded band is the range a Poisson count with that forecast as its mean falls in 8 times out of 10.">
        <Key items={[['#d4d4d8', 'Recorded call clicks', 'bar'], [OR, 'Three-source forecast', 'line'], ['rgba(255,106,40,0.35)', 'Top: gap between the totals. Bottom: the 8-in-10 range', 'bar']]} />
        <div className="mt-3"><TwoDeck /></div>
      </Fig>
      <P>The band puts a number on the September miss. With a forecast of 1.52, a week of six or more taps had roughly a 0.5% chance under the model’s own Poisson assumption. Squaring the misses before averaging them, which weights one large miss more heavily than several small ones, puts the three-source model’s typical weekly error at about {RMSE.toFixed(2)} clicks, against {(1.12).toFixed(2)} when every miss counts the same.</P>
      <P>This is a low-count series. The 16 test weeks averaged 1.31 call clicks, and five of them recorded none. A forecast that sits near the average will total well and still say little about any one week.</P>

      <H2>What a map grid adds to the story</H2>
      <P>On November 24, Stakeout Search captured 25 mobile Google searches for “personal injury lawyer near me” on a grid centered in nearby Centerport. The firm appeared in the map pack’s top three at 17 points. Google showed an AI answer at all 25. Stakeout marked the business as cited in 21 of those answers, while its own website was cited at seven.</P>
      <Fig title="FIG 4 // THE NOVEMBER 24 GRID: MAP RANK AND AI CITATION AT EACH POINT" caption="The 25 points as scanned. Every top-three point was also cited. Half of the points outside the top three were cited anyway, including three where the scan returned no map rank at all.">
        <SpatialMatrix />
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
        <p className={`mt-3 text-[15px] leading-[1.65] ${muted}`}>Both fitted models used regularized Poisson regression with training-set standardization and a fixed L2 penalty (alpha = 1): the forecast for a week is exp(β₀ + x·β), where x is the standardized 28-day sums and β is fitted by penalized likelihood on earlier weeks only. The profile model used prior 28-day sums of call clicks, profile views, website clicks and direction requests. The three-source model added page impressions, search clicks and GA4 landing sessions. We scored mean absolute error, so a one-click overestimate and a one-click underestimate count equally. Sixteen test weeks at a single low-volume office are too few to establish a reliable advantage of a few hundredths of a click.</p>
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
