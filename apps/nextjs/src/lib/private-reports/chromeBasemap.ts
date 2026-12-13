/**
 * Called only from the authorized private report loader. The cache contains public
 * basemap tiles only: no scan IDs, business names, pin outcomes or device receipts.
 */
import type { MapProjection } from './mapChromeReport';
import sharp from 'sharp';
import { CHROME_MAP_HEIGHT, CHROME_MAP_WIDTH, chromeMapViewportTiles, fitChromeMapProjection, validChromeMapCoordinate, type ChromeMapCoordinate, type ChromeMapTile } from './mapProjection';

const TILE_ORIGIN = 'https://tile.openstreetmap.org';
const TILE_TTL_SECONDS = 7 * 24 * 60 * 60;
const MAX_TILE_BYTES = 512 * 1024;
const MAX_TILES = 42;
const MAX_CACHE_ENTRIES = 160;
const MAX_MAP_BYTES = 700 * 1024;
const MAP_TIMEOUT_MS = 6500;
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
type TileCache = Map<string, { bytes: Buffer; expiresAt: number }>;
const publicTileCache: TileCache = new Map();

export type ChromeBasemapMetadata = {
  status: 'available' | 'unavailable';
  message: string;
  attribution: string;
  attributionUrl: string | null;
};
export type ChromeBasemap = ChromeBasemapMetadata & { dataUrl: string; surround?: string; projection: MapProjection };
type BasemapOptions = {
  center?: ChromeMapCoordinate;
  /** Explicit server-side approval; no request is made unless this is true. */
  allowExternalRequests?: boolean;
  surround?: boolean;
  /** Test injection; production always uses the fixed, allowlisted provider. */
  fetcher?: typeof fetch;
  timeoutMs?: number;
};
const svgDataUrl = (svg: string) => `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
const numeric = (value: number) => String(Number(value.toFixed(6)));

export function chromeMapTileUrl(tile: Pick<ChromeMapTile, 'zoom' | 'x' | 'y'>): string {
  const count = 2 ** tile.zoom;
  if (![tile.zoom, tile.x, tile.y].every(Number.isInteger) || tile.zoom < 0 || tile.zoom > 19
    || tile.x < 0 || tile.y < 0 || tile.x >= count || tile.y >= count) throw new Error('Invalid map tile');
  return `${TILE_ORIGIN}/${tile.zoom}/${tile.x}/${tile.y}.png`;
}

function unavailable(projection: MapProjection, message = 'Basemap unavailable. Recorded coordinates are still shown.'): ChromeBasemap {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${CHROME_MAP_WIDTH}" height="${CHROME_MAP_HEIGHT}" viewBox="0 0 ${CHROME_MAP_WIDTH} ${CHROME_MAP_HEIGHT}"><rect width="100%" height="100%" fill="#e8edf2"/><text x="720" y="475" text-anchor="middle" fill="#586a7a" font-family="Arial,sans-serif" font-size="32">Basemap unavailable</text><text x="720" y="519" text-anchor="middle" fill="#677b8b" font-family="Arial,sans-serif" font-size="21">Recorded coordinate positions are preserved</text></svg>`;
  return { dataUrl: svgDataUrl(svg), projection, status: 'unavailable', message, attribution: 'Recorded coordinates', attributionUrl: null };
}

async function readTile(response: Response): Promise<Buffer> {
  if (!response.ok || !/^image\/(?:png|x-png)(?:;|$)/i.test(response.headers.get('content-type') ?? '')) throw new Error('Map tile unavailable');
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_TILE_BYTES) throw new Error('Map tile exceeds size limit');
  if (!response.body) throw new Error('Map tile body unavailable');
  const reader = response.body.getReader(), chunks: Buffer[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_TILE_BYTES) throw new Error('Map tile exceeds size limit');
      chunks.push(Buffer.from(value));
    }
  } finally { await reader.cancel().catch(() => undefined); }
  const bytes = Buffer.concat(chunks);
  if (bytes.length < 33 || !bytes.subarray(0, 8).equals(PNG_SIGNATURE) || bytes.toString('ascii', 12, 16) !== 'IHDR'
    || bytes.readUInt32BE(16) !== 256 || bytes.readUInt32BE(20) !== 256) throw new Error('Unexpected map tile image');
  return bytes;
}

