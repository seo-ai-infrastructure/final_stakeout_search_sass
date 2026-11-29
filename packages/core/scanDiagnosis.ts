/**
 * A scan read for someone who has to act on it: where the business is strong and weak by compass
 * direction and by distance from its centre, and which other business is first where it is not in
 * the top three. Works on any layout (a grid, a circle, rings, hand-placed points), since it goes
 * by where each point is, not by its row and column.
 */
export type DiagPoint = { lat: number; lng: number; status: string; rank: number | null; /** No map pack on the page: there is no local rank to judge. */ noLocal?: boolean; /** The first businesses on the page, in order. */ first?: string[] | null };
type Tally = { points: number; inTop3: number; notFound: number; averageRank: number | null };
export type Diagnosis = {
  summary: string;
  byDirection: ({ direction: string } & Tally)[];
  byDistance: ({ band: string } & Tally)[];
  weakest: { direction?: string; distance?: string } | null;
  firstWhereYouAreNot: { name: string; atPoints: number; mostly: string | null }[];
};

const DIRS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
const R = Math.PI / 180;
const milesBetween = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const h = Math.sin(((b.lat - a.lat) * R) / 2) ** 2 + Math.cos(a.lat * R) * Math.cos(b.lat * R) * Math.sin(((b.lng - a.lng) * R) / 2) ** 2;
  return 2 * 3958.8 * Math.asin(Math.min(1, Math.sqrt(h)));
};
const directionOf = (c: { lat: number; lng: number }, p: { lat: number; lng: number }) => {
  const y = Math.sin((p.lng - c.lng) * R) * Math.cos(p.lat * R);
  const x = Math.cos(c.lat * R) * Math.sin(p.lat * R) - Math.sin(c.lat * R) * Math.cos(p.lat * R) * Math.cos((p.lng - c.lng) * R);
  return DIRS[Math.round((((Math.atan2(y, x) / R) + 360) % 360) / 45) % 8];
};
const same = (a: string, b: string) => { const n = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); return Boolean(n(a)) && (n(a) === n(b) || n(a).includes(n(b)) || n(b).includes(n(a))); };
const tally = (ps: DiagPoint[]): Tally => {
  const ranked = ps.filter((p) => p.rank !== null);
  return { points: ps.length, inTop3: ranked.filter((p) => (p.rank as number) <= 3).length, notFound: ps.length - ranked.length, averageRank: ranked.length ? Math.round((ranked.reduce((n, p) => n + (p.rank as number), 0) / ranked.length) * 10) / 10 : null };
};
/** How weak a group is: the share of its points outside the top three, with a group of one or two points counted for less. */
const weakness = (t: Tally) => (t.points ? ((t.points - t.inTop3) / t.points) * Math.min(1, t.points / 3) : 0);
const miles = (m: number) => (Math.round(m * 10) / 10).toFixed(1).replace(/\.0$/, '') + ' mi';

export function scanDiagnosis(centre: { lat: number; lng: number }, points: DiagPoint[], business: string): Diagnosis | null {
  // Only points that finished and had local results can say anything about local rank.
  const ps = points.filter((p) => p.status === 'COMPLETED' && !p.noLocal && Number.isFinite(p.lat) && Number.isFinite(p.lng));
  if (ps.length < 4) return null;
  const at = ps.map((p) => ({ p, miles: milesBetween(centre, p) }));
  const far = Math.max(...at.map((x) => x.miles));
  if (!(far > 0)) return null;
  // The point the business sits on has no direction.
  const placed = at.map((x) => ({ ...x, dir: x.miles < far * 0.08 ? 'centre' : directionOf(centre, x.p) }));
  const byDirection = DIRS.map((d) => ({ direction: d, ...tally(placed.filter((x) => x.dir === d).map((x) => x.p)) })).filter((t) => t.points);
  const cuts = [far / 3, (far * 2) / 3];
  const bands = [
    { band: 'within ' + miles(cuts[0]), in: (m: number) => m <= cuts[0] + 1e-9 },
    { band: miles(cuts[0]) + ' to ' + miles(cuts[1]), in: (m: number) => m > cuts[0] + 1e-9 && m <= cuts[1] + 1e-9 },
    { band: 'beyond ' + miles(cuts[1]), in: (m: number) => m > cuts[1] + 1e-9 },
  ];
  const byDistance = bands.map((b) => ({ band: b.band, ...tally(placed.filter((x) => b.in(x.miles)).map((x) => x.p)) })).filter((t) => t.points);

  const all = tally(ps);
  const outside = placed.filter((x) => x.p.rank === null || x.p.rank > 3);
  const worst = <T extends Tally>(rows: T[]) => { const w = [...rows].sort((a, b) => weakness(b) - weakness(a))[0]; return w && weakness(w) > 0 && weakness(w) >= ((all.points - all.inTop3) / all.points) * 1.25 ? w : null; };
  const wDir = worst(byDirection), wDist = worst(byDistance);

  // Who is first on the page where this business is not in the top three, and in which direction mostly.
  const firsts = new Map<string, { n: number; dirs: Map<string, number> }>();
  for (const x of outside) {
    const name = (x.p.first ?? []).find((n) => typeof n === 'string' && n.trim() && !same(n, business));
    if (!name) continue;
    const row = firsts.get(name) ?? { n: 0, dirs: new Map<string, number>() };
    row.n++; row.dirs.set(x.dir, (row.dirs.get(x.dir) ?? 0) + 1);
    firsts.set(name, row);
  }
  const firstWhereYouAreNot = [...firsts.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 4).map(([name, r]) => {
    const top = [...r.dirs.entries()].sort((a, b) => b[1] - a[1])[0];
    return { name, atPoints: r.n, mostly: top && top[0] !== 'centre' && top[1] >= Math.max(2, r.n / 2) ? top[0] : null };
  });

  const say: string[] = [];
  say.push(all.inTop3 === all.points ? `In the top 3 at all ${all.points} points.` : `In the top 3 at ${all.inTop3} of ${all.points} points${all.notFound ? `, not found at ${all.notFound}` : ''}.`);
  if (wDir) say.push(`Weakest to the ${wDir.direction}: ${wDir.points - wDir.inTop3} of ${wDir.points} points there are outside the top 3${wDir.notFound ? ` (${wDir.notFound} not found)` : ''}.`);
  if (wDist) say.push(`By distance, weakest ${wDist.band} from the centre: ${wDist.points - wDist.inTop3} of ${wDist.points} points outside the top 3.`);
  if (outside.length && !wDir && !wDist) say.push('The weak points are spread out, with no one direction or distance standing out.');
  if (firstWhereYouAreNot[0]) say.push(`Where it is outside the top 3, ${firstWhereYouAreNot[0].name} is first at ${firstWhereYouAreNot[0].atPoints} point${firstWhereYouAreNot[0].atPoints === 1 ? '' : 's'}${firstWhereYouAreNot[0].mostly ? ', mostly to the ' + firstWhereYouAreNot[0].mostly : ''}.`);
  return { summary: say.join(' '), byDirection, byDistance, weakest: wDir || wDist ? { ...(wDir ? { direction: wDir.direction } : {}), ...(wDist ? { distance: wDist.band } : {}) } : null, firstWhereYouAreNot };
}
