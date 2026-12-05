import type { AiFlagKey } from '@stakeout/core/aiFlags';

export type MapFocus =
  | { kind: 'near-wins'; ids: ReadonlySet<string> }
  | { kind: 'ai'; key: AiFlagKey; ids: ReadonlySet<string> };

type FocusChoice =
  | { kind: 'near-wins'; ids: readonly string[] }
  | { kind: 'ai'; key: AiFlagKey; ids: readonly string[] };

/** The same selection restores all points; another selection replaces it. */
export function toggleMapFocus(current: MapFocus | null, choice: FocusChoice): MapFocus | null {
  if (current?.kind === choice.kind && (current.kind === 'near-wins' || (choice.kind === 'ai' && current.key === choice.key))) return null;
  return { ...choice, ids: new Set(choice.ids) };
}

export const includesMapPin = (focus: MapFocus | null, id: string): boolean => !focus || focus.ids.has(id);

/** Filter before creating map objects: excluded points have no marker or click target. */
export function mapPinsForFocus<T extends { id: string }>(pins: T[], focus: MapFocus | null): T[] {
  return focus ? pins.filter((pin) => focus.ids.has(pin.id)) : pins;
}
