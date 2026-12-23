import { refusedOnWater } from '@stakeout/core/fleetHealth';

/** How many more times a refused point is asked for before the try is given up (about 25 seconds). */
export const WATER_ASKS = 5;

/**
 * Places a phone on a grid point, asking again when DuoPlus refuses it as open water. It refuses such
 * a point more often than not and then takes the same one, with nothing changed on the phone, so a
 * refusal no longer uses up one of the point's three tries. A point refused every time says so in a
 * code of its own: it is the grid that needs a change there, not the phone.
 */
export async function placeOnPoint(place: () => Promise<void>, pause: () => Promise<unknown>, asks = WATER_ASKS): Promise<void> {
  for (let refused = 0; ; ) {
    try {
      return await place();
    } catch (e) {
      if (!refusedOnWater(e instanceof Error ? e.message : String(e))) throw e;
      if (++refused > asks)
        throw new Error('DUOPLUS_POINT_ON_WATER this point is on open water, where DuoPlus will not place a phone (Countries in the current geographic location are not supported at the moment)');
      await pause();
    }
  }
}
