import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ChevronDown,
  ChevronUp,
  Compass,
  Crosshair,
  ExternalLink,
  Globe2,
  Map as MapIcon,
  Mountain,
  RotateCcw,
  Ruler,
  Search,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import type { MapPin } from '../types/intel';
import type {
  LiveEarthquakeItem,
  RealTimeAsset,
  SelectedGisFeatureInfo,
} from './MapWorkspace';
import type { GlobalRailCorridor } from '../data/globalRailCatalog';
import {
  GLOBAL_ADMIN_POINTS,
  GLOBAL_CHANGE_DETECTION_SITES,
  GLOBAL_CRITICAL_INFRA,
  GLOBAL_DIPLOMATIC_SITES,
  GLOBAL_ENERGY_SITES,
  GLOBAL_HIGHWAY_CORRIDORS,
  GLOBAL_INDUSTRIAL_SITES,
  GLOBAL_MAJOR_LAKES,
  GLOBAL_MARITIME_CHOKEPOINTS,
  GLOBAL_RAIL_HUBS,
  GLOBAL_STRATEGIC_AIRPORTS,
  GLOBAL_STRATEGIC_DAMS,
  GLOBAL_STRATEGIC_PIPELINES,
  GLOBAL_STRATEGIC_RIVERS,
  GLOBAL_STRATEGIC_SEAPORTS,
  GLOBAL_SUBMARINE_CABLES,
  GLOBAL_TERRAIN_FEATURES,
} from '../data/gisFeatureCatalog';
import { isSubLayerVisible } from '../utils/gisLayerHelpers';
import { WORLD_COUNTRIES, getWorldCountryByIso3, type WorldCountryRecord } from '../data/worldCountries';
import { WORLD_RAIL_STATIONS, RAIL_TYPE_BY_ID, type WorldRailStation } from '../data/globalAllRailTypes';
import { WORLD_AIRLINE_HUBS, AIRLINE_TYPE_BY_ID, type WorldAirlineHub } from '../data/globalAllAirlineTypes';
import {
  GLOBE_RADIUS,
  GOTHAM_CAMERA_PRESETS,
  buildGreatCircleArcPoints,
  buildSurfacePolylinePositions,
  computeScaledAltitudeRadius,
  extractCountryBorderSegments,
  geodesicKm,
  latLngToVec3,
  vec3ToLatLng,
  type WorldBorderGeoJson,
} from '../utils/gothamGlobeMath';
import {
  computeAzimuthDeg,
  computeGeodesicCircleSegments,
  computeSubSolarPoint,
  elevationToSceneRadialOffset,
  formatElevationMeters,
  sampleEquirectangularHeight,
} from '../utils/gaiaTerrainMath';
import {
  buildRegionalHdTerrainPatches,
  loadGlobalTerrariumDem,
  loadReprojectedGlobalBasemapCanvas,
  type GaiaBasemapLayer,
  type GlobalDemDataset,
} from '../utils/gaiaTileLoader';
import { toGridLocator } from '../utils/geo';

type SurfaceMode = 'tactical' | 'satellite' | 'topo' | 'wireframe';

type GothamEntityKind =
  | 'asset'
  | 'country'
  | 'rail_station'
  | 'airline_hub'
  | 'quake'
  | 'pin'
  | 'gis';

interface GothamEntity {
  id: string;
  kind: GothamEntityKind;
  label: string;
  sublabel: string;
  category: string;
  lat: number;
  lng: number;
  headingDeg?: number;
  radius: number;
  surfaceRadius: number;
  color: string;
  source: string;
  details: Array<{ label: string; value: string }>;
  links?: Array<{ lat: number; lng: number; color?: string; lift?: number }>;
  rawAsset?: RealTimeAsset;
  rawCountry?: WorldCountryRecord;
  rawRailStation?: WorldRailStation;
  rawAirlineHub?: WorldAirlineHub;
  rawPin?: MapPin;
  rawGis?: SelectedGisFeatureInfo;
}

interface GaiaTelemetryResponse {
  fetchedAtUtc?: string;
  aircraftCount?: number;
  satelliteCount?: number;
  aircraft?: Array<{
    id: string;
    callsign: string;
    lat: number;
    lng: number;
    heading: number;
    speedKnots: number;
    altitudeFeet: number;
    military: boolean;
    aircraftType: string;
    registration: string;
    squawk: string;
    source: string;
  }>;
  satellites?: Array<{
    id: string;
    name: string;
    noradId: number;
    constellation: string;
    lat: number;
    lng: number;
    altitudeKm: number;
    velocityKms: number;
    inclinationDeg: number;
    orbitTrack: Array<{ lat: number; lng: number }>;
    source: string;
  }>;
}

interface GothamGlobe3DProps {
  assets: RealTimeAsset[];
  pins: MapPin[];
  earthquakes: LiveEarthquakeItem[];
  showEarthquakes: boolean;
  railCorridors: GlobalRailCorridor[];
  activeGisLayers: string[];
  activeSubLayers: string[];
  initialCenter: { lat: number; lng: number };
  ontologyOpen?: boolean;
  geotemporalOpen?: boolean;
  onToggleOntology?: () => void;
  onToggleGeotemporal?: () => void;
  onExitTo2D: (focus?: { lat: number; lng: number; zoom?: number }) => void;
  onSelectAsset: (asset: RealTimeAsset) => void;
  onSelectPin: (pinId: string) => void;
  onSelectWorldCountry: (country: WorldCountryRecord) => void;
  onSelectRailStation: (station: WorldRailStation) => void;
  onSelectAirlineHub: (hub: WorldAirlineHub) => void;
  onSelectGisFeature: (feature: SelectedGisFeatureInfo) => void;
  onNotify?: (msg: string) => void;
}

const _mat4 = new THREE.Matrix4();
const _vec3 = new THREE.Vector3();
const _dirVec = new THREE.Vector3();
const _eastVec = new THREE.Vector3();
const _northVec = new THREE.Vector3();
const _headingDir = new THREE.Vector3();
const _basisMat = new THREE.Matrix4();
const _up = new THREE.Vector3(0, 1, 0);
const _worldNorth = new THREE.Vector3(0, 1, 0);
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _color = new THREE.Color();
const _targetCamPos = new THREE.Vector3();

function assetDomainCode(a: RealTimeAsset): 'FLT' | 'MIL' | 'SEA' | 'SUB' | 'SAT' | 'TRN' | 'REF' {
  if (a.type === 'Satellite') return 'SAT';
  if (a.type === 'Train') return 'TRN';
  if (a.type === 'Submarine') return 'SUB';
  if (a.type === 'Vessel') return 'SEA';
  if (a.military) return 'MIL';
  if (a.type === 'Airborne') return 'FLT';
  return 'REF';
}

function assetHexColor(a: RealTimeAsset): string {
  if (a.type === 'Satellite') return '#A855F7';
  if (a.type === 'Train') return a.scope === 'international' ? '#EC4899' : '#10B981';
  if (a.military) return '#EF4444';
  if (a.type === 'Submarine') return '#10B981';
  if (a.type === 'Vessel') return a.verifiedLive === false ? '#0EA5E9' : '#38BDF8';
  return a.scope === 'international' ? '#F97316' : '#FBBF24';
}

function createDeltaAircraftGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0, 0.95);
  shape.lineTo(0.85, -0.55);
  shape.lineTo(0.22, -0.35);
  shape.lineTo(0.28, -0.78);
  shape.lineTo(0, -0.58);
  shape.lineTo(-0.28, -0.78);
  shape.lineTo(-0.22, -0.35);
  shape.lineTo(-0.85, -0.55);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.22,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.04,
    bevelSegments: 1,
  });
  geo.center();
  geo.rotateX(-Math.PI / 2);
  geo.scale(0.85, 0.85, 0.85);
  return geo;
}

function elevationColorHex(m: number): [number, number, number] {
  if (m < -4500) return [5, 16, 36];
  if (m < -1500) return [8, 28, 56];
  if (m < 0) return [12, 46, 82];
  if (m < 250) return [28, 72, 62];
  if (m < 900) return [64, 92, 60];
  if (m < 2000) return [122, 112, 74];
  if (m < 3800) return [134, 126, 122];
  return [226, 232, 240];
}

