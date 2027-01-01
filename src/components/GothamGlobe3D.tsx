import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ChevronDown,
  ChevronUp,
  Compass,
  Cpu,
  Crosshair,
  ExternalLink,
  Globe2,
  Layers,
  Map as MapIcon,
  Mountain,
  Play,
  RotateCcw,
  Ruler,
  Search,
  Sparkles,
  Square,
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
  computeGaiaDiveFramePose,
  computeHorizonLimbPose,
  computeObliqueDiveCameraPose,
  computeScaledAltitudeRadius,
  computeSensorFrustumBeam,
  extractCountryBorderSegments,
  geodesicKm,
  latLngToVec3,
  sampleGreatCircleArcPoint,
  vec3ToLatLng,
  type GaiaDiveCurveSpec,
  type WorldBorderGeoJson,
} from '../utils/gothamGlobeMath';
import {
  buildOsmBuildingsGeometryBuffers,
  type OsmBuildingFootprint,
} from '../utils/osmBuildings';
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
  sampleElevationFromPatches,
  type GaiaBasemapLayer,
  type GlobalDemDataset,
  type RegionalPatchMeshData,
} from '../utils/gaiaTileLoader';
import { toGridLocator } from '../utils/geo';
import {
  buildConcentricRangeRings,
  buildCoverageWebSpecs,
  computeSensorPassWindows,
  destinationPoint,
  getOpticSpec,
  type OpticMode,
  type SensorPlatform,
  type SensorTaskOrder,
  type TaskingArcLink,
} from '../utils/gothamTaskingEngine';
import { GothamPassRadarInset } from './GothamPassRadarInset';
import { GothamMavenOodaConsole } from './GothamMavenOodaConsole';
import {
  GothamLayerTreeDrawer,
  type GothamLayerTreeItem,
  type GothamVantagePreset,
} from './GothamLayerTreeDrawer';

type SurfaceMode = 'tactical' | 'strategic' | 'satellite' | 'topo' | 'wireframe';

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
  taskingOpen?: boolean;
  taskingArcs?: TaskingArcLink[];
  taskingOrders?: SensorTaskOrder[];
  selectedTaskOrderId?: string | null;
  passProgress?: number;
  onPassProgressChange?: (p: number) => void;
  showRangeRings?: boolean;
  aoiCenter?: { lat: number; lng: number } | null;
  opticMode?: OpticMode;
  onToggleOntology?: () => void;
  onToggleGeotemporal?: () => void;
  onToggleTasking?: () => void;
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
const _projVec = new THREE.Vector3();
const _camToAnchor = new THREE.Vector3();
const _anchorNorm = new THREE.Vector3();

