import 'server-only';
import { redis } from '@stakeout/core/redis';
import { CoverageError } from './geometry';

// Bound repeated provider work per workspace. Cache hits, history checks,
// session quotes and confirmed launches never spend a lookup.
export async function reserveLookup(owner: string) {
  const key = 'map-lookups:' + owner + ':' + Math.floor(Date.now() / 60000);
  const result = await redis().multi().incr(key).expire(key, 120).exec();
  if (!result || result[0][0] || result[1][0]) throw new CoverageError('Map lookup temporarily unavailable.');
  if (Number(result[0][1]) > 30)
    throw new CoverageError('Too many map lookups in this workspace. Try again in one minute.');
}
