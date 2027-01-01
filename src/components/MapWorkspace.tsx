import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AdvancedMarker,
  APILoadingStatus,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  RenderingType,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import type { MapCameraChangedEvent, MapMouseEvent } from '@vis.gl/react-google-maps';
import {
  Activity,
  ChevronDown,
  Circle as CircleIcon,
  Clock,
  Compass,
  Crosshair,
  Download,
  ExternalLink,
  Flame,
  Globe2,
  History,
  Layers,
  Locate,
  LocateFixed,
  MapPin as MapPinIcon,
  Maximize2,
  Minimize2,
  Navigation,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  Pause,
  PhoneCall,
  Plane,
  Play,
  Plus,
  Radar,
  Radio,
  RotateCcw,
  RotateCw,
  Route,
  Satellite,
  Search,
  ShieldAlert,
  Ship,
  TrainFront,
  Trash2,
  Upload,
  Waves,
  X,
} from 'lucide-react';
import type {
  CountryProfile,
  EntityLink,
  HistoricalObservation,
  IntelCase,
  IntelEntity,
  MapOverlay,
  MapPin,
  MapPinCategory,
} from '../types/intel';
import { CURRENT_AGENT_ID } from '../data/seedData';
import {
  compassDirection,
  decimalToDMS,
  formatCoordPair,
  haversineDistanceKm,
  initialBearingDeg,
  isValidLatLng,
  projectPosition,
  toGridLocator,
} from '../utils/geo';
import {
  getSatelliteFeedMeta,
  resolveSatelliteTileUrl,
  SATELLITE_FEED_CATALOG,
  type RealTimeSatelliteFeedId,
} from '../utils/satelliteFeeds';
export type { RealTimeSatelliteFeedId };
import {
  buildGoogleEarthUrl,
  parseGeoJsonToPins,
  pinsAndOverlaysToGeoJson,
  pinsAndOverlaysToKml,
} from '../utils/research';
import { buildMaritimeAndInfraSummary } from '../utils/analytics';
import { downloadTextFile } from '../utils/storage';
import { downloadReportPdf } from '../utils/pdf';
import { GeointAtlasPanel } from './GeointAtlasPanel';
import { exportMapToGeoJson } from '../utils/geointAtlas';
import { useAutocompleteSuggestions } from './useAutocompleteSuggestions';
import type { CommsHubContext } from './LiveCommsModal';
import { formatIstShortTime, nowIstDate } from '../utils/time';
import { AiAutofillBar } from './AiAutofillBar';
import { TelemetryHud } from './TelemetryHud';
import { TacticalRadarFallback } from './TacticalRadarFallback';
import type { LiveRouteEnrichmentItem } from '../utils/ai';
import {
  classifyFlightScope,
  DEFAULT_ASSET_VISIBILITY,
  matchesAssetFilters,
  type LiveAssetVisibility,
  type LiveDomainKey,
  type LiveRouteDisplayMode,
  type LiveTelemetryFilters,
  type ScopeFilter,
  type TravelScope,
} from '../utils/telemetry';
import { GLOBAL_RAIL_CORRIDORS, type GlobalRailCorridor } from '../data/globalRailCatalog';
import { Eye, EyeOff } from 'lucide-react';
import {
  GIS_LAYER_DEFINITIONS,
  GLOBAL_STRATEGIC_RIVERS,
  GLOBAL_MAJOR_LAKES,
  GLOBAL_STRATEGIC_AIRPORTS,
  GLOBAL_STRATEGIC_SEAPORTS,
  GLOBAL_ENERGY_SITES,
  GLOBAL_STRATEGIC_PIPELINES,
  GLOBAL_STRATEGIC_DAMS,
  GLOBAL_HIGHWAY_CORRIDORS,
  GLOBAL_TERRAIN_FEATURES,
  GLOBAL_ADMIN_POINTS,
  GLOBAL_RAIL_HUBS,
  GLOBAL_MARITIME_CHOKEPOINTS,
  GLOBAL_CRITICAL_INFRA,
  GLOBAL_SUBMARINE_CABLES,
  GLOBAL_DIPLOMATIC_SITES,
  GLOBAL_INDUSTRIAL_SITES,
  GLOBAL_CHANGE_DETECTION_SITES,
  type StrategicRiver,
  type UnifiedGisSearchItem,
} from '../data/gisFeatureCatalog';
import {
  getDefaultActiveGisLayers,
  getDefaultActiveSubLayers,
  isSubLayerVisible,
  toggleParentLayerState,
  toggleSubLayerState,
} from '../utils/gisLayerHelpers';
import {
  WORLD_COUNTRIES,
  getWorldCountryByIso3,
  type WorldCountryRecord,
} from '../data/worldCountries';
import { WorldCountryDetailPanel } from './WorldCountryDetailPanel';
import { WorldRailExplorerPanel } from './WorldRailExplorerPanel';
import { WorldAirlineExplorerPanel } from './WorldAirlineExplorerPanel';
import { GothamGlobe3D } from './GothamGlobe3D';
import {
  WORLD_RAIL_STATIONS,
  RAIL_TYPE_BY_ID,
  type WorldRailStation,
} from '../data/globalAllRailTypes';
import {
  WORLD_AIRLINE_HUBS,
  AIRLINE_TYPE_BY_ID,
  type WorldAirlineHub,
} from '../data/globalAllAirlineTypes';
import { OntologyDropDrawer } from './OntologyDropDrawer';
import { GeotemporalSliderBar } from './GeotemporalSliderBar';
import {
  detectVesselLoiteringAnomalies,
  evaluateConstructionAnomalies,
  interpolateAssetAtTime,
  resolveSpatialOntologyEdges,
  screenPointToLatLng,
  suggestOntologyRelationship,
  classifyEntityOntologyGroup,
  type GeotemporalAnomaly,
  type GeotemporalMode,
  type OntologyDragPayload,
  type SpatialOntologyEdge,
} from '../utils/geotemporalOntology';
import { GothamDomainStackBar } from './GothamDomainStackBar';
import { GothamTaskingConsole } from './GothamTaskingConsole';
import {
  DEFAULT_TASKING_RULES,
  buildAvailableSensorPlatforms,
  buildConcentricRangeRings,
  computeTaskingArcLinks,
  createManualTaskOrder,
  evaluateTaskingRules,
  getOpticSpec,
  transitionTaskStatus,
  type OperationalDomain,
  type OpticMode,
  type SensorModality,
  type SensorTaskOrder,
  type TaskingArcLink,
  type TaskingPriority,
  type TaskingRule,
  type TaskingStatus,
} from '../utils/gothamTaskingEngine';

export interface SelectedGisFeatureInfo {
  id: string;
  category: string;
  name: string;
  secondaryLabel?: string;
  lat: number;
  lng: number;
  attributes: Array<{ label: string; value: string }>;
  source: string;
  significance?: string;
}

interface MapWorkspaceProps {
  cases: IntelCase[];
  countries: CountryProfile[];
  activeCaseId: string;
  pins: MapPin[];
  overlays: MapOverlay[];
  entities?: IntelEntity[];
  links?: EntityLink[];
  historicalObservations?: HistoricalObservation[];
  apiKeyAvailable: boolean;
  quotaExceeded?: boolean;
  canEditDirectly?: boolean;
  focusRequest?: { lat: number; lng: number; label: string; nonce: number } | null;
  onAddPin: (pin: Omit<MapPin, 'id' | 'capturedAt' | 'addedById'>) => void;
  onDeletePin: (pinId: string) => void;
  onAddOverlay: (overlay: Omit<MapOverlay, 'id'>) => void;
  onDeleteOverlay: (overlayId: string) => void;
  onAddEntity?: (entity: Omit<IntelEntity, 'id'>) => void;
  onDeleteEntity?: (entityId: string) => void;
  onUpdateEntityCoords?: (
    entityId: string,
    coords: { lat: number; lng: number; entitySubtype?: string; observedAt?: string }
  ) => void;
  onAddLink?: (link: Omit<EntityLink, 'id'>) => void;
  onDeleteLink?: (linkId: string) => void;
  onAddObservation?: (obs: Omit<HistoricalObservation, 'id'>) => void;
  onDeleteObservation?: (obsId: string) => void;
  onSelectCase: (caseId: string) => void;
  onOpenComms?: (ctx: CommsHubContext) => void;
  onNotify: (msg: string) => void;
}

type MapTypeId = 'hybrid' | 'satellite' | 'roadmap' | 'terrain';

const CATEGORY_COLORS: Record<MapPinCategory, string> = {
  Maritime: '#0F4C5C',
  Infrastructure: '#B45309',
  Aviation: '#1D4ED8',
  Facility: '#4338CA',
  Observation: '#047857',
  'Meeting Point': '#BE123C',
  Energy: '#CA8A04',
  Diplomatic: '#0E7490',
  Environment: '#15803D',
  'Trade Route': '#7C3AED',
};

const CATEGORIES: MapPinCategory[] = [
  'Maritime',
  'Infrastructure',
  'Energy',
  'Trade Route',
  'Diplomatic',
  'Environment',
  'Aviation',
  'Facility',
  'Observation',
  'Meeting Point',
];

interface GisLayerDef {
  id: string;
  label: string;
  group: 'Base' | 'Transport & Maritime' | 'Infrastructure & Water' | 'Terrain & Boundaries';
  mapCategory?: MapPinCategory;
  description: string;
}

const GIS_LAYERS: GisLayerDef[] = [
  { id: 'sat_base', label: 'Satellite Imagery', group: 'Base', description: 'High-resolution optical imagery layer.' },
  { id: 'admin_country', label: 'Country Boundaries', group: 'Terrain & Boundaries', description: 'International administrative borders.' },
  { id: 'admin_state', label: 'State / District Lines', group: 'Terrain & Boundaries', description: 'Sub-national administrative comparison.' },
  { id: 'terrain_elev', label: 'Elevation & Terrain', group: 'Terrain & Boundaries', description: 'Relief, slope, and elevation context.' },
  { id: 'roads_net', label: 'Road & Highway Network', group: 'Transport & Maritime', description: 'Major arterial highways & freight routes.' },
  { id: 'rail_net', label: 'Railway Corridors', group: 'Transport & Maritime', description: 'Publicly documented rail networks.' },
  { id: 'airports', label: 'Airports & Runways', group: 'Transport & Maritime', mapCategory: 'Aviation', description: 'Airfields and cargo aviation hubs.' },
  { id: 'maritime_ports', label: 'Ports & Harbors', group: 'Transport & Maritime', mapCategory: 'Maritime', description: 'Commercial seaports and terminals.' },
  { id: 'shipping_lanes', label: 'Shipping Corridors', group: 'Transport & Maritime', mapCategory: 'Trade Route', description: 'Public maritime trade routes.' },
  { id: 'infra_public', label: 'Critical Infrastructure', group: 'Infrastructure & Water', mapCategory: 'Infrastructure', description: 'Publicly documented facilities.' },
  { id: 'energy_grid', label: 'Energy & Power Grid', group: 'Infrastructure & Water', mapCategory: 'Energy', description: 'Plants, substations, pipelines.' },
  { id: 'rivers_water', label: 'Rivers & Watersheds', group: 'Infrastructure & Water', description: 'Surface water-resource drainage.' },
  { id: 'dams_reservoirs', label: 'Dams & Reservoirs', group: 'Infrastructure & Water', mapCategory: 'Environment', description: 'Hydropower and storage reservoirs.' },
  { id: 'diplomatic', label: 'Diplomatic & Missions', group: 'Base', mapCategory: 'Diplomatic', description: 'Embassies, consulates, summits.' },
  { id: 'facilities', label: 'Industrial & Tech Sites', group: 'Infrastructure & Water', mapCategory: 'Facility', description: 'Key logistics & manufacturing hubs.' },
  { id: 'change_detect', label: 'Change Detection Markers', group: 'Base', mapCategory: 'Observation', description: 'Multi-date comparison observations.' },
];

function VectorOverlaysLayer({ overlays }: { overlays: MapOverlay[] }) {
  const map = useMap();
  const overlayRefs = useRef<Array<google.maps.Circle | google.maps.Polyline>>([]);

  useEffect(() => {
    if (!map) return;

    // Clear previous imperative overlays
    overlayRefs.current.forEach((ov) => ov.setMap(null));
    overlayRefs.current = [];

    overlays.forEach((ov) => {
      if (ov.type === 'circle' && ov.points[0]) {
        const circle = new google.maps.Circle({
          map,
          center: ov.points[0],
          radius: ov.radiusMeters ?? 2500,
          fillColor: ov.color,
          fillOpacity: 0.14,
          strokeColor: ov.color,
          strokeOpacity: 0.85,
          strokeWeight: 2,
          clickable: false,
        });
        overlayRefs.current.push(circle);
      } else if (ov.type === 'corridor' && ov.points.length >= 2) {
        const polyline = new google.maps.Polyline({
          map,
          path: ov.points,
          strokeColor: ov.color,
          strokeOpacity: 0.9,
          strokeWeight: 3,
          geodesic: true,
          clickable: false,
        });
        overlayRefs.current.push(polyline);
      }
    });

    return () => {
      overlayRefs.current.forEach((ov) => ov.setMap(null));
      overlayRefs.current = [];
    };
  }, [map, overlays]);

  return null;
}

function SpatialOntologyAndAnomalyLayer({
  spatialEdges,
  anomalies,
  selectedAnomalyId,
  onSelectAnomaly,
  onNotify,
}: {
  spatialEdges: SpatialOntologyEdge[];
  anomalies: GeotemporalAnomaly[];
  selectedAnomalyId: string | null;
  onSelectAnomaly: (anomaly: GeotemporalAnomaly) => void;
  onNotify: (msg: string) => void;
}) {
  const map = useMap();
  const objsRef = useRef<Array<google.maps.Polyline | google.maps.Circle>>([]);

  useEffect(() => {
    if (!map) return;
    objsRef.current.forEach((o) => o.setMap(null));
    objsRef.current = [];

    spatialEdges.forEach((edge) => {
      const line = new google.maps.Polyline({
        map,
        path: [
          { lat: edge.fromLat, lng: edge.fromLng },
          { lat: edge.toLat, lng: edge.toLng },
        ],
        strokeColor: '#2DD4BF',
        strokeOpacity: 0,
        strokeWeight: 2,
        geodesic: true,
        clickable: true,
        icons: [
          {
            icon: {
              path: 'M 0,-1 0,1',
              strokeOpacity: 0.9,
              strokeColor: '#2DD4BF',
              scale: 3,
            },
            offset: '0',
            repeat: '12px',
          },
        ],
        zIndex: 18,
      });
      line.addListener('click', () => {
        onNotify(`${edge.fromName} —[${edge.relationship}]→ ${edge.toName}`);
      });
      objsRef.current.push(line);
    });

    anomalies.forEach((anom) => {
      const isSelected = anom.id === selectedAnomalyId;
      const strokeColor = isSelected
        ? '#FFFFFF'
        : anom.severity === 'High'
          ? '#EF4444'
          : '#F59E0B';
      const fillColor = anom.severity === 'High' ? '#EF4444' : '#F59E0B';
      const circle = new google.maps.Circle({
        map,
        center: { lat: anom.lat, lng: anom.lng },
        radius: Math.max(18_000, (anom.dispersionKm ?? 14) * 1000),
        strokeColor,
        strokeOpacity: isSelected ? 1 : 0.88,
        strokeWeight: isSelected ? 3 : 2,
        fillColor,
        fillOpacity: isSelected ? 0.28 : 0.14,
        clickable: true,
        zIndex: isSelected ? 25 : 19,
      });
      circle.addListener('click', () => onSelectAnomaly(anom));
      objsRef.current.push(circle);
    });

    return () => {
      objsRef.current.forEach((o) => o.setMap(null));
      objsRef.current = [];
    };
  }, [map, spatialEdges, anomalies, selectedAnomalyId, onSelectAnomaly, onNotify]);

  return null;
}

function SensorTaskingOverlayLayer({
  taskingArcs,
  showRangeRings,
  aoiCenter,
  selectedTaskOrderId,
  onSelectTaskOrder,
  onNotify,
}: {
  taskingArcs: TaskingArcLink[];
  showRangeRings: boolean;
  aoiCenter: { lat: number; lng: number } | null;
  selectedTaskOrderId: string | null;
  onSelectTaskOrder: (orderId: string) => void;
  onNotify: (msg: string) => void;
}) {
  const map = useMap();
  const objsRef = useRef<Array<google.maps.Polyline | google.maps.Circle>>([]);

  useEffect(() => {
    if (!map) return;
    objsRef.current.forEach((o) => o.setMap(null));
    objsRef.current = [];

    if (showRangeRings && aoiCenter) {
      const rings = buildConcentricRangeRings([25, 50, 100, 250]);
      rings.forEach((rr) => {
        const ring = new google.maps.Circle({
          map,
          center: aoiCenter,
          radius: rr.radiusKm * 1000,
          strokeColor: rr.strokeColor,
          strokeOpacity: rr.opacity,
          strokeWeight: rr.dash ? 1.2 : 1.5,
          fillOpacity: 0,
          clickable: false,
          zIndex: 12,
        });
        objsRef.current.push(ring);
      });
    }

    taskingArcs.forEach((arc) => {
      const isSel = arc.orderId === selectedTaskOrderId;
      const footprint = new google.maps.Circle({
        map,
        center: { lat: arc.toLat, lng: arc.toLng },
        radius: Math.max(12_000, arc.footprintRadiusKm * 1000),
        strokeColor: arc.color,
        strokeOpacity: isSel ? 0.95 : 0.65,
        strokeWeight: isSel ? 2.2 : 1.4,
        fillColor: arc.color,
        fillOpacity: isSel ? 0.14 : 0.06,
        clickable: true,
        zIndex: isSel ? 22 : 16,
      });
      footprint.addListener('click', () => {
        onSelectTaskOrder(arc.orderId);
        onNotify(`${arc.modality} task: ${arc.title} (${arc.fromName} → ${arc.toName})`);
      });
      objsRef.current.push(footprint);

      const line = new google.maps.Polyline({
        map,
        path: [
          { lat: arc.fromLat, lng: arc.fromLng },
          { lat: arc.toLat, lng: arc.toLng },
        ],
        strokeColor: arc.color,
        strokeOpacity: arc.dashed ? 0 : isSel ? 0.96 : 0.78,
        strokeWeight: isSel ? 2.4 : 1.7,
        geodesic: true,
        clickable: true,
        icons: arc.dashed
          ? [
              {
                icon: {
                  path: 'M 0,-1 0,1',
                  strokeOpacity: 0.85,
                  strokeColor: arc.color,
                  scale: 2.6,
                },
                offset: '0',
                repeat: '12px',
              },
            ]
          : undefined,
        zIndex: isSel ? 23 : 17,
      });
      line.addListener('click', () => {
        onSelectTaskOrder(arc.orderId);
        onNotify(`${arc.fromName} —[${arc.modality}]→ ${arc.toName}`);
      });
      objsRef.current.push(line);
    });

    return () => {
      objsRef.current.forEach((o) => o.setMap(null));
      objsRef.current = [];
    };
  }, [map, taskingArcs, showRangeRings, aoiCenter, selectedTaskOrderId, onSelectTaskOrder, onNotify]);

  return null;
}

// RealTimeSatelliteFeedId is re-exported from ../utils/satelliteFeeds

export interface LiveEarthquakeItem {
  id: string;
  title: string;
  mag: number;
  lat: number;
  lng: number;
  depthKm: number;
  timeUtc: string;
  url?: string;
}

export interface RealTimeAsset {
  id: string;
  callsign: string;
  type: 'Satellite' | 'Vessel' | 'Airborne' | 'Submarine' | 'Train' | 'Ground Unit';
  lat: number;
  lng: number;
  heading: number;
  speedKnots: number;
  altitudeMeters?: number;
  mission: string;
  status: 'Transmitting' | 'Surveillance' | 'Transit' | 'Standby';
  lastPingIso: string;
  etaUtc?: string;
  originCountry?: string;
  organization?: string;
  registration?: string;
  aircraftOrVesselType?: string;
  origin?: string;
  destination?: string;
  imo?: string;
  mmsi?: string;
  squawk?: string;
  confidenceScore?: number;
  military?: boolean;
  scope?: TravelScope;
  source?: string;
  verifiedLive?: boolean;
  waypoints?: Array<{ lat: number; lng: number; timestamp: string; label?: string }>;
  trail: Array<{ lat: number; lng: number }>;
}

const INITIAL_REALTIME_ASSETS: RealTimeAsset[] = [];

function RealTimeSatelliteTileLayer({
  feed,
  radarTileTemplate,
  opacity,
  dateIso,
}: {
  feed: RealTimeSatelliteFeedId;
  radarTileTemplate?: string | null;
  opacity?: number;
  dateIso?: string | null;
}) {
  const map = useMap();
  const layerRef = useRef<google.maps.ImageMapType | null>(null);

  useEffect(() => {
    if (!map) return;
    if (layerRef.current) {
      const idx = map.overlayMapTypes.getArray().indexOf(layerRef.current);
      if (idx !== -1) map.overlayMapTypes.removeAt(idx);
      layerRef.current = null;
    }
    if (feed === 'none') return;

    const meta = getSatelliteFeedMeta(feed);
    const effectiveOpacity =
      typeof opacity === 'number' && Number.isFinite(opacity)
        ? Math.min(1, Math.max(0.15, opacity))
        : meta.defaultOpacity;

    const layer = new google.maps.ImageMapType({
      getTileUrl: (coord, zoom) =>
        resolveSatelliteTileUrl({
          feed,
          zoom,
          x: coord.x,
          y: coord.y,
          radarTileTemplate,
          dateIso,
        }),
      tileSize: new google.maps.Size(256, 256),
      opacity: effectiveOpacity,
      name: feed,
      maxZoom: meta.maxZoom,
    });

    map.overlayMapTypes.insertAt(0, layer);
    layerRef.current = layer;

    return () => {
      if (layerRef.current && map) {
        const idx = map.overlayMapTypes.getArray().indexOf(layerRef.current);
        if (idx !== -1) map.overlayMapTypes.removeAt(idx);
        layerRef.current = null;
      }
    };
  }, [map, feed, radarTileTemplate, opacity, dateIso]);

  return null;
}

const GIS_TILE_LAYER_URLS: Array<{
  parentId: string;
  subId: string;
  key: string;
  url: (z: number, x: number, y: number) => string;
  opacity: number;
  maxZoom: number;
}> = [
  {
    key: 'terrain_hillshade',
    parentId: 'terrain_elev',
    subId: 'terrain_hillshade',
    url: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/Elevation/World_Hillshade/MapServer/tile/${z}/${y}/${x}`,
    opacity: 0.36,
    maxZoom: 15,
  },
  {
    key: 'admin_country_tiles',
    parentId: 'admin_country',
    subId: 'admin_country_tiles',
    url: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/${z}/${y}/${x}`,
    opacity: 0.9,
    maxZoom: 16,
  },
  {
    key: 'admin_state_tiles',
    parentId: 'admin_state',
    subId: 'admin_state_tiles',
    url: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places_Alternate/MapServer/tile/${z}/${y}/${x}`,
    opacity: 0.82,
    maxZoom: 16,
  },
  {
    key: 'roads_tiles',
    parentId: 'roads_net',
    subId: 'roads_tiles',
    url: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/${z}/${y}/${x}`,
    opacity: 0.85,
    maxZoom: 17,
  },
  {
    key: 'rail_orm_standard',
    parentId: 'rail_net',
    subId: 'rail_orm_standard',
    url: (z, x, y) => `/api/geoint/rail-tiles/standard/${z}/${x}/${y}.png`,
    opacity: 0.92,
    maxZoom: 18,
  },
  {
    key: 'rail_orm_maxspeed',
    parentId: 'rail_net',
    subId: 'rail_orm_maxspeed',
    url: (z, x, y) => `/api/geoint/rail-tiles/maxspeed/${z}/${x}/${y}.png`,
    opacity: 0.88,
    maxZoom: 18,
  },
  {
    key: 'rail_orm_electrification',
    parentId: 'rail_net',
    subId: 'rail_orm_electrification',
    url: (z, x, y) => `/api/geoint/rail-tiles/electrification/${z}/${x}/${y}.png`,
    opacity: 0.88,
    maxZoom: 18,
  },
  {
    key: 'rail_orm_gauge',
    parentId: 'rail_net',
    subId: 'rail_orm_gauge',
    url: (z, x, y) => `/api/geoint/rail-tiles/gauge/${z}/${x}/${y}.png`,
    opacity: 0.88,
    maxZoom: 18,
  },
  {
    key: 'rail_orm_signals',
    parentId: 'rail_net',
    subId: 'rail_orm_signals',
    url: (z, x, y) => `/api/geoint/rail-tiles/signals/${z}/${x}/${y}.png`,
    opacity: 0.92,
    maxZoom: 18,
  },
  {
    key: 'port_seamarks',
    parentId: 'maritime_ports',
    subId: 'port_seamarks',
    url: (z, x, y) => `https://tiles.openseamap.org/seamark/${z}/${x}/${y}.png`,
    opacity: 0.95,
    maxZoom: 17,
  },
  {
    key: 'ship_ocean_labels',
    parentId: 'shipping_lanes',
    subId: 'ship_ocean_labels',
    url: (z, x, y) => `https://server.arcgisonline.com/ArcGIS/rest/services/Ocean/World_Ocean_Reference/MapServer/tile/${z}/${y}/${x}`,
    opacity: 0.72,
    maxZoom: 13,
  },
];

function GisTileOverlaysLayer({
  activeGisLayers,
  activeSubLayers,
}: {
  activeGisLayers: string[];
  activeSubLayers: string[];
}) {
  const map = useMap();
  const mountedRef = useRef<Map<string, google.maps.ImageMapType>>(new Map());

  useEffect(() => {
    if (!map) return;

    const wantedKeys = new Set(
      GIS_TILE_LAYER_URLS.filter((d) =>
        isSubLayerVisible(activeGisLayers, activeSubLayers, d.parentId, d.subId)
      ).map((d) => d.key)
    );

    // Remove disabled overlays
    mountedRef.current.forEach((layer, key) => {
      if (!wantedKeys.has(key)) {
        const idx = map.overlayMapTypes.getArray().indexOf(layer);
        if (idx !== -1) map.overlayMapTypes.removeAt(idx);
        mountedRef.current.delete(key);
      }
    });

    // Mount newly enabled overlays
    GIS_TILE_LAYER_URLS.forEach((def) => {
      if (!wantedKeys.has(def.key) || mountedRef.current.has(def.key)) return;
      const layer = new google.maps.ImageMapType({
        getTileUrl: (coord, zoom) => {
          if (zoom > def.maxZoom || coord.y < 0 || coord.y >= Math.pow(2, zoom)) return '';
          const wrapX = ((coord.x % Math.pow(2, zoom)) + Math.pow(2, zoom)) % Math.pow(2, zoom);
          return def.url(zoom, wrapX, coord.y);
        },
        tileSize: new google.maps.Size(256, 256),
        opacity: def.opacity,
        name: `gis-${def.key}`,
        maxZoom: def.maxZoom,
      });
      map.overlayMapTypes.push(layer);
      mountedRef.current.set(def.key, layer);
    });
  }, [map, activeGisLayers, activeSubLayers]);

  useEffect(() => {
    return () => {
      if (!map) return;
      mountedRef.current.forEach((layer) => {
        const idx = map.overlayMapTypes.getArray().indexOf(layer);
        if (idx !== -1) map.overlayMapTypes.removeAt(idx);
      });
      mountedRef.current.clear();
    };
  }, [map]);

  return null;
}

const GLOBAL_SHIPPING_CORRIDORS: Array<{ name: string; color: string; path: Array<{ lat: number; lng: number }> }> = [
  {
    name: 'North Atlantic Trunk (Rotterdam – New York)',
    color: '#38BDF8',
    path: [
      { lat: 51.95, lng: 4.02 },
      { lat: 50.1, lng: -5.5 },
      { lat: 47.0, lng: -32.0 },
      { lat: 40.67, lng: -74.04 },
    ],
  },
  {
    name: 'Europe – Suez – Singapore Trunk',
    color: '#0EA5E9',
    path: [
      { lat: 36.13, lng: -5.35 },
      { lat: 31.26, lng: 32.3 },
      { lat: 29.96, lng: 32.55 },
      { lat: 12.6, lng: 43.4 },
      { lat: 12.0, lng: 55.0 },
      { lat: 6.0, lng: 80.2 },
      { lat: 1.25, lng: 103.82 },
    ],
  },
  {
    name: 'Hormuz Energy Corridor',
    color: '#F59E0B',
    path: [
      { lat: 26.64, lng: 50.16 },
      { lat: 26.57, lng: 56.25 },
      { lat: 25.12, lng: 56.36 },
      { lat: 18.9, lng: 72.8 },
    ],
  },
  {
    name: 'Trans-Pacific Trunk (Singapore – Tokyo – LA)',
    color: '#22D3EE',
    path: [
      { lat: 1.25, lng: 103.82 },
      { lat: 22.3, lng: 114.17 },
      { lat: 35.45, lng: 139.64 },
      { lat: 37.5, lng: 175.0 },
      { lat: 33.74, lng: -118.27 },
    ],
  },
  {
    name: 'Panama Canal – Americas Link',
    color: '#818CF8',
    path: [
      { lat: 40.67, lng: -74.04 },
      { lat: 19.5, lng: -75.0 },
      { lat: 9.35, lng: -79.92 },
      { lat: 8.95, lng: -79.57 },
      { lat: 33.74, lng: -118.27 },
    ],
  },
];

function StrategicCorridorsLayer({ enabled }: { enabled: boolean }) {
  const map = useMap();
  const linesRef = useRef<google.maps.Polyline[]>([]);

  useEffect(() => {
    if (!map) return;
    linesRef.current.forEach((l) => l.setMap(null));
    linesRef.current = [];
    if (!enabled) return;

    GLOBAL_SHIPPING_CORRIDORS.forEach((c) => {
      const poly = new google.maps.Polyline({
        map,
        path: c.path,
        strokeColor: c.color,
        strokeOpacity: 0.48,
        strokeWeight: 2,
        geodesic: true,
        clickable: false,
      });
      linesRef.current.push(poly);
    });

    return () => {
      linesRef.current.forEach((l) => l.setMap(null));
      linesRef.current = [];
    };
  }, [map, enabled]);

  return null;
}

