import 'server-only';
import { db } from '@stakeout/db';
import {
  bounds,
  clip,
  check,
  CoverageError,
  excludeWater,
  polygons,
  project,
  sample,
  segment,
  type Feature,
  type Box,
  type Origin,
  type Mask,
} from './geometry';
import { ukPlace } from '@stakeout/core/ukPlaces';
import { minutes, type LL, type Snapshot, type Selection, type Site } from './plan';

async function features(url: URL, source: string) {
  for (let n = 0; n < 2; n++) {
    try {
      const res = await fetch(url, { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(35000) });
      if (res.status === 401 || res.status === 403)
        throw new CoverageError(source + ' refused access. Check the server configuration.');
      if (res.status === 429) throw new CoverageError(source + ' reached its request limit. Try later.');
      if (!res.ok) throw Error();
      const payload = await res.json();
      if (!Array.isArray(payload.features) || payload.error) throw Error();
      check(
        !payload.exceededTransferLimit &&
          !payload.properties?.exceededTransferLimit &&
          payload.features.length < 100000,
        source + ' returned a partial area. Choose a smaller area.',
      );
      return payload.features as Feature[];
    } catch (e) {
      if (e instanceof CoverageError) throw e;
      if (n) throw new CoverageError(source + ' did not return complete data. Retry in a moment.');
    }
  }
  throw new CoverageError(source + ' unavailable.');
}
function geo(path: string, params: Record<string, string>) {
  const key = process.env.PRIVATE_SCAN_GEOAPIFY_KEY;
  check(key, 'Geoapify is unavailable for this environment.');
  const url = new URL('https://api.geoapify.com/v1/' + path);
  url.search = new URLSearchParams({ ...params, apiKey: key }).toString();
  return features(url, 'Geoapify');
}
/** `uk` also finds UK addresses: only for accounts that can scan there (createScan). */
export async function searchAddresses(text: string, uk = false) {
  const fs = await geo('geocode/search', { text, limit: '5', filter: uk ? 'countrycode:us,gb' : 'countrycode:us' });
  return fs
    .map(({ properties: p }) => ({
      lat: Number(p.lat),
      lng: Number(p.lon),
      label: String(p.formatted || ''),
      kind: String(p.result_type || 'Location'),
    }))
    .filter((p) => p.label && Number.isFinite(p.lat) && Number.isFinite(p.lng));
}
function census(layer: string, fields: string, area: Box | LL) {
  const url = new URL(
    'https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/' +
      layer.replace('/', '/MapServer/') +
      '/query',
  );
  url.search = new URLSearchParams({
    f: 'geojson',
    geometry: area.join(','),
    geometryType: area.length === 2 ? 'esriGeometryPoint' : 'esriGeometryEnvelope',
    inSR: '4326',
    outSR: '4326',
    spatialRel: 'esriSpatialRelIntersects',
    outFields: fields,
    returnGeometry: 'true',
    geometryPrecision: '6',
  }).toString();
  return features(url, 'US Census');
}
function square(c: Origin, r: number): Box {
  const { ll } = project(c);
  return bounds([ll([-r, -r]), ll([r, r])]);
}
async function locate(c: Origin, text: string) {
  const [f] = await geo('geocode/search', {
    text,
    limit: '1',
    filter: ukPlace(c.lat, c.lng) ? 'countrycode:gb' : 'countrycode:us',
    bias: 'proximity:' + c.lng + ',' + c.lat,
  });
  check(f, 'No address found. Include the city and state.');
  const p = f.properties;
  const pt: LL = [Number(p.lat), Number(p.lon)];
  const d = Math.hypot(...project(c).xy(pt));
  check(d > 0.08 && d <= 24, 'Choose a distinct location within 24 miles of the business.');
  return { pt, label: String(p.formatted), kind: p.result_type };
}
async function competitor(owner: string, site: Site, c: Origin, o: Selection) {
  const { xy } = project(c);
  let observations: LL[] = [],
    selected = '',
    detail = '';
  const rivals: { name: string; count: number }[] = [];
  if (o.address) {
    const place = await locate(c, o.address);
    check(
      ['building', 'amenity', 'address'].includes(String(place.kind)),
      'Use the competitor’s complete street address, including city and state.',
    );
    observations = [place.pt];
    detail = 'Competitor address · ' + place.label;
  } else {
    const scans = await db.gridScan.findMany({
      where: {
        userId: owner,
        targetBusiness: { equals: site.name, mode: 'insensitive' },
        targetType: 'mobile_chrome',
        status: 'COMPLETED',
        centerLat: { gte: c.lat - 0.15, lte: c.lat + 0.15 },
        centerLng: { gte: c.lng - 0.17, lte: c.lng + 0.17 },
        keyword: { equals: o.term!, mode: 'insensitive' },
        ...(site.kgmid ? { OR: [{ targetKgmid: site.kgmid }, { targetKgmid: null }] } : {}),
      },
      take: 10,
      orderBy: { completedAt: 'desc' },
      select: { pins: { where: { status: 'COMPLETED' }, select: { lat: true, lng: true, topCompetitors: true } } },
    });
    const groups = new Map<string, Map<string, LL>>();
    const norm = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, '');
    for (const scan of scans)
      for (const pin of scan.pins) {
        const pt: LL = [pin.lat, pin.lng];
        if (!Array.isArray(pin.topCompetitors) || Math.hypot(...xy(pt)) > 15) continue;
        for (const value of pin.topCompetitors) {
          if (typeof value !== 'string' || !value.trim() || norm(value) === norm(site.name)) continue;
          const name = value.trim();
          if (!groups.has(name)) groups.set(name, new Map());
          groups.get(name)!.set(pin.lat.toFixed(4) + ',' + pin.lng.toFixed(4), pt);
        }
      }
    for (const [name, points] of groups) rivals.push({ name, count: points.size });
    rivals.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    check(
      rivals.length,
      'No rival observations for the first keyword. Try a previously scanned keyword or use a competitor address.',
    );
    selected = o.rival || rivals[0].name;
    check(groups.has(selected), 'This rival has no local results for that keyword. Choose another rival.');
    observations = [...groups.get(selected)!.values()];
    detail =
      selected +
      ' · ' +
      observations.length +
      ' distinct search locations from ' +
      scans.length +
      (scans.length === 1 ? ' recent Chrome scan for “' : ' recent Chrome scans for “') +
      o.term +
      '”';
  }
  return { observations, selected, detail, rivals };
}

