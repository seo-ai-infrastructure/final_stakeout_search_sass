/**
 * A first look at a website from Search Console alone, for an account that has connected Google
 * and nothing else: how the last 28 days went against the 28 before, the searches one push from
 * the top, what is losing clicks, what is shown but not clicked, and what to fix first.
 */
export type LookRow = { key: string; /** clicks */ a: number; /** times shown */ b: number; /** average position */ c: number | null; /** click rate, % */ d?: number | null; wasA?: number | null; wasB?: number | null };
type Totals = { a: number; b: number; c: number | null };

const pct = (now: number, was: number) => (was > 0 ? Math.round(((now - was) / was) * 100) : null);
const short = (r: LookRow) => ({ ...(r.key.startsWith('http') ? { page: r.key } : { search: r.key }), clicks: r.a, shown: r.b, position: r.c, ...(typeof r.wasA === 'number' ? { clicksBefore: r.wasA } : {}) });

export function firstLook(o: { recent: Totals; before: Totals; queries: LookRow[]; pages: LookRow[] }) {
  // Enough times shown to matter: a tenth of what the busiest search gets, and never fewer than 20.
  const busiest = Math.max(0, ...o.queries.map((r) => r.b));
  const floor = Math.max(20, Math.round(busiest / 10));
  const closeToTheTop = o.queries.filter((r) => r.c !== null && r.c > 3 && r.c <= 15 && r.b >= floor).sort((x, y) => y.b - x.b).slice(0, 6);
  const shownNotClicked = o.queries.filter((r) => r.c !== null && r.c <= 3 && r.b >= floor && r.a / Math.max(1, r.b) < 0.02).sort((x, y) => y.b - x.b).slice(0, 4);
  const lost = (rows: LookRow[]) => rows.filter((r) => typeof r.wasA === 'number' && r.wasA - r.a >= 3 && r.a <= r.wasA * 0.75).sort((x, y) => (y.wasA as number) - y.a - ((x.wasA as number) - x.a)).slice(0, 5);
  const losingSearches = lost(o.queries), losingPages = lost(o.pages);
  const clicks = pct(o.recent.a, o.before.a);

  const fix: string[] = [];
  if (losingPages[0]) fix.push(`${losingPages[0].key} lost the most clicks (${losingPages[0].wasA} down to ${losingPages[0].a}). Run inspect_url on it to see whether Google still has it indexed, then search_console with page set to it to see which searches fell.`);
  if (closeToTheTop[0]) fix.push(`“${closeToTheTop[0].key}” is shown ${closeToTheTop[0].b} times at position ${closeToTheTop[0].c}: close enough that a stronger page for it should move it into the top three. Use search_console with by2 "page" to see which page ranks for it.`);
  if (shownNotClicked[0]) fix.push(`“${shownNotClicked[0].key}” is in the top three (position ${shownNotClicked[0].c}) but almost nobody clicks. The title and description Google shows for that page are the first thing to rewrite.`);
  if (!fix.length) fix.push(o.queries.length ? 'Nothing stands out as broken: no page or search lost a meaningful number of clicks, and nothing with real demand sits just outside the top three.' : 'Search Console has no searches for this site in the last 28 days, so there is nothing to rank yet.');
  return {
    last28Days: { clicks: o.recent.a, shown: o.recent.b, averagePosition: o.recent.c },
    the28DaysBefore: { clicks: o.before.a, shown: o.before.b, averagePosition: o.before.c },
    clicksChange: clicks === null ? 'no clicks before to compare with' : (clicks > 0 ? '+' : '') + clicks + '%',
    topSearches: [...o.queries].sort((x, y) => y.a - x.a).slice(0, 8).map(short),
    closeToTheTop: closeToTheTop.map(short),
    losingSearches: losingSearches.map(short),
    losingPages: losingPages.map(short),
    shownButNotClicked: shownNotClicked.map(short),
    whatIdFixFirst: fix,
  };
}
