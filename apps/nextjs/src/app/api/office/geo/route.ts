import { InputError } from '@stakeout/core/grid';
import { getAuthenticatedUser } from '@/lib/auth';
import { errorResponse } from '@/lib/api';
import { officeAccess, officeRequest, officeResponse } from '@/lib/officeAccess';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function geoConfig() {
  const baseUrl = (process.env.GEO_SERVICE_URL ?? '').trim().replace(/\/+$/, '');
  const secret = (process.env.GEO_API_SECRET ?? '').trim();
  return { baseUrl, secret, configured: Boolean(baseUrl && secret) };
}

async function callGeoService(path: string, init: RequestInit = {}) {
  const { baseUrl, secret, configured } = geoConfig();
  if (!configured) {
    throw new InputError('GEO Control Loop service is not connected yet.', 503);
  }
  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${secret}`,
      'Content-Type': 'application/json',
      ...(init.headers ?? {}),
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(30_000),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = typeof payload?.detail === 'string'
      ? payload.detail
      : typeof payload?.error === 'string'
        ? payload.error
        : `GEO service returned ${response.status}`;
    throw new InputError(detail, response.status >= 400 && response.status < 500 ? response.status : 502);
  }
  return payload;
}

export async function GET(req: Request) {
  try {
    const user = await getAuthenticatedUser();
    const access = await officeAccess(user);
    const { configured } = geoConfig();
    if (!configured) {
      return officeResponse({
        configured: false,
        canAnalyze: access.canAnalyze,
        active_locks: [],
        recent_evals: [],
        recent_rewards: [],
        bandit_arms: [],
        strategy_memory: [],
        arms_library: [],
      });
    }
    const url = new URL(req.url);
    const params = new URLSearchParams();
    const vertical = url.searchParams.get('vertical');
    const intent = url.searchParams.get('intent');
    if (vertical) params.set('vertical_slug', vertical);
    if (intent) params.set('intent_class', intent);
    const qs = params.toString() ? `?${params.toString()}` : '';
    const data = await callGeoService(`/api/geo/overview${qs}`, { method: 'GET' });
    return officeResponse({ configured: true, canAnalyze: access.canAnalyze, ...data });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(req: Request) {
  try {
    const user = await getAuthenticatedUser();
    const access = await officeAccess(user);
    if (!access.canAnalyze) {
      throw new InputError(access.note || 'Unlock Stakeout Office to run the GEO Control Loop.', 403);
    }
    const body = await officeRequest(req);
    const action = body.action;

    if (action === 'evaluate') {
      const payload = await callGeoService('/api/geo/evaluate-and-select', {
        method: 'POST',
        body: JSON.stringify({
          target_url: body.target_url,
          target_query: body.target_query,
          vertical_slug: body.vertical_slug,
          intent_class: body.intent_class,
          pre_text: body.pre_text,
          candidate_rewrites: body.candidate_rewrites,
          baseline: body.baseline,
          gbp_place_id: body.gbp_place_id,
          dry_run: body.dry_run !== false,
        }),
      });
      return officeResponse(payload);
    }

    if (action === 'planning') {
      const payload = await callGeoService('/api/geo/planning-context', {
        method: 'POST',
        body: JSON.stringify({
          vertical_slug: body.vertical_slug,
          intent_class: body.intent_class,
          arm_key: body.arm_key ?? null,
        }),
      });
      return officeResponse(payload);
    }

    if (action === 'lighthouse') {
      const payload = await callGeoService('/api/geo/lighthouse', {
        method: 'POST',
        body: JSON.stringify({
          query: body.query,
          target_label: body.target_label ?? 'Target Page',
          target_text: body.target_text,
          target_geo_rate: body.target_geo_rate ?? null,
          competitors: Array.isArray(body.competitors) ? body.competitors : [],
        }),
      });
      return officeResponse(payload);
    }

    if (action === 'finalize_due') {
      if (user.role !== 'ADMIN') {
        throw new InputError('Only admins can manually trigger the 14-day slow-loop sweep.', 403);
      }
      const payload = await callGeoService('/api/geo/finalize-due', { method: 'POST' });
      return officeResponse(payload);
    }

    throw new InputError('Unsupported GEO action.');
  } catch (error) {
    return errorResponse(error);
  }
}
