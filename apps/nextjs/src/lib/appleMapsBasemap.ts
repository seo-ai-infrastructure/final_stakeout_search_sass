import type { TransformStyleFunction } from 'maplibre-gl';
import type { ExpressionFilterSpecification } from '@maplibre/maplibre-gl-style-spec';

type MapStyle = Parameters<TransformStyleFunction>[1];
type MapLayer = MapStyle['layers'][number];
type SymbolLayer = Extract<MapLayer, { type: 'symbol' }>;

/** Independent of the Google report's style. Tiles remain OpenFreeMap / OpenStreetMap. */
export const APPLE_MAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/bright';

const LANDMARK_LAYER = 'stakeout-apple-landmarks';
const LANDMARK_CLASSES = ['school', 'college', 'library', 'hospital', 'park', 'stadium', 'attraction', 'town_hall', 'castle'];

// Bright and Liberty use expression-based geometry/rank checks. A custom style may use
// legacy filters instead; leave its POIs alone rather than mixing the two syntaxes.
function hasPoiExpressionFilter(filter: SymbolLayer['filter']): filter is ExpressionFilterSpecification {
  return Array.isArray(filter) && filter[0] === 'all' && filter.length > 1
    && filter.slice(1).every((condition) => Array.isArray(condition)
      && ['match', '>=', '<'].includes(condition[0]) && Array.isArray(condition[1]));
}

/**
 * Light context for Apple scan receipts, using OpenFreeMap's actual OpenMapTiles layers.
 * Keep provider sources, attribution, glyphs, sprites, feature filters and zoom-dependent
 * road widths. In particular, a casing is not the road fill, and a route shield is not a
 * street-name label. Those distinctions are lost by the Google report's dark-map helpers.
 *
 * Provider style: github.com/hyperknot/openfreemap-styles, styles/bright/style.json.
 * POI classes/rank: openmaptiles.org/docs/schema/#poi.
 */