function createGlobeCanvasTexture(
  mode: SurfaceMode,
  geoJson: WorldBorderGeoJson | null,
  dem: GlobalDemDataset | null,
  basemapCanvases: Partial<Record<GaiaBasemapLayer, HTMLCanvasElement>>,
  maxAnisotropy: number
): THREE.CanvasTexture {
  const width = 2048;
  const height = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  const lonToX = (lon: number) => ((lon + 180) / 360) * width;
  const latToY = (lat: number) => ((90 - lat) / 180) * height;

  const rasterLayer: GaiaBasemapLayer | null =
    mode === 'satellite' ? 'satellite' : mode === 'topo' ? 'topo' : mode === 'tactical' ? 'dark' : null;
  const loadedRaster = rasterLayer ? basemapCanvases[rasterLayer] : undefined;

  if (loadedRaster) {
    ctx.drawImage(loadedRaster, 0, 0, width, height);
    if (mode === 'tactical') {
      ctx.fillStyle = 'rgba(6, 18, 36, 0.28)';
      ctx.fillRect(0, 0, width, height);
    }
  } else if (dem && mode === 'topo') {
    const tmp = document.createElement('canvas');
    tmp.width = dem.width;
    tmp.height = dem.height;
    const tCtx = tmp.getContext('2d')!;
    const imgData = tCtx.createImageData(dem.width, dem.height);
    const out = imgData.data;
    for (let i = 0; i < dem.elevMeters.length; i++) {
      const [r, g, b] = elevationColorHex(dem.elevMeters[i]);
      out[i * 4] = r;
      out[i * 4 + 1] = g;
      out[i * 4 + 2] = b;
      out[i * 4 + 3] = 255;
    }
    tCtx.putImageData(imgData, 0, 0);
    ctx.drawImage(tmp, 0, 0, width, height);
  } else {
    const oceanGrad = ctx.createLinearGradient(0, 0, 0, height);
    if (mode === 'satellite') {
      oceanGrad.addColorStop(0, '#0B2340');
      oceanGrad.addColorStop(0.5, '#071B33');
      oceanGrad.addColorStop(1, '#0B2340');
    } else if (mode === 'wireframe') {
      oceanGrad.addColorStop(0, '#030812');
      oceanGrad.addColorStop(1, '#02060E');
    } else {
      oceanGrad.addColorStop(0, '#071222');
      oceanGrad.addColorStop(0.5, '#050D1A');
      oceanGrad.addColorStop(1, '#071222');
    }
    ctx.fillStyle = oceanGrad;
    ctx.fillRect(0, 0, width, height);
  }

  // Tactical lat/lon graticule every 15°
  ctx.strokeStyle =
    mode === 'wireframe'
      ? 'rgba(34, 211, 238, 0.34)'
      : mode === 'satellite'
      ? 'rgba(34, 211, 238, 0.08)'
      : 'rgba(34, 211, 238, 0.13)';
  ctx.lineWidth = mode === 'wireframe' ? 1.2 : 0.85;
  for (let lon = -180; lon <= 180; lon += 15) {
    const x = lonToX(lon);
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let lat = -75; lat <= 75; lat += 15) {
    const y = latToY(lat);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  // Draw crisp vector coastline overlays when raster hasn't arrived or in wireframe/tactical mode
  if (geoJson?.features?.length && (!loadedRaster || mode === 'wireframe' || mode === 'tactical')) {
    const drawRing = (ring: number[][]) => {
      if (ring.length < 2) return;
      ctx.beginPath();
      let prevLon = ring[0][0];
      ctx.moveTo(lonToX(prevLon), latToY(ring[0][1]));
      for (let i = 1; i < ring.length; i++) {
        const [lon, lat] = ring[i];
        if (Math.abs(lon - prevLon) > 180) {
          ctx.moveTo(lonToX(lon), latToY(lat));
        } else {
          ctx.lineTo(lonToX(lon), latToY(lat));
        }
        prevLon = lon;
      }
      ctx.closePath();
      if (!loadedRaster && mode !== 'wireframe') {
        ctx.fillStyle = mode === 'topo' ? '#1E3A2F' : '#10213A';
        ctx.fill();
      }
      ctx.strokeStyle =
        mode === 'wireframe'
          ? 'rgba(56, 189, 248, 0.85)'
          : mode === 'tactical'
          ? 'rgba(56, 189, 248, 0.35)'
          : 'rgba(56, 189, 248, 0.5)';
      ctx.lineWidth = mode === 'wireframe' ? 1.5 : 0.9;
      ctx.stroke();
    };

    for (const feat of geoJson.features) {
      const g = feat.geometry;
      if (!g) continue;
      if (g.type === 'Polygon') {
        for (const r of g.coordinates as number[][][]) drawRing(r);
      } else if (g.type === 'MultiPolygon') {
        for (const poly of g.coordinates as number[][][][]) {
          for (const r of poly) drawRing(r);
        }
      }
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = Math.min(8, maxAnisotropy || 1);
  tex.needsUpdate = true;
  return tex;
}

function disposeGroupChildren(group: THREE.Group) {
  while (group.children.length > 0) {
    const obj = group.children[0];
    group.remove(obj);
    if ((obj as THREE.Mesh).geometry) {
      (obj as THREE.Mesh).geometry.dispose();
    }
    const mat = (obj as THREE.Mesh).material;
    if (Array.isArray(mat)) {
      for (const m of mat) {
        const tm = m as THREE.MeshStandardMaterial;
        tm.map?.dispose();
        m.dispose();
      }
    } else if (mat) {
      const tm = mat as THREE.MeshStandardMaterial;
      tm.map?.dispose();
      mat.dispose();
    }
  }
}

export function GothamGlobe3D({
  assets,
  pins,
  earthquakes,
  showEarthquakes,
  railCorridors,
  activeGisLayers,
  activeSubLayers,
  initialCenter,
  ontologyOpen,
  geotemporalOpen,
  onToggleOntology,
  onToggleGeotemporal,
  onExitTo2D,
  onSelectAsset,
  onSelectPin,
  onSelectWorldCountry,
  onSelectRailStation,
  onSelectAirlineHub,
  onSelectGisFeature,
  onNotify,
}: GothamGlobe3DProps) {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const cursorLatLngRef = useRef<HTMLSpanElement | null>(null);
  const cursorElevRef = useRef<HTMLSpanElement | null>(null);
  const cursorGridRef = useRef<HTMLSpanElement | null>(null);

  const sceneRefs = useRef<{
    scene?: THREE.Scene;
    renderer?: THREE.WebGLRenderer;
    camera?: THREE.PerspectiveCamera;
    controls?: OrbitControls;
    globeMesh?: THREE.Mesh;
    globeGeo?: THREE.SphereGeometry;
    globeBasePositions?: Float32Array;
    globeMat?: THREE.MeshStandardMaterial;
    sunLight?: THREE.DirectionalLight;
    rimLight?: THREE.DirectionalLight;
    ambientLight?: THREE.AmbientLight;
    hdPatchesGroup?: THREE.Group;
    bordersGroup?: THREE.Group;
    vectorsGroup?: THREE.Group;
    entitiesGroup?: THREE.Group;
    linkGroup?: THREE.Group;
    measureGroup?: THREE.Group;
    maxAnisotropy: number;
    isSoftwareGl: boolean;
  }>({ maxAnisotropy: 1, isSoftwareGl: false });

  const pickMeshesRef = useRef<Array<{ mesh: THREE.InstancedMesh; entities: GothamEntity[] }>>([]);
  const onEntitySelectedRef = useRef<(entity: GothamEntity | null) => void>(() => {});
  const flyTargetRef = useRef<THREE.Vector3 | null>(null);
  const autoSpinRef = useRef(false);
  const requestRenderRef = useRef<() => void>(() => {});
  const demRef = useRef<GlobalDemDataset | null>(null);
  const reliefExaggRef = useRef(4);
  const measureActiveRef = useRef(false);

  const [surfaceMode, setSurfaceMode] = useState<SurfaceMode>('satellite');
  const [reliefExagg, setReliefExagg] = useState<number>(4);
  const [hdTerrainEnabled, setHdTerrainEnabled] = useState(true);
  const [hdSwarmEnabled, setHdSwarmEnabled] = useState(true);
  const [showDropStems, setShowDropStems] = useState(true);
  const [showSwathCones, setShowSwathCones] = useState(true);
  const [utcTerminator, setUtcTerminator] = useState(false);

  const [geoJson, setGeoJson] = useState<WorldBorderGeoJson | null>(null);
  const [geoStatus, setGeoStatus] = useState<'loading' | 'loaded' | 'fallback'>('loading');
  const [demDataset, setDemDataset] = useState<GlobalDemDataset | null>(null);
  const [demStatus, setDemStatus] = useState<'loading' | 'loaded' | 'fallback'>('loading');
  const [basemapCanvases, setBasemapCanvases] = useState<Partial<Record<GaiaBasemapLayer, HTMLCanvasElement>>>({});
  const [hdTelemetry, setHdTelemetry] = useState<GaiaTelemetryResponse | null>(null);
  const [hdPatchStatus, setHdPatchStatus] = useState<'idle' | 'loading' | 'ready'>('idle');
  const [hdFocusCoords, setHdFocusCoords] = useState<{ lat: number; lng: number; zoom: number }>(() => ({
    lat: initialCenter.lat || 28.6139,
    lng: initialCenter.lng || 77.209,
    zoom: 5,
  }));

  const [dockOpen, setDockOpen] = useState(true);
  const [autoSpin, setAutoSpin] = useState(false);
  const [searchText, setSearchText] = useState('');
  const [selectedEntity, setSelectedEntity] = useState<GothamEntity | null>(null);

  const [measureMode, setMeasureMode] = useState(false);
  const [measurePts, setMeasurePts] = useState<Array<{ lat: number; lng: number; elevM: number }>>([]);

  // Layer toggles
  const [showLiveTracks, setShowLiveTracks] = useState(true);
  const [showOrbits, setShowOrbits] = useState(true);
  const [showArcs, setShowArcs] = useState(true);
  const [showBorders, setShowBorders] = useState(true);
  const [showCables, setShowCables] = useState(true);
  const [showRail, setShowRail] = useState(true);
  const [showAir, setShowAir] = useState(true);
  const [showQuakes3D, setShowQuakes3D] = useState(showEarthquakes);
  const [showPins3D, setShowPins3D] = useState(true);
  const [showCountries3D, setShowCountries3D] = useState(true);

  useEffect(() => {
    setShowQuakes3D(showEarthquakes);
  }, [showEarthquakes]);

  useEffect(() => {
    autoSpinRef.current = autoSpin;
    requestRenderRef.current();
  }, [autoSpin]);

  useEffect(() => {
    demRef.current = demDataset;
  }, [demDataset]);

  useEffect(() => {
    reliefExaggRef.current = reliefExagg;
  }, [reliefExagg]);

  useEffect(() => {
    measureActiveRef.current = measureMode;
  }, [measureMode]);

  // 1. Fetch free GeoJSON borders + AWS Terrarium 3D DEM + high-density Gaia live swarm ($0)
  useEffect(() => {
    let cancelled = false;
    fetch('/api/geoint/world-borders')
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return (await res.json()) as WorldBorderGeoJson;
      })
      .then((data) => {
        if (!cancelled && data?.features?.length) {
          setGeoJson(data);
          setGeoStatus('loaded');
        }
      })
      .catch(() => {
        if (!cancelled) setGeoStatus('fallback');
      });

    loadGlobalTerrariumDem()
      .then((dem) => {
        if (!cancelled && dem) {
          setDemDataset(dem);
          setDemStatus('loaded');
        } else if (!cancelled) {
          setDemStatus('fallback');
        }
      })
      .catch(() => {
        if (!cancelled) setDemStatus('fallback');
      });

    fetch('/api/geoint/gaia-telemetry')
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as GaiaTelemetryResponse;
      })
      .then((data) => {
        if (!cancelled && data) setHdTelemetry(data);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, []);

  // 2. Stream global reprojected ESRI Satellite / OpenTopo / CARTO Dark raster layer on demand ($0)
  useEffect(() => {
    const rasterLayer: GaiaBasemapLayer | null =
      surfaceMode === 'satellite' ? 'satellite' : surfaceMode === 'topo' ? 'topo' : surfaceMode === 'tactical' ? 'dark' : null;
    if (!rasterLayer || basemapCanvases[rasterLayer]) return;
    let cancelled = false;
    loadReprojectedGlobalBasemapCanvas(rasterLayer)
      .then((canvas) => {
        if (!cancelled && canvas) {
          setBasemapCanvases((prev) => ({ ...prev, [rasterLayer]: canvas }));
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [surfaceMode, basemapCanvases]);

  const terrainOffsetAt = useMemo(() => {
    return (lat: number, lng: number) => {
      if (!demDataset) return 0;
      const m = sampleEquirectangularHeight(demDataset.elevMeters, demDataset.width, demDataset.height, lat, lng);
      return Math.max(0, elevationToSceneRadialOffset(m, reliefExagg));
    };
  }, [demDataset, reliefExagg]);

  // 3. Build unified entity collections from all live sources, nations, and GIS layers
  const {
    aircraftEntities,
    satelliteEntities,
    surfaceAssetEntities,
    countryEntities,
    railStationEntities,
    airlineHubEntities,
    quakeEntities,
    pinEntities,
    gisEntities,
    allSearchable,
  } = useMemo(() => {
    const surfaceR = (lat: number, lng: number, pad = 0.25) => GLOBE_RADIUS + terrainOffsetAt(lat, lng) + pad;

    const acList: GothamEntity[] = [];
    const satList: GothamEntity[] = [];
    const surfList: GothamEntity[] = [];
    const seenAcIds = new Set<string>();
    const seenSatNorad = new Set<number>();

    if (showLiveTracks) {
      for (const a of assets) {
        const dom = assetDomainCode(a);
        const col = assetHexColor(a);
        const links =
          a.trail.length >= 2
            ? [{ lat: a.trail[0].lat, lng: a.trail[0].lng, color: col, lift: dom === 'SAT' ? 14 : 4 }]
            : undefined;
        const altLabel =
          dom === 'SAT'
            ? `${Math.round((a.altitudeMeters || 400_000) / 1000)} km`
            : `${Math.round((a.altitudeMeters || 0) * 3.28084)} ft`;

        if (dom === 'SAT') {
          const sr = surfaceR(a.lat, a.lng, 0);
          satList.push({
            id: a.id,
            kind: 'asset',
            label: a.callsign,
            sublabel: `${a.mission} · ${a.status}`,
            category: 'Satellite',
            lat: a.lat,
            lng: a.lng,
            headingDeg: a.heading,
            radius: computeScaledAltitudeRadius(dom, altLabel),
            surfaceRadius: sr,
            color: col,
            source: a.source || 'CelesTrak / TLE',
            details: [
              { label: 'Orbit / Alt', value: altLabel },
              { label: 'Speed', value: `${a.speedKnots} kts` },
              { label: 'Origin -> Dest', value: `${a.origin || '—'} -> ${a.destination || '—'}` },
              { label: 'Operator', value: a.organization || '—' },
            ],
            links,
            rawAsset: a,
          });
        } else if (dom === 'FLT' || dom === 'MIL') {
          seenAcIds.add(a.callsign.toUpperCase());
          const sr = surfaceR(a.lat, a.lng, 0);
          acList.push({
            id: a.id,
            kind: 'asset',
            label: a.callsign,
            sublabel: `${a.mission} · ${a.status}`,
            category: a.military ? 'Military Aircraft' : 'Commercial Flight',
            lat: a.lat,
            lng: a.lng,
            headingDeg: a.heading,
            radius: Math.max(sr + 0.85, computeScaledAltitudeRadius(dom, altLabel)),
            surfaceRadius: sr,
            color: col,
            source: a.source || 'Open ADS-B',
            details: [
              { label: 'Altitude', value: altLabel },
              { label: 'Speed', value: `${a.speedKnots} kts` },
              { label: 'Heading', value: `${Math.round(a.heading)}°` },
              { label: 'Origin -> Dest', value: `${a.origin || '—'} -> ${a.destination || '—'}` },
              { label: 'Aircraft', value: a.aircraftOrVesselType || a.organization || '—' },
            ],
            links,
            rawAsset: a,
          });
        } else {
          const sr = surfaceR(a.lat, a.lng, 0.25);
          surfList.push({
            id: a.id,
            kind: 'asset',
            label: a.callsign,
            sublabel: `${a.mission} · ${a.status}`,
            category: dom === 'TRN' ? 'Rail Train' : dom === 'SUB' ? 'Submarine' : 'Maritime Vessel',
            lat: a.lat,
            lng: a.lng,
            headingDeg: a.heading,
            radius: sr + 0.3,
            surfaceRadius: sr,
            color: col,
            source: a.source || 'Live Telemetry',
            details: [
              { label: 'Speed', value: `${a.speedKnots} kts` },
              { label: 'Origin -> Dest', value: `${a.origin || '—'} -> ${a.destination || '—'}` },
              { label: 'Operator', value: a.organization || '—' },
            ],
            links,
            rawAsset: a,
          });
        }
      }

      if (hdSwarmEnabled && hdTelemetry?.aircraft?.length) {
        for (const ac of hdTelemetry.aircraft) {
          if (seenAcIds.has(ac.callsign.toUpperCase())) continue;
          const sr = surfaceR(ac.lat, ac.lng, 0);
          const altLabel = `${ac.altitudeFeet.toLocaleString()} ft`;
          acList.push({
            id: ac.id,
            kind: 'asset',
            label: ac.callsign,
            sublabel: `${ac.aircraftType} · ${ac.registration} · FL${Math.round(ac.altitudeFeet / 100)}`,
            category: ac.military ? 'Military ADS-B' : 'Commercial ADS-B',
            lat: ac.lat,
            lng: ac.lng,
            headingDeg: ac.heading,
            radius: Math.max(sr + 0.8, computeScaledAltitudeRadius(ac.military ? 'MIL' : 'FLT', altLabel)),
            surfaceRadius: sr,
            color: ac.military ? '#EF4444' : '#F59E0B',
            source: ac.source,
            details: [
              { label: 'Altitude', value: `${ac.altitudeFeet.toLocaleString()} ft` },
              { label: 'Ground Speed', value: `${ac.speedKnots} kts` },
              { label: 'Heading', value: `${Math.round(ac.heading)}°` },
              { label: 'Type / Reg', value: `${ac.aircraftType} (${ac.registration})` },
              { label: 'Squawk', value: ac.squawk },
            ],
          });
        }
      }

      if (hdSwarmEnabled && hdTelemetry?.satellites?.length) {
        for (const sat of hdTelemetry.satellites) {
          if (seenSatNorad.has(sat.noradId)) continue;
          seenSatNorad.add(sat.noradId);
          const sr = surfaceR(sat.lat, sat.lng, 0);
          satList.push({
            id: sat.id,
            kind: 'asset',
            label: sat.name,
            sublabel: `NORAD ${sat.noradId} · ${sat.constellation} · ${sat.altitudeKm} km`,
            category: `Satellite · ${sat.constellation}`,
            lat: sat.lat,
            lng: sat.lng,
            radius: computeScaledAltitudeRadius('SAT', `${sat.altitudeKm} km`),
            surfaceRadius: sr,
            color:
              sat.constellation.includes('Station')
                ? '#F43F5E'
                : sat.constellation.includes('GPS') || sat.constellation.includes('Galileo')
                ? '#38BDF8'
                : sat.constellation.includes('Weather')
                ? '#10B981'
                : '#A855F7',
            source: sat.source,
            details: [
              { label: 'NORAD Cat ID', value: String(sat.noradId) },
              { label: 'Constellation', value: sat.constellation },
              { label: 'Altitude', value: `${sat.altitudeKm.toLocaleString()} km` },
              { label: 'Velocity', value: `${sat.velocityKms} km/s` },
              { label: 'Inclination', value: `${sat.inclinationDeg}°` },
            ],
          });
        }
      }
    }

    const cList: GothamEntity[] = [];
    if (showCountries3D) {
      for (const c of WORLD_COUNTRIES) {
        const sr = surfaceR(c.lat, c.lng, 0.25);
        const neighborLinks = c.borders
          .slice(0, 6)
          .map((iso: string) => getWorldCountryByIso3(iso))
          .filter((n): n is WorldCountryRecord => Boolean(n))
          .map((n: WorldCountryRecord) => ({ lat: n.lat, lng: n.lng, color: '#38BDF8', lift: 4.5 }));

        cList.push({
          id: `country-${c.iso3}`,
          kind: 'country',
          label: `${c.name} (${c.iso2})`,
          sublabel: `Capital: ${c.capital} · ${c.subregion}`,
          category: 'Sovereign / Territory',
          lat: c.lat,
          lng: c.lng,
          radius: sr + 0.35,
          surfaceRadius: sr,
          color: c.unMember ? '#38BDF8' : '#94A3B8',
          source: 'Natural Earth + World Bank v2',
          details: [
            { label: 'Capital', value: c.capital },
            { label: 'Region', value: `${c.region} · ${c.subregion}` },
            { label: 'Income / Tier', value: c.incomeLevel || '—' },
            { label: 'Area', value: `${c.areaKm2.toLocaleString()} km²` },
            { label: 'Currencies', value: c.currencies.slice(0, 2).join(', ') || '—' },
            { label: 'Languages', value: c.languages.slice(0, 2).join(', ') || '—' },
          ],
          links: neighborLinks,
          rawCountry: c,
        });
      }
    }

    const rList: GothamEntity[] = [];
    if (showRail && isSubLayerVisible(activeGisLayers, activeSubLayers, 'rail_net', 'rail_stations_all_types')) {
      for (const st of WORLD_RAIL_STATIONS) {
        const cat = RAIL_TYPE_BY_ID[st.primaryType];
        const sr = surfaceR(st.lat, st.lng, 0.3);
        rList.push({
          id: `rail-${st.id}`,
          kind: 'rail_station',
          label: `${st.name} (${st.code})`,
          sublabel: `${st.city}, ${st.country} · ${cat?.shortLabel || st.primaryType}`,
          category: st.liveFeed ? 'Live Rail Station' : 'Rail Station (Ref)',
          lat: st.lat,
          lng: st.lng,
          radius: sr + 0.45,
          surfaceRadius: sr,
          color: st.liveFeed ? '#10B981' : cat?.color || '#34D399',
          source: st.liveFeed ? st.liveFeed.providerLabel : `${st.operator} Reference Timetable`,
          details: [
            { label: 'Operator', value: st.operator },
            { label: 'Gauge / Traction', value: `${st.gauges} · ${st.traction}` },
            { label: 'Platforms', value: String(st.platforms) },
            { label: 'Timings', value: st.liveFeed ? 'LIVE Keyless Feed' : 'Reference Timetable' },
          ],
          rawRailStation: st,
        });
      }
    }

    const airList: GothamEntity[] = [];
    if (showAir && activeGisLayers.includes('airports')) {
      for (const hub of WORLD_AIRLINE_HUBS) {
        const cat = AIRLINE_TYPE_BY_ID[hub.primaryType];
        const sr = surfaceR(hub.lat, hub.lng, 0.3);
        airList.push({
          id: `air-${hub.id}`,
          kind: 'airline_hub',
          label: `${hub.name} (${hub.iata !== '—' ? hub.iata : hub.icao})`,
          sublabel: `${hub.city}, ${hub.country} · ${cat?.shortLabel || hub.primaryType}`,
          category: 'Live Airline Hub',
          lat: hub.lat,
          lng: hub.lng,
          radius: sr + 0.55,
          surfaceRadius: sr,
          color: cat?.color || '#38BDF8',
          source: 'ADSB.lol + ADSBDB + NOAA METAR',
          details: [
            { label: 'IATA / ICAO', value: `${hub.iata} / ${hub.icao}` },
            { label: 'Primary Airline', value: hub.primaryAirline },
            { label: 'Runways / Pad', value: hub.runways },
            { label: 'Live Feed', value: 'ADSB.lol 22 NM + METAR' },
          ],
          rawAirlineHub: hub,
        });
      }
    }

    const qList: GothamEntity[] = [];
    if (showQuakes3D) {
      for (const q of earthquakes) {
        const sr = surfaceR(q.lat, q.lng, 0.15);
        qList.push({
          id: `quake-${q.id}`,
          kind: 'quake',
          label: `M${q.mag.toFixed(1)} ${q.title}`,
          sublabel: `Depth ${q.depthKm.toFixed(1)} km · ${q.timeUtc.slice(0, 16).replace('T', ' ')}Z`,
          category: 'USGS Seismic Event',
          lat: q.lat,
          lng: q.lng,
          radius: sr + Math.min(7, q.mag * 0.8),
          surfaceRadius: sr,
          color: q.mag >= 6 ? '#EF4444' : q.mag >= 4.5 ? '#F97316' : '#FBBF24',
          source: 'USGS Earthquake Hazards Program',
          details: [
            { label: 'Magnitude', value: `M ${q.mag.toFixed(1)}` },
            { label: 'Depth', value: `${q.depthKm.toFixed(1)} km` },
            { label: 'Time (UTC)', value: q.timeUtc },
          ],
          rawGis: {
            id: q.id,
            category: 'Seismic Event',
            name: q.title,
            secondaryLabel: `M${q.mag.toFixed(1)} · Depth ${q.depthKm.toFixed(1)} km`,
            lat: q.lat,
            lng: q.lng,
            attributes: [
              { label: 'Magnitude', value: `M${q.mag.toFixed(1)}` },
              { label: 'Depth', value: `${q.depthKm.toFixed(1)} km` },
              { label: 'Observed UTC', value: q.timeUtc },
            ],
            source: 'USGS Earthquake Hazards Program',
          },
        });
      }
    }

    const pList: GothamEntity[] = [];
    if (showPins3D) {
      for (const p of pins) {
        const sr = surfaceR(p.lat, p.lng, 0.25);
        pList.push({
          id: `pin-${p.id}`,
          kind: 'pin',
          label: p.title,
          sublabel: `${p.category} · ${p.confidence}`,
          category: 'Investigation Pin',
          lat: p.lat,
          lng: p.lng,
          radius: sr + 1.8,
          surfaceRadius: sr,
          color: '#2DD4BF',
          source: 'Meridian Desk Case Pin',
          details: [
            { label: 'Category', value: p.category },
            { label: 'Confidence', value: p.confidence },
            { label: 'Notes', value: p.notes || '—' },
          ],
          rawPin: p,
        });
      }
    }

    const gList: GothamEntity[] = [];
    const pushGis = (
      id: string,
      category: string,
      name: string,
      sub: string,
      lat: number,
      lng: number,
      color: string,
      source: string,
      lift = 0.55
    ) => {
      const sr = surfaceR(lat, lng, 0.2);
      gList.push({
        id,
        kind: 'gis',
        label: name,
        sublabel: sub,
        category,
        lat,
        lng,
        radius: sr + lift,
        surfaceRadius: sr,
        color,
        source,
        details: [{ label: 'Detail', value: sub }],
        rawGis: {
          id,
          category,
          name,
          secondaryLabel: sub,
          lat,
          lng,
          attributes: [{ label: 'Detail', value: sub }],
          source,
        },
      });
    };

    if (isSubLayerVisible(activeGisLayers, activeSubLayers, 'maritime_ports', 'port_major')) {
      for (const sp of GLOBAL_STRATEGIC_SEAPORTS) {
        pushGis(sp.id, 'Seaport', sp.name, `${sp.unlocode} · ${sp.country}`, sp.lat, sp.lng, '#0EA5E9', sp.source, 0.45);
      }
    }
    if (isSubLayerVisible(activeGisLayers, activeSubLayers, 'shipping_lanes', 'ship_chokepoints')) {
      for (const cp of GLOBAL_MARITIME_CHOKEPOINTS) {
        pushGis(cp.id, 'Maritime Chokepoint', cp.name, cp.dailyFlow, cp.lat, cp.lng, '#F59E0B', cp.source, 0.55);
      }
    }
    if (showAir && isSubLayerVisible(activeGisLayers, activeSubLayers, 'airports', 'air_major')) {
      for (const apt of GLOBAL_STRATEGIC_AIRPORTS) {
        pushGis(apt.id, 'Airport', `${apt.name} (${apt.iata})`, `${apt.city}, ${apt.country}`, apt.lat, apt.lng, '#7DD3FC', apt.source, 0.45);
      }
    }
    if (activeGisLayers.includes('energy_infra')) {
      for (const e of GLOBAL_ENERGY_SITES) {
        pushGis(e.id, 'Energy Site', e.name, `${e.type} · ${e.country}`, e.lat, e.lng, '#F97316', e.source, 0.5);
      }
      for (const d of GLOBAL_STRATEGIC_DAMS) {
        pushGis(d.id, 'Dam & Hydro', d.name, `${d.installedCapacityMw} MW · ${d.country}`, d.lat, d.lng, '#06B6D4', d.source, 0.5);
      }
    }
    if (activeGisLayers.includes('terrain_elev')) {
      for (const t of GLOBAL_TERRAIN_FEATURES) {
        pushGis(
          t.id,
          t.kind === 'peak' ? 'Mountain Peak' : t.kind === 'pass' ? 'Mountain Pass' : 'Ocean Trench',
          t.name,
          `${t.elevationM.toLocaleString()} m`,
          t.lat,
          t.lng,
          t.kind === 'trench' ? '#38BDF8' : '#84CC16',
          t.source,
          0.95
        );
      }
    }
    if (activeGisLayers.includes('rivers_water')) {
      for (const lk of GLOBAL_MAJOR_LAKES) {
        pushGis(lk.id, 'Lake', lk.name, `${lk.areaKm2.toLocaleString()} km²`, lk.lat, lk.lng, '#0EA5E9', lk.source, 0.4);
      }
    }
    if (activeGisLayers.includes('infra_public')) {
      for (const ci of GLOBAL_CRITICAL_INFRA) {
        pushGis(ci.id, 'Critical Infra', ci.name, ci.capacityOrSpec, ci.lat, ci.lng, '#22D3EE', ci.source, 0.55);
      }
    }
    if (activeGisLayers.includes('diplomatic')) {
      for (const dp of GLOBAL_DIPLOMATIC_SITES) {
        pushGis(dp.id, 'Diplomatic Zone', dp.name, `${dp.city}, ${dp.country}`, dp.lat, dp.lng, '#C084FC', dp.source, 0.65);
      }
    }
    if (activeGisLayers.includes('industrial_mines')) {
      for (const ind of GLOBAL_INDUSTRIAL_SITES) {
        pushGis(ind.id, 'Industrial / Mine', ind.name, ind.specialty, ind.lat, ind.lng, '#F59E0B', ind.source, 0.55);
      }
    }
    if (activeGisLayers.includes('change_detection')) {
      for (const cd of GLOBAL_CHANGE_DETECTION_SITES) {
        pushGis(cd.id, 'EO Change Site', cd.name, cd.observedChange, cd.lat, cd.lng, '#FB7185', cd.source, 0.8);
      }
    }
    if (activeGisLayers.includes('admin_boundaries')) {
      for (const ap of GLOBAL_ADMIN_POINTS) {
        pushGis(ap.id, 'Admin / Border Point', ap.name, ap.countries.join(' / '), ap.lat, ap.lng, '#E2E8F0', ap.source, 0.45);
      }
    }
    if (showRail && activeGisLayers.includes('rail_net')) {
      for (const rh of GLOBAL_RAIL_HUBS) {
        pushGis(rh.id, 'Rail Freight Hub', rh.name, rh.role, rh.lat, rh.lng, '#34D399', rh.source, 0.45);
      }
    }

    return {
      aircraftEntities: acList,
      satelliteEntities: satList,
      surfaceAssetEntities: surfList,
      countryEntities: cList,
      railStationEntities: rList,
      airlineHubEntities: airList,
      quakeEntities: qList,
      pinEntities: pList,
      gisEntities: gList,
      allSearchable: [...cList, ...acList, ...satList, ...rList, ...airList, ...surfList, ...gList, ...qList, ...pList],
    };
  }, [
    activeGisLayers,
    activeSubLayers,
    assets,
    earthquakes,
    hdSwarmEnabled,
    hdTelemetry,
    pins,
    showAir,
    showCountries3D,
    showLiveTracks,
    showPins3D,
    showQuakes3D,
    showRail,
    terrainOffsetAt,
  ]);

  // 4. Initialize Three.js WebGL scene
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const width = mount.clientWidth || window.innerWidth || 1280;
    const height = mount.clientHeight || window.innerHeight || 720;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch {
      onNotify?.('WebGL is unavailable in this browser.');
      return;
    }

    const glCtx = renderer.getContext();
    let glRendererStr = '';
    try {
      const dbg = glCtx.getExtension('WEBGL_debug_renderer_info');
      if (dbg) glRendererStr = String(glCtx.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
    } catch {
      glRendererStr = '';
    }
    const isSoftwareGl = /swiftshader|llvmpipe|software rasterizer|mesa offscreen/i.test(glRendererStr);

    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.shadowMap.enabled = false;
    mount.appendChild(renderer.domElement);

    const maxAniso = renderer.capabilities.getMaxAnisotropy?.() || 1;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#040812');

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envRT = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envRT.texture;
    roomEnv.dispose();
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.5, 2200);
    const startCam = latLngToVec3(initialCenter.lat || 20, initialCenter.lng || 25, 285);
    camera.position.set(startCam.x, startCam.y, startCam.z);

    const ambientLight = new THREE.AmbientLight('#8BB4D9', 0.95);
    const sunLight = new THREE.DirectionalLight('#FFFFFF', 1.45);
    sunLight.position.set(220, 140, 260);
    const rimLight = new THREE.DirectionalLight('#38BDF8', 0.55);
    rimLight.position.set(-220, -80, -180);
    scene.add(ambientLight, sunLight, rimLight);

    // Subtle deep-space starfield
    const starCount = 1400;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const r = 720 + (i % 17) * 28;
      const phi = Math.acos(1 - (2 * (i + 0.5)) / starCount);
      const theta = i * 2.3999632;
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = r * Math.cos(phi);
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    const starMat = new THREE.PointsMaterial({ color: '#94A3B8', size: 1.5, transparent: true, opacity: 0.55 });
    scene.add(new THREE.Points(starGeo, starMat));

    // Displaceable high-resolution Earth mesh (160x80 desktop, 120x60 SwiftShader)
    const segsX = isSoftwareGl ? 120 : 160;
    const segsY = isSoftwareGl ? 60 : 80;
    const globeGeo = new THREE.SphereGeometry(GLOBE_RADIUS, segsX, segsY);
    const globeBasePositions = new Float32Array(
      (globeGeo.attributes.position as THREE.BufferAttribute).array as Float32Array
    );
    const globeMat = new THREE.MeshStandardMaterial({
      color: '#FFFFFF',
      roughness: 0.78,
      metalness: 0.14,
    });
    const globeMesh = new THREE.Mesh(globeGeo, globeMat);
    scene.add(globeMesh);

    // Fresnel atmospheric limb glow
    const atmoGeo = new THREE.SphereGeometry(GLOBE_RADIUS * 1.045, 48, 32);
    const atmoMat = new THREE.ShaderMaterial({
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vViewPos;
        void main() {
          vNormal = normalize(normalMatrix * normal);
          vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
          vViewPos = -mvPos.xyz;
          gl_Position = projectionMatrix * mvPos;
        }
      `,
      fragmentShader: `
        varying vec3 vNormal;
        varying vec3 vViewPos;
        void main() {
          float rim = pow(clamp(0.72 - dot(vNormal, normalize(vViewPos)), 0.0, 1.0), 3.4);
          gl_FragColor = vec4(0.13, 0.83, 0.93, rim * 0.55);
        }
      `,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
    });
    const atmoMesh = new THREE.Mesh(atmoGeo, atmoMat);
    scene.add(atmoMesh);

    // Orbital tactical equator ring
    const eqRingGeo = new THREE.RingGeometry(GLOBE_RADIUS + 4.5, GLOBE_RADIUS + 4.72, 128);
    const eqRingMat = new THREE.MeshBasicMaterial({
      color: '#22D3EE',
      transparent: true,
      opacity: 0.14,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const eqRing = new THREE.Mesh(eqRingGeo, eqRingMat);
    eqRing.rotation.x = Math.PI / 2;
    scene.add(eqRing);

    const hdPatchesGroup = new THREE.Group();
    const bordersGroup = new THREE.Group();
    const vectorsGroup = new THREE.Group();
    const entitiesGroup = new THREE.Group();
    const linkGroup = new THREE.Group();
    const measureGroup = new THREE.Group();
    scene.add(hdPatchesGroup, bordersGroup, vectorsGroup, entitiesGroup, linkGroup, measureGroup);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enablePan = false;
    controls.minDistance = 110;
    controls.maxDistance = 430;
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.rotateSpeed = 0.65;
    controls.zoomSpeed = 0.85;
    controls.autoRotate = false;
    controls.autoRotateSpeed = 0.45;

    sceneRefs.current = {
      scene,
      renderer,
      camera,
      controls,
      globeMesh,
      globeGeo,
      globeBasePositions,
      globeMat,
      sunLight,
      rimLight,
      ambientLight,
      hdPatchesGroup,
      bordersGroup,
      vectorsGroup,
      entitiesGroup,
      linkGroup,
      measureGroup,
      maxAnisotropy: maxAniso,
      isSoftwareGl,
    };

    let frameId = 0;
    let disposed = false;
    let renderBusy = false;
    let renderDirty = false;
    let lastTs = performance.now();
    let updatingControls = false;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      if (!sync) {
        frameId = window.setTimeout(cb, 40);
        return;
      }
      gl.flush();
      let polls = 0;
      const poll = () => {
        if (disposed) {
          gl.deleteSync(sync);
          return;
        }
        polls += 1;
        const st = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (st === gl.UNSIGNALED && polls < 24) {
          frameId = window.setTimeout(poll, 8);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 32);
        }
      };
      frameId = window.setTimeout(poll, 8);
    }

    function requestRender() {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = window.requestAnimationFrame((now) => {
        if (disposed) return;
        const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
        lastTs = now;
        renderDirty = false;

        let needsMore = false;
        if (flyTargetRef.current) {
          if (isSoftwareGl) {
            camera.position.copy(flyTargetRef.current);
            flyTargetRef.current = null;
          } else {
            camera.position.x = THREE.MathUtils.damp(camera.position.x, flyTargetRef.current.x, 5.5, dt);
            camera.position.y = THREE.MathUtils.damp(camera.position.y, flyTargetRef.current.y, 5.5, dt);
            camera.position.z = THREE.MathUtils.damp(camera.position.z, flyTargetRef.current.z, 5.5, dt);
            if (camera.position.distanceTo(flyTargetRef.current) < 0.9) {
              camera.position.copy(flyTargetRef.current);
              flyTargetRef.current = null;
            } else {
              needsMore = true;
            }
          }
        }
        if (autoSpinRef.current && !isSoftwareGl) {
          controls.autoRotate = true;
          needsMore = true;
        } else {
          controls.autoRotate = false;
        }

        updatingControls = true;
        controls.update();
        updatingControls = false;
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (!disposed && (renderDirty || needsMore)) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    requestRenderRef.current = requestRender;

    controls.addEventListener('start', () => {
      flyTargetRef.current = null;
    });
    controls.addEventListener('change', () => {
      if (!updatingControls) requestRender();
    });

    const entityRaycaster = new THREE.Raycaster();
    entityRaycaster.layers.set(1);
    const globeRaycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;
    let lastMoveCheck = 0;

    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };

    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastMoveCheck < 65) return;
      lastMoveCheck = now;

      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      globeRaycaster.setFromCamera(pointer, camera);

      const hits = globeRaycaster.intersectObject(globeMesh, false);
      if (hits.length > 0) {
        const pt = hits[0].point;
        const ll = vec3ToLatLng(pt.x, pt.y, pt.z);
        const dem = demRef.current;
        const elevM = dem ? sampleEquirectangularHeight(dem.elevMeters, dem.width, dem.height, ll.lat, ll.lng) : 0;
        if (cursorLatLngRef.current) {
          cursorLatLngRef.current.textContent = `${ll.lat.toFixed(2)}°, ${ll.lng.toFixed(2)}°`;
        }
        if (cursorElevRef.current) {
          cursorElevRef.current.textContent = dem ? `DEM ${formatElevationMeters(elevM)}` : 'DEM —';
        }
        if (cursorGridRef.current) {
          cursorGridRef.current.textContent = toGridLocator(ll.lat, ll.lng);
        }
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (moved > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      if (measureActiveRef.current) {
        globeRaycaster.setFromCamera(pointer, camera);
        const gHits = globeRaycaster.intersectObject(globeMesh, false);
        if (gHits.length > 0) {
          const pt = gHits[0].point;
          const ll = vec3ToLatLng(pt.x, pt.y, pt.z);
          const dem = demRef.current;
          const elevM = dem ? sampleEquirectangularHeight(dem.elevMeters, dem.width, dem.height, ll.lat, ll.lng) : 0;
          setMeasurePts((prev) => (prev.length >= 2 ? [{ lat: ll.lat, lng: ll.lng, elevM }] : [...prev, { lat: ll.lat, lng: ll.lng, elevM }]));
        }
        return;
      }

      entityRaycaster.setFromCamera(pointer, camera);
      const targets = pickMeshesRef.current.map((p) => p.mesh);
      if (!targets.length) return;
      const hits = entityRaycaster.intersectObjects(targets, false);
      if (hits.length > 0) {
        const hit = hits[0];
        const bucket = pickMeshesRef.current.find((p) => p.mesh === hit.object);
        if (bucket && typeof hit.instanceId === 'number' && bucket.entities[hit.instanceId]) {
          onEntitySelectedRef.current(bucket.entities[hit.instanceId]);
        }
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    const onResize = () => {
      if (!mount || disposed) return;
      const w = mount.clientWidth || window.innerWidth;
      const h = mount.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };
    window.addEventListener('resize', onResize);

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (e.key.toLowerCase() === 'h') {
        setDockOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    requestRender();

    return () => {
      disposed = true;
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKeyDown);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      controls.dispose();
      disposeGroupChildren(hdPatchesGroup);
      disposeGroupChildren(bordersGroup);
      disposeGroupChildren(vectorsGroup);
      disposeGroupChildren(entitiesGroup);
      disposeGroupChildren(linkGroup);
      disposeGroupChildren(measureGroup);
      starGeo.dispose();
      starMat.dispose();
      globeGeo.dispose();
      globeMat.map?.dispose();
      globeMat.dispose();
      atmoGeo.dispose();
      atmoMat.dispose();
      eqRingGeo.dispose();
      eqRingMat.dispose();
      envRT.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === mount) mount.removeChild(renderer.domElement);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 5. Real-time 3D Vertex Relief Displacement of global sphere from AWS Terrarium DEM
  useEffect(() => {
    const { globeGeo, globeBasePositions } = sceneRefs.current;
    if (!globeGeo || !globeBasePositions) return;

    const posAttr = globeGeo.attributes.position as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;

    if (!demDataset || surfaceMode === 'wireframe') {
      arr.set(globeBasePositions);
    } else {
      for (let i = 0; i < arr.length; i += 3) {
        const bx = globeBasePositions[i];
        const by = globeBasePositions[i + 1];
        const bz = globeBasePositions[i + 2];
        const ll = vec3ToLatLng(bx, by, bz);
        const elevM = sampleEquirectangularHeight(
          demDataset.elevMeters,
          demDataset.width,
          demDataset.height,
          ll.lat,
          ll.lng
        );
        const offset = Math.max(0, elevationToSceneRadialOffset(elevM, reliefExagg));
        const scale = (GLOBE_RADIUS + offset) / GLOBE_RADIUS;
        arr[i] = bx * scale;
        arr[i + 1] = by * scale;
        arr[i + 2] = bz * scale;
      }
    }

    posAttr.needsUpdate = true;
    globeGeo.computeVertexNormals();
    globeGeo.computeBoundingSphere();
    requestRenderRef.current();
  }, [demDataset, reliefExagg, surfaceMode]);

  // 6. Lighting mode: Tactical Command vs Real-Time UTC Solar Terminator
  useEffect(() => {
    const { sunLight, rimLight, ambientLight } = sceneRefs.current;
    if (!sunLight || !rimLight || !ambientLight) return;

    if (utcTerminator) {
      const sub = computeSubSolarPoint(new Date());
      const sunPos = latLngToVec3(sub.lat, sub.lng, 360);
      sunLight.position.set(sunPos.x, sunPos.y, sunPos.z);
      sunLight.intensity = 2.1;
      ambientLight.intensity = 0.24;
      rimLight.intensity = 0.2;
    } else {
      sunLight.position.set(220, 140, 260);
      sunLight.intensity = 1.45;
      ambientLight.intensity = 0.95;
      rimLight.intensity = 0.55;
    }
    requestRenderRef.current();
  }, [utcTerminator]);

  // 7. Update globe surface texture & 3D vector borders
  useEffect(() => {
    const { globeMat, bordersGroup, maxAnisotropy } = sceneRefs.current;
    if (!globeMat || !bordersGroup) return;

    const oldMap = globeMat.map;
    const nextTex = createGlobeCanvasTexture(surfaceMode, geoJson, demDataset, basemapCanvases, maxAnisotropy);
    globeMat.map = nextTex;
    globeMat.roughness = surfaceMode === 'satellite' ? 0.82 : surfaceMode === 'topo' ? 0.85 : 0.65;
    globeMat.metalness = surfaceMode === 'wireframe' ? 0.32 : 0.1;
    globeMat.needsUpdate = true;
    oldMap?.dispose();

    disposeGroupChildren(bordersGroup);
    if (showBorders && geoJson?.features?.length) {
      const segs = extractCountryBorderSegments(geoJson, GLOBE_RADIUS + 0.42);
      const bGeo = new THREE.BufferGeometry();
      bGeo.setAttribute('position', new THREE.BufferAttribute(segs, 3));
      const bMat = new THREE.LineBasicMaterial({
        color: surfaceMode === 'satellite' ? '#38BDF8' : '#22D3EE',
        transparent: true,
        opacity: surfaceMode === 'wireframe' ? 0.85 : surfaceMode === 'satellite' ? 0.55 : 0.42,
      });
      bordersGroup.add(new THREE.LineSegments(bGeo, bMat));
    }
    requestRenderRef.current();
  }, [basemapCanvases, demDataset, geoJson, showBorders, surfaceMode]);

  // 8. Stream 3x3 Curved Mercator Regional High-Detail 3D Terrain Patches around active focus coordinates
  useEffect(() => {
    const { hdPatchesGroup, maxAnisotropy, isSoftwareGl } = sceneRefs.current;
    if (!hdPatchesGroup) return;

    if (!hdTerrainEnabled || surfaceMode === 'wireframe') {
      disposeGroupChildren(hdPatchesGroup);
      setHdPatchStatus('idle');
      requestRenderRef.current();
      return;
    }

    let cancelled = false;
    setHdPatchStatus('loading');
    const imageryLayer: GaiaBasemapLayer =
      surfaceMode === 'topo' ? 'topo' : surfaceMode === 'tactical' ? 'dark' : 'satellite';
    const segs = isSoftwareGl ? 28 : 44;

    buildRegionalHdTerrainPatches(
      hdFocusCoords.lat,
      hdFocusCoords.lng,
      hdFocusCoords.zoom,
      imageryLayer,
      reliefExagg,
      maxAnisotropy,
      segs
    )
      .then((patches) => {
        if (cancelled || !sceneRefs.current.hdPatchesGroup) {
          for (const p of patches) {
            p.geometry.dispose();
            p.texture.dispose();
          }
          return;
        }
        disposeGroupChildren(sceneRefs.current.hdPatchesGroup);
        for (const p of patches) {
          const mat = new THREE.MeshStandardMaterial({
            map: p.texture,
            roughness: 0.78,
            metalness: 0.08,
            polygonOffset: true,
            polygonOffsetFactor: -1,
            polygonOffsetUnits: -1,
          });
          sceneRefs.current.hdPatchesGroup.add(new THREE.Mesh(p.geometry, mat));
        }
        setHdPatchStatus('ready');
        requestRenderRef.current();
      })
      .catch(() => {
        if (!cancelled) setHdPatchStatus('idle');
      });

    return () => {
      cancelled = true;
    };
  }, [hdFocusCoords, hdTerrainEnabled, reliefExagg, surfaceMode]);

  // 9. Rebuild 3D vector overlays (rivers, cables, rail, pipelines, highways, Keplerian satellite orbits)
  useEffect(() => {
    const { vectorsGroup } = sceneRefs.current;
    if (!vectorsGroup) return;
    disposeGroupChildren(vectorsGroup);

    const addSegments = (positions: Float32Array, color: string, opacity: number) => {
      if (!positions.length) return;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const m = new THREE.LineBasicMaterial({ color, transparent: true, opacity });
      vectorsGroup.add(new THREE.LineSegments(g, m));
    };

    if (activeGisLayers.includes('rivers_water')) {
      for (const r of GLOBAL_STRATEGIC_RIVERS) {
        addSegments(
          buildSurfacePolylinePositions(r.path, GLOBE_RADIUS + 0.36),
          r.kind === 'canal' ? '#22D3EE' : '#0EA5E9',
          r.kind === 'canal' ? 0.85 : 0.52
        );
      }
    }

    if (showCables && isSubLayerVisible(activeGisLayers, activeSubLayers, 'infra_public', 'infra_cables')) {
      for (const cab of GLOBAL_SUBMARINE_CABLES) {
        addSegments(buildSurfacePolylinePositions(cab.path, GLOBE_RADIUS + 0.44), '#06B6D4', 0.58);
      }
    }

    if (activeGisLayers.includes('energy_infra')) {
      for (const pipe of GLOBAL_STRATEGIC_PIPELINES) {
        addSegments(buildSurfacePolylinePositions(pipe.path, GLOBE_RADIUS + 0.38), '#F59E0B', 0.52);
      }
    }

    if (activeGisLayers.includes('roads_net')) {
      for (const hw of GLOBAL_HIGHWAY_CORRIDORS) {
        addSegments(buildSurfacePolylinePositions(hw.path, GLOBE_RADIUS + 0.34), '#94A3B8', 0.32);
      }
    }

    if (showRail && activeGisLayers.includes('rail_net')) {
      for (const rc of railCorridors) {
        addSegments(
          buildSurfacePolylinePositions(rc.waypoints, GLOBE_RADIUS + 0.46),
          rc.scope === 'international' ? '#F472B6' : '#10B981',
          0.62
        );
      }
    }

    if (showLiveTracks) {
      for (const a of assets) {
        const dom = assetDomainCode(a);
        const col = assetHexColor(a);
        if (dom === 'SAT' && showOrbits && a.trail.length >= 3) {
          const r = computeScaledAltitudeRadius('SAT', `${Math.round((a.altitudeMeters || 400_000) / 1000)} km`);
          addSegments(buildSurfacePolylinePositions(a.trail, r), '#A855F7', 0.42);
        } else if (dom !== 'SAT' && showArcs && a.trail.length >= 2) {
          const r = computeScaledAltitudeRadius(dom, `${Math.round((a.altitudeMeters || 0) * 3.28084)} ft`);
          addSegments(buildSurfacePolylinePositions(a.trail, r), col, 0.48);
        }
      }

      if (showOrbits && hdSwarmEnabled && hdTelemetry?.satellites?.length) {
        for (const sat of hdTelemetry.satellites) {
          if (sat.orbitTrack.length < 3) continue;
          const r = computeScaledAltitudeRadius('SAT', `${sat.altitudeKm} km`);
          const col = sat.constellation.includes('Station')
            ? '#F43F5E'
            : sat.constellation.includes('GPS') || sat.constellation.includes('Galileo')
            ? '#38BDF8'
            : '#A855F7';
          addSegments(buildSurfacePolylinePositions(sat.orbitTrack, r), col, 0.2);
        }
      }
    }

    requestRenderRef.current();
  }, [
    activeGisLayers,
    activeSubLayers,
    assets,
    hdSwarmEnabled,
    hdTelemetry,
    railCorridors,
    showArcs,
    showCables,
    showLiveTracks,
    showOrbits,
    showRail,
  ]);

  // 10. Rebuild instanced 3D Gaia entities: Heading-oriented delta aircraft, satellites + nadir cones, batched drop-stems, nations & GIS
  useEffect(() => {
    const { entitiesGroup } = sceneRefs.current;
    if (!entitiesGroup) return;
    disposeGroupChildren(entitiesGroup);
    pickMeshesRef.current = [];

    const addInstancedBucket = (
      entities: GothamEntity[],
      geo: THREE.BufferGeometry,
      baseScale: number,
      mode: 'normal' | 'spike' | 'aircraft' = 'normal'
    ) => {
      if (!entities.length) return;
      const mat = new THREE.MeshStandardMaterial({
        roughness: 0.32,
        metalness: 0.45,
        emissive: '#0B1220',
        emissiveIntensity: 0.28,
      });
      const mesh = new THREE.InstancedMesh(geo, mat, entities.length);
      mesh.layers.enable(1);

      for (let i = 0; i < entities.length; i++) {
        const e = entities[i];
        const p = latLngToVec3(e.lat, e.lng, mode === 'spike' ? e.surfaceRadius : e.radius);
        _vec3.set(p.x, p.y, p.z);
        _dirVec.copy(_vec3).normalize();

        if (mode === 'aircraft') {
          _eastVec.crossVectors(_worldNorth, _dirVec);
          if (_eastVec.lengthSq() < 1e-6) _eastVec.set(1, 0, 0);
          else _eastVec.normalize();
          _northVec.crossVectors(_dirVec, _eastVec).normalize();

          const hdgRad = ((e.headingDeg ?? 0) * Math.PI) / 180;
          _headingDir
            .copy(_northVec)
            .multiplyScalar(Math.cos(hdgRad))
            .addScaledVector(_eastVec, Math.sin(hdgRad))
            .normalize();
          _eastVec.crossVectors(_dirVec, _headingDir).normalize();
          _basisMat.makeBasis(_eastVec, _dirVec, _headingDir);
          _quat.setFromRotationMatrix(_basisMat);
          _scale.set(baseScale, baseScale, baseScale);
        } else if (mode === 'spike') {
          _quat.setFromUnitVectors(_up, _dirVec);
          const h = Math.max(0.85, e.radius - e.surfaceRadius);
          _scale.set(baseScale, h, baseScale);
          _vec3.addScaledVector(_dirVec, h * 0.5);
        } else {
          _quat.setFromUnitVectors(_up, _dirVec);
          _scale.set(baseScale, baseScale, baseScale);
        }

        _mat4.compose(_vec3, _quat, _scale);
        mesh.setMatrixAt(i, _mat4);
        _color.set(e.color);
        mesh.setColorAt(i, _color);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      entitiesGroup.add(mesh);
      pickMeshesRef.current.push({ mesh, entities });
    };

    addInstancedBucket(countryEntities, new THREE.SphereGeometry(0.54, 8, 8), 1.0, 'normal');
    addInstancedBucket(gisEntities, new THREE.OctahedronGeometry(0.68, 0), 1.0, 'normal');
    addInstancedBucket(railStationEntities, new THREE.BoxGeometry(0.8, 0.8, 0.8), 1.0, 'normal');
    addInstancedBucket(airlineHubEntities, new THREE.ConeGeometry(0.68, 1.38, 4), 1.0, 'normal');
    addInstancedBucket(surfaceAssetEntities, new THREE.OctahedronGeometry(0.84, 0), 1.0, 'normal');
    addInstancedBucket(aircraftEntities, createDeltaAircraftGeometry(), 0.58, 'aircraft');
    addInstancedBucket(satelliteEntities, new THREE.OctahedronGeometry(0.76, 0), 1.05, 'normal');
    addInstancedBucket(quakeEntities, new THREE.CylinderGeometry(0.3, 0.7, 1, 8), 1.3, 'spike');
    addInstancedBucket(pinEntities, new THREE.CylinderGeometry(0.28, 0.56, 1, 8), 1.2, 'spike');

    // Single batched draw-call vertical altitude telemetry drop-stems (Palantir Gaia signature)
    if (showDropStems) {
      const dropEntities = [...aircraftEntities, ...satelliteEntities];
      if (dropEntities.length > 0) {
        const stemCoords = new Float32Array(dropEntities.length * 6);
        const stemColors = new Float32Array(dropEntities.length * 6);
        for (let i = 0; i < dropEntities.length; i++) {
          const e = dropEntities[i];
          const p0 = latLngToVec3(e.lat, e.lng, e.surfaceRadius);
          const p1 = latLngToVec3(e.lat, e.lng, e.radius);
          const idx = i * 6;
          stemCoords[idx] = p0.x;
          stemCoords[idx + 1] = p0.y;
          stemCoords[idx + 2] = p0.z;
          stemCoords[idx + 3] = p1.x;
          stemCoords[idx + 4] = p1.y;
          stemCoords[idx + 5] = p1.z;
          _color.set(e.color);
          stemColors[idx] = _color.r;
          stemColors[idx + 1] = _color.g;
          stemColors[idx + 2] = _color.b;
          stemColors[idx + 3] = _color.r;
          stemColors[idx + 4] = _color.g;
          stemColors[idx + 5] = _color.b;
        }
        const sGeo = new THREE.BufferGeometry();
        sGeo.setAttribute('position', new THREE.BufferAttribute(stemCoords, 3));
        sGeo.setAttribute('color', new THREE.BufferAttribute(stemColors, 3));
        const sMat = new THREE.LineBasicMaterial({
          vertexColors: true,
          transparent: true,
          opacity: 0.34,
        });
        entitiesGroup.add(new THREE.LineSegments(sGeo, sMat));
      }
    }

    // Translucent satellite nadir EO/ISR swath cones for key orbital craft
    if (showSwathCones && satelliteEntities.length > 0) {
      const swathSats = satelliteEntities.slice(0, 32);
      const coneGeo = new THREE.ConeGeometry(1, 1, 16, 1, true);
      const coneMat = new THREE.MeshBasicMaterial({
        color: '#A855F7',
        transparent: true,
        opacity: 0.08,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const coneMesh = new THREE.InstancedMesh(coneGeo, coneMat, swathSats.length);
      for (let i = 0; i < swathSats.length; i++) {
        const sat = swathSats[i];
        const pTop = latLngToVec3(sat.lat, sat.lng, sat.radius);
        const h = Math.max(4, sat.radius - sat.surfaceRadius);
        const midR = sat.surfaceRadius + h * 0.5;
        const pMid = latLngToVec3(sat.lat, sat.lng, midR);
        _vec3.set(pMid.x, pMid.y, pMid.z);
        _dirVec.set(pTop.x, pTop.y, pTop.z).normalize();
        _quat.setFromUnitVectors(_up, _dirVec);
        const swathRad = Math.min(7.5, Math.max(2.2, h * 0.28));
        _scale.set(swathRad, h, swathRad);
        _mat4.compose(_vec3, _quat, _scale);
        coneMesh.setMatrixAt(i, _mat4);
        _color.set(sat.color);
        coneMesh.setColorAt(i, _color);
      }
      coneMesh.instanceMatrix.needsUpdate = true;
      if (coneMesh.instanceColor) coneMesh.instanceColor.needsUpdate = true;
      entitiesGroup.add(coneMesh);
    }

    requestRenderRef.current();
  }, [
    aircraftEntities,
    airlineHubEntities,
    countryEntities,
    gisEntities,
    pinEntities,
    quakeEntities,
    railStationEntities,
    satelliteEntities,
    showDropStems,
    showSwathCones,
    surfaceAssetEntities,
  ]);

  // 11. Draw locked-target beacon, geodesic 100/250/500 km range rings, and link analysis arcs
  useEffect(() => {
    const { linkGroup } = sceneRefs.current;
    if (!linkGroup) return;
    disposeGroupChildren(linkGroup);
    if (!selectedEntity) {
      requestRenderRef.current();
      return;
    }

    const pos = latLngToVec3(selectedEntity.lat, selectedEntity.lng, selectedEntity.radius);
    const dir = new THREE.Vector3(pos.x, pos.y, pos.z).normalize();

    const ringGeo = new THREE.RingGeometry(1.9, 2.35, 32);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#22D3EE',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.position.set(pos.x, pos.y, pos.z);
    ringMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
    linkGroup.add(ringMesh);

    const baseP = latLngToVec3(selectedEntity.lat, selectedEntity.lng, selectedEntity.surfaceRadius);
    const topP = latLngToVec3(selectedEntity.lat, selectedEntity.lng, selectedEntity.radius + 9);
    const lineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(baseP.x, baseP.y, baseP.z),
      new THREE.Vector3(topP.x, topP.y, topP.z),
    ]);
    linkGroup.add(new THREE.Line(lineGeo, new THREE.LineBasicMaterial({ color: '#22D3EE', transparent: true, opacity: 0.85 })));

    const rangeRadiiKm = [
      { km: 100, color: '#22D3EE', opacity: 0.82 },
      { km: 250, color: '#38BDF8', opacity: 0.58 },
      { km: 500, color: '#0EA5E9', opacity: 0.36 },
    ];
    for (const rr of rangeRadiiKm) {
      const segs = computeGeodesicCircleSegments(
        selectedEntity.lat,
        selectedEntity.lng,
        rr.km,
        GLOBE_RADIUS + 0.45,
        64,
        (la, ln) => GLOBE_RADIUS + terrainOffsetAt(la, ln) + 0.45
      );
      const cGeo = new THREE.BufferGeometry();
      cGeo.setAttribute('position', new THREE.BufferAttribute(segs, 3));
      linkGroup.add(
        new THREE.LineSegments(cGeo, new THREE.LineBasicMaterial({ color: rr.color, transparent: true, opacity: rr.opacity }))
      );
    }

    if (showArcs && selectedEntity.links?.length) {
      for (const lnk of selectedEntity.links) {
        const arcPts = buildGreatCircleArcPoints(
          selectedEntity.lat,
          selectedEntity.lng,
          lnk.lat,
          lnk.lng,
          GLOBE_RADIUS + 0.5,
          lnk.lift ?? 5.5,
          28
        );
        const aGeo = new THREE.BufferGeometry();
        aGeo.setAttribute('position', new THREE.BufferAttribute(arcPts, 3));
        linkGroup.add(
          new THREE.Line(aGeo, new THREE.LineBasicMaterial({ color: lnk.color || '#22D3EE', transparent: true, opacity: 0.9 }))
        );
      }
    }

    requestRenderRef.current();
  }, [selectedEntity, showArcs, terrainOffsetAt]);

  // 12. Geodesic Measure Caliper rendering
  useEffect(() => {
    const { measureGroup } = sceneRefs.current;
    if (!measureGroup) return;
    disposeGroupChildren(measureGroup);

    for (const pt of measurePts) {
      const r = GLOBE_RADIUS + Math.max(0, elevationToSceneRadialOffset(pt.elevM, reliefExagg)) + 0.6;
      const pos = latLngToVec3(pt.lat, pt.lng, r);
      const markerGeo = new THREE.SphereGeometry(0.9, 12, 12);
      const markerMat = new THREE.MeshBasicMaterial({ color: '#F59E0B' });
      const marker = new THREE.Mesh(markerGeo, markerMat);
      marker.position.set(pos.x, pos.y, pos.z);
      measureGroup.add(marker);
    }

    if (measurePts.length === 2) {
      const [a, b] = measurePts;
      const arcPts = buildGreatCircleArcPoints(a.lat, a.lng, b.lat, b.lng, GLOBE_RADIUS + 0.85, 6.5, 48);
      const arcGeo = new THREE.BufferGeometry();
      arcGeo.setAttribute('position', new THREE.BufferAttribute(arcPts, 3));
      measureGroup.add(new THREE.Line(arcGeo, new THREE.LineBasicMaterial({ color: '#F59E0B', transparent: true, opacity: 0.95 })));
    }

    requestRenderRef.current();
  }, [measurePts, reliefExagg]);

  const flyToLatLng = (lat: number, lng: number, distance = 165, zoom = 5) => {
    const p = latLngToVec3(lat, lng, distance);
    _targetCamPos.set(p.x, p.y, p.z);
    flyTargetRef.current = _targetCamPos.clone();
    setHdFocusCoords({ lat, lng, zoom });
    requestRenderRef.current();
  };

  onEntitySelectedRef.current = (entity) => {
    setSelectedEntity(entity);
    if (entity) {
      flyToLatLng(entity.lat, entity.lng, entity.kind === 'country' ? 162 : 142, entity.kind === 'country' ? 5 : 6);
    }
  };

  const searchMatches = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    if (!q) return [];
    return allSearchable
      .filter((e) => e.label.toLowerCase().includes(q) || e.sublabel.toLowerCase().includes(q) || e.category.toLowerCase().includes(q))
      .slice(0, 7);
  }, [allSearchable, searchText]);

  const totalLiveCount = aircraftEntities.length + satelliteEntities.length + surfaceAssetEntities.length;
  const totalGisCount =
    railStationEntities.length +
    airlineHubEntities.length +
    gisEntities.length +
    quakeEntities.length +
    pinEntities.length;

  const measureStats = useMemo(() => {
    if (measurePts.length !== 2) return null;
    const km = geodesicKm(measurePts[0].lat, measurePts[0].lng, measurePts[1].lat, measurePts[1].lng);
    const brng = computeAzimuthDeg(measurePts[0].lat, measurePts[0].lng, measurePts[1].lat, measurePts[1].lng);
    return {
      km: Math.round(km),
      nm: Math.round(km * 0.539957),
      bearing: Math.round(brng),
    };
  }, [measurePts]);

  return (
    <div
      className="absolute inset-0 z-[45] w-full h-full min-h-[540px] bg-[#040812] text-slate-100 overflow-hidden select-none"
      data-testid="gotham-3d-globe"
    >
      {/* Isolated WebGL canvas mount (NO backdrop-filter siblings over it) */}
      <div ref={canvasMountRef} className="w-full h-full" />

      {/* TOP-LEFT Minimal Gaia 3D Operating Picture Spec Badge */}
      <div className="pointer-events-auto absolute top-3 left-3 z-20 flex items-center gap-2 px-2.5 py-1.5 rounded-md bg-[#060C18]/92 border border-cyan-500/35 text-[10px]">
        <Globe2 className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
        <div className="leading-tight">
          <div className="font-mono font-bold tracking-wider text-cyan-200 uppercase">
            Gaia 3D Operating Picture · High-Density Terrain
          </div>
          <div className="font-mono text-[9px] text-slate-400 flex items-center gap-2 flex-wrap">
            <span>$0 Free Open Data</span>
            <span>·</span>
            <span>
              {totalLiveCount.toLocaleString()} Live ({aircraftEntities.length} Air / {satelliteEntities.length} Sat)
            </span>
            <span>·</span>
            <span>{countryEntities.length} Nations</span>
            <span>·</span>
            <span>{totalGisCount} GIS</span>
            <span>·</span>
            <span className={demStatus === 'loaded' ? 'text-emerald-300' : 'text-amber-300'}>
              {demStatus === 'loaded' ? `DEM 3D (${reliefExagg}×)` : 'DEM Loading…'}
            </span>
            {hdTerrainEnabled && (
              <>
                <span>·</span>
                <span className={hdPatchStatus === 'ready' ? 'text-cyan-300' : 'text-slate-400'}>
                  {hdPatchStatus === 'ready'
                    ? `HD Terrain z${hdFocusCoords.zoom}`
                    : hdPatchStatus === 'loading'
                    ? 'HD Patch…'
                    : 'HD Standby'}
                </span>
              </>
            )}
            <span>·</span>
            <span>{geoStatus === 'loaded' ? 'Borders OK' : 'Borders…'}</span>
          </div>
        </div>
      </div>

      {/* TOP-RIGHT compact HUD toggle & Return to 2D */}
      <div className="pointer-events-auto absolute top-3 right-3 z-20 flex items-center gap-1.5">
        {onToggleOntology && (
          <button
            type="button"
            onClick={onToggleOntology}
            aria-pressed={Boolean(ontologyOpen)}
            aria-label="Toggle 3D Ontology Workbench"
            className={`px-2 py-1 rounded-md border text-[10px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
              ontologyOpen
                ? 'bg-teal-700 border-teal-400 text-white'
                : 'bg-[#060C18]/92 hover:bg-[#0D1A2E] border-slate-700 text-teal-300'
            }`}
          >
            Ontology
          </button>
        )}
        {onToggleGeotemporal && (
          <button
            type="button"
            onClick={onToggleGeotemporal}
            aria-pressed={Boolean(geotemporalOpen)}
            aria-label="Toggle 3D Geotemporal Scrubber"
            className={`px-2 py-1 rounded-md border text-[10px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
              geotemporalOpen
                ? 'bg-amber-600 border-amber-400 text-white'
                : 'bg-[#060C18]/92 hover:bg-[#0D1A2E] border-slate-700 text-amber-300'
            }`}
          >
            Geotemporal
          </button>
        )}
        <button
          type="button"
          onClick={() => setDockOpen((v) => !v)}
          title="Hide or show bottom command dock (Shortcut: H)"
          className="px-2 py-1 rounded-md bg-[#060C18]/92 hover:bg-[#0D1A2E] border border-slate-700 text-[10px] font-semibold text-slate-200 whitespace-nowrap shrink-0"
        >
          {dockOpen ? 'Hide HUD (H)' : 'Show HUD (H)'}
        </button>
        <button
          type="button"
          onClick={() => onExitTo2D()}
          aria-label="Return to 2D GEOINT Map"
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-cyan-950 hover:bg-cyan-900 border border-cyan-400/60 text-[10px] font-bold text-cyan-100 whitespace-nowrap shrink-0"
        >
          <MapIcon className="h-3 w-3 shrink-0" />
          <span>← 2D Map</span>
        </button>
      </div>

      {/* Compact Measure Caliper Readout */}
      {measureMode && (
        <div className="pointer-events-auto absolute top-14 left-3 z-20 px-2.5 py-1.5 rounded-md bg-[#060C18]/94 border border-amber-400/50 text-[10px] font-mono text-amber-200 flex items-center gap-2">
          <Ruler className="h-3.5 w-3.5 text-amber-400 shrink-0" />
          {measureStats ? (
            <span>
              {measureStats.km.toLocaleString()} km · {measureStats.nm.toLocaleString()} NM · Bearing {measureStats.bearing}°
            </span>
          ) : (
            <span>{measurePts.length === 0 ? 'Click 1st point on terrain…' : 'Click 2nd point for geodesic range…'}</span>
          )}
          <button
            type="button"
            onClick={() => {
              setMeasurePts([]);
              setMeasureMode(false);
            }}
            className="text-slate-400 hover:text-white ml-1"
            aria-label="Close measurement"
          >
            <X className="h-3 w-3" />
          </button>
        </div>
      )}

      {/* Selected Entity Dossier Card */}
      {selectedEntity && (
        <div
          role="dialog"
          aria-label={`3D Target Lock: ${selectedEntity.label}`}
          className="pointer-events-auto absolute top-14 right-3 z-30 w-[min(324px,90vw)] rounded-lg bg-[#060C18]/95 border border-cyan-400/60 shadow-2xl p-2.5 space-y-2 text-[10.5px]"
        >
          <div className="flex items-start justify-between gap-2 border-b border-slate-800 pb-1.5">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-[9px] font-mono uppercase tracking-wider text-cyan-300">
                <Crosshair className="h-3 w-3 shrink-0" />
                <span>{selectedEntity.category}</span>
              </div>
              <div className="font-bold text-[12px] text-white truncate mt-0.5">{selectedEntity.label}</div>
              <div className="text-[9.5px] text-slate-400 truncate">{selectedEntity.sublabel}</div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedEntity(null)}
              aria-label="Clear target lock"
              className="p-0.5 text-slate-400 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1 text-[9.5px]">
            <div className="rounded bg-[#0A1324] px-1.5 py-1 border border-slate-800">
              <span className="text-slate-400">Lat / Lng</span>
              <div className="font-mono text-slate-200">
                {selectedEntity.lat.toFixed(3)}°, {selectedEntity.lng.toFixed(3)}°
              </div>
            </div>
            <div className="rounded bg-[#0A1324] px-1.5 py-1 border border-slate-800">
              <span className="text-slate-400">Range Rings / Links</span>
              <div className="font-mono text-cyan-300">
                100/250/500 km · {selectedEntity.links?.length || 0} arcs
              </div>
            </div>
          </div>

          <div className="space-y-1 max-h-36 overflow-y-auto">
            {selectedEntity.details.map((d, i) => (
              <div key={i} className="flex justify-between gap-2 text-[9.5px] border-b border-slate-800/60 pb-0.5">
                <span className="text-slate-400 shrink-0">{d.label}</span>
                <span className="text-slate-100 text-right truncate">{d.value}</span>
              </div>
            ))}
          </div>

          <div className="text-[8.5px] text-slate-400 font-mono truncate">Source: {selectedEntity.source}</div>

          <div className="flex items-center gap-1.5 pt-0.5">
            <button
              type="button"
              onClick={() => {
                if (selectedEntity.rawCountry) {
                  onSelectWorldCountry(selectedEntity.rawCountry);
                  onNotify?.(`Opened full dossier for ${selectedEntity.rawCountry.name}.`);
                } else if (selectedEntity.rawRailStation) {
                  onSelectRailStation(selectedEntity.rawRailStation);
                } else if (selectedEntity.rawAirlineHub) {
                  onSelectAirlineHub(selectedEntity.rawAirlineHub);
                } else if (selectedEntity.rawAsset) {
                  onSelectAsset(selectedEntity.rawAsset);
                  onExitTo2D({ lat: selectedEntity.lat, lng: selectedEntity.lng, zoom: 7 });
                } else if (selectedEntity.rawPin) {
                  onSelectPin(selectedEntity.rawPin.id);
                  onExitTo2D({ lat: selectedEntity.lat, lng: selectedEntity.lng, zoom: 9 });
                } else if (selectedEntity.rawGis) {
                  onSelectGisFeature(selectedEntity.rawGis);
                  onExitTo2D({ lat: selectedEntity.lat, lng: selectedEntity.lng, zoom: 7 });
                }
              }}
              className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1 rounded bg-cyan-700 hover:bg-cyan-600 text-white text-[10px] font-semibold"
            >
              <ExternalLink className="h-3 w-3 shrink-0" />
              <span>
                {selectedEntity.rawCountry
                  ? 'Full Dossier'
                  : selectedEntity.rawRailStation
                  ? 'Live Rail Board'
                  : selectedEntity.rawAirlineHub
                  ? 'Live Air Board'
                  : 'Inspect on 2D'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onExitTo2D({ lat: selectedEntity.lat, lng: selectedEntity.lng, zoom: 8 })}
              className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-semibold"
            >
              2D Focus
            </button>
          </div>
        </div>
      )}

      {/* UNIFIED COLLAPSIBLE BOTTOM GAIA COMMAND DOCK */}
      <div className={`${geotemporalOpen ? 'hidden' : 'flex'} pointer-events-auto absolute bottom-3 left-1/2 -translate-x-1/2 z-20 flex-col items-center w-[min(1060px,96vw)]`}>
        <button
          type="button"
          onClick={() => setDockOpen((v) => !v)}
          className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-t-md bg-[#060C18]/94 border border-b-0 border-cyan-500/35 text-[9px] font-mono uppercase tracking-wider text-cyan-200 hover:text-white"
        >
          {dockOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronUp className="h-3 w-3" />}
          <span>{dockOpen ? 'Hide Controls' : 'Show Gaia Dock'}</span>
        </button>

        {dockOpen && (
          <div className="w-full rounded-lg bg-[#060C18]/94 border border-cyan-500/35 shadow-2xl px-2.5 py-2 space-y-1.5 text-[10px]">
            {/* Row 1: Search + Gaia Basemap Switcher + Terrain Relief + Presets + Instruments */}
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="relative flex-1 min-w-[165px] max-w-[230px]">
                <Search className="h-3 w-3 text-cyan-400 absolute left-2 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="Lock country, callsign, NORAD…"
                  aria-label="Search 3D Gotham globe"
                  className="w-full pl-6 pr-2 py-1 rounded bg-[#0A1324] border border-slate-700 text-[10px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
                />
                {searchMatches.length > 0 && (
                  <div className="absolute bottom-full left-0 mb-1 w-72 rounded-md bg-[#060C18] border border-cyan-500/40 shadow-xl overflow-hidden z-40">
                    {searchMatches.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          setSelectedEntity(m);
                          flyToLatLng(m.lat, m.lng, m.kind === 'country' ? 162 : 142, m.kind === 'country' ? 5 : 6);
                          setSearchText('');
                        }}
                        className="w-full text-left px-2 py-1 hover:bg-cyan-950/70 border-b border-slate-800/70 last:border-b-0 flex items-center justify-between gap-2"
                      >
                        <span className="truncate text-slate-100 font-medium">{m.label}</span>
                        <span className="text-[8.5px] font-mono text-cyan-300 shrink-0">{m.category}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* 4 Free Gaia Basemap Styles */}
              <div className="inline-flex rounded bg-[#0A1324] border border-slate-700 p-[2px]">
                {(
                  [
                    { id: 'satellite', label: 'Satellite' },
                    { id: 'tactical', label: 'Gaia Dark' },
                    { id: 'topo', label: 'Topo DEM' },
                    { id: 'wireframe', label: 'Wireframe' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSurfaceMode(m.id)}
                    className={`px-1.5 py-0.5 rounded font-semibold text-[9.5px] ${
                      surfaceMode === m.id ? 'bg-cyan-700 text-white' : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              {/* 3D Terrain Exaggeration */}
              <div className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#0A1324] border border-slate-700 text-[9px] text-slate-300">
                <Mountain className="h-3 w-3 text-emerald-400 shrink-0" />
                <span>Relief</span>
                {[1, 4, 7].map((x) => (
                  <button
                    key={x}
                    type="button"
                    onClick={() => setReliefExagg(x)}
                    className={`px-1 rounded font-mono ${
                      reliefExagg === x ? 'bg-emerald-700 text-white font-bold' : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {x}×
                  </button>
                ))}
              </div>

              {/* Camera Theater Presets */}
              <div className="flex flex-wrap items-center gap-1">
                {GOTHAM_CAMERA_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => flyToLatLng(p.lat, p.lng, p.distance, p.id === 'global' ? 4 : 5)}
                    className="px-1.5 py-0.5 rounded bg-[#0A1324] hover:bg-slate-800 border border-slate-700 text-[9.5px] text-slate-200"
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              {/* Gaia Tactical Tools */}
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setMeasureMode((v) => !v);
                    setMeasurePts([]);
                  }}
                  title="Measure geodesic distance between 2 points on 3D globe"
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9.5px] font-semibold ${
                    measureMode ? 'bg-amber-700 text-white border-amber-400' : 'bg-[#0A1324] text-slate-300 border-slate-700 hover:bg-slate-800'
                  }`}
                >
                  <Ruler className="h-2.5 w-2.5" />
                  <span>Measure</span>
                </button>
                <button
                  type="button"
                  onClick={() => setUtcTerminator((v) => !v)}
                  title="Toggle real-time UTC solar day/night terminator lighting"
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9.5px] font-semibold ${
                    utcTerminator ? 'bg-amber-800 text-amber-100 border-amber-400' : 'bg-[#0A1324] text-slate-300 border-slate-700 hover:bg-slate-800'
                  }`}
                >
                  <Sun className="h-2.5 w-2.5" />
                  <span>UTC Sun</span>
                </button>
                <button
                  type="button"
                  onClick={() => setAutoSpin((v) => !v)}
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9.5px] font-semibold ${
                    autoSpin ? 'bg-cyan-800 text-white border-cyan-400' : 'bg-[#0A1324] text-slate-300 border-slate-700 hover:bg-slate-800'
                  }`}
                >
                  <Sparkles className="h-2.5 w-2.5" />
                  <span>Spin</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedEntity(null);
                    flyToLatLng(20, 18, 305, 4);
                  }}
                  title="Reset camera to global view"
                  aria-label="Reset 3D camera"
                  className="p-1 rounded bg-[#0A1324] hover:bg-slate-800 border border-slate-700 text-slate-300"
                >
                  <RotateCcw className="h-3 w-3" />
                </button>
              </div>
            </div>

            {/* Row 2: Live Cursor Telemetry Strip + High-Density Layers */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-800/80">
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { label: 'Live', on: showLiveTracks, toggle: () => setShowLiveTracks((v) => !v), color: '#38BDF8' },
                    { label: 'HD Swarm', on: hdSwarmEnabled, toggle: () => setHdSwarmEnabled((v) => !v), color: '#F97316' },
                    { label: 'HD Terrain', on: hdTerrainEnabled, toggle: () => setHdTerrainEnabled((v) => !v), color: '#10B981' },
                    { label: 'Drop-Stems', on: showDropStems, toggle: () => setShowDropStems((v) => !v), color: '#F59E0B' },
                    { label: 'Sat Cones', on: showSwathCones, toggle: () => setShowSwathCones((v) => !v), color: '#A855F7' },
                    { label: 'Orbits', on: showOrbits, toggle: () => setShowOrbits((v) => !v), color: '#C084FC' },
                    { label: 'Arcs', on: showArcs, toggle: () => setShowArcs((v) => !v), color: '#F59E0B' },
                    { label: 'Borders', on: showBorders, toggle: () => setShowBorders((v) => !v), color: '#22D3EE' },
                    { label: 'Nations', on: showCountries3D, toggle: () => setShowCountries3D((v) => !v), color: '#38BDF8' },
                    { label: 'Cables', on: showCables, toggle: () => setShowCables((v) => !v), color: '#06B6D4' },
                    { label: 'Rail', on: showRail, toggle: () => setShowRail((v) => !v), color: '#10B981' },
                    { label: 'Air Hubs', on: showAir, toggle: () => setShowAir((v) => !v), color: '#7DD3FC' },
                    { label: 'Quakes', on: showQuakes3D, toggle: () => setShowQuakes3D((v) => !v), color: '#EF4444' },
                    { label: 'Pins', on: showPins3D, toggle: () => setShowPins3D((v) => !v), color: '#2DD4BF' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    onClick={item.toggle}
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-semibold border transition-colors ${
                      item.on
                        ? 'bg-[#0C1D33] text-slate-100 border-cyan-500/45'
                        : 'bg-[#060C18] text-slate-500 border-slate-800 hover:text-slate-300'
                    }`}
                  >
                    <span
                      className="h-1.5 w-1.5 rounded-full shrink-0"
                      style={{ backgroundColor: item.on ? item.color : '#475569' }}
                    />
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>

              {/* Zero-rerender live cursor coordinates & DEM elevation */}
              <div className="inline-flex items-center gap-2 px-2 py-0.5 rounded bg-[#0A1324] border border-slate-800 font-mono text-[9px] text-slate-300 tabular-nums shrink-0">
                <Compass className="h-2.5 w-2.5 text-cyan-400" />
                <span ref={cursorLatLngRef}>Hover globe</span>
                <span className="text-slate-600">|</span>
                <span ref={cursorElevRef} className="text-emerald-300">DEM —</span>
                <span className="text-slate-600">|</span>
                <span ref={cursorGridRef} className="text-cyan-300">GRID —</span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