export async function generate(owner: string, site: Site, c: Origin, o: Selection): Promise<Snapshot> {
  const { ll, xy } = project(c),
    mode = o.mode;
  check((mode !== 'density' && mode !== 'boundaries') || !ukPlace(c.lat, c.lng), 'That coverage uses US Census data. For a UK business choose a grid or driving time.');
  let masks: Mask[] = [],
    detail = '';
  const extra: Partial<Snapshot> = {};
  if (mode === 'drive') {
    const ranges = minutes.filter((m) => m <= o.minutes!).map((m) => m * 60);
    // Geoapify picks different generalization when a large maximum is requested.
    // Always compute the original three travel times as a fixed group.
    const request = (seconds: number[]) =>
      geo('isoline', {
        mode: 'drive',
        type: 'time',
        range: seconds.join(','),
        lat: String(c.lat),
        lon: String(c.lng),
      });
    const fs = (
      await Promise.all([request([300, 600, 900]), ...(ranges.length > 3 ? [request([1200, 1800])] : [])])
    ).flat();
    masks = ranges.map((seconds) => {
      const f = fs.find((f) => Number(f.properties.range) === seconds);
      check(
        f && f.properties.type === 'time' && f.properties.mode === 'drive',
        'Geoapify returned an incomplete drive area.',
      );
      return { polys: polygons(f) };
    });
    detail = 'Geoapify · Driving time without live traffic';
  } else if (mode === 'density') {
    const box = square(c, 4);
    const groups = await census('Tracts_Blocks/11', 'POP100,AREALAND', box);
    const chosen = groups.filter(
      (f) =>
        Number(f.properties.AREALAND) > 0 &&
        (Number(f.properties.POP100) * 2589988.11) / Number(f.properties.AREALAND) >= o.threshold!,
    );
    const polys = chosen
      .flatMap(polygons)
      .map((poly) => poly.map((r) => clip(r, box)))
      .filter((p) => p[0].length > 2)
      .map((p) => p.filter((r) => r.length > 2));
    check(polys.length, 'No block groups meet that density. Try a lower threshold.');
    masks = [{ polys }];
    detail =
      '2020 Census · Block groups with ≥ ' +
      o.threshold!.toLocaleString('en-US') +
      ' people/mi² · 8 × 8 mi window';
  } else if (mode === 'boundaries') {
    const [areas, cities] = await Promise.all([
      census('PUMA_TAD_TAZ_UGA_ZCTA/1', 'GEOID,NAME', [c.lng, c.lat]),
      census('Places_CouSub_ConCity_SubMCD/4', 'GEOID,NAME', square(c, 5)),
    ]);
    extra.cities = cities
      .map((f) => ({ id: String(f.properties.GEOID), name: String(f.properties.NAME) }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const area = o.city ? cities.find((f) => String(f.properties.GEOID) === o.city) : (areas[0] ?? cities[0]);
    check(area, 'No nearby city or Census ZIP area was found.');
    extra.selected = area === areas[0] ? '' : String(area.properties.GEOID);
    detail =
      area === areas[0]
        ? '2020 Census ZIP approximation · ' + area.properties.GEOID
        : 'US Census city limits · ' + area.properties.NAME;
    masks = [{ polys: polygons(area) }];
  } else if (mode === 'corridor' || mode === 'competitors') {
    const width = o.width!;
    extra.width = width;
    let points: LL[] = [];
    if (mode === 'corridor') {
      const place = await locate(c, o.destination!);
      const [f] = await geo('routing', {
        mode: 'drive',
        waypoints: c.lat + ',' + c.lng + '|' + place.pt.join(','),
        format: 'geojson',
      });
      check(f?.geometry?.type === 'MultiLineString', 'No driving route found. Try another destination.');
      points = (f.geometry.coordinates as LL[][]).flat().map(([lon, lat]) => [lat, lon]);
      check(points.length > 1, 'A longer route is needed.');
      extra.route = points;
      detail = 'Geoapify · ' + (Number(f.properties.distance) / 1609.344).toFixed(1) + ' mi to ' + place.label;
    } else {
      const result = await competitor(owner, site, c, o);
      Object.assign(extra, result);
      points = result.observations;
      detail = result.detail;
    }
    const local = points.map(xy);
    const buffer = points.map((p, i) => [
      Array.from({ length: 25 }, (_, n) =>
        ll([
          local[i][0] + width * Math.cos((n * Math.PI) / 12),
          local[i][1] + width * Math.sin((n * Math.PI) / 12),
        ]),
      ),
    ]);
    masks = [
      {
        polys: buffer,
        test: (p) => {
          const at = xy(p);
          return local.some((v, k) => segment(at, v, mode === 'corridor' && k ? local[k - 1] : v) <= width);
        },
      },
    ];
    detail += ' · ' + width + ' mi ' + (mode === 'corridor' ? 'each side' : 'around each location');
  }
  check(masks.length, 'Choose a coverage mode.');
  const snap: Snapshot = { ...sample(c, mode, masks), ...extra, detail, stamp: Date.now() };
  if (extra.route || extra.observations) snap.zones[0].rings = [];
  const [w, s, e, n] = bounds(snap.dots.map((d) => [d[4], d[5]]));
  const water = await census('Hydro/1', 'MTFCC', [w - 0.00001, s - 0.00001, e + 0.00001, n + 0.00001]);
  excludeWater(snap.dots, water);
  return snap;
}