function StrategicRiversLayer({
  showRivers,
  showCanals,
  onSelectRiver,
}: {
  showRivers: boolean;
  showCanals: boolean;
  onSelectRiver: (river: StrategicRiver, midPoint: { lat: number; lng: number }) => void;
}) {
  const map = useMap();
  const polylinesRef = useRef<google.maps.Polyline[]>([]);

  useEffect(() => {
    if (!map) return;
    polylinesRef.current.forEach((p) => p.setMap(null));
    polylinesRef.current = [];
    if (!showRivers && !showCanals) return;

    GLOBAL_STRATEGIC_RIVERS.forEach((river) => {
      if (river.kind === 'river' && !showRivers) return;
      if (river.kind === 'canal' && !showCanals) return;
      const midIdx = Math.floor(river.path.length / 2);
      const midPoint = river.path[midIdx] || river.path[0];
      const poly = new google.maps.Polyline({
        map,
        path: river.path,
        strokeColor: river.kind === 'canal' ? '#06B6D4' : '#0284C7',
        strokeOpacity: 0.9,
        strokeWeight: river.kind === 'canal' ? 3.5 : 3,
        geodesic: true,
        clickable: true,
      });

      poly.addListener('click', () => {
        onSelectRiver(river, midPoint);
      });

      polylinesRef.current.push(poly);
    });

    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, [map, showRivers, showCanals, onSelectRiver]);

  return null;
}

function GenericCorridorsLayer({
  items,
  enabled,
  onSelect,
}: {
  items: Array<{ id: string; path: Array<{ lat: number; lng: number }>; color: string; weight: number; opacity: number; dashed?: boolean; info: SelectedGisFeatureInfo }>;
  enabled: boolean;
  onSelect: (info: SelectedGisFeatureInfo) => void;
}) {
  const map = useMap();
  const linesRef = useRef<google.maps.Polyline[]>([]);

  useEffect(() => {
    if (!map) return;
    linesRef.current.forEach((l) => l.setMap(null));
    linesRef.current = [];
    if (!enabled) return;

    items.forEach((it) => {
      const poly = new google.maps.Polyline({
        map,
        path: it.path,
        strokeColor: it.color,
        strokeOpacity: it.dashed ? 0 : it.opacity,
        strokeWeight: it.weight,
        geodesic: true,
        clickable: true,
        icons: it.dashed
          ? [{ icon: { path: 'M 0,-1 0,1', strokeOpacity: it.opacity, scale: 2.2 }, offset: '0', repeat: '10px' }]
          : undefined,
      });
      poly.addListener('click', () => onSelect(it.info));
      linesRef.current.push(poly);
    });

    return () => {
      linesRef.current.forEach((l) => l.setMap(null));
      linesRef.current = [];
    };
  }, [map, items, enabled, onSelect]);

  return null;
}


function LiveEarthquakesLayer({
  earthquakes,
  enabled,
}: {
  earthquakes: LiveEarthquakeItem[];
  enabled: boolean;
}) {
  const map = useMap();
  const circlesRef = useRef<google.maps.Circle[]>([]);

  useEffect(() => {
    if (!map) return;
    circlesRef.current.forEach((c) => c.setMap(null));
    circlesRef.current = [];
    if (!enabled) return;

    earthquakes.forEach((eq) => {
      const radiusMeters = Math.max(45000, Math.pow(Math.max(eq.mag, 2.5), 2.8) * 1800);
      const color = eq.mag >= 5.5 ? '#EF4444' : eq.mag >= 4.5 ? '#F97316' : '#FACC15';
      const circle = new google.maps.Circle({
        map,
        center: { lat: eq.lat, lng: eq.lng },
        radius: radiusMeters,
        fillColor: color,
        fillOpacity: 0.25,
        strokeColor: color,
        strokeOpacity: 0.9,
        strokeWeight: 1.5,
        clickable: false,
      });
      circlesRef.current.push(circle);
    });

    return () => {
      circlesRef.current.forEach((c) => c.setMap(null));
      circlesRef.current = [];
    };
  }, [map, earthquakes, enabled]);

  return null;
}

function GpsTrailLayer({ trail }: { trail: Array<{ lat: number; lng: number }> }) {
  const map = useMap();
  const lineRef = useRef<google.maps.Polyline | null>(null);

  useEffect(() => {
    if (!map) return;
    if (trail.length < 2) {
      lineRef.current?.setMap(null);
      lineRef.current = null;
      return;
    }
    if (!lineRef.current) {
      lineRef.current = new google.maps.Polyline({
        map,
        path: trail,
        strokeColor: '#0EA5E9',
        strokeOpacity: 0.9,
        strokeWeight: 3.5,
        geodesic: true,
        clickable: false,
      });
    } else {
      lineRef.current.setPath(trail);
    }
  }, [map, trail]);

  useEffect(() => {
    return () => {
      lineRef.current?.setMap(null);
      lineRef.current = null;
    };
  }, []);

  return null;
}

function RealTimeGpsCircle({
  position,
  accuracy,
}: {
  position: { lat: number; lng: number } | null;
  accuracy: number | null;
}) {
  const map = useMap();
  const circleRef = useRef<google.maps.Circle | null>(null);

  useEffect(() => {
    if (!map) return;
    if (!position) {
      circleRef.current?.setMap(null);
      circleRef.current = null;
      return;
    }

    const radius = Math.max(accuracy ?? 30, 20);
    if (!circleRef.current) {
      circleRef.current = new google.maps.Circle({
        map,
        center: position,
        radius,
        fillColor: '#0284C7',
        fillOpacity: 0.16,
        strokeColor: '#0284C7',
        strokeOpacity: 0.75,
        strokeWeight: 2,
        clickable: false,
      });
    } else {
      circleRef.current.setCenter(position);
      circleRef.current.setRadius(radius);
    }

    return () => {
      circleRef.current?.setMap(null);
      circleRef.current = null;
    };
  }, [map, position, accuracy]);

  return null;
}

function GlobalRailLinesLayer({
  corridors,
  enabled,
}: {
  corridors: GlobalRailCorridor[];
  enabled: boolean;
}) {
  const map = useMap();
  const linesRef = useRef<google.maps.Polyline[]>([]);

  useEffect(() => {
    if (!map) return;
    linesRef.current.forEach((l) => l.setMap(null));
    linesRef.current = [];
    if (!enabled) return;

    corridors.forEach((corridor) => {
      if (corridor.waypoints.length < 2) return;
      const isIntl = corridor.scope === 'international';
      const color = isIntl ? '#EC4899' : '#10B981';
      const outline = new google.maps.Polyline({
        map,
        path: corridor.waypoints.map((w) => ({ lat: w.lat, lng: w.lng })),
        strokeColor: '#020617',
        strokeOpacity: 0.55,
        strokeWeight: isIntl ? 5 : 3.5,
        geodesic: false,
        clickable: false,
        zIndex: isIntl ? 4 : 3,
      });
      const line = new google.maps.Polyline({
        map,
        path: corridor.waypoints.map((w) => ({ lat: w.lat, lng: w.lng })),
        strokeColor: color,
        strokeOpacity: 0.9,
        strokeWeight: isIntl ? 2.6 : 1.9,
        geodesic: false,
        clickable: false,
        zIndex: isIntl ? 5 : 4,
      });
      linesRef.current.push(outline, line);
    });

    return () => {
      linesRef.current.forEach((l) => l.setMap(null));
      linesRef.current = [];
    };
  }, [map, corridors, enabled]);

  return null;
}

function RealTimeAssetTrailsLayer({
  assets,
  selectedAssetId,
  routeMode,
}: {
  assets: RealTimeAsset[];
  selectedAssetId: string | null;
  routeMode: LiveRouteDisplayMode;
}) {
  const map = useMap();
  const polylinesRef = useRef<Map<string, google.maps.Polyline>>(new Map());

  useEffect(() => {
    if (!map) return;

    const shouldDraw = (a: RealTimeAsset) => {
      if (routeMode === 'off') return false;
      if (routeMode === 'selected') return a.id === selectedAssetId;
      return true;
    };

    const activeIds = new Set<string>();

    assets.forEach((asset) => {
      if (!shouldDraw(asset)) return;
      activeIds.add(asset.id);
      let line = polylinesRef.current.get(asset.id);
      const isSelected = asset.id === selectedAssetId;
      const color =
        asset.type === 'Satellite'
          ? '#C084FC'
          : asset.type === 'Train'
          ? asset.scope === 'international'
            ? '#F472B6'
            : '#34D399'
          : asset.military
          ? '#F87171'
          : asset.type === 'Vessel'
          ? '#38BDF8'
          : asset.type === 'Submarine'
          ? '#34D399'
          : asset.scope === 'international'
          ? '#FB923C'
          : '#FBBF24';

      const path = asset.trail.length >= 2 ? asset.trail : [...asset.trail, { lat: asset.lat, lng: asset.lng }];
      if (!line) {
        line = new google.maps.Polyline({
          map,
          path,
          strokeColor: color,
          strokeOpacity: isSelected ? 0.95 : 0.42,
          strokeWeight: isSelected ? 3 : 1.5,
          geodesic: true,
          clickable: false,
        });
        polylinesRef.current.set(asset.id, line);
      } else {
        line.setPath(path);
        line.setOptions({
          strokeColor: color,
          strokeOpacity: isSelected ? 0.95 : 0.42,
          strokeWeight: isSelected ? 3 : 1.5,
        });
      }
    });

    polylinesRef.current.forEach((l, id) => {
      if (!activeIds.has(id)) {
        l.setMap(null);
        polylinesRef.current.delete(id);
      }
    });
  }, [map, assets, selectedAssetId, routeMode]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((l) => l.setMap(null));
      polylinesRef.current.clear();
    };
  }, []);

  return null;
}