interface ArcTracerSpec {
  mesh: THREE.Mesh;
  fromLat: number;
  fromLng: number;
  toLat: number;
  toLng: number;
  baseRadius: number;
  lift: number;
  phase: number;
}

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
    } else if (mode === 'strategic') {
      // Video-4 cool slate-blue matte globe backdrop
      oceanGrad.addColorStop(0, '#1D2736');
      oceanGrad.addColorStop(0.5, '#151E2B');
      oceanGrad.addColorStop(1, '#1D2736');
    } else if (mode === 'wireframe') {
      oceanGrad.addColorStop(0, '#05080F');
      oceanGrad.addColorStop(1, '#030509');
    } else {
      oceanGrad.addColorStop(0, '#071222');
      oceanGrad.addColorStop(0.5, '#050D1A');
      oceanGrad.addColorStop(1, '#071222');
    }
    ctx.fillStyle = oceanGrad;
    ctx.fillRect(0, 0, width, height);
  }

  // Tactical lat/lon graticule every 15° (finer 10° grid in strategic/wireframe)
  const stepDeg = mode === 'strategic' || mode === 'wireframe' ? 10 : 15;
  ctx.strokeStyle =
    mode === 'wireframe'
      ? 'rgba(148, 163, 184, 0.24)'
      : mode === 'strategic'
      ? 'rgba(148, 163, 184, 0.16)'
      : mode === 'satellite'
      ? 'rgba(34, 211, 238, 0.08)'
      : 'rgba(34, 211, 238, 0.13)';
  ctx.lineWidth = mode === 'wireframe' ? 0.95 : 0.75;
  for (let lon = -180; lon <= 180; lon += stepDeg) {
    const x = lonToX(lon);
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let lat = -80; lat <= 80; lat += stepDeg) {
    const y = latToY(lat);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  // Draw crisp vector coastline overlays when raster hasn't arrived or in wireframe/strategic/tactical mode
  if (geoJson?.features?.length && (!loadedRaster || mode === 'wireframe' || mode === 'strategic' || mode === 'tactical')) {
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
        ctx.fillStyle =
          mode === 'topo'
            ? '#1E3A2F'
            : mode === 'strategic'
            ? '#334155'
            : '#10213A';
        ctx.fill();
      }
      ctx.strokeStyle =
        mode === 'wireframe'
          ? 'rgba(203, 213, 225, 0.58)'
          : mode === 'strategic'
          ? 'rgba(203, 213, 225, 0.42)'
          : mode === 'tactical'
          ? 'rgba(56, 189, 248, 0.35)'
          : 'rgba(56, 189, 248, 0.5)';
      ctx.lineWidth = mode === 'wireframe' ? 1.25 : 0.85;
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
  taskingOpen,
  taskingArcs = [],
  taskingOrders = [],
  selectedTaskOrderId = null,
  passProgress,
  onPassProgressChange,
  showRangeRings = false,
  aoiCenter = null,
  opticMode = 'standard',
  onToggleOntology,
  onToggleGeotemporal,
  onToggleTasking,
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
  const calloutContainerRef = useRef<HTMLDivElement | null>(null);
  const calloutLineRef = useRef<SVGLineElement | null>(null);
  const calloutDotRef = useRef<SVGCircleElement | null>(null);
  const calloutTagRef = useRef<HTMLDivElement | null>(null);
  const calloutAnchorWorldRef = useRef<THREE.Vector3 | null>(null);

  const sceneRefs = useRef<{
    scene?: THREE.Scene;
    renderer?: THREE.WebGLRenderer;
    camera?: THREE.PerspectiveCamera;
    controls?: OrbitControls;
    globeMesh?: THREE.Mesh;
    atmoMesh?: THREE.Mesh;
    starField?: THREE.Points;
    globeGeo?: THREE.SphereGeometry;
    globeBasePositions?: Float32Array;
    globeMat?: THREE.MeshStandardMaterial;
    sunLight?: THREE.DirectionalLight;
    rimLight?: THREE.DirectionalLight;
    ambientLight?: THREE.AmbientLight;
    hdPatchesGroup?: THREE.Group;
    osmBuildingsGroup?: THREE.Group;
    bordersGroup?: THREE.Group;
    vectorsGroup?: THREE.Group;
    entitiesGroup?: THREE.Group;
    linkGroup?: THREE.Group;
    taskingGroup?: THREE.Group;
    swarmGroup?: THREE.Group;
    coverageWebGroup?: THREE.Group;
    measureGroup?: THREE.Group;
    eqRing?: THREE.Mesh;
    maxAnisotropy: number;
    isSoftwareGl: boolean;
  }>({ maxAnisotropy: 1, isSoftwareGl: false });

  const pickMeshesRef = useRef<Array<{ mesh: THREE.InstancedMesh; entities: GothamEntity[] }>>([]);
  const onEntitySelectedRef = useRef<(entity: GothamEntity | null) => void>(() => {});
  const flyTargetRef = useRef<THREE.Vector3 | null>(null);
  const flyLookAtRef = useRef<THREE.Vector3 | null>(null);
  const flyDiveRef = useRef<{
    spec: GaiaDiveCurveSpec;
    startMs: number;
    durationMs: number;
  } | null>(null);
  const mudPatchesRef = useRef<RegionalPatchMeshData[]>([]);
  const mudAnimRefs = useRef<{
    diamond?: THREE.Mesh;
    diamondDir?: THREE.Vector3;
    diamondBasePos?: THREE.Vector3;
    pulseRing?: THREE.Mesh;
  }>({});
  const linkTracersRef = useRef<ArcTracerSpec[]>([]);
  const taskingTracersRef = useRef<ArcTracerSpec[]>([]);
  const osmCacheRef = useRef<Map<string, OsmBuildingFootprint[]>>(new Map());
  const autoSpinRef = useRef(false);
  const replayActiveRef = useRef(false);
  const requestRenderRef = useRef<() => void>(() => {});
  const demRef = useRef<GlobalDemDataset | null>(null);
  const reliefExaggRef = useRef(4);
  const measureActiveRef = useRef(false);

  const [surfaceMode, setSurfaceMode] = useState<SurfaceMode>('satellite');
  const [reliefExagg, setReliefExagg] = useState<number>(4);
  const [hdTerrainEnabled, setHdTerrainEnabled] = useState(true);
  const [hdSwarmEnabled, setHdSwarmEnabled] = useState(true);
  const [swarmMode, setSwarmMode] = useState<'all' | 'focused' | 'off'>('all');
  const [showDropStems, setShowDropStems] = useState(true);
  const [showSwathCones, setShowSwathCones] = useState(false);
  const [showCoverageWeb, setShowCoverageWeb] = useState(true);
  const [showOsmBuildings, setShowOsmBuildings] = useState(true);
  const [mudMode, setMudMode] = useState(false);
  const [mudSurfaceRadius, setMudSurfaceRadius] = useState<number | null>(null);
  const [osmBuildings, setOsmBuildings] = useState<OsmBuildingFootprint[]>([]);
  const [osmStatus, setOsmStatus] = useState<'idle' | 'loading' | 'ready' | 'unavailable'>('idle');
  const [layerTreeOpen, setLayerTreeOpen] = useState(false);
  const [mavenOodaOpen, setMavenOodaOpen] = useState(false);
  const [utcTerminator, setUtcTerminator] = useState(false);
  const [localPassProgress, setLocalPassProgress] = useState(0.42);
  const [replayActive, setReplayActive] = useState(false);
  const effectivePassProgress = passProgress ?? localPassProgress;
  const setEffectivePassProgress = (p: number) => {
    const clamped = Math.max(0, Math.min(1, p));
    if (onPassProgressChange) onPassProgressChange(clamped);
    else setLocalPassProgress(clamped);
  };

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

  useEffect(() => {
    replayActiveRef.current = replayActive;
  }, [replayActive]);

  const mudModeRef = useRef(false);

  useEffect(() => {
    mudModeRef.current = mudMode;
    const {
      controls,
      camera,
      scene,
      globeMesh,
      atmoMesh,
      starField,
      bordersGroup,
      vectorsGroup,
      coverageWebGroup,
      swarmGroup,
      eqRing,
    } = sceneRefs.current;
    if (controls && mudMode) {
      controls.minDistance = 0.015;
    } else if (controls && !flyDiveRef.current) {
      controls.minDistance = 110;
    }
    if (camera) {
      const nextNear = mudMode ? 0.002 : 0.5;
      const nextFar = mudMode ? 45 : 2200;
      if (camera.near !== nextNear || camera.far !== nextFar) {
        camera.near = nextNear;
        camera.far = nextFar;
        camera.updateProjectionMatrix();
      }
    }
    if (!flyDiveRef.current && scene) {
      scene.fog = mudMode ? new THREE.FogExp2('#071222', 5.2) : null;
      if (scene.background instanceof THREE.Color) {
        scene.background.set(mudMode ? '#071222' : '#040812');
      }
      if (globeMesh) globeMesh.visible = !mudMode;
      if (atmoMesh) atmoMesh.visible = !mudMode;
      if (starField) starField.visible = !mudMode;
      if (bordersGroup) bordersGroup.visible = !mudMode;
      if (vectorsGroup) vectorsGroup.visible = !mudMode;
      if (coverageWebGroup) coverageWebGroup.visible = !mudMode;
      if (swarmGroup) swarmGroup.visible = !mudMode;
      if (eqRing) eqRing.visible = !mudMode;
    }
    requestRenderRef.current();
  }, [mudMode]);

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
            ? typeof a.altitudeMeters === 'number' && a.altitudeMeters > 0
              ? `${Math.round(a.altitudeMeters / 1000)} km`
              : '—'
            : typeof a.altitudeMeters === 'number' && a.altitudeMeters > 0
              ? `${Math.round(a.altitudeMeters * 3.28084)} ft`
              : '—';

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
    const starMat = new THREE.PointsMaterial({ color: '#94A3B8', size: 1.5, transparent: true, opacity: 0.55, fog: false });
    const starField = new THREE.Points(starGeo, starMat);
    scene.add(starField);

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
      polygonOffset: true,
      polygonOffsetFactor: 2,
      polygonOffsetUnits: 2,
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
      fog: false,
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
      fog: false,
    });
    const eqRing = new THREE.Mesh(eqRingGeo, eqRingMat);
    eqRing.rotation.x = Math.PI / 2;
    scene.add(eqRing);

    const hdPatchesGroup = new THREE.Group();
    const osmBuildingsGroup = new THREE.Group();
    const bordersGroup = new THREE.Group();
    const vectorsGroup = new THREE.Group();
    const entitiesGroup = new THREE.Group();
    const linkGroup = new THREE.Group();
    const taskingGroup = new THREE.Group();
    const swarmGroup = new THREE.Group();
    const coverageWebGroup = new THREE.Group();
    const measureGroup = new THREE.Group();
    scene.add(hdPatchesGroup, osmBuildingsGroup, bordersGroup, vectorsGroup, entitiesGroup, linkGroup, taskingGroup, swarmGroup, coverageWebGroup, measureGroup);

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
      atmoMesh,
      starField,
      globeGeo,
      globeBasePositions,
      globeMat,
      sunLight,
      rimLight,
      ambientLight,
      hdPatchesGroup,
      osmBuildingsGroup,
      bordersGroup,
      vectorsGroup,
      entitiesGroup,
      linkGroup,
      taskingGroup,
      swarmGroup,
      coverageWebGroup,
      measureGroup,
      eqRing,
      maxAnisotropy: maxAniso,
      isSoftwareGl,
    };

    const spaceBgColor = new THREE.Color('#040812');
    const mudBgColor = new THREE.Color('#071222');
    const mudFog = new THREE.FogExp2('#071222', 5.2);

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
        if (flyDiveRef.current) {
          const dive = flyDiveRef.current;
          const rawT = isSoftwareGl
            ? 1
            : Math.min(1, Math.max(0, (now - dive.startMs) / dive.durationMs));
          const pose = computeGaiaDiveFramePose(dive.spec, rawT);
          camera.position.set(pose.position.x, pose.position.y, pose.position.z);
          controls.target.set(pose.lookAt.x, pose.lookAt.y, pose.lookAt.z);
          if (rawT >= 1) {
            flyDiveRef.current = null;
            controls.minDistance = mudModeRef.current ? 0.015 : 110;
          } else {
            needsMore = true;
          }
        } else {
          if (flyTargetRef.current) {
            if (isSoftwareGl) {
              camera.position.copy(flyTargetRef.current);
              flyTargetRef.current = null;
            } else {
              camera.position.x = THREE.MathUtils.damp(camera.position.x, flyTargetRef.current.x, 5.5, dt);
              camera.position.y = THREE.MathUtils.damp(camera.position.y, flyTargetRef.current.y, 5.5, dt);
              camera.position.z = THREE.MathUtils.damp(camera.position.z, flyTargetRef.current.z, 5.5, dt);
              if (camera.position.distanceTo(flyTargetRef.current) < 0.0015) {
                camera.position.copy(flyTargetRef.current);
                flyTargetRef.current = null;
              } else {
                needsMore = true;
              }
            }
          }
          if (flyLookAtRef.current) {
            if (isSoftwareGl) {
              controls.target.copy(flyLookAtRef.current);
              flyLookAtRef.current = null;
            } else {
              controls.target.x = THREE.MathUtils.damp(controls.target.x, flyLookAtRef.current.x, 5.5, dt);
              controls.target.y = THREE.MathUtils.damp(controls.target.y, flyLookAtRef.current.y, 5.5, dt);
              controls.target.z = THREE.MathUtils.damp(controls.target.z, flyLookAtRef.current.z, 5.5, dt);
              if (controls.target.distanceTo(flyLookAtRef.current) < 0.0008) {
                controls.target.copy(flyLookAtRef.current);
                flyLookAtRef.current = null;
              } else {
                needsMore = true;
              }
            }
          }
        }

        // Smooth altitude-coupled Gaia horizon haze & coarse-sphere handoff during Space ↔ Mud flight
        const camAlt = camera.position.length() - GLOBE_RADIUS;
        if (flyDiveRef.current || mudModeRef.current) {
          const fogBlend =
            mudModeRef.current && !flyDiveRef.current
              ? 1
              : THREE.MathUtils.clamp((0.65 - camAlt) / 0.55, 0, 1);
          if (fogBlend > 0.01) {
            mudFog.density = 5.2 * fogBlend;
            scene.fog = mudFog;
          } else {
            scene.fog = null;
          }
          if (scene.background instanceof THREE.Color) {
            scene.background.lerpColors(spaceBgColor, mudBgColor, fogBlend);
          }
          const inOrbitalView = !(mudModeRef.current && !flyDiveRef.current) && camAlt > 0.42;
          globeMesh.visible = inOrbitalView;
          atmoMesh.visible = inOrbitalView;
          starField.visible = inOrbitalView;
          bordersGroup.visible = inOrbitalView;
          vectorsGroup.visible = inOrbitalView;
          coverageWebGroup.visible = inOrbitalView;
          swarmGroup.visible = inOrbitalView;
          eqRing.visible = inOrbitalView;
          const nextNear = camAlt < 0.85 ? 0.002 : 0.5;
          const nextFar = camAlt < 0.85 ? 45 : 2200;
          if (camera.near !== nextNear || camera.far !== nextFar) {
            camera.near = nextNear;
            camera.far = nextFar;
            camera.updateProjectionMatrix();
          }
        } else if (scene.fog || !globeMesh.visible || camera.near !== 0.5 || camera.far !== 2200) {
          scene.fog = null;
          if (scene.background instanceof THREE.Color) {
            scene.background.copy(spaceBgColor);
          }
          globeMesh.visible = true;
          atmoMesh.visible = true;
          starField.visible = true;
          bordersGroup.visible = true;
          vectorsGroup.visible = true;
          coverageWebGroup.visible = true;
          swarmGroup.visible = true;
          eqRing.visible = true;
          if (camera.near !== 0.5 || camera.far !== 2200) {
            camera.near = 0.5;
            camera.far = 2200;
            camera.updateProjectionMatrix();
          }
        }

        // Smooth Palantir Gaia beacon spin, hover, & expanding reticle pulse
        const mAnim = mudAnimRefs.current;
        if (!isSoftwareGl && (mAnim.diamond || mAnim.pulseRing)) {
          if (mAnim.diamond && mAnim.diamondDir && mAnim.diamondBasePos) {
            mAnim.diamond.rotateOnWorldAxis(mAnim.diamondDir, dt * 1.15);
            const bob = Math.sin(now * 0.0026) * 0.00045;
            mAnim.diamond.position
              .copy(mAnim.diamondBasePos)
              .addScaledVector(mAnim.diamondDir, bob);
          }
          if (mAnim.pulseRing) {
            const cycle = (now * 0.00045) % 1;
            const ringScale = 1 + cycle * 1.35;
            mAnim.pulseRing.scale.set(ringScale, ringScale, 1);
            const ringMat = mAnim.pulseRing.material as THREE.MeshBasicMaterial;
            ringMat.opacity = (1 - cycle) * 0.72;
          }
          needsMore = true;
        }

        const animateTracers = !isSoftwareGl || replayActiveRef.current;
        const allTracers = [...linkTracersRef.current, ...taskingTracersRef.current];
        if (allTracers.length > 0) {
          for (let i = 0; i < allTracers.length; i++) {
            const tr = allTracers[i];
            const t = animateTracers ? (now * 0.00024 + tr.phase) % 1 : (0.35 + tr.phase) % 1;
            const p = sampleGreatCircleArcPoint(
              tr.fromLat,
              tr.fromLng,
              tr.toLat,
              tr.toLng,
              t,
              tr.baseRadius,
              tr.lift
            );
            tr.mesh.position.set(p.x, p.y, p.z);
          }
          if (!isSoftwareGl) {
            needsMore = true;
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

        // Zero-rerender screen-space callout leader projection
        const calloutWrap = calloutContainerRef.current;
        const anchor = calloutAnchorWorldRef.current;
        if (calloutWrap && anchor) {
          _camToAnchor.subVectors(camera.position, anchor);
          _anchorNorm.copy(anchor).normalize();
          const facingCam = _camToAnchor.dot(_anchorNorm) > -0.04;
          _projVec.copy(anchor).project(camera);
          const visible = facingCam && _projVec.z >= -1 && _projVec.z <= 1;
          if (visible) {
            const vw = mount?.clientWidth || width;
            const vh = mount?.clientHeight || height;
            const sx = (_projVec.x * 0.5 + 0.5) * vw;
            const sy = (-_projVec.y * 0.5 + 0.5) * vh;
            const tagW = 208;
            const tagH = 44;
            const rawTx = sx > vw * 0.62 ? sx - tagW - 44 : sx + 44;
            const rawTy = sy < 136 ? sy + 28 : sy - 42;
            const tx = Math.max(14, Math.min(vw - tagW - 14, rawTx));
            const ty = Math.max(66, Math.min(vh - tagH - 138, rawTy));
            const anchorEdgeX = rawTx < sx ? tx + tagW : tx;
            const anchorEdgeY = ty + 16;
            calloutWrap.style.opacity = '1';
            if (calloutLineRef.current) {
              calloutLineRef.current.setAttribute('x1', sx.toFixed(1));
              calloutLineRef.current.setAttribute('y1', sy.toFixed(1));
              calloutLineRef.current.setAttribute('x2', anchorEdgeX.toFixed(1));
              calloutLineRef.current.setAttribute('y2', anchorEdgeY.toFixed(1));
            }
            if (calloutDotRef.current) {
              calloutDotRef.current.setAttribute('cx', sx.toFixed(1));
              calloutDotRef.current.setAttribute('cy', sy.toFixed(1));
            }
            if (calloutTagRef.current) {
              calloutTagRef.current.style.transform = `translate3d(${tx.toFixed(1)}px, ${ty.toFixed(1)}px, 0)`;
            }
          } else {
            calloutWrap.style.opacity = '0';
          }
        } else if (calloutWrap) {
          calloutWrap.style.opacity = '0';
        }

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
      flyLookAtRef.current = null;
      flyDiveRef.current = null;
      setReplayActive(false);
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
      disposeGroupChildren(osmBuildingsGroup);
      disposeGroupChildren(bordersGroup);
      disposeGroupChildren(vectorsGroup);
      disposeGroupChildren(entitiesGroup);
      disposeGroupChildren(linkGroup);
      disposeGroupChildren(taskingGroup);
      disposeGroupChildren(swarmGroup);
      disposeGroupChildren(coverageWebGroup);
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

  // 6. Lighting mode: Tactical Command vs Real-Time UTC Solar Terminator vs Local Mud Raking Sun
  useEffect(() => {
    const { sunLight, rimLight, ambientLight } = sceneRefs.current;
    if (!sunLight || !rimLight || !ambientLight) return;

    if (utcTerminator) {
      const sub = computeSubSolarPoint(new Date());
      const sunPos = latLngToVec3(sub.lat, sub.lng, 360);
      sunLight.position.set(sunPos.x, sunPos.y, sunPos.z);
      sunLight.intensity = 1.52;
      ambientLight.intensity = 0.22;
      rimLight.intensity = 0.34;
    } else if (mudMode) {
      const localP = latLngToVec3(hdFocusCoords.lat, hdFocusCoords.lng, 1);
      const up = new THREE.Vector3(localP.x, localP.y, localP.z).normalize();
      const east = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), up);
      if (east.lengthSq() < 1e-6) east.set(1, 0, 0);
      else east.normalize();
      const north = new THREE.Vector3().crossVectors(up, east).normalize();
      const rakingDir = up
        .clone()
        .multiplyScalar(220)
        .addScaledVector(east, 145)
        .addScaledVector(north, 110);
      sunLight.position.copy(rakingDir);
      sunLight.intensity = 1.55;
      ambientLight.intensity = 0.95;
      rimLight.intensity = 0.62;
    } else {
      sunLight.position.set(220, 140, 260);
      sunLight.intensity = 1.38;
      ambientLight.intensity = 0.92;
      rimLight.intensity = 0.55;
    }
    requestRenderRef.current();
  }, [utcTerminator, mudMode, hdFocusCoords.lat, hdFocusCoords.lng]);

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

    if (!hdTerrainEnabled || surfaceMode === 'wireframe' || surfaceMode === 'strategic') {
      disposeGroupChildren(hdPatchesGroup);
      mudPatchesRef.current = [];
      setHdPatchStatus('idle');
      requestRenderRef.current();
      return;
    }

    let cancelled = false;
    setHdPatchStatus('loading');
    const imageryLayer: GaiaBasemapLayer =
      surfaceMode === 'topo' ? 'topo' : surfaceMode === 'tactical' ? 'dark' : 'satellite';
    const segs = isSoftwareGl ? 28 : 44;
    const patchExagg = mudMode ? Math.max(0.06, reliefExagg * 0.045) : reliefExagg;

    const task = mudMode
      ? Promise.all([
          buildRegionalHdTerrainPatches(
            hdFocusCoords.lat,
            hdFocusCoords.lng,
            9,
            imageryLayer,
            patchExagg,
            maxAnisotropy,
            isSoftwareGl ? 18 : 26,
            GLOBE_RADIUS + 0.079,
            1,
            true
          ),
          buildRegionalHdTerrainPatches(
            hdFocusCoords.lat,
            hdFocusCoords.lng,
            13,
            imageryLayer,
            patchExagg,
            maxAnisotropy,
            isSoftwareGl ? 22 : 32,
            GLOBE_RADIUS + 0.0805,
            2,
            true
          ),
          buildRegionalHdTerrainPatches(
            hdFocusCoords.lat,
            hdFocusCoords.lng,
            hdFocusCoords.zoom,
            imageryLayer,
            patchExagg,
            maxAnisotropy,
            segs,
            GLOBE_RADIUS + 0.082,
            2,
            true
          ),
        ]).then(([outer, mid, core]) => ({ outer, mid, core }))
      : buildRegionalHdTerrainPatches(
          hdFocusCoords.lat,
          hdFocusCoords.lng,
          hdFocusCoords.zoom,
          imageryLayer,
          patchExagg,
          maxAnisotropy,
          segs,
          GLOBE_RADIUS + 0.04,
          1,
          false
        ).then((core) => ({
          outer: [] as RegionalPatchMeshData[],
          mid: [] as RegionalPatchMeshData[],
          core,
        }));

    task
      .then(({ outer, mid, core }) => {
        if (cancelled || !sceneRefs.current.hdPatchesGroup) {
          for (const p of [...outer, ...mid, ...core]) {
            p.geometry.dispose();
            p.texture.dispose();
          }
          return;
        }
        disposeGroupChildren(sceneRefs.current.hdPatchesGroup);
        mudPatchesRef.current = [...outer, ...mid, ...core];
        for (const p of outer) {
          const feathered = Boolean(p.isOuterFeather);
          const mat = new THREE.MeshStandardMaterial({
            map: p.texture,
            roughness: 0.88,
            metalness: 0.04,
            transparent: feathered,
            depthWrite: !feathered,
          });
          const m = new THREE.Mesh(p.geometry, mat);
          m.renderOrder = feathered ? 1 : 0;
          sceneRefs.current.hdPatchesGroup.add(m);
        }
        for (const p of mid) {
          const feathered = Boolean(p.isOuterFeather);
          const mat = new THREE.MeshStandardMaterial({
            map: p.texture,
            roughness: 0.84,
            metalness: 0.05,
            transparent: feathered,
            depthWrite: !feathered,
            polygonOffset: true,
            polygonOffsetFactor: -2,
            polygonOffsetUnits: -2,
          });
          const m = new THREE.Mesh(p.geometry, mat);
          m.renderOrder = feathered ? 3 : 2;
          sceneRefs.current.hdPatchesGroup.add(m);
        }
        let centerElevM: number | undefined;
        for (const p of core) {
          if (typeof p.centerElevM === 'number') centerElevM = p.centerElevM;
          const feathered = Boolean(p.isOuterFeather);
          const mat = new THREE.MeshStandardMaterial({
            map: p.texture,
            roughness: 0.78,
            metalness: 0.06,
            transparent: feathered,
            depthWrite: !feathered,
            polygonOffset: true,
            polygonOffsetFactor: -4,
            polygonOffsetUnits: -4,
          });
          const m = new THREE.Mesh(p.geometry, mat);
          m.renderOrder = feathered ? 5 : 4;
          sceneRefs.current.hdPatchesGroup.add(m);
        }
        if (mudMode) {
          const sampledM = sampleElevationFromPatches(
            mudPatchesRef.current,
            hdFocusCoords.lat,
            hdFocusCoords.lng,
            centerElevM ?? 0
          );
          setMudSurfaceRadius(
            GLOBE_RADIUS + 0.082 + elevationToSceneRadialOffset(sampledM, patchExagg)
          );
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
  }, [hdFocusCoords, hdTerrainEnabled, mudMode, reliefExagg, surfaceMode]);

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
          const h = mudMode ? 0.006 : Math.max(0.85, e.radius - e.surfaceRadius);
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

    const eScale = mudMode ? 0.014 : 1.0;
    if (!mudMode) {
      addInstancedBucket(countryEntities, new THREE.SphereGeometry(0.54, 8, 8), 1.0, 'normal');
    }
    addInstancedBucket(gisEntities, new THREE.OctahedronGeometry(0.68, 0), eScale, 'normal');
    addInstancedBucket(railStationEntities, new THREE.BoxGeometry(0.8, 0.8, 0.8), eScale, 'normal');
    addInstancedBucket(airlineHubEntities, new THREE.ConeGeometry(0.68, 1.38, 4), eScale, 'normal');
    addInstancedBucket(surfaceAssetEntities, new THREE.OctahedronGeometry(0.84, 0), eScale, 'normal');
    addInstancedBucket(aircraftEntities, createDeltaAircraftGeometry(), 0.58 * eScale, 'aircraft');
    addInstancedBucket(satelliteEntities, new THREE.OctahedronGeometry(0.76, 0), 1.05 * eScale, 'normal');
    addInstancedBucket(quakeEntities, new THREE.CylinderGeometry(0.3, 0.7, 1, 8), 1.3 * eScale, 'spike');
    addInstancedBucket(pinEntities, new THREE.CylinderGeometry(0.28, 0.56, 1, 8), 1.2 * eScale, 'spike');

    // Single batched draw-call vertical altitude telemetry drop-stems (hidden in low-altitude Mud Dive)
    if (showDropStems && !mudMode) {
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
    mudMode,
  ]);

  // 10b. Render genuine OpenStreetMap 3D Building Footprints during low-altitude Mud Dive
  useEffect(() => {
    const { osmBuildingsGroup } = sceneRefs.current;
    if (!osmBuildingsGroup) return;
    disposeGroupChildren(osmBuildingsGroup);

    if (!showOsmBuildings || !osmBuildings.length || surfaceMode === 'wireframe') {
      requestRenderRef.current();
      return;
    }

    const patchExagg = mudMode ? Math.max(0.06, reliefExagg * 0.045) : reliefExagg;
    const buffers = buildOsmBuildingsGeometryBuffers(
      osmBuildings,
      (la: number, ln: number) => {
        if (mudPatchesRef.current.length > 0) {
          const elevM = sampleElevationFromPatches(mudPatchesRef.current, la, ln, 0);
          return GLOBE_RADIUS + 0.0825 + elevationToSceneRadialOffset(elevM, patchExagg);
        }
        return mudSurfaceRadius != null
          ? mudSurfaceRadius + 0.00025
          : GLOBE_RADIUS + 0.0825;
      },
      0.000042
    );
    if (buffers.triangleCount > 0) {
      const bGeo = new THREE.BufferGeometry();
      bGeo.setAttribute('position', new THREE.BufferAttribute(buffers.positions, 3));
      bGeo.setAttribute('normal', new THREE.BufferAttribute(buffers.normals, 3));
      const bMat = new THREE.MeshStandardMaterial({
        color: '#1E293B',
        emissive: '#0B172A',
        emissiveIntensity: 0.42,
        roughness: 0.36,
        metalness: 0.54,
        transparent: true,
        opacity: 0.88,
        flatShading: true,
      });
      osmBuildingsGroup.add(new THREE.Mesh(bGeo, bMat));

      const edgeGeo = new THREE.EdgesGeometry(bGeo, 28);
      const edgeMat = new THREE.LineBasicMaterial({
        color: '#38BDF8',
        transparent: true,
        opacity: 0.72,
      });
      osmBuildingsGroup.add(new THREE.LineSegments(edgeGeo, edgeMat));
    }

    requestRenderRef.current();
  }, [osmBuildings, showOsmBuildings, surfaceMode, mudMode, reliefExagg, mudSurfaceRadius, hdPatchStatus]);

  // 11. Draw locked-target red octahedral diamond beacon, ground spotlight disc, range rings & link arcs
  useEffect(() => {
    const { linkGroup } = sceneRefs.current;
    if (!linkGroup) return;
    disposeGroupChildren(linkGroup);
    linkTracersRef.current = [];
    mudAnimRefs.current = {};

    if (!selectedEntity) {
      calloutAnchorWorldRef.current = null;
      requestRenderRef.current();
      return;
    }

    const patchExagg = mudMode ? Math.max(0.06, reliefExagg * 0.045) : reliefExagg;
    const sampledMudR =
      mudMode && mudPatchesRef.current.length > 0
        ? GLOBE_RADIUS +
          0.0825 +
          elevationToSceneRadialOffset(
            sampleElevationFromPatches(mudPatchesRef.current, selectedEntity.lat, selectedEntity.lng, 0),
            patchExagg
          )
        : (mudSurfaceRadius ?? GLOBE_RADIUS + 0.0825);
    const mudBaseR = sampledMudR + 0.00025;
    const activeSurfR = mudMode ? mudBaseR : selectedEntity.surfaceRadius + 0.04;
    const surfP = latLngToVec3(selectedEntity.lat, selectedEntity.lng, activeSurfR);
    const dir = new THREE.Vector3(surfP.x, surfP.y, surfP.z).normalize();

    // Ground spotlight disc + outer crimson target reticle + pulsing outer wave
    const spotRadius = mudMode ? 0.003 : 2.1;
    const spotGeo = new THREE.CircleGeometry(spotRadius, 32);
    const spotMat = new THREE.MeshBasicMaterial({
      color: '#EF4444',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: mudMode ? 0.28 : 0.22,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -5,
    });
    const spotMesh = new THREE.Mesh(spotGeo, spotMat);
    spotMesh.position.set(surfP.x, surfP.y, surfP.z);
    spotMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
    linkGroup.add(spotMesh);

    const ringGeo = new THREE.RingGeometry(spotRadius * 1.02, spotRadius * 1.24, 32);
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#F87171',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -5,
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.position.set(surfP.x, surfP.y, surfP.z);
    ringMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
    linkGroup.add(ringMesh);

    const pulseGeo = new THREE.RingGeometry(spotRadius * 1.18, spotRadius * 1.32, 32);
    const pulseMat = new THREE.MeshBasicMaterial({
      color: '#EF4444',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -5,
    });
    const pulseMesh = new THREE.Mesh(pulseGeo, pulseMat);
    pulseMesh.position.set(surfP.x, surfP.y, surfP.z);
    pulseMesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
    linkGroup.add(pulseMesh);

    // Vertical hairline stem + hovering 3D Red Octahedral Target Diamond Beacon
    const beaconRadius = mudMode
      ? mudBaseR + 0.0052
      : Math.max(selectedEntity.radius + 1.2, selectedEntity.surfaceRadius + 3.8);
    const beaconP = latLngToVec3(selectedEntity.lat, selectedEntity.lng, beaconRadius);
    calloutAnchorWorldRef.current = new THREE.Vector3(beaconP.x, beaconP.y, beaconP.z);

    const stemGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(surfP.x, surfP.y, surfP.z),
      new THREE.Vector3(beaconP.x, beaconP.y, beaconP.z),
    ]);
    linkGroup.add(
      new THREE.Line(
        stemGeo,
        new THREE.LineBasicMaterial({ color: '#F87171', transparent: true, opacity: 0.9 })
      )
    );

    const diamondGeo = new THREE.OctahedronGeometry(mudMode ? 0.0014 : 1.05, 0);
    diamondGeo.scale(1, 1.55, 1);
    const diamondMat = new THREE.MeshStandardMaterial({
      color: '#EF4444',
      emissive: '#991B1B',
      emissiveIntensity: 0.85,
      roughness: 0.24,
      metalness: 0.35,
    });
    const diamondMesh = new THREE.Mesh(diamondGeo, diamondMat);
    diamondMesh.position.set(beaconP.x, beaconP.y, beaconP.z);
    diamondMesh.quaternion.setFromUnitVectors(_up, dir);
    linkGroup.add(diamondMesh);
    mudAnimRefs.current = {
      diamond: diamondMesh,
      diamondDir: dir.clone(),
      diamondBasePos: new THREE.Vector3(beaconP.x, beaconP.y, beaconP.z),
      pulseRing: pulseMesh,
    };

    const rangeRadiiKm = mudMode
      ? [
          { km: 0.25, color: '#F87171', opacity: 0.84 },
          { km: 0.75, color: '#22D3EE', opacity: 0.52 },
        ]
      : [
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
        (la, ln) => {
          if (mudMode) {
            if (mudPatchesRef.current.length > 0) {
              const eM = sampleElevationFromPatches(mudPatchesRef.current, la, ln, 0);
              return GLOBE_RADIUS + 0.0827 + elevationToSceneRadialOffset(eM, patchExagg);
            }
            return mudBaseR;
          }
          return GLOBE_RADIUS + terrainOffsetAt(la, ln) + 0.45;
        }
      );
      const cGeo = new THREE.BufferGeometry();
      cGeo.setAttribute('position', new THREE.BufferAttribute(segs, 3));
      linkGroup.add(
        new THREE.LineSegments(cGeo, new THREE.LineBasicMaterial({ color: rr.color, transparent: true, opacity: rr.opacity }))
      );
    }

    if (showArcs && selectedEntity.links?.length && !mudMode) {
      const tracers: ArcTracerSpec[] = [];
      for (let i = 0; i < selectedEntity.links.length; i++) {
        const lnk = selectedEntity.links[i];
        const lift = lnk.lift ?? 5.5;
        const baseRadius = GLOBE_RADIUS + 0.5;
        const arcPts = buildGreatCircleArcPoints(
          selectedEntity.lat,
          selectedEntity.lng,
          lnk.lat,
          lnk.lng,
          baseRadius,
          lift,
          28
        );
        const aGeo = new THREE.BufferGeometry();
        aGeo.setAttribute('position', new THREE.BufferAttribute(arcPts, 3));
        linkGroup.add(
          new THREE.Line(aGeo, new THREE.LineBasicMaterial({ color: lnk.color || '#22D3EE', transparent: true, opacity: 0.9 }))
        );

        const tracerMesh = new THREE.Mesh(
          new THREE.SphereGeometry(0.55, 8, 8),
          new THREE.MeshBasicMaterial({ color: lnk.color || '#7DD3FC' })
        );
        linkGroup.add(tracerMesh);
        tracers.push({
          mesh: tracerMesh,
          fromLat: selectedEntity.lat,
          fromLng: selectedEntity.lng,
          toLat: lnk.lat,
          toLng: lnk.lng,
          baseRadius,
          lift,
          phase: (i * 0.23) % 1,
        });
      }
      linkTracersRef.current = tracers;
    }

    requestRenderRef.current();
  }, [selectedEntity, showArcs, terrainOffsetAt, mudMode, mudSurfaceRadius, reliefExagg, hdPatchStatus]);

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

  // 13. Cross-Domain Sensor Tasking Arcs, Translucent 3D Coverage Domes & AOI Range Rings
  useEffect(() => {
    const { taskingGroup } = sceneRefs.current;
    if (!taskingGroup) return;
    disposeGroupChildren(taskingGroup);

    const surfaceAt = (la: number, ln: number) => GLOBE_RADIUS + terrainOffsetAt(la, ln) + 0.55;

    if (showRangeRings && aoiCenter) {
      const rings = buildConcentricRangeRings([50, 100, 250, 500]);
      for (const rr of rings) {
        const segs = computeGeodesicCircleSegments(
          aoiCenter.lat,
          aoiCenter.lng,
          rr.radiusKm,
          GLOBE_RADIUS + 0.55,
          64,
          surfaceAt
        );
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(segs, 3));
        taskingGroup.add(
          new THREE.LineSegments(
            geo,
            new THREE.LineBasicMaterial({
              color: rr.strokeColor,
              transparent: true,
              opacity: rr.opacity,
            })
          )
        );
      }
    }

    const buildSphericalCapDomeGeometry = (
      centerLat: number,
      centerLng: number,
      radiusKm: number,
      rings = 3,
      segments = 48
    ) => {
      const earthKm = 6371.0088;
      const maxAng = Math.min(0.45, Math.max(0.015, radiusKm / earthKm));
      const lat1 = (centerLat * Math.PI) / 180;
      const lng1 = (centerLng * Math.PI) / 180;
      const sinLat1 = Math.sin(lat1);
      const cosLat1 = Math.cos(lat1);

      const verts: number[] = [];
      const sampleCapPoint = (ang: number, brng: number) => {
        const sinA = Math.sin(ang);
        const cosA = Math.cos(ang);
        const lat2 = Math.asin(sinLat1 * cosA + cosLat1 * sinA * Math.cos(brng));
        const lng2 =
          lng1 +
          Math.atan2(
            Math.sin(brng) * sinA * cosLat1,
            cosA - sinLat1 * Math.sin(lat2)
          );
        const latDeg = (lat2 * 180) / Math.PI;
        const lngDeg = (((lng2 * 180) / Math.PI + 180) % 360 + 360) % 360 - 180;
        // Gentle raised dome lift near center tapering smoothly onto globe surface
        const domeLift = Math.cos((ang / maxAng) * (Math.PI * 0.5)) * 1.45;
        return latLngToVec3(latDeg, lngDeg, surfaceAt(latDeg, lngDeg) + 0.14 + domeLift);
      };

      for (let r = 0; r < rings; r++) {
        const a0 = (r / rings) * maxAng;
        const a1 = ((r + 1) / rings) * maxAng;
        for (let s = 0; s < segments; s++) {
          const b0 = (s / segments) * Math.PI * 2;
          const b1 = ((s + 1) / segments) * Math.PI * 2;
          const p00 = sampleCapPoint(a0, b0);
          const p01 = sampleCapPoint(a0, b1);
          const p10 = sampleCapPoint(a1, b0);
          const p11 = sampleCapPoint(a1, b1);
          verts.push(p00.x, p00.y, p00.z, p10.x, p10.y, p10.z, p11.x, p11.y, p11.z);
          verts.push(p00.x, p00.y, p00.z, p11.x, p11.y, p11.z, p01.x, p01.y, p01.z);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      return g;
    };

    const nextTracers: ArcTracerSpec[] = [];
    for (let arcIdx = 0; arcIdx < taskingArcs.length; arcIdx++) {
      const arc = taskingArcs[arcIdx];
      const isSelectedArc = Boolean(selectedTaskOrderId && arc.orderId === selectedTaskOrderId);
      const lift = arc.domain === 'space' ? 22 : arc.domain === 'air' ? 11.5 : 5.5;
      const baseRadius = GLOBE_RADIUS + 0.6;
      const pts = buildGreatCircleArcPoints(
        arc.fromLat,
        arc.fromLng,
        arc.toLat,
        arc.toLng,
        baseRadius,
        lift,
        40
      );
      const aGeo = new THREE.BufferGeometry();
      aGeo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
      taskingGroup.add(
        new THREE.Line(
          aGeo,
          new THREE.LineBasicMaterial({
            color: arc.dashed ? '#FBBF24' : arc.color,
            transparent: true,
            opacity: isSelectedArc ? 1.0 : arc.dashed ? 0.68 : 0.85,
          })
        )
      );

      // Animated Great-Circle Trajectory Pulse Tracer
      const tracerMesh = new THREE.Mesh(
        new THREE.SphereGeometry(isSelectedArc ? 0.72 : 0.52, 8, 8),
        new THREE.MeshBasicMaterial({ color: isSelectedArc ? '#FEF08A' : '#38BDF8' })
      );
      taskingGroup.add(tracerMesh);
      nextTracers.push({
        mesh: tracerMesh,
        fromLat: arc.fromLat,
        fromLng: arc.fromLng,
        toLat: arc.toLat,
        toLng: arc.toLng,
        baseRadius,
        lift,
        phase: (arcIdx * 0.31) % 1,
      });

      // Translucent Sensor FOV Frustum Cone connecting real active platform to ground spotlight
      if (isSelectedArc || (!selectedTaskOrderId && arcIdx === 0)) {
        const fromRadius =
          arc.domain === 'space'
            ? computeScaledAltitudeRadius('SAT', '550 km')
            : arc.domain === 'air'
            ? GLOBE_RADIUS + 2.8
            : surfaceAt(arc.fromLat, arc.fromLng) + 0.6;
        const toRadius = surfaceAt(arc.toLat, arc.toLng) + 0.1;
        const beam = computeSensorFrustumBeam(
          arc.fromLat,
          arc.fromLng,
          fromRadius,
          arc.toLat,
          arc.toLng,
          toRadius
        );
        if (beam.length > 1.2) {
          const coneGeo = new THREE.ConeGeometry(isSelectedArc ? 4.4 : 2.8, beam.length, 24, 1, true);
          const coneMesh = new THREE.Mesh(
            coneGeo,
            new THREE.MeshBasicMaterial({
              color: '#F59E0B',
              transparent: true,
              opacity: isSelectedArc ? 0.16 : 0.09,
              side: THREE.DoubleSide,
              depthWrite: false,
            })
          );
          coneMesh.position.set(beam.mid.x, beam.mid.y, beam.mid.z);
          const toPlatformDir = new THREE.Vector3(-beam.dir.x, -beam.dir.y, -beam.dir.z);
          coneMesh.quaternion.setFromUnitVectors(_up, toPlatformDir);
          taskingGroup.add(coneMesh);
        }
      }

      // Translucent purple/cyan 3D sensor coverage swath dome
      const visualFootprintKm =
        arc.domain === 'space'
          ? Math.max(480, arc.footprintRadiusKm * 3.1)
          : arc.domain === 'air'
          ? Math.max(240, arc.footprintRadiusKm * 2.2)
          : Math.max(160, arc.footprintRadiusKm * 1.4);
      const domeColor = isSelectedArc
        ? '#A78BFA'
        : arc.domain === 'space'
        ? '#8B5CF6'
        : '#38BDF8';
      const domeGeo = buildSphericalCapDomeGeometry(arc.toLat, arc.toLng, visualFootprintKm, 3, 44);
      taskingGroup.add(
        new THREE.Mesh(
          domeGeo,
          new THREE.MeshBasicMaterial({
            color: domeColor,
            transparent: true,
            opacity: isSelectedArc ? 0.24 : 0.13,
            side: THREE.DoubleSide,
            depthWrite: false,
          })
        )
      );

      // Crisp outer coverage footprint perimeter ring
      const fpSegs = computeGeodesicCircleSegments(
        arc.toLat,
        arc.toLng,
        visualFootprintKm,
        GLOBE_RADIUS + 0.58,
        56,
        surfaceAt
      );
      const fpGeo = new THREE.BufferGeometry();
      fpGeo.setAttribute('position', new THREE.BufferAttribute(fpSegs, 3));
      taskingGroup.add(
        new THREE.LineSegments(
          fpGeo,
          new THREE.LineBasicMaterial({
            color: isSelectedArc ? '#C4B5FD' : arc.color,
            transparent: true,
            opacity: isSelectedArc ? 0.92 : 0.65,
          })
        )
      );

      // Vertical lock beam + target diamond inside swath dome
      const tgtBase = latLngToVec3(arc.toLat, arc.toLng, surfaceAt(arc.toLat, arc.toLng) + 0.2);
      const tgtTop = latLngToVec3(
        arc.toLat,
        arc.toLng,
        surfaceAt(arc.toLat, arc.toLng) + (isSelectedArc ? 14 : 6.5)
      );
      const stemGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(tgtBase.x, tgtBase.y, tgtBase.z),
        new THREE.Vector3(tgtTop.x, tgtTop.y, tgtTop.z),
      ]);
      taskingGroup.add(
        new THREE.Line(
          stemGeo,
          new THREE.LineBasicMaterial({
            color: isSelectedArc ? '#FBBF24' : arc.color,
            transparent: true,
            opacity: isSelectedArc ? 0.9 : 0.55,
          })
        )
      );

      const tgtMesh = new THREE.Mesh(
        new THREE.OctahedronGeometry(isSelectedArc ? 1.05 : 0.78, 0),
        new THREE.MeshBasicMaterial({ color: isSelectedArc ? '#EF4444' : arc.color })
      );
      tgtMesh.position.set(tgtBase.x, tgtBase.y, tgtBase.z);
      taskingGroup.add(tgtMesh);
    }
    taskingTracersRef.current = nextTracers;

    requestRenderRef.current();
  }, [taskingArcs, selectedTaskOrderId, showRangeRings, aoiCenter, terrainOffsetAt]);

  // 14. Real Live Orbital Constellation Glow Points (CelesTrak / TLE / live satellite feeds ONLY)
  useEffect(() => {
    const { swarmGroup } = sceneRefs.current;
    if (!swarmGroup) return;
    disposeGroupChildren(swarmGroup);

    if (swarmMode === 'off') {
      requestRenderRef.current();
      return;
    }

    const seenIds = new Set<string>();
    const realSats: Array<{
      id: string;
      lat: number;
      lng: number;
      altKm: number;
      focused: boolean;
      isLeo: boolean;
    }> = [];

    if (hdSwarmEnabled && hdTelemetry?.satellites?.length) {
      for (const sat of hdTelemetry.satellites) {
        if (!Number.isFinite(sat.lat) || !Number.isFinite(sat.lng)) continue;
        if (!Number.isFinite(sat.altitudeKm) || sat.altitudeKm <= 0) continue;
        const key = String(sat.noradId ?? sat.id);
        if (seenIds.has(key)) continue;
        seenIds.add(key);
        const constel = String(sat.constellation || '').toLowerCase();
        const focused =
          constel.includes('station') ||
          constel.includes('weather') ||
          constel.includes('gps') ||
          constel.includes('galileo') ||
          constel.includes('earth') ||
          constel.includes('eo') ||
          taskingArcs.some((a) => a.fromName === sat.name);
        realSats.push({
          id: key,
          lat: sat.lat,
          lng: sat.lng,
          altKm: sat.altitudeKm,
          focused,
          isLeo: sat.altitudeKm < 2000,
        });
      }
    }

    for (const s of satelliteEntities) {
      if (!Number.isFinite(s.lat) || !Number.isFinite(s.lng)) continue;
      if (seenIds.has(s.id)) continue;
      const altMatch = s.sublabel.match(/(\d+(?:\.\d+)?)\s*km/i);
      const altKm = altMatch ? Number(altMatch[1]) : NaN;
      if (!Number.isFinite(altKm) || altKm <= 0) continue;
      seenIds.add(s.id);
      const focused =
        taskingArcs.some((a) => a.fromName === s.label) ||
        /iss|zarya|tiangong|sentinel|landsat|noaa|metop|goes|gps|galileo/i.test(s.label);
      realSats.push({
        id: s.id,
        lat: s.lat,
        lng: s.lng,
        altKm,
        focused,
        isLeo: altKm < 2000,
      });
    }

    const activePts = swarmMode === 'all' ? realSats : realSats.filter((p) => p.focused);
    if (!activePts.length) {
      requestRenderRef.current();
      return;
    }

    const positions = new Float32Array(activePts.length * 3);
    const colors = new Float32Array(activePts.length * 3);
    const cRed = new THREE.Color('#EF4444');
    const cAmber = new THREE.Color('#F97316');
    const cCyan = new THREE.Color('#38BDF8');
    const cBrightBlue = new THREE.Color('#7DD3FC');

    for (let i = 0; i < activePts.length; i++) {
      const p = activePts[i];
      const sceneAlt =
        GLOBE_RADIUS +
        Math.min(34, Math.max(4.5, 4.5 + p.altKm * 0.012));
      const v = latLngToVec3(p.lat, p.lng, sceneAlt);
      positions[i * 3] = v.x;
      positions[i * 3 + 1] = v.y;
      positions[i * 3 + 2] = v.z;

      const col =
        swarmMode === 'focused'
          ? p.isLeo
            ? cBrightBlue
            : cCyan
          : p.focused
          ? cCyan
          : p.isLeo
          ? cAmber
          : cRed;
      colors[i * 3] = col.r;
      colors[i * 3 + 1] = col.g;
      colors[i * 3 + 2] = col.b;
    }

    const spriteCanvas = document.createElement('canvas');
    spriteCanvas.width = 32;
    spriteCanvas.height = 32;
    const sctx = spriteCanvas.getContext('2d');
    if (sctx) {
      const grad = sctx.createRadialGradient(16, 16, 1, 16, 16, 15);
      grad.addColorStop(0, 'rgba(255,255,255,1)');
      grad.addColorStop(0.35, 'rgba(255,255,255,0.85)');
      grad.addColorStop(1, 'rgba(255,255,255,0)');
      sctx.fillStyle = grad;
      sctx.fillRect(0, 0, 32, 32);
    }
    const spriteTex = new THREE.CanvasTexture(spriteCanvas);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mat = new THREE.PointsMaterial({
      size: swarmMode === 'focused' ? 5.8 : 4.2,
      map: spriteTex,
      vertexColors: true,
      transparent: true,
      opacity: swarmMode === 'focused' ? 1.0 : 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    swarmGroup.add(new THREE.Points(geo, mat));

    requestRenderRef.current();
  }, [swarmMode, hdSwarmEnabled, hdTelemetry, satelliteEntities, taskingArcs]);

  // 15. Bounded Pass Replay timer (advances real ephemeris track marker gently when active)
  useEffect(() => {
    if (!replayActive) return;
    const timer = window.setInterval(() => {
      setEffectivePassProgress((effectivePassProgress + 0.025) % 1);
    }, 180);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replayActive, effectivePassProgress]);

  // 16. Real Geodesic Coverage Rings (strictly on real active tasking targets or explicit AOI center)
  useEffect(() => {
    const { coverageWebGroup } = sceneRefs.current;
    if (!coverageWebGroup) return;
    disposeGroupChildren(coverageWebGroup);

    if (!showCoverageWeb) {
      requestRenderRef.current();
      return;
    }

    const webNodes = buildCoverageWebSpecs(taskingOrders, aoiCenter);
    if (!webNodes.length) {
      requestRenderRef.current();
      return;
    }
    const surfaceAt = (la: number, ln: number) => GLOBE_RADIUS + terrainOffsetAt(la, ln) + 0.62;

    for (let idx = 0; idx < webNodes.length; idx++) {
      const node = webNodes[idx];
      const ringColor = node.isLiveOrder ? '#FBBF24' : '#38BDF8';
      for (let rIdx = 0; rIdx < node.ringRadiiKm.length; rIdx++) {
        const radKm = node.ringRadiiKm[rIdx];
        const segs = computeGeodesicCircleSegments(
          node.lat,
          node.lng,
          radKm,
          GLOBE_RADIUS + 0.62,
          56,
          surfaceAt
        );
        const rGeo = new THREE.BufferGeometry();
        rGeo.setAttribute('position', new THREE.BufferAttribute(segs, 3));
        coverageWebGroup.add(
          new THREE.LineSegments(
            rGeo,
            new THREE.LineBasicMaterial({
              color: ringColor,
              transparent: true,
              opacity: rIdx === node.ringRadiiKm.length - 1 ? 0.68 : 0.36,
            })
          )
        );
      }

      const spokeVerts: number[] = [];
      for (let s = 0; s < node.spokeCount; s++) {
        const brng = (s / node.spokeCount) * 360;
        const p0 = latLngToVec3(node.lat, node.lng, surfaceAt(node.lat, node.lng));
        const endLL = destinationPoint(node.lat, node.lng, brng, node.outerRadiusKm);
        const p1 = latLngToVec3(endLL.lat, endLL.lng, surfaceAt(endLL.lat, endLL.lng));
        spokeVerts.push(p0.x, p0.y, p0.z, p1.x, p1.y, p1.z);
      }
      const spGeo = new THREE.BufferGeometry();
      spGeo.setAttribute('position', new THREE.Float32BufferAttribute(spokeVerts, 3));
      coverageWebGroup.add(
        new THREE.LineSegments(
          spGeo,
          new THREE.LineBasicMaterial({
            color: ringColor,
            transparent: true,
            opacity: 0.2,
          })
        )
      );
    }

    requestRenderRef.current();
  }, [showCoverageWeb, taskingOrders, aoiCenter, terrainOffsetAt]);

  const diveToSpaceToMud = (lat: number, lng: number, label?: string) => {
    const rawElevM = demDataset
      ? sampleEquirectangularHeight(demDataset.elevMeters, demDataset.width, demDataset.height, lat, lng)
      : 0;
    const patchExagg = Math.max(0.06, reliefExagg * 0.045);
    const approxSurfR = GLOBE_RADIUS + 0.082 + elevationToSceneRadialOffset(rawElevM, patchExagg);
    setMudSurfaceRadius(approxSurfR);
    const pose = computeObliqueDiveCameraPose(lat, lng, approxSurfR, 0.048, 0.024, 205);
    if (sceneRefs.current.controls) {
      sceneRefs.current.controls.minDistance = 0.015;
    }
    if (sceneRefs.current.camera) {
      sceneRefs.current.camera.near = 0.002;
      sceneRefs.current.camera.far = 45;
      sceneRefs.current.camera.updateProjectionMatrix();
    }
    setMudMode(true);
    setHdTerrainEnabled(true);
    if (surfaceMode === 'wireframe' || surfaceMode === 'strategic') {
      setSurfaceMode('satellite');
    }

    const cam = sceneRefs.current.camera;
    const ctrl = sceneRefs.current.controls;
    if (cam && ctrl) {
      flyTargetRef.current = null;
      flyLookAtRef.current = null;
      flyDiveRef.current = {
        spec: {
          startPos: { x: cam.position.x, y: cam.position.y, z: cam.position.z },
          startTarget: { x: ctrl.target.x, y: ctrl.target.y, z: ctrl.target.z },
          endPos: pose.position,
          endTarget: pose.lookAt,
          surfaceRadius: approxSurfR,
        },
        startMs: performance.now(),
        durationMs: 3000,
      };
    } else {
      flyTargetRef.current = new THREE.Vector3(pose.position.x, pose.position.y, pose.position.z);
      flyLookAtRef.current = new THREE.Vector3(pose.lookAt.x, pose.lookAt.y, pose.lookAt.z);
    }
    setHdFocusCoords({ lat, lng, zoom: 15 });

    const key = `${lat.toFixed(3)},${lng.toFixed(3)}`;
    const cached = osmCacheRef.current.get(key);
    if (cached) {
      setOsmBuildings(cached);
      setOsmStatus('ready');
    } else {
      setOsmStatus('loading');
      fetch(`/api/geoint/osm-buildings?lat=${lat.toFixed(5)}&lng=${lng.toFixed(5)}&radiusM=1800`)
        .then(async (res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return (await res.json()) as { buildings?: OsmBuildingFootprint[]; unavailable?: boolean };
        })
        .then((payload) => {
          const list = Array.isArray(payload?.buildings) ? payload.buildings : [];
          osmCacheRef.current.set(key, list);
          setOsmBuildings(list);
          setOsmStatus(payload?.unavailable ? 'unavailable' : 'ready');
        })
        .catch(() => {
          setOsmBuildings([]);
          setOsmStatus('unavailable');
        });
    }

    requestRenderRef.current();
    onNotify?.(
      label
        ? `Space → Mud oblique dive locked on ${label} (z15 + OSM 3D).`
        : 'Space → Mud oblique dive locked (z15 + OSM 3D).'
    );
  };

  const handleApplyVantage = (presetId: GothamVantagePreset['id']) => {
    if (presetId === 'mud_dive') {
      const diveLat = selectedEntity?.lat ?? taskingArcs[0]?.toLat ?? aoiCenter?.lat;
      const diveLng = selectedEntity?.lng ?? taskingArcs[0]?.toLng ?? aoiCenter?.lng;
      if (
        diveLat === undefined ||
        diveLng === undefined ||
        !Number.isFinite(diveLat) ||
        !Number.isFinite(diveLng)
      ) {
        onNotify?.('Lock a target, pin, port, or country first to dive Space → Mud.');
        return;
      }
      diveToSpaceToMud(diveLat, diveLng, selectedEntity?.label ?? taskingArcs[0]?.toName);
      return;
    }

    const focusLat = selectedEntity?.lat ?? taskingArcs[0]?.toLat ?? aoiCenter?.lat ?? initialCenter.lat ?? 20;
    const focusLng = selectedEntity?.lng ?? taskingArcs[0]?.toLng ?? aoiCenter?.lng ?? initialCenter.lng ?? 18;
    if (presetId === 'strategic') {
      setSurfaceMode('strategic');
      setShowCoverageWeb(true);
      setSwarmMode('focused');
      setUtcTerminator(false);
      flyToLatLng(focusLat, focusLng, 285, 4);
      onNotify?.('Strategic Vantage: slate-blue globe with real live feeds.');
    } else if (presetId === 'wireframe') {
      setSurfaceMode('wireframe');
      setShowCoverageWeb(true);
      setSwarmMode('off');
      setUtcTerminator(false);
      flyToLatLng(focusLat, focusLng, 175, 5);
      onNotify?.('Wireframe Vantage: geodesic graticule and real range rings.');
    } else if (presetId === 'horizon') {
      setSurfaceMode('strategic');
      setShowCoverageWeb(true);
      setUtcTerminator(true);
      setSwarmMode('focused');
      if (sceneRefs.current.controls) {
        sceneRefs.current.controls.minDistance = 110;
      }
      if (sceneRefs.current.camera) {
        sceneRefs.current.camera.near = 0.5;
        sceneRefs.current.camera.updateProjectionMatrix();
      }
      setMudMode(false);
      setMudSurfaceRadius(null);
      setOsmBuildings([]);
      setOsmStatus('idle');
      const pose = computeHorizonLimbPose(
        focusLat,
        focusLng,
        GLOBE_RADIUS + terrainOffsetAt(focusLat, focusLng),
        88,
        34,
        195
      );
      flyTargetRef.current = new THREE.Vector3(pose.position.x, pose.position.y, pose.position.z);
      flyLookAtRef.current = new THREE.Vector3(pose.lookAt.x, pose.lookAt.y, pose.lookAt.z);
      setHdFocusCoords({ lat: focusLat, lng: focusLng, zoom: 5 });
      requestRenderRef.current();
      onNotify?.('Horizon Vantage: oblique atmospheric limb & active orbital tracks.');
    } else {
      setSurfaceMode('tactical');
      setShowCoverageWeb(true);
      setUtcTerminator(false);
      flyToLatLng(focusLat, focusLng, 152, 6);
      onNotify?.('AOI Focus: centered on active live target.');
    }
  };

  const handleTogglePassReplay = () => {
    if (replayActive) {
      setReplayActive(false);
      return;
    }
    const targetArc =
      taskingArcs.find((a) => a.orderId === selectedTaskOrderId) ??
      taskingArcs[0] ??
      null;
    const targetLat = targetArc?.toLat ?? selectedEntity?.lat ?? satelliteEntities[0]?.lat ?? aoiCenter?.lat;
    const targetLng = targetArc?.toLng ?? selectedEntity?.lng ?? satelliteEntities[0]?.lng ?? aoiCenter?.lng;
    if (targetLat === undefined || targetLng === undefined || !Number.isFinite(targetLat) || !Number.isFinite(targetLng)) {
      onNotify?.('No live target selected — select a live track, pin, or active task order.');
      return;
    }
    setReplayActive(true);
    setUtcTerminator(true);
    setSwarmMode('focused');
    flyToLatLng(targetLat, targetLng + (taskingOpen ? 8.5 : 0), 212, 5);
    onNotify?.(
      targetArc
        ? `Tracking live pass geometry for ${targetArc.toName}.`
        : 'Centered on real live target with solar terminator.'
    );
  };

  const flyToLatLng = (lat: number, lng: number, distance = 165, zoom = 5) => {
    const wasMud = mudMode;
    if (sceneRefs.current.controls) {
      sceneRefs.current.controls.minDistance = wasMud ? 0.015 : 110;
    }
    if (sceneRefs.current.camera) {
      sceneRefs.current.camera.near = 0.5;
      sceneRefs.current.camera.far = 2200;
      sceneRefs.current.camera.updateProjectionMatrix();
    }
    setMudMode(false);
    setMudSurfaceRadius(null);
    mudPatchesRef.current = [];
    setOsmBuildings([]);
    setOsmStatus('idle');
    const p = latLngToVec3(lat, lng, distance);
    const cam = sceneRefs.current.camera;
    const ctrl = sceneRefs.current.controls;
    if (wasMud && cam && ctrl) {
      flyTargetRef.current = null;
      flyLookAtRef.current = null;
      flyDiveRef.current = {
        spec: {
          startPos: { x: cam.position.x, y: cam.position.y, z: cam.position.z },
          startTarget: { x: ctrl.target.x, y: ctrl.target.y, z: ctrl.target.z },
          endPos: { x: p.x, y: p.y, z: p.z },
          endTarget: { x: 0, y: 0, z: 0 },
          surfaceRadius: GLOBE_RADIUS,
        },
        startMs: performance.now(),
        durationMs: 1450,
      };
    } else {
      flyDiveRef.current = null;
      _targetCamPos.set(p.x, p.y, p.z);
      flyTargetRef.current = _targetCamPos.clone();
      flyLookAtRef.current = new THREE.Vector3(0, 0, 0);
    }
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
    const sr = (la: number, ln: number) => GLOBE_RADIUS + terrainOffsetAt(la, ln) + 0.25;
    const seenIds = new Set(allSearchable.map((e) => e.id));
    const catalogExtras: GothamEntity[] = [];
    for (const sp of GLOBAL_STRATEGIC_SEAPORTS) {
      if (!seenIds.has(sp.id) && (sp.name.toLowerCase().includes(q) || sp.country.toLowerCase().includes(q))) {
        const sRad = sr(sp.lat, sp.lng);
        catalogExtras.push({
          id: sp.id,
          kind: 'gis',
          label: sp.name,
          sublabel: `${sp.unlocode} · ${sp.country}`,
          category: 'Seaport',
          lat: sp.lat,
          lng: sp.lng,
          radius: sRad + 0.45,
          surfaceRadius: sRad,
          color: '#0EA5E9',
          source: sp.source,
          details: [{ label: 'Detail', value: `${sp.unlocode} · ${sp.country}` }],
          rawGis: {
            id: sp.id,
            category: 'Seaport',
            name: sp.name,
            secondaryLabel: `${sp.unlocode} · ${sp.country}`,
            lat: sp.lat,
            lng: sp.lng,
            attributes: [{ label: 'UNLOCODE', value: sp.unlocode }],
            source: sp.source,
          },
        });
      }
    }
    const pool = [...allSearchable, ...catalogExtras];
    return pool
      .filter((e) => e.label.toLowerCase().includes(q) || e.sublabel.toLowerCase().includes(q) || e.category.toLowerCase().includes(q))
      .sort((a, b) => {
        const aStarts = a.label.toLowerCase().startsWith(q) ? 0 : 1;
        const bStarts = b.label.toLowerCase().startsWith(q) ? 0 : 1;
        return aStarts - bStarts;
      })
      .slice(0, 7);
  }, [allSearchable, searchText, terrainOffsetAt]);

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

  const livePlatformById = useMemo(() => {
    const map = new Map<string, SensorPlatform>();
    const satByName = new Map(
      (hdTelemetry?.satellites ?? []).map((s) => [s.name.toLowerCase(), s])
    );
    for (const a of assets) {
      if (!Number.isFinite(a.lat) || !Number.isFinite(a.lng)) continue;
      const t = a.type.toLowerCase();
      const domain: SensorPlatform['domain'] = t.includes('sat')
        ? 'space'
        : t.includes('air') || a.military
        ? 'air'
        : t.includes('vessel') || t.includes('sub')
        ? 'maritime'
        : 'land_edge';
      const matchedSat = satByName.get(a.callsign.toLowerCase());
      map.set(`live-${a.id}`, {
        id: `live-${a.id}`,
        name: a.callsign,
        domain,
        modalities: domain === 'space' ? ['EO', 'SAR'] : domain === 'air' ? ['FLIR', 'EO'] : ['AIS'],
        lat: a.lat,
        lng: a.lng,
        altitudeKm: matchedSat?.altitudeKm ?? Math.max(0, (a.altitudeMeters ?? 0) / 1000),
        cruiseSpeedKmh: Math.max(0, (a.speedKnots ?? 0) * 1.852),
        footprintRadiusKm: domain === 'space' ? 170 : domain === 'air' ? 90 : 65,
        liveTrack: true,
        source: matchedSat?.source || 'Live Feed',
        availability: 'Ready',
        orbitTrack: matchedSat?.orbitTrack,
      });
    }
    return map;
  }, [assets, hdTelemetry?.satellites]);

  const passWindows = useMemo(() => {
    const out: NonNullable<ReturnType<typeof computeSensorPassWindows>>[] = [];
    for (const o of taskingOrders) {
      if (o.status === 'rejected' || o.status === 'completed') continue;
      const w = computeSensorPassWindows(o, livePlatformById.get(o.platformId) ?? null);
      if (w) out.push(w);
    }
    return out;
  }, [taskingOrders, livePlatformById]);

  const activePassWindow = useMemo(() => {
    if (!passWindows.length) return null;
    if (selectedTaskOrderId) {
      return passWindows.find((p) => p.orderId === selectedTaskOrderId) ?? passWindows[0];
    }
    return passWindows[0];
  }, [passWindows, selectedTaskOrderId]);

  return (
    <div
      className="absolute inset-0 z-[45] w-full h-full min-h-[540px] bg-[#040812] text-slate-100 overflow-hidden select-none"
      data-testid="gotham-3d-globe"
    >
      {/* Isolated WebGL canvas mount (NO backdrop-filter siblings over it) */}
      <div className={`w-full h-full ${getOpticSpec(opticMode).filterClass}`}>
        <div ref={canvasMountRef} className="w-full h-full" />
      </div>
      {opticMode !== 'standard' && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 z-[5] ${getOpticSpec(opticMode).overlayClass}`}
        />
      )}

      {/* Screen-Space Target Diamond Callout Leader Overlay (Zero-rerender projection) */}
      <div
        ref={calloutContainerRef}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-[15] overflow-hidden transition-opacity duration-150"
        style={{ opacity: 0 }}
      >
        <svg className="absolute inset-0 w-full h-full overflow-visible">
          <line
            ref={calloutLineRef}
            x1="0"
            y1="0"
            x2="0"
            y2="0"
            stroke="#F87171"
            strokeWidth="1.25"
            strokeOpacity="0.88"
          />
          <circle
            ref={calloutDotRef}
            cx="0"
            cy="0"
            r="3"
            fill="#EF4444"
            stroke="#FEE2E2"
            strokeWidth="1"
          />
        </svg>
        <div
          ref={calloutTagRef}
          data-testid="gotham-target-callout"
          className="absolute top-0 left-0 w-[208px] rounded-[2px] bg-[#060A12]/94 border border-red-500/75 shadow-lg px-2 py-1 text-[9.5px] leading-tight"
        >
          {selectedEntity && (
            <>
              <div className="font-semibold text-white truncate">{selectedEntity.label}</div>
              <div className="font-mono text-[8.5px] text-red-300 tabular-nums truncate">
                {selectedEntity.lat.toFixed(3)}°, {selectedEntity.lng.toFixed(3)}° · {selectedEntity.category}
              </div>
            </>
          )}
        </div>
      </div>

      {/* TOP-LEFT Minimal Gaia 3D Operating Picture Spec Badge */}
      <div className="pointer-events-auto absolute top-3 left-3 z-20 max-w-[calc(100vw-480px)] flex items-center gap-2 px-2.5 py-1.5 rounded-md bg-[#060C18]/92 border border-cyan-500/35 text-[10px]">
        <Globe2 className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
        <div className="leading-tight min-w-0">
          <div className="font-mono font-bold tracking-wider text-cyan-200 uppercase flex items-center gap-2 flex-wrap">
            <span className="truncate">Gaia 3D Operating Picture</span>
            {mudMode && (
              <span className="px-1 py-0.2 rounded-[2px] bg-red-950/90 border border-red-500/60 text-red-200 text-[8.5px]">
                MUD DIVE z{hdFocusCoords.zoom}
              </span>
            )}
          </div>
          <div className="font-mono text-[9px] text-slate-400 flex items-center gap-1.5 flex-wrap">
            <span>$0 Free Data</span>
            <span>·</span>
            <span>
              {totalLiveCount.toLocaleString()} Live ({aircraftEntities.length} Air / {satelliteEntities.length} Sat)
            </span>
            <span>·</span>
            <span className={demStatus === 'loaded' ? 'text-emerald-300' : 'text-amber-300'}>
              {demStatus === 'loaded' ? `DEM (${reliefExagg}×)` : 'DEM…'}
            </span>
            {hdTerrainEnabled && (
              <>
                <span>·</span>
                <span className={hdPatchStatus === 'ready' ? 'text-cyan-300' : 'text-slate-400'}>
                  {hdPatchStatus === 'ready'
                    ? `HD z${hdFocusCoords.zoom}`
                    : hdPatchStatus === 'loading'
                    ? 'HD…'
                    : 'HD'}
                </span>
              </>
            )}
            {(mudMode || osmBuildings.length > 0) && (
              <>
                <span>·</span>
                <span className={osmStatus === 'ready' ? 'text-emerald-300' : 'text-slate-400'}>
                  {osmStatus === 'loading'
                    ? 'OSM 3D…'
                    : `OSM 3D: ${osmBuildings.length}`}
                </span>
              </>
            )}
          </div>
        </div>
        {mudMode && (
          <button
            type="button"
            data-testid="exit-mud-dive-btn"
            onClick={() =>
              flyToLatLng(
                selectedEntity?.lat ?? hdFocusCoords.lat,
                selectedEntity?.lng ?? hdFocusCoords.lng,
                165,
                5
              )
            }
            className="ml-1 shrink-0 px-1.5 py-0.5 rounded-[2px] bg-[#0B1628] hover:bg-slate-800 border border-white/15 text-[9px] font-semibold text-slate-200 whitespace-nowrap"
          >
            Orbit View
          </button>
        )}
      </div>

      {/* Palantir Gotham Gaia Professional Defense HUD Overlay (Active during Mud Dive) */}
      {mudMode && (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-[12] flex flex-col justify-between p-6">
          {/* Top Defense Banner */}
          <div className="flex items-center justify-between text-[10px] font-mono text-cyan-400 tracking-widest bg-[#040812]/80 px-3 py-1 border-b border-cyan-500/40">
            <div className="flex items-center gap-3">
              <span className="text-red-400 font-bold animate-pulse">● GAIA ACTIVE TARGET INTERSECT</span>
              <span>LAT {hdFocusCoords.lat.toFixed(4)}° LNG {hdFocusCoords.lng.toFixed(4)}°</span>
            </div>
            <div className="text-slate-300">
              PALANTIR GOTHAM DEFENSE ENGINE // Z{hdFocusCoords.zoom} OSM SURVEYED BUILDINGS
            </div>
          </div>

          {/* Center Target Crosshairs */}
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            <div className="absolute w-2 h-2 bg-red-500 rounded-full shadow-[0_0_12px_#EF4444]" />
          </div>

          {/* Bottom Defense Telemetry Ticker */}
          <div className="flex items-center justify-between text-[9.5px] font-mono text-slate-400 bg-[#040812]/85 px-3 py-1.5 border-t border-cyan-500/30">
            <div>
              GRID LOCATOR: <span className="text-cyan-300">{toGridLocator(hdFocusCoords.lat, hdFocusCoords.lng)}</span>
            </div>
            <div className="text-red-300 font-bold">
              CLASSIFIED // RESTRICTED DEFENSE INTERSECT
            </div>
            <div>
              ELEVATION SAMPLING: <span className="text-emerald-300">BILINEAR TERRARIUM DEM (4x)</span>
            </div>
          </div>
        </div>
      )}

      {/* Controllable & Dropdown Editable Real OSM Structure & Target Inspector (Mud Mode) */}
      {mudMode && (
        <div className="pointer-events-auto absolute top-12 left-3 z-30 w-[min(250px,88vw)] rounded-md bg-[#060C18]/95 border border-cyan-500/50 shadow-2xl p-2 space-y-1.5 text-[9.5px]">
          <div className="flex items-center justify-between border-b border-slate-800 pb-1 font-mono text-cyan-300 font-bold">
            <span className="truncate">OSM STRUCTURE INSPECTOR</span>
            <span className="text-slate-400 text-[8.5px] shrink-0">{osmBuildings.length} bldgs</span>
          </div>

          <div className="space-y-0.5">
            <label className="text-[8.5px] text-slate-400 font-mono">Select Surveyed Structure:</label>
            <select
              aria-label="Select Surveyed Building or Facility"
              className="w-full bg-[#0A1324] border border-slate-700 rounded px-1.5 py-0.5 text-[9px] text-slate-200 focus:outline-none focus:border-cyan-400 truncate"
              onChange={(e) => {
                const id = Number(e.target.value);
                const b = osmBuildings.find((item) => item.id === id);
                if (b && b.ring.length > 0) {
                  const cLat = b.ring.reduce((acc, p) => acc + p.lat, 0) / b.ring.length;
                  const cLng = b.ring.reduce((acc, p) => acc + p.lng, 0) / b.ring.length;
                  flyToLatLng(cLat, cLng, 0.054, 16);
                  onNotify?.(
                    `Locked structure ${b.name || `#${b.id}`} (${Math.round(b.heightM)}m height).`
                  );
                }
              }}
              defaultValue=""
            >
              <option value="" disabled>
                {osmBuildings.length > 0 ? '-- Choose Structure --' : 'Loading footprints...'}
              </option>
              {osmBuildings.slice(0, 40).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name ? `${b.name} (${Math.round(b.heightM)}m)` : `Structure #${b.id} (${Math.round(b.heightM)}m)`}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-1 pt-0.5">
            <div className="rounded bg-[#0A1324] p-1 border border-slate-800">
              <span className="text-[8px] text-slate-400">Source</span>
              <div className="font-mono text-cyan-200 text-[8.5px] truncate">Overpass API</div>
            </div>
            <div className="rounded bg-[#0A1324] p-1 border border-slate-800">
              <span className="text-[8px] text-slate-400">Mode</span>
              <div className="font-mono text-emerald-300 text-[8.5px] truncate">Extruded 3D</div>
            </div>
          </div>
        </div>
      )}

      {/* TOP-RIGHT compact HUD toggle & Return to 2D */}
      <div className="pointer-events-auto absolute top-3 right-3 z-20 flex flex-wrap items-center justify-end gap-1 max-w-[calc(100vw-360px)]">
        <button
          type="button"
          data-testid="layer-tree-toggle"
          onClick={() => setLayerTreeOpen((v) => !v)}
          aria-pressed={layerTreeOpen}
          aria-label="Toggle Layer Stack & Vantage Modes"
          className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[10px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
            layerTreeOpen
              ? 'bg-amber-700 border-amber-400 text-white'
              : 'bg-[#060C18]/92 hover:bg-[#0D1A2E] border-slate-700 text-amber-200'
          }`}
        >
          <Layers className="h-3 w-3 shrink-0" />
          <span>Layers</span>
        </button>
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
        {onToggleTasking && (
          <button
            type="button"
            onClick={onToggleTasking}
            aria-pressed={Boolean(taskingOpen)}
            aria-label="Toggle 3D Sensor Tasking Console"
            className={`px-2 py-1 rounded-md border text-[10px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
              taskingOpen
                ? 'bg-cyan-700 border-cyan-400 text-white'
                : 'bg-[#060C18]/92 hover:bg-[#0D1A2E] border-slate-700 text-cyan-300'
            }`}
          >
            Tasking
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

      {/* Video-4 Compact Left-Edge Layer Stack & Vantage Drawer */}
      <GothamLayerTreeDrawer
        open={layerTreeOpen}
        onClose={() => setLayerTreeOpen(false)}
        onApplyVantage={handleApplyVantage}
        items={
          [
            {
              id: 'cov-web',
              label: 'Coverage Rings',
              group: 'tactical',
              color: '#FBBF24',
              enabled: showCoverageWeb,
              count: buildCoverageWebSpecs(taskingOrders, aoiCenter).length,
              onToggle: () => setShowCoverageWeb((v) => !v),
            },
            {
              id: 'sat-cones',
              label: 'Sat Nadir Cones',
              group: 'tactical',
              color: '#A855F7',
              enabled: showSwathCones,
              count: satelliteEntities.length,
              onToggle: () => setShowSwathCones((v) => !v),
            },
            {
              id: 'live-tracks',
              label: 'Live Tracks',
              group: 'tracks',
              color: '#38BDF8',
              enabled: showLiveTracks,
              count: totalLiveCount,
              onToggle: () => setShowLiveTracks((v) => !v),
            },
            {
              id: 'air-hubs',
              label: 'Air Hubs',
              group: 'tracks',
              color: '#7DD3FC',
              enabled: showAir,
              count: airlineHubEntities.length,
              onToggle: () => setShowAir((v) => !v),
            },
            {
              id: 'orbits',
              label: 'Orbital Tracks',
              group: 'tracks',
              color: '#C084FC',
              enabled: showOrbits,
              count: hdTelemetry?.satellites?.filter((s) => s.orbitTrack.length >= 3).length ?? 0,
              onToggle: () => setShowOrbits((v) => !v),
            },
            {
              id: 'borders',
              label: 'National Borders',
              group: 'infra',
              color: '#22D3EE',
              enabled: showBorders,
              onToggle: () => setShowBorders((v) => !v),
            },
            {
              id: 'osm-buildings',
              label: '3D Buildings (OSM)',
              group: 'infra',
              color: '#94A3B8',
              enabled: showOsmBuildings,
              count: osmBuildings.length,
              onToggle: () => setShowOsmBuildings((v) => !v),
            },
            {
              id: 'cables',
              label: 'Subsea Cables',
              group: 'infra',
              color: '#06B6D4',
              enabled: showCables,
              onToggle: () => setShowCables((v) => !v),
            },
            {
              id: 'rail',
              label: 'Rail Corridors',
              group: 'infra',
              color: '#10B981',
              enabled: showRail,
              onToggle: () => setShowRail((v) => !v),
            },
          ] satisfies GothamLayerTreeItem[]
        }
      />

      {/* Live Look-Angle Polar Skyplot Inset */}
      {!selectedEntity && (
        <GothamPassRadarInset
          activePass={activePassWindow}
          allPasses={passWindows}
          passProgress={effectivePassProgress}
          swarmMode={swarmMode}
          opticMode={opticMode}
          liveSatCount={satelliteEntities.length}
          positionClass={
            taskingOpen && !layerTreeOpen
              ? 'top-[4.15rem] left-3'
              : taskingOpen && layerTreeOpen
              ? 'top-[4.15rem] left-[252px]'
              : 'top-[3.55rem] right-3'
          }
        />
      )}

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
              data-testid="space-to-mud-btn"
              onClick={() => diveToSpaceToMud(selectedEntity.lat, selectedEntity.lng, selectedEntity.label)}
              className="inline-flex items-center justify-center gap-1 px-2 py-1 rounded bg-red-700 hover:bg-red-600 text-white text-[10px] font-semibold whitespace-nowrap"
            >
              <Crosshair className="h-3 w-3 shrink-0" />
              <span>Space → Mud</span>
            </button>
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
              2D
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

              {/* 5 Free Gaia Basemap Styles */}
              <div className="inline-flex rounded bg-[#0A1324] border border-slate-700 p-[2px]">
                {(
                  [
                    { id: 'satellite', label: 'Satellite' },
                    { id: 'strategic', label: 'Strategic' },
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
                  data-testid="swarm-mode-toggle"
                  onClick={() =>
                    setSwarmMode((m) => (m === 'all' ? 'focused' : m === 'focused' ? 'off' : 'all'))
                  }
                  title="Cycle orbital swarm constellation: Full Red/Amber Shell → Focused Cyan Sensors → Off"
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9.5px] font-semibold ${
                    swarmMode === 'all'
                      ? 'bg-orange-950/90 text-orange-200 border-orange-500/70'
                      : swarmMode === 'focused'
                      ? 'bg-sky-950/90 text-sky-200 border-sky-400/70'
                      : 'bg-[#0A1324] text-slate-400 border-slate-700 hover:bg-slate-800'
                  }`}
                >
                  <span>
                    {swarmMode === 'all' ? 'Swarm: All' : swarmMode === 'focused' ? 'Swarm: Focus' : 'Swarm: Off'}
                  </span>
                </button>
                <button
                  type="button"
                  data-testid="pass-replay-btn"
                  onClick={handleTogglePassReplay}
                  title="Lock solar terminator + focused constellation and fly onto active AOI coverage dome"
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9.5px] font-semibold ${
                    replayActive
                      ? 'bg-violet-700 text-white border-violet-400'
                      : 'bg-[#0A1324] text-violet-200 border-violet-500/45 hover:bg-violet-950/80'
                  }`}
                >
                  {replayActive ? <Square className="h-2.5 w-2.5" /> : <Play className="h-2.5 w-2.5" />}
                  <span>{replayActive ? 'Stop Pass' : 'Pass Replay'}</span>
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
                    { label: 'Nadir Cones', on: showSwathCones, toggle: () => setShowSwathCones((v) => !v), color: '#A855F7' },
                    { label: 'Rings', on: showCoverageWeb, toggle: () => setShowCoverageWeb((v) => !v), color: '#FBBF24' },
                    { label: 'Orbits', on: showOrbits, toggle: () => setShowOrbits((v) => !v), color: '#C084FC' },
                    { label: 'Arcs', on: showArcs, toggle: () => setShowArcs((v) => !v), color: '#F59E0B' },
                    { label: 'Borders', on: showBorders, toggle: () => setShowBorders((v) => !v), color: '#22D3EE' },
                    { label: 'OSM 3D', on: showOsmBuildings, toggle: () => setShowOsmBuildings((v) => !v), color: '#94A3B8' },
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
