'use client';
import { pinAi, readByFlags } from '@stakeout/core/aiFlags';
import { useEffect, useRef, useState } from 'react';
import { LayoutDashboard, MapPinned, Layers3, Sparkles, UsersRound, Globe2, Video, Share2, MoreHorizontal, RotateCcw, ArrowUpRight, ChevronRight, Search, Crosshair, SlidersHorizontal, FileText, ShieldCheck, Code2 } from 'lucide-react';
import ReportMetricsStrip from './ReportMetricsStrip';
import { ForecastCharts } from './ForecastCharts';
import { SearchDynamics } from './SearchDynamics';
import { ReceiptLineageDrawer, type ReceiptLineageTarget } from './ReceiptLineageDrawer';
import { ReportPointInspector } from './ReportPointInspector';
import { ReportAioTracker } from './ReportAioTracker';
import { ReportOrganicTracker } from './ReportOrganicTracker';
import { AppleMapsReport } from './AppleMapsReport';
import type { AppleSessionFields } from '@/lib/appleMapsReport';
import { reportLocalStyle, reportOneBox, reportPackReading, reportPackStyle, reportAiStyle, reportAioTriggered, REPORT_RANK_LEGEND, REPORT_MAP_COLORS } from '@/lib/reportMapStyle';
import { OneBoxBeacon, OneBoxKey } from './OneBoxBeacon';
import { paintOneBoxMarker } from '../lib/oneBoxMarker';
import './onebox-beacon.css';
import './report-workspace.css';
import { EvidencePanel } from './EvidencePanel';
import { DeviceIntegrityBadge } from './integrity/DeviceIntegrityBadge';
import Link from 'next/link';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import '@/lib/mapWorker';
import {
  CompetitorLeaderboard,
  type CompetitorMarketStat,
} from './CompetitorLeaderboard';
import { Protocol } from 'pmtiles';
import type { PinCensus } from '@stakeout/core/censusLookup';
import type { PinInsights } from '@stakeout/core/pinInsights';
import { ReportVerdict, RankDistributionCard, AiCoverageCard } from './ReportSummary';
import AiCitationsTab from '@/components/AiCitationsTab';
import { bandOf, reportSummary, type RankBucket, type FindingKind } from '../lib/reportSummary';
import { groundOwners, aiPosition, winningRadius } from '../lib/marketInsights';
import { combinedReading, combinedPin, combinedAiLabel, combinedTotals, COMBINED_LEGEND } from '../lib/combinedMap';
import { paintSplitPin } from '../lib/combinedPin';
import { PinEvidenceCard } from './PinEvidenceCard';
import { MarketInsights } from './MarketInsights';
import { buyingPower, nearWins, passesFilters, pointShares, NO_FILTERS, type BuyingPowerFilters } from '../lib/buyingPower';
import EmbedReport from './EmbedReport';
import { surfaceLabel } from '@stakeout/core/surfaces';
import { gridColumns, rankColor, rankTextColor, RANK_SCALE, columnColor, COLUMN_SCALE, RANK_KEYS, rankKey, ADS_SCALE, adsColor, NA_COLOR, type RankKey } from '../lib/gridColumns';
import { isLocalPackSurface, packMetricRank, type PackRankReading } from '@stakeout/core/localRank';
import { AI_TRIGGER_RING } from '../lib/aiMap';
import '@fontsource/ibm-plex-sans/latin-400.css';
import '@fontsource/ibm-plex-sans/latin-500.css';
import '@fontsource/ibm-plex-sans/latin-600.css';
import { includesMapPin, mapPinsForFocus, toggleMapFocus, type MapFocus } from '../lib/mapFocus';
import {
  CENSUS_LAYERS,
  CENSUS_SOURCE_LABEL,
  CENSUS_VINTAGE,
  LEVEL_LABEL,
  METRICS,
  autoLevelAt,
  describeArea,
  fillColor,
  fillOpacity,
  legend,
  levelZoomRange,
  declutterBasemap,
  quietBasemap,
  liftAboveShading,
  shadeStrength,
  quantileBreaks,
  extrusionHeight,
  type CensusArea,
  type CensusLayer,
  type CensusLevel,
  type CensusMetric,
} from '../lib/censusLayer';

let pmtilesReady = false;
/** The Census layer: the yearly tile file, drawn under the basemap's labels and the rank pins. */
function addCensusLayers(m: maplibregl.Map) {
  if (!pmtilesReady) {
    maplibregl.addProtocol('pmtiles', new Protocol().tile);
    pmtilesReady = true;
  }
  const beforeLabels = m.getStyle().layers?.find((l) => l.type === 'symbol')?.id;
  m.addSource('census', {
    type: 'vector',
    url: `pmtiles://${window.location.origin}/api/census/${CENSUS_VINTAGE}.pmtiles`,
    promoteId: 'id',
  });
  for (const layer of CENSUS_LAYERS) {
    m.addLayer(
      { id: `census-${layer}`, type: 'fill', source: 'census', 'source-layer': layer, layout: { visibility: 'none' }, paint: { 'fill-color': 'rgba(0,0,0,0)', 'fill-opacity': 0.55 } },
      beforeLabels,
    );
    m.addLayer(
      { id: `census-${layer}-line`, type: 'line', source: 'census', 'source-layer': layer, layout: { visibility: 'none' }, paint: { 'line-color': ['case', ['boolean', ['feature-state', 'hover'], false], '#7dd3fc', '#94a3b8'], 'line-opacity': ['case', ['boolean', ['feature-state', 'hover'], false], 0.95, 0.18], 'line-width': ['case', ['boolean', ['feature-state', 'hover'], false], 1.5, 0.75] } },
      beforeLabels,
    );
    m.addLayer(
      { id: `census-${layer}-3d`, type: 'fill-extrusion', source: 'census', 'source-layer': layer, layout: { visibility: 'none' }, paint: { 'fill-extrusion-color': '#74a9cf', 'fill-extrusion-height': 0, 'fill-extrusion-opacity': 0.88 } },
    );
  }
  // Lakes and roads sit above the shading, below the labels.
  liftAboveShading(m, beforeLabels);
}

/** The 3D grid: one column per point (height = buying power, colour = rank), lit for depth. */
/** Whether a pin stays lit: it passes the neighborhood filters, the rank-distribution band and the legend band. */
type ReportRankBand = RankBucket['key'] | 'outside';
function pinPasses(
  p: { status: string; census?: GridPinData['census'] },
  rank: number | null | undefined,
  f: { bpFilters: BuyingPowerFilters; rankBand: ReportRankBand | null; legendBand: RankKey | null },
  pack?: PackRankReading,
) {
  const metricRank = pack ? packMetricRank(pack) : rank ?? null;
  const matchesBand = f.rankBand === 'outside' ? pack?.kind === 'outside'
    : !f.rankBand || (metricRank !== undefined && bandOf(metricRank) === f.rankBand);
  return passesFilters(p.census, f.bpFilters) && matchesBand && (!f.legendBand || rankKey(p.status, rank) === f.legendBand);
}

/** A competitor's rank at every point, in the shape the map uses to show a business other than the target. */
function statFor(name: string, pins: GridPinData[]): CompetitorMarketStat {
  const key = (v: string) => v.trim().toLowerCase().replace(/\s+/g, ' ');
  const pinRanks: Record<string, number | null> = {};
  for (const p of pins) {
    const i = (p.topCompetitors ?? []).findIndex((n) => key(n) === key(name));
    pinRanks[p.id] = i >= 0 ? i + 1 : null;
  }
  return { businessName: name, normalizedKey: key(name), isTarget: false, pinRanks, aiCitedPinIds: {} } as unknown as CompetitorMarketStat;
}

/** A circle of `miles` around a point, as a line the map can draw. */
function ringAround(lat: number, lng: number, miles: number) {
  const pts: [number, number][] = [];
  for (let i = 0; i <= 72; i++) {
    const a = (i / 72) * 2 * Math.PI;
    pts.push([lng + (miles * Math.sin(a)) / (69.172 * Math.cos((lat * Math.PI) / 180)), lat + (miles * Math.cos(a)) / 69.0]);
  }
  return { type: 'FeatureCollection' as const, features: [{ type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: pts } }] };
}