function PlacesSearchBar({
  onSelectLocation,
}: {
  onSelectLocation: (lat: number, lng: number, name: string) => void;
}) {
  const placesLib = useMapsLibrary('places');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const { suggestions, isLoading, error, retry, resetSession } =
    useAutocompleteSuggestions(query);

  const handleSelect = async (suggestion: google.maps.places.AutocompleteSuggestion) => {
    if (!placesLib || !suggestion.placePrediction) return;
    const place = suggestion.placePrediction.toPlace();
    try {
      await place.fetchFields({
        fields: ['displayName', 'formattedAddress', 'location'],
      });
      if (place.location) {
        const lat = place.location.lat();
        const lng = place.location.lng();
        const label = place.displayName || suggestion.placePrediction.text.text;
        onSelectLocation(lat, lng, label);
      }
      setQuery('');
      setOpen(false);
      resetSession();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('RESOURCE_EXHAUSTED') || msg.includes('429')) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
    }
  };

  return (
    <div className="relative w-full">
      <div className="relative">
        <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={query}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          aria-label="Search satellite locations"
          placeholder="Search city, port, or landmark..."
          className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-[#E2E6EA] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
        />
      </div>

      {open && query.trim().length > 0 && (
        <div className="absolute z-30 left-0 right-0 mt-1 bg-white border border-[#E2E6EA] rounded-lg shadow-lg overflow-hidden max-h-60 overflow-y-auto">
          {isLoading && (
            <div className="px-3 py-2.5 text-xs text-slate-500">Searching places...</div>
          )}
          {error && (
            <div className="px-3 py-2.5 text-xs text-red-700 flex items-center justify-between gap-2">
              <span>Search unavailable.</span>
              <button
                type="button"
                onClick={retry}
                className="underline font-medium shrink-0"
              >
                Retry
              </button>
            </div>
          )}
          {!isLoading && !error && suggestions.length === 0 && (
            <div className="px-3 py-2.5 text-xs text-slate-500">No matching places found.</div>
          )}
          {suggestions.map((suggestion) => {
            const pred = suggestion.placePrediction;
            if (!pred) return null;
            return (
              <button
                key={pred.placeId || pred.text.text}
                type="button"
                onClick={() => void handleSelect(suggestion)}
                className="w-full text-left px-3 py-2 text-xs text-slate-700 hover:bg-slate-100 border-b border-slate-100 last:border-b-0"
              >
                {pred.text.text}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function MapCameraSync({
  target,
  onTiltApplied,
}: {
  target: {
    lat: number;
    lng: number;
    zoom?: number;
    tilt?: number;
    heading?: number;
    expect3d?: boolean;
    nonce: number;
  } | null;
  onTiltApplied?: (info: { actualTilt: number; requestedTilt: number; renderingType: string }) => void;
}) {
  const map = useMap();
  useEffect(() => {
    if (!map || !target) return;

    const cameraOptions: google.maps.CameraOptions = {
      center: { lat: target.lat, lng: target.lng },
    };
    if (typeof target.zoom === 'number') cameraOptions.zoom = target.zoom;
    if (typeof target.tilt === 'number') cameraOptions.tilt = target.tilt;
    if (typeof target.heading === 'number') cameraOptions.heading = target.heading;

    if (typeof map.moveCamera === 'function') {
      map.moveCamera(cameraOptions);
    } else {
      map.panTo({ lat: target.lat, lng: target.lng });
      if (typeof target.zoom === 'number') map.setZoom(target.zoom);
      if (typeof target.tilt === 'number' && typeof map.setTilt === 'function') {
        map.setTilt(target.tilt);
      }
      if (typeof target.heading === 'number' && typeof map.setHeading === 'function') {
        map.setHeading(target.heading);
      }
    }

    if (target.expect3d && typeof target.tilt === 'number' && onTiltApplied) {
      const requestedTilt = target.tilt;
      const timer = window.setTimeout(() => {
        const actualTilt = typeof map.getTilt === 'function' ? Math.round(map.getTilt() || 0) : 0;
        const rType =
          typeof map.getRenderingType === 'function' ? String(map.getRenderingType() || 'UNKNOWN') : 'UNKNOWN';
        onTiltApplied({ actualTilt, requestedTilt, renderingType: rType });
      }, 350);
      return () => window.clearTimeout(timer);
    }
  }, [map, target?.lat, target?.lng, target?.zoom, target?.tilt, target?.heading, target?.nonce, target?.expect3d, onTiltApplied]);
  return null;
}

export function MapWorkspace({
  cases,
  countries,
  activeCaseId,
  pins,
  overlays,
  entities = [],
  links = [],
  historicalObservations = [],
  apiKeyAvailable,
  quotaExceeded = false,
  canEditDirectly = false,
  focusRequest,
  onAddPin,
  onDeletePin,
  onAddOverlay,
  onDeleteOverlay,
  onAddEntity,
  onDeleteEntity,
  onUpdateEntityCoords,
  onAddLink,
  onDeleteLink,
  onAddObservation,
  onDeleteObservation,
  onSelectCase,
  onOpenComms,
  onNotify,
}: MapWorkspaceProps) {
  const loadingStatus = useApiLoadingStatus();
  const maritimeSummary = buildMaritimeAndInfraSummary(pins);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [mapType, setMapType] = useState<MapTypeId>('hybrid');
  const [caseFilter, setCaseFilter] = useState<string>('all');
  const [layerFilter, setLayerFilter] = useState<string>('all');
  const [activeGisLayers, setActiveGisLayers] = useState<string[]>(() =>
    getDefaultActiveGisLayers()
  );
  const [activeSubLayers, setActiveSubLayers] = useState<string[]>(() =>
    getDefaultActiveSubLayers()
  );
  const [selectedGisFeature, setSelectedGisFeature] = useState<SelectedGisFeatureInfo | null>(null);
  const [selectedWorldCountry, setSelectedWorldCountry] = useState<WorldCountryRecord | null>(null);
  const [railExplorerOpen, setRailExplorerOpen] = useState(false);
  const [selectedRailStation, setSelectedRailStation] = useState<WorldRailStation | null>(null);
  const [airlineExplorerOpen, setAirlineExplorerOpen] = useState(false);
  const [selectedAirlineHub, setSelectedAirlineHub] = useState<WorldAirlineHub | null>(null);
  const [gotham3dMode, setGotham3dMode] = useState(false);

  const handleSelectRiver = useCallback(
    (river: StrategicRiver, midPoint: { lat: number; lng: number }) => {
      setSelectedWorldCountry(null);
      setSelectedGisFeature({
        id: river.id,
        category: river.kind === 'canal' ? 'Strategic Canal' : 'River',
        name: river.name,
        secondaryLabel: river.basin,
        lat: midPoint.lat,
        lng: midPoint.lng,
        attributes: [
          { label: 'Length', value: `${river.lengthKm.toLocaleString()} km` },
          { label: 'Drainage Basin', value: river.basin },
          { label: 'Riparian States', value: river.countries.join(', ') },
          { label: 'Strategic Significance', value: river.significance },
        ],
        source: river.source,
        significance: river.significance,
      });
      setSelectedAssetId(null);
      setSelectedPinId(null);
    },
    []
  );
  const [showLayerMatrix, setShowLayerMatrix] = useState(false);
  const [showChangeDrawer, setShowChangeDrawer] = useState(false);
  const [obsTitle, setObsTitle] = useState('');
  const [obsBaseDate, setObsBaseDate] = useState('2024-06-01');
  const [obsCurrDate, setObsCurrDate] = useState(() => nowIstDate());
  const [obsBaseSum, setObsBaseSum] = useState('');
  const [obsCurrSum, setObsCurrSum] = useState('');
  const [obsChange, setObsChange] = useState('');
  const [obsSeverity, setObsSeverity] = useState<'Major' | 'Moderate' | 'Minor'>('Moderate');
  const [dropMode, setDropMode] = useState(false);
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);
  const [cameraCenter, setCameraCenter] = useState({ lat: 24, lng: 18 });
  const [cameraZoom, setCameraZoom] = useState(3);
  const [cameraTilt, setCameraTilt] = useState(0);
  const [cameraHeading, setCameraHeading] = useState(0);
  const [mapRenderingType, setMapRenderingType] = useState<string>('UNKNOWN');
  const [panTarget, setPanTarget] = useState<{
    lat: number;
    lng: number;
    zoom?: number;
    tilt?: number;
    heading?: number;
    expect3d?: boolean;
    nonce: number;
  } | null>(null);

  const [showPinForm, setShowPinForm] = useState(false);
  const [pinTitle, setPinTitle] = useState('');
  const [pinCategory, setPinCategory] = useState<MapPinCategory>('Observation');
  const [pinLat, setPinLat] = useState('51.9542');
  const [pinLng, setPinLng] = useState('4.0226');
  const [pinConfidence, setPinConfidence] = useState<'Verified' | 'Probable' | 'Unverified'>(
    'Probable'
  );
  const [pinNotes, setPinNotes] = useState('');
  const [pinFormError, setPinFormError] = useState<string | null>(null);

  const [showOverlayForm, setShowOverlayForm] = useState(false);
  const [overlayTitle, setOverlayTitle] = useState('');
  const [overlayType, setOverlayType] = useState<'circle' | 'corridor'>('circle');
  const [overlayRadius, setOverlayRadius] = useState('3500');

  // Live Satellite Imagery & Weather Radar Feed State
  const [satelliteFeed, setSatelliteFeed] = useState<RealTimeSatelliteFeedId>('none');
  const [satelliteOpacity, setSatelliteOpacity] = useState<number>(1);
  const [showEarthquakesLayer, setShowEarthquakesLayer] = useState(true);
  const [liveEarthquakes, setLiveEarthquakes] = useState<LiveEarthquakeItem[]>([]);
  const [radarTileTemplate, setRadarTileTemplate] = useState<string | null>(null);
  const [radarTimeUtc, setRadarTimeUtc] = useState<string | null>(null);

  // Smooth Real-Time GPS Tracking State (unbroken watcher + breadcrumb trail)
  const [isGpsTracking, setIsGpsTracking] = useState(false);
  const [gpsStatusLabel, setGpsStatusLabel] = useState<'idle' | 'high' | 'network' | 'locked' | 'error'>('idle');
  const [gpsPosition, setGpsPosition] = useState<{
    lat: number;
    lng: number;
    accuracy: number | null;
    speedKnots: number | null;
    heading: number | null;
    altitudeMeters: number | null;
    timestamp: number;
  } | null>(null);
  const [gpsTrail, setGpsTrail] = useState<Array<{ lat: number; lng: number }>>([]);
  const [gpsDistanceKm, setGpsDistanceKm] = useState(0);
  const [followGps, setFollowGps] = useState(true);
  const gpsWatchIdRef = useRef<number | null>(null);
  const followGpsRef = useRef(followGps);
  const onNotifyRef = useRef(onNotify);
  const hasCenteredFirstFixRef = useRef(false);
  followGpsRef.current = followGps;
  onNotifyRef.current = onNotify;

  // Real-Time Global Multi-Domain Intelligence Tracking Stream
  const [realtimeAssets, setRealtimeAssets] = useState<RealTimeAsset[]>(INITIAL_REALTIME_ASSETS);
  const [assetDomainFilter, setAssetDomainFilter] = useState<'ALL' | LiveDomainKey>('ALL');
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>('ALL');
  const [assetVisibility, setAssetVisibility] = useState<LiveAssetVisibility>(DEFAULT_ASSET_VISIBILITY);
  const [routeMode, setRouteMode] = useState<LiveRouteDisplayMode>('selected');
  const [telemetryFilters, setTelemetryFilters] = useState<LiveTelemetryFilters>({
    query: '',
    country: '',
    departure: '',
    landing: '',
  });
  const [isAssetStreaming, setIsAssetStreaming] = useState(true);
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [trackLock, setTrackLock] = useState(false);
  const [radarModeOverride, setRadarModeOverride] = useState(false);
  const [gmpQuotaHit, setGmpQuotaHit] = useState(false);
  const [showTrackingHud, setShowTrackingHud] = useState(false);
  const [showOntologyDrawer, setShowOntologyDrawer] = useState(false);
  const [sandboxPins, setSandboxPins] = useState<MapPin[]>([]);
  const [sandboxEntities, setSandboxEntities] = useState<IntelEntity[]>([]);
  const [sandboxLinks, setSandboxLinks] = useState<EntityLink[]>([]);
  const [sandboxCoordsById, setSandboxCoordsById] = useState<
    Record<string, { lat: number; lng: number; entitySubtype?: string; observedAt?: string }>
  >({});
  const activeDragPayloadRef = useRef<OntologyDragPayload | null>(null);
  const pendingAutoLinkRef = useRef<{
    name: string;
    targetEntityId: string;
    relationship: string;
  } | null>(null);
  const [isMapDragOver, setIsMapDragOver] = useState(false);
  const [geotemporalOpen, setGeotemporalOpen] = useState(false);
  const [geotemporalMode, setGeotemporalMode] = useState<GeotemporalMode>('track_72h');
  const [geotemporalAnchorMs] = useState(() => Date.now());
  const [geotemporalCursorMs, setGeotemporalCursorMs] = useState(() => Date.now() - 18 * 3_600_000);
  const [geotemporalPlaying, setGeotemporalPlaying] = useState(false);
  const [geotemporalSpeed, setGeotemporalSpeed] = useState<1 | 4 | 12>(1);
  const [geotemporalGibsSync, setGeotemporalGibsSync] = useState(false);
  const [selectedAnomalyId, setSelectedAnomalyId] = useState<string | null>(null);
  const [showTaskingConsole, setShowTaskingConsole] = useState(false);
  const [showDomainStack, setShowDomainStack] = useState(false);
  const [activeDomain, setActiveDomain] = useState<OperationalDomain>('all');
  const [opticMode, setOpticMode] = useState<OpticMode>('standard');
  const [showRangeRings, setShowRangeRings] = useState(false);
  const [taskingRules, setTaskingRules] = useState<TaskingRule[]>(() => {
    try {
      const raw = localStorage.getItem('meridian_gotham_tasking_rules_v1');
      if (raw) {
        const parsed = JSON.parse(raw) as TaskingRule[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_TASKING_RULES;
  });
  const [taskingOrders, setTaskingOrders] = useState<SensorTaskOrder[]>(() => {
    try {
      const raw = localStorage.getItem('meridian_gotham_tasking_orders_v1');
      if (raw) {
        const parsed = JSON.parse(raw) as SensorTaskOrder[];
        if (Array.isArray(parsed)) {
          const fakeTargets = new Set(['MV KRONOS-IV', 'MT SULAWESI PRIDE', 'MV CASPIAN RUNNER']);
          return parsed.filter(
            (o) =>
              o &&
              typeof o.platformId === 'string' &&
              o.platformId.startsWith('live-') &&
              !o.platformId.startsWith('live-ref-') &&
              !o.platformId.startsWith('live-sub-') &&
              !o.platformId.startsWith('live-trn-rail-') &&
              !String(o.platformName || '').includes('(Benchmark)') &&
              !fakeTargets.has(String(o.targetName || '').trim().toUpperCase())
          );
        }
      }
    } catch {
      // ignore storage errors
    }
    return [];
  });
  const [selectedTaskOrderId, setSelectedTaskOrderId] = useState<string | null>(null);
  const [passProgress, setPassProgress] = useState<number>(0.42);
  const [panelCollapsed, setPanelCollapsed] = useState(true);
  const [activeDropdown, setActiveDropdown] = useState<'none' | 'imagery' | 'tracking' | 'layers' | 'tools'>('none');
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const routeEnrichmentRef = useRef<Record<string, LiveRouteEnrichmentItem>>({});

  useEffect(() => {
    const onQuota = () => setGmpQuotaHit(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  useEffect(() => {
    if (!selectedAssetId && trackLock) setTrackLock(false);
  }, [selectedAssetId, trackLock]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setActiveDropdown('none');
      }
    };
    if (activeDropdown !== 'none') {
      document.addEventListener('mousedown', handleOutside);
    }
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [activeDropdown]);

  const [liveTrackLoading, setLiveTrackLoading] = useState(false);
  const [liveFeedNote, setLiveFeedNote] = useState<string>('');
  const [liveFeedStatus, setLiveFeedStatus] = useState<Record<string, string>>({});
  const [liveCounts, setLiveCounts] = useState<{
    flights: number;
    militaryFlights: number;
    domesticFlights?: number;
    internationalFlights?: number;
    vessels: number;
    satellites: number;
    trains?: number;
    domesticTrains?: number;
    internationalTrains?: number;
    referenceCorridors: number;
  }>({
    flights: 0,
    militaryFlights: 0,
    domesticFlights: 0,
    internationalFlights: 0,
    vessels: 0,
    satellites: 0,
    trains: 0,
    domesticTrains: 0,
    internationalTrains: 0,
    referenceCorridors: 0,
  });

  const handleEnrichAssets = useCallback((routes: Record<string, LiveRouteEnrichmentItem>) => {
    if (!routes || Object.keys(routes).length === 0) return;
    routeEnrichmentRef.current = { ...routeEnrichmentRef.current, ...routes };
    setRealtimeAssets((prev) =>
      prev.map((asset) => {
        const patch = routes[asset.id];
        if (!patch) return asset;
        const nextOrigin = patch.origin || asset.origin;
        const nextDest = patch.destination || asset.destination;
        const nextOrg = patch.owner || asset.organization;
        const nextScope =
          asset.type === 'Airborne'
            ? classifyFlightScope({
                origin: nextOrigin,
                destination: nextDest,
                originCountry: asset.originCountry,
                organization: nextOrg,
                callsign: asset.callsign,
                military: asset.military,
                lat: asset.lat,
                lng: asset.lng,
              })
            : asset.scope;
        return {
          ...asset,
          origin: nextOrigin,
          destination: nextDest,
          registration: patch.registration || asset.registration,
          organization: nextOrg,
          aircraftOrVesselType: patch.model || asset.aircraftOrVesselType,
          scope: nextScope,
        };
      })
    );
  }, []);

  const fetchVerifiedLiveTracks = useCallback(
    async (opts?: { silent?: boolean; viewport?: { lat: number; lng: number; dist?: number } }) => {
      setLiveTrackLoading(true);
      try {
        const qs = opts?.viewport
          ? `?lat=${opts.viewport.lat.toFixed(2)}&lng=${opts.viewport.lng.toFixed(2)}&dist=${opts.viewport.dist ?? 250}`
          : '';
        const resp = await fetch(`/api/live/tracks${qs}`);
        if (!resp.ok) throw new Error(`Live tracks HTTP ${resp.status}`);
        const data = (await resp.json()) as {
          note?: string;
          viewportScan?: boolean;
          counts?: {
            flights: number;
            militaryFlights: number;
            domesticFlights?: number;
            internationalFlights?: number;
            vessels: number;
            satellites: number;
            trains?: number;
            domesticTrains?: number;
            internationalTrains?: number;
            referenceCorridors: number;
          };
          feedStatus?: Record<string, string>;
          tracks?: Array<{
            id: string;
            callsign: string;
            type: 'flight' | 'satellite' | 'vessel' | 'submarine' | 'train';
            lat: number;
            lng: number;
            heading: number;
            speedKnots: number;
            altitudeMeters: number;
            originCountry: string;
            organization?: string;
            registration?: string;
            aircraftOrVesselType?: string;
            origin?: string;
            destination?: string;
            imo?: string;
            mmsi?: string;
            squawk?: string;
            military?: boolean;
            scope?: TravelScope;
            routeLabel: string;
            etaUtc: string;
            lastContactUtc: string;
            source: string;
            verifiedLive: boolean;
            status: string;
            path: Array<{ lat: number; lng: number; timestamp: string; label?: string }>;
          }>;
        };
        if (Array.isArray(data.tracks)) {
          const enrichedCache = routeEnrichmentRef.current;
          const mapped: RealTimeAsset[] = data.tracks.map((t) => {
            const enr = enrichedCache[t.id];
            return {
              id: t.id,
              callsign: t.callsign,
              type:
                t.type === 'satellite'
                  ? 'Satellite'
                  : t.type === 'flight'
                    ? 'Airborne'
                    : t.type === 'train'
                      ? 'Train'
                      : t.type === 'submarine'
                        ? 'Submarine'
                        : 'Vessel',
              lat: t.lat,
              lng: t.lng,
              heading: t.heading,
              speedKnots: t.speedKnots,
              altitudeMeters: t.altitudeMeters,
              mission: t.routeLabel,
              status: t.verifiedLive ? 'Transmitting' : 'Transit',
              lastPingIso: t.lastContactUtc,
              etaUtc: t.etaUtc,
              originCountry: t.originCountry,
              organization: enr?.owner || t.organization,
              registration: enr?.registration || t.registration,
              aircraftOrVesselType: enr?.model || t.aircraftOrVesselType,
              origin: enr?.origin || t.origin,
              destination: enr?.destination || t.destination,
              imo: t.imo,
              mmsi: t.mmsi,
              squawk: t.squawk,
              military: t.military,
              scope: t.scope,
              source: t.source,
              verifiedLive: t.verifiedLive,
              waypoints: t.path,
              trail: (t.path || []).map((p) => ({ lat: p.lat, lng: p.lng })),
            };
          });

          if (opts?.viewport) {
            setRealtimeAssets((prev) => {
              const byId = new Map(prev.map((a) => [a.id, a]));
              mapped.forEach((m) => {
                const existing = byId.get(m.id);
                byId.set(m.id, existing ? { ...existing, ...m, origin: m.origin || existing.origin, destination: m.destination || existing.destination } : m);
              });
              return Array.from(byId.values());
            });
          } else {
            // Non-destructive domain preservation: if a sweep drops any domain transiently, keep prior live domain tracks
            setRealtimeAssets((prev) => {
              if (mapped.length === 0) return prev;
              const prevById = new Map(prev.map((p) => [p.id, p]));
              const merged = mapped.map((m) => {
                const old = prevById.get(m.id);
                return old
                  ? {
                      ...m,
                      origin: m.origin || old.origin,
                      destination: m.destination || old.destination,
                      registration: m.registration || old.registration,
                      organization: m.organization || old.organization,
                      scope: m.scope || old.scope,
                    }
                  : m;
              });
              const hasAir = merged.some((a) => a.type === 'Airborne');
              const hasSea = merged.some((a) => a.type === 'Vessel');
              const hasSat = merged.some((a) => a.type === 'Satellite');
              const hasTrn = merged.some((a) => a.type === 'Train');
              if (!hasAir) merged.push(...prev.filter((a) => a.type === 'Airborne'));
              if (!hasSea) merged.push(...prev.filter((a) => a.type === 'Vessel'));
              if (!hasSat) merged.push(...prev.filter((a) => a.type === 'Satellite'));
              if (!hasTrn) merged.push(...prev.filter((a) => a.type === 'Train'));
              return merged;
            });
          }
          if (data.counts) setLiveCounts(data.counts);
          setLiveFeedStatus(data.feedStatus || {});
          setLiveFeedNote(data.note || '');
          if (!opts?.silent) {
            const liveCount = mapped.filter((m) => m.verifiedLive).length;
            onNotifyRef.current(
              opts?.viewport
                ? `Viewport scan added ${liveCount} live targets in your current sector.`
                : `Synced ${liveCount} verified live targets (aircraft, AIS vessels, satellites, GPS trains).`
            );
          }
        }
      } catch (err) {
        if (!opts?.silent) {
          onNotifyRef.current(err instanceof Error ? err.message : 'Unable to reach live tracking feeds.');
        }
      } finally {
        setLiveTrackLoading(false);
      }
    },
    []
  );

  const fetchLiveHazards = useCallback(async () => {
    try {
      const resp = await fetch('/api/live/hazards');
      if (!resp.ok) return;
      const data = (await resp.json()) as {
        earthquakes?: LiveEarthquakeItem[];
        radarTileTemplate?: string | null;
        radarTimeUtc?: string | null;
      };
      if (Array.isArray(data.earthquakes)) setLiveEarthquakes(data.earthquakes);
      if (data.radarTileTemplate) setRadarTileTemplate(data.radarTileTemplate);
      if (data.radarTimeUtc) setRadarTimeUtc(data.radarTimeUtc);
    } catch {
      // silent background hazard sync
    }
  }, []);

  // Initial sync + periodic 60s refresh when streaming is active
  useEffect(() => {
    void fetchVerifiedLiveTracks({ silent: true });
    void fetchLiveHazards();
    const timer = window.setInterval(() => {
      if (isAssetStreaming) void fetchVerifiedLiveTracks({ silent: true });
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [fetchVerifiedLiveTracks, fetchLiveHazards, isAssetStreaming]);

  // Smooth Unbroken Two-Stage GPS Tracking Watcher (never tears down on camera pan/tilt!)
  useEffect(() => {
    if (!isGpsTracking) {
      if (gpsWatchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(gpsWatchIdRef.current);
        gpsWatchIdRef.current = null;
      }
      hasCenteredFirstFixRef.current = false;
      setGpsStatusLabel('idle');
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      onNotifyRef.current('Geolocation is not supported in this browser environment.');
      setIsGpsTracking(false);
      setGpsStatusLabel('error');
      return;
    }

    let cancelled = false;
    let fallbackStarted = false;

    const handleSuccess = (pos: GeolocationPosition) => {
      if (cancelled) return;
      const speedKnots =
        typeof pos.coords.speed === 'number' && Number.isFinite(pos.coords.speed) && pos.coords.speed >= 0
          ? Number((pos.coords.speed * 1.94384).toFixed(1))
          : 0;
      const next = {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy: pos.coords.accuracy,
        speedKnots,
        heading: typeof pos.coords.heading === 'number' && Number.isFinite(pos.coords.heading) ? pos.coords.heading : null,
        altitudeMeters: typeof pos.coords.altitude === 'number' ? Math.round(pos.coords.altitude) : null,
        timestamp: pos.timestamp,
      };
      setGpsStatusLabel('locked');
      setGpsPosition(next);

      // Update smooth breadcrumb trail & distance traveled (ignore tiny <5m jitter)
      setGpsTrail((prev) => {
        if (prev.length === 0) return [{ lat: next.lat, lng: next.lng }];
        const last = prev[prev.length - 1];
        const stepKm = haversineDistanceKm(last, { lat: next.lat, lng: next.lng });
        if (stepKm < 0.005) return prev;
        setGpsDistanceKm((d) => d + stepKm);
        return [...prev, { lat: next.lat, lng: next.lng }].slice(-200);
      });

      // Zoom in gently only on FIRST fix; subsequent fixes pan smoothly without fighting user zoom!
      if (!hasCenteredFirstFixRef.current) {
        hasCenteredFirstFixRef.current = true;
        setPanTarget({ lat: next.lat, lng: next.lng, zoom: 14, nonce: Date.now() });
      } else if (followGpsRef.current) {
        setPanTarget({ lat: next.lat, lng: next.lng, nonce: Date.now() });
      }
    };

    const startWatcher = (highAccuracy: boolean) => {
      if (gpsWatchIdRef.current !== null) {
        navigator.geolocation.clearWatch(gpsWatchIdRef.current);
        gpsWatchIdRef.current = null;
      }
      setGpsStatusLabel(highAccuracy ? 'high' : 'network');
      gpsWatchIdRef.current = navigator.geolocation.watchPosition(
        handleSuccess,
        (err) => {
          if (cancelled) return;
          if (highAccuracy && !fallbackStarted && (err.code === 2 || err.code === 3)) {
            fallbackStarted = true;
            onNotifyRef.current('High-accuracy GPS timed out — switching to smooth Wi-Fi / network location.');
            startWatcher(false);
            return;
          }
          setGpsStatusLabel('error');
          if (err.code === 1) {
            onNotifyRef.current('Location permission denied. Allow location access in browser settings (lock icon) and retry.');
            setIsGpsTracking(false);
          } else if (err.code === 2) {
            onNotifyRef.current('GPS unavailable on this device. Enable OS Location Services and retry.');
          } else {
            onNotifyRef.current(`GPS signal timeout: ${err.message}`);
          }
        },
        {
          enableHighAccuracy: highAccuracy,
          maximumAge: highAccuracy ? 1500 : 12000,
          timeout: highAccuracy ? 9000 : 18000,
        }
      );
    };

    startWatcher(true);

    return () => {
      cancelled = true;
      if (gpsWatchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(gpsWatchIdRef.current);
        gpsWatchIdRef.current = null;
      }
    };
  }, [isGpsTracking]);

  // Smooth Kinematic Interpolation Between Live API Refreshes (no random jitter!)
  useEffect(() => {
    if (!isAssetStreaming) return;

    const interval = setInterval(() => {
      setRealtimeAssets((prev) =>
        prev.map((asset) => {
          if (asset.speedKnots < 2) return asset;
          const distKm = (asset.speedKnots * 1.852 * 3.0) / 3600;
          const nextCoord = projectPosition(
            { lat: asset.lat, lng: asset.lng },
            asset.heading,
            Math.max(distKm, 0.01)
          );
          return {
            ...asset,
            lat: nextCoord.lat,
            lng: nextCoord.lng,
          };
        })
      );
    }, 3000);

    return () => clearInterval(interval);
  }, [isAssetStreaming]);

  useEffect(() => {
    if (!focusRequest) return;
    setPanTarget({
      lat: focusRequest.lat,
      lng: focusRequest.lng,
      zoom: 11,
      nonce: focusRequest.nonce,
    });
    setCameraCenter({ lat: focusRequest.lat, lng: focusRequest.lng });
    setCameraZoom(11);
  }, [focusRequest]);

  const syncMapTypeForLayers = (nextLayers: string[], nextSubs: string[]) => {
    const satOn = nextLayers.includes('sat_base');
    const labelsOn = nextSubs.includes('sat_hybrid_labels');
    const terrainOn = nextLayers.includes('terrain_elev');
    if (satOn) {
      setMapType(labelsOn ? 'hybrid' : 'satellite');
    } else if (terrainOn) {
      setMapType('terrain');
    } else {
      setMapType('roadmap');
    }
  };

  const toggleGisLayer = (id: string) => {
    const res = toggleParentLayerState(activeGisLayers, activeSubLayers, id);
    setActiveGisLayers(res.activeGisLayers);
    setActiveSubLayers(res.activeSubLayers);
    syncMapTypeForLayers(res.activeGisLayers, res.activeSubLayers);
  };

  const toggleSubLayer = (subId: string) => {
    const res = toggleSubLayerState(activeGisLayers, activeSubLayers, subId);
    setActiveGisLayers(res.activeGisLayers);
    setActiveSubLayers(res.activeSubLayers);
    syncMapTypeForLayers(res.activeGisLayers, res.activeSubLayers);
  };

  const handleToggleAllGisLayers = (enable: boolean) => {
    const nextLayers = enable ? GIS_LAYER_DEFINITIONS.map((l) => l.id) : [];
    const nextSubs = enable ? getDefaultActiveSubLayers() : [];
    setActiveGisLayers(nextLayers);
    setActiveSubLayers(nextSubs);
    syncMapTypeForLayers(nextLayers, nextSubs);
  };

  const handleFocusGisFeature = (item: UnifiedGisSearchItem) => {
    if (!activeGisLayers.includes(item.layerId)) {
      setActiveGisLayers((prev) => (prev.includes(item.layerId) ? prev : [...prev, item.layerId]));
    }
    if (!activeSubLayers.includes(item.subLayerId)) {
      setActiveSubLayers((prev) => (prev.includes(item.subLayerId) ? prev : [...prev, item.subLayerId]));
    }
    setCameraCenter({ lat: item.lat, lng: item.lng });
    setCameraZoom(item.layerId === 'admin_country' ? 5 : 6);
    setSelectedAssetId(null);
    setSelectedPinId(null);
    if (item.id.startsWith('country-') || item.id.startsWith('cap-')) {
      const iso3 = item.id.replace(/^(country-|cap-)/, '');
      const rec = getWorldCountryByIso3(iso3);
      if (rec) {
        setSelectedGisFeature(null);
        setSelectedWorldCountry(rec);
        return;
      }
    }
    if (item.id.startsWith('wrs-')) {
      const stId = item.id.slice(4);
      const st = WORLD_RAIL_STATIONS.find((x) => x.id === stId);
      if (st) {
        setSelectedWorldCountry(null);
        setSelectedGisFeature(null);
        setAirlineExplorerOpen(false);
        setSelectedRailStation(st);
        setRailExplorerOpen(true);
        return;
      }
    }
    if (item.id.startsWith('wah-')) {
      const hubId = item.id.slice(4);
      const hub = WORLD_AIRLINE_HUBS.find((x) => x.id === hubId);
      if (hub) {
        setSelectedWorldCountry(null);
        setSelectedGisFeature(null);
        setRailExplorerOpen(false);
        setSelectedAirlineHub(hub);
        setAirlineExplorerOpen(true);
        return;
      }
    }
    setSelectedWorldCountry(null);
    setSelectedGisFeature({
      id: item.id,
      category: item.category,
      name: item.name,
      secondaryLabel: item.secondaryLabel,
      lat: item.lat,
      lng: item.lng,
      attributes: item.attributes,
      source: item.source,
    });
  };

  const disabledCategories = new Set(
    GIS_LAYERS.filter((l) => l.mapCategory && !activeGisLayers.includes(l.id)).map(
      (l) => l.mapCategory as MapPinCategory
    )
  );

  const effectiveEntities = useMemo(
    () =>
      [...entities, ...sandboxEntities].map((ent) => {
        const patch = sandboxCoordsById[ent.id];
        return patch ? { ...ent, ...patch } : ent;
      }),
    [entities, sandboxEntities, sandboxCoordsById]
  );

  const effectiveLinks = useMemo(
    () => [...links, ...sandboxLinks],
    [links, sandboxLinks]
  );

  const allPins = useMemo(
    () => [...pins, ...sandboxPins],
    [pins, sandboxPins]
  );

  const visiblePins = allPins.filter((p) => {
    if (caseFilter !== 'all' && p.caseId !== caseFilter) return false;
    if (layerFilter !== 'all' && p.category !== layerFilter) return false;
    if (layerFilter === 'all' && disabledCategories.has(p.category)) return false;
    return true;
  });
  const visibleOverlays =
    caseFilter === 'all' ? overlays : overlays.filter((o) => o.caseId === caseFilter);

  const selectedPin = visiblePins.find((p) => p.id === selectedPinId) ?? null;
  const showRailLines =
    activeGisLayers.includes('rail_net') &&
    (activeSubLayers.includes('rail_orm_standard') ||
      activeSubLayers.includes('rail_orm_maxspeed') ||
      activeSubLayers.includes('rail_orm_electrification') ||
      activeSubLayers.includes('rail_orm_gauge') ||
      activeSubLayers.includes('rail_orm_signals') ||
      activeSubLayers.includes('rail_stations_all_types') ||
      activeSubLayers.includes('rail_intl') ||
      activeSubLayers.includes('rail_domestic'));
  const toggleRailLines = useCallback(() => {
    setActiveGisLayers((prev) =>
      prev.includes('rail_net') ? prev.filter((id) => id !== 'rail_net') : [...prev, 'rail_net']
    );
  }, []);

  const visibleRailCorridors = GLOBAL_RAIL_CORRIDORS.filter((c) => {
    if (c.scope === 'international' && !activeSubLayers.includes('rail_intl')) return false;
    if (c.scope === 'domestic' && !activeSubLayers.includes('rail_domestic')) return false;
    if (scopeFilter === 'DOMESTIC' && c.scope !== 'domestic') return false;
    if (scopeFilter === 'INTERNATIONAL' && c.scope !== 'international') return false;
    const cf = telemetryFilters.country.trim().toLowerCase();
    if (cf) {
      return (
        c.country.toLowerCase().includes(cf) ||
        c.countries.some((cn) => cn.toLowerCase().includes(cf)) ||
        c.name.toLowerCase().includes(cf)
      );
    }
    return true;
  });

  const effectiveCaseId = caseFilter === 'all' ? activeCaseId : caseFilter;
  const geotemporalWindowStartMs =
    geotemporalMode === 'track_72h'
      ? geotemporalAnchorMs - 72 * 3_600_000
      : Date.UTC(2016, 0, 1);
  const geotemporalWindowEndMs =
    geotemporalMode === 'track_72h'
      ? geotemporalAnchorMs
      : Math.min(geotemporalAnchorMs, Date.UTC(2026, 11, 31));

  const geotemporalDateIso = useMemo(() => {
    if (!geotemporalOpen || geotemporalMode !== 'eo_decade' || !geotemporalGibsSync) {
      return null;
    }
    return new Date(geotemporalCursorMs).toISOString().slice(0, 10);
  }, [geotemporalOpen, geotemporalMode, geotemporalGibsSync, geotemporalCursorMs]);

  useEffect(() => {
    if (!geotemporalOpen || !geotemporalPlaying) return;
    const stepBase = geotemporalMode === 'track_72h' ? 3_600_000 * 1.5 : 86_400_000 * 35;
    const timer = window.setInterval(() => {
      setGeotemporalCursorMs((prev) => {
        const next = prev + stepBase * geotemporalSpeed;
        if (next >= geotemporalWindowEndMs) {
          return geotemporalWindowStartMs;
        }
        return Math.round(next);
      });
    }, 350);
    return () => window.clearInterval(timer);
  }, [
    geotemporalOpen,
    geotemporalPlaying,
    geotemporalMode,
    geotemporalSpeed,
    geotemporalWindowStartMs,
    geotemporalWindowEndMs,
  ]);

  useEffect(() => {
    const pending = pendingAutoLinkRef.current;
    if (!pending) return;
    const match = [...effectiveEntities]
      .reverse()
      .find(
        (e) =>
          e.id !== pending.targetEntityId &&
          e.name.trim().toLowerCase() === pending.name.trim().toLowerCase()
      );
    if (!match) return;
    pendingAutoLinkRef.current = null;
    const alreadyExists = effectiveLinks.some(
      (l) =>
        ((l.fromId === match.id && l.toId === pending.targetEntityId) ||
          (l.fromId === pending.targetEntityId && l.toId === match.id)) &&
        l.relationship === pending.relationship
    );
    if (!alreadyExists) {
      const linkDraft: Omit<EntityLink, 'id'> = {
        caseId: effectiveCaseId,
        fromId: match.id,
        toId: pending.targetEntityId,
        relationship: pending.relationship,
        confidence: 'Assessed',
        source: 'Drag-and-Drop Ontology Integration',
        date: nowIstDate(),
        explanation: `Created by dropping "${match.name}" onto target ontology node.`,
      };
      if (canEditDirectly && onAddLink) {
        onAddLink(linkDraft);
      } else {
        setSandboxLinks((prev) => [
          ...prev,
          { ...linkDraft, id: `local-lnk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}` },
        ]);
      }
    }
  }, [effectiveEntities, effectiveLinks, effectiveCaseId, canEditDirectly, onAddLink]);

  const handlePlaceOntologyPayload = useCallback(
    (payload: OntologyDragPayload, coords: { lat: number; lng: number }) => {
      const lat = Number(coords.lat.toFixed(5));
      const lng = Number(coords.lng.toFixed(5));
      const observedAt = geotemporalOpen
        ? new Date(geotemporalCursorMs).toISOString()
        : new Date().toISOString();

      const pinDraft: Omit<MapPin, 'id' | 'capturedAt' | 'addedById'> = {
        caseId: effectiveCaseId,
        title: payload.label,
        category: payload.pinCategory,
        lat,
        lng,
        notes: `${payload.notes || 'Ontology object'} [Ontology: ${payload.group.toUpperCase()} / ${payload.entityType}]`,
        confidence: 'Probable',
      };

      if (canEditDirectly) {
        onAddPin(pinDraft);
      } else {
        setSandboxPins((prev) => [
          ...prev,
          {
            ...pinDraft,
            id: `local-pin-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            capturedAt: observedAt,
            addedById: CURRENT_AGENT_ID,
          },
        ]);
      }

      if (payload.kind === 'existing-entity' && payload.entityId) {
        if (canEditDirectly && onUpdateEntityCoords) {
          onUpdateEntityCoords(payload.entityId, {
            lat,
            lng,
            entitySubtype: payload.group,
            observedAt,
          });
        } else {
          setSandboxCoordsById((prev) => ({
            ...prev,
            [payload.entityId!]: { lat, lng, entitySubtype: payload.group, observedAt },
          }));
        }
        onNotify(`Geolocated "${payload.label}" at ${formatCoordPair(lat, lng)}.`);
      } else {
        const entDraft: Omit<IntelEntity, 'id'> = {
          caseId: effectiveCaseId,
          name: payload.label,
          type: payload.entityType,
          notes: payload.notes || `Dropped onto map (${formatCoordPair(lat, lng)}).`,
          x: 240 + ((effectiveEntities.length * 73) % 360),
          y: 160 + ((effectiveEntities.length * 57) % 240),
          lat,
          lng,
          entitySubtype: payload.group,
          observedAt,
        };
        if (canEditDirectly && onAddEntity) {
          onAddEntity(entDraft);
        } else {
          setSandboxEntities((prev) => [
            ...prev,
            {
              ...entDraft,
              id: `local-ent-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            },
          ]);
        }
        onNotify(
          `Dropped ${payload.group} entity "${payload.label}" at ${formatCoordPair(lat, lng)}${
            canEditDirectly ? '.' : ' (session layer).'
          }`
        );
      }
    },
    [
      canEditDirectly,
      effectiveCaseId,
      effectiveEntities.length,
      geotemporalOpen,
      geotemporalCursorMs,
      onAddPin,
      onUpdateEntityCoords,
      onAddEntity,
      onNotify,
    ]
  );

  const handleLinkOntologyEntities = useCallback(
    (fromEntityId: string, toEntityId: string, relationship: string) => {
      if (fromEntityId === toEntityId) return;
      const fromEnt = effectiveEntities.find((e) => e.id === fromEntityId);
      const toEnt = effectiveEntities.find((e) => e.id === toEntityId);
      const linkDraft: Omit<EntityLink, 'id'> = {
        caseId: effectiveCaseId,
        fromId: fromEntityId,
        toId: toEntityId,
        relationship,
        confidence: 'Assessed',
        source: 'GEOINT Ontology Workbench',
        date: nowIstDate(),
        explanation: `${fromEnt?.name ?? fromEntityId} ${relationship} ${toEnt?.name ?? toEntityId}`,
      };
      if (canEditDirectly && onAddLink) {
        onAddLink(linkDraft);
      } else {
        setSandboxLinks((prev) => [
          ...prev,
          {
            ...linkDraft,
            id: `local-lnk-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          },
        ]);
      }
      onNotify(
        `Linked "${fromEnt?.name ?? 'Source'}" —[${relationship}]→ "${toEnt?.name ?? 'Target'}"${
          canEditDirectly ? '.' : ' (session layer).'
        }`
      );
    },
    [canEditDirectly, effectiveCaseId, effectiveEntities, onAddLink, onNotify]
  );

  const handleDropArchetypeOnEntity = useCallback(
    (payload: OntologyDragPayload, targetEntityId: string) => {
      const target = effectiveEntities.find((e) => e.id === targetEntityId);
      if (!target) return;
      const targetPin = allPins.find(
        (p) =>
          p.title.trim().toLowerCase() === target.name.trim().toLowerCase() ||
          p.title.toLowerCase().includes(target.name.trim().toLowerCase())
      );
      const baseLat = target.lat ?? targetPin?.lat ?? cameraCenter.lat;
      const baseLng = target.lng ?? targetPin?.lng ?? cameraCenter.lng;
      const targetGroup = classifyEntityOntologyGroup(target);
      const relationship = suggestOntologyRelationship(payload.group, targetGroup);

      pendingAutoLinkRef.current = {
        name: payload.label,
        targetEntityId,
        relationship,
      };
      handlePlaceOntologyPayload(payload, {
        lat: Math.max(-85, Math.min(85, baseLat + 0.08)),
        lng: baseLng + 0.08,
      });
    },
    [effectiveEntities, allPins, cameraCenter, handlePlaceOntologyPayload]
  );

  const handleDeleteOntologyEntity = useCallback(
    (entityId: string) => {
      if (entityId.startsWith('local-ent-')) {
        setSandboxEntities((prev) => prev.filter((e) => e.id !== entityId));
        setSandboxLinks((prev) => prev.filter((l) => l.fromId !== entityId && l.toId !== entityId));
        onNotify('Removed session ontology entity.');
        return;
      }
      if (canEditDirectly && onDeleteEntity) {
        onDeleteEntity(entityId);
      } else {
        onNotify('Sign in as owner to delete saved workspace entities.');
      }
    },
    [canEditDirectly, onDeleteEntity, onNotify]
  );

  const handleDeleteOntologyLink = useCallback(
    (linkId: string) => {
      if (linkId.startsWith('local-lnk-')) {
        setSandboxLinks((prev) => prev.filter((l) => l.id !== linkId));
        onNotify('Removed session relationship link.');
        return;
      }
      if (canEditDirectly && onDeleteLink) {
        onDeleteLink(linkId);
      } else {
        onNotify('Sign in as owner to delete saved workspace links.');
      }
    },
    [canEditDirectly, onDeleteLink, onNotify]
  );

  const temporalCandidateAssets = useMemo(() => {
    if (!geotemporalOpen || geotemporalMode !== 'track_72h') {
      return realtimeAssets;
    }
    return realtimeAssets.map((asset) =>
      interpolateAssetAtTime(
        asset,
        geotemporalCursorMs,
        geotemporalWindowStartMs,
        geotemporalWindowEndMs
      )
    );
  }, [
    geotemporalOpen,
    geotemporalMode,
    realtimeAssets,
    geotemporalCursorMs,
    geotemporalWindowStartMs,
    geotemporalWindowEndMs,
  ]);

  const domainCounts = useMemo(() => {
    let space = 0;
    let air = 0;
    let maritime = 0;
    let land_edge = liveEarthquakes.length + visiblePins.length;
    for (const a of temporalCandidateAssets) {
      if (a.type === 'Satellite') space += 1;
      else if (a.type === 'Airborne' || a.military) air += 1;
      else if (a.type === 'Vessel' || a.type === 'Submarine') maritime += 1;
      else land_edge += 1;
    }
    return { space, air, maritime, land_edge };
  }, [temporalCandidateAssets, liveEarthquakes.length, visiblePins.length]);

  const filteredRealtimeAssets = temporalCandidateAssets.filter((a) => {
    if (!matchesAssetFilters(a, assetVisibility, telemetryFilters, assetDomainFilter, scopeFilter)) {
      return false;
    }
    if (activeDomain === 'space') return a.type === 'Satellite';
    if (activeDomain === 'air') return a.type === 'Airborne' || Boolean(a.military);
    if (activeDomain === 'maritime') return a.type === 'Vessel' || a.type === 'Submarine';
    if (activeDomain === 'land_edge') {
      return a.type === 'Train' || (a.type !== 'Satellite' && a.type !== 'Airborne' && a.type !== 'Vessel' && a.type !== 'Submarine');
    }
    return true;
  });
  const anyLiveVisible = Object.values(assetVisibility).some(Boolean);
  const selectedAsset =
    filteredRealtimeAssets.find((a) => a.id === selectedAssetId) ??
    realtimeAssets.find((a) => a.id === selectedAssetId) ??
    null;

  const geotemporalAnomalies = useMemo(() => {
    if (!geotemporalOpen) return [] as GeotemporalAnomaly[];
    if (geotemporalMode === 'track_72h') {
      return detectVesselLoiteringAnomalies(
        realtimeAssets,
        geotemporalWindowStartMs,
        geotemporalWindowEndMs
      );
    }
    return evaluateConstructionAnomalies(
      GLOBAL_CHANGE_DETECTION_SITES,
      historicalObservations,
      geotemporalCursorMs
    );
  }, [
    geotemporalOpen,
    geotemporalMode,
    realtimeAssets,
    geotemporalWindowStartMs,
    geotemporalWindowEndMs,
    historicalObservations,
    geotemporalCursorMs,
  ]);

  const handleSelectAnomaly = useCallback(
    (anom: GeotemporalAnomaly) => {
      setSelectedAnomalyId(anom.id);
      setGeotemporalCursorMs(anom.peakMs);
      setPanTarget({
        lat: anom.lat,
        lng: anom.lng,
        zoom: anom.kind === 'vessel_loitering' ? 8 : 10,
        nonce: Date.now(),
      });
      setCameraCenter({ lat: anom.lat, lng: anom.lng });
      setCameraZoom(anom.kind === 'vessel_loitering' ? 8 : 10);
      onNotify(`${anom.title} · ${anom.summary}`);
    },
    [onNotify]
  );

  const spatialEdges = useMemo(
    () => resolveSpatialOntologyEdges(effectiveEntities, effectiveLinks, visiblePins),
    [effectiveEntities, effectiveLinks, visiblePins]
  );

  // Persist tasking rules & orders locally ($0 cost, survives reloads)
  useEffect(() => {
    try {
      localStorage.setItem('meridian_gotham_tasking_rules_v1', JSON.stringify(taskingRules));
    } catch {
      // ignore quota errors
    }
  }, [taskingRules]);

  useEffect(() => {
    try {
      localStorage.setItem('meridian_gotham_tasking_orders_v1', JSON.stringify(taskingOrders.slice(0, 60)));
    } catch {
      // ignore quota errors
    }
  }, [taskingOrders]);

  const availablePlatforms = useMemo(
    () => buildAvailableSensorPlatforms(realtimeAssets),
    [realtimeAssets]
  );

  const runTaskingRuleEvaluation = useCallback(
    (notifySummary = false) => {
      if (availablePlatforms.length === 0) {
        if (notifySummary) {
          onNotify('No live sensor platforms loaded yet — waiting for real ADS-B, satellite, or AIS feeds.');
        }
        return;
      }
      const loiterAnoms = detectVesselLoiteringAnomalies(
        realtimeAssets,
        geotemporalWindowStartMs,
        geotemporalWindowEndMs
      );
      const eoAnoms = evaluateConstructionAnomalies(
        GLOBAL_CHANGE_DETECTION_SITES,
        historicalObservations,
        geotemporalCursorMs
      );
      const allAnoms = [...loiterAnoms, ...eoAnoms];
      const proposals = evaluateTaskingRules({
        rules: taskingRules,
        platforms: availablePlatforms,
        anomalies: allAnoms,
        earthquakes: liveEarthquakes,
        pins: visiblePins,
        assets: realtimeAssets,
        existingOrders: taskingOrders,
        maxNewOrders: 10,
      });
      if (proposals.length > 0) {
        setTaskingOrders((prev) => [...proposals, ...prev].slice(0, 60));
        setSelectedTaskOrderId((cur) => cur ?? proposals[0].id);
        if (notifySummary) {
          onNotify(`Rule engine queued ${proposals.length} new HITL sensor tasking order${proposals.length > 1 ? 's' : ''}.`);
        }
      } else if (notifySummary) {
        onNotify('Rule engine scanned active live targets — no new threshold crossings.');
      }
    },
    [
      geotemporalWindowStartMs,
      geotemporalWindowEndMs,
      historicalObservations,
      geotemporalCursorMs,
      taskingRules,
      availablePlatforms,
      liveEarthquakes,
      visiblePins,
      realtimeAssets,
      taskingOrders,
      onNotify,
    ]
  );

  const handleTransitionTaskOrder = useCallback(
    (
      orderId: string,
      nextStatus: TaskingStatus,
      note?: string,
      overridePlatformId?: string
    ) => {
      const overridePlatform = overridePlatformId
        ? availablePlatforms.find((p) => p.id === overridePlatformId)
        : undefined;
      setTaskingOrders((prev) =>
        prev.map((o) =>
          o.id === orderId
            ? transitionTaskStatus(o, nextStatus, 'Analyst', note, overridePlatform)
            : o
        )
      );
      onNotify(`Tasking order updated to ${nextStatus.replace('_', ' ')}.`);
    },
    [availablePlatforms, onNotify]
  );

  const handleCreateManualTaskOrder = useCallback(
    (input: {
      title: string;
      targetName: string;
      targetLat: number;
      targetLng: number;
      modality: SensorModality;
      priority: TaskingPriority;
      platformId: string;
      note: string;
    }) => {
      const platform =
        availablePlatforms.find((p) => p.id === input.platformId) ?? availablePlatforms[0];
      if (!platform) return;
      const created = createManualTaskOrder({
        title: input.title,
        targetName: input.targetName,
        targetLat: input.targetLat,
        targetLng: input.targetLng,
        modality: input.modality,
        priority: input.priority,
        platform,
        note: input.note,
        actor: 'Analyst',
      });
      setTaskingOrders((prev) => [created, ...prev].slice(0, 60));
      setSelectedTaskOrderId(created.id);
      setPanTarget({
        lat: created.targetLat,
        lng: created.targetLng,
        zoom: 7,
        nonce: Date.now(),
      });
      setCameraCenter({ lat: created.targetLat, lng: created.targetLng });
      onNotify(`Created & approved ${created.modality} tasking for ${created.targetName}.`);
    },
    [availablePlatforms, onNotify]
  );

  const taskingArcs = useMemo(() => {
    if (!showTaskingConsole && !showRangeRings && taskingOrders.length === 0) return [];
    return computeTaskingArcLinks(taskingOrders, availablePlatforms);
  }, [showTaskingConsole, showRangeRings, taskingOrders, availablePlatforms]);

  const aoiCenter = useMemo(() => {
    if (selectedTaskOrderId) {
      const found = taskingOrders.find((o) => o.id === selectedTaskOrderId);
      if (found) return { lat: found.targetLat, lng: found.targetLng };
    }
    if (selectedAnomalyId) {
      const found = geotemporalAnomalies.find((a) => a.id === selectedAnomalyId);
      if (found) return { lat: found.lat, lng: found.lng };
    }
    if (selectedAsset && Number.isFinite(selectedAsset.lat) && Number.isFinite(selectedAsset.lng)) {
      return { lat: selectedAsset.lat, lng: selectedAsset.lng };
    }
    if (selectedPin && Number.isFinite(selectedPin.lat) && Number.isFinite(selectedPin.lng)) {
      return { lat: selectedPin.lat, lng: selectedPin.lng };
    }
    if (
      selectedGisFeature &&
      Number.isFinite(selectedGisFeature.lat) &&
      Number.isFinite(selectedGisFeature.lng)
    ) {
      return { lat: selectedGisFeature.lat, lng: selectedGisFeature.lng };
    }
    return null;
  }, [
    selectedTaskOrderId,
    taskingOrders,
    selectedAnomalyId,
    geotemporalAnomalies,
    selectedAsset,
    selectedPin,
    selectedGisFeature,
  ]);

  const handleToggleTaskingConsole = useCallback(() => {
    const next = !showTaskingConsole;
    setShowTaskingConsole(next);
    if (next) {
      setShowOntologyDrawer(false);
      setShowLayerMatrix(false);
      setShowChangeDrawer(false);
      setShowTrackingHud(false);
      setActiveDropdown('none');
      if (taskingOrders.length === 0 && availablePlatforms.length > 0) {
        const loiterAnoms = detectVesselLoiteringAnomalies(
          realtimeAssets,
          geotemporalWindowStartMs,
          geotemporalWindowEndMs
        );
        const eoAnoms = evaluateConstructionAnomalies(
          GLOBAL_CHANGE_DETECTION_SITES,
          historicalObservations,
          geotemporalCursorMs
        );
        const initialProposals = evaluateTaskingRules({
          rules: taskingRules,
          platforms: availablePlatforms,
          anomalies: [...loiterAnoms, ...eoAnoms],
          earthquakes: liveEarthquakes,
          pins: visiblePins,
          assets: realtimeAssets,
          existingOrders: [],
          maxNewOrders: 8,
        });
        if (initialProposals.length > 0) {
          setTaskingOrders(initialProposals);
          setSelectedTaskOrderId(initialProposals[0].id);
        }
      }
      if (!showRangeRings) setShowRangeRings(true);
    }
  }, [
    showTaskingConsole,
    taskingOrders.length,
    geotemporalWindowStartMs,
    geotemporalWindowEndMs,
    historicalObservations,
    geotemporalCursorMs,
    taskingRules,
    availablePlatforms,
    liveEarthquakes,
    visiblePins,
    realtimeAssets,
    showRangeRings,
  ]);

  useEffect(() => {
    if (!trackLock || !selectedAsset) return;
    setPanTarget({ lat: selectedAsset.lat, lng: selectedAsset.lng, nonce: Date.now() });
    setCameraCenter({ lat: selectedAsset.lat, lng: selectedAsset.lng });
  }, [trackLock, selectedAsset?.id, selectedAsset?.lat, selectedAsset?.lng]);

  const handleExportGeoJson = () => {
    const fc = pinsAndOverlaysToGeoJson(visiblePins, visibleOverlays, 'Meridian Desk Atlas');
    downloadTextFile(
      'meridian-desk-atlas.geojson',
      JSON.stringify(fc, null, 2),
      'application/geo+json;charset=utf-8'
    );
    onNotify(`Exported ${visiblePins.length} pins and ${visibleOverlays.length} overlays as GeoJSON (QGIS/OSM).`);
  };

  const handleExportKml = () => {
    const kml = pinsAndOverlaysToKml(visiblePins, visibleOverlays, 'Meridian Desk GEOINT Atlas');
    downloadTextFile(
      'meridian-desk-earth.kml',
      kml,
      'application/vnd.google-earth.kml+xml;charset=utf-8'
    );
    onNotify(
      `Exported ${visiblePins.length} pins and ${visibleOverlays.length} overlays as KML for Google Earth.`
    );
  };

  const handleExportAtlasPdf = () => {
    const sections = [
      {
        heading: 'Atlas Viewport & Summary',
        body: `Center: ${decimalToDMS(cameraCenter.lat, 'lat')}, ${decimalToDMS(cameraCenter.lng, 'lng')} (Grid ${toGridLocator(cameraCenter.lat, cameraCenter.lng)})\nVisible Pins: ${visiblePins.length}\nOverlays: ${visibleOverlays.length}\nLive Tracked Assets: ${realtimeAssets.length}`,
      },
      {
        heading: 'Live Multi-Domain Tracking (Verified & Reference)',
        body:
          realtimeAssets
            .map(
              (a) =>
                `• ${a.callsign} [${a.type}] — ${a.verifiedLive ? 'VERIFIED LIVE' : 'REFERENCE'}\n  Coord: ${formatCoordPair(a.lat, a.lng)} | HDG ${a.heading}° | ${a.speedKnots} kt | Alt ${Math.round(a.altitudeMeters ?? 0)}m\n  Source: ${a.source || 'Desk Telemetry'} | Route: ${a.mission}`
            )
            .join('\n\n') || 'No active live tracks.',
      },
      {
        heading: 'Collection Pins & Observations',
        body:
          visiblePins
            .map(
              (p) =>
                `• ${p.title} (${p.category} · ${p.confidence})\n  Coord: ${formatCoordPair(p.lat, p.lng)} | Notes: ${p.notes || 'None'}`
            )
            .join('\n\n') || 'No visible pins.',
      },
    ];
    downloadReportPdf(
      `meridian-geoint-atlas-${nowIstDate()}.pdf`,
      'GEOINT Atlas & Live Tracking Brief',
      sections,
      'Meridian Desk · GEOINT Laboratory'
    );
    onNotify('Downloaded GEOINT Atlas brief as PDF.');
  };

  const handleImportGeoJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const targetCase = caseFilter === 'all' ? activeCaseId : caseFilter;
      const result = parseGeoJsonToPins(text, targetCase);
      if (result.error) {
        onNotify(result.error);
      } else {
        result.pins.forEach((p) => onAddPin(p));
        onNotify(`Imported ${result.pins.length} pins from GeoJSON.`);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleCameraChanged = useCallback((ev: MapCameraChangedEvent) => {
    setCameraCenter(ev.detail.center);
    setCameraZoom(Math.round(ev.detail.zoom));
    if (typeof ev.detail.tilt === 'number') {
      setCameraTilt(Math.round(ev.detail.tilt));
    }
    if (typeof ev.detail.heading === 'number') {
      setCameraHeading(((Math.round(ev.detail.heading) % 360) + 360) % 360);
    }
  }, []);

  const focusCoords = (
    lat: number,
    lng: number,
    zoom = 13,
    tilt?: number,
    heading?: number,
    expect3d = false
  ) => {
    setPanTarget({ lat, lng, zoom, tilt, heading, expect3d, nonce: Date.now() });
    setCameraCenter({ lat, lng });
    setCameraZoom(zoom);
    if (typeof tilt === 'number') setCameraTilt(tilt);
    if (typeof heading === 'number') setCameraHeading(((heading % 360) + 360) % 360);
  };

  const handleTiltApplied = useCallback(
    ({ actualTilt, requestedTilt, renderingType }: { actualTilt: number; requestedTilt: number; renderingType: string }) => {
      setCameraTilt(actualTilt);
      if (renderingType && renderingType !== 'UNKNOWN') {
        setMapRenderingType(renderingType);
      }
      if (requestedTilt >= 20 && actualTilt < 10) {
        onNotify(
          '3D tilt is unavailable for this area or renderer. Zoom into a major city (or use Roadmap/Hybrid) or click "Open in Google Earth 3D" for full 3D globe terrain.'
        );
      } else if (requestedTilt >= 20 && actualTilt >= 10) {
        onNotify(`3D view active (${actualTilt}° tilt · ${renderingType === 'VECTOR' ? 'Vector 3D' : 'Oblique 45°'}).`);
      }
    },
    [onNotify]
  );

  const applyTiltPreset = (targetTilt: number) => {
    if (targetTilt <= 0) {
      focusCoords(cameraCenter.lat, cameraCenter.lng, cameraZoom, 0, 0, false);
      onNotify('Returned to flat 2D North-Up view.');
      return;
    }

    // Flat 2D tile overlays (Esri/Sentinel-2/NASA) visually hide Google's 3D buildings & tilt imagery.
    if (satelliteFeed !== 'none') {
      setSatelliteFeed('none');
      onNotify('Cleared flat 2D satellite overlay so native 3D view is visible.');
    }

    const isVector = mapRenderingType === 'VECTOR';
    // Raster 45° oblique only exists on satellite/hybrid at zoom >= 18; vector 3D works on roadmap/hybrid at zoom >= 16.
    if (!isVector && mapType !== 'hybrid' && mapType !== 'satellite') {
      setMapType('hybrid');
    }
    const nextZoom = isVector ? Math.max(cameraZoom, 16) : Math.max(cameraZoom, 18);
    const nextHeading = cameraHeading === 0 && isVector ? 25 : cameraHeading;
    const effectiveTilt = isVector ? targetTilt : Math.min(targetTilt, 45);
    focusCoords(cameraCenter.lat, cameraCenter.lng, nextZoom, effectiveTilt, nextHeading, true);
  };

  const handleToggleTilt = () => {
    if (cameraTilt >= 20) {
      applyTiltPreset(0);
    } else {
      applyTiltPreset(mapRenderingType === 'VECTOR' ? 60 : 45);
    }
  };

  const handleRotateHeading = (delta: number) => {
    const nextHeading = ((cameraHeading + delta) % 360 + 360) % 360;
    const nextTilt = cameraTilt < 20 ? 45 : cameraTilt;
    const nextZoom = cameraTilt < 20 ? Math.max(cameraZoom, 16) : cameraZoom;
    focusCoords(cameraCenter.lat, cameraCenter.lng, nextZoom, nextTilt, nextHeading, cameraTilt < 20);
  };

  const handleGlobePreset = () => {
    setSelectedPinId(null);
    focusCoords(cameraCenter.lat, cameraCenter.lng, 3, 0, 0);
    onNotify('Reset to global atlas overview.');
  };

  const liveEarthUrl = selectedPin
    ? buildGoogleEarthUrl(selectedPin.lat, selectedPin.lng, {
        distanceMeters: 1800,
        headingDeg: cameraHeading,
        tiltDeg: 55,
      })
    : buildGoogleEarthUrl(cameraCenter.lat, cameraCenter.lng, {
        zoom: cameraZoom,
        headingDeg: cameraHeading,
        tiltDeg: Math.max(cameraTilt, 35),
      });

  const handleMapClick = useCallback(
    (ev: MapMouseEvent) => {
      const latLng = ev.detail.latLng;
      if (!latLng) return;
      if (dropMode) {
        setPinLat(latLng.lat.toFixed(5));
        setPinLng(latLng.lng.toFixed(5));
        setShowPinForm(true);
        setDropMode(false);
        setPinFormError(null);
        onNotify(`Coordinates captured: ${formatCoordPair(latLng.lat, latLng.lng)}`);
      } else {
        setSelectedPinId(null);
      }
    },
    [dropMode, onNotify]
  );

  const handlePinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedTitle = pinTitle.trim();
    const lat = Number(pinLat);
    const lng = Number(pinLng);

    if (!trimmedTitle) {
      setPinFormError('Enter a clear pin title.');
      return;
    }
    if (!isValidLatLng(lat, lng)) {
      setPinFormError('Enter valid latitude (-90 to 90) and longitude (-180 to 180).');
      return;
    }

    const targetCaseId = caseFilter === 'all' ? activeCaseId : caseFilter;
    onAddPin({
      caseId: targetCaseId,
      title: trimmedTitle,
      category: pinCategory,
      lat,
      lng,
      notes: pinNotes.trim() || 'Logged from satellite collection workspace.',
      confidence: pinConfidence,
    });
    setPinTitle('');
    setPinNotes('');
    setPinFormError(null);
    setShowPinForm(false);
    focusCoords(lat, lng, 13);
    onNotify(`Saved collection pin "${trimmedTitle}".`);
  };

  const handleCreateOverlay = (e: React.FormEvent) => {
    e.preventDefault();
    const title = overlayTitle.trim() || (overlayType === 'circle' ? 'Collection AOI' : 'Corridor Line');
    const targetCaseId = caseFilter === 'all' ? activeCaseId : caseFilter;

    if (overlayType === 'circle') {
      const r = Math.max(250, Number(overlayRadius) || 2500);
      onAddOverlay({
        caseId: targetCaseId,
        title,
        type: 'circle',
        points: [{ lat: cameraCenter.lat, lng: cameraCenter.lng }],
        radiusMeters: r,
        notes: `${(r / 1000).toFixed(1)} km AOI centered on map crosshair.`,
        color: '#0F4C5C',
      });
    } else {
      const casePins = visiblePins.slice(0, 3);
      const pts =
        casePins.length >= 2
          ? casePins.map((p) => ({ lat: p.lat, lng: p.lng }))
          : [
              { lat: cameraCenter.lat, lng: cameraCenter.lng },
              { lat: cameraCenter.lat + 0.015, lng: cameraCenter.lng + 0.025 },
            ];
      onAddOverlay({
        caseId: targetCaseId,
        title,
        type: 'corridor',
        points: pts,
        notes: `Linked ${pts.length} waypoints.`,
        color: '#D97706',
      });
    }
    setOverlayTitle('');
    setShowOverlayForm(false);
    onNotify(`Added overlay "${title}".`);
  };

  const mapUnavailable =
    !apiKeyAvailable ||
    loadingStatus === APILoadingStatus.FAILED ||
    loadingStatus === APILoadingStatus.AUTH_FAILURE ||
    Boolean(quotaExceeded) ||
    gmpQuotaHit;
  const showTacticalRadar = mapUnavailable || radarModeOverride;

  return (
    <div className="h-[calc(100dvh-4rem-env(safe-area-inset-top))] flex flex-col lg:flex-row overflow-hidden relative">
      {/* Left Collection Panel */}
      <div className={`w-full lg:w-[340px] xl:w-[360px] shrink-0 bg-white border-b lg:border-b-0 lg:border-r border-[#E2E6EA] flex flex-col max-h-[42vh] lg:max-h-full overflow-hidden transition-all duration-200 ${panelCollapsed ? 'hidden lg:hidden' : ''}`}>
        <div className="p-4 border-b border-[#E2E6EA] space-y-3 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider font-mono">
              GEOINT Target Collection
            </span>
            <button
              type="button"
              onClick={() => {
                setPanelCollapsed(true);
                onNotify('Broad map layout active. Click "Show Panel" to restore.');
              }}
              title="Collapse panel to broaden map"
              aria-label="Collapse panel to broaden map"
              className="p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          </div>
          {apiKeyAvailable && !mapUnavailable ? (
            <PlacesSearchBar
              onSelectLocation={(lat, lng, name) => {
                focusCoords(lat, lng, 13);
                setPinLat(lat.toFixed(5));
                setPinLng(lng.toFixed(5));
                setPinTitle(name);
                onNotify(`Centered map on ${name}.`);
              }}
            />
          ) : (
            <div className="text-xs text-slate-500 bg-slate-50 border border-[#E2E6EA] rounded-lg px-3 py-2">
              Use manual coordinates below to manage your map collection.
            </div>
          )}

          <div className="flex items-center gap-2">
            <select
              aria-label="Filter collection by case"
              value={caseFilter}
              onChange={(e) => {
                setCaseFilter(e.target.value);
                if (e.target.value !== 'all') onSelectCase(e.target.value);
              }}
              className="flex-1 min-w-0 text-xs bg-white border border-[#E2E6EA] rounded-lg px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
            >
              <option value="all">All cases ({pins.length} pins)</option>
              {cases.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} · {c.title}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => {
                setShowPinForm((v) => !v);
                setShowOverlayForm(false);
                setPinLat(cameraCenter.lat.toFixed(5));
                setPinLng(cameraCenter.lng.toFixed(5));
              }}
              className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-xs font-medium whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              Add Pin
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <select
              aria-label="Filter map layer category"
              value={layerFilter}
              onChange={(e) => setLayerFilter(e.target.value)}
              className="text-xs bg-white border border-[#E2E6EA] rounded-lg px-2 py-1.5"
            >
              <option value="all">All layers</option>
              {CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>

            <select
              aria-label="Jump to country dossier"
              defaultValue=""
              onChange={(e) => {
                const c = countries.find((x) => x.id === e.target.value);
                if (c) {
                  focusCoords(c.lat, c.lng, 9);
                  onNotify(`Centered Atlas on ${c.name}.`);
                }
                e.target.value = '';
              }}
              className="text-xs bg-white border border-[#E2E6EA] rounded-lg px-2 py-1.5"
            >
              <option value="">Jump to country...</option>
              {countries.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-3 gap-1.5 text-[10px] pb-1">
            <button
              type="button"
              onClick={() => setLayerFilter(layerFilter === 'Maritime' ? 'all' : 'Maritime')}
              className={`px-1.5 py-1 rounded border text-center transition-colors ${
                layerFilter === 'Maritime'
                  ? 'border-[#0F4C5C] bg-[#0F4C5C]/10 text-[#0F4C5C] font-semibold'
                  : 'border-[#DFE4EA] bg-[#F8FAFC] text-slate-600 hover:bg-slate-100'
              }`}
            >
              Maritime {maritimeSummary.maritimeCount}
            </button>
            <button
              type="button"
              onClick={() => setLayerFilter(layerFilter === 'Infrastructure' ? 'all' : 'Infrastructure')}
              className={`px-1.5 py-1 rounded border text-center transition-colors ${
                layerFilter === 'Infrastructure'
                  ? 'border-[#B45309] bg-amber-50 text-amber-800 font-semibold'
                  : 'border-[#DFE4EA] bg-[#F8FAFC] text-slate-600 hover:bg-slate-100'
              }`}
            >
              Infra {maritimeSummary.infrastructureCount}
            </button>
            <button
              type="button"
              onClick={() => setLayerFilter(layerFilter === 'Energy' ? 'all' : 'Energy')}
              className={`px-1.5 py-1 rounded border text-center transition-colors ${
                layerFilter === 'Energy'
                  ? 'border-[#CA8A04] bg-yellow-50 text-yellow-800 font-semibold'
                  : 'border-[#DFE4EA] bg-[#F8FAFC] text-slate-600 hover:bg-slate-100'
              }`}
            >
              Energy {maritimeSummary.energyCount}
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            <button
              type="button"
              onClick={handleExportGeoJson}
              title="Export GeoJSON for QGIS / OpenStreetMap"
              className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-md border border-[#DFE4EA] bg-[#F8FAFC] hover:bg-slate-100 text-[11px] font-medium text-slate-700 whitespace-nowrap"
            >
              <Download className="h-3 w-3 shrink-0" />
              GeoJSON
            </button>
            <button
              type="button"
              onClick={handleExportKml}
              title="Export KML 2.2 for Google Earth Web and Pro"
              className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-md border border-[#0F4C5C]/25 bg-[#0F4C5C]/[0.06] hover:bg-[#0F4C5C]/[0.12] text-[11px] font-medium text-[#0F4C5C] whitespace-nowrap"
            >
              <Globe2 className="h-3 w-3 shrink-0" />
              KML Earth
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title="Import GeoJSON pins"
              className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-md border border-[#DFE4EA] bg-[#F8FAFC] hover:bg-slate-100 text-[11px] font-medium text-slate-700 whitespace-nowrap"
            >
              <Upload className="h-3 w-3 shrink-0" />
              Import
            </button>
            {onOpenComms && (
              <button
                type="button"
                onClick={() => {
                  const activeCase = cases.find((c) => c.id === activeCaseId);
                  onOpenComms({
                    roomLabel: activeCase ? `${activeCase.code}-geoint` : 'geoint-field-brief',
                    initialTab: 'call',
                    initialText: `GEOINT field briefing for ${activeCase?.title ?? 'active area of operations'}. Tracked maritime/infra/energy sites: ${maritimeSummary.totalTrackedSites}.`,
                  });
                }}
                title="Open live field call for active AOI"
                className="inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded-md border border-[#0F4C5C]/25 bg-[#0B1220] hover:bg-slate-800 text-[11px] font-medium text-white whitespace-nowrap"
              >
                <PhoneCall className="h-3 w-3 shrink-0 text-[#6FD0DF]" />
                Call
              </button>
            )}
            <input
              ref={fileInputRef}
              type="file"
              accept=".geojson,.json,application/geo+json,application/json"
              onChange={handleImportGeoJson}
              className="hidden"
              aria-label="Import GeoJSON file"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto desk-scroll divide-y divide-[#E2E6EA]">
          {showPinForm && (
            <form onSubmit={handlePinSubmit} className="p-4 bg-[#F8F9FA] space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-900">New Collection Pin</h3>
                <button
                  type="button"
                  onClick={() => setShowPinForm(false)}
                  aria-label="Close pin form"
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <AiAutofillBar
                kind="geoint_pin"
                placeholder="Facility or landmark (e.g. Port Said East Terminal)..."
                seedPrompt={pinTitle}
                onFill={(f) => {
                  if (typeof f.title === 'string') setPinTitle(f.title);
                  if (typeof f.category === 'string' && CATEGORIES.includes(f.category as MapPinCategory)) {
                    setPinCategory(f.category as MapPinCategory);
                  }
                  if (
                    f.confidence === 'Verified' ||
                    f.confidence === 'Probable' ||
                    f.confidence === 'Unverified'
                  ) {
                    setPinConfidence(f.confidence);
                  }
                  if (typeof f.lat === 'number' && Number.isFinite(f.lat)) setPinLat(String(f.lat));
                  if (typeof f.lng === 'number' && Number.isFinite(f.lng)) setPinLng(String(f.lng));
                  if (typeof f.notes === 'string') setPinNotes(f.notes);
                }}
              />
              {pinFormError && (
                <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded px-2.5 py-1.5">
                  {pinFormError}
                </p>
              )}
              <input
                type="text"
                value={pinTitle}
                onChange={(e) => setPinTitle(e.target.value)}
                placeholder="Site or landmark name"
                aria-label="Pin title"
                className="w-full text-xs bg-white border border-[#E2E6EA] rounded-md px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  aria-label="Pin category"
                  value={pinCategory}
                  onChange={(e) => setPinCategory(e.target.value as MapPinCategory)}
                  className="text-xs bg-white border border-[#E2E6EA] rounded-md px-2 py-2"
                >
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Pin confidence"
                  value={pinConfidence}
                  onChange={(e) =>
                    setPinConfidence(e.target.value as 'Verified' | 'Probable' | 'Unverified')
                  }
                  className="text-xs bg-white border border-[#E2E6EA] rounded-md px-2 py-2"
                >
                  <option value="Verified">Verified</option>
                  <option value="Probable">Probable</option>
                  <option value="Unverified">Unverified</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={pinLat}
                  onChange={(e) => setPinLat(e.target.value)}
                  placeholder="Latitude"
                  aria-label="Latitude"
                  className="text-xs font-mono bg-white border border-[#E2E6EA] rounded-md px-2.5 py-1.5"
                />
                <input
                  type="text"
                  value={pinLng}
                  onChange={(e) => setPinLng(e.target.value)}
                  placeholder="Longitude"
                  aria-label="Longitude"
                  className="text-xs font-mono bg-white border border-[#E2E6EA] rounded-md px-2.5 py-1.5"
                />
              </div>
              <textarea
                rows={2}
                value={pinNotes}
                onChange={(e) => setPinNotes(e.target.value)}
                placeholder="Observation notes, imagery cue, or access details..."
                aria-label="Pin notes"
                className="w-full text-xs bg-white border border-[#E2E6EA] rounded-md px-2.5 py-1.5 resize-none"
              />
              <button
                type="submit"
                className="w-full py-2 rounded-md bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-xs font-medium"
              >
                Save Pin to Collection
              </button>
            </form>
          )}

          {showOverlayForm && (
            <form onSubmit={handleCreateOverlay} className="p-4 bg-[#F8F9FA] space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-semibold text-slate-900">New AOI / Corridor</h3>
                <button
                  type="button"
                  onClick={() => setShowOverlayForm(false)}
                  aria-label="Close overlay form"
                  className="text-slate-400 hover:text-slate-700"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <input
                type="text"
                value={overlayTitle}
                onChange={(e) => setOverlayTitle(e.target.value)}
                placeholder="Overlay label (e.g. Harbor Perimeter)"
                aria-label="Overlay label"
                className="w-full text-xs bg-white border border-[#E2E6EA] rounded-md px-2.5 py-2"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  aria-label="Overlay type"
                  value={overlayType}
                  onChange={(e) => setOverlayType(e.target.value as 'circle' | 'corridor')}
                  className="text-xs bg-white border border-[#E2E6EA] rounded-md px-2 py-2"
                >
                  <option value="circle">Radius AOI</option>
                  <option value="corridor">Pin Corridor</option>
                </select>
                {overlayType === 'circle' && (
                  <input
                    type="number"
                    min={250}
                    max={100000}
                    step={250}
                    value={overlayRadius}
                    onChange={(e) => setOverlayRadius(e.target.value)}
                    aria-label="Radius in meters"
                    placeholder="Meters"
                    className="text-xs font-mono bg-white border border-[#E2E6EA] rounded-md px-2.5 py-1.5"
                  />
                )}
              </div>
              <button
                type="submit"
                className="w-full py-2 rounded-md bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium"
              >
                Add Overlay
              </button>
            </form>
          )}

          {/* Saved Pins */}
          <div className="px-4 py-2.5 bg-[#F8F9FA] text-xs font-medium text-slate-500 flex items-center justify-between">
            <span>Saved Sites ({visiblePins.length})</span>
            <button
              type="button"
              onClick={() => {
                setShowOverlayForm((v) => !v);
                setShowPinForm(false);
              }}
              className="text-[#0F4C5C] hover:underline font-medium"
            >
              + AOI Overlay
            </button>
          </div>

          {visiblePins.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              No map pins match this case filter. Add a pin or drop one on the satellite map.
            </div>
          ) : (
            visiblePins.map((pin) => {
              const isSelected = pin.id === selectedPinId;
              return (
                <div
                  key={pin.id}
                  className={`p-3.5 transition-colors ${
                    isSelected ? 'bg-[#0F4C5C]/5' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedPinId(pin.id);
                        focusCoords(pin.lat, pin.lng, 14);
                      }}
                      className="text-left min-w-0 flex-1"
                    >
                      <p className="text-sm font-medium text-slate-900 truncate">{pin.title}</p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {pin.category} · {pin.confidence}
                      </p>
                      <p className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums">
                        {formatCoordPair(pin.lat, pin.lng)} · {toGridLocator(pin.lat, pin.lng)}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onDeletePin(pin.id);
                        if (selectedPinId === pin.id) setSelectedPinId(null);
                      }}
                      aria-label={`Delete pin ${pin.title}`}
                      className="p-1 text-slate-400 hover:text-red-600 rounded"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}

          {/* Overlays list */}
          {visibleOverlays.length > 0 && (
            <>
              <div className="px-4 py-2.5 bg-[#F8F9FA] text-xs font-medium text-slate-500">
                Active Overlays ({visibleOverlays.length})
              </div>
              {visibleOverlays.map((ov) => (
                <div key={ov.id} className="px-4 py-3 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (ov.points[0]) focusCoords(ov.points[0].lat, ov.points[0].lng, 12);
                    }}
                    className="text-left min-w-0 flex-1"
                  >
                    <p className="text-xs font-medium text-slate-900 flex items-center gap-1.5">
                      {ov.type === 'circle' ? (
                        <CircleIcon className="h-3.5 w-3.5 text-[#0F4C5C] shrink-0" />
                      ) : (
                        <Route className="h-3.5 w-3.5 text-amber-600 shrink-0" />
                      )}
                      <span className="truncate">{ov.title}</span>
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-500 truncate">{ov.notes}</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteOverlay(ov.id)}
                    aria-label={`Delete overlay ${ov.title}`}
                    className="p-1 text-slate-400 hover:text-red-600 rounded"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </>
          )}
        </div>
      </div>

      {/* Main Satellite Map Canvas (Drop target for Ontology Entities) */}
      <div
        data-testid="map-drop-canvas"
        onDragOver={(e) => {
          const hasOntology =
            activeDragPayloadRef.current !== null ||
            e.dataTransfer.types.includes('application/x-meridian-ontology') ||
            e.dataTransfer.types.includes('text/plain');
          if (!hasOntology) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = 'copy';
          if (!isMapDragOver) setIsMapDragOver(true);
        }}
        onDragLeave={(e) => {
          if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
          if (isMapDragOver) setIsMapDragOver(false);
        }}
        onDrop={(e) => {
          setIsMapDragOver(false);
          const raw =
            e.dataTransfer.getData('application/x-meridian-ontology') ||
            e.dataTransfer.getData('text/plain');
          let payload = activeDragPayloadRef.current;
          if (raw) {
            try {
              payload = JSON.parse(raw) as OntologyDragPayload;
            } catch {
              // fallback to ref if non-JSON
            }
          }
          if (!payload || !payload.label) return;
          e.preventDefault();
          const rect = e.currentTarget.getBoundingClientRect();
          const offsetX = e.clientX - rect.left;
          const offsetY = e.clientY - rect.top;
          const coords = gotham3dMode
            ? cameraCenter
            : screenPointToLatLng(
                offsetX,
                offsetY,
                rect.width,
                rect.height,
                cameraCenter,
                cameraZoom
              );
          activeDragPayloadRef.current = null;
          handlePlaceOntologyPayload(payload, coords);
        }}
        className={`flex-1 relative min-h-[380px] bg-slate-900 overflow-hidden ${
          isMapDragOver ? 'ring-2 ring-inset ring-teal-400' : ''
        }`}
      >
        {/* Top Control Bar with Clean Dropdowns & Full Map View Toggle */}
        <div className={`${gotham3dMode ? 'hidden' : 'flex'} absolute top-2 left-2 right-2 z-20 flex-wrap items-center justify-between gap-1 pointer-events-none`} ref={dropdownRef}>
          {/* Left Group: Compact Responsive Control Bar */}
          <div className="pointer-events-auto flex flex-wrap items-center gap-1 max-w-full">
            <button
              type="button"
              onClick={() => {
                setPanelCollapsed((v) => !v);
                onNotify(!panelCollapsed ? 'Broad full-width map active.' : 'Side collection panel restored.');
              }}
              title={panelCollapsed ? 'Show collection sidebar' : 'Expand full-width map'}
              aria-label={panelCollapsed ? 'Show collection sidebar' : 'Expand full-width map'}
              className="inline-flex items-center gap-1 px-1.5 sm:px-2 py-1 rounded-md bg-[#0B1220]/95 hover:bg-[#162238] text-white border border-[#1E293B] text-[10px] leading-none font-semibold shadow-sm transition-all whitespace-nowrap"
            >
              {panelCollapsed ? (
                <>
                  <PanelLeftOpen className="h-3 w-3 text-teal-300 shrink-0" />
                  <span>Panel</span>
                </>
              ) : (
                <>
                  <Maximize2 className="h-3 w-3 text-teal-300 shrink-0" />
                  <span className="hidden sm:inline">Expand</span>
                </>
              )}
            </button>

            {/* Quick Map Mode Badge */}
            <div className="hidden xl:inline-flex items-center gap-1 px-1.5 py-1 rounded-md bg-[#0B1220]/80 backdrop-blur-sm border border-[#1E293B] text-slate-300 text-[10px] leading-none font-mono">
              <span className="text-teal-400 capitalize">{mapType}</span>
              <span className="text-slate-500">·</span>
              <span>{cameraTilt >= 15 ? `3D ${cameraTilt}°` : '2D'}</span>
              {cameraHeading !== 0 && (
                <>
                  <span className="text-slate-500">·</span>
                  <span>{cameraHeading}°</span>
                </>
              )}
            </div>

            {/* Direct One-Click 3D / 2D Toggle */}
            <button
              type="button"
              onClick={handleToggleTilt}
              title="Toggle tilted 3D perspective (automatically clears flat 2D overlays)"
              aria-label="Toggle 3D perspective"
              className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[10px] leading-none font-semibold border shadow-sm transition-colors whitespace-nowrap ${
                cameraTilt >= 15
                  ? 'bg-teal-600 text-white border-teal-500 hover:bg-teal-500'
                  : 'bg-[#0B1220]/90 text-slate-200 border-slate-700 hover:bg-[#162238]'
              }`}
            >
              <Globe2 className="h-3 w-3 text-teal-300 shrink-0" />
              <span>{cameraTilt >= 15 ? `3D ${cameraTilt}°` : '3D'}</span>
            </button>

            {/* Free $0 Palantir Gotham-Style 3D Interactive Operating Picture Toggle */}
            <button
              type="button"
              onClick={() => {
                const next = !gotham3dMode;
                setGotham3dMode(next);
                onNotify(
                  next
                    ? 'Launched Gaia 3D Operating Picture ($0 Free WebGL) with 3D DEM terrain & HD telemetry.'
                    : 'Returned to 2D GEOINT map.'
                );
              }}
              title="Toggle Gaia 3D interactive operating picture ($0 Free WebGL — 3D DEM terrain, HD telemetry, rail, air & quakes)"
              aria-label="Toggle Gotham 3D globe"
              className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[10px] leading-none font-semibold border shadow-sm transition-colors whitespace-nowrap ${
                gotham3dMode
                  ? 'bg-cyan-700 text-white border-cyan-300'
                  : 'bg-[#0B1220]/90 text-cyan-300 border-cyan-500/50 hover:bg-cyan-950/70'
              }`}
            >
              <Globe2 className="h-3 w-3 shrink-0" />
              <span>Gaia 3D</span>
            </button>

            {/* One-Click Show/Hide All Live Targets */}
            <button
              type="button"
              onClick={() => {
                if (anyLiveVisible) {
                  setAssetVisibility({ FLT: false, MIL: false, SEA: false, SUB: false, SAT: false, TRN: false, REF: false });
                  setRouteMode('off');
                  onNotify('Hid all live flights, satellites, trains, vessels, submarines, and routes.');
                } else {
                  setAssetVisibility(DEFAULT_ASSET_VISIBILITY);
                  setRouteMode('selected');
                  onNotify('Restored all live flights, satellites, trains, vessels, and submarines.');
                }
              }}
              title="Toggle all live targets & routes on/off to decongest map"
              aria-label="Toggle all live targets visibility"
              className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[10px] leading-none font-medium border shadow-sm transition-colors whitespace-nowrap ${
                anyLiveVisible
                  ? 'bg-[#0B1220]/90 text-slate-200 border-slate-700 hover:bg-[#162238]'
                  : 'bg-amber-600 text-white border-amber-500 hover:bg-amber-500'
              }`}
            >
              {anyLiveVisible ? <Eye className="h-3 w-3 text-teal-400 shrink-0" /> : <EyeOff className="h-3 w-3 shrink-0" />}
              <span className="hidden sm:inline">{anyLiveVisible ? `${filteredRealtimeAssets.length}` : 'Off'}</span>
            </button>

            {/* Separate Domain Toggle Buttons: Civil, Mil, Sats, Trains, Ships, Subs */}
            <div
              className="flex flex-wrap items-center gap-1 max-w-full"
              role="group"
              aria-label="Toggle live target domains"
            >
              {/* Civil Flights */}
              <button
                type="button"
                aria-pressed={assetVisibility.FLT}
                aria-label="Toggle live civil flights"
                onClick={() => {
                  const next = !assetVisibility.FLT;
                  setAssetVisibility((prev) => ({ ...prev, FLT: next }));
                  onNotify(next ? 'Showing live civil flights.' : 'Civil flights hidden.');
                }}
                title="Toggle live civil flights"
                className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[10px] leading-none font-semibold border shadow-sm transition-colors whitespace-nowrap ${
                  assetVisibility.FLT
                    ? 'bg-amber-600/95 text-white border-amber-400/70 hover:bg-amber-500'
                    : 'bg-[#0B1220]/85 text-slate-400 border-slate-700 hover:text-white hover:bg-[#162238]'
                }`}
              >
                <Plane className="h-3 w-3 shrink-0" />
                <span>Civil</span>
              </button>

              {/* Military / State Aircraft */}
              <button
                type="button"
                aria-pressed={assetVisibility.MIL}
                aria-label="Toggle live military and state aircraft"
                onClick={() => {
                  const next = !assetVisibility.MIL;
                  setAssetVisibility((prev) => ({ ...prev, MIL: next }));
                  onNotify(
                    next
                      ? 'Showing live military, state, tanker, ISR & LADD aircraft (open-source ADS-B).'
                      : 'Military & state aircraft hidden.'
                  );
                }}
                title="Toggle live military, state, ISR, tanker & sensitive ADS-B flights"
                className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[10px] leading-none font-semibold border shadow-sm transition-colors whitespace-nowrap ${
                  assetVisibility.MIL
                    ? 'bg-red-600/95 text-white border-red-400/70 hover:bg-red-500'
                    : 'bg-[#0B1220]/85 text-slate-400 border-slate-700 hover:text-white hover:bg-[#162238]'
                }`}
              >
                <ShieldAlert className="h-3 w-3 shrink-0" />
                <span>Mil</span>
              </button>

              {/* Satellites */}
              <button
                type="button"
                aria-pressed={assetVisibility.SAT}
                aria-label="Toggle live satellites"
                onClick={() => {
                  const next = !assetVisibility.SAT;
                  setAssetVisibility((prev) => ({ ...prev, SAT: next }));
                  onNotify(next ? 'Showing live orbital satellites.' : 'Satellites hidden.');
                }}
                title="Toggle live satellites"
                className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[10px] leading-none font-semibold border shadow-sm transition-colors whitespace-nowrap ${
                  assetVisibility.SAT
                    ? 'bg-violet-600/95 text-white border-violet-400/70 hover:bg-violet-500'
                    : 'bg-[#0B1220]/85 text-slate-400 border-slate-700 hover:text-white hover:bg-[#162238]'
                }`}
              >
                <Satellite className="h-3 w-3 shrink-0" />
                <span>Sats</span>
              </button>

              {/* Trains */}
              <button
                type="button"
                aria-pressed={assetVisibility.TRN}
                aria-label="Toggle trains"
                onClick={() => {
                  const next = !assetVisibility.TRN;
                  setAssetVisibility((prev) => ({ ...prev, TRN: next }));
                  onNotify(next ? 'Showing live & corridor trains.' : 'Trains hidden.');
                }}
                title="Toggle trains"
                className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[10px] leading-none font-semibold border shadow-sm transition-colors whitespace-nowrap ${
                  assetVisibility.TRN
                    ? 'bg-emerald-600/95 text-white border-emerald-400/70 hover:bg-emerald-500'
                    : 'bg-[#0B1220]/85 text-slate-400 border-slate-700 hover:text-white hover:bg-[#162238]'
                }`}
              >
                <TrainFront className="h-3 w-3 shrink-0" />
                <span>Trains</span>
              </button>

              {/* Vessels */}
              <button
                type="button"
                aria-pressed={assetVisibility.SEA}
                aria-label="Toggle live vessels"
                onClick={() => {
                  const next = !assetVisibility.SEA;
                  setAssetVisibility((prev) => ({ ...prev, SEA: next }));
                  onNotify(next ? 'Showing live AIS vessels.' : 'Vessels hidden.');
                }}
                title="Toggle live vessels"
                className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[10px] leading-none font-semibold border shadow-sm transition-colors whitespace-nowrap ${
                  assetVisibility.SEA
                    ? 'bg-sky-600/95 text-white border-sky-400/70 hover:bg-sky-500'
                    : 'bg-[#0B1220]/85 text-slate-400 border-slate-700 hover:text-white hover:bg-[#162238]'
                }`}
              >
                <Ship className="h-3 w-3 shrink-0" />
                <span>Ships</span>
              </button>

              {/* Submarines */}
              <button
                type="button"
                aria-pressed={assetVisibility.SUB}
                aria-label="Toggle submarine reference corridors"
                onClick={() => {
                  const next = !assetVisibility.SUB;
                  setAssetVisibility((prev) => ({ ...prev, SUB: next }));
                  onNotify(next ? 'Showing submarine reference corridors.' : 'Submarines hidden.');
                }}
                title="Toggle submarine reference corridors"
                className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[10px] leading-none font-semibold border shadow-sm transition-colors whitespace-nowrap ${
                  assetVisibility.SUB
                    ? 'bg-teal-600/95 text-white border-teal-400/70 hover:bg-teal-500'
                    : 'bg-[#0B1220]/85 text-slate-400 border-slate-700 hover:text-white hover:bg-[#162238]'
                }`}
              >
                <Waves className="h-3 w-3 shrink-0" />
                <span>Subs</span>
              </button>
            </div>

            {/* One-Click Railway Lines Overlay Toggle */}
            <button
              type="button"
              onClick={() => {
                toggleRailLines();
                onNotify(
                  showRailLines
                    ? 'Hidden OpenRailwayMap tracks and global rail corridors.'
                    : 'Showing detailed railway lines and domestic/international corridors.'
                );
              }}
              title="Toggle detailed railway lines (OpenRailwayMap + global corridors)"
              aria-label="Toggle railway lines"
              className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[10px] leading-none font-semibold border shadow-sm transition-colors whitespace-nowrap ${
                showRailLines
                  ? 'bg-emerald-950/90 text-emerald-200 border-emerald-400/60 hover:bg-emerald-900'
                  : 'bg-[#0B1220]/90 text-slate-300 border-slate-700 hover:bg-[#162238]'
              }`}
            >
              <Route className="h-3 w-3 shrink-0" />
              <span>Rail</span>
            </button>

            {/* Compact World Rail Station Boards Button */}
            <button
              type="button"
              onClick={() => {
                setAirlineExplorerOpen(false);
                setRailExplorerOpen((v) => !v);
              }}
              title="All 10 rail types & live worldwide departure/arrival station boards"
              aria-label="Open World Rail Station Boards"
              className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[10px] leading-none font-semibold border shadow-sm transition-colors whitespace-nowrap ${
                railExplorerOpen
                  ? 'bg-emerald-900 text-emerald-100 border-emerald-400'
                  : 'bg-[#0B1220]/90 text-emerald-300 border-emerald-500/40 hover:bg-emerald-950/70'
              }`}
            >
              <TrainFront className="h-3 w-3 shrink-0" />
              <span>Rail Boards</span>
            </button>

            {/* Compact World Airline & Airport Boards Button */}
            <button
              type="button"
              onClick={() => {
                setRailExplorerOpen(false);
                setAirlineExplorerOpen((v) => !v);
              }}
              title="All 10 airline types & live ADS-B airport departure/arrival boards + METAR"
              aria-label="Open World Airline & Airport Boards"
              className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[10px] leading-none font-semibold border shadow-sm transition-colors whitespace-nowrap ${
                airlineExplorerOpen
                  ? 'bg-sky-900 text-sky-100 border-sky-400'
                  : 'bg-[#0B1220]/90 text-sky-300 border-sky-500/40 hover:bg-sky-950/70'
              }`}
            >
              <Plane className="h-3 w-3 shrink-0" />
              <span>Air Boards</span>
            </button>

            {/* Local / Domestic vs International Flights & Trains Toggle */}
            <div
              className="inline-flex items-center rounded-md bg-[#0B1220]/90 border border-slate-700 p-[2px] shadow-sm shrink-0"
              role="group"
              aria-label="Filter domestic or international flights and trains"
            >
              {(
                [
                  { id: 'ALL', label: 'All' },
                  { id: 'DOMESTIC', label: 'Local' },
                  { id: 'INTERNATIONAL', label: 'Intl' },
                ] as const
              ).map((opt) => {
                const active = scopeFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      setScopeFilter(opt.id);
                      onNotify(
                        opt.id === 'ALL'
                          ? 'Showing both local/domestic and international flights & trains.'
                          : opt.id === 'DOMESTIC'
                            ? 'Filtered to local/domestic flights and trains.'
                            : 'Filtered to international flights and trains.'
                      );
                    }}
                    className={`px-1.5 py-0.5 rounded text-[9.5px] leading-none font-mono font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? opt.id === 'DOMESTIC'
                          ? 'bg-emerald-600 text-white'
                          : opt.id === 'INTERNATIONAL'
                            ? 'bg-pink-600 text-white'
                            : 'bg-teal-600 text-white'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            {realtimeAssets.length > 0 && filteredRealtimeAssets.length === 0 && (
              <button
                type="button"
                onClick={() => {
                  setAssetVisibility(DEFAULT_ASSET_VISIBILITY);
                  setAssetDomainFilter('ALL');
                  setScopeFilter('ALL');
                  setTelemetryFilters({ query: '', country: '', departure: '', landing: '' });
                  onNotify(`Restored all ${realtimeAssets.length} live targets.`);
                }}
                className="inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[10px] leading-none font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 shadow-sm whitespace-nowrap"
              >
                <span>0/{realtimeAssets.length} · Reset</span>
              </button>
            )}

            {!mapUnavailable && (
              <button
                type="button"
                onClick={() => setRadarModeOverride((v) => !v)}
                title="Switch between Google Map and Tactical Radar view"
                aria-label="Switch map and radar view"
                className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[10px] leading-none font-medium border shadow-sm transition-colors whitespace-nowrap ${
                  radarModeOverride
                    ? 'bg-cyan-600 text-white border-cyan-400'
                    : 'bg-[#0B1220]/90 text-slate-200 border-slate-700 hover:bg-[#162238]'
                }`}
              >
                <Radar className="h-3 w-3 text-cyan-300 shrink-0" />
                <span className="hidden lg:inline">{radarModeOverride ? 'Map' : 'Radar'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                const next: LiveRouteDisplayMode =
                  routeMode === 'off' ? 'selected' : routeMode === 'selected' ? 'all' : 'off';
                setRouteMode(next);
                onNotify(
                  next === 'off'
                    ? 'All live route lines hidden.'
                    : next === 'selected'
                      ? 'Showing route line for selected target only.'
                      : 'Showing all live routes & orbital arcs.'
                );
              }}
              title="Cycle route lines: Hidden → Selected Only → All Routes"
              aria-label="Cycle route line visibility"
              className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[10px] leading-none font-medium border shadow-sm transition-colors whitespace-nowrap ${
                routeMode === 'all'
                  ? 'bg-teal-700 text-white border-teal-500'
                  : routeMode === 'selected'
                    ? 'bg-[#0B1220]/90 text-amber-300 border-slate-700 hover:bg-[#162238]'
                    : 'bg-white/95 text-slate-600 border-[#DFE4EA] hover:bg-white'
              }`}
            >
              <Route className="h-3 w-3 shrink-0" />
              <span className="hidden md:inline">
                {routeMode === 'off' ? 'Routes Off' : routeMode === 'selected' ? 'Sel' : 'All'}
              </span>
            </button>
          </div>

          {/* Right Group: Compact Dropdowns + HUD quick button */}
          <div className="pointer-events-auto flex flex-wrap items-center gap-1">
            {/* 1. Imagery & Feeds Dropdown */}
            <div className="relative">
              <button
                type="button"
                title="Imagery & Feeds"
                aria-label="Imagery and feeds menu"
                onClick={() => setActiveDropdown(activeDropdown === 'imagery' ? 'none' : 'imagery')}
                className={`inline-flex items-center gap-1 px-1.5 sm:px-2 py-1 rounded-md text-[10px] leading-none font-medium border shadow-sm transition-colors whitespace-nowrap ${
                  activeDropdown === 'imagery' || satelliteFeed !== 'none'
                    ? 'bg-[#0F4C5C] text-white border-[#0F4C5C]'
                    : 'bg-white/95 text-slate-800 border-[#DFE4EA] hover:bg-white'
                }`}
              >
                <Satellite className="h-3 w-3 text-teal-400 shrink-0" />
                <span>Imagery</span>
                <ChevronDown className="h-2.5 w-2.5 opacity-70 shrink-0" />
              </button>

              {activeDropdown === 'imagery' && (
                <>
                  <div
                    className="fixed inset-0 z-40 bg-slate-950/30 backdrop-blur-[1px]"
                    onClick={() => setActiveDropdown('none')}
                  />
                  <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[min(420px,94vw)] max-h-[84dvh] overflow-y-auto desk-scroll bg-white rounded-2xl shadow-2xl border border-[#DFE4EA] p-4 text-xs z-50 space-y-3">
                    <div className="flex items-center justify-between border-b border-[#E2E6EA] pb-2">
                      <div className="flex items-center gap-1.5">
                        <Satellite className="h-4 w-4 text-[#0F4C5C]" />
                        <span className="font-semibold text-slate-900 text-xs">
                          Imagery &amp; Live Feeds ({SATELLITE_FEED_CATALOG.length})
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveDropdown('none')}
                        aria-label="Close imagery menu"
                        className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                    <div>
                      <p className="font-semibold text-slate-900 text-[11px] uppercase tracking-wider mb-1.5">
                        Base Map Mode
                      </p>
                      <div className="grid grid-cols-4 gap-1.5">
                        {(['hybrid', 'satellite', 'terrain', 'roadmap'] as MapTypeId[]).map((mode) => (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => {
                              setMapType(mode);
                              setActiveDropdown('none');
                            }}
                            className={`py-1.5 rounded-lg text-center font-medium capitalize text-[11px] transition-colors ${
                              mapType === mode
                                ? 'bg-[#0F4C5C] text-white'
                                : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                            }`}
                          >
                            {mode}
                          </button>
                        ))}
                      </div>
                    </div>

                    {satelliteFeed !== 'none' && (
                      <div className="rounded-lg border border-teal-200 bg-teal-50/70 p-2.5 space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-semibold text-[#0F4C5C]">
                            Overlay Opacity · {getSatelliteFeedMeta(satelliteFeed).shortLabel}
                          </span>
                          <span className="font-mono font-semibold text-slate-700">
                            {Math.round(satelliteOpacity * 100)}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0.2}
                          max={1}
                          step={0.05}
                          value={satelliteOpacity}
                          onChange={(e) => setSatelliteOpacity(Number(e.target.value))}
                          aria-label="Satellite imagery overlay opacity"
                          className="w-full accent-[#0F4C5C] h-1.5"
                        />
                      </div>
                    )}

                    <div className="border-t border-[#E2E6EA] pt-2.5 space-y-3">
                      {(
                        [
                          { key: 'base', heading: 'Default Basemap' },
                          { key: 'esri', heading: 'Esri / ArcGIS High-Res & Tactical' },
                          { key: 'orbital', heading: 'ESA Sentinel-2 & NASA Earthdata' },
                          { key: 'live', heading: 'Thermal, Clouds & Live Radar' },
                        ] as const
                      ).map((group) => {
                        const groupFeeds = SATELLITE_FEED_CATALOG.filter(
                          (f) => f.category === group.key
                        );
                        return (
                          <div key={group.key} className="space-y-1">
                            <p className="font-semibold text-slate-900 text-[10px] uppercase tracking-wider">
                              {group.heading}
                            </p>
                            <div className="space-y-1">
                              {groupFeeds.map((feed) => {
                                const desc =
                                  feed.id === 'rainviewer-radar' && radarTimeUtc
                                    ? `RainViewer live (${formatIstShortTime(radarTimeUtc)})`
                                    : feed.description;
                                const active = satelliteFeed === feed.id;
                                return (
                                  <button
                                    key={feed.id}
                                    type="button"
                                    onClick={() => {
                                      setSatelliteFeed(feed.id);
                                      setSatelliteOpacity(feed.defaultOpacity);
                                      setActiveDropdown('none');
                                      onNotify(`${feed.label} (${feed.provider}) activated.`);
                                    }}
                                    className={`w-full text-left p-2 rounded-lg transition-colors flex items-start justify-between gap-2 ${
                                      active
                                        ? 'bg-teal-50 border border-teal-300 text-[#0F4C5C] font-semibold'
                                        : 'hover:bg-slate-50 border border-slate-100 text-slate-700'
                                    }`}
                                  >
                                    <div className="min-w-0">
                                      <div className="text-[11px] font-medium truncate">
                                        {feed.label}
                                      </div>
                                      <div className="text-[10px] text-slate-500">{desc}</div>
                                    </div>
                                    <span
                                      className={`shrink-0 text-[9px] font-mono px-1.5 py-0.5 rounded border ${
                                        active
                                          ? 'bg-[#0F4C5C] text-white border-[#0F4C5C]'
                                          : 'bg-slate-100 text-slate-600 border-slate-200'
                                      }`}
                                    >
                                      {feed.provider}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}

                      <label className="mt-1.5 flex items-center justify-between gap-2 p-2 rounded-lg border border-amber-200 bg-amber-50/70 cursor-pointer text-[11px] text-amber-900">
                        <span className="font-medium">USGS Live Earthquakes (M2.5+)</span>
                        <input
                          type="checkbox"
                          checked={showEarthquakesLayer}
                          onChange={(e) => setShowEarthquakesLayer(e.target.checked)}
                          className="accent-amber-600"
                        />
                      </label>
                    </div>

                    <div className="border-t border-[#E2E6EA] pt-2.5 space-y-2">
                      <div className="flex items-center justify-between">
                        <p className="font-semibold text-slate-900 text-[11px] uppercase tracking-wider">
                          3D Perspective &amp; Heading
                        </p>
                        <span className="text-[10px] font-mono text-slate-500">
                          {mapRenderingType === 'VECTOR' ? 'Vector 3D' : mapRenderingType === 'RASTER' ? 'Raster' : 'Auto'} · {cameraTilt}°
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {[
                          { label: '2D (0°)', tilt: 0 },
                          { label: '3D 45°', tilt: 45 },
                          { label: '3D 60°', tilt: 60 },
                        ].map((preset) => {
                          const isActive =
                            preset.tilt === 0
                              ? cameraTilt < 15
                              : Math.abs(cameraTilt - preset.tilt) < 12;
                          return (
                            <button
                              key={preset.tilt}
                              type="button"
                              onClick={() => {
                                applyTiltPreset(preset.tilt);
                                setActiveDropdown('none');
                              }}
                              className={`py-1.5 rounded-lg border text-center font-mono font-semibold text-[11px] transition-colors ${
                                isActive
                                  ? 'bg-teal-600 text-white border-teal-700'
                                  : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                              }`}
                            >
                              {preset.label}
                            </button>
                          );
                        })}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleRotateHeading(-45)}
                          title="Rotate -45°"
                          className="flex-1 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 flex items-center justify-center gap-1 text-[11px]"
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          <span>-45°</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRotateHeading(45)}
                          title="Rotate +45°"
                          className="flex-1 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 flex items-center justify-center gap-1 text-[11px]"
                        >
                          <RotateCw className="h-3.5 w-3.5" />
                          <span>+45°</span>
                        </button>
                        {cameraHeading !== 0 && (
                          <button
                            type="button"
                            onClick={() => focusCoords(cameraCenter.lat, cameraCenter.lng, cameraZoom, cameraTilt, 0)}
                            title="Reset North"
                            className="px-2.5 py-1.5 rounded-lg bg-teal-50 text-teal-800 border border-teal-200 font-mono font-bold text-[11px]"
                          >
                            N
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={handleGlobePreset}
                          title="Reset global overview"
                          className="p-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700"
                        >
                          <Globe2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      <a
                        href={liveEarthUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => setActiveDropdown('none')}
                        className="w-full py-1.5 px-2.5 rounded-lg bg-[#0B1220] hover:bg-[#162238] text-white text-[11px] font-medium flex items-center justify-center gap-1.5"
                      >
                        <Globe2 className="h-3.5 w-3.5 text-teal-300" />
                        <span>Open Photorealistic Google Earth 3D</span>
                        <ExternalLink className="h-3 w-3 opacity-80" />
                      </a>
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* 2. Real-Time Tracking Dropdown */}
            <div className="relative">
              <button
                type="button"
                title="Live Tracking"
                aria-label="Live tracking controls menu"
                onClick={() => setActiveDropdown(activeDropdown === 'tracking' ? 'none' : 'tracking')}
                className={`inline-flex items-center gap-1 px-1.5 sm:px-2 py-1 rounded-md text-[10px] leading-none font-medium border shadow-sm transition-colors whitespace-nowrap ${
                  activeDropdown === 'tracking' || isGpsTracking || isAssetStreaming
                    ? 'bg-[#0B1220]/95 text-emerald-300 border-emerald-500/40'
                    : 'bg-white/95 text-slate-800 border-[#DFE4EA] hover:bg-white'
                }`}
              >
                <Radar className={`h-3 w-3 shrink-0 ${isAssetStreaming ? 'text-emerald-400 animate-spin' : 'text-slate-400'}`} />
                <span>Track</span>
                <ChevronDown className="h-2.5 w-2.5 opacity-70 shrink-0" />
              </button>

              {activeDropdown === 'tracking' && (
                <>
                  <div
                    className="fixed inset-0 z-40 bg-slate-950/30 backdrop-blur-[1px]"
                    onClick={() => setActiveDropdown('none')}
                  />
                  <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[min(360px,92vw)] max-h-[82dvh] overflow-y-auto desk-scroll bg-white rounded-2xl shadow-2xl border border-[#DFE4EA] p-4 text-xs z-50 space-y-3">
                    <div className="flex items-center justify-between border-b border-[#E2E6EA] pb-2">
                      <div className="flex items-center gap-1.5">
                        <Radar className="h-4 w-4 text-emerald-600" />
                        <span className="font-semibold text-slate-900 text-xs">
                          Live Tracking Controls
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveDropdown('none')}
                        aria-label="Close live tracking menu"
                        className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="font-semibold text-slate-900 text-[11px] uppercase tracking-wider">
                        Device GPS Tracking
                      </span>
                      {isGpsTracking && (
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 font-bold">
                          {gpsPosition ? `±${Math.round(gpsPosition.accuracy ?? 0)}m` : 'Acquiring...'}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const next = !isGpsTracking;
                          setIsGpsTracking(next);
                          if (next) {
                            setFollowGps(true);
                            onNotify('Live GPS tracking started. Acquiring high-precision lock...');
                          } else {
                            setFollowGps(false);
                            setGpsPosition(null);
                            onNotify('Live GPS tracking stopped.');
                          }
                          setActiveDropdown('none');
                        }}
                        className={`flex-1 py-1.5 rounded text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
                          isGpsTracking
                            ? 'bg-sky-600 hover:bg-sky-700 text-white'
                            : 'bg-slate-100 hover:bg-slate-200 text-slate-800'
                        }`}
                      >
                        {isGpsTracking ? <LocateFixed className="h-3.5 w-3.5" /> : <Locate className="h-3.5 w-3.5" />}
                        <span>{isGpsTracking ? 'Stop GPS Tracking' : 'Start GPS Tracking'}</span>
                      </button>
                    </div>
                  </div>

                  <div className="border-t border-[#E2E6EA] pt-2">
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="font-semibold text-slate-900 text-[11px] uppercase tracking-wider">
                        Recon Assets Stream
                      </span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold">
                        {realtimeAssets.length} active
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setIsAssetStreaming((s) => !s);
                        onNotify(!isAssetStreaming ? 'Resumed live asset telemetry stream.' : 'Paused live asset stream.');
                      }}
                      className={`w-full py-1.5 rounded text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
                        isAssetStreaming
                          ? 'bg-emerald-700 hover:bg-emerald-800 text-white'
                          : 'bg-slate-100 hover:bg-slate-200 text-slate-800'
                      }`}
                    >
                      {isAssetStreaming ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                      <span>{isAssetStreaming ? 'Pause Recon Stream' : 'Resume Recon Stream'}</span>
                    </button>
                  </div>

                  <div className="border-t border-[#E2E6EA] pt-2 space-y-1.5">
                    <span className="font-semibold text-slate-900 text-[10px] uppercase tracking-wider block">
                      Quick Map Visibility
                    </span>
                    <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                      {(
                        [
                          { k: 'FLT', label: 'Civil Flights' },
                          { k: 'MIL', label: 'Mil / State' },
                          { k: 'SAT', label: 'Satellites' },
                          { k: 'TRN', label: 'Trains' },
                          { k: 'SEA', label: 'Vessels' },
                          { k: 'SUB', label: 'Submarines' },
                        ] as const
                      ).map((item) => (
                        <label
                          key={item.k}
                          className="flex items-center justify-between gap-1 px-2 py-1 rounded border border-slate-200 bg-slate-50 cursor-pointer"
                        >
                          <span className="font-medium text-slate-700">{item.label}</span>
                          <input
                            type="checkbox"
                            checked={assetVisibility[item.k]}
                            onChange={(e) =>
                              setAssetVisibility((prev) => ({ ...prev, [item.k]: e.target.checked }))
                            }
                            className="accent-[#0F4C5C]"
                          />
                        </label>
                      ))}
                    </div>
                    <div className="grid grid-cols-3 gap-1 pt-1">
                      {(['off', 'selected', 'all'] as LiveRouteDisplayMode[]).map((rm) => (
                        <button
                          key={rm}
                          type="button"
                          onClick={() => setRouteMode(rm)}
                          className={`py-1 rounded text-[10px] font-semibold capitalize border ${
                            routeMode === rm
                              ? 'bg-[#0F4C5C] text-white border-[#0F4C5C]'
                              : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {rm === 'off' ? 'No Routes' : rm === 'selected' ? 'Sel Route' : 'All Routes'}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="border-t border-[#E2E6EA] pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        setShowTrackingHud((v) => !v);
                        setShowLayerMatrix(false);
                        setShowChangeDrawer(false);
                        setActiveDropdown('none');
                      }}
                      className="w-full py-1.5 rounded bg-[#0B1220] hover:bg-[#162238] text-white text-xs font-medium flex items-center justify-center gap-1.5"
                    >
                      <Activity className="h-3.5 w-3.5 text-teal-400" />
                      <span>{showTrackingHud ? 'Close Telemetry HUD' : 'Open Telemetry Command HUD'}</span>
                    </button>
                  </div>
                  </div>
                </>
              )}
            </div>

            {/* 3. GIS Layers & Compare Dropdown */}
            <div className="relative">
              <button
                type="button"
                title="GIS & Analysis"
                aria-label="GIS and analysis menu"
                onClick={() => setActiveDropdown(activeDropdown === 'layers' ? 'none' : 'layers')}
                className={`inline-flex items-center gap-1 px-1.5 sm:px-2 py-1 rounded-md text-[10px] leading-none font-medium border shadow-sm transition-colors whitespace-nowrap ${
                  activeDropdown === 'layers' || showLayerMatrix || showChangeDrawer
                    ? 'bg-[#0F4C5C] text-white border-[#0F4C5C]'
                    : 'bg-white/95 text-slate-800 border-[#DFE4EA] hover:bg-white'
                }`}
              >
                <Layers className="h-3 w-3 text-teal-400 shrink-0" />
                <span>GIS</span>
                <span className="font-mono text-[9px] font-semibold opacity-90">({activeGisLayers.length})</span>
                <ChevronDown className="h-2.5 w-2.5 opacity-70 shrink-0" />
              </button>

              {activeDropdown === 'layers' && (
                <>
                  <div
                    className="fixed inset-0 z-40 bg-slate-950/30 backdrop-blur-[1px]"
                    onClick={() => setActiveDropdown('none')}
                  />
                  <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[min(360px,92vw)] max-h-[82dvh] overflow-y-auto desk-scroll bg-white rounded-2xl shadow-2xl border border-[#DFE4EA] p-4 text-xs z-50 space-y-2.5">
                    <div className="flex items-center justify-between border-b border-[#E2E6EA] pb-2">
                      <div className="flex items-center gap-1.5">
                        <Layers className="h-4 w-4 text-[#0F4C5C]" />
                        <span className="font-semibold text-slate-900 text-xs">
                          GIS &amp; Analysis
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveDropdown('none')}
                        aria-label="Close GIS and analysis menu"
                        className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setShowLayerMatrix(true);
                        setShowChangeDrawer(false);
                        setShowTrackingHud(false);
                        setActiveDropdown('none');
                      }}
                      className="w-full text-left p-2.5 rounded-lg hover:bg-slate-50 border border-slate-200 flex items-center justify-between gap-3"
                    >
                      <div>
                        <div className="font-semibold text-slate-900">16-Layer GIS Stack</div>
                        <div className="text-[10px] text-slate-500">Shipping, chokepoints, radar, pipelines</div>
                      </div>
                      <span className="font-mono text-xs font-bold text-[#0F4C5C] shrink-0">
                        {activeGisLayers.length}/{GIS_LAYERS.length}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShowChangeDrawer(true);
                        setShowLayerMatrix(false);
                        setShowTrackingHud(false);
                        setActiveDropdown('none');
                      }}
                      className="w-full text-left p-2.5 rounded-lg hover:bg-slate-50 border border-slate-200 flex items-center justify-between gap-3"
                    >
                      <div>
                        <div className="font-semibold text-slate-900">Temporal Comparison</div>
                        <div className="text-[10px] text-slate-500">Baseline vs current observation</div>
                      </div>
                      <span className="font-mono text-xs font-bold text-amber-700 shrink-0">
                        {historicalObservations.length}
                      </span>
                    </button>
                  </div>
                </>
              )}
            </div>

            {/* 4. Tools & Export Dropdown */}
            <div className="relative">
              <button
                type="button"
                title="Tools & Export"
                aria-label="Tools and export menu"
                onClick={() => setActiveDropdown(activeDropdown === 'tools' ? 'none' : 'tools')}
                className={`inline-flex items-center gap-1 px-1.5 sm:px-2 py-1 rounded-md text-[10px] leading-none font-medium border shadow-sm transition-colors whitespace-nowrap ${
                  activeDropdown === 'tools' || dropMode
                    ? 'bg-amber-600 text-white border-amber-700'
                    : 'bg-white/95 text-slate-800 border-[#DFE4EA] hover:bg-white'
                }`}
              >
                <Crosshair className="h-3 w-3 shrink-0" />
                <span>Tools</span>
                <ChevronDown className="h-2.5 w-2.5 opacity-70 shrink-0" />
              </button>

              {activeDropdown === 'tools' && (
                <>
                  <div
                    className="fixed inset-0 z-40 bg-slate-950/30 backdrop-blur-[1px]"
                    onClick={() => setActiveDropdown('none')}
                  />
                  <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[min(360px,92vw)] max-h-[82dvh] overflow-y-auto desk-scroll bg-white rounded-2xl shadow-2xl border border-[#DFE4EA] p-4 text-xs z-50 space-y-2.5">
                    <div className="flex items-center justify-between border-b border-[#E2E6EA] pb-2">
                      <div className="flex items-center gap-1.5">
                        <Crosshair className="h-4 w-4 text-amber-600" />
                        <span className="font-semibold text-slate-900 text-xs">
                          Tools &amp; Export
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveDropdown('none')}
                        aria-label="Close tools menu"
                        className="p-1 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  <button
                    type="button"
                    onClick={() => {
                      setDropMode((d) => !d);
                      setActiveDropdown('none');
                      onNotify(!dropMode ? 'Click anywhere on map to drop pin.' : 'Pin drop mode canceled.');
                    }}
                    className={`w-full text-left p-2 rounded-lg border flex items-center gap-2 ${
                      dropMode ? 'bg-amber-50 border-amber-300 text-amber-900 font-semibold' : 'hover:bg-slate-50 border-slate-100 text-slate-800'
                    }`}
                  >
                    <Crosshair className="h-4 w-4 text-amber-600" />
                    <div>
                      <div className="font-semibold">{dropMode ? 'Cancel Pin Drop' : 'Drop Collection Pin'}</div>
                      <div className="text-[10px] text-slate-500">Click anywhere on the satellite view</div>
                    </div>
                  </button>

                  <a
                    href={liveEarthUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setActiveDropdown('none')}
                    className="w-full text-left p-2 rounded-lg hover:bg-slate-50 border border-slate-100 flex items-center justify-between text-slate-800"
                  >
                    <div className="flex items-center gap-2">
                      <Globe2 className="h-4 w-4 text-teal-600" />
                      <div>
                        <div className="font-semibold">Open in Google Earth 3D</div>
                        <div className="text-[10px] text-slate-500">Photorealistic globe stream</div>
                      </div>
                    </div>
                    <ExternalLink className="h-3.5 w-3.5 text-slate-400" />
                  </a>

                  <div className="border-t border-[#E2E6EA] pt-2 grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        handleExportAtlasPdf();
                        setActiveDropdown('none');
                      }}
                      className="p-1.5 rounded bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-[11px] font-semibold flex items-center justify-center gap-1"
                    >
                      <Download className="h-3 w-3" />
                      <span>PDF</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        handleExportGeoJson();
                        setActiveDropdown('none');
                      }}
                      className="p-1.5 rounded bg-slate-50 hover:bg-slate-100 text-slate-700 text-[11px] font-medium flex items-center justify-center gap-1"
                    >
                      <Download className="h-3 w-3" />
                      <span>GeoJSON</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        handleExportKml();
                        setActiveDropdown('none');
                      }}
                      className="p-1.5 rounded bg-slate-50 hover:bg-slate-100 text-slate-700 text-[11px] font-medium flex items-center justify-center gap-1"
                    >
                      <Globe2 className="h-3 w-3" />
                      <span>KML</span>
                    </button>
                  </div>
                  </div>
                </>
              )}
            </div>

            {/* Ontology Drag-and-Drop Integration Workbench Toggle */}
            <button
              type="button"
              onClick={() => {
                setShowOntologyDrawer((v) => !v);
                setShowLayerMatrix(false);
                setShowChangeDrawer(false);
                setActiveDropdown('none');
              }}
              title="Drag-and-Drop Ontology Integration Workbench"
              aria-label="Toggle Ontology Workbench"
              className={`inline-flex items-center gap-1 px-1.5 sm:px-2 py-1 rounded-md text-[10px] leading-none font-semibold shadow-sm transition-colors whitespace-nowrap shrink-0 ${
                showOntologyDrawer
                  ? 'bg-teal-700 text-white'
                  : 'bg-[#0B1220]/95 text-teal-300 border border-[#1E293B] hover:bg-[#162238]'
              }`}
            >
              <Network className="h-3 w-3 shrink-0" />
              <span>Ontology</span>
            </button>

            {/* Geotemporal Scrubber & Anomaly Detection Toggle */}
            <button
              type="button"
              onClick={() => {
                const next = !geotemporalOpen;
                setGeotemporalOpen(next);
                if (next) {
                  setGeotemporalMode('track_72h');
                  setGeotemporalCursorMs(geotemporalAnchorMs - 18 * 3_600_000);
                } else {
                  setGeotemporalPlaying(false);
                }
                setShowLayerMatrix(false);
                setShowChangeDrawer(false);
                setActiveDropdown('none');
              }}
              title="Geotemporal Time-Slider & Loitering/Construction Anomaly Detection"
              aria-label="Toggle Geotemporal Time-Slider"
              className={`inline-flex items-center gap-1 px-1.5 sm:px-2 py-1 rounded-md text-[10px] leading-none font-semibold shadow-sm transition-colors whitespace-nowrap shrink-0 ${
                geotemporalOpen
                  ? 'bg-amber-600 text-white'
                  : 'bg-[#0B1220]/95 text-amber-300 border border-[#1E293B] hover:bg-[#162238]'
              }`}
            >
              <Clock className="h-3 w-3 shrink-0" />
              <span>Geotemporal</span>
            </button>

            {/* Autonomous + HITL Sensor Tasking Engine Toggle */}
            <button
              type="button"
              onClick={handleToggleTaskingConsole}
              aria-pressed={showTaskingConsole}
              title="Sensor & Asset Tasking Engine (Human-in-the-Loop rules, arcs, footprints & optics)"
              aria-label="Toggle Sensor Tasking Console"
              className={`inline-flex items-center gap-1 px-1.5 sm:px-2 py-1 rounded-md text-[10px] leading-none font-semibold shadow-sm transition-colors whitespace-nowrap shrink-0 ${
                showTaskingConsole
                  ? 'bg-cyan-700 text-white'
                  : 'bg-[#0B1220]/95 text-cyan-300 border border-[#1E293B] hover:bg-[#162238]'
              }`}
            >
              <Radar className="h-3 w-3 shrink-0" />
              <span>Tasking</span>
            </button>

            {/* Quick Telemetry HUD Drawer Toggle */}
            <button
              type="button"
              onClick={() => {
                setShowTrackingHud((v) => !v);
                setShowLayerMatrix(false);
                setShowChangeDrawer(false);
              }}
              title="Toggle Live Telemetry HUD Drawer"
              aria-label="Toggle live telemetry HUD drawer"
              className={`inline-flex items-center gap-1 px-1.5 sm:px-2 py-1 rounded-md text-[10px] leading-none font-semibold shadow-sm transition-colors whitespace-nowrap shrink-0 ${
                showTrackingHud
                  ? 'bg-teal-700 text-white'
                  : 'bg-[#0B1220]/95 text-teal-300 border border-[#1E293B] hover:bg-[#162238]'
              }`}
            >
              <Activity className="h-3 w-3 shrink-0" />
              <span>HUD</span>
            </button>
          </div>
        </div>

        {/* 16-Layer Multi-Layer GIS Workstation handled by GeointAtlasPanel */}

        {/* Historical Imagery Comparison & Change Detection Drawer */}
        {showChangeDrawer && (
          <>
            <div
              className="fixed inset-0 z-40 bg-slate-950/30 backdrop-blur-[1px]"
              onClick={() => setShowChangeDrawer(false)}
            />
            <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-50 w-[min(420px,94vw)] max-h-[82dvh] overflow-y-auto desk-scroll bg-white border border-[#DFE4EA] rounded-2xl shadow-2xl p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-[#E2E6EA] pb-2">
              <div>
                <h3 className="text-xs font-semibold text-slate-900">
                  Historical Comparison &amp; Change Detection
                </h3>
                <p className="text-[10px] text-slate-500">
                  Log baseline vs current imagery observations at current map center.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowChangeDrawer(false)}
                aria-label="Close comparison drawer"
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {onAddObservation && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!obsTitle.trim() || !obsChange.trim()) return;
                  onAddObservation({
                    caseId: caseFilter === 'all' ? activeCaseId : caseFilter,
                    title: obsTitle.trim(),
                    locationLabel: `${cameraCenter.lat.toFixed(4)}, ${cameraCenter.lng.toFixed(4)}`,
                    lat: cameraCenter.lat,
                    lng: cameraCenter.lng,
                    baselineDate: obsBaseDate,
                    currentDate: obsCurrDate,
                    baselineSummary: obsBaseSum.trim() || 'Baseline imagery archived.',
                    currentSummary: obsCurrSum.trim() || 'Current pass observation logged.',
                    detectedChange: obsChange.trim(),
                    changeSeverity: obsSeverity,
                  });
                  setObsTitle('');
                  setObsBaseSum('');
                  setObsCurrSum('');
                  setObsChange('');
                  onNotify('Logged historical change-detection comparison.');
                }}
                className="space-y-2 bg-[#F8F9FA] border border-[#E2E6EA] rounded-lg p-3"
              >
                <input
                  type="text"
                  required
                  value={obsTitle}
                  onChange={(e) => setObsTitle(e.target.value)}
                  placeholder="Site comparison title (e.g. Berth 4 expansion)"
                  className="w-full text-xs bg-white border border-[#E2E6EA] rounded px-2 py-1.5"
                />
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="date"
                    value={obsBaseDate}
                    onChange={(e) => setObsBaseDate(e.target.value)}
                    aria-label="Baseline imagery date"
                    className="text-[11px] font-mono bg-white border border-[#E2E6EA] rounded px-2 py-1"
                  />
                  <input
                    type="date"
                    value={obsCurrDate}
                    onChange={(e) => setObsCurrDate(e.target.value)}
                    aria-label="Current imagery date"
                    className="text-[11px] font-mono bg-white border border-[#E2E6EA] rounded px-2 py-1"
                  />
                </div>
                <input
                  type="text"
                  value={obsBaseSum}
                  onChange={(e) => setObsBaseSum(e.target.value)}
                  placeholder="Baseline observation (before)"
                  className="w-full text-xs bg-white border border-[#E2E6EA] rounded px-2 py-1.5"
                />
                <input
                  type="text"
                  value={obsCurrSum}
                  onChange={(e) => setObsCurrSum(e.target.value)}
                  placeholder="Current observation (after)"
                  className="w-full text-xs bg-white border border-[#E2E6EA] rounded px-2 py-1.5"
                />
                <div className="grid grid-cols-3 gap-1.5">
                  <input
                    type="text"
                    required
                    value={obsChange}
                    onChange={(e) => setObsChange(e.target.value)}
                    placeholder="Detected visible change..."
                    className="col-span-2 text-xs bg-white border border-[#E2E6EA] rounded px-2 py-1.5"
                  />
                  <select
                    value={obsSeverity}
                    onChange={(e) => setObsSeverity(e.target.value as 'Major' | 'Moderate' | 'Minor')}
                    className="text-xs bg-white border border-[#E2E6EA] rounded px-1.5 py-1.5"
                  >
                    <option value="Major">Major</option>
                    <option value="Moderate">Moderate</option>
                    <option value="Minor">Minor</option>
                  </select>
                </div>
                <button
                  type="submit"
                  className="w-full py-1.5 rounded bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-xs font-medium"
                >
                  Save Change Comparison
                </button>
              </form>
            )}

            <div className="space-y-2">
              {historicalObservations.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-4">
                  No historical imagery comparisons logged yet.
                </p>
              ) : (
                historicalObservations.map((obs) => (
                  <div key={obs.id} className="border border-[#E2E6EA] rounded-lg p-3 space-y-1.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => focusCoords(obs.lat, obs.lng, 15)}
                        className="text-left font-semibold text-slate-900 hover:text-[#0F4C5C]"
                      >
                        {obs.title}
                      </button>
                      <div className="flex items-center gap-1 shrink-0">
                        <span
                          className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                            obs.changeSeverity === 'Major'
                              ? 'bg-red-50 text-red-700'
                              : obs.changeSeverity === 'Moderate'
                              ? 'bg-amber-50 text-amber-700'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {obs.changeSeverity}
                        </span>
                        {onDeleteObservation && (
                          <button
                            type="button"
                            onClick={() => onDeleteObservation(obs.id)}
                            aria-label={`Delete observation ${obs.title}`}
                            className="p-0.5 text-slate-400 hover:text-red-600"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-[11px] bg-[#F8F9FA] rounded p-2">
                      <div>
                        <p className="font-mono text-[10px] text-slate-400">Baseline {obs.baselineDate}</p>
                        <p className="text-slate-700">{obs.baselineSummary}</p>
                      </div>
                      <div>
                        <p className="font-mono text-[10px] text-slate-400">Current {obs.currentDate}</p>
                        <p className="text-slate-700">{obs.currentSummary}</p>
                      </div>
                    </div>
                    <p className="text-[11px] text-[#0F4C5C] font-medium">
                      Change: {obs.detectedChange}
                    </p>
                  </div>
                ))
              )}
            </div>
            </div>
          </>
        )}

        <GeointAtlasPanel
          currentFeed={satelliteFeed}
          onSelectFeed={setSatelliteFeed}
          onExportGeoJson={() => {
            const geoJsonStr = exportMapToGeoJson(visiblePins, visibleOverlays);
            const blob = new Blob([geoJsonStr], { type: 'application/geo+json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `meridian-geoint-export-${Date.now()}.geojson`;
            a.click();
            URL.revokeObjectURL(url);
            onNotify('Exported map pins and overlays to GeoJSON.');
          }}
          onExportKml={() => {
            const kmlStr = pinsAndOverlaysToKml(visiblePins, visibleOverlays);
            downloadTextFile(kmlStr, `meridian-geoint-export-${Date.now()}.kml`, 'application/vnd.google-earth.kml+xml');
            onNotify('Exported map overlays to KML format.');
          }}
          onImportGeoJsonText={(text) => {
            const result = parseGeoJsonToPins(text, activeCaseId);
            if (result.error) {
              onNotify(`Import error: ${result.error}`);
            } else if (result.pins.length > 0) {
              onNotify(`Successfully parsed ${result.pins.length} geographic features from GeoJSON file.`);
            } else {
              onNotify('GeoJSON parsed, but no valid Point feature geometries were found.');
            }
          }}
          onPrintLayout={() => {
            window.print();
            onNotify('Opening printable map layout view.');
          }}
          onNotify={onNotify}
          zoomLevel={cameraZoom}
          centerCoords={cameraCenter}
          activeGisLayers={activeGisLayers}
          activeSubLayers={activeSubLayers}
          onToggleGisLayer={(id) => toggleGisLayer(id)}
          onToggleSubLayer={(subId) => toggleSubLayer(subId)}
          onToggleAllGisLayers={handleToggleAllGisLayers}
          onFocusFeature={handleFocusGisFeature}
          onCenterCoords={(lat, lng) => {
            setCameraCenter({ lat, lng });
            setCameraZoom(12);
          }}
          externalOpen={showLayerMatrix}
          onCloseExternal={() => setShowLayerMatrix(false)}
        />

        {/* Map Component, Gotham 3D Operating Picture ($0 Free WebGL), or Tactical Radar Fallback */}
        {gotham3dMode ? (
          <GothamGlobe3D
            assets={filteredRealtimeAssets}
            pins={visiblePins}
            earthquakes={liveEarthquakes}
            showEarthquakes={showEarthquakesLayer}
            railCorridors={visibleRailCorridors}
            activeGisLayers={activeGisLayers}
            activeSubLayers={activeSubLayers}
            initialCenter={cameraCenter}
            ontologyOpen={showOntologyDrawer}
            geotemporalOpen={geotemporalOpen}
            taskingOpen={showTaskingConsole}
            taskingArcs={taskingArcs}
            taskingOrders={taskingOrders}
            selectedTaskOrderId={selectedTaskOrderId}
            passProgress={passProgress}
            onPassProgressChange={setPassProgress}
            showRangeRings={showRangeRings}
            aoiCenter={aoiCenter}
            opticMode={opticMode}
            onToggleOntology={() => setShowOntologyDrawer((v) => !v)}
            onToggleGeotemporal={() => {
              const next = !geotemporalOpen;
              setGeotemporalOpen(next);
              if (next) {
                setGeotemporalMode('track_72h');
                setGeotemporalCursorMs(geotemporalAnchorMs - 18 * 3_600_000);
              } else {
                setGeotemporalPlaying(false);
              }
            }}
            onToggleTasking={handleToggleTaskingConsole}
            onExitTo2D={(focus) => {
              setGotham3dMode(false);
              if (focus) {
                setCameraCenter({ lat: focus.lat, lng: focus.lng });
                if (focus.zoom) setCameraZoom(focus.zoom);
              }
            }}
            onSelectAsset={(asset) => {
              setSelectedPinId(null);
              setSelectedGisFeature(null);
              setSelectedWorldCountry(null);
              setSelectedAssetId(asset.id);
            }}
            onSelectPin={(pinId) => {
              setSelectedAssetId(null);
              setSelectedGisFeature(null);
              setSelectedWorldCountry(null);
              setSelectedPinId(pinId);
            }}
            onSelectWorldCountry={(c) => {
              setSelectedGisFeature(null);
              setSelectedAssetId(null);
              setSelectedPinId(null);
              setSelectedWorldCountry(c);
            }}
            onSelectRailStation={(st) => {
              setSelectedWorldCountry(null);
              setSelectedGisFeature(null);
              setAirlineExplorerOpen(false);
              setSelectedRailStation(st);
              setRailExplorerOpen(true);
            }}
            onSelectAirlineHub={(hub) => {
              setSelectedWorldCountry(null);
              setSelectedGisFeature(null);
              setRailExplorerOpen(false);
              setSelectedAirlineHub(hub);
              setAirlineExplorerOpen(true);
            }}
            onSelectGisFeature={(f) => {
              setSelectedWorldCountry(null);
              setSelectedAssetId(null);
              setSelectedPinId(null);
              setSelectedGisFeature(f);
            }}
            onNotify={onNotify}
          />
        ) : showTacticalRadar ? (
          <div className={`w-full h-full relative ${getOpticSpec(opticMode).filterClass}`}>
            <TacticalRadarFallback
            assets={filteredRealtimeAssets}
            totalAssetsCount={realtimeAssets.length}
            pins={visiblePins}
            earthquakes={liveEarthquakes}
            showEarthquakes={showEarthquakesLayer}
            showRailLines={showRailLines}
            railCorridors={visibleRailCorridors}
            onToggleRailLines={toggleRailLines}
            activeGisLayers={activeGisLayers}
            activeSubLayers={activeSubLayers}
            selectedGisFeature={selectedGisFeature}
            onSelectGisFeature={(f) => {
              setSelectedWorldCountry(null);
              setSelectedGisFeature(f);
            }}
            onSelectWorldCountry={(c) => {
              setSelectedGisFeature(null);
              setSelectedWorldCountry(c);
            }}
            onSelectRailStation={(st) => {
              setSelectedWorldCountry(null);
              setSelectedGisFeature(null);
              setAirlineExplorerOpen(false);
              setSelectedRailStation(st);
              setRailExplorerOpen(true);
            }}
            onSelectAirlineHub={(hub) => {
              setSelectedWorldCountry(null);
              setSelectedGisFeature(null);
              setRailExplorerOpen(false);
              setSelectedAirlineHub(hub);
              setAirlineExplorerOpen(true);
            }}
            onCloseGisFeature={() => setSelectedGisFeature(null)}
            onAddGisFeatureToPins={(feature) => {
              const catMap: Record<string, MapPinCategory> = {
                River: 'Environment',
                'Strategic Canal': 'Maritime',
                Lake: 'Environment',
                'Inland Sea': 'Environment',
                Airport: 'Aviation',
                Seaport: 'Maritime',
                'Maritime Chokepoint': 'Maritime',
                'Energy Site': 'Energy',
                'Strategic Pipeline': 'Energy',
                'Dam & Reservoir': 'Environment',
                'Storm Barrier': 'Infrastructure',
                'Highway Corridor': 'Infrastructure',
                'Rail Hub': 'Infrastructure',
                'Subsea Cable CLS': 'Infrastructure',
                'Subsea Fiber Cable': 'Infrastructure',
                Spaceport: 'Infrastructure',
                'Bridge / Tunnel': 'Infrastructure',
                'IXP / Desalination': 'Infrastructure',
                'Diplomatic HQ': 'Diplomatic',
                'Semiconductor Hub': 'Facility',
                'Aerospace Plant': 'Facility',
                'Tech / Logistics': 'Facility',
                'Change Benchmark': 'Observation',
                'Border Tri-Point': 'Observation',
                'State Capital': 'Diplomatic',
              };
              onAddPin({
                caseId: caseFilter === 'all' ? activeCaseId : caseFilter,
                title: feature.name,
                category: catMap[feature.category] || 'Observation',
                lat: feature.lat,
                lng: feature.lng,
                notes: `${feature.category} · ${feature.secondaryLabel || ''}. Source: ${feature.source}`,
                confidence: 'Verified',
              });
              onNotify(`Saved ${feature.name} as Case Pin`);
              setSelectedGisFeature(null);
            }}
            selectedAssetId={selectedAssetId}
            selectedPinId={selectedPinId}
            routeMode={routeMode}
            satelliteFeed={satelliteFeed}
            radarTileTemplate={radarTileTemplate}
            dateIso={geotemporalDateIso}
            spatialEdges={spatialEdges}
            geotemporalAnomalies={geotemporalAnomalies}
            selectedAnomalyId={selectedAnomalyId}
            onSelectAnomaly={handleSelectAnomaly}
            taskingArcs={taskingArcs}
            showRangeRings={showRangeRings}
            aoiCenter={aoiCenter}
            selectedTaskOrderId={selectedTaskOrderId}
            onSelectTaskOrder={(id) => {
              setSelectedTaskOrderId(id);
              setShowTaskingConsole(true);
            }}
            center={cameraCenter}
            zoom={cameraZoom}
            dropMode={dropMode}
            reasonLabel={
              quotaExceeded || gmpQuotaHit
                ? 'Maps Quota Fallback'
                : mapUnavailable
                  ? 'Vector Fallback Mode'
                  : 'Tactical Radar'
            }
            canRestoreGoogleMap={!mapUnavailable && radarModeOverride}
            onRestoreGoogleMap={() => setRadarModeOverride(false)}
            onCameraChange={(nextCenter, nextZoom) => {
              setCameraCenter(nextCenter);
              setCameraZoom(nextZoom);
            }}
            onSelectAsset={(asset) => {
              setSelectedAssetId(asset.id);
              setSelectedPinId(null);
              setShowTrackingHud(true);
            }}
            onSelectPin={(pinId) => {
              setSelectedPinId(pinId);
              setSelectedAssetId(null);
              const target = visiblePins.find((p) => p.id === pinId);
              if (target) {
                onNotify(`${target.title} (${formatCoordPair(target.lat, target.lng)})`);
              }
            }}
            onMapDropClick={(lat, lng) => {
              setPinLat(lat.toFixed(5));
              setPinLng(lng.toFixed(5));
              setShowPinForm(true);
              setPanelCollapsed(false);
              setDropMode(false);
              setPinFormError(null);
              onNotify(`Coordinates captured: ${formatCoordPair(lat, lng)}`);
            }}
          />
            {opticMode !== 'standard' && (
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute inset-0 z-[5] ${getOpticSpec(opticMode).overlayClass}`}
              />
            )}
          </div>
        ) : (
          <div className={`w-full h-full relative ${dropMode ? 'cursor-crosshair' : ''} ${getOpticSpec(opticMode).filterClass}`}>
            <GoogleMap
              style={{ width: '100%', height: '100%' }}
              defaultCenter={{ lat: 24, lng: 18 }}
              defaultZoom={3}
              mapTypeId={mapType}
              mapId="DEMO_MAP_ID"
              renderingType={RenderingType.VECTOR}
              tiltInteractionEnabled={true}
              headingInteractionEnabled={true}
              rotateControl={true}
              gestureHandling="greedy"
              disableDefaultUI={false}
              mapTypeControl={false}
              streetViewControl={true}
              fullscreenControl={false}
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              onRenderingTypeChanged={(ev) => {
                const rt = ev.map?.getRenderingType?.();
                if (rt) setMapRenderingType(String(rt));
              }}
              onCameraChanged={handleCameraChanged}
              onClick={handleMapClick}
            >
              <MapCameraSync target={panTarget} onTiltApplied={handleTiltApplied} />
              <VectorOverlaysLayer overlays={visibleOverlays} />
              <SpatialOntologyAndAnomalyLayer
                spatialEdges={spatialEdges}
                anomalies={geotemporalAnomalies}
                selectedAnomalyId={selectedAnomalyId}
                onSelectAnomaly={handleSelectAnomaly}
                onNotify={onNotify}
              />
              <SensorTaskingOverlayLayer
                taskingArcs={taskingArcs}
                showRangeRings={showRangeRings}
                aoiCenter={aoiCenter}
                selectedTaskOrderId={selectedTaskOrderId}
                onSelectTaskOrder={(id) => {
                  setSelectedTaskOrderId(id);
                  setShowTaskingConsole(true);
                }}
                onNotify={onNotify}
              />
              <RealTimeSatelliteTileLayer
                feed={satelliteFeed}
                radarTileTemplate={radarTileTemplate}
                opacity={satelliteOpacity}
                dateIso={geotemporalDateIso}
              />
              <GisTileOverlaysLayer activeGisLayers={activeGisLayers} activeSubLayers={activeSubLayers} />
              <StrategicRiversLayer
                showRivers={isSubLayerVisible(activeGisLayers, activeSubLayers, 'rivers_water', 'water_rivers')}
                showCanals={isSubLayerVisible(activeGisLayers, activeSubLayers, 'rivers_water', 'water_canals')}
                onSelectRiver={handleSelectRiver}
              />
              <GenericCorridorsLayer
                enabled={isSubLayerVisible(activeGisLayers, activeSubLayers, 'roads_net', 'roads_corridors')}
                items={GLOBAL_HIGHWAY_CORRIDORS.map((h) => ({
                  id: h.id,
                  path: h.path,
                  color: '#F97316',
                  weight: 2.2,
                  opacity: 0.72,
                  info: {
                    id: h.id,
                    category: 'Highway Corridor',
                    name: h.name,
                    secondaryLabel: `${h.region} · ${h.lengthKm.toLocaleString()} km`,
                    lat: h.path[Math.floor(h.path.length / 2)].lat,
                    lng: h.path[Math.floor(h.path.length / 2)].lng,
                    attributes: [
                      { label: 'Region', value: h.region },
                      { label: 'Length', value: `${h.lengthKm.toLocaleString()} km` },
                      { label: 'Countries', value: h.countries.join(', ') },
                    ],
                    source: h.source,
                  },
                }))}
                onSelect={(info) => {
                  setSelectedWorldCountry(null);
                  setSelectedGisFeature(info);
                }}
              />
              <GenericCorridorsLayer
                enabled={isSubLayerVisible(activeGisLayers, activeSubLayers, 'energy_grid', 'energy_pipelines')}
                items={GLOBAL_STRATEGIC_PIPELINES.map((pl) => ({
                  id: pl.id,
                  path: pl.path,
                  color: pl.commodity === 'Crude Oil' ? '#F59E0B' : '#FB923C',
                  weight: 2.5,
                  opacity: 0.85,
                  dashed: true,
                  info: {
                    id: pl.id,
                    category: 'Strategic Pipeline',
                    name: pl.name,
                    secondaryLabel: `${pl.commodity} · ${pl.lengthKm.toLocaleString()} km`,
                    lat: pl.path[Math.floor(pl.path.length / 2)].lat,
                    lng: pl.path[Math.floor(pl.path.length / 2)].lng,
                    attributes: [
                      { label: 'Commodity', value: pl.commodity },
                      { label: 'Length', value: `${pl.lengthKm.toLocaleString()} km` },
                      { label: 'Capacity', value: pl.capacity },
                      { label: 'Countries', value: pl.countries.join(', ') },
                    ],
                    source: pl.source,
                  },
                }))}
                onSelect={(info) => {
                  setSelectedWorldCountry(null);
                  setSelectedGisFeature(info);
                }}
              />
              <GenericCorridorsLayer
                enabled={isSubLayerVisible(activeGisLayers, activeSubLayers, 'infra_public', 'infra_cables')}
                items={GLOBAL_SUBMARINE_CABLES.map((cab) => ({
                  id: cab.id,
                  path: cab.path,
                  color: '#22D3EE',
                  weight: 1.8,
                  opacity: 0.72,
                  dashed: true,
                  info: {
                    id: cab.id,
                    category: 'Subsea Fiber Cable',
                    name: cab.name,
                    secondaryLabel: `${cab.lengthKm.toLocaleString()} km · ${cab.capacityTbps}`,
                    lat: cab.path[Math.floor(cab.path.length / 2)].lat,
                    lng: cab.path[Math.floor(cab.path.length / 2)].lng,
                    attributes: [
                      { label: 'Length', value: `${cab.lengthKm.toLocaleString()} km` },
                      { label: 'Capacity', value: cab.capacityTbps },
                    ],
                    source: cab.source,
                  },
                }))}
                onSelect={(info) => {
                  setSelectedWorldCountry(null);
                  setSelectedGisFeature(info);
                }}
              />
              <GlobalRailLinesLayer corridors={visibleRailCorridors} enabled={showRailLines} />
              <StrategicCorridorsLayer
                enabled={isSubLayerVisible(activeGisLayers, activeSubLayers, 'shipping_lanes', 'ship_trunks')}
              />
              <LiveEarthquakesLayer earthquakes={liveEarthquakes} enabled={showEarthquakesLayer} />
              <RealTimeGpsCircle position={gpsPosition} accuracy={gpsPosition?.accuracy ?? null} />
              <GpsTrailLayer trail={gpsTrail} />
              <RealTimeAssetTrailsLayer
                assets={filteredRealtimeAssets}
                selectedAssetId={selectedAssetId}
                routeMode={routeMode}
              />

              {/* Real-time GPS User Position Marker */}
              {gpsPosition && (
                <AdvancedMarker
                  position={{ lat: gpsPosition.lat, lng: gpsPosition.lng }}
                  title="My Live GPS Position"
                  onClick={() => {
                    onNotify(
                      `GPS Lock: ${formatCoordPair(gpsPosition.lat, gpsPosition.lng)} · ±${Math.round(
                        gpsPosition.accuracy ?? 0
                      )}m · ${gpsPosition.speedKnots ?? 0} kt · Trail ${gpsDistanceKm.toFixed(2)} km`
                    );
                  }}
                >
                  <div className="relative flex items-center justify-center">
                    <span className="animate-ping absolute inline-flex h-8 w-8 rounded-full bg-sky-400 opacity-75" />
                    <div className="relative h-6 w-6 rounded-full bg-sky-600 border-2 border-white shadow-lg flex items-center justify-center text-white">
                      <Navigation
                        className="h-3.5 w-3.5 transition-transform"
                        style={{ transform: `rotate(${gpsPosition.heading ?? 0}deg)` }}
                      />
                    </div>
                  </div>
                </AdvancedMarker>
              )}

              {/* Compact High-Density Global Tracked Intelligence Assets Markers */}
              {filteredRealtimeAssets.map((asset) => {
                  const isSelected = selectedAssetId === asset.id;
                  const bg =
                    asset.type === 'Satellite'
                      ? '#7C3AED'
                      : asset.type === 'Train'
                      ? asset.scope === 'international'
                        ? '#DB2777'
                        : '#059669'
                      : asset.military
                      ? '#DC2626'
                      : asset.type === 'Vessel'
                      ? asset.verifiedLive === false
                        ? '#0369A1'
                        : '#0284C7'
                      : asset.type === 'Submarine'
                      ? '#059669'
                      : asset.scope === 'international'
                      ? '#EA580C'
                      : '#D97706';

                  return (
                    <AdvancedMarker
                      key={asset.id}
                      position={{ lat: asset.lat, lng: asset.lng }}
                      title={`${asset.callsign} (${asset.organization || asset.type})`}
                      zIndex={isSelected ? 50 : asset.type === 'Satellite' || asset.military ? 20 : asset.type === 'Train' ? 14 : 10}
                      onClick={() => {
                        setSelectedAssetId(asset.id);
                        setSelectedPinId(null);
                      }}
                    >
                      {isSelected || asset.type === 'Satellite' ? (
                        <div
                          className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold text-white shadow-md flex items-center gap-1 border cursor-pointer ${
                            isSelected ? 'ring-2 ring-white scale-110 border-white' : 'border-white/50'
                          }`}
                          style={{ backgroundColor: bg }}
                        >
                          {asset.type === 'Satellite' ? (
                            <Satellite className="h-2.5 w-2.5" />
                          ) : asset.type === 'Train' ? (
                            <TrainFront className="h-2.5 w-2.5" />
                          ) : asset.type === 'Airborne' ? (
                            <Navigation className="h-2.5 w-2.5" style={{ transform: `rotate(${asset.heading}deg)` }} />
                          ) : (
                            <Radio className="h-2.5 w-2.5" />
                          )}
                          <span className="truncate max-w-[78px]">{asset.callsign.split(' ')[0]}</span>
                        </div>
                      ) : asset.type === 'Train' ? (
                        <div
                          className="h-4 w-4 rounded border border-white/90 shadow flex items-center justify-center text-white cursor-pointer hover:scale-125 transition-transform"
                          style={{ backgroundColor: bg }}
                        >
                          <TrainFront className="h-2.5 w-2.5" />
                        </div>
                      ) : (
                        <div
                          className="h-4 w-4 rounded-full border border-white/85 shadow flex items-center justify-center text-white cursor-pointer hover:scale-125 transition-transform"
                          style={{ backgroundColor: bg }}
                        >
                          {asset.type === 'Airborne' ? (
                            <Navigation className="h-2.5 w-2.5" style={{ transform: `rotate(${asset.heading}deg)` }} />
                          ) : (
                            <span className="h-1.5 w-1.5 rounded-full bg-white" />
                          )}
                        </div>
                      )}
                    </AdvancedMarker>
                  );
                })}

              {/* InfoWindow for Real-Time Tracked Asset */}
              {selectedAsset && (
                <InfoWindow
                  position={{ lat: selectedAsset.lat, lng: selectedAsset.lng }}
                  pixelOffset={[0, -24]}
                  onCloseClick={() => setSelectedAssetId(null)}
                >
                  <div className="max-w-[290px] p-1 text-slate-900 space-y-2">
                    <div className="border-b border-slate-200 pb-1.5 flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="text-[9px] font-mono uppercase px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-bold">
                            {selectedAsset.military ? 'MIL / STATE' : selectedAsset.type}
                          </span>
                          <span
                            className={`text-[9px] font-mono uppercase px-1.5 py-0.5 rounded font-bold ${
                              selectedAsset.verifiedLive
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {selectedAsset.verifiedLive ? 'VERIFIED LIVE' : selectedAsset.type === 'Train' ? 'CORRIDOR RAIL' : 'UNCLASSIFIED REF'}
                          </span>
                          {selectedAsset.scope && (
                            <span
                              className={`text-[9px] font-mono uppercase px-1.5 py-0.5 rounded font-bold ${
                                selectedAsset.scope === 'international'
                                  ? 'bg-pink-100 text-pink-800'
                                  : 'bg-teal-100 text-teal-800'
                              }`}
                            >
                              {selectedAsset.scope === 'international' ? 'INTERNATIONAL' : 'LOCAL / DOMESTIC'}
                            </span>
                          )}
                        </div>
                        <h4 className="text-xs font-bold text-slate-900 mt-1 leading-tight">
                          {selectedAsset.callsign}
                        </h4>
                        {selectedAsset.organization && (
                          <p className="text-[10px] font-medium text-[#0F4C5C] leading-tight">
                            {selectedAsset.organization}
                          </p>
                        )}
                      </div>
                    </div>
                    <p className="text-[11px] text-slate-600 leading-snug">{selectedAsset.mission}</p>
                    <div className="grid grid-cols-2 gap-1.5 text-[10px] font-mono bg-slate-50 p-1.5 rounded border border-slate-200">
                      <div>
                        <span className="text-slate-400 block text-[9px]">SPEED</span>
                        <span className="font-semibold text-slate-800">
                          {selectedAsset.type === 'Train'
                            ? `${Math.round(selectedAsset.speedKnots * 1.852)} km/h`
                            : `${selectedAsset.speedKnots} kt`}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[9px]">HEADING</span>
                        <span className="font-semibold text-slate-800">
                          {selectedAsset.heading}° ({compassDirection(selectedAsset.heading)})
                        </span>
                      </div>
                      {selectedAsset.altitudeMeters !== undefined && (
                        <div>
                          <span className="text-slate-400 block text-[9px]">ALTITUDE</span>
                          <span className="font-semibold text-slate-800">
                            {selectedAsset.altitudeMeters > 1000
                              ? `${(selectedAsset.altitudeMeters / 1000).toFixed(1)} km`
                              : `${selectedAsset.altitudeMeters} m`}
                          </span>
                        </div>
                      )}
                      <div>
                        <span className="text-slate-400 block text-[9px]">TYPE / REG</span>
                        <span className="font-semibold text-slate-800 truncate block">
                          {[selectedAsset.aircraftOrVesselType, selectedAsset.registration].filter(Boolean).join(' · ') || selectedAsset.status}
                        </span>
                      </div>
                      {(selectedAsset.mmsi || selectedAsset.imo) && (
                        <div className="col-span-2">
                          <span className="text-slate-400 block text-[9px]">MARITIME IDS</span>
                          <span className="font-semibold text-slate-800">
                            {[selectedAsset.mmsi ? `MMSI ${selectedAsset.mmsi}` : '', selectedAsset.imo ? `IMO ${selectedAsset.imo}` : ''].filter(Boolean).join(' · ')}
                          </span>
                        </div>
                      )}
                      {selectedAsset.squawk && (
                        <div>
                          <span className="text-slate-400 block text-[9px]">SQUAWK</span>
                          <span className="font-semibold text-slate-800">{selectedAsset.squawk}</span>
                        </div>
                      )}
                      {selectedAsset.destination && (
                        <div>
                          <span className="text-slate-400 block text-[9px]">DESTINATION</span>
                          <span className="font-semibold text-slate-800">{selectedAsset.destination}</span>
                        </div>
                      )}
                    </div>
                    <p className="text-[10px] font-mono text-slate-500 tabular-nums">
                      {formatCoordPair(selectedAsset.lat, selectedAsset.lng)} · {toGridLocator(selectedAsset.lat, selectedAsset.lng)}
                    </p>
                    {selectedAsset.source && (
                      <p className="text-[9px] font-mono text-slate-400">
                        Source: {selectedAsset.source}
                      </p>
                    )}
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          focusCoords(selectedAsset.lat, selectedAsset.lng, selectedAsset.type === 'Satellite' ? 5 : 10);
                          onNotify(`Locked camera on ${selectedAsset.callsign}`);
                        }}
                        className="py-1 text-center text-[10px] font-semibold bg-[#0F4C5C] hover:bg-[#0A3642] text-white rounded transition-colors"
                      >
                        Center Target
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowTrackingHud(true);
                          setShowLayerMatrix(false);
                          setShowChangeDrawer(false);
                        }}
                        className="py-1 text-center text-[10px] font-semibold bg-[#0B1220] hover:bg-slate-800 text-teal-300 rounded transition-colors"
                      >
                        Crew &amp; Hangar
                      </button>
                    </div>
                  </div>
                </InfoWindow>
              )}

              {/* GIS Layer: ALL 250 World Countries & Territories (live World Bank dossier on click) */}
              {isSubLayerVisible(activeGisLayers, activeSubLayers, 'admin_country', 'admin_country_all_nations') &&
                WORLD_COUNTRIES.map((country) => {
                  const isSelected = selectedWorldCountry?.iso3 === country.iso3;
                  return (
                    <AdvancedMarker
                      key={`cty-${country.iso3}`}
                      position={{ lat: country.lat, lng: country.lng }}
                      title={`${country.name} (${country.iso3}) — Click for full country dossier`}
                      zIndex={isSelected ? 52 : 9}
                      onClick={() => {
                        setSelectedGisFeature(null);
                        setSelectedAssetId(null);
                        setSelectedPinId(null);
                        setSelectedWorldCountry(country);
                      }}
                    >
                      <div
                        className={`cursor-pointer inline-flex items-center gap-0.5 rounded-sm leading-none font-mono border shadow-sm whitespace-nowrap ${
                          cameraZoom <= 3 ? 'px-[2px] py-[1px] text-[8px]' : 'px-1 py-0.5 text-[7.5px]'
                        } ${
                          isSelected
                            ? 'bg-sky-700 text-white border-sky-300'
                            : cameraZoom <= 3
                            ? 'bg-slate-950/60 hover:bg-sky-900/90 text-slate-100 border-slate-400/35'
                            : 'bg-slate-950/80 hover:bg-sky-900/90 text-slate-100 border-slate-400/55'
                        }`}
                      >
                        {country.flag ? (
                          <span className={cameraZoom <= 3 ? 'text-[9px] leading-none' : 'text-[9.5px] leading-none'}>
                            {country.flag}
                          </span>
                        ) : (
                          <span className="text-[7px] font-bold">{country.iso2}</span>
                        )}
                        {cameraZoom >= 4 && (
                          <span className="font-semibold tracking-tight">
                            {cameraZoom >= 6 ? country.name : country.iso2}
                          </span>
                        )}
                      </div>
                    </AdvancedMarker>
                  );
                })}

              {/* GIS Layer: All National Capitals */}
              {isSubLayerVisible(activeGisLayers, activeSubLayers, 'admin_country', 'admin_country_capitals') &&
                cameraZoom >= 4 &&
                WORLD_COUNTRIES.filter((c) => c.capital && c.capitalLat !== null && c.capitalLng !== null).map(
                  (c) => (
                    <AdvancedMarker
                      key={`cap-${c.iso3}`}
                      position={{ lat: c.capitalLat!, lng: c.capitalLng! }}
                      title={`Capital: ${c.capital}, ${c.name}`}
                      zIndex={11}
                      onClick={() => {
                        setSelectedGisFeature(null);
                        setSelectedAssetId(null);
                        setSelectedPinId(null);
                        setSelectedWorldCountry(c);
                      }}
                    >
                      <div className="cursor-pointer inline-flex items-center gap-0.5 bg-teal-950/90 hover:bg-teal-800 text-teal-200 text-[7.5px] leading-none font-mono px-1 py-0.5 rounded border border-teal-400/60 shadow whitespace-nowrap">
                        <span className="text-teal-300">★</span>
                        {cameraZoom >= 5 && <span>{c.capital}</span>}
                      </div>
                    </AdvancedMarker>
                  )
                )}

              {/* GIS Layer: Border Tri-Points & Sub-National State Capitals */}
              {GLOBAL_ADMIN_POINTS.filter((p) =>
                p.kind === 'tripoint'
                  ? isSubLayerVisible(activeGisLayers, activeSubLayers, 'admin_country', 'admin_country_tripoints')
                  : isSubLayerVisible(activeGisLayers, activeSubLayers, 'admin_state', 'admin_state_capitals')
              ).map((pt) => (
                <AdvancedMarker
                  key={pt.id}
                  position={{ lat: pt.lat, lng: pt.lng }}
                  title={`${pt.name} (${pt.countries.join(', ')})`}
                  zIndex={13}
                  onClick={() => {
                    setSelectedWorldCountry(null);
                    setSelectedAssetId(null);
                    setSelectedPinId(null);
                    setSelectedGisFeature({
                      id: pt.id,
                      category: pt.kind === 'tripoint' ? 'Border Tri-Point' : 'State Capital',
                      name: pt.name,
                      secondaryLabel: `${pt.region} · ${pt.countries.join(', ')}`,
                      lat: pt.lat,
                      lng: pt.lng,
                      attributes: [
                        { label: 'Region', value: pt.region },
                        { label: 'Countries', value: pt.countries.join(', ') },
                        { label: 'Significance', value: pt.significance },
                      ],
                      source: pt.source,
                    });
                  }}
                >
                  <div
                    className={`cursor-pointer inline-flex items-center gap-0.5 leading-none font-mono rounded border shadow-sm whitespace-nowrap ${
                      cameraZoom <= 3 ? 'px-[2px] py-[1px] text-[7px]' : 'px-1 py-0.5 text-[7.5px]'
                    } ${
                      pt.kind === 'tripoint'
                        ? 'bg-amber-950/90 text-amber-200 border-amber-400/70'
                        : 'bg-slate-800/90 text-slate-200 border-slate-400/70'
                    }`}
                  >
                    <span>{pt.kind === 'tripoint' ? '◈' : '◎'}</span>
                    {cameraZoom >= 4 && <span className="font-semibold">{pt.name.split(' (')[0]}</span>}
                  </div>
                </AdvancedMarker>
              ))}

              {/* GIS Layer: Terrain Peaks, Passes & Ocean Trenches */}
              {GLOBAL_TERRAIN_FEATURES.filter((t) =>
                t.kind === 'peak'
                  ? isSubLayerVisible(activeGisLayers, activeSubLayers, 'terrain_elev', 'terrain_peaks')
                  : t.kind === 'pass'
                  ? isSubLayerVisible(activeGisLayers, activeSubLayers, 'terrain_elev', 'terrain_passes')
                  : isSubLayerVisible(activeGisLayers, activeSubLayers, 'terrain_elev', 'terrain_trenches')
              ).map((t) => (
                <AdvancedMarker
                  key={t.id}
                  position={{ lat: t.lat, lng: t.lng }}
                  title={`${t.name} (${t.elevationM} m)`}
                  zIndex={13}
                  onClick={() => {
                    setSelectedWorldCountry(null);
                    setSelectedAssetId(null);
                    setSelectedPinId(null);
                    setSelectedGisFeature({
                      id: t.id,
                      category: t.kind === 'peak' ? 'Mountain Peak' : t.kind === 'pass' ? 'Mountain Pass' : 'Ocean Trench',
                      name: t.name,
                      secondaryLabel: `${t.range} · ${t.elevationM.toLocaleString()} m`,
                      lat: t.lat,
                      lng: t.lng,
                      attributes: [
                        { label: 'Elevation / Depth', value: `${t.elevationM.toLocaleString()} m` },
                        { label: 'Range / Basin', value: t.range },
                        { label: 'Location', value: t.country },
                        { label: 'Significance', value: t.significance },
                      ],
                      source: t.source,
                    });
                  }}
                >
                  <div
                    className={`cursor-pointer inline-flex items-center gap-0.5 leading-none font-mono rounded border shadow-sm whitespace-nowrap ${
                      cameraZoom <= 3 ? 'px-[2px] py-[1px] text-[7px]' : 'px-1 py-0.5 text-[7.5px]'
                    } ${
                      t.kind === 'trench'
                        ? 'bg-sky-950/92 text-sky-200 border-sky-400/70'
                        : t.kind === 'pass'
                        ? 'bg-yellow-950/92 text-yellow-200 border-yellow-400/70'
                        : 'bg-lime-950/92 text-lime-200 border-lime-400/70'
                    }`}
                  >
                    <span>{t.kind === 'trench' ? '▼' : '▲'}</span>
                    {cameraZoom >= 4 && <span className="font-semibold">{t.name.split(' (')[0]}</span>}
                  </div>
                </AdvancedMarker>
              ))}

              {/* GIS Layer: Intermodal Rail Hubs */}
              {isSubLayerVisible(activeGisLayers, activeSubLayers, 'rail_net', 'rail_hubs') &&
                GLOBAL_RAIL_HUBS.map((rh) => (
                  <AdvancedMarker
                    key={rh.id}
                    position={{ lat: rh.lat, lng: rh.lng }}
                    title={`${rh.name} (${rh.city})`}
                    zIndex={14}
                    onClick={() => {
                      setSelectedWorldCountry(null);
                      setSelectedAssetId(null);
                      setSelectedPinId(null);
                      setSelectedGisFeature({
                        id: rh.id,
                        category: 'Rail Hub',
                        name: rh.name,
                        secondaryLabel: `${rh.city}, ${rh.country}`,
                        lat: rh.lat,
                        lng: rh.lng,
                        attributes: [
                          { label: 'Location', value: `${rh.city}, ${rh.country}` },
                          { label: 'Role', value: rh.role },
                        ],
                        source: rh.source,
                      });
                    }}
                  >
                    <div
                      className={`cursor-pointer inline-flex items-center gap-0.5 bg-emerald-950/92 text-emerald-200 leading-none font-mono rounded border border-emerald-400/70 shadow-sm whitespace-nowrap ${
                        cameraZoom <= 3 ? 'px-[2px] py-[1px] text-[7px]' : 'px-1 py-0.5 text-[7.5px]'
                      }`}
                    >
                      <span>⊞</span>
                      {cameraZoom >= 5 && <span className="font-semibold">{rh.city}</span>}
                    </div>
                  </AdvancedMarker>
                ))}

              {/* GIS Layer: World Rail Stations (All 10 Types — Live Boards + Ref Timetables) */}
              {isSubLayerVisible(activeGisLayers, activeSubLayers, 'rail_net', 'rail_stations_all_types') &&
                WORLD_RAIL_STATIONS.map((st) => {
                  const cat = RAIL_TYPE_BY_ID[st.primaryType];
                  const isSel = selectedRailStation?.id === st.id && railExplorerOpen;
                  return (
                    <AdvancedMarker
                      key={`wrs-m-${st.id}`}
                      position={{ lat: st.lat, lng: st.lng }}
                      title={`${st.name} (${st.code}) — ${cat?.label || st.primaryType}${st.liveFeed ? ' [LIVE BOARD]' : ' [REF SCHEDULE]'}`}
                      zIndex={isSel ? 45 : 18}
                      onClick={() => {
                        setSelectedWorldCountry(null);
                        setSelectedGisFeature(null);
                        setSelectedAssetId(null);
                        setSelectedPinId(null);
                        setAirlineExplorerOpen(false);
                        setSelectedRailStation(st);
                        setRailExplorerOpen(true);
                      }}
                    >
                      <div
                        className={`cursor-pointer inline-flex items-center gap-0.5 rounded border shadow-sm whitespace-nowrap leading-none font-mono ${
                          isSel
                            ? 'bg-emerald-900 text-white border-white px-1.5 py-0.5 text-[8.5px]'
                            : cameraZoom <= 3
                            ? 'bg-[#081221]/92 text-slate-100 border-emerald-400/70 px-[2px] py-[1px] text-[7px]'
                            : 'bg-[#081221]/92 text-slate-100 border-slate-600/90 px-1 py-0.5 text-[7.5px]'
                        }`}
                      >
                        <span
                          className="h-1.5 w-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: cat?.color || '#10B981' }}
                        />
                        {cameraZoom >= 4 && <span className="font-bold">{st.code}</span>}
                        {cameraZoom >= 6 && <span className="text-slate-300 font-sans">{st.name.split(' ')[0]}</span>}
                        {st.liveFeed && cameraZoom >= 5 && (
                          <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shrink-0" title="Live departure API" />
                        )}
                      </div>
                    </AdvancedMarker>
                  );
                })}

              {/* GIS Layer: World Airline Hubs (All 10 Types — Live ADS-B + METAR + Ref Schedules) */}
              {activeGisLayers.includes('airports') &&
                WORLD_AIRLINE_HUBS.map((hub) => {
                  const cat = AIRLINE_TYPE_BY_ID[hub.primaryType];
                  const isSel = selectedAirlineHub?.id === hub.id && airlineExplorerOpen;
                  return (
                    <AdvancedMarker
                      key={`wah-m-${hub.id}`}
                      position={{ lat: hub.lat, lng: hub.lng }}
                      title={`${hub.name} (${hub.iata !== '—' ? `${hub.iata}/` : ''}${hub.icao}) — ${cat?.label || hub.primaryType}`}
                      zIndex={isSel ? 45 : 17}
                      onClick={() => {
                        setSelectedWorldCountry(null);
                        setSelectedGisFeature(null);
                        setSelectedAssetId(null);
                        setSelectedPinId(null);
                        setRailExplorerOpen(false);
                        setSelectedAirlineHub(hub);
                        setAirlineExplorerOpen(true);
                      }}
                    >
                      <div
                        className={`cursor-pointer inline-flex items-center gap-0.5 rounded border shadow-sm whitespace-nowrap leading-none font-mono ${
                          isSel
                            ? 'bg-sky-900 text-white border-white px-1.5 py-0.5 text-[8.5px]'
                            : cameraZoom <= 3
                            ? 'bg-[#081221]/92 text-sky-200 border-sky-400/70 px-[2px] py-[1px] text-[7px]'
                            : 'bg-[#081221]/92 text-sky-100 border-sky-500/60 px-1 py-0.5 text-[7.5px]'
                        }`}
                      >
                        <span
                          className="h-1.5 w-1.5 rounded-full shrink-0"
                          style={{ backgroundColor: cat?.color || '#38BDF8' }}
                        />
                        {cameraZoom >= 4 && <span className="font-bold">{hub.iata !== '—' ? hub.iata : hub.icao}</span>}
                        {cameraZoom >= 7 && <span className="text-slate-300 font-sans">{hub.city}</span>}
                      </div>
                    </AdvancedMarker>
                  );
                })}

              {/* GIS Layer: Strategic World Rivers & Canals */}
              {GLOBAL_STRATEGIC_RIVERS.filter((r) =>
                r.kind === 'canal'
                  ? isSubLayerVisible(activeGisLayers, activeSubLayers, 'rivers_water', 'water_canals')
                  : isSubLayerVisible(activeGisLayers, activeSubLayers, 'rivers_water', 'water_rivers')
              ).map((river) => {
                const midIdx = Math.floor(river.path.length / 2);
                const midPoint = river.path[midIdx] || river.path[0];
                const isSelected = selectedGisFeature?.id === river.id;
                const shortName = river.name.split(' (')[0].split(' – ')[0].replace(/ River| Transit Channel| Maritime Waterway/g, '');
                return (
                  <AdvancedMarker
                    key={river.id}
                    position={midPoint}
                    title={`${river.name} (${river.basin})`}
                    zIndex={isSelected ? 45 : 12}
                    onClick={() => handleSelectRiver(river, midPoint)}
                  >
                    <div
                      className={`cursor-pointer inline-flex items-center gap-0.5 text-white leading-none font-mono rounded-full border shadow-sm whitespace-nowrap ${
                        cameraZoom <= 3 ? 'text-[6.5px] px-1 py-[1px]' : 'text-[8px] px-1.5 py-0.5'
                      } ${
                        river.kind === 'canal'
                          ? 'bg-cyan-700/88 hover:bg-cyan-600 border-cyan-300/75'
                          : 'bg-[#0369A1]/88 hover:bg-[#0284C7] border-sky-300/75'
                      }`}
                    >
                      <span className="font-semibold">{cameraZoom >= 5 ? river.name.split(' (')[0] : shortName}</span>
                    </div>
                  </AdvancedMarker>
                );
              })}

              {/* GIS Layer: Major Lakes & Inland Seas */}
              {isSubLayerVisible(activeGisLayers, activeSubLayers, 'rivers_water', 'water_lakes') &&
                GLOBAL_MAJOR_LAKES.map((lake) => (
                  <AdvancedMarker
                    key={lake.id}
                    position={{ lat: lake.lat, lng: lake.lng }}
                    title={`${lake.name} (${lake.areaKm2.toLocaleString()} km²)`}
                    zIndex={11}
                    onClick={() => {
                      setSelectedWorldCountry(null);
                      setSelectedAssetId(null);
                      setSelectedPinId(null);
                      setSelectedGisFeature({
                        id: lake.id,
                        category: lake.kind === 'inland_sea' ? 'Inland Sea' : 'Lake',
                        name: lake.name,
                        secondaryLabel: `${lake.areaKm2.toLocaleString()} km² · ${lake.countries.join(', ')}`,
                        lat: lake.lat,
                        lng: lake.lng,
                        attributes: [
                          { label: 'Surface Area', value: `${lake.areaKm2.toLocaleString()} km²` },
                          { label: 'Max Depth', value: `${lake.maxDepthM.toLocaleString()} m` },
                          { label: 'Countries', value: lake.countries.join(', ') },
                          { label: 'Significance', value: lake.significance },
                        ],
                        source: lake.source,
                      });
                    }}
                  >
                    <div
                      className={`cursor-pointer inline-flex items-center gap-0.5 bg-sky-950/88 text-sky-200 leading-none font-mono rounded-full border border-sky-400/70 shadow-sm whitespace-nowrap ${
                        cameraZoom <= 3 ? 'px-[2px] py-[1px] text-[7px]' : 'px-1 py-0.5 text-[7.5px]'
                      }`}
                    >
                      <span>≈</span>
                      {cameraZoom >= 4 && <span>{lake.name.split(' (')[0]}</span>}
                    </div>
                  </AdvancedMarker>
                ))}

              {/* GIS Layer: Maritime Chokepoints */}
              {isSubLayerVisible(activeGisLayers, activeSubLayers, 'shipping_lanes', 'ship_chokepoints') &&
                GLOBAL_MARITIME_CHOKEPOINTS.map((chk) => (
                  <AdvancedMarker
                    key={chk.id}
                    position={{ lat: chk.lat, lng: chk.lng }}
                    title={`${chk.name} (${chk.dailyFlow})`}
                    zIndex={16}
                    onClick={() => {
                      setSelectedWorldCountry(null);
                      setSelectedAssetId(null);
                      setSelectedPinId(null);
                      setSelectedGisFeature({
                        id: chk.id,
                        category: 'Maritime Chokepoint',
                        name: chk.name,
                        secondaryLabel: `${chk.region} · ${chk.widthKm}`,
                        lat: chk.lat,
                        lng: chk.lng,
                        attributes: [
                          { label: 'Region', value: chk.region },
                          { label: 'Width', value: chk.widthKm },
                          { label: 'Daily Flow', value: chk.dailyFlow },
                          { label: 'Significance', value: chk.significance },
                        ],
                        source: chk.source,
                      });
                    }}
                  >
                    <div
                      className={`cursor-pointer inline-flex items-center gap-0.5 bg-amber-900/92 hover:bg-amber-800 text-amber-100 leading-none font-mono rounded border border-amber-400/80 shadow-sm whitespace-nowrap ${
                        cameraZoom <= 3 ? 'px-[2px] py-[1px] text-[7px]' : 'px-1 py-0.5 text-[7.5px]'
                      }`}
                    >
                      <span>◆</span>
                      {cameraZoom >= 4 && <span className="font-bold">{chk.name.replace(/Strait of | Route| Chokepoint/g, '')}</span>}
                    </div>
                  </AdvancedMarker>
                ))}

              {/* GIS Layer: Strategic World Airports */}
              {GLOBAL_STRATEGIC_AIRPORTS.filter((apt) =>
                apt.type === 'Cargo Super-Hub'
                  ? isSubLayerVisible(activeGisLayers, activeSubLayers, 'airports', 'air_cargo')
                  : apt.type === 'Strategic Gateway'
                  ? isSubLayerVisible(activeGisLayers, activeSubLayers, 'airports', 'air_gateway')
                  : isSubLayerVisible(activeGisLayers, activeSubLayers, 'airports', 'air_major')
              ).map((apt) => {
                const isSelected = selectedGisFeature?.id === apt.id;
                return (
                  <AdvancedMarker
                    key={apt.id}
                    position={{ lat: apt.lat, lng: apt.lng }}
                    title={`${apt.name} (${apt.icao}/${apt.iata})`}
                    zIndex={isSelected ? 48 : 16}
                    onClick={() => {
                      setSelectedWorldCountry(null);
                      setSelectedGisFeature({
                        id: apt.id,
                        category: 'Airport',
                        name: apt.name,
                        secondaryLabel: `${apt.iata} / ${apt.icao} · ${apt.city}, ${apt.country}`,
                        lat: apt.lat,
                        lng: apt.lng,
                        attributes: [
                          { label: 'IATA / ICAO', value: `${apt.iata} / ${apt.icao}` },
                          { label: 'City & Country', value: `${apt.city}, ${apt.country}` },
                          { label: 'Elevation', value: `${apt.elevationFt} ft (${Math.round(apt.elevationFt * 0.3048)} m)` },
                          { label: 'Runways', value: `${apt.runwayCount} operational` },
                          { label: 'Facility Type', value: apt.type },
                        ],
                        source: apt.source,
                      });
                      setSelectedAssetId(null);
                      setSelectedPinId(null);
                    }}
                  >
                    <div
                      className={`cursor-pointer inline-flex items-center gap-0.5 bg-[#0F172A]/90 hover:bg-sky-950 text-sky-200 hover:text-white leading-none font-mono rounded border border-sky-400/75 shadow-sm whitespace-nowrap ${
                        cameraZoom <= 3 ? 'px-[2px] py-[1px] text-[7px]' : 'px-1 py-0.5 text-[8px]'
                      }`}
                    >
                      <span className="text-sky-400 font-bold">✈</span>
                      {cameraZoom >= 4 && <span className="font-bold tracking-tight">{apt.iata}</span>}
                      {cameraZoom >= 7 && (
                        <span className="text-[7.5px] text-slate-300 ml-0.5">{apt.city}</span>
                      )}
                    </div>
                  </AdvancedMarker>
                );
              })}

              {/* GIS Layer: Commercial Seaports & Terminals */}
              {GLOBAL_STRATEGIC_SEAPORTS.filter((port) =>
                port.category === 'Liquid Bulk / LNG'
                  ? isSubLayerVisible(activeGisLayers, activeSubLayers, 'maritime_ports', 'port_bulk_lng')
                  : port.category === 'Strategic Chokepoint Port'
                  ? isSubLayerVisible(activeGisLayers, activeSubLayers, 'maritime_ports', 'port_chokepoint')
                  : isSubLayerVisible(activeGisLayers, activeSubLayers, 'maritime_ports', 'port_container')
              ).map((port) => {
                const isSelected = selectedGisFeature?.id === port.id;
                return (
                  <AdvancedMarker
                    key={port.id}
                    position={{ lat: port.lat, lng: port.lng }}
                    title={`${port.name} (${port.unlocode})`}
                    zIndex={isSelected ? 48 : 15}
                    onClick={() => {
                      setSelectedWorldCountry(null);
                      setSelectedGisFeature({
                        id: port.id,
                        category: 'Seaport',
                        name: port.name,
                        secondaryLabel: `${port.unlocode} · ${port.city}, ${port.country}`,
                        lat: port.lat,
                        lng: port.lng,
                        attributes: [
                          { label: 'UN/LOCODE', value: port.unlocode },
                          { label: 'Annual Volume', value: `${port.annualTeuMillions}M TEU` },
                          { label: 'Classification', value: port.category },
                          { label: 'Location', value: `${port.city}, ${port.country}` },
                        ],
                        source: port.source,
                      });
                      setSelectedAssetId(null);
                      setSelectedPinId(null);
                    }}
                  >
                    <div
                      className={`cursor-pointer inline-flex items-center gap-0.5 bg-[#064E3B]/90 hover:bg-[#047857] text-emerald-100 leading-none font-mono rounded border border-emerald-400/75 shadow-sm whitespace-nowrap ${
                        cameraZoom <= 3 ? 'px-[2px] py-[1px] text-[7px]' : 'px-1 py-0.5 text-[8px]'
                      }`}
                    >
                      <span className="text-emerald-300">⚓</span>
                      {cameraZoom >= 4 && (
                        <span className="font-bold">{cameraZoom >= 7 ? port.unlocode : port.unlocode.slice(2)}</span>
                      )}
                    </div>
                  </AdvancedMarker>
                );
              })}

              {/* GIS Layer: Critical Infrastructure (Cables CLS, Spaceports, Bridges, IXP/Desal) */}
              {GLOBAL_CRITICAL_INFRA.filter((ci) =>
                ci.kind === 'cable_landing'
                  ? isSubLayerVisible(activeGisLayers, activeSubLayers, 'infra_public', 'infra_cables')
                  : ci.kind === 'spaceport'
                  ? isSubLayerVisible(activeGisLayers, activeSubLayers, 'infra_public', 'infra_spaceports')
                  : ci.kind === 'bridge_tunnel'
                  ? isSubLayerVisible(activeGisLayers, activeSubLayers, 'infra_public', 'infra_bridges')
                  : isSubLayerVisible(activeGisLayers, activeSubLayers, 'infra_public', 'infra_ixp_desal')
              ).map((ci) => (
                <AdvancedMarker
                  key={ci.id}
                  position={{ lat: ci.lat, lng: ci.lng }}
                  title={`${ci.name} (${ci.city})`}
                  zIndex={14}
                  onClick={() => {
                    setSelectedWorldCountry(null);
                    setSelectedAssetId(null);
                    setSelectedPinId(null);
                    setSelectedGisFeature({
                      id: ci.id,
                      category:
                        ci.kind === 'cable_landing'
                          ? 'Subsea Cable CLS'
                          : ci.kind === 'spaceport'
                          ? 'Spaceport'
                          : ci.kind === 'bridge_tunnel'
                          ? 'Bridge / Tunnel'
                          : 'IXP / Desalination',
                      name: ci.name,
                      secondaryLabel: `${ci.city}, ${ci.country}`,
                      lat: ci.lat,
                      lng: ci.lng,
                      attributes: [
                        { label: 'Location', value: `${ci.city}, ${ci.country}` },
                        { label: 'Specification', value: ci.capacityOrSpec },
                      ],
                      source: ci.source,
                    });
                  }}
                >
                  <div
                    className={`cursor-pointer inline-flex items-center gap-0.5 leading-none font-mono rounded border shadow-sm whitespace-nowrap ${
                      cameraZoom <= 3 ? 'px-[2px] py-[1px] text-[7px]' : 'px-1 py-0.5 text-[7.5px]'
                    } ${
                      ci.kind === 'spaceport'
                        ? 'bg-purple-950/90 text-purple-200 border-purple-400/75'
                        : ci.kind === 'cable_landing'
                        ? 'bg-cyan-950/90 text-cyan-200 border-cyan-400/75'
                        : 'bg-slate-800/90 text-cyan-100 border-slate-400/75'
                    }`}
                  >
                    <span>
                      {ci.kind === 'spaceport'
                        ? '🚀'
                        : ci.kind === 'cable_landing'
                        ? '⌁'
                        : ci.kind === 'bridge_tunnel'
                        ? '⌒'
                        : '⌗'}
                    </span>
                    {cameraZoom >= 5 && <span className="font-semibold">{ci.city}</span>}
                  </div>
                </AdvancedMarker>
              ))}

              {/* GIS Layer: Energy & Power Grid Sites */}
              {GLOBAL_ENERGY_SITES.filter((site) =>
                site.type === 'Nuclear Generation'
                  ? isSubLayerVisible(activeGisLayers, activeSubLayers, 'energy_grid', 'energy_nuclear')
                  : site.type === 'LNG Liquefaction / Import'
                  ? isSubLayerVisible(activeGisLayers, activeSubLayers, 'energy_grid', 'energy_lng')
                  : site.type === 'Refinery & Petrochemical'
                  ? isSubLayerVisible(activeGisLayers, activeSubLayers, 'energy_grid', 'energy_refinery')
                  : site.type === 'Renewable Mega-Park'
                  ? isSubLayerVisible(activeGisLayers, activeSubLayers, 'energy_grid', 'energy_renewables')
                  : isSubLayerVisible(activeGisLayers, activeSubLayers, 'energy_grid', 'energy_pipelines')
              ).map((site) => {
                const isSelected = selectedGisFeature?.id === site.id;
                const shortSite = site.name.split(' ')[0];
                return (
                  <AdvancedMarker
                    key={site.id}
                    position={{ lat: site.lat, lng: site.lng }}
                    title={`${site.name} (${site.type})`}
                    zIndex={isSelected ? 48 : 14}
                    onClick={() => {
                      setSelectedWorldCountry(null);
                      setSelectedGisFeature({
                        id: site.id,
                        category: 'Energy Site',
                        name: site.name,
                        secondaryLabel: `${site.type} · ${site.country}`,
                        lat: site.lat,
                        lng: site.lng,
                        attributes: [
                          { label: 'Facility Type', value: site.type },
                          { label: 'Capacity / Output', value: site.capacity },
                          { label: 'Jurisdiction', value: site.country },
                        ],
                        source: site.source,
                      });
                      setSelectedAssetId(null);
                      setSelectedPinId(null);
                    }}
                  >
                    <div
                      className={`cursor-pointer inline-flex items-center gap-0.5 bg-[#78350F]/90 hover:bg-[#B45309] text-amber-100 leading-none font-mono rounded border border-amber-400/75 shadow-sm whitespace-nowrap ${
                        cameraZoom <= 3 ? 'px-[2px] py-[1px] text-[7px]' : 'px-1 py-0.5 text-[8px]'
                      }`}
                    >
                      <span className="text-amber-300">
                        {site.type === 'Nuclear Generation' ? '☢' : site.type === 'Renewable Mega-Park' ? '☀' : '⚡'}
                      </span>
                      {cameraZoom >= 5 && <span className="font-bold">{shortSite}</span>}
                    </div>
                  </AdvancedMarker>
                );
              })}

              {/* GIS Layer: Dams, Reservoirs & Storm Barriers */}
              {GLOBAL_STRATEGIC_DAMS.filter((dam) =>
                dam.category === 'mega_hydro'
                  ? isSubLayerVisible(activeGisLayers, activeSubLayers, 'dams_reservoirs', 'dam_mega_hydro')
                  : dam.category === 'coastal_barrier'
                  ? isSubLayerVisible(activeGisLayers, activeSubLayers, 'dams_reservoirs', 'dam_barriers')
                  : isSubLayerVisible(activeGisLayers, activeSubLayers, 'dams_reservoirs', 'dam_water_storage')
              ).map((dam) => {
                const isSelected = selectedGisFeature?.id === dam.id;
                const shortDam = dam.name.includes('GERD')
                  ? 'GERD'
                  : dam.name.includes('Three Gorges')
                  ? '3 Gorges'
                  : dam.name.includes('Tala')
                  ? 'Tala'
                  : dam.name.includes('Afsluitdijk')
                  ? 'Afsluitdijk'
                  : dam.name.split(' (')[0].replace(/ Dam| High| Storm Barrier| Storm Enclosure/g, '');
                return (
                  <AdvancedMarker
                    key={dam.id}
                    position={{ lat: dam.lat, lng: dam.lng }}
                    title={`${dam.name} (${dam.river})`}
                    zIndex={isSelected ? 48 : 14}
                    onClick={() => {
                      setSelectedWorldCountry(null);
                      setSelectedGisFeature({
                        id: dam.id,
                        category: dam.category === 'coastal_barrier' ? 'Storm Barrier' : 'Dam & Reservoir',
                        name: dam.name,
                        secondaryLabel: `${dam.river} · ${dam.country}`,
                        lat: dam.lat,
                        lng: dam.lng,
                        attributes: [
                          { label: 'River / Sea', value: dam.river },
                          {
                            label: 'Installed Capacity',
                            value:
                              dam.installedCapacityMw > 0
                                ? `${dam.installedCapacityMw.toLocaleString()} MW`
                                : 'Coastal Storm Barrier',
                          },
                          { label: 'Reservoir Volume', value: `${dam.reservoirVolumeKm3} km³` },
                          { label: 'Country', value: dam.country },
                        ],
                        source: dam.source,
                      });
                      setSelectedAssetId(null);
                      setSelectedPinId(null);
                    }}
                  >
                    <div
                      className={`cursor-pointer inline-flex items-center gap-0.5 bg-[#1E1B4B]/90 hover:bg-[#312E81] text-indigo-100 leading-none font-mono rounded border border-indigo-400/75 shadow-sm whitespace-nowrap ${
                        cameraZoom <= 3 ? 'px-[2px] py-[1px] text-[7px]' : 'px-1 py-0.5 text-[8px]'
                      }`}
                    >
                      <span className="text-indigo-300">⏣</span>
                      {cameraZoom >= 4 && (
                        <span className="font-bold">{cameraZoom >= 6 ? dam.name.split(' (')[0] : shortDam}</span>
                      )}
                    </div>
                  </AdvancedMarker>
                );
              })}

              {/* GIS Layer: Diplomatic & Multilateral Headquarters */}
              {GLOBAL_DIPLOMATIC_SITES.filter((d) =>
                d.kind === 'un_multilateral'
                  ? isSubLayerVisible(activeGisLayers, activeSubLayers, 'diplomatic', 'dip_un_intl')
                  : isSubLayerVisible(activeGisLayers, activeSubLayers, 'diplomatic', 'dip_regional')
              ).map((d) => (
                <AdvancedMarker
                  key={d.id}
                  position={{ lat: d.lat, lng: d.lng }}
                  title={`${d.name} (${d.acronym})`}
                  zIndex={14}
                  onClick={() => {
                    setSelectedWorldCountry(null);
                    setSelectedAssetId(null);
                    setSelectedPinId(null);
                    setSelectedGisFeature({
                      id: d.id,
                      category: 'Diplomatic HQ',
                      name: d.name,
                      secondaryLabel: `${d.acronym} · ${d.city}, ${d.country}`,
                      lat: d.lat,
                      lng: d.lng,
                      attributes: [
                        { label: 'Acronym', value: d.acronym },
                        { label: 'Location', value: `${d.city}, ${d.country}` },
                        { label: 'Mandate', value: d.mandate },
                      ],
                      source: d.source,
                    });
                  }}
                >
                  <div
                    className={`cursor-pointer inline-flex items-center gap-0.5 bg-blue-950/90 hover:bg-blue-800 text-blue-100 leading-none font-mono rounded border border-blue-400/75 shadow-sm whitespace-nowrap ${
                      cameraZoom <= 3 ? 'px-[2px] py-[1px] text-[7px]' : 'px-1 py-0.5 text-[7.5px]'
                    }`}
                  >
                    <span>🏛</span>
                    {cameraZoom >= 4 && <span className="font-bold">{d.acronym}</span>}
                  </div>
                </AdvancedMarker>
              ))}

              {/* GIS Layer: Industrial, Semiconductor, Aerospace & Tech Sites */}
              {GLOBAL_INDUSTRIAL_SITES.filter((f) =>
                f.kind === 'semiconductor'
                  ? isSubLayerVisible(activeGisLayers, activeSubLayers, 'facilities', 'fac_semis')
                  : f.kind === 'aerospace'
                  ? isSubLayerVisible(activeGisLayers, activeSubLayers, 'facilities', 'fac_aero')
                  : isSubLayerVisible(activeGisLayers, activeSubLayers, 'facilities', 'fac_mfg_logistics')
              ).map((f) => (
                <AdvancedMarker
                  key={f.id}
                  position={{ lat: f.lat, lng: f.lng }}
                  title={`${f.name} (${f.city})`}
                  zIndex={13}
                  onClick={() => {
                    setSelectedWorldCountry(null);
                    setSelectedAssetId(null);
                    setSelectedPinId(null);
                    setSelectedGisFeature({
                      id: f.id,
                      category:
                        f.kind === 'semiconductor'
                          ? 'Semiconductor Hub'
                          : f.kind === 'aerospace'
                          ? 'Aerospace Plant'
                          : 'Tech / Logistics',
                      name: f.name,
                      secondaryLabel: `${f.city}, ${f.country}`,
                      lat: f.lat,
                      lng: f.lng,
                      attributes: [
                        { label: 'Location', value: `${f.city}, ${f.country}` },
                        { label: 'Specialty', value: f.specialty },
                      ],
                      source: f.source,
                    });
                  }}
                >
                  <div
                    className={`cursor-pointer inline-flex items-center gap-0.5 bg-fuchsia-950/90 hover:bg-fuchsia-800 text-fuchsia-100 leading-none font-mono rounded border border-fuchsia-400/75 shadow-sm whitespace-nowrap ${
                      cameraZoom <= 3 ? 'px-[2px] py-[1px] text-[7px]' : 'px-1 py-0.5 text-[7.5px]'
                    }`}
                  >
                    <span>{f.kind === 'semiconductor' ? '▣' : f.kind === 'aerospace' ? '◇' : '⬢'}</span>
                    {cameraZoom >= 5 && <span className="font-semibold">{f.name.split(' ')[0]}</span>}
                  </div>
                </AdvancedMarker>
              ))}

              {/* GIS Layer: Change Detection Multi-Date Satellite Benchmarks */}
              {GLOBAL_CHANGE_DETECTION_SITES.filter((ch) =>
                ch.kind === 'coastal_reclamation'
                  ? isSubLayerVisible(activeGisLayers, activeSubLayers, 'change_detect', 'chg_coastal')
                  : ch.kind === 'hydro_environmental'
                  ? isSubLayerVisible(activeGisLayers, activeSubLayers, 'change_detect', 'chg_hydro_env')
                  : isSubLayerVisible(activeGisLayers, activeSubLayers, 'change_detect', 'chg_urban_mega')
              ).map((ch) => (
                <AdvancedMarker
                  key={ch.id}
                  position={{ lat: ch.lat, lng: ch.lng }}
                  title={`${ch.name} (${ch.baselineYear}→${ch.comparisonYear})`}
                  zIndex={13}
                  onClick={() => {
                    setSelectedWorldCountry(null);
                    setSelectedAssetId(null);
                    setSelectedPinId(null);
                    setSelectedGisFeature({
                      id: ch.id,
                      category: 'Change Benchmark',
                      name: ch.name,
                      secondaryLabel: `${ch.baselineYear}→${ch.comparisonYear} · ${ch.country}`,
                      lat: ch.lat,
                      lng: ch.lng,
                      attributes: [
                        { label: 'Window', value: `${ch.baselineYear} → ${ch.comparisonYear}` },
                        { label: 'Country', value: ch.country },
                        { label: 'Observed Delta', value: ch.observedChange },
                      ],
                      source: ch.source,
                    });
                  }}
                >
                  <div
                    className={`cursor-pointer inline-flex items-center gap-0.5 bg-rose-950/90 hover:bg-rose-800 text-rose-100 leading-none font-mono rounded border border-rose-400/75 shadow-sm whitespace-nowrap ${
                      cameraZoom <= 3 ? 'px-[2px] py-[1px] text-[7px]' : 'px-1 py-0.5 text-[7.5px]'
                    }`}
                  >
                    <span>Δ</span>
                    {cameraZoom >= 5 && <span className="font-semibold">{ch.name.split(' ')[0]}</span>}
                  </div>
                </AdvancedMarker>
              ))}

              {visiblePins.map((pin) => (
                <AdvancedMarker
                  key={pin.id}
                  position={{ lat: pin.lat, lng: pin.lng }}
                  title={pin.title}
                  onClick={() => setSelectedPinId(pin.id)}
                >
                  <Pin
                    background={CATEGORY_COLORS[pin.category]}
                    borderColor="#FFFFFF"
                    glyphColor="#FFFFFF"
                  />
                </AdvancedMarker>
              ))}

              {selectedPin && (
                <InfoWindow
                  position={{ lat: selectedPin.lat, lng: selectedPin.lng }}
                  pixelOffset={[0, -36]}
                  onCloseClick={() => setSelectedPinId(null)}
                >
                  <div className="max-w-[240px] p-0.5 text-slate-900 space-y-1.5">
                    <div>
                      <p className="text-sm font-semibold leading-snug">{selectedPin.title}</p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {selectedPin.category} · {selectedPin.confidence}
                      </p>
                    </div>
                    <p className="font-mono text-[11px] text-slate-600 tabular-nums">
                      {selectedPin.lat.toFixed(5)}, {selectedPin.lng.toFixed(5)}
                    </p>
                    <p className="text-xs text-slate-700 leading-relaxed">
                      {selectedPin.notes}
                    </p>
                    <a
                      href={buildGoogleEarthUrl(selectedPin.lat, selectedPin.lng, {
                        distanceMeters: 1500,
                        headingDeg: cameraHeading,
                        tiltDeg: 55,
                      })}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#0F4C5C] hover:underline pt-1"
                    >
                      <Globe2 className="h-3 w-3" />
                      Inspect 3D in Google Earth
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </InfoWindow>
              )}

              {/* InfoWindow for Selected GIS Feature (Rivers, Airports, Seaports, Energy, Dams) */}
              {selectedGisFeature && (
                <InfoWindow
                  position={{ lat: selectedGisFeature.lat, lng: selectedGisFeature.lng }}
                  pixelOffset={[0, -28]}
                  onCloseClick={() => setSelectedGisFeature(null)}
                >
                  <div className="max-w-[280px] p-1 text-slate-900 space-y-2 font-sans">
                    <div className="flex items-center justify-between border-b pb-1">
                      <span className="text-[10px] uppercase font-bold tracking-wider text-sky-700 bg-sky-50 px-1.5 py-0.5 rounded border border-sky-200">
                        {selectedGisFeature.category}
                      </span>
                      <span className="text-[10px] text-slate-500 font-mono">
                        {formatCoordPair(selectedGisFeature.lat, selectedGisFeature.lng)}
                      </span>
                    </div>

                    <div>
                      <h4 className="font-bold text-xs text-slate-900 leading-snug">
                        {selectedGisFeature.name}
                      </h4>
                      {selectedGisFeature.secondaryLabel && (
                        <p className="text-[11px] text-slate-600 mt-0.5">
                          {selectedGisFeature.secondaryLabel}
                        </p>
                      )}
                    </div>

                    <div className="bg-slate-50 border border-slate-200 rounded p-1.5 text-[10px] space-y-1">
                      {selectedGisFeature.attributes.map((attr, i) => (
                        <div key={i} className="flex justify-between gap-2">
                          <span className="text-slate-500 font-medium">{attr.label}:</span>
                          <span className="text-slate-800 font-semibold text-right">{attr.value}</span>
                        </div>
                      ))}
                    </div>

                    <div className="text-[9px] text-slate-500 border-t pt-1">
                      <span className="font-semibold text-slate-600">Source: </span>
                      {selectedGisFeature.source}
                    </div>

                    <div className="flex items-center gap-1.5 pt-0.5">
                      <button
                        type="button"
                        onClick={() => {
                          const catMap: Record<string, MapPinCategory> = {
                            River: 'Environment',
                            'Strategic Canal': 'Maritime',
                            Lake: 'Environment',
                            'Inland Sea': 'Environment',
                            Airport: 'Aviation',
                            Seaport: 'Maritime',
                            'Maritime Chokepoint': 'Maritime',
                            'Energy Site': 'Energy',
                            'Strategic Pipeline': 'Energy',
                            'Dam & Reservoir': 'Environment',
                            'Storm Barrier': 'Infrastructure',
                            'Highway Corridor': 'Infrastructure',
                            'Rail Hub': 'Infrastructure',
                            'Subsea Cable CLS': 'Infrastructure',
                            'Subsea Fiber Cable': 'Infrastructure',
                            Spaceport: 'Infrastructure',
                            'Bridge / Tunnel': 'Infrastructure',
                            'IXP / Desalination': 'Infrastructure',
                            'Diplomatic HQ': 'Diplomatic',
                            'Semiconductor Hub': 'Facility',
                            'Aerospace Plant': 'Facility',
                            'Tech / Logistics': 'Facility',
                            'Change Benchmark': 'Observation',
                            'Border Tri-Point': 'Observation',
                            'State Capital': 'Diplomatic',
                            Peak: 'Observation',
                            Pass: 'Infrastructure',
                            Trench: 'Maritime',
                          };
                          onAddPin({
                            caseId: caseFilter === 'all' ? activeCaseId : caseFilter,
                            title: selectedGisFeature.name,
                            category: catMap[selectedGisFeature.category] || 'Observation',
                            lat: selectedGisFeature.lat,
                            lng: selectedGisFeature.lng,
                            notes: `${selectedGisFeature.category} · ${
                              selectedGisFeature.secondaryLabel || ''
                            }. Source: ${selectedGisFeature.source}`,
                            confidence: 'Verified',
                          });
                          onNotify(`Saved ${selectedGisFeature.name} as Case Pin`);
                          setSelectedGisFeature(null);
                        }}
                        className="flex-1 py-1 px-2 rounded bg-sky-700 hover:bg-sky-800 text-white text-[10px] font-semibold text-center shadow-sm"
                      >
                        + Add to Case Pins
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedGisFeature(null)}
                        className="py-1 px-2 rounded bg-slate-200 hover:bg-slate-300 text-slate-700 text-[10px] font-semibold"
                      >
                        Close
                      </button>
                    </div>
                  </div>
                </InfoWindow>
              )}
            </GoogleMap>
            {opticMode !== 'standard' && (
              <div
                aria-hidden="true"
                className={`pointer-events-none absolute inset-0 z-[5] ${getOpticSpec(opticMode).overlayClass}`}
              />
            )}
          </div>
        )}

        {/* Upgraded Telemetry Command HUD */}
        {showTrackingHud && (
          <TelemetryHud
            assets={realtimeAssets}
            filteredAssets={filteredRealtimeAssets}
            selectedAsset={selectedAsset}
            cameraCenter={cameraCenter}
            trackLock={trackLock}
            liveCounts={liveCounts}
            liveFeedStatus={liveFeedStatus}
            liveTrackLoading={liveTrackLoading}
            liveEarthquakeCount={liveEarthquakes.length}
            satelliteFeedLabel={getSatelliteFeedMeta(satelliteFeed).shortLabel}
            isGpsTracking={isGpsTracking}
            gpsAccuracy={gpsPosition?.accuracy ?? null}
            followGps={followGps}
            visibility={assetVisibility}
            routeMode={routeMode}
            filters={telemetryFilters}
            domainFocus={assetDomainFilter}
            scopeFilter={scopeFilter}
            showRailLines={showRailLines}
            onChangeVisibility={setAssetVisibility}
            onChangeRouteMode={setRouteMode}
            onChangeFilters={setTelemetryFilters}
            onChangeDomainFocus={setAssetDomainFilter}
            onChangeScopeFilter={setScopeFilter}
            onToggleRailLines={toggleRailLines}
            onSelectAsset={(asset, shouldFocus) => {
              setSelectedAssetId(asset.id);
              setSelectedPinId(null);
              if (shouldFocus) {
                focusCoords(asset.lat, asset.lng, asset.type === 'Satellite' ? 4 : asset.type === 'Submarine' ? 5 : 8);
              }
            }}
            onToggleTrackLock={() => setTrackLock((v) => !v)}
            onEnrichAssets={handleEnrichAssets}
            onScanViewport={(coords) => {
              const targetLat = coords?.lat ?? cameraCenter.lat;
              const targetLng = coords?.lng ?? cameraCenter.lng;
              if (coords) {
                focusCoords(targetLat, targetLng, 6);
              }
              void fetchVerifiedLiveTracks({
                viewport: { lat: targetLat, lng: targetLng, dist: coords?.dist ?? 250 },
              });
            }}
            onRefreshAll={() => void fetchVerifiedLiveTracks()}
            onToggleFollowGps={() => setFollowGps((f) => !f)}
            onCenterTarget={() => {
              if (selectedAsset) {
                focusCoords(selectedAsset.lat, selectedAsset.lng, selectedAsset.type === 'Satellite' ? 4 : 10);
              } else if (gpsPosition) {
                focusCoords(gpsPosition.lat, gpsPosition.lng, 14);
              } else {
                onNotify('Select an asset to focus.');
              }
            }}
            onPinAsset={(asset) => {
              setPinTitle(`${asset.callsign} (${asset.organization || asset.type})`);
              setPinCategory(asset.type === 'Airborne' ? 'Aviation' : asset.type === 'Vessel' ? 'Maritime' : 'Observation');
              setPinLat(asset.lat.toFixed(5));
              setPinLng(asset.lng.toFixed(5));
              setPinNotes(asset.mission);
              setPanelCollapsed(false);
              setShowPinForm(true);
              onNotify(`Prepared pin for ${asset.callsign}.`);
            }}
            onClose={() => setShowTrackingHud(false)}
            onNotify={onNotify}
          />
        )}

        {/* Smooth Floating GPS Live Dock */}
        {isGpsTracking && !gotham3dMode && (
          <div className="absolute bottom-14 left-3 z-20 bg-[#0B1220]/95 backdrop-blur-md border border-sky-500/40 rounded-xl shadow-xl px-3 py-2 text-[10px] font-mono text-slate-200 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 text-sky-300 font-bold">
              <span className="h-2 w-2 rounded-full bg-sky-400 animate-pulse" />
              {gpsStatusLabel === 'locked'
                ? `GPS LOCK ±${Math.round(gpsPosition?.accuracy ?? 0)}m`
                : gpsStatusLabel === 'network'
                  ? 'NETWORK LOC…'
                  : 'GPS LOCK…'}
            </span>
            {gpsPosition && (
              <>
                <span className="text-slate-500">|</span>
                <span>{gpsPosition.speedKnots ?? 0} kt</span>
                <span className="text-slate-500">|</span>
                <span>Trail {gpsDistanceKm.toFixed(2)} km</span>
                <button
                  type="button"
                  onClick={() => focusCoords(gpsPosition.lat, gpsPosition.lng, 15)}
                  className="px-2 py-0.5 rounded bg-sky-600 hover:bg-sky-500 text-white font-semibold"
                >
                  Recenter
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPinLat(gpsPosition.lat.toFixed(5));
                    setPinLng(gpsPosition.lng.toFixed(5));
                    setPinTitle('GPS Field Fix');
                    setPanelCollapsed(false);
                    setShowPinForm(true);
                  }}
                  className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-teal-300"
                >
                  Pin Here
                </button>
                {gpsTrail.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      setGpsTrail([{ lat: gpsPosition.lat, lng: gpsPosition.lng }]);
                      setGpsDistanceKm(0);
                    }}
                    className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-300"
                  >
                    Clear Trail
                  </button>
                )}
              </>
            )}
          </div>
        )}

        {/* Executive Bottom Coordinate & Telemetry Readout Bar */}
        <div className={`${gotham3dMode || geotemporalOpen ? 'hidden' : 'hidden sm:flex'} items-center gap-2.5 px-3.5 py-2 bg-[#0B1220]/94 backdrop-blur-md border border-[#1E293B] rounded-xl shadow-lg text-[11px] font-mono text-slate-200 tabular-nums absolute bottom-3 left-3 z-20`}>
          <button
            type="button"
            onClick={() => {
              const coord = `${cameraCenter.lat.toFixed(5)}, ${cameraCenter.lng.toFixed(5)}`;
              void navigator.clipboard?.writeText(coord).catch(() => {});
              onNotify(`Copied coordinates: ${coord}`);
            }}
            title="Click to copy decimal coordinates"
            className="hover:text-teal-300 transition-colors cursor-pointer flex items-center gap-1.5"
          >
            <span>{decimalToDMS(cameraCenter.lat, 'lat')}</span>
            <span className="text-slate-600">|</span>
            <span>{decimalToDMS(cameraCenter.lng, 'lng')}</span>
          </button>
          <span className="text-slate-600">|</span>
          <button
            type="button"
            onClick={() => {
              const grid = toGridLocator(cameraCenter.lat, cameraCenter.lng);
              void navigator.clipboard?.writeText(grid).catch(() => {});
              onNotify(`Copied Maidenhead grid locator: ${grid}`);
            }}
            title="Click to copy grid locator"
            className="text-teal-300 hover:text-teal-200 transition-colors cursor-pointer"
          >
            Grid {toGridLocator(cameraCenter.lat, cameraCenter.lng)}
          </button>
          <span className="text-slate-600">|</span>
          <span className="text-slate-300">
            {pins.length} pins · {realtimeAssets.length} live
          </span>
          <span className="text-slate-600">|</span>
          <span>Z{cameraZoom} · T{cameraTilt}° · H{cameraHeading}°</span>
          {(cameraTilt !== 0 || cameraHeading !== 0) && (
            <>
              <span className="text-slate-600">|</span>
              <button
                type="button"
                onClick={() => {
                  focusCoords(cameraCenter.lat, cameraCenter.lng, cameraZoom, 0, 0);
                  onNotify('Camera reset to flat 2D North-Up.');
                }}
                className="text-amber-300 hover:text-amber-200 font-semibold transition-colors"
                title="Reset tilt and heading to North-Up"
              >
                Reset North
              </button>
            </>
          )}
        </div>

        {/* Full Live Country Dossier Panel (all 250 countries & territories) */}
        {selectedWorldCountry && (
          <WorldCountryDetailPanel
            country={selectedWorldCountry}
            onClose={() => setSelectedWorldCountry(null)}
            onSelectBorderCountry={(nb) => {
              setSelectedWorldCountry(nb);
              setCameraCenter({ lat: nb.lat, lng: nb.lng });
              setCameraZoom(5);
            }}
            onAddToPins={(c) => {
              onAddPin({
                caseId: caseFilter === 'all' ? activeCaseId : caseFilter,
                title: `${c.flag ? `${c.flag} ` : ''}${c.name} (${c.iso3})`,
                category: 'Diplomatic',
                lat: c.capitalLat ?? c.lat,
                lng: c.capitalLng ?? c.lng,
                notes: `${c.officialName}. Capital: ${c.capital || '—'}. Region: ${c.subregion || c.region}. Area: ${c.areaKm2.toLocaleString()} km². Currencies: ${c.currencies.join(', ')}. Sources: mledoze/countries + World Bank Open Data API.`,
                confidence: 'Verified',
              });
              onNotify(`Saved ${c.name} dossier pin to case.`);
            }}
          />
        )}

        {/* World Rail Explorer: All 10 Rail Types, Live Keyless Station Boards & OSM Scanner */}
        {railExplorerOpen && (
          <WorldRailExplorerPanel
            selectedStation={selectedRailStation}
            mapCenter={cameraCenter}
            onSelectStation={(st) => setSelectedRailStation(st)}
            onFocusCoords={(lat, lng, z) => {
              setCameraCenter({ lat, lng });
              if (z) setCameraZoom(z);
            }}
            onClose={() => setRailExplorerOpen(false)}
            onNotify={onNotify}
          />
        )}

        {/* World Airline Explorer: All 10 Airline Types, Live ADS-B Radar + METAR & OSM Scanner */}
        {airlineExplorerOpen && (
          <WorldAirlineExplorerPanel
            selectedHub={selectedAirlineHub}
            mapCenter={cameraCenter}
            onSelectHub={(hub) => setSelectedAirlineHub(hub)}
            onFocusCoords={(lat, lng, z) => {
              setCameraCenter({ lat, lng });
              if (z) setCameraZoom(z);
            }}
            onClose={() => setAirlineExplorerOpen(false)}
            onNotify={onNotify}
          />
        )}
        {/* Drag-and-Drop Ontology Workbench */}
        <OntologyDropDrawer
          open={showOntologyDrawer}
          entities={effectiveEntities}
          links={effectiveLinks}
          spatialEdges={spatialEdges}
          pins={visiblePins}
          cameraCenter={cameraCenter}
          sessionSandboxMode={!canEditDirectly}
          onClose={() => setShowOntologyDrawer(false)}
          onDragStartPayload={(p) => {
            activeDragPayloadRef.current = p;
          }}
          onPlaceAtCenter={(payload) => handlePlaceOntologyPayload(payload, cameraCenter)}
          onLinkEntities={handleLinkOntologyEntities}
          onDropArchetypeOnEntity={handleDropArchetypeOnEntity}
          onDeleteEntity={handleDeleteOntologyEntity}
          onDeleteLink={handleDeleteOntologyLink}
          onFocusCoords={(lat, lng, z) => focusCoords(lat, lng, z ?? 8)}
        />

        {/* Built-in Geotemporal Time-Slider & Anomaly Detection Bar */}
        <GeotemporalSliderBar
          open={geotemporalOpen}
          mode={geotemporalMode}
          windowStartMs={geotemporalWindowStartMs}
          windowEndMs={geotemporalWindowEndMs}
          cursorMs={geotemporalCursorMs}
          isPlaying={geotemporalPlaying}
          playbackSpeed={geotemporalSpeed}
          anomalies={geotemporalAnomalies}
          selectedAnomalyId={selectedAnomalyId}
          gibsSyncActive={geotemporalGibsSync}
          onClose={() => {
            setGeotemporalPlaying(false);
            setGeotemporalOpen(false);
          }}
          onChangeMode={(nextMode) => {
            setGeotemporalPlaying(false);
            setGeotemporalMode(nextMode);
            setSelectedAnomalyId(null);
            if (nextMode === 'track_72h') {
              setGeotemporalCursorMs(geotemporalAnchorMs - 18 * 3_600_000);
            } else {
              setGeotemporalCursorMs(Date.UTC(2023, 5, 15));
            }
          }}
          onChangeCursorMs={(ms) => setGeotemporalCursorMs(ms)}
          onTogglePlay={() => setGeotemporalPlaying((p) => !p)}
          onCycleSpeed={() =>
            setGeotemporalSpeed((s) => (s === 1 ? 4 : s === 4 ? 12 : 1))
          }
          onResetToPresent={() => {
            setGeotemporalPlaying(false);
            setGeotemporalCursorMs(geotemporalWindowEndMs);
          }}
          onToggleGibsSync={() => {
            const next = !geotemporalGibsSync;
            setGeotemporalGibsSync(next);
            if (next && satelliteFeed === 'none') {
              setSatelliteFeed('nasa-gibs-truecolor');
              onNotify('Enabled NASA GIBS historical imagery sync (Terra MODIS True Color).');
            } else {
              onNotify(
                next
                  ? 'NASA GIBS imagery date synced to time-slider cursor.'
                  : 'NASA GIBS historical date sync disabled.'
              );
            }
          }}
          onSelectAnomaly={(anom) => {
            setSelectedAnomalyId(anom.id);
            setGeotemporalCursorMs(anom.peakMs);
            focusCoords(anom.lat, anom.lng, anom.kind === 'vessel_loitering' ? 8 : 10);
            onNotify(`${anom.title}: ${anom.summary}`);
          }}
          onPinAnomaly={(anom) => {
            handlePlaceOntologyPayload(
              {
                kind: 'archetype',
                archetypeId:
                  anom.kind === 'vessel_loitering' ? 'event-anomaly' : 'event-construction',
                label: anom.title,
                group: 'event',
                entityType: 'Event',
                pinCategory: anom.kind === 'vessel_loitering' ? 'Maritime' : 'Observation',
                defaultRelation: 'OBSERVED_AT',
                notes: `${anom.summary} [Source: ${anom.source}]`,
              },
              { lat: anom.lat, lng: anom.lng }
            );
          }}
        />

        {/* Multi-Domain Stack & Tactical Optics Switcher (Space → Air → Maritime → Land/Edge) */}
        <GothamDomainStackBar
          open={showDomainStack}
          onToggleOpen={() => setShowDomainStack((v) => !v)}
          activeDomain={activeDomain}
          onSelectDomain={(dom) => {
            setActiveDomain(dom);
            onNotify(
              dom === 'all'
                ? 'Showing all operational domains.'
                : `Filtered COP to ${dom.replace('_', ' / ')} domain.`
            );
          }}
          opticMode={opticMode}
          onSelectOpticMode={(m) => {
            setOpticMode(m);
            onNotify(`Switched viewport optics to ${getOpticSpec(m).label}.`);
          }}
          showRangeRings={showRangeRings}
          onToggleRangeRings={() => {
            const next = !showRangeRings;
            setShowRangeRings(next);
            onNotify(
              next
                ? aoiCenter
                  ? 'Concentric AOI range rings enabled on locked target.'
                  : 'AOI range rings armed — select a live track, pin, or task order to project rings.'
                : 'AOI range rings hidden.'
            );
          }}
          domainCounts={domainCounts}
          bottomOffsetClass={
            geotemporalOpen
              ? 'bottom-[144px]'
              : gotham3dMode
              ? 'bottom-[142px]'
              : 'bottom-12'
          }
        />

        {/* Autonomous + Human-in-the-Loop Sensor & Asset Tasking Console */}
        <GothamTaskingConsole
          open={showTaskingConsole}
          onClose={() => setShowTaskingConsole(false)}
          bottomOffsetClass={gotham3dMode ? 'bottom-[126px]' : 'bottom-16'}
          orders={taskingOrders}
          rules={taskingRules}
          platforms={availablePlatforms}
          opticMode={opticMode}
          onSelectOpticMode={(m) => {
            setOpticMode(m);
            onNotify(`Switched optics to ${getOpticSpec(m).label}.`);
          }}
          cameraCenter={cameraCenter}
          selectedOrderId={selectedTaskOrderId}
          onSelectOrder={setSelectedTaskOrderId}
          passProgress={passProgress}
          onPassProgressChange={setPassProgress}
          onFocusCoords={(lat, lng, z) => focusCoords(lat, lng, z ?? 7)}
          onTransitionOrder={handleTransitionTaskOrder}
          onToggleRule={(ruleId) => {
            setTaskingRules((prev) =>
              prev.map((r) => (r.id === ruleId ? { ...r, enabled: !r.enabled } : r))
            );
          }}
          onUpdateRuleThreshold={(ruleId, threshold) => {
            setTaskingRules((prev) =>
              prev.map((r) => (r.id === ruleId ? { ...r, threshold } : r))
            );
          }}
          onEvaluateRulesNow={() => runTaskingRuleEvaluation(true)}
          onCreateManualOrder={handleCreateManualTaskOrder}
        />
      </div>
    </div>
  );
}

// Re-export helper so unused warning never fires if needed
export { CURRENT_AGENT_ID };
