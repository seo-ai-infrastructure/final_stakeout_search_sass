// A slot belongs to a scan. An account with one grid can use the whole fleet.
export const PHONE_SCANS_PER_FLEET = 3;
export const PHONE_SCANS_PER_ACCOUNT = 2;

export type RouteScan = {
  id: string;
  userId: string;
  targetType: string;
  speed: string;
  createdAt: Date;
  runAt: Date | null;
  dispatchedAt: Date | null;
  status: string;
};

function byArrival(a: RouteScan, b: RouteScan) {
  return (a.runAt ?? a.createdAt).getTime() - (b.runAt ?? b.createdAt).getTime()
    || a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id);
}

// Keep running grids. Refill individual slots on each dispatch, without
// waiting for the other grids to finish or displacing them for new arrivals.
export function admissions<T extends RouteScan>(scans: readonly T[]) {
  const active: T[] = [];
  const parked: T[] = [];
  const counts = new Map<string, number>();
  const immediate: T[] = [];
  const scheduled: T[] = [];
  let phoneScans = 0;
  function admit(s: T) {
    const n = counts.get(s.userId) ?? 0;
    if (phoneScans >= PHONE_SCANS_PER_FLEET || n >= PHONE_SCANS_PER_ACCOUNT) return false;
    counts.set(s.userId, n + 1);
    phoneScans++;
    active.push(s);
    return true;
  }
  const candidates = scans.filter(s => s.status === 'RUNNING' || s.status === 'QUEUED');
  candidates.sort((a, b) => {
    const running = Number(b.status === 'RUNNING') - Number(a.status === 'RUNNING');
    if (running) return running;
    if (a.status === 'RUNNING') {
      return (a.dispatchedAt ?? a.createdAt).getTime() - (b.dispatchedAt ?? b.createdAt).getTime()
        || byArrival(a, b);
    }
    return Number(a.speed === 'scheduled') - Number(b.speed === 'scheduled') || byArrival(a, b);
  });
  for (const s of candidates) {
    if (s.targetType === 'desktop_aimode') {
      active.push(s);
    } else if (s.status === 'RUNNING') {
      if (!admit(s)) parked.push(s);
    } else {
      (s.speed === 'scheduled' ? scheduled : immediate).push(s);
    }
  }
  // Within a service level, give each account its first slot before
  // awarding seconds. Both passes keep the original arrival order.
  for (const queue of [immediate, scheduled]) {
    const seconds: T[] = [];
    for (const s of queue) {
      if (phoneScans >= PHONE_SCANS_PER_FLEET) break;
      if (counts.has(s.userId)) seconds.push(s);
      else admit(s);
    }
    for (const s of seconds) {
      if (phoneScans >= PHONE_SCANS_PER_FLEET) break;
      admit(s);
    }
  }
  return { active, parked };
}

type Point = { id: string; scanId: string };
type Grid<T> = { load: number; delayed: number; todo: T[]; index: number };
type Owner<T> = { userId: string; load: number; grids: Grid<T>[] };

export type Inventory = {
  busy: ReadonlySet<string>;
  delayed: ReadonlySet<string>;
  width: number;
  ready: number;
};

// Top up one waiting wave. Existing jobs count toward the owner's share.
// Rotate ties so even a one-phone fleet serves accounts in turn.
export function planWave<T extends Point>(
  admitted: readonly Pick<RouteScan, 'id' | 'userId'>[],
  pending: readonly T[],
  inventory: Inventory,
  lastServed: ReadonlyMap<string, number>,
): T[] {
  const room = inventory.width - inventory.ready;
  if (room <= 0) return [];
  const owners = new Map<string, Owner<T>>();
  const grids = new Map<string, { owner: Owner<T>; grid: Grid<T> }>();
  for (const s of admitted) {
    const owner: Owner<T> = owners.get(s.userId) ?? { userId: s.userId, load: 0, grids: [] };
    const grid: Grid<T> = { load: 0, delayed: 0, todo: [], index: 0 };
    owner.grids.push(grid);
    owners.set(s.userId, owner);
    grids.set(s.id, { owner, grid });
  }
  for (const p of pending) {
    const entry = grids.get(p.scanId);
    if (!entry) continue;
    if (inventory.busy.has(p.id)) {
      entry.owner.load++;
      entry.grid.load++;
    } else if (inventory.delayed.has(p.id)) {
      entry.grid.delayed++;
    } else {
      entry.grid.todo.push(p);
    }
  }
  // During a regional outage avoid sending the entire grid to Redis to retry.
  // Backoff in one grid must not prevent a different grid from making progress.
  const available = (g: Grid<T>) => g.index < g.todo.length && g.delayed + g.index < inventory.width;
  const turn = new Map(lastServed);
  let clock = 0;
  for (const t of turn.values()) clock = Math.max(clock, t);
  const wave: T[] = [];
  while (wave.length < room) {
    let selected: Owner<T> | undefined;
    for (const owner of owners.values()) {
      if (!owner.grids.some(available)) continue;
      if (!selected || owner.load < selected.load ||
        (owner.load === selected.load && (turn.get(owner.userId) ?? 0) < (turn.get(selected.userId) ?? 0))) {
        selected = owner;
      }
    }
    if (!selected) break;
    // Stable ties favor the older grid and preserve each grid's point order.
    const next = selected.grids.filter(available).sort((a, b) => a.load - b.load)[0];
    wave.push(next.todo[next.index++]);
    next.load++;
    selected.load++;
    turn.set(selected.userId, ++clock);
  }
  return wave;
}