function addGridColumns(m: maplibregl.Map, onPick: (id: string) => void) {
  m.addSource('grid-columns', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
  m.addLayer({
    id: 'grid-columns',
    type: 'fill-extrusion',
    source: 'grid-columns',
    layout: { visibility: 'none' },
    paint: {
      'fill-extrusion-color': ['get', 'color'],
      'fill-extrusion-height': ['get', 'h'],
      'fill-extrusion-base': 0,
      // Solid: any transparency greys the colours against the map underneath.
      'fill-extrusion-opacity': 1,
      'fill-extrusion-vertical-gradient': true,
    },
  });
  // Gentle shading, enough for each column to read as a solid shape. Stronger light turns the
  // sides nearly black, and a tall column's colour is then unreadable from the side.
  m.setLight({ anchor: 'viewport', color: '#ffffff', intensity: 0.55, position: [1.4, 200, 40] });
  m.on('click', 'grid-columns', (e) => {
    const id = e.features?.[0]?.properties?.id;
    if (id) onPick(String(id));
  });
  m.on('mouseenter', 'grid-columns', () => (m.getCanvas().style.cursor = 'pointer'));
  m.on('mouseleave', 'grid-columns', () => (m.getCanvas().style.cursor = ''));
}
export type GridPinData = AppleSessionFields & {
  id: string;
  rowIdx: number;
  colIdx: number;
  lat: number;
  lng: number;
  zip: string;
  city: string;
  stateCode: string;
  status: string;
  rankFound: number | null;
  packRank?: PackRankReading;
  finderTruncated?: boolean;
  startedAt?: string | Date | null;
  topCompetitors: string[] | null;
  hasAiOverview: boolean;
  targetCitedInAi: boolean;
  aiOverviewText: string | null;
  aiCitations: string[] | null;
  videoUrl: string | null;
  metaJsonUrl?: string | null;
  /** The raw evidence bundle: sent to admins only. */
  dumpsTarUrl?: string | null;
  /** The AI Overview capture and the page read behind it (JSON): sent to admins only. */
  aioCaptureUrl?: string | null;
  aioReadUrl?: string | null;
  /** Evidence was kept for this point (so its page can be rebuilt), whoever is looking. */
  hasBundle?: boolean;
  proxyMeta: {
    /** The internet provider the point ran on, as a display name. */
    isp: string | null;
    finderShown: boolean | null;
    rankFrom: string | null;
    noLocal?: boolean;
    aiPosition?: number | null;
    aiLead?: boolean;
  } | null;
  census?: PinCensus | null;
  insights?: PinInsights | null;
};
export type GridScanData = {
  /** On a shared report: the white-label name and logo it is shown under, when the owner has one. */
  brand?: { name: string; accent: string | null; logo: string | null } | null;
  /** Set when an admin is reading another account's scan: that account's email. */
  viewingFor?: string;
  /** Set for an admin: re-running failed points costs nothing (quality control). */
  rerunFree?: boolean;
  /** For the owner: whether the share link's visibility report carries Google's numbers. */
  shareGoogle?: boolean;
  /** For the owner of a finished 5×5 scan of a business with no paid listing: the points it was weak on. */
  bridge?: { weak: number; total: number; why: 'rank' | 'ai'; business: string; monthly: string; addon?: boolean } | null;
  id: string;
  targetBusiness: string;
  /** The name it was scanned as, when the owner has since merged it into another. */
  recordedBusiness?: string;
  /** The business's own website (a bare domain), when it was given. */
  targetDomain?: string | null;
  /** Google's ID for the business (/g/…), when it was given: AI answers are matched by it first. */
  targetKgmid?: string | null;
  keyword: string;
  status: string;
  createdAt: string;
  gridSize: number;
  spacingKm: number;
  /** "mobile", "mix" (mobile and residential) or "residential". */
  network?: string;
  centerLat: number;
  centerLng: number;
  totalPins: number;
  completedPins: number;
  failedPins: number;
  creditsCharged?: number;
  solv: number | null;
  arp: number | null;
  atrp: number | null;
  aioCitationRate: number | null;
  aioTriggerRate: number | null;
  targetType: string;
  trackAiOverviews: boolean;
  pins: GridPinData[];
};
export function GeoGridDashboard({
  identifier,
  studio = false,
  shared = false,
  initialMapMode = 'rank',
  initialTab = 'overview',
  initialPin = null,
}: {
  identifier: string;
  studio?: boolean;
  shared?: boolean;
  /** Which map view opens first; the demo page deep-links to one. */
  initialMapMode?: 'combined' | 'rank' | 'ai' | 'ads';
  /** Tab and point that open first; the demo page uses them to land on one point's evidence. */
  initialTab?: 'overview' | 'organic' | 'ai' | 'evidence';
  initialPin?: string | null;
}) {
  const [scan, setScan] = useState<GridScanData | null>(null),
    [selected, select] = useState<string | null>(initialPin),
    [error, setError] = useState(''),
    [share, setShare] = useState(''),
    // Which report the link opens (null: this scan has only the classic one).
    [shareView, setShareView] = useState<'v2' | 'classic' | null>(null),
    [copied, setCopied] = useState(false),
    // The live embed panel (Agency and up: an iframe for client dashboards).
    [embedOpen, setEmbedOpen] = useState(false),
    // Whether the share link's visibility report carries Google's numbers (null: as the scan says).
    [googleOnShare, setGoogleOnShare] = useState<boolean | null>(null),
    [projected, project] = useState<CompetitorMarketStat | null>(null),
    [mapWarning, setMapWarning] = useState('');
  const [tab, setTab] = useState<'overview' | 'tracker' | 'organic' | 'competitors' | 'ai' | 'evidence' | 'inference'>(initialTab);
  const handleInspectLineage = (lineage: any, pin: any) => setLineageTarget({ lineage, pin });
  const handleJumpToEvidence = (target: ReceiptLineageTarget) => { const id=target.lineage.gridPinId; if(id){setEvidenceFilterPinId(id);select(id);} setTab('evidence'); };
  const [forecastHorizon, setForecastHorizon] = useState<7|14|30>(7);
  const [lineageTarget, setLineageTarget] = useState<ReceiptLineageTarget | null>(null);
  const [evidenceFilterPinId, setEvidenceFilterPinId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<'competitors' | 'sources' | 'distribution' | 'neighborhoods' | 'summary'>('competitors');
  const [censusMetric, setCensusMetric] = useState<CensusMetric>(CENSUS_VINTAGE ? 'income' : 'off'),
    [censusLevel, setCensusLevel] = useState<CensusLevel>('auto'),
    [censusArea, setCensusArea] = useState<CensusArea | null>(null),
    [mapZoom, setMapZoom] = useState(11),
    [mapReady, setMapReady] = useState(false),
    [bpFilters, setBpFilters] = useState<BuyingPowerFilters>(NO_FILTERS),
    [view3d, setView3d] = useState(false),
    // What the pins show: the local rank, the business's place in the AI Overview's list, or the
    // number of sponsored results above it.
    [mapMode, setMapMode] = useState<'combined' | 'rank' | 'ai' | 'ads'>(initialMapMode),
    // Combined view: show only the points the AI Overview recommends while the local results leave them out.
    [recommendedOnly, setRecommendedOnly] = useState(false),
    // Combined view: one headline per pin, or each pin split in two (AI Overview over local results).
    [pinStyle, setPinStyle] = useState<'best' | 'split'>('best'),
    // A band picked in the map's legend: pins outside it are dimmed. And whether the purple ring
    // (an AI Overview appeared at that location, whether or not it included the business) is drawn.
    [legendBand, setLegendBand] = useState<RankKey | null>(null),
    // A named selection owns its set: other points are omitted from markers and 3D features.
    [mapFocus, setMapFocus] = useState<MapFocus | null>(null),
    [aiRing, setAiRing] = useState(true),
    [finding, setFinding] = useState<FindingKind | null>(null),
    [style3d, setStyle3d] = useState<'columns' | 'areas'>('columns'),
    [colorScale, setColorScale] = useState<'market' | 'national'>('market'),
    [marketBreaks, setMarketBreaks] = useState<number[] | null>(null),
    [reloadKey, setReloadKey] = useState(0),
    [rerunBusy, setRerunBusy] = useState(false),
    [stopBusy, setStopBusy] = useState(false),
    // A rank band chosen in the Rank distribution card: pins outside it are dimmed on the map.
    [rankBand, setRankBand] = useState<ReportRankBand | null>(null),
    [rerunNote, setRerunNote] = useState('');
  const oneBoxTemplates = useRef<HTMLDivElement>(null);
  const container = useRef<HTMLDivElement>(null),
    map = useRef<maplibregl.Map | null>(null);
  const aiFocus = mapFocus?.kind === 'ai' ? mapFocus.key : null;
  const nearFocused = mapFocus?.kind === 'near-wins';
  const packMap = mapMode === 'rank' && isLocalPackSurface(scan?.targetType);
  function packReading(p: GridPinData) {
    return reportPackReading(p, projected ? projected.pinRanks[p.id] ?? null : undefined, scan?.targetBusiness);
  }
  function focusPoints(next: MapFocus | null) {
    setMapFocus(next);
    if (next && selected && !includesMapPin(next, selected)) select(null);
  }
  function restoreAllPoints() {
    setMapFocus(null);
    setFinding(null);
    setRankBand(null);
    setLegendBand(null);
    setRecommendedOnly(false);
  }
  useEffect(() => {
    setMapFocus(null);
    setFinding(null);
    project(null);
  }, [identifier]);
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      let retry = true;
      try {
        const r = await fetch(
            '/api/' + (shared ? 'share/' : 'scans/') + identifier,
            { cache: 'no-store' },
          ),
          d = await r.json();
        if (!r.ok) {
          if (r.status === 404 || r.status === 401) retry = false;
          throw Error(d.error);
        }
        if (alive) {
          setScan(d);
          select((current) => current && d.pins?.some((p: GridPinData) => p.id === current) ? current : (d.pins?.find((p: GridPinData) => p.rowIdx === Math.floor(d.gridSize / 2) && p.colIdx === Math.floor(d.gridSize / 2))?.id ?? d.pins?.[0]?.id ?? null));
          setError('');
        }
        retry = ['QUEUED', 'RUNNING'].includes(d.status);
      } catch (e) {
        if (alive) setError((e as Error).message);
      } finally {
        if (alive && retry) timer = setTimeout(load, 5000);
      }
    }
    void load();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [identifier, shared, reloadKey]);
  useEffect(() => {
    if (!scan || scan.targetType === 'mobile_apple' || !container.current) return;
    try {
      const m = new maplibregl.Map({
        container: container.current,
        style:
          process.env.NEXT_PUBLIC_MAP_STYLE_URL ||
          'https://tiles.openfreemap.org/styles/dark',
        center: [scan.centerLng, scan.centerLat],
        zoom: 11,
      });
      m.addControl(new maplibregl.NavigationControl());
      map.current = m;
      m.on('load', () => {
        declutterBasemap(m);
        // The report's base steps back so the pins are the only strong colour on the map.
        quietBasemap(m);
        if (CENSUS_VINTAGE) {
          try {
            addCensusLayers(m);
            const pick = (e: maplibregl.MapMouseEvent) => {
              const visible = CENSUS_LAYERS.flatMap((l) => [`census-${l}`, `census-${l}-3d`]).filter(
                (id) => m.getLayer(id) && m.getLayoutProperty(id, 'visibility') === 'visible',
              );
              const f = visible.length ? m.queryRenderedFeatures(e.point, { layers: visible })[0] : undefined;
              setCensusArea(f ? describeArea(f.sourceLayer as CensusLayer, f.properties ?? {}) : null);
              const next = f?.sourceLayer && f.id !== undefined ? { source: 'census', sourceLayer: f.sourceLayer, id: f.id } : null;
              if (hovered && (!next || next.id !== hovered.id || next.sourceLayer !== hovered.sourceLayer))
                m.setFeatureState(hovered, { hover: false });
              if (next) m.setFeatureState(next, { hover: true });
              hovered = next;
            };
            let hovered: { source: string; sourceLayer: string; id: string | number } | null = null;
            m.on('mousemove', pick);
            m.on('click', pick);
            m.on('mouseout', () => {
              setCensusArea(null);
              if (hovered) m.setFeatureState(hovered, { hover: false });
              hovered = null;
            });
          } catch (e) {
            console.error('[census layer]', e);
          }
        }
        try {
          addGridColumns(m, select);
        } catch (e) {
          console.error('[3D grid]', e);
        }
        try {
          // Place names stay readable over the neighbourhood shading: a dark halo behind each label.
          for (const layer of m.getStyle().layers ?? [])
            if (layer.type === 'symbol') {
              m.setPaintProperty(layer.id, 'text-halo-color', '#020617');
              m.setPaintProperty(layer.id, 'text-halo-width', 1.6);
            }
          // The winning radius: a dashed ring around the business, filled in when the scan is known.
          m.addSource('win-radius', { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
          m.addLayer({ id: 'win-radius', type: 'line', source: 'win-radius', paint: { 'line-color': '#e2e8f0', 'line-width': 2, 'line-dasharray': [3, 2.5], 'line-opacity': 0.85 } });
        } catch (e) {
          console.error('[map extras]', e);
        }
        setMapZoom(m.getZoom());
        setMapReady(true);
      });
      m.on('zoomend', () => setMapZoom(m.getZoom()));
      const bounds = new maplibregl.LngLatBounds();
      scan.pins.forEach((p) => bounds.extend([p.lng, p.lat]));
      if (!bounds.isEmpty())
        m.fitBounds(bounds, { padding: 52, maxZoom: 14, duration: 0 });
      return () => {
        setMapReady(false);
        m.remove();
        map.current = null;
      };
    } catch {
      setMapWarning(
        'Map rendering is unavailable. Use the pin selector below.',
      );
    }
  }, [scan?.id]);
  useEffect(() => {
    const m = map.current;
    if (!m || !mapReady || !m.getSource('census')) return;
    const breaks = colorScale === 'market' ? marketBreaks : null;
    const areas3d = view3d && style3d === 'areas';
    for (const layer of CENSUS_LAYERS) {
      const range = censusMetric === 'off' ? null : levelZoomRange(censusLevel, layer);
      const show = (id: string, on: boolean) => {
        m.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
        if (on && range) m.setLayerZoomRange(id, range[0], range[1]);
      };
      show(`census-${layer}`, Boolean(range) && !areas3d);
      show(`census-${layer}-line`, Boolean(range));
      show(`census-${layer}-3d`, Boolean(range) && areas3d);
      if (range && censusMetric !== 'off') {
        const color = fillColor(censusMetric, breaks) as never;
        m.setPaintProperty(`census-${layer}`, 'fill-color', color);
        // Behind the 3D columns the neighbourhood shading steps back, so the columns stand clear of it.
        m.setPaintProperty(`census-${layer}`, 'fill-opacity', fillOpacity(censusMetric, shadeStrength(mapMode, view3d && style3d === 'columns')) as never);
        m.setPaintProperty(`census-${layer}-3d`, 'fill-extrusion-color', color);
      }
    }
    if (censusMetric === 'off') setCensusArea(null);
  }, [censusMetric, censusLevel, mapReady, colorScale, marketBreaks, view3d, style3d, mapMode]);
  // "Compare within this market": colour steps from the areas loaded around the grid.
  useEffect(() => {
    const m = map.current;
    if (!m || !mapReady || !m.getSource('census') || colorScale !== 'market' || censusMetric === 'off') return;
    const compute = () => {
      const level = censusLevel === 'auto' ? autoLevelAt(m.getZoom()) : censusLevel;
      const prop = METRICS[censusMetric].prop;
      const seen = new Set<string>(),
        values: number[] = [];
      for (const f of m.querySourceFeatures('census', { sourceLayer: level })) {
        const id = String(f.properties?.id ?? ''),
          v = Number(f.properties?.[prop]);
        if (!id || seen.has(id) || !Number.isFinite(v)) continue;
        seen.add(id);
        values.push(v);
      }
      const b = quantileBreaks(censusMetric, values);
      setMarketBreaks((prev) => (JSON.stringify(prev) === JSON.stringify(b) ? prev : b));
    };
    compute();
    m.on('idle', compute);
    return () => {
      m.off('idle', compute);
    };
  }, [mapReady, colorScale, censusMetric, censusLevel]);
  useEffect(() => {
    const frame = requestAnimationFrame(() => map.current?.resize());
    return () => cancelAnimationFrame(frame);
  }, [tab]);
  // The 3D grid's columns follow the ranks shown (competitor view), the filters and the data.
  useEffect(() => {
    const m = map.current;
    if (!m || !mapReady || !scan || !m.getSource('grid-columns')) return;
    const byId = new Map(scan.pins.map((p) => [p.id, p]));
    const rankOf = (p: { id: string; rankFound: number | null }) => projected ? (projected.pinRanks[p.id] ?? null) : p.rankFound;
    const fc = gridColumns(
      scan.pins,
      pointShares(scan.pins),
      rankOf,
      scan.spacingKm,
      (p) => {
        const point = byId.get(p.id)!;
        return !mapFocus && !pinPasses(point, rankOf(point), { bpFilters, rankBand, legendBand }, packMap ? packReading(point) : undefined);
      },
      (p) => includesMapPin(mapFocus, p.id),
    );
    for (const feature of fc.features) {
      const point = byId.get(feature.properties.id);
      if (!point || feature.properties.color === '#1e293b') continue;
      feature.properties.color = packMap || point.finderTruncated ? reportPackStyle(point.status, packReading(point)).fill
        : point.proxyMeta?.noLocal ? REPORT_MAP_COLORS.neutral : reportLocalStyle(point.status, rankOf(point)).fill;
    }
    (m.getSource('grid-columns') as maplibregl.GeoJSONSource).setData(fc as never);
    m.setLayoutProperty('grid-columns', 'visibility', view3d && style3d === 'columns' ? 'visible' : 'none');
  }, [scan, projected, bpFilters, rankBand, legendBand, mapFocus, mapReady, view3d, style3d, packMap]);
  // Entering 3D tilts and turns the camera; leaving it flattens the view. Only on the switch itself,
  // so changing the metric never undoes the angle a viewer chose.
  useEffect(() => {
    const m = map.current;
    if (!m || !mapReady) return;
    m.easeTo(view3d ? { pitch: 58, bearing: -18, duration: 1400 } : { pitch: 0, bearing: 0, duration: 900 });
  }, [view3d, mapReady]);
  // The columns (or neighborhoods) grow out of the ground whenever they appear.
  useEffect(() => {
    const m = map.current;
    if (!m || !mapReady || !view3d) return;
    const prop = censusMetric === 'off' ? 'inc' : METRICS[censusMetric].prop;
    let start: number | null = null,
      raf = 0;
    const grow = (t: number) => {
      start ??= t;
      const k = Math.min(1, (t - start) / 1300),
        ease = 1 - Math.pow(1 - k, 3);
      if (style3d === 'columns' && m.getLayer('grid-columns'))
        m.setPaintProperty('grid-columns', 'fill-extrusion-height', ['*', ['get', 'h'], ease]);
      if (style3d === 'areas')
        for (const layer of CENSUS_LAYERS)
          if (m.getLayer(`census-${layer}-3d`))
            m.setPaintProperty(`census-${layer}-3d`, 'fill-extrusion-height', [
              '*',
              ['case', ['has', prop], extrusionHeight(layer), 0],
              ease,
            ] as never);
      if (k < 1) raf = requestAnimationFrame(grow);
    };
    raf = requestAnimationFrame(grow);
    return () => cancelAnimationFrame(raf);
  }, [view3d, style3d, mapReady, censusMetric, scan?.id]);
  // One point's combined reading (AI Overview + local results), for whichever business is shown.
  // The tracked business's place in a point's AI Overview: its card's place when the overview was
  // read with the four flags (featured inline or only named: no number), else its place in the list
  // the earlier reading kept. Another business shown instead: the list it is named in.
  const aiPlaceOf = (p: GridPinData, name: string) => {
    const ins = p.insights?.v === 1 ? p.insights : null;
    const a = projected ? null : pinAi({ ...p, hasAiOverview: reportAioTriggered(p) });
    if (a && readByFlags(a)) return a.featured?.kind === 'card' ? { pos: a.featured.card_position } : null;
    const place = ins ? aiPosition(ins.ai.named, name) : null;
    return place ?? (!projected && p.proxyMeta?.aiPosition != null ? { pos: p.proxyMeta.aiPosition } : null);
  };
  const readCombined = (p: GridPinData) => {
    const name = projected?.businessName ?? scan?.targetBusiness ?? '';
    const place = aiPlaceOf(p, name);
    const a = projected ? null : pinAi({ ...p, hasAiOverview: reportAioTriggered(p) });
    const triggered = reportAioTriggered(p);
    const rankFrom = p.proxyMeta?.finderShown === false ? (p.proxyMeta.rankFrom ?? 'ai_overview_list') : null;
    return combinedReading({
      rank: (projected ? (projected.pinRanks as Record<string, number | null | undefined>)[p.id] : p.rankFound) ?? null,
      rankFrom: !triggered && rankFrom === 'ai_overview_list' ? 'none' : rankFrom,
      localUnknown: p.finderTruncated && packReading(p).kind === 'unknown',
      hasAiOverview: triggered,
      aiUnknown: triggered && (a?.state === 'unparsed' || a?.state === 'none'),
      cited: triggered && (projected ? Boolean(projected.aiCitedPinIds[p.id]) || Boolean(place) : a!.visible === true),
      aiPos: triggered ? place?.pos ?? (a && readByFlags(a) ? null : (p.proxyMeta?.aiPosition ?? null)) : null,
    });
  };
  useEffect(() => {
    if (!map.current || !scan) return;
    const m = map.current;
    const markers = mapPinsForFocus(scan.pins, mapFocus).map((p) => {
      const rank = projected ? projected.pinRanks[p.id] : p.rankFound;
      const aioTriggered = p.status === 'COMPLETED' && reportAioTriggered(p);
      const el = document.createElement('button');
      el.type = 'button';
      el.className = 'report-map-pin';
      el.setAttribute('aria-pressed', String(selected === p.id));
      const localVisual = p.finderTruncated ? reportPackStyle(p.status, packReading(p)) : reportLocalStyle(p.status, rank);
      el.style.border = `1.5px solid ${localVisual.border}`;
      el.style.borderRadius = mapMode === 'ai' ? '7px' : '50%';
      el.style.width = el.style.height = '34px';
      // On a 3D column the label takes the column's own (brighter) shade.
      let fill: string = localVisual.fill;
      // No map pack on that page: the local rank is not applicable (grey), not "20+".
      const na = p.status === 'COMPLETED' && !projected && Boolean(p.proxyMeta?.noLocal);
      if (na) fill = REPORT_MAP_COLORS.neutral;
      // YOU / RIVAL always refers to the tracked business, even when comparing competitors.
      const panel = packMap || mapMode === 'combined' ? reportOneBox(p, scan.targetType, scan.targetBusiness) : null;
      let text = na ? '–' : localVisual.text;
      // In AI place: a point with no AI Overview is a small muted dot; one that names the business stands out.
      let quiet = false, standout = false;
      let aiDetail: string | null = null;
      let combined: ReturnType<typeof combinedReading> | null = null;
      const ins = p.insights?.v === 1 ? p.insights : null;
      const pack = packMap ? packReading(p) : undefined;
      const packVisual = pack && reportPackStyle(p.status, pack);
      if (packVisual) {
        fill = packVisual.fill;
        el.style.borderColor = packVisual.border;
        text = packVisual.text;
      } else if (p.status === 'FAILED' && mapMode === 'ai') {
        // (In this view the cross says the business is not in the answer.)
        text = '!';
      } else if (p.status === 'COMPLETED' && mapMode === 'ai') {
        const place = aiPlaceOf(p, projected?.businessName ?? scan.targetBusiness);
        const visual = reportAiStyle(p, { position: place?.pos, projectedVisible: projected ? Boolean(projected.aiCitedPinIds[p.id]) : undefined });
        fill = visual.fill;
        el.style.borderColor = visual.border;
        text = visual.text;
        quiet = visual.quiet;
        standout = visual.standout;
        aiDetail = visual.detail;
      } else if (p.status === 'COMPLETED' && mapMode === 'combined') {
        // The same pin as the other views: its colour says where the business shows, the label its best placement.
        combined = readCombined(p);
        // Purple with its AI place when the business is in the AI Overview; "N/A" where the page
        // had no local pack; otherwise the Pack rank colours ("20+" red when it is not in the pack).
        const pin = combinedPin(combined, na);
        fill = pin.from === 'local' && !panel ? localVisual.fill : pin.fill;
        text = pin.from === 'local' && !panel ? localVisual.text : pin.text;
      } else if (p.status === 'COMPLETED' && mapMode === 'ads') {
        const ads = ins?.adsAboveYou ?? null;
        fill = adsColor(ads);
        text = ads == null ? '?' : String(ads);
      }
      el.style.backgroundColor = fill;
      el.style.color = quiet ? '#64748b' : rankTextColor(fill);
      el.textContent = text;
      if (text.length > 3) el.style.fontSize = '10px';
      // Combined view, 50/50 split: the top half is the AI Overview, the bottom half the local results.
      if (panel) paintOneBoxMarker(el, oneBoxTemplates.current, panel.own, combined);
      else if (combined && pinStyle === 'split') paintSplitPin(el, combined);
      if (quiet) {
        el.style.width = el.style.height = '22px';
        el.style.border = '1px solid #475569';
        el.style.fontSize = '11px';
      } else if (standout) el.style.width = el.style.height = '38px';
      // The ring records the page surface, not the tracked business's result. Red negatives and
      // unread answers get it too; the rank fill and number underneath stay untouched.
      el.style.boxShadow = aioTriggered && aiRing ? `0 0 0 ${panel ? 6 : 4}px ${AI_TRIGGER_RING}` : '';
      el.style.outline = selected === p.id ? '2px solid #DE2529' : '';
      el.style.outlineOffset = selected === p.id ? (panel ? '8px' : '6px') : '';
      el.style.opacity = (mapFocus || pinPasses(p, rank, { bpFilters, rankBand, legendBand }, pack)) && !(mapMode === 'combined' && recommendedOnly && (combined?.kind !== 'ai' || combined.localUnknown)) ? '1' : '0.25';
      // What the page showed, in words (rank view): why a point is N/A or 1-Box rather than a rank.
      const shown =
        p.status !== 'COMPLETED' || projected
          ? p.status
          : na
            ? aioTriggered
              ? 'No map pack or single-business panel on page one: Google showed an AI Overview only'
              : 'No map pack, single-business panel or AI Overview on page one'
            : rank
              ? 'Rank #' + rank + ' in the local results'
              : 'Not found in the captured local results';
      const description = panel
        ? panel.description
        : packVisual?.detail ?? aiDetail ?? combined?.detail ?? shown;
      el.title = 'Pin ' + (p.rowIdx + 1) + ',' + (p.colIdx + 1) + ' · ' + description +
        (panel && combined?.ai != null ? ' · ' + combinedAiLabel(combined.ai) : aioTriggered && mapMode !== 'ai' ? ' · AI Overview triggered at this location' : '');
      el.setAttribute('aria-label', el.title);
      el.onclick = () => select(p.id);
      return new maplibregl.Marker({ element: el, opacity: packMap ? el.style.opacity : undefined })
        .setLngLat([p.lng, p.lat])
        .addTo(m);
    });
    // The business itself, at the centre of the grid.
    const home = document.createElement('div');
    home.title = scan.targetBusiness;
    home.setAttribute('aria-label', scan.targetBusiness + ': the centre of the grid');
    home.style.cssText = 'width:19px;height:19px;display:grid;place-items:center;color:#fff;border-radius:50%;background:#DE2529;border:1px solid #f1787b;box-shadow:0 0 0 4px #de252925;pointer-events:none';
    home.textContent = '⌂';
    // Offset up and to the right: the business usually sits on the grid's centre point, whose pin must stay readable.
    markers.push(new maplibregl.Marker({ element: home, offset: [19, -19] }).setLngLat([scan.centerLng, scan.centerLat]).addTo(m));
    return () => {
      markers.forEach((v) => v.remove());
    };
  }, [scan, projected, bpFilters, rankBand, view3d, style3d, mapMode, legendBand, aiRing, mapFocus, recommendedOnly, pinStyle, selected, packMap]);
  // The winning radius, drawn around the business: how far out it holds the top 3.
  const radiusMiles = scan ? (winningRadius(scan.pins, { lat: scan.centerLat, lng: scan.centerLng })?.radius ?? null) : null;
  // Points where Google answered with one business and no map pack, and who holds them.
  const combinedStats = scan ? combinedTotals(scan.pins.filter((x) => x.status === 'COMPLETED').map(readCombined)) : null;
  useEffect(() => {
    const m = map.current;
    if (!m || !mapReady || !scan) return;
    const src = m.getSource('win-radius') as maplibregl.GeoJSONSource | undefined;
    if (!src) return;
    src.setData(radiusMiles ? ringAround(scan.centerLat, scan.centerLng, radiusMiles) : { type: 'FeatureCollection', features: [] });
  }, [scan, mapReady, radiusMiles]);
  async function changeShare(action: string) {
    try {
      const google = scan?.targetType === 'mobile_apple' ? false : googleOnShare ?? scan?.shareGoogle ?? true;
      const r = await fetch('/api/scans/' + identifier, {
          method: 'POST',
          body: JSON.stringify(action === 'share' ? { action, google } : { action }),
        }),
        v = await r.json();
      if (!r.ok) throw Error(v.error);
      setShare(v.url ?? (v.path ? window.location.origin + v.path : ''));
      setShareView(v.shareView ?? null);
      setCopied(false);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    }
  }
  /** Which report the share link opens. */
  async function changeShareView(view: 'v2' | 'classic') {
    const before = shareView;
    setShareView(view);
    try {
      const r = await fetch('/api/scans/' + identifier, { method: 'POST', body: JSON.stringify({ action: 'share_view', view }) });
      const v = await r.json();
      if (!r.ok) throw Error(v.error);
      setError('');
    } catch (e) {
      setShareView(before);
      setError((e as Error).message);
    }
  }
  async function copyShare() {
    try {
      await navigator.clipboard.writeText(share);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setError('Copying is blocked in this browser. Select the link and copy it.');
    }
  }
  /** Whether the shared visibility report carries Google's numbers (listing activity, Search Console, Analytics). */
  async function changeShareGoogle(on: boolean) {
    setGoogleOnShare(on);
    try {
      const r = await fetch('/api/scans/' + identifier, { method: 'POST', body: JSON.stringify({ action: 'share_google', on }) });
      const v = await r.json();
      if (!r.ok) throw Error(v.error);
      setGoogleOnShare(v.shareGoogle);
    } catch (e) {
      setGoogleOnShare(!on);
      setError((e as Error).message);
    }
  }
  /**
   * Re-runs failed points (all of them, or the ones given): charged per point, refunded if they fail again; free when an
   * admin re-runs them. An admin can also give finished points: each keeps its result until the new one is in.
   */
  async function rerun(pinIds?: string[]) {
    setRerunBusy(true);
    setRerunNote('');
    try {
      const r = await fetch('/api/scans/' + identifier, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'rerun', pinIds }),
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.error);
      setRerunNote(
        `Re-running ${d.points === 1 ? '1 point' : `${d.points} points`}${d.free ? ' at no charge' : d.credits ? ` (${d.credits} phone session${d.credits === 1 ? '' : 's'}, refunded if it fails again)` : ''}. They run next on the first free phone.`,
      );
      setReloadKey((k) => k + 1);
    } catch (e) {
      setRerunNote((e as Error).message);
    } finally {
      setRerunBusy(false);
    }
  }
  /** Stops the scan: finished points are kept, the rest are refunded, and a phone that is mid-search is cancelled. */
  async function stop() {
    if (!window.confirm('Stop this scan? Finished points are kept, and every point that has not finished is refunded.')) return;
    setStopBusy(true);
    setRerunNote('');
    try {
      const r = await fetch('/api/scans/' + identifier, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'stop' }),
      });
      const d = await r.json();
      if (!r.ok) throw Error(d.error);
      setRerunNote(`Stopped: ${d.stopped === 1 ? '1 point' : `${d.stopped} points`} refunded.`);
      setReloadKey((k) => k + 1);
    } catch (e) {
      setRerunNote((e as Error).message);
    } finally {
      setStopBusy(false);
    }
  }
  if (!scan) return <div className="report-workspace report-loading" role="status"><Crosshair size={24} /><p>{error || 'Loading search intelligence…'}</p><span>Preparing the map and point receipts</span></div>;
  if (scan.targetType === 'mobile_apple') return (
    <AppleMapsReport
      scan={scan}
      shared={shared}
      selected={selected}
      onSelect={select}
      onShare={!shared && !scan.viewingFor ? () => { void changeShare('share'); } : undefined}
      onRevokeShare={!shared && !scan.viewingFor ? () => { void changeShare('revoke'); } : undefined}
      shareUrl={share}
      error={error}
      statusActions={!shared ? <>
        {['RUNNING', 'QUEUED', 'SCHEDULED'].includes(scan.status) && <button type="button" disabled={stopBusy} onClick={stop}>{stopBusy ? 'Stopping…' : scan.status === 'SCHEDULED' ? 'Cancel scheduled scan' : 'Stop scan'}</button>}
        {scan.failedPins > 0 && <button type="button" disabled={rerunBusy} onClick={() => rerun()}>{rerunBusy ? 'Starting…' : `Re-run ${scan.failedPins === 1 ? 'the failed point' : `${scan.failedPins} failed points`}`}{scan.viewingFor || scan.rerunFree ? ' at no charge' : scan.creditsCharged && scan.totalPins ? ` (${(scan.creditsCharged / scan.totalPins) * scan.failedPins} phone sessions)` : ''}</button>}
        {rerunNote && <p role="status">{rerunNote}</p>}
      </> : undefined}
    />
  );
  const pin = scan.pins.find((p) => p.id === selected);
  const admin = !shared && Boolean(scan.viewingFor || scan.rerunFree);
  // Finished points whose page had local results that were not read far enough to know the rank.
  const rankUnknown = admin ? scan.pins.filter((p) => p.status === 'COMPLETED' && p.packRank?.kind === 'unknown').map((p) => p.id) : [];
  const rankOf = (p: { id: string; rankFound: number | null }) =>
    projected ? ((projected.pinRanks as Record<string, number | null | undefined>)[p.id] ?? null) : p.rankFound;
  const bp = buyingPower(scan.pins, bpFilters, rankOf);
  // The cheapest wins: the target's points ranked #4 to #6 in $100k+ neighborhoods, and what winning them would add.
  const near = nearWins(scan.pins);
  const hasCensus = scan.pins.some((p) => p.census?.tract?.inc != null);
  const filtering = bpFilters.minOwnerPct > 0 || bpFilters.minIncome > 0;
  const pct = (v: number | null) => (v === null ? 'n/a' : `${v.toFixed(1)}%`);
  const pinArea = pin?.census?.bg?.inc != null && pin.census.bg.rel !== 0
    ? describeArea('bg', pin.census.bg)
    : pin?.census?.tract
      ? describeArea('tract', pin.census.tract)
      : null;
  const pinZip = pin?.census?.zcta ? describeArea('zcta', pin.census.zcta) : null;
  const completed = scan.pins.filter((p) => p.status === 'COMPLETED');
  const packKinds = packMap ? completed.map((p) => packReading(p).kind) : [];
  const panels = (packMap || mapMode === 'combined') ? completed.map(p => reportOneBox(p, scan.targetType, scan.targetBusiness)) : [];
  const ownPanels = panels.filter(panel => panel?.own).length;
  const otherPanels = panels.filter(panel => panel?.own === false).length;
  const midpoint = scan.pins.find((p) => p.rowIdx === Math.floor(scan.gridSize / 2) && p.colIdx === Math.floor(scan.gridSize / 2));
  const market = [midpoint?.city, midpoint?.stateCode].filter(Boolean).join(', ');
  const reportDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'America/New_York', timeZoneName: 'short' }).format(new Date(scan.createdAt));
  const reportQuery = shared ? 'share=' + encodeURIComponent(identifier) : 'scan=' + encodeURIComponent(scan.id);
  const reportHref = '/reports/visibility.html?' + reportQuery;
  const briefHref = '/reports/brief.html?' + reportQuery;
  const sharedVisibilityHref = share.replace(/\/share\/([^/?#]+).*$/, (_, t: string) => '/reports/visibility.html?share=' + encodeURIComponent(t));
  const sharedBriefHref = share.replace(/\/share\/([^/?#]+).*$/, (_, t: string) => '/reports/brief.html?share=' + encodeURIComponent(t));
  const openView = (next: typeof tab) => {
    if (next !== 'overview' && next !== 'tracker') document.querySelectorAll<HTMLVideoElement>('.report-map-workspace video').forEach((video) => video.pause());
    setTab(next);
    if (next === 'overview' || next === 'tracker') {
      setMapMode(next === 'tracker' ? 'ai' : 'rank');
      restoreAllPoints();
      project(null);
    }
  };
  const views = [
    { key: 'overview', label: 'Overview', icon: LayoutDashboard },
    { key: 'tracker', label: 'AIO tracker', icon: Sparkles },
    { key: 'organic', label: 'Website results', icon: Search },
    { key: 'competitors', label: 'Competitors', icon: UsersRound },
    { key: 'ai', label: 'AI sources', icon: Globe2 },
    { key: 'evidence', label: 'Evidence', icon: Video },
    { key: 'inference', label: 'Inference', icon: Sparkles },
  ] as const;
  return (
    <div className="report-workspace">
      {scan.viewingFor && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-950/30 px-4 py-2 text-sm text-amber-200">
          Quality-control view: this scan belongs to {scan.viewingFor}. You can read it, stop it and re-run its failed points at no charge to them; sharing and schedules stay with the owner.{' '}
          <a href="/admin/scans" className="underline">All scans</a>
        </div>
      )}
      <header className="report-header">
        <div className="report-title-block">
          <div className="report-eyebrow"><Crosshair size={13} /> {shared && scan.brand ? scan.brand.name : 'STAKEOUT'} <span>/</span> SEARCH INTELLIGENCE <span className={'report-state report-state-' + scan.status.toLowerCase()}>{scan.status === 'COMPLETED' ? 'Completed' : scan.status === 'PARTIAL' ? 'Partial' : scan.status.toLowerCase()}</span></div>
          <h1>{scan.targetBusiness}</h1>
          {scan.recordedBusiness && <p className="mb-1 text-xs text-slate-400">Google showed this listing as “{scan.recordedBusiness}” when this scan ran.</p>}
          <div className="report-query"><Search size={14} /><strong>{scan.keyword}</strong>{market && <><span className="report-divider" />{market}</>}<span className="report-divider" />{scan.gridSize} × {scan.gridSize} grid</div>
        </div>
        <div className="report-actions">
          {shared && scan.brand?.logo && <img src={scan.brand.logo} alt={scan.brand.name} className="report-brand-logo" />}
          {!shared && studio && scan.id === identifier && scan.targetType === 'mobile_chrome' && ['COMPLETED','PARTIAL'].includes(scan.status) && scan.completedPins > 0 &&
            <a href={'/scans/' + encodeURIComponent(scan.id) + '/report-v2/studio'} className="report-button report-button-primary">Try Reporting 2.0 <span aria-hidden="true">↗</span></a>}
          <a href={reportHref} target="_blank" rel="noopener" className="report-button" title={shared ? 'Visibility across all shared keywords and scans for this business' : 'Visibility across all keywords and scan history for this business'}><FileText size={14} /> Client report</a>
          <a href={briefHref} target="_blank" rel="noopener" className="report-button" title="Revenue Brief: recorded activity, estimated opportunity, and next steps"><ArrowUpRight size={14} /> Revenue brief</a>
          {!shared && <button type="button" onClick={() => setEmbedOpen((v) => !v)} className="report-button"><Code2 size={14} /> Embed</button>}
          {!shared && <button type="button" onClick={() => changeShare('share')} className="report-button report-button-primary"><Share2 size={14} /> Share report</button>}
          {!shared && <details className="report-action-menu"><summary className="report-button" aria-label="More report actions"><MoreHorizontal size={18} /></summary><div className="report-action-menu-body">
            <Link href={'/new-scan?from=' + encodeURIComponent(scan.id)}><RotateCcw size={14} /> Run this scan again</Link>
            <button type="button" onClick={() => setEmbedOpen((v) => !v)}><FileText size={14} /> {embedOpen ? 'Close embed options' : 'Embed live report'}</button>
            <label><input type="checkbox" checked={googleOnShare ?? scan.shareGoogle ?? true} onChange={(e) => share ? changeShareGoogle(e.target.checked) : setGoogleOnShare(e.target.checked)} /> Include Google data in shared report</label>
            <button type="button" onClick={() => changeShare('revoke')}>Revoke shared link</button>
          </div></details>}
        </div>
      </header>
      <div className="report-snapshot report-snapshot-spaced"><span><span className="report-snapshot-dot" /> {reportDate}</span><span>{surfaceLabel(scan.targetType)}{scan.network === 'mobile' ? ' · Mobile network' : scan.network === 'mix' ? ' · Mobile & residential' : scan.network === 'residential' ? ' · Residential network' : ''}</span><span>{(scan.spacingKm / 1.609344).toFixed(1)} mi between points</span></div>
      <div className="report-account-panels">
      {share && (
        <div>
          <label className="block" htmlFor="scan-share-link">{shareView === 'v2' ? 'Reporting 2.0 link · this scan' : 'Report link · this scan'}</label>
          <div className="flex gap-2">
            <input
              id="scan-share-link"
              className="w-full min-w-0 bg-slate-800 p-2"
              readOnly
              value={share}
              onFocus={(e) => e.target.select()}
            />
            <button type="button" onClick={() => { void copyShare(); }} className="report-button shrink-0">{copied ? 'Copied' : 'Copy link'}</button>
          </div>
          {shareView && (
            <fieldset className="mb-3 mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-300">
              <legend className="sr-only">Report this link opens</legend>
              <span>This link opens</span>
              {([['v2', 'Reporting 2.0'], ['classic', 'Classic report']] as const).map(([value, label]) => (
                <label key={value} className="flex items-center gap-2">
                  <input type="radio" name="share-view" className="h-4 w-4" checked={shareView === value} onChange={() => { void changeShareView(value); }} />
                  {label}
                </label>
              ))}
              {shareView === 'v2' && !['COMPLETED', 'PARTIAL'].includes(scan.status) && <span className="text-xs text-slate-400">Shows the classic report until the scan finishes.</span>}
            </fieldset>
          )}
          {/\/share\/[^/?#]+/.test(share) && (
            <>
              <label className="block">
                Client Visibility Report · all shared keywords and scans{' '}
                <input
                  className="w-full bg-slate-800 p-2"
                  readOnly
                  value={sharedVisibilityHref}
                  onFocus={(e) => e.target.select()}
                />
              </label>
              <p className="mt-1 text-xs text-slate-400">Includes every completed or partial scan you have shared for this business. Private scans remain visible only in your account.</p>
              <label className="mt-3 block">
                Revenue Brief · value, evidence, and next steps{' '}
                <input
                  className="w-full bg-slate-800 p-2"
                  readOnly
                  value={sharedBriefHref}
                  onFocus={(e) => e.target.select()}
                />
              </label>
            </>
          )}
          <label className="mt-2 flex items-center gap-2 text-sm text-slate-300">
            <input type="checkbox" className="h-4 w-4" checked={googleOnShare ?? scan.shareGoogle ?? true} onChange={(e) => changeShareGoogle(e.target.checked)} />
            Include Google data in the shared report: the listing&rsquo;s activity, Search Console and Analytics (where connected)
          </label>
        </div>
      )}
      {!shared && embedOpen && <EmbedReport scanId={scan.id} />}
      {error && <p role="alert">{error}</p>}
      <div className="report-run-status">
        <p>
          {scan.status} · {scan.completedPins}/{scan.totalPins} completed · {scan.failedPins} failed
        </p>
        {!shared && (scan.status === 'RUNNING' || scan.status === 'QUEUED' || scan.status === 'SCHEDULED') && (
          <button
            type="button"
            disabled={stopBusy}
            onClick={stop}
            className="rounded-lg border border-rose-500/60 px-3 py-1 font-semibold text-rose-300 hover:bg-rose-500/10 disabled:opacity-50"
          >
            {stopBusy ? 'Stopping…' : scan.status === 'SCHEDULED' ? 'Cancel scheduled scan' : 'Stop scan'}
          </button>
        )}
        {!shared && scan.failedPins > 0 && (
          <button
            type="button"
            disabled={rerunBusy}
            onClick={() => rerun()}
            className="rounded-lg border border-emerald-500/60 px-3 py-1 font-semibold text-emerald-300 hover:bg-emerald-500/10 disabled:opacity-50"
          >
            {rerunBusy ? 'Starting…' : `Re-run ${scan.failedPins === 1 ? 'the failed point' : `${scan.failedPins} failed points`}`}
            {scan.viewingFor || scan.rerunFree
              ? ' at no charge'
              : scan.creditsCharged && scan.totalPins
                ? ((n: number) => ` (${n} phone session${n === 1 ? '' : 's'})`)((scan.creditsCharged / scan.totalPins) * scan.failedPins)
                : ''}
          </button>
        )}
        {rankUnknown.length > 0 && (
          <button
            type="button"
            disabled={rerunBusy}
            onClick={() => rerun(rankUnknown)}
            title="Google showed local results at these points, but the full list was not opened. A point whose new search fails keeps what it has."
            className="rounded-lg border border-slate-500/60 px-3 py-1 font-semibold text-slate-200 hover:bg-slate-500/10 disabled:opacity-50"
          >
            {rerunBusy ? 'Starting…' : `Search ${rankUnknown.length === 1 ? '1 point' : `${rankUnknown.length} points`} with an unknown rank again at no charge`}
          </button>
        )}
        {rerunNote && <p className="text-xs text-slate-300">{rerunNote}</p>}
      </div>
      </div>
      {tab !== 'organic' && <ReportMetricsStrip scan={scan} mode={tab === 'tracker' ? 'aio' : 'overview'} />}
      {scan && !shared && tab === 'overview' && <ForecastCharts scanId={scan.id} mode="summary" horizonDays={forecastHorizon} onHorizonChange={setForecastHorizon} onOpenInference={()=>openView('inference')} />}
      <div className="report-layout">
        <aside className="report-rail">
          <p className="report-rail-heading">Scan explorer</p>
          <nav aria-label="Report sections" className="report-navigation">
            {views.map(({ key, label, icon: Icon }) => <button key={key} type="button" onClick={() => openView(key)} aria-current={tab === key ? 'page' : undefined}><Icon size={17} /><span>{label}</span>{tab === key && <ChevronRight className="report-nav-arrow" size={13} />}</button>)}
          </nav>
          <div className={tab === 'organic' ? 'hidden' : 'report-layer-controls'}>
            <p className="report-rail-heading"><Layers3 size={13} /> Map layers</p>
            <label><input type="checkbox" checked={aiRing} onChange={(e) => setAiRing(e.target.checked)} /><span className="report-ring-swatch" /> AIO trigger rings</label>
            {CENSUS_VINTAGE && <label><input type="checkbox" checked={censusMetric !== 'off'} onChange={(e) => setCensusMetric(e.target.checked ? 'income' : 'off')} /><span className="report-area-swatch" /> Household income</label>}
            <button type="button" onClick={() => { setTab('overview'); setDetailTab('neighborhoods'); requestAnimationFrame(() => document.getElementById('report-detail-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' })); }}><SlidersHorizontal size={13} /> Neighborhood controls</button>
            {(mapFocus || rankBand || legendBand || projected) && <button type="button" onClick={() => { restoreAllPoints(); project(null); }}><RotateCcw size={13} /> Reset map filters</button>}
          </div>
          <div className="report-rail-foot"><ShieldCheck size={17} /><p>Observed on real devices</p><span>{completed.length} completed points<br />{scan.pins.filter((p) => p.videoUrl).length} recordings available</span></div>
        </aside>
        <main className="report-content">
          <div className={tab === 'tracker' ? 'report-map-workspace report-map-workspace--tracker' : tab === 'overview' ? 'report-map-workspace' : 'hidden'}>
            <section className="report-map-column" aria-label="Scan map">
              <div className="report-section-heading"><div><span className="report-section-number">{tab === 'tracker' ? '02' : '01'}</span><h2>{tab === 'tracker' ? 'AI Overview coverage' : 'Local visibility map'}</h2></div><span>{scan.gridSize} × {scan.gridSize} · {scan.pins.length} points</span></div>
              <div className="report-map-context"><span>{projected ? <>Comparing <strong>{projected.businessName}</strong></> : <>Query <strong>{scan.keyword}</strong></>}</span><span>Click a point to inspect its receipt</span></div>
          {mapFocus && (
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-500/40 bg-sky-950/30 px-3 py-2 text-xs text-sky-100">
              <span role="status">Showing {mapPinsForFocus(scan.pins, mapFocus).length} of {scan.pins.length} points · {nearFocused ? 'high-income neighborhoods, ranks 4–6' : 'selected AI evidence'}</span>
              <button type="button" onClick={restoreAllPoints} className="min-h-[36px] rounded border border-sky-400/60 px-3 font-semibold hover:bg-sky-400/10">Show all points</button>
            </div>
          )}
          <div className="report-map-frame">
            <div ref={container} className="report-map-canvas" />
            <div ref={oneBoxTemplates} hidden aria-hidden="true">
              <OneBoxBeacon own />
              <OneBoxBeacon own={false} />
            </div>
            <div className="report-map-toolbar">
              <div className="inline-flex overflow-hidden rounded-lg border border-slate-700 bg-slate-950/85 text-xs font-bold shadow-lg backdrop-blur">
                {(['2D', '3D'] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    aria-pressed={(v === '3D') === view3d}
                    onClick={() => setView3d(v === '3D')}
                    className={'px-3 py-1.5 transition ' + ((v === '3D') === view3d ? 'bg-emerald-400 text-slate-950' : 'text-slate-200 hover:bg-slate-800')}
                  >
                    {v}
                  </button>
                ))}
              </div>
              <div className="inline-flex overflow-hidden rounded-lg border border-slate-700 bg-slate-950/85 text-xs font-semibold shadow-lg backdrop-blur" role="group" aria-label="What the pins show">
                {(
                  [
                    ['rank', 'Pack rank'],
                    ['combined', 'Combined'],
                    ['ai', 'AI answer'],
                    ['ads', 'Ads above'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={mapMode === key}
                    onClick={() => {
                      setMapMode(key);
                      restoreAllPoints();
                      if (key !== 'combined') setRecommendedOnly(false);
                    }}
                    className={'px-3 py-1.5 transition ' + (mapMode === key ? 'bg-slate-200 text-slate-950' : 'text-slate-200 hover:bg-slate-800')}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {mapMode === 'combined' && (
                <div className="inline-flex overflow-hidden rounded-lg border border-slate-700 bg-slate-950/85 text-xs font-semibold shadow-lg backdrop-blur" role="group" aria-label="How each pin is drawn">
                  {(
                    [
                      ['best', 'Best placement'],
                      ['split', '50/50 split'],
                    ] as const
                  ).map(([key, label]) => (
                    <button key={key} type="button" aria-pressed={pinStyle === key} onClick={() => setPinStyle(key)} className={'px-3 py-1.5 transition ' + (pinStyle === key ? 'bg-slate-200 text-slate-950' : 'text-slate-200 hover:bg-slate-800')}>
                      {label}
                    </button>
                  ))}
                </div>
              )}
              {view3d && (
                <div className="inline-flex overflow-hidden rounded-lg border border-slate-700 bg-slate-950/85 text-xs font-semibold shadow-lg backdrop-blur">
                  <button
                    type="button"
                    aria-pressed={style3d === 'columns'}
                    onClick={() => setStyle3d('columns')}
                    className={'px-3 py-1.5 transition ' + (style3d === 'columns' ? 'bg-slate-200 text-slate-950' : 'text-slate-200 hover:bg-slate-800')}
                  >
                    Rank × buying power
                  </button>
                  {CENSUS_VINTAGE && (
                    <button
                      type="button"
                      aria-pressed={style3d === 'areas'}
                      onClick={() => {
                        setStyle3d('areas');
                        if (censusMetric === 'off') setCensusMetric('income');
                      }}
                      className={'px-3 py-1.5 transition ' + (style3d === 'areas' ? 'bg-slate-200 text-slate-950' : 'text-slate-200 hover:bg-slate-800')}
                    >
                      Neighborhoods
                    </button>
                  )}
                </div>
              )}
            </div>
            {!view3d && (
              <div className="report-map-legend">
                {mapMode === 'rank' &&
                  REPORT_RANK_LEGEND.map(({key, label, color}) => {
                    const band = packMap && key === 'absent' ? 'outside' : key;
                    return (
                      <button
                        key={label}
                        type="button"
                        aria-pressed={rankBand === band}
                        onClick={() => setRankBand(rankBand === band ? null : band)}
                        title="Show only these points"
                        className={'inline-flex items-center gap-1 rounded-md px-1.5 py-1 ' + (rankBand === band ? 'bg-slate-200 text-slate-950' : 'hover:bg-slate-800')}
                      >
                        <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: color }} />
                        {band === 'outside' ? '20+ · No top-20 rank recorded in the captured local results' : label}
                      </button>
                    );
                  })}
                {mapMode === 'combined' && (
                  <>
                    {pinStyle === 'split' && <span className="px-1.5 py-1"><span className="font-bold text-violet-300">Top half</span> AI Overview · <span className="font-bold text-emerald-300">bottom half</span> local results · <span className="font-bold">?</span> unknown rank · <span className="font-bold">20+</span> not in the local results · <span className="font-bold">–</span> none on the page</span>}
                    {pinStyle === 'best' && COMBINED_LEGEND.map((l) => (
                      <span key={l.label} className="inline-flex items-center gap-1 px-1.5 py-1">
                        <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: l.swatch }} />
                        {l.label}
                      </span>
                    ))}
                  </>
                )}
                {mapMode === 'ads' &&
                  ADS_SCALE.map(([label, color]) => (
                    <span key={label} className="inline-flex items-center gap-1 px-1.5 py-1">
                      <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: color }} />
                      {label}
                    </span>
                  ))}
                {mapMode === 'ai' && (
                  <span className="report-ai-legend">
                    <span><i style={{ background: REPORT_MAP_COLORS.first }} />Featured upfront</span>
                    <span><i style={{ background: REPORT_MAP_COLORS.lower }} />Lower / after Show more</span>
                    <span><i style={{ background: REPORT_MAP_COLORS.named }} />TXT · named</span>
                    <span><i style={{ background: REPORT_MAP_COLORS.listing }} />GBP · listing cited</span>
                    <span><i style={{ background: REPORT_MAP_COLORS.website }} />WEB · website cited</span>
                    <span><i style={{ background: REPORT_MAP_COLORS.absent }} /><b>×</b> not included</span>
                    <span><b>?</b> unread</span><span><b>–</b> no AIO</span>{scan.failedPins > 0 && <span><b>!</b> failed</span>}
                  </span>
                )}
                  <button
                    type="button"
                    aria-pressed={aiRing}
                    onClick={() => setAiRing(!aiRing)}
                    title="An AI Overview triggered at this location, whether or not it included the business"
                    className={'inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 ' + (aiRing ? '' : 'opacity-50') + ' hover:bg-slate-800'}
                  >
                    <span className="inline-block h-2.5 w-2.5 rounded-full bg-slate-700" style={{ boxShadow: `0 0 0 2px ${AI_TRIGGER_RING}` }} />
                    AI Overview triggered
                  </button>
                {(packMap ? packKinds.includes('none') : (mapMode === 'rank' || mapMode === 'ads') && !projected && scan.pins.some((x) => x.status === 'COMPLETED' && x.proxyMeta?.noLocal)) && (
                  <span className="inline-flex items-center gap-1.5 px-1.5 py-1 text-slate-300" title="Not a bad result: Google showed no map pack at these points, so there is no local rank to win or lose. What counts here is the AI Overview: see AI place.">
                    <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: REPORT_MAP_COLORS.neutral }} />
                    – · No map pack
                  </span>
                )}
                {ownPanels > 0 && <OneBoxKey own count={ownPanels} />}
                {otherPanels > 0 && <OneBoxKey own={false} count={otherPanels} />}
                {packKinds.includes('unknown') && <span className="inline-flex items-center gap-1.5 px-1.5 py-1"><b>?</b> Local rank unknown</span>}
                {radiusMiles !== null && (
                  <span className="inline-flex items-center gap-1.5 px-1.5 py-1 text-slate-400">
                    <span className="inline-block w-4 border-t-2 border-dashed border-slate-200" />
                    {radiusMiles.toFixed(1)} mi winning radius
                  </span>
                )}
                {(() => {
                  const lit = mapFocus ? mapPinsForFocus(scan.pins, mapFocus).length : scan.pins.filter((p) => pinPasses(p, projected ? projected.pinRanks[p.id] : p.rankFound, { bpFilters, rankBand, legendBand }, packMap ? packReading(p) : undefined)).length;
                  return lit < scan.pins.length ? (
                    <span className="rounded-md bg-amber-400/15 px-1.5 py-1 font-semibold text-amber-200">
                      Showing {lit} of {scan.pins.length} points
                    </span>
                  ) : null;
                })()}
              </div>
            )}
            {view3d && (
              <div className="pointer-events-none absolute bottom-3 left-3 z-10 max-w-[75%] rounded-lg border border-slate-700 bg-slate-950/85 p-2.5 text-[11px] text-slate-200 shadow-lg backdrop-blur">
                {style3d === 'columns' ? (
                  <>
                    <p className="font-bold">Height = the point&apos;s share of this grid&apos;s buying power · column colour = local rank</p>
                    <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1">
                      {REPORT_RANK_LEGEND.map(({key, label, color}) => (
                        <span key={label} className="inline-flex items-center gap-1">
                          <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: color }} />
                          {packMap && key === 'absent' ? '20+ · No top-20 rank recorded in the captured local results' : label}
                        </span>
                      ))}
                    </div>
                    <p className="mt-1 text-slate-400">Tall red: valuable ground you&apos;re losing. Tall green: valuable ground you&apos;re winning.</p>
                    <p className="mt-1 text-slate-400">Pink ring = AI Overview triggered{mapMode === 'ai' ? ' · marker labels show AI placement' : mapMode === 'combined' ? ' · marker labels show Combined placement' : ''}.</p>
                  </>
                ) : (
                  <p className="font-bold">
                    Height = owner-occupied homes · colour ={' '}
                    {censusMetric === 'off' ? 'household income' : METRICS[censusMetric].label.toLowerCase()}
                  </p>
                )}
              </div>
            )}
          </div>
          {mapWarning && <p className="report-map-warning" role="status">{mapWarning} Use the point receipt and evidence views to review this scan.</p>}
            </section>
            <div className="report-map-inspector">
              <ReportPointInspector scan={scan} pin={pin ?? null} localComparison={packMap && projected && pin ? { name: projected.businessName, rank: projected.pinRanks[pin.id] ?? null } : undefined} onSelect={(id) => { if (!includesMapPin(mapFocus, id)) restoreAllPoints(); select(id); }} onOpenEvidence={() => { openView('evidence'); requestAnimationFrame(() => document.querySelector('.report-content')?.scrollIntoView({ behavior: 'smooth', block: 'start' })); }} shared={shared} shareToken={shared ? identifier : undefined}
                onSearchAgain={admin ? (id) => { void rerun([id]); } : undefined} searchingAgain={rerunBusy} />
            </div>
            {tab === 'tracker' && <div className="report-map-tracker">
              <ReportAioTracker scan={scan} onSelectPoint={(id) => { select(id); document.querySelector('.report-map-workspace')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }} onFocusPoints={(ids) => { focusPoints({ kind: 'ai', key: 'appeared', ids: new Set(ids) }); setMapMode('ai'); setRankBand(null); setLegendBand(null); project(null); document.querySelector('.report-map-workspace')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }} />
            </div>}
          </div>
          {tab === 'overview' && <section className="report-detail-section" id="report-detail-panel">
            <nav aria-label="Map analysis" className="report-detail-tabs">
              {([['competitors', 'Competitors'], ['sources', 'AI coverage'], ['distribution', 'Rank distribution'], ['neighborhoods', 'Neighborhoods'], ['summary', 'Summary']] as const).map(([key, label]) => <button type="button" key={key} onClick={() => setDetailTab(key)} aria-current={detailTab === key ? 'page' : undefined}>{label}</button>)}
            </nav>
            <div className="report-detail-body">
              {detailTab === 'competitors' && <div id="competitor-leaderboard">
      <CompetitorLeaderboard
        pins={scan.pins}
        targetBusiness={scan.targetBusiness}
        activeProjectedBusiness={projected?.normalizedKey}
        onSelectCompetitorForMap={(competitor) => {
          restoreAllPoints();
          project(competitor);
        }}
        buyingPower={Object.fromEntries(
          groundOwners(scan.pins, scan.targetBusiness, 999).rows.map((r) => [r.name.trim().toLowerCase().replace(/\s+/g, ' '), r.buyingPower]),
        )}
      />              </div>}
              {detailTab === 'sources' && <AiCoverageCard scan={scan} />}
              {detailTab === 'distribution' && <RankDistributionCard scan={scan} band={rankBand === 'outside' ? null : rankBand} onBand={setRankBand} />}
              {detailTab === 'neighborhoods' && <div className="report-neighborhood-panel">
          {CENSUS_VINTAGE && (
            <div className="mt-3 space-y-2 rounded-lg border border-slate-800 bg-slate-900 p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-bold">Neighborhood data</span>
                <select
                  aria-label="Neighborhood data shown under the map"
                  value={censusMetric}
                  onChange={(e) => setCensusMetric(e.target.value as CensusMetric)}
                  className="rounded border border-slate-700 bg-slate-950 px-2 py-1"
                >
                  <option value="income">Household income</option>
                  <option value="owners">Homeowners</option>
                  <option value="value">Home value</option>
                  <option value="built">Year built</option>
                  <option value="off">Off</option>
                </select>
                {censusMetric !== 'off' && (
                  <select
                    aria-label="Area size"
                    value={censusLevel}
                    onChange={(e) => setCensusLevel(e.target.value as CensusLevel)}
                    className="rounded border border-slate-700 bg-slate-950 px-2 py-1"
                  >
                    <option value="auto">Areas: auto ({LEVEL_LABEL[autoLevelAt(mapZoom)].toLowerCase()}s)</option>
                    <option value="zcta">ZIP codes</option>
                    <option value="tract">Census tracts</option>
                    <option value="bg">Block groups</option>
                  </select>
                )}
                {censusMetric !== 'off' && (
                  <select
                    aria-label="Colour scale"
                    value={colorScale}
                    onChange={(e) => setColorScale(e.target.value as 'market' | 'national')}
                    className="rounded border border-slate-700 bg-slate-950 px-2 py-1"
                  >
                    <option value="market">Colours: compare within this market</option>
                    <option value="national">Colours: national steps</option>
                  </select>
                )}
              </div>
              {censusMetric !== 'off' && (
                <>
                  <p className="text-xs text-slate-400">
                    {METRICS[censusMetric].label}
                    {colorScale === 'market' && marketBreaks ? ' · six equal groups of the areas around this grid' : ' · national steps'}
                  </p>
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
                    {legend(censusMetric, colorScale === 'market' ? marketBreaks : null).map((item) => (
                      <span key={item.label} className="inline-flex items-center gap-1">
                        <span className="inline-block h-3 w-4 rounded-sm" style={{ background: item.color }} />
                        {item.label}
                      </span>
                    ))}
                  </div>
                  {censusArea ? (
                    <div className="rounded border border-slate-800 p-2 text-xs">
                      <p className="font-bold">
                        {censusArea.name} · {LEVEL_LABEL[censusArea.level]}
                      </p>
                      {censusArea.rows.map((r) => (
                        <p key={r.label}>
                          <span className="text-slate-400">{r.label}:</span> {r.value}
                        </p>
                      ))}
                      {censusArea.uncertain && (
                        <p className="text-amber-300">
                          The income estimate here has a large margin of error, so it is faded on the map.
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="text-xs text-slate-500">Hover over or tap an area for its estimates.</p>
                  )}
                  <p className="text-[11px] text-slate-500">
                    {CENSUS_SOURCE_LABEL}. Area estimates with 90% margins of error, not information about
                    individual households or searchers.
                  </p>
                </>
              )}
              {hasCensus && (
                <div className="space-y-2 border-t border-slate-800 pt-2">
                  {/* One statement of where the money is, in place of repeating SoLV and Buying-Power SoLV (both are in the verdict card). */}
                  {near.count > 0 && near.now !== null && near.projected !== null ? (
                    <div className="rounded-xl border border-sky-500/40 bg-sky-950/30 p-3">
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-sky-300">Where the money is, and you are close</p>
                      <p className="mt-1 text-base font-bold leading-snug text-white">
                        {near.count} {near.count === 1 ? 'point sits' : 'points sit'} in ${Math.round(near.minIncome / 1000)}k+ income neighborhoods where {scan.targetBusiness} ranks #{near.from} to #{near.to}.
                      </p>
                      <p className="mt-1 text-xs leading-relaxed text-slate-300">
                        One to three places from the top 3, on the most valuable ground. If {near.count === 1 ? 'it' : 'all of them'} reached the top 3, Buying-Power SoLV would go from{' '}
                        <span className="font-bold text-sky-300">{near.now.toFixed(0)}%</span> to <span className="font-bold text-sky-300">{near.projected.toFixed(0)}%</span>
                        {near.lift !== null && <span className="font-semibold text-emerald-300"> (+{near.lift.toFixed(0)} pts)</span>}.
                      </p>
                      <button
                        type="button"
                        aria-pressed={nearFocused}
                        onClick={() => {
                          const next = toggleMapFocus(mapFocus, { kind: 'near-wins', ids: near.ids });
                          focusPoints(next);
                          setFinding(next ? 'bp' : null);
                          setRankBand(null);
                          setLegendBand(null);
                          setRecommendedOnly(false);
                          setMapMode('rank');
                          project(null);
                        }}
                        className={'mt-2 rounded-lg border px-3 py-1.5 text-xs font-semibold ' + (nearFocused ? 'border-sky-300 bg-sky-400 text-slate-950' : 'border-sky-400/60 text-sky-200 hover:bg-sky-400/10')}
                      >
                        {nearFocused ? 'Show every point again' : `Show these ${near.count} points on the map`}
                      </button>
                    </div>
                  ) : (
                    <p className="text-xs text-slate-400">
                      Buying-Power SoLV {pct(bp.buyingPower)} against {pct(bp.standard)} of points: each point is weighted by its tract&apos;s owner-occupied homes × median income ({bp.weightedPins} points in {bp.tracts} tracts).
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <label className="inline-flex items-center gap-1">
                      Homeowners at least
                      <select
                        value={bpFilters.minOwnerPct}
                        onChange={(e) => setBpFilters({ ...bpFilters, minOwnerPct: Number(e.target.value) })}
                        className="rounded border border-slate-700 bg-slate-950 px-1 py-0.5"
                      >
                        {[0, 50, 60, 70, 80].map((v) => (
                          <option key={v} value={v}>
                            {v ? `${v}%` : 'any'}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="inline-flex items-center gap-1">
                      Median income at least
                      <select
                        value={bpFilters.minIncome}
                        onChange={(e) => setBpFilters({ ...bpFilters, minIncome: Number(e.target.value) })}
                        className="rounded border border-slate-700 bg-slate-950 px-1 py-0.5"
                      >
                        {[0, 75000, 100000, 150000].map((v) => (
                          <option key={v} value={v}>
                            {v ? `$${v / 1000}k` : 'any'}
                          </option>
                        ))}
                      </select>
                    </label>
                    {filtering && (
                      <span className="text-slate-400">
                        {bp.eligible} of {bp.observed} points match; the others are faded on the map.
                      </span>
                    )}
                  </div>
                </div>
              )}
              {pin && (pinArea || pinZip) && (
                <div className="rounded border border-slate-800 p-2 text-xs">
                  <p className="font-bold">
                    Point {pin.rowIdx + 1},{pin.colIdx + 1}: its neighborhood
                  </p>
                  {pinArea && (
                    <>
                      <p className="text-slate-400">
                        {pinArea.name} · {LEVEL_LABEL[pinArea.level]}
                      </p>
                      {pinArea.rows.map((r) => (
                        <p key={r.label}>
                          <span className="text-slate-400">{r.label}:</span> {r.value}
                        </p>
                      ))}
                    </>
                  )}
                  {pinZip && (
                    <p className="mt-1">
                      <span className="text-slate-400">{pinZip.name}:</span> {pinZip.rows[0].value},{' '}
                      {pinZip.rows[1].value.split(' (')[0]} homeowners
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
              </div>}
              {detailTab === 'summary' && <div className="report-summary-grid">
        <ReportVerdict
          scan={scan}
          aiFocus={aiFocus}
          onAiFocus={(key, ids) => {
            const next = toggleMapFocus(mapFocus, { kind: 'ai', key, ids });
            focusPoints(next);
            setFinding(null);
            setRankBand(null);
            setLegendBand(null);
            setRecommendedOnly(false);
            project(null);
            if (next) setMapMode('ai');
          }}
          activeFinding={finding}
          onFinding={(kind) => {
            // Choosing a finding puts its view on the map; choosing it again returns to the plain rank map.
            const off = finding === kind;
            setFinding(off ? null : kind);
            setRankBand(null);
            setLegendBand(off ? null : kind === 'rank' ? 'top' : null);
            setMapMode(off ? 'rank' : kind === 'ads' ? 'ads' : kind === 'ai' ? 'ai' : 'rank');
            setRecommendedOnly(false);
            // Buying power: only the points counted by this opportunity remain on the map.
            focusPoints(!off && kind === 'bp' && near.count ? { kind: 'near-wins', ids: new Set(near.ids) } : null);
            // Competitor: put that business's ranks on the map, as selecting it in the leaderboard does.
            const rival = reportSummary(scan).rivalName;
            project(!off && kind === 'rival' && rival ? statFor(rival, scan.pins) : null);
          }}
        />                <MarketInsights scan={scan} />
              </div>}
            </div>
          </section>}
          {tab === 'organic' && <ReportOrganicTracker key={`${shared ? 'share' : 'scan'}:${identifier}:${scan.id}`} scan={scan} identifier={identifier} shared={shared} onOpenPoint={(id) => {
            if (!scan.pins.some((point) => point.id === id)) return;
            if (!includesMapPin(mapFocus, id)) restoreAllPoints();
            select(id);
            openView('evidence');
            requestAnimationFrame(() => document.querySelector('.report-content')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
          }} />}
          {tab === 'competitors' && <section className="report-standalone-panel"><div className="report-view-heading"><span className="report-section-number">04</span><div><h2>Competitive landscape</h2><p>The businesses observed across this grid. Select one to compare its local visibility.</p></div></div>
      <CompetitorLeaderboard
        pins={scan.pins}
        targetBusiness={scan.targetBusiness}
        activeProjectedBusiness={projected?.normalizedKey}
        onSelectCompetitorForMap={(competitor) => {
          restoreAllPoints();
          project(competitor);
          setTab('overview');
          setMapMode('rank');
        }}
        buyingPower={Object.fromEntries(
          groundOwners(scan.pins, scan.targetBusiness, 999).rows.map((r) => [r.name.trim().toLowerCase().replace(/\s+/g, ' '), r.buyingPower]),
        )}
      />          </section>}
          {tab === 'ai' && <section className="report-standalone-panel"><div className="report-view-heading"><span className="report-section-number">05</span><div><h2>AI source intelligence</h2><p>Cited websites, source coverage, and the evidence behind each opportunity.</p></div></div><AiCitationsTab scan={scan} shared={shared} identifier={identifier} onOpenPin={(id) => { select(id); setTab('evidence'); }} /></section>}
          {tab === 'inference' && <section className="report-standalone-panel">
<div className="report-view-heading"><span className="report-section-number">07</span><div><h2>Inference</h2><p>Market movement, competitive pressure and time-dependent forecasts.</p></div></div>{scan && !shared && <SearchDynamics scanId={scan.id} onPoint={(id)=>{if(scan.pins.some(p=>p.id===id)){select(id);openView('evidence');}}}/>}{scan && !shared && <ForecastCharts
  scanId={scan.id} mode="full" horizonDays={forecastHorizon} onHorizonChange={setForecastHorizon}
  onInspectReceipt={(lineage)=>{
    const point=scan.pins.find(p=>p.id===lineage.gridPinId);
    if(!point)return;
    const receiptUrl=point.metaJsonUrl
      ? point.metaJsonUrl+(point.metaJsonUrl.includes('?')?'&':'?')+'format=receipt'
      : undefined;
    setLineageTarget({
      lineage:{...lineage,rawJsonUrl:receiptUrl,jsonFile:receiptUrl?'Capture metadata':undefined},
      pin:{scanId:scan.id,rowIdx:point.rowIdx,colIdx:point.colIdx,lat:point.lat,lng:point.lng},
    });
  }}
  selectedPin={selected ? (() => { const pin = scan.pins.find(x => x.id === selected); return pin ? { rowIdx: pin.rowIdx, colIdx: pin.colIdx } : null; })() : null}
  onSelectPin={(coord) => { if (coord) { const pin = scan.pins.find(x => x.rowIdx === coord.rowIdx && x.colIdx === coord.colIdx); if (pin) select(pin.id); } }}
/>}</section>}
          {tab === 'evidence' && <section className="report-standalone-panel"><div className="report-view-heading"><span className="report-section-number">06</span><div><h2>Evidence & recordings</h2><p>The original capture and recorded results for every scan point.</p></div></div><EvidencePanel scan={scan} selected={selected} onSelect={select} shareToken={shared ? identifier : undefined} /></section>}
        </main>
      </div>
      <ReceiptLineageDrawer
        target={lineageTarget}
        onClose={() => setLineageTarget(null)}
        onJumpToEvidence={handleJumpToEvidence}
      />
      <footer className="report-footer"><span>{shared && scan.brand ? scan.brand.name : 'Stakeout Search'} <span>/</span> Search intelligence</span><span>Observed results · {reportDate}</span></footer>
    </div>
  );
}