async function fetchTile(tile: ChromeMapTile, fetcher: typeof fetch, cache: TileCache, signal: AbortSignal): Promise<Buffer> {
  if (signal.aborted) throw new Error('Map request expired');
  const url = chromeMapTileUrl(tile), cached = cache.get(url);
  if (cached && cached.expiresAt > Date.now()) return cached.bytes;
  const request: RequestInit & { next: { revalidate: number } } = {
    redirect: 'error', signal, cache: 'force-cache', next: { revalidate: TILE_TTL_SECONDS },
    headers: {
      Accept: 'image/png',
      'User-Agent': 'StakeoutSearchPrivateReports/1.0 (+https://www.stakeoutsearch.com)',
      Referer: 'https://www.stakeoutsearch.com/',
    },
  };
  const response = await fetcher(url, request);
  const bytes = await readTile(response);
  if (cache.size >= MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value!);
  cache.set(url, { bytes, expiresAt: Date.now() + TILE_TTL_SECONDS * 1000 });
  return bytes;
}

/** Current-view map only, with bounded requests and no browser-side tile network. */
export async function buildChromeBasemap(coordinates: readonly ChromeMapCoordinate[], options: BasemapOptions = {}): Promise<ChromeBasemap> {
  const valid = coordinates.filter(validChromeMapCoordinate);
  const projection = fitChromeMapProjection(valid, options.center);
  if (!valid.length) return unavailable(projection, 'Basemap unavailable. No valid location coordinates were saved.');
  if (options.allowExternalRequests !== true) return unavailable(projection, 'Street basemap is not enabled for this private preview. Recorded coordinates are still shown.');
  // Sample a wider viewport in the same bounded tile budget for rotating maps.
  // Keep the original projection and center crop for exports and other views.
  const wide = options.surround && projection.zoom > 0;
  const {pixelWidth, pixelHeight, worldPixelOrigin: origin} = projection;
  const tiles = chromeMapViewportTiles(wide ? {
    ...projection, zoom: projection.zoom - 1,
    worldPixelOrigin:{x:origin.x/2-pixelWidth/4, y:origin.y/2-pixelHeight/4}
  } : projection);
  if (!tiles.length || tiles.length > MAX_TILES) return unavailable(projection);
  const fetcher = options.fetcher ?? fetch;
  // Injected fetchers are isolated from the process cache so tests cannot poison it.
  const cache = options.fetcher ? new Map() : publicTileCache;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), Math.max(1, Math.min(MAP_TIMEOUT_MS, options.timeoutMs ?? MAP_TIMEOUT_MS)));
  try {
    const images: Buffer[] = new Array(tiles.length);
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(6, tiles.length) }, async () => {
      for (;;) {
        const index = next++;
        if (index >= tiles.length) return;
        images[index] = await fetchTile(tiles[index], fetcher, cache, controller.signal);
      }
    }));
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${CHROME_MAP_WIDTH}" height="${CHROME_MAP_HEIGHT}" viewBox="0 0 ${numeric(projection.pixelWidth)} ${numeric(projection.pixelHeight)}"><rect width="100%" height="100%" fill="#e8edf2"/>${tiles.map((tile, index) => `<image x="${numeric(tile.left)}" y="${numeric(tile.top)}" width="256" height="256" href="data:image/png;base64,${images[index].toString('base64')}"/>`).join('')}</svg>`;
    // A compact viewport raster avoids duplicating large nested base64 tile SVGs
    // across the interactive page and its attached print layout.
    let rendered = await sharp(Buffer.from(svg), { limitInputPixels: CHROME_MAP_WIDTH * CHROME_MAP_HEIGHT + 1 })
      .webp({ quality: 84, effort: 3 }).toBuffer();
    if (rendered.byteLength > MAX_MAP_BYTES) rendered = await sharp(rendered).webp({ quality: 66, effort: 4 }).toBuffer();
    if (rendered.byteLength > MAX_MAP_BYTES) throw new Error('Map image exceeds response budget');
    const center = wide ? await sharp(rendered).extract({
      left:CHROME_MAP_WIDTH/4, top:CHROME_MAP_HEIGHT/4, width:CHROME_MAP_WIDTH/2, height:CHROME_MAP_HEIGHT/2,
    }).webp({quality:90}).toBuffer() : rendered;
    return {
      ...(wide ? {surround:`data:image/webp;base64,${rendered.toString('base64')}`} : {}),
      dataUrl: `data:image/webp;base64,${center.toString('base64')}`, projection, status: 'available', message: '',
      attribution: '© OpenStreetMap contributors', attributionUrl: 'https://www.openstreetmap.org/copyright',
    };
  } catch {
    controller.abort();
    return unavailable(projection);
  } finally { clearTimeout(timeout); }
}
