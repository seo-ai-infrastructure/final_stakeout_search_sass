import type { MapProjection } from './mapChromeReport';

export type ChromeMapCoordinate = { lat: number; lng: number };
export const CHROME_MAP_WIDTH = 1440;
export const CHROME_MAP_HEIGHT = 1000;
export const MERCATOR_LATITUDE_LIMIT = 85.05112878;
const ASPECT = CHROME_MAP_WIDTH / CHROME_MAP_HEIGHT;

/** Geographic extent of the already-verified bundled asset; not a default for new markets. */
export const SAVED_CHROME_MAP_PROJECTION: MapProjection = {
  zoom: 13, pixelWidth: 1440, pixelHeight: 1000,
  worldPixelOrigin: { x: 570480, y: 877797 },
};

export function validChromeMapCoordinate(point: ChromeMapCoordinate): boolean {
  return Number.isFinite(point.lat) && Number.isFinite(point.lng)
    && point.lat >= -90 && point.lat <= 90 && point.lng >= -180 && point.lng <= 180;
}

function unwrapLongitude(longitude: number, center: number): number {
  return longitude + 360 * Math.round((center - longitude) / 360);
}

/** World pixels in the same Web Mercator frame as the requested raster tiles. */
export function projectChromeCoordinate(
  lat: number,
  lng: number,
  projection: Pick<MapProjection, 'zoom' | 'longitudeWrapCenter'>,
): { x: number; y: number } {
  const latitude = Math.max(-MERCATOR_LATITUDE_LIMIT, Math.min(MERCATOR_LATITUDE_LIMIT, lat));
  const longitude = projection.longitudeWrapCenter === undefined ? lng : unwrapLongitude(lng, projection.longitudeWrapCenter);
  const world = 256 * 2 ** projection.zoom;
  return {
    x: (longitude + 180) / 360 * world,
    y: (1 - Math.asinh(Math.tan(latitude * Math.PI / 180)) / Math.PI) / 2 * world,
  };
}

export function fitsSavedChromeBasemap(points: readonly ChromeMapCoordinate[]): boolean {
  const projection = SAVED_CHROME_MAP_PROJECTION;
  return points.length > 0 && points.every(point => {
    if (!validChromeMapCoordinate(point)) return false;
    const pixel = projectChromeCoordinate(point.lat, point.lng, projection);
    return pixel.x >= projection.worldPixelOrigin.x && pixel.x <= projection.worldPixelOrigin.x + projection.pixelWidth
      && pixel.y >= projection.worldPixelOrigin.y && pixel.y <= projection.worldPixelOrigin.y + projection.pixelHeight;
  });
}

/** Fitted viewport, not a city-specific extent. Includes context around a one-point scan. */
export function fitChromeMapProjection(
  coordinates: readonly ChromeMapCoordinate[],
  center?: ChromeMapCoordinate,
): MapProjection {
  const valid = coordinates.filter(validChromeMapCoordinate);
  const points = valid.length ? valid : center && validChromeMapCoordinate(center) ? [center] : [{ lat: 0, lng: 0 }];
  const reference = points[0].lng;
  const unwrapped = points.map(point => unwrapLongitude(point.lng, reference));
  const longitudeWrapCenter = (Math.min(...unwrapped) + Math.max(...unwrapped)) / 2;
  const projected = points.map(point => projectChromeCoordinate(point.lat, point.lng, { zoom: 0, longitudeWrapCenter }));
  const xs = projected.map(point => point.x), ys = projected.map(point => point.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  // At least the z15 viewport for a single coordinate; no arbitrary 1-pixel map.
  const widthAtZero = Math.max((maxX - minX) / 0.72, (maxY - minY) / 0.72 * ASPECT, CHROME_MAP_WIDTH / 2 ** 15);
  const zoom = Math.max(0, Math.min(17, Math.floor(Math.log2(CHROME_MAP_WIDTH / widthAtZero))));
  const scale = 2 ** zoom;
  const pixelWidth = widthAtZero * scale;
  const pixelHeight = pixelWidth / ASPECT;
  return {
    zoom, pixelWidth, pixelHeight, longitudeWrapCenter,
    worldPixelOrigin: { x: (minX + maxX) / 2 * scale - pixelWidth / 2, y: (minY + maxY) / 2 * scale - pixelHeight / 2 },
  };
}

export type ChromeMapTile = { zoom: number; x: number; y: number; left: number; top: number };

/** Only tiles intersecting this exact viewport; never prefetch other zooms or areas. */
export function chromeMapViewportTiles(projection: MapProjection): ChromeMapTile[] {
  const { zoom, pixelWidth, pixelHeight, worldPixelOrigin: origin } = projection;
  if (!Number.isInteger(zoom) || zoom < 0 || zoom > 19 || ![pixelWidth, pixelHeight, origin.x, origin.y].every(Number.isFinite)
    || pixelWidth <= 0 || pixelHeight <= 0 || pixelWidth > 1441 || pixelHeight > 1001) return [];
  const worldTiles = 2 ** zoom;
  const startX = Math.floor(origin.x / 256), endX = Math.ceil((origin.x + pixelWidth) / 256) - 1;
  const startY = Math.max(0, Math.floor(origin.y / 256)), endY = Math.min(worldTiles - 1, Math.ceil((origin.y + pixelHeight) / 256) - 1);
  const result: ChromeMapTile[] = [];
  for (let y = startY; y <= endY; y++) for (let x = startX; x <= endX; x++) {
    result.push({ zoom, x: ((x % worldTiles) + worldTiles) % worldTiles, y, left: x * 256 - origin.x, top: y * 256 - origin.y });
  }
  return result;
}
