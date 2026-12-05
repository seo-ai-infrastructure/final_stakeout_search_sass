import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { APPLE_MAP_STYLE_URL, appleMapsBasemapStyle } from '../apps/nextjs/src/lib/appleMapsBasemap';

type Style = Parameters<typeof appleMapsBasemapStyle>[0];
const requireWeb = createRequire(new URL('../apps/nextjs/package.json', import.meta.url));
const { validateStyleMin } = requireWeb('@maplibre/maplibre-gl-style-spec');

// Small representative OpenFreeMap Bright fixture: retain the real source-layer names,
// casing/fill separation, POI rank filter, sprite expression and shield distinction.
function providerStyle(): Style {
  return {
    version: 8,
    sources: { openmaptiles: { type: 'vector', url: 'https://tiles.openfreemap.org/planet', attribution: 'OpenFreeMap · OpenMapTiles · OpenStreetMap' } },
    sprite: 'https://tiles.openfreemap.org/sprites/ofm_f384/ofm',
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': '#f8f4f0' } },
      { id: 'highway-primary-casing', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', minzoom: 6, filter: ['==', ['get', 'class'], 'primary'], paint: { 'line-color': '#e9ac77', 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 1, 16, 12] } },
      { id: 'highway-primary', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', minzoom: 6, filter: ['==', ['get', 'class'], 'primary'], paint: { 'line-color': '#fed7a5', 'line-width': ['interpolate', ['linear'], ['zoom'], 6, 0.5, 16, 10] } },
      { id: 'railway', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', paint: { 'line-color': '#999', 'line-width': 1, 'line-dasharray': [2, 2] } },
      { id: 'highway-shield-us-interstate', type: 'symbol', source: 'openmaptiles', 'source-layer': 'transportation_name', layout: { 'icon-image': 'us-interstate_3', 'text-field': ['get', 'ref'], 'text-font': ['Noto Sans Regular'] }, paint: { 'text-color': '#fff' } },
      { id: 'poi_r1', type: 'symbol', source: 'openmaptiles', 'source-layer': 'poi', minzoom: 15, filter: ['all', ['match', ['geometry-type'], ['MultiPoint', 'Point'], true, false], ['>=', ['get', 'rank'], 1], ['<', ['get', 'rank'], 7]], layout: { 'icon-image': ['match', ['get', 'subclass'], ['florist', 'furniture'], ['get', 'subclass'], ['get', 'class']], 'text-field': ['coalesce', ['get', 'name_en'], ['get', 'name']], 'text-font': ['Noto Sans Italic'], 'text-anchor': 'top', 'text-offset': [0, 0.6] }, paint: { 'text-color': '#666' } },
    ],
  };
}

test('Apple light style preserves provider attribution, road hierarchy, rail markings and shields', () => {
  const input = providerStyle();
  const before = structuredClone(input);
  const output = appleMapsBasemapStyle(input);
  assert.equal(APPLE_MAP_STYLE_URL, 'https://tiles.openfreemap.org/styles/bright');
  assert.deepEqual(input, before, 'style transformation must not mutate the provider style');
  assert.equal(output.sources, input.sources);
  assert.equal(output.sprite, input.sprite);
  assert.equal(output.glyphs, input.glyphs);
  for (const id of ['highway-primary-casing', 'highway-primary']) {
    const original = input.layers.find((layer) => layer.id === id)!;
    const changed = output.layers.find((layer) => layer.id === id)!;
    assert.equal(original.type, 'line'); assert.equal(changed.type, 'line');
    if (original.type !== 'line' || changed.type !== 'line') throw new Error('Expected road lines');
    assert.deepEqual(changed.filter, original.filter);
    assert.deepEqual(changed.paint?.['line-width'], original.paint?.['line-width']);
    assert.equal(changed.minzoom, original.minzoom);
    assert.notEqual(changed.paint?.['line-color'], original.paint?.['line-color']);
  }
  const casing = output.layers.find((layer) => layer.id === 'highway-primary-casing');
  const road = output.layers.find((layer) => layer.id === 'highway-primary');
  assert.ok(casing?.type === 'line' && road?.type === 'line');
  assert.notEqual(casing.paint?.['line-color'], road.paint?.['line-color'], 'casing remains visually distinct');
  for (const id of ['railway', 'highway-shield-us-interstate']) {
    assert.deepEqual(output.layers.find((layer) => layer.id === id), input.layers.find((layer) => layer.id === id));
  }
  assert.deepEqual(validateStyleMin(output).map((error: { message: string }) => error.message), []);
});

test('neighborhood landmarks reuse real POI data without duplicating labels at detail zoom', () => {
  const input = providerStyle();
  const output = appleMapsBasemapStyle(input);
  const detail = output.layers.find((layer) => layer.id === 'poi_r1');
  const landmark = output.layers.find((layer) => layer.id === 'stakeout-apple-landmarks');
  assert.ok(detail?.type === 'symbol' && landmark?.type === 'symbol');
  assert.equal(landmark.source, detail.source);
  assert.equal(landmark['source-layer'], 'poi');
  assert.equal(landmark.minzoom, 13);
  assert.equal(landmark.maxzoom, detail.minzoom);
  assert.deepEqual(landmark.layout?.['icon-image'], detail.layout?.['icon-image']);
  assert.deepEqual(landmark.layout?.['text-field'], detail.layout?.['text-field']);
  assert.equal(landmark.layout?.['icon-allow-overlap'], false);
  assert.equal(landmark.layout?.['text-allow-overlap'], false);
  assert.deepEqual(landmark.filter?.[1], detail.filter, 'provider rank/geometry filter stays intact');
  assert.equal(appleMapsBasemapStyle(output).layers.filter((layer) => layer.id === landmark.id).length, 1);
  const withoutPoi = { ...input, layers: input.layers.filter((layer) => layer.id !== 'poi_r1') };
  assert.equal(appleMapsBasemapStyle(withoutPoi).layers.length, withoutPoi.layers.length, 'never invent a source for styles without compatible POI data');
});

test('custom styles with legacy POI filters keep their original detailed POIs', () => {
  const input = providerStyle();
  const poi = input.layers.find((layer) => layer.id === 'poi_r1');
  assert.ok(poi?.type === 'symbol');
  poi.filter = ['all', ['>=', 'rank', 1], ['<', 'rank', 7]];
  const output = appleMapsBasemapStyle(input);
  assert.equal(output.layers.some((layer) => layer.id === 'stakeout-apple-landmarks'), false);
  const changed = output.layers.find((layer) => layer.id === poi.id);
  assert.ok(changed?.type === 'symbol');
  assert.deepEqual(changed.filter, poi.filter);
  assert.equal(changed.minzoom, poi.minzoom);
  assert.deepEqual(validateStyleMin(output).map((error: { message: string }) => error.message), []);
});
