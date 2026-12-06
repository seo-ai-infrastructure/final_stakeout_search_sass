import { googleIdOf, googleShortLink } from '@stakeout/core/businessIds';

export type ConversationCenter = { lat: number; lng: number };

/** Business identity is separate from the movable area used to place scan points. */
export type ConversationBusiness = {
  key: string;
  name: string;
  address: string;
  source: 'saved' | 'gbp' | 'google-link';
  center: ConversationCenter | null;
  centerSource: 'saved' | 'profile' | 'address' | 'chosen' | 'link' | null;
  savedBusinessId?: string;
  kgmid?: string;
  placeId?: string;
  profileId?: string;
  googleLocationId?: string;
  mapsUrl?: string;
};

export type ConversationLocationSelection =
  | { kind: 'area'; label: string; center: ConversationCenter }
  | { kind: 'business'; business: ConversationBusiness };

export function validConversationCenter(lat: unknown, lng: unknown): ConversationCenter | null {
  if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return Math.abs(lat) <= 85 && Math.abs(lng) <= 180 ? { lat, lng } : null;
}

export type ConversationGoogleLink = {
  url: string;
  name: string;
  address?: string;
  center: ConversationCenter | null;
  kgmid?: string;
  placeId?: string;
};

/** Parse only coordinates attached to a place, never the map camera's /@lat,lng position. */
export function parseConversationGoogleLink(input: string): ConversationGoogleLink | null {
  const value = input.trim();
  if (!value || value.length > 4000) return null;
  let url: URL;
  try { url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`); } catch { return null; }
  const host = url.hostname.toLowerCase();
  const allowed = /^(?:www\.|maps\.)?google\.(?:com|ca|co\.uk|com\.au|de|fr|es|it|co\.in|co\.nz|co\.za|com\.mx|com\.br)$/.test(host)
    || ['maps.app.goo.gl', 'goo.gl', 'g.co', 'share.google', 'g.page'].includes(host);
  if (!allowed || !['https:', 'http:'].includes(url.protocol) || url.username || url.password || (url.port && url.port !== '443')) return null;
  url.protocol = 'https:';
  const kgmid = googleIdOf(url.toString());
  const short = googleShortLink(url.toString());
  const placePath = /\/maps\/place\/([^/]+)/.exec(url.pathname);
  const queryId = url.searchParams.get('query_place_id') || (/^place_id:(.+)$/.exec(url.searchParams.get('q') ?? '')?.[1]) || '';
  const placeId = /^[A-Za-z0-9_-]{5,300}$/.test(queryId) ? queryId : undefined;
  const mapsPath = /^\/maps(?:\/|$)/.test(url.pathname) || host === 'maps.google.com';
  if (!short && !mapsPath && !kgmid) return null;
  let name = 'Google Maps location';
  if (placePath) {
    try { name = decodeURIComponent(placePath[1].replace(/\+/g, ' ')).trim().slice(0, 180) || name; } catch { /* keep neutral label */ }
  } else {
    const query = url.searchParams.get('query');
    if (query && !/^[-+\d\s.,]+$/.test(query) && !query.startsWith('place_id:')) name = query.slice(0, 180);
  }
  let center: ConversationCenter | null = null;
  if (placePath) {
    const candidates = new Map<string, ConversationCenter>();
    for (const match of url.toString().matchAll(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/g)) {
      const point = validConversationCenter(Number(match[1]), Number(match[2]));
      if (point) candidates.set(`${point.lat},${point.lng}`, point);
    }
    if (candidates.size === 1) center = Array.from(candidates.values())[0];
  }
  return { url: url.toString(), name, center, ...(kgmid ? { kgmid } : {}), ...(placeId ? { placeId } : {}) };
}

export function conversationBusinessSource(business: ConversationBusiness): string {
  switch (business.centerSource) {
    case 'saved': return 'Saved scan center';
    case 'profile': return 'Google profile location';
    case 'link': return 'Place coordinates from Maps link';
    case 'address': return 'Address selected for this business';
    case 'chosen': return 'Center selected for this business';
    default: return 'Choose a center for this business';
  }
}
