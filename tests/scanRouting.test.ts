import { test } from 'node:test';
import assert from 'node:assert/strict';
import { admissions, planWave, type RouteScan } from '../apps/worker/src/scanRouting.ts';

function scan(userId: string, n: number, extras: Partial<RouteScan> = {}): RouteScan {
  return { id: userId + n, userId, status: 'QUEUED', targetType: 'mobile_chrome', speed: 'now',
    createdAt: new Date(n), dispatchedAt: null, runAt: null, ...extras };
}
const points = (s: RouteScan, n: number) => Array.from({ length: n }, (_, i) => ({
  id: s.id + '-' + i, scanId: s.id,
}));
const inventory = (width: number, ready = 0, busy: string[] = [], delayed: string[] = []) =>
  ({ width, ready, busy: new Set(busy), delayed: new Set(delayed) });
const ids = (items: { id: string }[]) => items.map(s => s.id);

test('three grids across all phone surfaces, first slots before seconds, desktop exempt', () => {
  const a = Array.from({ length: 40 }, (_, i) => scan('a', i, { targetType: i ? 'mobile_chrome' : 'mobile_apple' }));
  assert.deepEqual(ids(admissions(a).active), ['a0', 'a1']);
  const { active } = admissions([...a.reverse(), scan('b', 5), scan('b', 4), scan('b', 3),
    scan('a', 51, { targetType: 'desktop_aimode' }), scan('c', 1, { targetType: 'mobile_conversation' }), scan('d', 4)]);
  assert.deepEqual(ids(active.filter(s => s.targetType !== 'desktop_aimode')), ['a0', 'c1', 'b3']);
  assert.ok(active.some(s => s.id === 'a51'));
});

test('one completion refills one slot while two other grids continue undisturbed', () => {
  const [a, b, c, d, e] = [scan('a', 1), scan('a', 2), scan('b', 3), scan('b', 4), scan('c', 5)];
  const batch = [a, b, c, d];
  const first = admissions(batch).active;
  assert.deepEqual(ids(first), ['a1', 'b3', 'a2']);
  for (const s of first) s.status = 'RUNNING';
  batch.push(e);
  assert.deepEqual(ids(admissions(batch).active).sort(), ['a1', 'a2', 'b3']);
  b.status = 'COMPLETED';
  assert.deepEqual(ids(admissions(batch).active), ['a1', 'b3', 'c5']);
  e.status = 'RUNNING';
  a.status = 'CANCELLED';
  assert.deepEqual(ids(admissions(batch).active), ['b3', 'c5', 'b4']);
});

test('legacy fleet excess is parked in dispatch order, leaving desktop work untouched', () => {
  const running = ['a', 'b', 'c', 'd', 'e'].map((owner, i) =>
    scan(owner, i, { status: 'RUNNING', dispatchedAt: new Date(5 - i) }));
  const desktop = scan('e', 8, { status: 'RUNNING', targetType: 'desktop_aimode' });
  const { active, parked } = admissions([...running, desktop, scan('f', 0)]);
  assert.deepEqual(ids(active), ['e4', 'd3', 'c2', 'e8']);
  assert.deepEqual(ids(parked), ['b1', 'a0']);
});

test('running slots are sticky and terminal or future scans cannot reserve one', () => {
  const live = scan('a', 6, { status: 'RUNNING', speed: 'scheduled' });
  const rerun = scan('a', 0, { dispatchedAt: new Date(1) });
  const other = scan('a', 7, { status: 'RUNNING' });
  const list = [live, other, rerun, scan('a', 3), scan('b', 4, { status: 'SCHEDULED' }),
    scan('b', 0, { status: 'PARTIAL' }), scan('b', 1, { status: 'FAILED' })];
  assert.deepEqual(ids(admissions(list).active), ['a6', 'a7']);
  live.status = 'COMPLETED';
  assert.deepEqual(ids(admissions(list).active), ['a7', 'a0']);
});

test('a legacy surplus goes back in line by original dispatch order without affecting others', () => {
  const scans = [4, 2, 3, 1].map(n => scan('a', n, { status: 'RUNNING', dispatchedAt: new Date(5 - n) }));
  const { active, parked } = admissions([...scans, scan('b', 1)]);
  assert.deepEqual(ids(active), ['a4', 'a3', 'b1']);
  assert.deepEqual(ids(parked), ['a2', 'a1']);
});

