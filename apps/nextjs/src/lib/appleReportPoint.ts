import { appleListIssue, appleRankObservation, appleSessionFields, type AppleReportPin } from './appleMapsReport';

type StoredPoint = AppleReportPin & {
  proxyMeta?: unknown;
  id: string; rowIdx: number; colIdx: number; startedAt: Date | null;
  lat: number; lng: number; zip: string; city: string; stateCode: string;
  videoUrl: string | null; metaJsonUrl: string | null; dumpsTarUrl: string | null;
};

/** First-party receipt links enforce the same viewer scope as the report. */
export function appleReportPoint(pin: StoredPoint, keyword: string, token: string | null, admin: boolean) {
  const route = '/api/proof/' + encodeURIComponent(pin.id) + '?kind=';
  const session = appleSessionFields(pin.proxyMeta);
  const point = { ...pin, ...session };
  const observed = appleRankObservation(point, keyword);
  const issue = appleListIssue(point, keyword);
  return {
    id: pin.id, rowIdx: pin.rowIdx, colIdx: pin.colIdx, status: pin.status, startedAt: pin.startedAt,
    lat: pin.lat, lng: pin.lng, zip: pin.zip, city: pin.city, stateCode: pin.stateCode,
    ...(session.appleSearchArea ? { appleSearchArea: session.appleSearchArea } : {}),
    ...(session.appleSearchArea && observed.depth !== null ? { appleSessionRank: session.appleSessionRank } : {}),
    rankFound: observed.rank,
    topCompetitors: observed.depth !== null ? pin.topCompetitors : null,
    ...(issue ? { appleListIssue: issue } : {}),
    videoUrl: pin.videoUrl ? route + 'video' + (token ? '&share=' + encodeURIComponent(token) : '') : null,
    metaJsonUrl: !token && pin.metaJsonUrl ? route + 'meta&format=receipt' : null,
    dumpsTarUrl: admin && !token && pin.dumpsTarUrl ? route + 'bundle' : null,
    hasBundle: Boolean(pin.dumpsTarUrl),
  };
}
