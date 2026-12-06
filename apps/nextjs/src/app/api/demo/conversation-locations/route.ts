import { NextResponse } from 'next/server';
import { db } from '@stakeout/db';
import { InputError } from '@stakeout/core/grid';
import { isGoogleHost } from '@stakeout/core/businessIds';
import { errorResponse } from '@/lib/api';
import { getAuthenticatedUser } from '@/lib/auth';
import { allow, gbpOpen } from '@/lib/gbpAccess';
import { target } from '@/lib/gbpAdmin';
import { gbpPath, postproxy, postproxyConfigured } from '@/lib/postproxy';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

type Profile = { id: string; name: string; platform?: string };
type Placement = { id: string; name: string; metadata?: { place_id?: unknown; address?: unknown; formatted_address?: unknown; maps_uri?: unknown } };
type Address = { addressLines?: string[]; locality?: string; administrativeArea?: string; postalCode?: string; regionCode?: string };
type Location = {
  title?: string;
  storefrontAddress?: Address;
  latlng?: { latitude?: number; longitude?: number };
  metadata?: { placeId?: string; mapsUri?: string };
};

function json(body: unknown) {
  return NextResponse.json(body, { headers: { 'Cache-Control': 'private, no-store', Vary: 'Cookie, Authorization' } });
}

const text = (value: unknown): string => typeof value === 'string' ? value.trim() : '';

function mapsUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && isGoogleHost(url.hostname) ? url.toString() : null;
  } catch { return null; }
}

function addressOf(value: Address | undefined): string {
  if (!value) return '';
  return [...(value.addressLines ?? []), value.locality, [value.administrativeArea, value.postalCode].filter(Boolean).join(' '), value.regionCode]
    .filter((part): part is string => typeof part === 'string' && Boolean(part.trim())).join(', ');
}

/** Bound upstream and entitlement reads when an agency has many connected listings. */
async function mapLimited<T, R>(items: T[], work: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(4, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await work(items[index]);
    }
  }));
  return results;
}

/**
 * Read-only location choices for the conversation preview. This deliberately does not call the
 * general GBP index (which settles unpaid connections) or the full health report. Coordinates
 * retain the same account/plan gate as the existing health/location reads. Nothing is saved.
 */
export async function GET(req: Request) {
  try {
    const user = await getAuthenticatedUser();
    if (!gbpOpen(user)) throw new InputError('Google profiles are not available on this account yet.', 403);
    const query = new URL(req.url).searchParams;
    const profileId = query.get('profileId');
    const locationId = query.get('locationId');

    if (profileId !== null || locationId !== null) {
      const selected = target(profileId, locationId);
      await allow(user, selected.profile, selected.location, 'manage');
      if (!postproxyConfigured()) throw new InputError('Google profile lookup is unavailable. Use an address or saved business instead.', 503);
      const placements = await postproxy<{ data: Placement[] }>('/api/profiles/' + encodeURIComponent(selected.profile) + '/placements');
      const placement = (placements.data ?? []).find(item => item.id === selected.location);
      if (!placement) throw new InputError('This listing is not available from the selected Google profile.', 404);
      const location = await postproxy<Location>(gbpPath(selected.profile, 'location'), {
        query: { location_id: selected.location, read_mask: 'title,storefrontAddress,latlng,metadata' },
      });
      const lat = location.latlng?.latitude;
      const lng = location.latlng?.longitude;
      const hasPoint = typeof lat === 'number' && Number.isFinite(lat) && Math.abs(lat) <= 85
        && typeof lng === 'number' && Number.isFinite(lng) && Math.abs(lng) <= 180;
      return json({ signedIn: true, location: {
        id: selected.location,
        profileId: selected.profile,
        name: location.title || placement.name,
        address: addressOf(location.storefrontAddress),
        lat: hasPoint ? lat : null,
        lng: hasPoint ? lng : null,
        placeId: text(location.metadata?.placeId) || text(placement.metadata?.place_id) || null,
        mapsUrl: mapsUrl(location.metadata?.mapsUri) ?? mapsUrl(placement.metadata?.maps_uri),
      } });
    }

    if (!postproxyConfigured()) return json({ signedIn: true, ready: false, locations: [], message: 'Google profile lookup is unavailable. Use an address or saved business instead.' });
    let profiles: Profile[];
    if (user.role === 'ADMIN') {
      const all = await postproxy<{ data: Profile[] }>('/api/profiles');
      profiles = (all.data ?? []).filter(profile => profile.platform === 'google_business');
    } else {
      const own = await db.gbpAccount.findMany({
        where: { userId: user.id, profileId: { not: null } },
        select: { profileId: true, name: true },
        orderBy: { createdAt: 'asc' },
      });
      profiles = own.map(account => ({ id: account.profileId!, name: account.name || 'Google profile' }));
    }

    let unavailable = false;
    let restricted = false;
    const groups = await mapLimited(profiles, async profile => {
      try {
        await allow(user, profile.id, null, 'free');
        const placements = await postproxy<{ data: Placement[] }>('/api/profiles/' + encodeURIComponent(profile.id) + '/placements');
        return (await mapLimited(placements.data ?? [], async placement => {
          try {
            target(profile.id, placement.id);
            await allow(user, profile.id, placement.id, 'manage');
          } catch (error) {
            if (error instanceof InputError && [400, 402, 403, 404].includes(error.status)) { restricted = true; return null; }
            throw error;
          }
          return {
            id: placement.id,
            profileId: profile.id,
            profileName: profile.name,
            name: placement.name,
            address: text(placement.metadata?.formatted_address) || text(placement.metadata?.address),
            placeId: text(placement.metadata?.place_id) || null,
            mapsUrl: mapsUrl(placement.metadata?.maps_uri),
          };
        })).filter(location => location !== null);
      } catch { unavailable = true; return []; }
    });

    const locations = groups.flat();
    return json({ signedIn: true, ready: true, locations,
      ...(unavailable ? { message: 'Some Google profiles could not be loaded. Try again or use a saved business.' }
        : restricted && !locations.length ? { message: 'No connected listings are available for this lookup. You can use a saved business or search an address.' } : {}),
    });
  } catch (error) {
    const response = errorResponse(error);
    response.headers.set('Cache-Control', 'private, no-store');
    response.headers.set('Vary', 'Cookie, Authorization');
    return response;
  }
}