export function appleMapsBasemapStyle(style: MapStyle): MapStyle {
  const layers = style.layers.map((layer): MapLayer => {
    const source = 'source-layer' in layer ? layer['source-layer'] : undefined;
    const id = layer.id.replaceAll('_', '-');
    if (layer.type === 'background') return { ...layer, paint: { ...layer.paint, 'background-color': '#F4F2E9' } };

    if (layer.type === 'fill') {
      if (source === 'water') return { ...layer, paint: { ...layer.paint, 'fill-color': '#98D9EE', 'fill-outline-color': '#8BCFE5' } };
      if (source === 'park') return { ...layer, paint: { ...layer.paint, 'fill-color': '#CBE4AC', 'fill-opacity': 0.78 } };
      if (source === 'landcover' && id === 'landcover-wood') return { ...layer, paint: { ...layer.paint, 'fill-color': '#BCDBA4', 'fill-opacity': 0.76 } };
      if (source === 'landcover' && id === 'landcover-grass') return { ...layer, paint: { ...layer.paint, 'fill-color': '#D4E7B9', 'fill-opacity': 0.9 } };
      if (source === 'landcover' && id === 'landcover-sand') return { ...layer, paint: { ...layer.paint, 'fill-color': '#F0E7CF' } };
      if (source === 'landcover' && id === 'landcover-wetland') return { ...layer, paint: { ...layer.paint, 'fill-color': '#D0E4BD' } };
      const landuse: Record<string, string> = {
        'landuse-residential': '#F1EFE6', 'landuse-suburb': '#F1EFE6',
        'landuse-commercial': '#F1EADF', 'landuse-industrial': '#EAE7DD',
        'landuse-school': '#F2EDE1', 'landuse-hospital': '#F4E7E5',
        'landuse-cemetery': '#DAE6CD', 'landuse-pitch': '#CDE2B2', 'landuse-track': '#DFE8C8',
      };
      if (source === 'landuse' && landuse[id]) return { ...layer, paint: { ...layer.paint, 'fill-color': landuse[id] } };
      if (source === 'building') return { ...layer, paint: { ...layer.paint, 'fill-color': id === 'building-top' ? '#EDECE6' : '#E3E2DC', 'fill-outline-color': '#DAD9D3' } };
    }

    if (layer.type === 'line') {
      if (source === 'waterway') return { ...layer, paint: { ...layer.paint, 'line-color': '#8FCEE3' } };
      // Only road fills and their outlines. Rail, ferry, path, pier and airport markings retain
      // their own symbols, dashes, opacity and hierarchy from the provider's light style.
      const road = /^(?:highway|road|tunnel|bridge)-(?:motorway(?:-link)?|service-track|minor|street|link|secondary-tertiary|primary|trunk|trunk-primary)(?:-casing)?$/;
      if (source === 'transportation' && road.test(id)) {
        const casing = id.endsWith('-casing');
        const motorway = id.includes('motorway');
        const arterial = /-(?:primary|trunk|trunk-primary)(?:-casing)?$/.test(id);
        // Warm through-routes stand out from local white streets. Preserve the
        // provider's casing widths, ramp connections, tunnels, and zoom rules.
        const fill = motorway ? '#F5DCAD' : arterial ? '#FFF0CF' : '#FFFFFF';
        const edge = motorway ? '#C4A772' : arterial ? '#CFBB96' : '#D3D4CE';
        return { ...layer, paint: { ...layer.paint, 'line-color': casing ? edge : fill } };
      }
    }

    if (layer.type === 'symbol') {
      if (source === 'place') return {
        ...layer,
        layout: id === 'label-other' ? { ...layer.layout, 'text-font': ['Noto Sans Regular'], 'text-size': ['interpolate', ['linear'], ['zoom'], 10, 10, 14, 13, 16, 14] } : layer.layout,
        paint: { ...layer.paint, 'text-color': '#596264', 'text-halo-color': '#FFFEF9', 'text-halo-width': 1.25 },
      };
      if (source === 'transportation_name' && id.startsWith('highway-name-')) return { ...layer, paint: { ...layer.paint, 'text-color': '#697174', 'text-halo-color': '#FFFFFF', 'text-halo-width': 1.5 } };
      if (source === 'water_name' || source === 'waterway' || source === 'aerodrome_label') return { ...layer, paint: { ...layer.paint, 'text-color': '#4F8297', 'text-halo-color': '#F4FCFF', 'text-halo-width': 1.2 } };
      if (source === 'poi' && /^poi-r(?:1|7|20)$/.test(id)) return {
        ...layer,
        layout: { ...layer.layout, visibility: 'visible', 'text-font': ['Noto Sans Regular'] },
        paint: { ...layer.paint, 'text-color': '#706657', 'text-halo-color': '#FFFDF8', 'text-halo-width': 1.5 },
      };
    }
    return layer;
  });

  // Bring a sparse selection of actual landmarks into the neighborhood view. Reuse the
  // provider's POI name, icon and rank filter; at its normal detail zoom the original layer
  // takes over, so the same feature is never labelled twice by these two layers.
  const poi = layers.find((layer): layer is SymbolLayer => layer.type === 'symbol' && layer.id === 'poi_r1' && layer['source-layer'] === 'poi');
  const detailZoom = poi?.minzoom ?? 15;
  if (poi && hasPoiExpressionFilter(poi.filter) && detailZoom > 13 && !layers.some((layer) => layer.id === LANDMARK_LAYER)) {
    const landmark: SymbolLayer = {
      ...poi, id: LANDMARK_LAYER, minzoom: 13, maxzoom: detailZoom,
      filter: ['all', poi.filter, ['match', ['get', 'class'], LANDMARK_CLASSES, true, false]],
      layout: {
        ...poi.layout, visibility: 'visible', 'icon-size': 0.9,
        'icon-allow-overlap': false, 'text-allow-overlap': false,
        'text-size': ['interpolate', ['linear'], ['zoom'], 13, 11, 15, 12],
        'text-max-width': 10, 'text-padding': 3,
      },
    };
    layers.splice(layers.findIndex((layer) => layer.id === poi.id), 0, landmark);
  }
  return { ...style, layers };
}