test('Scan Now precedes unstarted scheduled work, then FIFO by due time with stable ties', () => {
  const scheduled = [1, 2, 3].map(n => scan('a', n, { speed: 'scheduled', runAt: new Date(12 - n) }));
  assert.deepEqual(ids(admissions([...scheduled, scan('a', 12)]).active), ['a12', 'a3']);
  const later = scan('c', 0, { speed: 'scheduled' });
  assert.deepEqual(ids(admissions([later, scan('a', 2), scan('a', 1), scan('b', 3)]).active), ['a1', 'b3', 'a2']);
  const same = [4, 2, 3].map(n => scan('a', n, { createdAt: new Date(3) }));
  assert.deepEqual(ids(admissions(same).active), ['a2', 'a3']);
});

test('one grid can use every phone, and an incoming account gets the next free slots', () => {
  const a = scan('a', 1), b = scan('b', 1);
  const first = points(a, 50);
  const jobs = planWave([a], first, inventory(17), new Map());
  assert.deepEqual(jobs, first.slice(0, 17));
  assert.deepEqual(planWave([a, b], [...first, ...points(b, 4)], inventory(17, 15, ids(jobs)), new Map()), points(b, 2));
  assert.deepEqual(planWave([a], first, inventory(17, 17), new Map()), []);
});

test('accounts share openings evenly, then split across their oldest two scans', () => {
  const a = scan('a', 1), b = scan('a', 2), c = scan('b', 3);
  const scans = [a, b, c];
  const jobs = planWave(scans, scans.flatMap(s => points(s, 20)), inventory(8), new Map());
  assert.deepEqual(jobs.map(p => p.scanId), ['a1', 'b3', 'a2', 'b3', 'a1', 'b3', 'a2', 'b3']);
  const one = planWave(scans, scans.flatMap(s => points(s, 20)), inventory(1), new Map([['a', 2], ['b', 1]]));
  assert.equal(one[0].scanId, 'b3');
});

test('ignore non-admitted points, in-flight jobs and backoff without losing other capacity', () => {
  const a = scan('a', 1), b = scan('a', 2), c = scan('a', 3);
  const pending = [a, b, c].flatMap(s => points(s, 6));
  const jobs = planWave([a, b], pending, inventory(3, 0, ['a2-5'], ['a1-0', 'a1-1', 'a1-2', 'a2-2']), new Map());
  assert.deepEqual(ids(jobs), ['a2-0', 'a2-1']);
  const next = planWave([a, b], pending, inventory(4, 1, ['a1-0', 'a2-0'], ['a1-1']), new Map());
  assert.deepEqual(ids(next), ['a1-2', 'a2-1', 'a1-3']);
});

test('drain 20 grids in fleet-sized waves with FIFO, both caps and no duplicate points', () => {
  const sizes = [[29, 12, 18, 24, 25, 16, 16], [51, 58, 63, 54, 59, 60, 64, 61, 64, 62, 58, 66], [1]];
  const scans = sizes.flatMap((grids, i) => grids.map((_, j) => scan(String(i) + '/', j)));
  const pending = new Map(scans.flatMap((s, i) => points(s, sizes.flat()[i])).map(p => [p.id, p]));
  assert.equal(pending.size, 861);
  let waves = 0;
  const turns = new Map<string, number>();
  let turn = 0;
  while (pending.size) {
    const { active } = admissions([...scans].reverse());
    let eligibleSlots = 0;
    for (const userId of ['0/', '1/', '2/']) {
      const next = scans.filter(s => s.userId === userId && s.status !== 'COMPLETED').slice(0, 2);
      eligibleSlots += next.length;
      const chosen = active.filter(s => s.userId === userId);
      assert.ok(chosen.length <= 2);
      assert.deepEqual(ids(chosen).sort(), ids(next.slice(0, chosen.length)).sort());
    }
    assert.equal(active.length, Math.min(3, eligibleSlots));
    assert.ok(scans.every(s => s.status !== 'RUNNING' || active.includes(s)));
    for (const s of active) {
      s.status = 'RUNNING';
      s.dispatchedAt ??= new Date(waves);
    }
    const wave = planWave(active, Array.from(pending.values()), inventory(16), turns);
    const eligible = [...pending.values()].filter(p => active.some(s => s.id === p.scanId));
    assert.ok(eligible.length);
    assert.equal(wave.length, Math.min(16, eligible.length));
    for (const p of wave) {
      assert.ok(pending.delete(p.id));
      turns.set(active.find(s => s.id === p.scanId)!.userId, ++turn);
    }
    for (const s of active) if (![...pending.values()].some(p => p.scanId === s.id)) s.status = 'COMPLETED';
    waves++;
  }
  // A wave can end early when the two running grids have only a few points left.
  assert.ok(waves <= Math.ceil(861 / 16) + 1);
  assert.ok(scans.every(s => s.status === 'COMPLETED'));
});
