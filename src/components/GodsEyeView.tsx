import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import {
  Activity,
  Cable,
  Camera,
  ChevronRight,
  Compass,
  Crosshair,
  Database,
  Droplets,
  Eye,
  Flame,
  Globe2,
  Info,
  Layers,
  MapPin,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Navigation,
  Orbit,
  Pause,
  Plane,
  PlaneTakeoff,
  Play,
  Radar,
  Radio,
  RefreshCw,
  Rocket,
  Satellite,
  Scan,
  Search,
  Send,
  Server,
  Ship,
  SlidersHorizontal,
  Sparkles,
  TrainFront,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  askGodEyePlanet,
  type GodEyeAiAction,
  type GodEyeCameraMode,
} from '../godsEye/aiActions';
import { CITY_POIS, GOD_EYE_CITY_KEYS, type GodEyePoi } from '../godsEye/cityPois';
import {
  computeIdealGlobeDistance,
  computeSectorRadiusKm,
  countEntitiesInSector,
  decodeGodEyeShareHash,
  DEFAULT_SCENE_SHOTS,
  encodeGodEyeShareHash,
  haversineKm,
  parseDirectCoordinateQuery,
  subdivideGreatCircle,
  type GodEyeHudStyle,
  type GodEyeHudVariant,
  type SceneShot,
} from '../godsEye/geoTelemetry';
import {
  fetchGodEyeGeocode,
  fetchGodEyeInfraBundle,
  fetchGodEyeLaunches,
  fetchGodEyeWeather,
  type CameraWeatherSnapshot,
  type GeocodeResult,
  type GlobalAirport,
  type GodEyeInfraBundle,
  type RocketLaunch,
} from '../godsEye/infraData';
import {
  advanceTrackPosition,
  computePilotCameraPose,
  fetchGodEyeEvents,
  fetchGodEyeFeeds,
  fetchGodEyeRadio,
  formatLatLonHud,
  getSubSolarPosition,
  latLonToVec3,
  type GodEyeEvent,
  type GodEyeFeedSnapshot,
  type GodEyeQuake,
  type GodEyeRadioStation,
  type GodEyeTrack,
} from '../godsEye/liveFeeds';
import { drawScopeMaskCanvas, stepOrbitHeading } from '../godsEye/scopeMask';
import {
  insideAperture,
  lensCoefficients,
  warpScenePixel,
  type GodEyeSensorStyle,
} from '../godsEye/sensorWarp';
import {
  createDefaultSensorParams,
  GOD_EYE_POST_FRAGMENT_SHADER,
  GOD_EYE_POST_VERTEX_SHADER,
  GOD_EYE_SENSOR_PRESETS,
} from '../godsEye/shaders';
import {
  COCKPIT_BRACKET_OPACITY,
  PilotHudOverlay,
  RadioDrawer,
} from './GodsEyeOverlays';
import {
  ContextInspectDrawer,
  IntelHudOverlay,
  SceneDirectorDrawer,
} from './GodsEyePanels';

interface GodsEyeViewProps {
  onNotify?: (msg: string) => void;
}

type BasemapLayer = 'satellite' | 'dark' | 'topo';

interface GlobeAnnotation {
  id: string;
  lat: number;
  lon: number;
  label: string;
  note: string;
}

type SelectedEntity =
  | { kind: 'track'; data: GodEyeTrack }
  | { kind: 'quake'; data: GodEyeQuake }
  | { kind: 'event'; data: GodEyeEvent }
  | { kind: 'launch'; data: RocketLaunch }
  | { kind: 'poi'; cityName: string; data: GodEyePoi }
  | { kind: 'annotation'; data: GlobeAnnotation };

interface LiveTrackRuntime {
  track: GodEyeTrack;
  lat: number;
  lng: number;
  altOffset: number;
  mesh: THREE.Mesh;
  colorHex: string;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const GLOBE_RADIUS = 1.0;

function trackAltitudeOffset(tr: GodEyeTrack): number {
  if (tr.type === 'satellite') {
    return 0.065 + Math.min(0.14, (tr.altitudeMeters || 450_000) / 28_000_000);
  }
  if (tr.type === 'flight') {
    return 0.018 + Math.min(0.018, (tr.altitudeMeters || 10_000) / 900_000);
  }
  return 0.008;
}

function trackColor(tr: GodEyeTrack): { hex: number; css: string } {
  if (tr.type === 'satellite') return { hex: 0xc084fc, css: '#c084fc' };
  if (tr.type === 'flight' && tr.military) return { hex: 0xf97316, css: '#fb923c' };
  if (tr.type === 'flight') return { hex: 0x38bdf8, css: '#38bdf8' };
  if (tr.type === 'vessel') return { hex: 0x2dd4bf, css: '#2dd4bf' };
  return { hex: 0xfacc15, css: '#facc15' };
}

function buildEquirectangularTexture(
  layer: BasemapLayer,
  onReady: (canvas: HTMLCanvasElement) => void
): { canvas: HTMLCanvasElement; abort: () => void } {
  const zoom = 2;
  const count = 1 << zoom;
  const outW = 1024;
  const outH = 512;
  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    ctx.fillStyle = layer === 'topo' ? '#13202a' : layer === 'dark' ? '#070d16' : '#081421';
    ctx.fillRect(0, 0, outW, outH);
    ctx.strokeStyle = 'rgba(0, 212, 255, 0.14)';
    ctx.lineWidth = 1;
    for (let lat = -60; lat <= 60; lat += 30) {
      const y = ((90 - lat) / 180) * outH;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(outW, y);
      ctx.stroke();
    }
    for (let lon = -180; lon <= 180; lon += 30) {
      const x = ((lon + 180) / 360) * outW;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, outH);
      ctx.stroke();
    }
  }

  let cancelled = false;
  const srcSize = count * 256;
  const mercCanvas = document.createElement('canvas');
  mercCanvas.width = srcSize;
  mercCanvas.height = srcSize;
  const mercCtx = mercCanvas.getContext('2d', { willReadFrequently: true });
  let loaded = 0;

  const projectMercatorToEquirect = () => {
    if (!ctx || !mercCtx || cancelled) return;
    const mercData = mercCtx.getImageData(0, 0, srcSize, srcSize).data;
    const outImg = ctx.createImageData(outW, outH);
    const outData = outImg.data;
    for (let y = 0; y < outH; y++) {
      const latDeg = 90 - (y / outH) * 180;
      const latClamped = Math.max(-85.0511, Math.min(85.0511, latDeg));
      const latRad = (latClamped * Math.PI) / 180;
      const mercYNorm =
        (1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) * 0.5;
      const sy = Math.max(0, Math.min(srcSize - 1, Math.floor(mercYNorm * srcSize)));
      for (let x = 0; x < outW; x++) {
        const sx = Math.max(0, Math.min(srcSize - 1, Math.floor((x / outW) * srcSize)));
        const sIdx = (sy * srcSize + sx) * 4;
        const dIdx = (y * outW + x) * 4;
        if (mercData[sIdx + 3] > 0) {
          outData[dIdx] = mercData[sIdx];
          outData[dIdx + 1] = mercData[sIdx + 1];
          outData[dIdx + 2] = mercData[sIdx + 2];
          outData[dIdx + 3] = 255;
        } else {
          outData[dIdx] = 8;
          outData[dIdx + 1] = 18;
          outData[dIdx + 2] = 30;
          outData[dIdx + 3] = 255;
        }
      }
    }
    ctx.putImageData(outImg, 0, 0);
    onReady(canvas);
  };

  for (let ty = 0; ty < count; ty++) {
    for (let tx = 0; tx < count; tx++) {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (cancelled || !mercCtx) return;
        mercCtx.drawImage(img, tx * 256, ty * 256, 256, 256);
        loaded += 1;
        if (loaded === count * count || loaded % 4 === 0) {
          projectMercatorToEquirect();
        }
      };
      img.onerror = () => {
        if (cancelled) return;
        loaded += 1;
      };
      img.src = `/api/geoint/gaia-tiles/${layer}/${zoom}/${tx}/${ty}.png`;
    }
  }

  return {
    canvas,
    abort: () => {
      cancelled = true;
    },
  };
}

function sensorModeToInt(style: GodEyeSensorStyle): number {
  switch (style) {
    case 'thermal': return 1;
    case 'surveillance': return 2;
    case 'noir': return 3;
    case 'retro': return 4;
    case 'anime': return 5;
    default: return 0;
  }
}

export function GodsEyeView({ onNotify }: GodsEyeViewProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasHostRef = useRef<HTMLDivElement | null>(null);
  const scopeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  // Restore shared URL state on mount if present
  const initialShare = useMemo(
    () => (typeof window !== 'undefined' ? decodeGodEyeShareHash(window.location.hash) : null),
    []
  );

  const [sensorStyle, setSensorStyle] = useState<GodEyeSensorStyle>(initialShare?.style ?? 'optical');
  const [hudStyle, setHudStyle] = useState<GodEyeHudStyle>(initialShare?.hudStyle ?? 'dual-reg');
  const [hudVariant, setHudVariant] = useState<GodEyeHudVariant>(initialShare?.hudVariant ?? 'tactical');
  const [sensorParams, setSensorParams] = useState<Record<string, number>>(createDefaultSensorParams);
  const [basemap, setBasemap] = useState<BasemapLayer>('satellite');
  const [scopeEnabled, setScopeEnabled] = useState(initialShare?.scope ?? true);
  const [orbitActive, setOrbitActive] = useState(false);
  const [detectionEnabled, setDetectionEnabled] = useState(initialShare?.det ?? true);
  const [sonarEnabled, setSonarEnabled] = useState(initialShare?.sonar ?? false);
  const [fullscreen, setFullscreen] = useState(false);
  const [cameraMode, setCameraMode] = useState<GodEyeCameraMode>('free');
  const [trackedTrackId, setTrackedTrackId] = useState<string | null>(null);

  // Panels matching original God's Eye View chrome
  const [showInspector, setShowInspector] = useState(false);
  const [showCities, setShowCities] = useState(false);
  const [showDirector, setShowDirector] = useState(false);
  const [showContext, setShowContext] = useState(false);
  const [showRadio, setShowRadio] = useState(false);
  const [showAttribution, setShowAttribution] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [layerQuery, setLayerQuery] = useState('');

  const [activeCityKey, setActiveCityKey] = useState<string>('nyc');
  const [placeLabel, setPlaceLabel] = useState<string>('GLOBAL OVERWATCH');
  const [selectedEntity, setSelectedEntity] = useState<SelectedEntity | null>(null);
  const [annotations, setAnnotations] = useState<GlobeAnnotation[]>([]);

  // Scene Director state
  const [shots, setShots] = useState<SceneShot[]>(DEFAULT_SCENE_SHOTS);
  const [playingTour, setPlayingTour] = useState(false);
  const [activeShotId, setActiveShotId] = useState<string | null>(null);

  // Keyless Place Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<GeocodeResult[]>([]);
  const [searching, setSearching] = useState(false);

  // 4D Time-Lapse Playback Controls (inspired by God's Eye View 4D replays)
  const [simPaused, setSimPaused] = useState(false);
  const [simSpeed, setSimSpeed] = useState<number>(1);

  const [layers, setLayers] = useState({
    flights: true,
    military: true,
    vessels: true,
    satellites: true,
    trains: true,
    earthquakes: true,
    events: true,
    launches: true,
    cables: true,
    dams: false,
    datacenters: false,
    airports: false,
    orbits: true,
    grid: true,
    pois: true,
  });

  const [feeds, setFeeds] = useState<GodEyeFeedSnapshot | null>(null);
  const [events, setEvents] = useState<GodEyeEvent[]>([]);
  const [launches, setLaunches] = useState<RocketLaunch[]>([]);
  const [infra, setInfra] = useState<GodEyeInfraBundle>({
    cables: [],
    dams: [],
    datacenters: [],
    airports: [],
  });
  const [weather, setWeather] = useState<CameraWeatherSnapshot | null>(null);
  const [loadingWeather, setLoadingWeather] = useState(false);
  const [loadingFeeds, setLoadingFeeds] = useState(false);

  // Radio state
  const [radioStations, setRadioStations] = useState<GodEyeRadioStation[]>([]);
  const [loadingRadio, setLoadingRadio] = useState(false);
  const [activeStation, setActiveStation] = useState<GodEyeRadioStation | null>(null);
  const [radioPlaying, setRadioPlaying] = useState(false);
  const [radioError, setRadioError] = useState<string | null>(null);

  // AI "Ask the Planet" Command Bar state
  const [aiInput, setAiInput] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiReply, setAiReply] = useState<{ text: string; source: 'gemini' | 'local' } | null>(null);
  const [listening, setListening] = useState(false);
  const [voiceSpeak, setVoiceSpeak] = useState(false);

  const [clockText, setClockText] = useState({ utc: '', ist: '' });
  const [cameraHud, setCameraHud] = useState({
    lat: initialShare?.lat ?? 20.5,
    lon: initialShare?.lon ?? 24.0,
    altKm: Math.round(((initialShare?.distance ?? 3.1) - GLOBE_RADIUS) * 6371),
    heading: 0,
    pitch: -90,
  });
  const [pilotHudData, setPilotHudData] = useState({
    lat: 20.5,
    lon: 24.0,
    heading: 0,
    speedKnots: 460,
    altitudeMeters: 10500,
  });

  const camStateRef = useRef({
    lat: initialShare?.lat ?? 20.5,
    lon: initialShare?.lon ?? 24.0,
    distance: initialShare?.distance ?? 3.1,
    targetLat: initialShare?.lat ?? 20.5,
    targetLon: initialShare?.lon ?? 24.0,
    targetDistance: initialShare?.distance ?? 3.1,
    isDragging: false,
    lastX: 0,
    lastY: 0,
  });

  const sensorStyleRef = useRef<GodEyeSensorStyle>(sensorStyle);
  const sensorParamsRef = useRef<Record<string, number>>(sensorParams);
  const orbitActiveRef = useRef(orbitActive);
  const scopeEnabledRef = useRef(scopeEnabled);
  const detectionEnabledRef = useRef(detectionEnabled);
  const sonarEnabledRef = useRef(sonarEnabled);
  const cameraModeRef = useRef<GodEyeCameraMode>(cameraMode);
  const trackedTrackIdRef = useRef<string | null>(trackedTrackId);
  const layersRef = useRef(layers);
  const annotationsRef = useRef<GlobeAnnotation[]>([]);

  const globeTextureRef = useRef<THREE.CanvasTexture | null>(null);
  const dynamicGroupRef = useRef<THREE.Group | null>(null);
  const infraGroupRef = useRef<THREE.Group | null>(null);
  const gridMeshRef = useRef<THREE.LineSegments | null>(null);
  const pickTargetsRef = useRef<Array<{ mesh: THREE.Object3D; entity: SelectedEntity }>>([]);
  const pickMeshesRef = useRef<THREE.Object3D[]>([]);
  const ripplesRef = useRef<Array<{ mesh: THREE.Mesh; baseScale: number; phase: number }>>([]);
  const liveTracksRef = useRef<LiveTrackRuntime[]>([]);
  const cameraObjRef = useRef<THREE.PerspectiveCamera | null>(null);
  const pilotCamSmoothPos = useRef(new THREE.Vector3());
  const pilotCamSmoothLook = useRef(new THREE.Vector3());
  const pilotCamSmoothUp = useRef(new THREE.Vector3(0, 1, 0));
  const simPausedRef = useRef(false);
  const simSpeedRef = useRef(1);

  useEffect(() => { sensorStyleRef.current = sensorStyle; }, [sensorStyle]);
  useEffect(() => { sensorParamsRef.current = sensorParams; }, [sensorParams]);
  useEffect(() => { orbitActiveRef.current = orbitActive; }, [orbitActive]);
  useEffect(() => { detectionEnabledRef.current = detectionEnabled; }, [detectionEnabled]);
  useEffect(() => { sonarEnabledRef.current = sonarEnabled; }, [sonarEnabled]);
  useEffect(() => { cameraModeRef.current = cameraMode; }, [cameraMode]);
  useEffect(() => { trackedTrackIdRef.current = trackedTrackId; }, [trackedTrackId]);
  useEffect(() => { annotationsRef.current = annotations; }, [annotations]);
  useEffect(() => { simPausedRef.current = simPaused; }, [simPaused]);
  useEffect(() => { simSpeedRef.current = simSpeed; }, [simSpeed]);

  useEffect(() => {
    scopeEnabledRef.current = scopeEnabled;
    const host = canvasHostRef.current;
    const scope = scopeCanvasRef.current;
    if (host && scope) {
      const rect = host.getBoundingClientRect();
      drawScopeMaskCanvas(scope, rect.width, rect.height, scopeEnabled, cameraHud.altKm * 1000);
    }
  }, [scopeEnabled, cameraHud.altKm]);

  useEffect(() => {
    layersRef.current = layers;
    if (gridMeshRef.current) gridMeshRef.current.visible = layers.grid;
  }, [layers]);

  // Live UTC / IST clock
  useEffect(() => {
    const tick = () => {
      const now = new Date();
      const utc = now.toISOString().slice(11, 19) + 'Z';
      const ist = new Date(now.getTime() + 5.5 * 3_600_000).toISOString().slice(11, 19) + ' IST';
      setClockText({ utc, ist });
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, []);

  // Load real live telemetry + NASA EONET + Launch Library 2
  const loadFeeds = useCallback(async (quiet = false) => {
    setLoadingFeeds(true);
    try {
      const [snapshot, eonet, launchList] = await Promise.all([
        fetchGodEyeFeeds(),
        fetchGodEyeEvents().catch(() => []),
        fetchGodEyeLaunches().catch(() => []),
      ]);
      setFeeds(snapshot);
      setEvents(eonet);
      if (launchList.length > 0) setLaunches(launchList);
      if (!quiet) {
        const total =
          snapshot.counts.flights +
          snapshot.counts.vessels +
          snapshot.counts.satellites +
          snapshot.counts.trains +
          snapshot.counts.earthquakes +
          eonet.length +
          launchList.length;
        onNotify?.(`God's Eye synced ${total} live telemetry, hazard & launch signals.`);
      }
    } catch {
      if (!quiet) onNotify?.('Live telemetry feeds temporarily unreachable.');
    } finally {
      setLoadingFeeds(false);
    }
  }, [onNotify]);

  // Load extracted real open datasets (712 TeleGeography cables, 699 dams, 900 datacenters, 1,172 airports)
  useEffect(() => {
    const ctrl = new AbortController();
    void fetchGodEyeInfraBundle(ctrl.signal).then((bundle) => {
      setInfra(bundle);
    });
    return () => ctrl.abort();
  }, []);

  useEffect(() => {
    void loadFeeds(true);
    const id = window.setInterval(() => void loadFeeds(true), 60_000);
    return () => window.clearInterval(id);
  }, [loadFeeds]);

  // Sample Open-Meteo live weather & air quality at current camera nadir
  const sampleCameraWeather = useCallback(async () => {
    setLoadingWeather(true);
    try {
      const snap = await fetchGodEyeWeather(camStateRef.current.lat, camStateRef.current.lon);
      if (snap) setWeather(snap);
    } finally {
      setLoadingWeather(false);
    }
  }, []);

  useEffect(() => {
    if (showContext) void sampleCameraWeather();
  }, [showContext, sampleCameraWeather]);

  // Lazy-load live public Radio Browser stations
  const ensureRadioLoaded = useCallback(async (): Promise<GodEyeRadioStation[]> => {
    if (radioStations.length > 0) return radioStations;
    setLoadingRadio(true);
    setRadioError(null);
    try {
      const list = await fetchGodEyeRadio();
      setRadioStations(list);
      return list;
    } catch {
      setRadioError('Unable to reach Radio Browser mirrors.');
      return [];
    } finally {
      setLoadingRadio(false);
    }
  }, [radioStations]);

  const playRadioStation = useCallback((station: GodEyeRadioStation) => {
    const audio = audioRef.current;
    setActiveStation(station);
    setRadioError(null);
    if (!audio) return;
    audio.src = station.url;
    audio
      .play()
      .then(() => setRadioPlaying(true))
      .catch(() => {
        setRadioPlaying(false);
        setRadioError('Stream blocked by browser — try another station.');
      });
  }, []);

  const stopRadio = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
    setRadioPlaying(false);
  }, []);

  const toggleRadioPause = useCallback(() => {
    const audio = audioRef.current;
    if (!audio || !activeStation) return;
    if (radioPlaying) {
      audio.pause();
      setRadioPlaying(false);
    } else {
      audio.play().then(() => setRadioPlaying(true)).catch(() => setRadioError('Stream unavailable.'));
    }
  }, [activeStation, radioPlaying]);

  const nextRadioStation = useCallback(async () => {
    const list = await ensureRadioLoaded();
    if (list.length === 0) return;
    const idx = activeStation ? list.findIndex((s) => s.id === activeStation.id) : -1;
    playRadioStation(list[(idx + 1) % list.length]);
  }, [activeStation, ensureRadioLoaded, playRadioStation]);

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
      recognitionRef.current?.stop();
    };
  }, []);

  // Fly camera smoothly to lat/lon/distance
  const flyTo = useCallback((lat: number, lon: number, distance = 1.65, label?: string) => {
    setCameraMode('free');
    camStateRef.current.targetLat = Math.max(-82, Math.min(82, lat));
    camStateRef.current.targetLon = lon;
    camStateRef.current.targetDistance = Math.max(1.22, Math.min(6.4, distance));
    if (label) setPlaceLabel(label.toUpperCase());
  }, []);

  const flyToPoi = useCallback(
    (cityName: string, poi: GodEyePoi) => {
      setOrbitActive(false);
      setPlayingTour(false);
      const dist = Math.max(1.24, Math.min(1.62, 1.24 + poi.alt / 3500));
      flyTo(poi.lat, poi.lon, dist, `${cityName} · ${poi.name}`);
      setSelectedEntity({ kind: 'poi', cityName, data: poi });
    },
    [flyTo]
  );

  // Scene Director tour auto-playback
  useEffect(() => {
    if (!playingTour || shots.length < 2) return;
    let idx = 0;
    const applyShot = (shot: SceneShot) => {
      setActiveShotId(shot.id);
      setSensorStyle(shot.sensorStyle);
      setHudStyle(shot.hudStyle);
      setOrbitActive(false);
      flyTo(shot.lat, shot.lon, shot.distance, shot.label);
    };
    applyShot(shots[0]);
    const id = window.setInterval(() => {
      idx = (idx + 1) % shots.length;
      applyShot(shots[idx]);
    }, 4500);
    return () => window.clearInterval(id);
  }, [playingTour, shots, flyTo]);

  // Keyless Place Search handler (coords, geo: URI, bundled cities, airports, Photon/Nominatim)
  const runSearch = useCallback(async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) {
      setSearchResults([]);
      return;
    }
    const direct = parseDirectCoordinateQuery(trimmed);
    if (direct) {
      setSearchResults([{ name: direct.label, subtitle: 'Direct WGS84 Coordinate', lat: direct.lat, lon: direct.lon, source: 'Local' }]);
      return;
    }
    const lower = trimmed.toLowerCase();
    const localHits: GeocodeResult[] = [];
    for (const key of GOD_EYE_CITY_KEYS) {
      const city = CITY_POIS[key];
      if (city.name.toLowerCase().includes(lower) || key.includes(lower)) {
        const p = city.pois[0];
        localHits.push({ name: city.name, subtitle: `Preset · ${p.name}`, lat: p.lat, lon: p.lon, source: 'Preset' });
      }
    }
    for (const ap of infra.airports) {
      if (
        ap.iata.toLowerCase() === lower ||
        ap.icao.toLowerCase() === lower ||
        ap.name.toLowerCase().includes(lower)
      ) {
        localHits.push({ name: `${ap.iata} — ${ap.name}`, subtitle: `${ap.city}, ${ap.cc}`, lat: ap.lat, lon: ap.lon, source: 'OurAirports' });
        if (localHits.length >= 6) break;
      }
    }
    if (localHits.length > 0) setSearchResults(localHits.slice(0, 6));
    setSearching(true);
    try {
      const remote = await fetchGodEyeGeocode(trimmed);
      setSearchResults([...localHits.slice(0, 3), ...remote].slice(0, 7));
    } finally {
      setSearching(false);
    }
  }, [infra.airports]);

  useEffect(() => {
    if (!showSearch || searchQuery.trim().length < 2) return;
    const id = window.setTimeout(() => void runSearch(searchQuery), 300);
    return () => window.clearTimeout(id);
  }, [searchQuery, showSearch, runSearch]);

  // Copy Share URL hash
  const copyShareLink = useCallback(() => {
    const hash = encodeGodEyeShareHash({
      lat: camStateRef.current.lat,
      lon: camStateRef.current.lon,
      distance: camStateRef.current.distance,
      style: sensorStyle,
      hudStyle,
      hudVariant,
      scope: scopeEnabled,
      sonar: sonarEnabled,
      det: detectionEnabled,
    });
    const url = `${window.location.origin}${window.location.pathname}${hash}`;
    window.history.replaceState(null, '', hash);
    navigator.clipboard?.writeText(url).catch(() => {});
    onNotify?.('Shareable God\'s Eye link copied to clipboard.');
  }, [detectionEnabled, hudStyle, hudVariant, onNotify, scopeEnabled, sensorStyle, sonarEnabled]);

  const exportScenesJson = useCallback(() => {
    const blob = new Blob([JSON.stringify({ app: "God's Eye View", shots }, null, 2)], {
      type: 'application/json',
    });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'gods-eye-scenes.json';
    a.click();
    URL.revokeObjectURL(a.href);
    onNotify?.('Exported Scene Director tour JSON.');
  }, [shots, onNotify]);

  // Track lock helpers
  const lockTrackByDomain = useCallback(
    (domain: 'military' | 'flight' | 'satellite' | 'vessel' | 'train', mode?: GodEyeCameraMode) => {
      const list = liveTracksRef.current;
      const matches = list.filter((rt) =>
        domain === 'military' ? rt.track.type === 'flight' && rt.track.military : rt.track.type === domain
      );
      const pool = matches.length > 0 ? matches : list;
      if (pool.length === 0) {
        onNotify?.('No live telemetry tracks available yet.');
        return;
      }
      const cLat = camStateRef.current.lat;
      const cLon = camStateRef.current.lon;
      let best = pool[0];
      let bestDist = Infinity;
      for (const rt of pool) {
        const dLat = rt.lat - cLat;
        const dLon = ((rt.lng - cLon + 540) % 360) - 180;
        const d2 = dLat * dLat + dLon * dLon;
        if (d2 < bestDist) {
          bestDist = d2;
          best = rt;
        }
      }
      setOrbitActive(false);
      setPlayingTour(false);
      setTrackedTrackId(best.track.id);
      setSelectedEntity({ kind: 'track', data: best.track });
      setPlaceLabel(`TRACKING ${best.track.callsign}`);
      if (mode) {
        setCameraMode(mode);
        if (cameraObjRef.current) pilotCamSmoothPos.current.copy(cameraObjRef.current.position);
      }
    },
    [onNotify]
  );

  const enterTrackMode = useCallback((track: GodEyeTrack, mode: GodEyeCameraMode) => {
    setOrbitActive(false);
    setPlayingTour(false);
    setTrackedTrackId(track.id);
    setSelectedEntity({ kind: 'track', data: track });
    setCameraMode(mode);
    setPlaceLabel(`TRACKING ${track.callsign}`);
    if (cameraObjRef.current) pilotCamSmoothPos.current.copy(cameraObjRef.current.position);
  }, []);

  // Execute structured AI actions
  const executeAiActions = useCallback(
    (actions: GodEyeAiAction[]) => {
      for (const act of actions) {
        switch (act.type) {
          case 'set_visual_style': {
            const st = act.style;
            if (st === 'optical' || st === 'thermal' || st === 'surveillance' || st === 'noir' || st === 'retro' || st === 'anime') {
              setSensorStyle(st);
              if (st === 'thermal') {
                setSensorParams((prev) => ({
                  ...prev,
                  palette: act.ironbow ? 1 : prev.palette,
                  mode: act.blackHot ? 1 : 0,
                }));
              }
            }
            break;
          }
          case 'fly_to_location':
            if (typeof act.lat === 'number' && typeof act.lon === 'number') {
              const dist = typeof act.altKm === 'number' ? Math.max(1.25, Math.min(3.5, 1 + act.altKm / 6371)) : 1.48;
              setOrbitActive(false);
              setPlayingTour(false);
              flyTo(act.lat, act.lon, dist, act.label || 'TARGET AREA');
            }
            break;
          case 'control_cockpit':
            if (act.mode === 'free') setCameraMode('free');
            else if (act.mode === 'pilot' || act.mode === 'chase' || act.mode === 'overhead') {
              if (trackedTrackIdRef.current) setCameraMode(act.mode);
              else lockTrackByDomain('flight', act.mode);
            }
            break;
          case 'track_nearest':
            lockTrackByDomain(act.domain || 'flight', cameraModeRef.current === 'free' ? undefined : cameraModeRef.current);
            break;
          case 'set_cyber_sonar': setSonarEnabled(Boolean(act.enabled)); break;
          case 'set_detection': setDetectionEnabled(Boolean(act.enabled)); break;
          case 'set_orbit': setOrbitActive(Boolean(act.enabled)); break;
          case 'set_scope': setScopeEnabled(Boolean(act.enabled)); break;
          case 'set_layer_visibility':
            if (act.layer) {
              const key = act.layer;
              setLayers((prev) => ({ ...prev, [key]: Boolean(act.visible) }));
            }
            break;
          case 'annotate_map':
            if (typeof act.lat === 'number' && typeof act.lon === 'number') {
              setAnnotations((prev) => [
                ...prev.slice(-11),
                {
                  id: `ann-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  lat: act.lat!,
                  lon: act.lon!,
                  label: act.label || 'AI Target',
                  note: act.note || 'Annotated via Ask the Planet',
                },
              ]);
            }
            break;
          case 'clear_annotations': setAnnotations([]); break;
          case 'control_radio':
            if (act.action === 'stop') stopRadio();
            else if (act.action === 'next') { setShowRadio(true); void nextRadioStation(); }
            else {
              setShowRadio(true);
              void ensureRadioLoaded().then((list) => { if (list[0]) playRadioStation(list[0]); });
            }
            break;
          case 'zoom_to_globe':
            setOrbitActive(false);
            setPlayingTour(false);
            setCameraMode('free');
            setTrackedTrackId(null);
            flyTo(20.5, 24.0, 3.1, 'GLOBAL OVERWATCH');
            setSelectedEntity(null);
            break;
          default: break;
        }
      }
    },
    [ensureRadioLoaded, flyTo, lockTrackByDomain, nextRadioStation, playRadioStation, stopRadio]
  );

  const submitAiCommand = useCallback(
    async (raw?: string) => {
      const prompt = (raw ?? aiInput).trim();
      if (!prompt || aiBusy) return;
      setAiBusy(true);
      if (!raw) setAiInput('');
      try {
        const res = await askGodEyePlanet(prompt, {
          lat: cameraHud.lat,
          lon: cameraHud.lon,
          altKm: cameraHud.altKm,
          sensorStyle,
          counts: {
            flights: feeds?.counts.flights ?? 0,
            military: feeds?.counts.militaryFlights ?? 0,
            vessels: feeds?.counts.vessels ?? 0,
            satellites: feeds?.counts.satellites ?? 0,
            trains: feeds?.counts.trains ?? 0,
            earthquakes: feeds?.counts.earthquakes ?? 0,
            events: events.length,
            launches: launches.length,
          },
        });
        setAiReply({ text: res.answer, source: res.source });
        executeAiActions(res.actions);
        if (voiceSpeak && typeof window !== 'undefined' && 'speechSynthesis' in window) {
          try {
            window.speechSynthesis.cancel();
            const utter = new SpeechSynthesisUtterance(res.answer);
            utter.rate = 1.06;
            utter.pitch = 0.96;
            window.speechSynthesis.speak(utter);
          } catch { /* ignore */ }
        }
      } finally {
        setAiBusy(false);
      }
    },
    [aiBusy, aiInput, cameraHud, events.length, executeAiActions, feeds, launches.length, sensorStyle, voiceSpeak]
  );

  const toggleVoiceMic = useCallback(() => {
    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }
    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) {
      onNotify?.('Voice recognition is not supported in this browser.');
      return;
    }
    const rec = new Ctor();
    rec.lang = 'en-US';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (ev) => {
      const t = ev.results[0]?.[0]?.transcript?.trim();
      if (t) { setAiInput(t); void submitAiCommand(t); }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  }, [listening, onNotify, submitAiCommand]);

  // Keyboard hotkeys matching original God's Eye View
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === '1') setSensorStyle('optical');
      else if (e.key === '2') setSensorStyle('thermal');
      else if (e.key === '3') setSensorStyle('surveillance');
      else if (e.key === '4') setSensorStyle('noir');
      else if (e.key === '5') setSensorStyle('retro');
      else if (e.key === '6') setSensorStyle('anime');
      else if (e.key === 'o' || e.key === 'O') setOrbitActive((v) => !v);
      else if (e.key === 's' || e.key === 'S') setScopeEnabled((v) => !v);
      else if (e.key === 'd' || e.key === 'D') setDetectionEnabled((v) => !v);
      else if (e.key === 'p' || e.key === 'P') setSonarEnabled((v) => !v);
      else if (e.key === 'f' || e.key === 'F') setFullscreen((v) => !v);
      else if (e.key === 'h' || e.key === 'H') {
        setHudVariant((v) => (v === 'tactical' ? 'minimal' : v === 'minimal' ? 'clean' : 'tactical'));
      } else if (e.key === 'Escape' && fullscreen) {
        setFullscreen(false);
      } else if (e.key === 'a' || e.key === 'A') {
        setShowRadio((v) => { const n = !v; if (n) void ensureRadioLoaded(); return n; });
      } else if (e.key === 't' || e.key === 'T') {
        lockTrackByDomain('military');
      } else if (e.key === 'c' || e.key === 'C') {
        if (cameraModeRef.current === 'pilot') setCameraMode('free');
        else if (trackedTrackIdRef.current) setCameraMode('pilot');
        else lockTrackByDomain('flight', 'pilot');
      } else if (e.key === 'r' || e.key === 'R') {
        setOrbitActive(false);
        setPlayingTour(false);
        setCameraMode('free');
        setTrackedTrackId(null);
        flyTo(20.5, 24.0, 3.1, 'GLOBAL OVERWATCH');
        setSelectedEntity(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [ensureRadioLoaded, flyTo, fullscreen, lockTrackByDomain]);

  // Swap basemap texture
  useEffect(() => {
    const handle = buildEquirectangularTexture(basemap, () => {
      if (globeTextureRef.current) globeTextureRef.current.needsUpdate = true;
    });
    if (globeTextureRef.current) {
      globeTextureRef.current.image = handle.canvas;
      globeTextureRef.current.needsUpdate = true;
    } else {
      const tex = new THREE.CanvasTexture(handle.canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      globeTextureRef.current = tex;
    }
    return () => handle.abort();
  }, [basemap]);

  // Initialize Three.js WebGL2 engine + post-processing quad + 2D warped brackets/sonar loop
  useEffect(() => {
    const host = canvasHostRef.current;
    if (!host) return;

    const width = Math.max(240, host.clientWidth);
    const height = Math.max(200, host.clientHeight);
    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    // Detect software WebGL (SwiftShader/llvmpipe) to keep frame rate crisp
    const gl = renderer.getContext();
    const dbg = gl?.getExtension('WEBGL_debug_renderer_info');
    const glName = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '') : '';
    const isSoftwareGl = /swiftshader|llvmpipe|software/i.test(glName);
    const dpr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, width > 1600 ? 1.25 : 1.5);

    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height);
    renderer.setClearColor(0x03060c, 1);
    host.appendChild(renderer.domElement);

    const renderTarget = new THREE.WebGLRenderTarget(
      Math.max(1, Math.floor(width * dpr)),
      Math.max(1, Math.floor(height * dpr)),
      { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat }
    );

    const scene = new THREE.Scene();
    const initAspect = width / height;
    const camera = new THREE.PerspectiveCamera(42, initAspect, 0.01, 50);
    cameraObjRef.current = camera;

    // Auto-fit initial distance on portrait mobile / compact viewports so full globe stays visible
    if (!initialShare?.distance) {
      const fitDist = computeIdealGlobeDistance(initAspect, 3.05);
      camStateRef.current.distance = fitDist;
      camStateRef.current.targetDistance = fitDist;
    }

    // Starfield
    const starPositions = new Float32Array(2400 * 3);
    for (let i = 0; i < 2400; i++) {
      const r = 16 + Math.random() * 14;
      const u = Math.random();
      const v = Math.random();
      const theta = u * 2 * Math.PI;
      const phi = Math.acos(2 * v - 1);
      starPositions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPositions[i * 3 + 1] = r * Math.cos(phi);
      starPositions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    const starMat = new THREE.PointsMaterial({ color: 0xcbe8ff, size: 0.045, transparent: true, opacity: 0.72 });
    scene.add(new THREE.Points(starGeo, starMat));

    const subSolar = getSubSolarPosition();
    const [sx, sy, sz] = latLonToVec3(subSolar.lat, subSolar.lon, 8);
    const sunLight = new THREE.DirectionalLight(0xffffff, 1.35);
    sunLight.position.set(sx, sy, sz);
    scene.add(sunLight);
    scene.add(new THREE.AmbientLight(0x96b8da, 1.45));

    // Globe
    const earthGeo = new THREE.SphereGeometry(GLOBE_RADIUS, 72, 48);
    if (!globeTextureRef.current) {
      const fb = document.createElement('canvas');
      fb.width = 512; fb.height = 256;
      const fc = fb.getContext('2d');
      if (fc) { fc.fillStyle = '#071322'; fc.fillRect(0, 0, 512, 256); }
      globeTextureRef.current = new THREE.CanvasTexture(fb);
      globeTextureRef.current.colorSpace = THREE.SRGBColorSpace;
    }
    const earthMat = new THREE.MeshPhongMaterial({
      map: globeTextureRef.current,
      shininess: 14,
      specular: new THREE.Color(0x163854),
    });
    scene.add(new THREE.Mesh(earthGeo, earthMat));

    // Atmosphere halo
    const atmoGeo = new THREE.SphereGeometry(GLOBE_RADIUS * 1.045, 64, 48);
    const atmoMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide,
      vertexShader: `varying vec3 vNormal; void main() { vNormal = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `varying vec3 vNormal; void main() { float intensity = pow(0.66 - dot(vNormal, vec3(0.0, 0.0, 1.0)), 3.2); gl_FragColor = vec4(0.0, 0.83, 1.0, 0.62) * clamp(intensity, 0.0, 1.0); }`,
    });
    scene.add(new THREE.Mesh(atmoGeo, atmoMat));

    // Graticule grid
    const gridVerts: number[] = [];
    const rGrid = GLOBE_RADIUS + 0.0022;
    for (let lat = -60; lat <= 60; lat += 30) {
      for (let lon = -180; lon < 180; lon += 6) {
        gridVerts.push(...latLonToVec3(lat, lon, rGrid), ...latLonToVec3(lat, lon + 6, rGrid));
      }
    }
    for (let lon = -180; lon < 180; lon += 30) {
      for (let lat = -84; lat < 84; lat += 6) {
        gridVerts.push(...latLonToVec3(lat, lon, rGrid), ...latLonToVec3(lat + 6, lon, rGrid));
      }
    }
    const gridGeo = new THREE.BufferGeometry();
    gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(gridVerts, 3));
    const gridMat = new THREE.LineBasicMaterial({ color: 0x00d4ff, transparent: true, opacity: 0.14 });
    const gridLines = new THREE.LineSegments(gridGeo, gridMat);
    gridLines.visible = layersRef.current.grid;
    gridMeshRef.current = gridLines;
    scene.add(gridLines);

    // Batched static open infrastructure group (712 cables, 699 dams, 900 datacenters, 1,172 airports)
    const infraGroup = new THREE.Group();
    infraGroupRef.current = infraGroup;
    scene.add(infraGroup);

    // Dynamic telemetry group
    const dynamicGroup = new THREE.Group();
    dynamicGroupRef.current = dynamicGroup;
    scene.add(dynamicGroup);

    // Fullscreen post-processing pass running extracted God's Eye GLSL shaders
    const postScene = new THREE.Scene();
    const postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const postUniforms = {
      tDiffuse: { value: renderTarget.texture },
      uResolution: { value: new THREE.Vector2(width * dpr, height * dpr) },
      uPixelRatio: { value: dpr },
      uTime: { value: 0 },
      uMode: { value: sensorModeToInt(sensorStyleRef.current) },
      uIntensity: { value: 1.0 },
      uSensitivity: { value: sensorParamsRef.current.sensitivity },
      uBloom: { value: sensorParamsRef.current.bloom },
      uThermalMode: { value: sensorParamsRef.current.mode },
      uPalette: { value: sensorParamsRef.current.palette },
      uPixelation: { value: sensorParamsRef.current.pixelation },
      uGain: { value: sensorParamsRef.current.gain },
      uScanlineStr: { value: sensorParamsRef.current.scanlineStr },
      uContrastAmt: { value: sensorParamsRef.current.contrastAmt },
      uGrainAmt: { value: sensorParamsRef.current.grainAmt },
      uVignetteAmt: { value: sensorParamsRef.current.vignetteAmt },
      uDistortion: { value: sensorParamsRef.current.distortion },
      uInstability: { value: sensorParamsRef.current.instability },
      uSaturation: { value: sensorParamsRef.current.saturation },
      uEdgeThick: { value: sensorParamsRef.current.edgeThick },
    };
    const postMat = new THREE.ShaderMaterial({
      vertexShader: GOD_EYE_POST_VERTEX_SHADER,
      fragmentShader: GOD_EYE_POST_FRAGMENT_SHADER,
      uniforms: postUniforms,
      depthTest: false,
      depthWrite: false,
    });
    const postQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), postMat);
    postScene.add(postQuad);

    // Responsive Pointer + Inertial Fling + Touch Pinch-Zoom Interaction
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    const activePointers = new Map<number, { x: number; y: number }>();
    let downX = 0;
    let downY = 0;
    let velLon = 0;
    let velLat = 0;
    let prevMoveTs = 0;
    let lastPinchDist = 0;

    const onPointerDown = (e: PointerEvent) => {
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      renderer.domElement.setPointerCapture(e.pointerId);
      if (activePointers.size === 1) {
        camStateRef.current.isDragging = true;
        camStateRef.current.lastX = e.clientX;
        camStateRef.current.lastY = e.clientY;
        downX = e.clientX;
        downY = e.clientY;
        velLon = 0;
        velLat = 0;
        prevMoveTs = performance.now();
        // Clear orbit/tour ONCE on pointerdown instead of inside every pointermove
        if (orbitActiveRef.current) setOrbitActive(false);
        setPlayingTour(false);
      } else if (activePointers.size === 2) {
        const pts = [...activePointers.values()];
        lastPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        camStateRef.current.isDragging = false;
      }
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!activePointers.has(e.pointerId)) return;
      activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (activePointers.size === 2) {
        const pts = [...activePointers.values()];
        const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
        if (lastPinchDist > 0) {
          const delta = lastPinchDist - dist;
          camStateRef.current.targetDistance = Math.max(
            1.22,
            Math.min(6.4, camStateRef.current.targetDistance + delta * 0.008)
          );
        }
        lastPinchDist = dist;
        return;
      }

      if (!camStateRef.current.isDragging) return;
      const dx = e.clientX - camStateRef.current.lastX;
      const dy = e.clientY - camStateRef.current.lastY;
      camStateRef.current.lastX = e.clientX;
      camStateRef.current.lastY = e.clientY;
      if (cameraModeRef.current !== 'free' && Math.hypot(dx, dy) > 4) setCameraMode('free');

      // Responsive distance-adaptive sensitivity (crisp zoomed in, fast zoomed out)
      const scale = Math.max(0.16, (camStateRef.current.distance - 1.0) * 0.34);
      const dLon = -dx * scale;
      const dLat = dy * scale;
      camStateRef.current.targetLon += dLon;
      camStateRef.current.targetLat = Math.max(-82, Math.min(82, camStateRef.current.targetLat + dLat));

      const nowMs = performance.now();
      const dtSec = Math.max(0.008, (nowMs - prevMoveTs) / 1000);
      prevMoveTs = nowMs;
      velLon = Math.max(-220, Math.min(220, (dLon / dtSec) * 0.65 + velLon * 0.35));
      velLat = Math.max(-160, Math.min(160, (dLat / dtSec) * 0.65 + velLat * 0.35));
    };
    const onPointerUp = (e: PointerEvent) => {
      activePointers.delete(e.pointerId);
      if (activePointers.size < 2) lastPinchDist = 0;
      const wasSingleClick = Math.hypot(e.clientX - downX, e.clientY - downY) < 5 && activePointers.size === 0;
      if (activePointers.size === 0) camStateRef.current.isDragging = false;

      if (wasSingleClick) {
        velLon = 0;
        velLat = 0;
        const rect = renderer.domElement.getBoundingClientRect();
        pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointerNdc, camera);
        const hits = raycaster.intersectObjects(pickMeshesRef.current, false);
        if (hits.length > 0) {
          const match = pickTargetsRef.current.find((p) => p.mesh === hits[0].object);
          if (match) {
            setSelectedEntity(match.entity);
            if (match.entity.kind === 'track') {
              setTrackedTrackId(match.entity.data.id);
              setPlaceLabel(`TARGET ${match.entity.data.callsign}`);
            }
          }
        }
      }
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (cameraModeRef.current !== 'free') setCameraMode('free');
      camStateRef.current.targetDistance = Math.max(1.22, Math.min(6.4, camStateRef.current.targetDistance + e.deltaY * 0.0022));
    };

    renderer.domElement.style.touchAction = 'none';
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointercancel', onPointerUp);
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false });

    let viewW = width;
    let viewH = height;
    const octx = overlayCanvasRef.current?.getContext('2d') ?? null;
    const resizeOverlayCanvas = () => {
      const ov = overlayCanvasRef.current;
      if (!ov) return;
      const ndpr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
      ov.width = Math.max(1, Math.floor(viewW * ndpr));
      ov.height = Math.max(1, Math.floor(viewH * ndpr));
      ov.style.width = `${viewW}px`;
      ov.style.height = `${viewH}px`;
    };
    resizeOverlayCanvas();

    let lastAspect = initAspect;
    const resizeObserver = new ResizeObserver(() => {
      viewW = Math.max(240, host.clientWidth);
      viewH = Math.max(200, host.clientHeight);
      const nextAspect = viewW / viewH;
      const ndpr = isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, viewW > 1600 ? 1.25 : 1.5);
      camera.aspect = nextAspect;
      camera.updateProjectionMatrix();
      if (Math.abs(nextAspect - lastAspect) > 0.08 && camStateRef.current.distance >= 2.2) {
        const fitDist = computeIdealGlobeDistance(nextAspect, 3.05);
        if ((lastAspect >= 1.0 && nextAspect < 1.0) || (lastAspect < 1.0 && nextAspect >= 1.0)) {
          camStateRef.current.distance = fitDist;
          camStateRef.current.targetDistance = fitDist;
        } else if (nextAspect < 1.0 && camStateRef.current.targetDistance < fitDist) {
          camStateRef.current.targetDistance = fitDist;
        }
      }
      lastAspect = nextAspect;
      renderer.setPixelRatio(ndpr);
      renderer.setSize(viewW, viewH);
      renderTarget.setSize(Math.max(1, Math.floor(viewW * ndpr)), Math.max(1, Math.floor(viewH * ndpr)));
      postUniforms.uResolution.value.set(viewW * ndpr, viewH * ndpr);
      postUniforms.uPixelRatio.value = ndpr;
      resizeOverlayCanvas();
      if (scopeCanvasRef.current) {
        drawScopeMaskCanvas(
          scopeCanvasRef.current,
          viewW,
          viewH,
          scopeEnabledRef.current,
          (camStateRef.current.distance - GLOBE_RADIUS) * 6371 * 1000
        );
      }
    });
    resizeObserver.observe(host);

    if (scopeCanvasRef.current) {
      drawScopeMaskCanvas(scopeCanvasRef.current, width, height, scopeEnabledRef.current, (camStateRef.current.distance - GLOBE_RADIUS) * 6371 * 1000);
    }

    const tmpVec = new THREE.Vector3();
    const tmpAnnVec = new THREE.Vector3();
    const tmpNormal = new THREE.Vector3();
    const tmpToCam = new THREE.Vector3();
    const targetCamPos = new THREE.Vector3();
    const targetLook = new THREE.Vector3();
    const targetUp = new THREE.Vector3();

    let rafId = 0;
    let lastTs = performance.now();
    let lastHudUpdate = 0;

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min(0.08, (now - lastTs) / 1000);
      lastTs = now;
      const tSec = now * 0.001;

      const camAltNorm = Math.max(0.02, camera.position.length() - GLOBE_RADIUS);
      const markerScaleBase = Math.max(0.16, Math.min(1.0, camAltNorm * 0.58));

      // 4D Time-Lapse delta scaling (0 when paused, up to 60x accelerated replay)
      const simDt = simPausedRef.current ? 0 : dt * simSpeedRef.current;
      let lockedRuntime: LiveTrackRuntime | null = null;
      for (const rt of liveTracksRef.current) {
        if (simDt > 0) {
          const nextPos = advanceTrackPosition(rt.lat, rt.lng, rt.track.heading, rt.track.speedKnots, simDt, rt.track.type);
          rt.lat = nextPos.lat;
          rt.lng = nextPos.lng;
        }
        const [tx, ty, tz] = latLonToVec3(rt.lat, rt.lng, GLOBE_RADIUS + rt.altOffset);
        rt.mesh.position.set(tx, ty, tz);
        rt.mesh.scale.setScalar(markerScaleBase * (rt.track.type === 'flight' && rt.track.military ? 1.25 : 1.0));
        if (trackedTrackIdRef.current && rt.track.id === trackedTrackIdRef.current) lockedRuntime = rt;
      }

      const cs = camStateRef.current;
      const mode = cameraModeRef.current;
      if (mode !== 'free' && lockedRuntime) {
        const pose = computePilotCameraPose(lockedRuntime.lat, lockedRuntime.lng, lockedRuntime.track.heading, lockedRuntime.altOffset, mode, GLOBE_RADIUS);
        targetCamPos.set(...pose.cameraPos);
        targetLook.set(...pose.lookAt);
        targetUp.set(...pose.up);
        const lerpAmt = 1 - Math.exp(-dt * 6.5);
        pilotCamSmoothPos.current.lerp(targetCamPos, lerpAmt);
        pilotCamSmoothLook.current.lerp(targetLook, lerpAmt);
        pilotCamSmoothUp.current.lerp(targetUp, lerpAmt).normalize();
        camera.position.copy(pilotCamSmoothPos.current);
        camera.up.copy(pilotCamSmoothUp.current);
        camera.lookAt(pilotCamSmoothLook.current);
        cs.lat = lockedRuntime.lat; cs.lon = lockedRuntime.lng;
        cs.targetLat = lockedRuntime.lat; cs.targetLon = lockedRuntime.lng;
      } else {
        camera.up.set(0, 1, 0);
        if (orbitActiveRef.current) {
          const nextRad = stepOrbitHeading((cs.targetLon * Math.PI) / 180, dt, 6);
          cs.targetLon = (nextRad * 180) / Math.PI;
        } else if (!cs.isDragging && (Math.abs(velLon) > 0.25 || Math.abs(velLat) > 0.25)) {
          // Smooth inertial coast after dragging
          cs.targetLon += velLon * dt;
          cs.targetLat = Math.max(-82, Math.min(82, cs.targetLat + velLat * dt));
          const decay = Math.exp(-dt * 4.8);
          velLon *= decay;
          velLat *= decay;
        }
        const damp = cs.isDragging ? 1 - Math.exp(-dt * 22) : 1 - Math.exp(-dt * 12);
        cs.lat += (cs.targetLat - cs.lat) * damp;
        cs.lon += (cs.targetLon - cs.lon) * damp;
        cs.distance += (cs.targetDistance - cs.distance) * damp;
        const [cx, cy, cz] = latLonToVec3(cs.lat, cs.lon, cs.distance);
        camera.position.set(cx, cy, cz);
        camera.lookAt(0, 0, 0);
        pilotCamSmoothPos.current.copy(camera.position);
      }

      const rippleFactor = Math.max(0.14, Math.min(1.0, camAltNorm * 0.55));
      for (const rip of ripplesRef.current) {
        const cyc = (tSec * 0.55 + rip.phase) % 1;
        const sc = rip.baseScale * rippleFactor * (0.4 + cyc * 1.9);
        rip.mesh.scale.set(sc, sc, 1);
        (rip.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - cyc) * (mode !== 'free' ? 0.35 : 0.8);
      }

      const p = sensorParamsRef.current;
      postUniforms.uTime.value = tSec;
      postUniforms.uMode.value = sensorModeToInt(sensorStyleRef.current);
      postUniforms.uSensitivity.value = p.sensitivity;
      postUniforms.uBloom.value = p.bloom;
      postUniforms.uThermalMode.value = p.mode;
      postUniforms.uPalette.value = p.palette;
      postUniforms.uPixelation.value = p.pixelation;
      postUniforms.uGain.value = p.gain;
      postUniforms.uScanlineStr.value = p.scanlineStr;
      postUniforms.uContrastAmt.value = p.contrastAmt;
      postUniforms.uGrainAmt.value = p.grainAmt;
      postUniforms.uVignetteAmt.value = p.vignetteAmt;
      postUniforms.uDistortion.value = p.distortion;
      postUniforms.uInstability.value = p.instability;
      postUniforms.uSaturation.value = p.saturation;
      postUniforms.uEdgeThick.value = p.edgeThick;

      renderer.setRenderTarget(renderTarget);
      renderer.render(scene, camera);
      renderer.setRenderTarget(null);
      renderer.render(postScene, postCamera);

      // 2D Cyber Sonar + Lens-Warped Detection Brackets with collision decluttering (using cached octx)
      const ov = overlayCanvasRef.current;
      if (ov && octx) {
        const odpr = ov.width / Math.max(1, viewW);
        octx.setTransform(odpr, 0, 0, odpr, 0, 0);
        octx.clearRect(0, 0, viewW, viewH);

        if (sonarEnabledRef.current) {
          const cx = viewW * 0.5;
          const cy = viewH * 0.5;
          const maxR = Math.min(viewW, viewH) * 0.44;
          const sweepAngle = (tSec * 1.15) % (Math.PI * 2);
          octx.strokeStyle = 'rgba(0, 212, 255, 0.22)';
          octx.lineWidth = 1;
          for (let i = 1; i <= 3; i++) {
            octx.beginPath(); octx.arc(cx, cy, (maxR * i) / 3, 0, Math.PI * 2); octx.stroke();
          }
          const pulseFrac = (tSec * 0.45) % 1;
          octx.strokeStyle = `rgba(0, 212, 255, ${(1 - pulseFrac) * 0.65})`;
          octx.lineWidth = 1.6;
          octx.beginPath(); octx.arc(cx, cy, pulseFrac * maxR, 0, Math.PI * 2); octx.stroke();

          octx.save();
          octx.translate(cx, cy); octx.rotate(sweepAngle);
          const grad = octx.createLinearGradient(0, 0, maxR, 0);
          grad.addColorStop(0, 'rgba(0, 212, 255, 0.02)');
          grad.addColorStop(1, 'rgba(0, 212, 255, 0.24)');
          octx.fillStyle = grad;
          octx.beginPath(); octx.moveTo(0, 0); octx.arc(0, 0, maxR, -0.34, 0); octx.closePath(); octx.fill();
          octx.strokeStyle = 'rgba(122, 240, 255, 0.78)';
          octx.lineWidth = 1.5;
          octx.beginPath(); octx.moveTo(0, 0); octx.lineTo(maxR, 0); octx.stroke();
          octx.restore();
        }

        if (detectionEnabledRef.current) {
          const style = sensorStyleRef.current;
          const coeffs = lensCoefficients(style, { intensity: 1, distortion: p.distortion });
          const hasLensWarp = style === 'surveillance' || style === 'retro';
          const bracketAlpha = mode !== 'free' ? COCKPIT_BRACKET_OPACITY : 0.88;
          octx.font = '600 9px ui-monospace, SFMono-Regular, monospace';
          octx.textBaseline = 'top';
          let drawnLabels = 0;
          const placed: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];

          const drawBracketAt = (worldPos: THREE.Vector3, label: string, colorCss: string, size: number, isLocked: boolean) => {
            tmpNormal.copy(worldPos).normalize();
            tmpToCam.copy(camera.position).sub(worldPos);
            if (tmpToCam.length() < 0.08 && !isLocked) return;
            tmpToCam.normalize();
            if (tmpNormal.dot(tmpToCam) < 0.08 && !isLocked) return;
            tmpVec.copy(worldPos).project(camera);
            if (tmpVec.z < -1 || tmpVec.z > 1) return;
            let sx = (tmpVec.x * 0.5 + 0.5) * viewW;
            let sy = (-tmpVec.y * 0.5 + 0.5) * viewH;
            if (hasLensWarp) {
              const warped = warpScenePixel({ x: sx, y: sy }, viewW, viewH, coeffs.k1, coeffs.k2);
              sx = warped.x; sy = warped.y;
            }
            if (sx < 8 || sx > viewW - 8 || sy < 8 || sy > viewH - 8) return;
            if (scopeEnabledRef.current && !insideAperture(sx, sy, viewW, viewH)) return;
            const half = size * 0.5;
            const leg = Math.max(3.5, size * 0.28);
            octx.globalAlpha = isLocked ? 0.98 : bracketAlpha;
            octx.strokeStyle = isLocked ? '#fde047' : colorCss;
            octx.lineWidth = isLocked ? 1.8 : 1.1;
            octx.beginPath();
            octx.moveTo(sx - half, sy - half + leg); octx.lineTo(sx - half, sy - half); octx.lineTo(sx - half + leg, sy - half);
            octx.moveTo(sx + half - leg, sy - half); octx.lineTo(sx + half, sy - half); octx.lineTo(sx + half, sy - half + leg);
            octx.moveTo(sx + half, sy + half - leg); octx.lineTo(sx + half, sy + half); octx.lineTo(sx + half - leg, sy + half);
            octx.moveTo(sx - half + leg, sy + half); octx.lineTo(sx - half, sy + half); octx.lineTo(sx - half, sy + half - leg);
            octx.stroke();

            if (isLocked || drawnLabels < 18) {
              const lx = sx + half + 4;
              const ly = sy - half - 1;
              const lw = Math.max(36, label.length * 5.8 + 4);
              const lh = 12;
              const hit = !isLocked && placed.some((b) => lx < b.x2 && lx + lw > b.x1 && ly < b.y2 && ly + lh > b.y1);
              if (!hit) {
                placed.push({ x1: lx, y1: ly, x2: lx + lw, y2: ly + lh });
                drawnLabels += 1;
                octx.fillStyle = isLocked ? '#fde047' : colorCss;
                octx.fillText(label, lx, ly);
              }
            }
          };

          for (const rt of liveTracksRef.current) {
            const isLocked = Boolean(trackedTrackIdRef.current && rt.track.id === trackedTrackIdRef.current);
            if (!isLocked && rt.track.type === 'flight' && !rt.track.military && drawnLabels >= 14) continue;
            drawBracketAt(rt.mesh.position, isLocked ? `LOCK ${rt.track.callsign}` : rt.track.callsign.slice(0, 8), rt.colorHex, isLocked ? 22 : rt.track.military ? 15 : 12, isLocked);
          }
          for (const ann of annotationsRef.current) {
            const [ax, ay, az] = latLonToVec3(ann.lat, ann.lon, GLOBE_RADIUS + 0.02);
            tmpAnnVec.set(ax, ay, az);
            drawBracketAt(tmpAnnVec, `★ ${ann.label.slice(0, 14)}`, '#f472b6', 18, false);
          }
          octx.globalAlpha = 1;
        }
      }

      if (now - lastHudUpdate > 160) {
        lastHudUpdate = now;
        const wrappedLon = ((((cs.lon + 180) % 360) + 360) % 360) - 180;
        const altKm = Math.round(Math.max(0.5, (camera.position.length() - GLOBE_RADIUS) * 6371));
        setCameraHud({
          lat: cs.lat,
          lon: wrappedLon,
          altKm,
          heading: mode !== 'free' && lockedRuntime ? Math.round(((lockedRuntime.track.heading % 360) + 360) % 360) : Math.round((wrappedLon + 360) % 360),
          pitch: mode === 'pilot' ? -6 : cs.distance < 1.5 ? -32 : cs.distance < 2.2 ? -58 : -90,
        });
        if (mode !== 'free' && lockedRuntime) {
          setPilotHudData({
            lat: lockedRuntime.lat,
            lon: lockedRuntime.lng,
            heading: lockedRuntime.track.heading,
            speedKnots: lockedRuntime.track.speedKnots || (lockedRuntime.track.type === 'satellite' ? 14_500 : 460),
            altitudeMeters: lockedRuntime.track.altitudeMeters || (lockedRuntime.track.type === 'satellite' ? 420_000 : 10_500),
          });
        }
      }
    };

    rafId = requestAnimationFrame(animate);
    return () => {
      cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointercancel', onPointerUp);
      renderer.domElement.removeEventListener('wheel', onWheel);
      renderTarget.dispose(); postMat.dispose(); postQuad.geometry.dispose();
      earthGeo.dispose(); earthMat.dispose(); atmoGeo.dispose(); atmoMat.dispose();
      gridGeo.dispose(); gridMat.dispose(); starGeo.dispose(); starMat.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === host) host.removeChild(renderer.domElement);
    };
  }, []);

  // Build batched static open infrastructure layers (712 TeleGeography cables, 699 dams, 900 datacenters, 1,172 airports)
  useEffect(() => {
    const group = infraGroupRef.current;
    if (!group) return;
    while (group.children.length > 0) {
      const child = group.children.pop()!;
      if (child instanceof THREE.LineSegments || child instanceof THREE.Points) {
        child.geometry.dispose();
        if (Array.isArray(child.material)) child.material.forEach((m) => m.dispose());
        else child.material.dispose();
      }
    }

    // 1. All 712 REAL TeleGeography Submarine Cables in one single LineSegments draw call!
    if (layers.cables && infra.cables.length > 0) {
      const positions: number[] = [];
      const colors: number[] = [];
      const tmpColor = new THREE.Color();
      const rCable = GLOBE_RADIUS + 0.0028;
      for (const cable of infra.cables) {
        tmpColor.set(cable.color || '#22d3ee');
        for (const seg of cable.lines) {
          for (let i = 0; i < seg.length - 1; i++) {
            const p1 = seg[i];
            const p2 = seg[i + 1];
            const arc = subdivideGreatCircle(p1[0], p1[1], p2[0], p2[1], 6);
            for (let k = 0; k < arc.length - 1; k++) {
              const a = arc[k];
              const b = arc[k + 1];
              positions.push(...latLonToVec3(a[0], a[1], rCable), ...latLonToVec3(b[0], b[1], rCable));
              colors.push(tmpColor.r, tmpColor.g, tmpColor.b, tmpColor.r, tmpColor.g, tmpColor.b);
            }
          }
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      const mat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.65 });
      group.add(new THREE.LineSegments(geo, mat));
    }

    const addPointLayer = (pts: Array<{ lat: number; lon: number }>, colorHex: number, size: number, radiusOffset: number) => {
      if (pts.length === 0) return;
      const arr = new Float32Array(pts.length * 3);
      for (let i = 0; i < pts.length; i++) {
        const [x, y, z] = latLonToVec3(pts[i].lat, pts[i].lon, GLOBE_RADIUS + radiusOffset);
        arr[i * 3] = x; arr[i * 3 + 1] = y; arr[i * 3 + 2] = z;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      const mat = new THREE.PointsMaterial({ color: colorHex, size, transparent: true, opacity: 0.85, sizeAttenuation: true });
      group.add(new THREE.Points(geo, mat));
    };

    if (layers.dams) addPointLayer(infra.dams, 0x38bdf8, 0.016, 0.005);
    if (layers.datacenters) addPointLayer(infra.datacenters, 0x4ade80, 0.015, 0.0055);
    if (layers.airports) addPointLayer(infra.airports, 0xfbbf24, 0.016, 0.006);
  }, [infra, layers.cables, layers.dams, layers.datacenters, layers.airports]);

  // Rebuild dynamic telemetry layers (flights, ships, sats, trains, quakes, EONET, launches, POIs, pins)
  useEffect(() => {
    const group = dynamicGroupRef.current;
    if (!group) return;
    while (group.children.length > 0) group.remove(group.children.pop()!);
    pickTargetsRef.current = [];
    ripplesRef.current = [];
    liveTracksRef.current = [];

    const dotGeo = new THREE.SphereGeometry(0.011, 8, 8);
    const satGeo = new THREE.OctahedronGeometry(0.015, 0);
    const poiGeo = new THREE.SphereGeometry(0.012, 10, 10);
    const ringGeo = new THREE.RingGeometry(0.018, 0.025, 24);
    const pinGeo = new THREE.ConeGeometry(0.016, 0.045, 6);

    if (layers.pois) {
      const poiMat = new THREE.MeshBasicMaterial({ color: 0x00d4ff });
      for (const key of GOD_EYE_CITY_KEYS) {
        const city = CITY_POIS[key];
        for (const poi of city.pois) {
          const m = new THREE.Mesh(poiGeo, poiMat);
          const [x, y, z] = latLonToVec3(poi.lat, poi.lon, GLOBE_RADIUS + 0.008);
          m.position.set(x, y, z);
          group.add(m);
          pickTargetsRef.current.push({ mesh: m, entity: { kind: 'poi', cityName: city.name, data: poi } });
        }
      }
    }

    if (feeds) {
      for (const tr of feeds.tracks) {
        if (tr.type === 'flight' && tr.military && !layers.military) continue;
        if (tr.type === 'flight' && !tr.military && !layers.flights) continue;
        if (tr.type === 'vessel' && !layers.vessels) continue;
        if (tr.type === 'satellite' && !layers.satellites) continue;
        if (tr.type === 'train' && !layers.trains) continue;
        const altOffset = trackAltitudeOffset(tr);
        const { hex, css } = trackColor(tr);
        const mesh = new THREE.Mesh(tr.type === 'satellite' ? satGeo : dotGeo, new THREE.MeshBasicMaterial({ color: hex }));
        const [x, y, z] = latLonToVec3(tr.lat, tr.lng, GLOBE_RADIUS + altOffset);
        mesh.position.set(x, y, z);
        if (tr.type === 'flight' && tr.military) mesh.scale.setScalar(1.28);
        group.add(mesh);
        liveTracksRef.current.push({ track: tr, lat: tr.lat, lng: tr.lng, altOffset, mesh, colorHex: css });
        pickTargetsRef.current.push({ mesh, entity: { kind: 'track', data: tr } });

        if (layers.orbits && tr.path.length > 1) {
          const pts = tr.path.map((p) => new THREE.Vector3(...latLonToVec3(p.lat, p.lng, GLOBE_RADIUS + altOffset)));
          group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: hex, transparent: true, opacity: tr.type === 'satellite' ? 0.52 : 0.32 })));
        }
      }

      if (layers.earthquakes) {
        for (let i = 0; i < feeds.earthquakes.length; i++) {
          const q = feeds.earthquakes[i];
          const [x, y, z] = latLonToVec3(q.lat, q.lng, GLOBE_RADIUS + 0.008);
          const color = q.mag >= 5 ? 0xef4444 : q.mag >= 4 ? 0xf97316 : 0xfbbf24;
          const core = new THREE.Mesh(dotGeo, new THREE.MeshBasicMaterial({ color }));
          core.position.set(x, y, z); core.scale.setScalar(0.8 + Math.max(0, q.mag - 2.5) * 0.35);
          group.add(core);
          pickTargetsRef.current.push({ mesh: core, entity: { kind: 'quake', data: q } });
          const rip = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.7, side: THREE.DoubleSide, depthWrite: false }));
          rip.position.set(x, y, z); rip.lookAt(x * 2, y * 2, z * 2);
          group.add(rip);
          ripplesRef.current.push({ mesh: rip, baseScale: 1.0 + Math.max(0, q.mag - 2.5) * 0.8, phase: (i * 0.17) % 1 });
        }
      }
    }

    if (layers.events) {
      for (let i = 0; i < events.length; i++) {
        const ev = events[i];
        const cat = ev.category.toLowerCase();
        const color = cat.includes('volcan') ? 0xf43f5e : cat.includes('storm') ? 0x60a5fa : cat.includes('ice') ? 0x67e8f9 : 0xf97316;
        const [x, y, z] = latLonToVec3(ev.lat, ev.lng, GLOBE_RADIUS + 0.011);
        const core = new THREE.Mesh(satGeo, new THREE.MeshBasicMaterial({ color }));
        core.position.set(x, y, z); core.scale.setScalar(0.95);
        group.add(core);
        pickTargetsRef.current.push({ mesh: core, entity: { kind: 'event', data: ev } });
        const rip = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.72, side: THREE.DoubleSide, depthWrite: false }));
        rip.position.set(x, y, z); rip.lookAt(x * 2, y * 2, z * 2);
        group.add(rip);
        ripplesRef.current.push({ mesh: rip, baseScale: 1.15, phase: (i * 0.23) % 1 });
      }
    }

    if (layers.launches) {
      for (let i = 0; i < launches.length; i++) {
        const l = launches[i];
        const [x, y, z] = latLonToVec3(l.lat, l.lng, GLOBE_RADIUS + 0.016);
        const pin = new THREE.Mesh(pinGeo, new THREE.MeshBasicMaterial({ color: 0xfb923c }));
        pin.position.set(x, y, z); pin.lookAt(0, 0, 0); pin.rotateX(Math.PI * 0.5);
        group.add(pin);
        pickTargetsRef.current.push({ mesh: pin, entity: { kind: 'launch', data: l } });
      }
    }

    for (const ann of annotations) {
      const [x, y, z] = latLonToVec3(ann.lat, ann.lon, GLOBE_RADIUS + 0.025);
      const pin = new THREE.Mesh(pinGeo, new THREE.MeshBasicMaterial({ color: 0xf472b6 }));
      pin.position.set(x, y, z); pin.lookAt(0, 0, 0); pin.rotateX(Math.PI * 0.5);
      group.add(pin);
      pickTargetsRef.current.push({ mesh: pin, entity: { kind: 'annotation', data: ann } });
    }
    pickMeshesRef.current = pickTargetsRef.current.map((p) => p.mesh);
  }, [feeds, events, launches, annotations, layers]);

  const activePreset = useMemo(
    () => GOD_EYE_SENSOR_PRESETS.find((p) => p.id === sensorStyle) ?? GOD_EYE_SENSOR_PRESETS[0],
    [sensorStyle]
  );
  const activeCity = CITY_POIS[activeCityKey] ?? CITY_POIS.nyc;
  const lockedTrackObj = useMemo(
    () => feeds?.tracks.find((t) => t.id === trackedTrackId) ?? null,
    [feeds, trackedTrackId]
  );
  const totalLiveCount = useMemo(
    () =>
      (feeds?.counts.flights ?? 0) +
      (feeds?.counts.vessels ?? 0) +
      (feeds?.counts.satellites ?? 0) +
      (feeds?.counts.trains ?? 0) +
      (feeds?.counts.earthquakes ?? 0) +
      events.length +
      launches.length,
    [feeds, events.length, launches.length]
  );
  const nearestAirport = useMemo(() => {
    if (infra.airports.length === 0) return null;
    let best = infra.airports[0];
    let bestKm = Infinity;
    for (const ap of infra.airports) {
      const d = haversineKm(cameraHud.lat, cameraHud.lon, ap.lat, ap.lon);
      if (d < bestKm) { bestKm = d; best = ap; }
    }
    return { airport: best, distKm: bestKm };
  }, [infra.airports, cameraHud.lat, cameraHud.lon]);

  const sectorFusion = useMemo(() => {
    const radiusKm = computeSectorRadiusKm(cameraHud.altKm);
    return countEntitiesInSector(cameraHud.lat, cameraHud.lon, radiusKm, {
      tracks: feeds?.tracks ?? [],
      quakes: feeds?.earthquakes ?? [],
      fires: events,
      airports: infra.airports,
      datacenters: infra.datacenters,
    });
  }, [cameraHud.altKm, cameraHud.lat, cameraHud.lon, feeds, events, infra.airports, infra.datacenters]);

  const layerItems = useMemo(
    () =>
      [
        { key: 'flights', label: 'Civil Flights', count: feeds ? feeds.counts.flights - feeds.counts.militaryFlights : 0, icon: Plane, color: 'text-sky-400' },
        { key: 'military', label: 'Military Air', count: feeds?.counts.militaryFlights ?? 0, icon: Plane, color: 'text-orange-400' },
        { key: 'vessels', label: 'AIS Vessels', count: feeds?.counts.vessels ?? 0, icon: Ship, color: 'text-teal-300' },
        { key: 'satellites', label: 'Satellites', count: feeds?.counts.satellites ?? 0, icon: Satellite, color: 'text-purple-400' },
        { key: 'trains', label: 'Live GPS Rail', count: feeds?.counts.trains ?? 0, icon: TrainFront, color: 'text-yellow-300' },
        { key: 'earthquakes', label: 'USGS Quakes', count: feeds?.counts.earthquakes ?? 0, icon: Activity, color: 'text-rose-400' },
        { key: 'events', label: 'NASA EONET', count: events.length, icon: Flame, color: 'text-orange-400' },
        { key: 'launches', label: 'Rocket Launches', count: launches.length, icon: Rocket, color: 'text-amber-300' },
        { key: 'cables', label: 'TeleGeo Cables', count: infra.cables.length, icon: Cable, color: 'text-cyan-300' },
        { key: 'dams', label: 'Global Dams', count: infra.dams.length, icon: Droplets, color: 'text-sky-300' },
        { key: 'datacenters', label: 'Datacenters', count: infra.datacenters.length, icon: Server, color: 'text-emerald-300' },
        { key: 'airports', label: 'OurAirports', count: infra.airports.length, icon: PlaneTakeoff, color: 'text-amber-200' },
        { key: 'orbits', label: 'Track Arcs', count: null, icon: Compass, color: 'text-cyan-300' },
        { key: 'grid', label: 'Lat/Lon Grid', count: null, icon: Globe2, color: 'text-cyan-300' },
        { key: 'pois', label: 'City Landmarks', count: 45, icon: MapPin, color: 'text-cyan-300' },
      ] as const,
    [feeds, events.length, launches.length, infra]
  );

  const filteredLayerItems = useMemo(
    () =>
      layerQuery.trim()
        ? layerItems.filter((item) => item.label.toLowerCase().includes(layerQuery.toLowerCase()))
        : layerItems,
    [layerItems, layerQuery]
  );

  return (
    <div
      ref={containerRef}
      className={
        fullscreen
          ? 'fixed inset-0 z-50 flex flex-col bg-[#03060C] text-slate-100 overflow-hidden select-none'
          : 'relative flex flex-col w-full h-full min-h-[420px] bg-[#03060C] text-slate-100 overflow-hidden select-none rounded-none sm:rounded-xl border-0 sm:border border-[#1E293B]'
      }
    >
      <audio ref={audioRef} crossOrigin="anonymous" preload="none" />

      {/* Full-bleed WebGL2 globe host */}
      <div ref={canvasHostRef} className="absolute inset-0 w-full h-full cursor-grab active:cursor-grabbing" />

      {/* Screen-space Cyber Sonar + Lens-Warped Detection Brackets */}
      <canvas ref={overlayCanvasRef} aria-hidden="true" className="pointer-events-none absolute inset-0 w-full h-full z-10" />

      {/* Extracted scopeMask.js circular aperture overlay */}
      <canvas ref={scopeCanvasRef} aria-hidden="true" className="pointer-events-none absolute inset-0 w-full h-full z-10" />

      {/* Authentic Original Keyhole Intel HUD (4 themes: dual-reg, vault, dual-bezel, classic) */}
      <IntelHudOverlay
        hudStyle={hudStyle}
        hudVariant={hudVariant}
        sensorLabel={activePreset.shortLabel}
        lat={cameraHud.lat}
        lon={cameraHud.lon}
        altKm={cameraHud.altKm}
        pitchDeg={cameraHud.pitch}
        headingDeg={cameraHud.heading}
        clockUtc={clockText.utc}
        totalLiveCount={totalLiveCount}
        placeLabel={placeLabel}
        lockedCallsign={lockedTrackObj?.callsign ?? null}
        hiddenForPilot={cameraMode !== 'free'}
      />

      {/* Minimal center reticle */}
      {cameraMode === 'free' && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
          <div className="relative w-10 h-10 opacity-45">
            <span className="absolute left-1/2 top-0 -translate-x-1/2 w-px h-2.5 bg-cyan-300" />
            <span className="absolute left-1/2 bottom-0 -translate-x-1/2 w-px h-2.5 bg-cyan-300" />
            <span className="absolute top-1/2 left-0 -translate-y-1/2 h-px w-2.5 bg-cyan-300" />
            <span className="absolute top-1/2 right-0 -translate-y-1/2 h-px w-2.5 bg-cyan-300" />
          </div>
        </div>
      )}

      {/* First-Person Pilot / Chase / Overhead HUD */}
      <PilotHudOverlay
        mode={cameraMode}
        track={lockedTrackObj}
        liveLat={pilotHudData.lat}
        liveLon={pilotHudData.lon}
        headingDeg={pilotHudData.heading}
        speedKnots={pilotHudData.speedKnots}
        altitudeMeters={pilotHudData.altitudeMeters}
        onChangeMode={(m) => setCameraMode(m)}
      />

      {/* Top HUD Command Dock — single-row scrollable so buttons never wrap over the globe or clip off frame */}
      <div className="relative z-20 flex items-center justify-between gap-1 px-1.5 py-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden bg-gradient-to-b from-[#0a0a0f]/94 via-[#0a0a0f]/75 to-transparent shrink-0">
        <div className="flex items-center gap-1 shrink-0">
          <div className="flex items-center gap-1 px-1.5 py-1 rounded-md bg-[#0a0a0f]/90 border border-cyan-500/35" title="God's Eye">
            <Eye className="h-3.5 w-3.5 text-cyan-300 shrink-0" />
            <span className="hidden xl:inline font-mono text-[9.5px] font-bold tracking-[0.1em] text-cyan-200 uppercase">
              God&apos;s Eye
            </span>
          </div>

          <div className="flex items-center rounded-md bg-[#0a0a0f]/85 border border-slate-700/70 p-0.5 text-[8.5px] font-mono">
            {(['satellite', 'dark', 'topo'] as BasemapLayer[]).map((layerKey) => (
              <button
                key={layerKey}
                type="button"
                onClick={() => setBasemap(layerKey)}
                className={`px-1 py-0.5 rounded uppercase transition-colors ${
                  basemap === layerKey
                    ? 'bg-cyan-500/25 text-cyan-200 border border-cyan-400/40'
                    : 'text-slate-400 hover:text-white border border-transparent'
                }`}
              >
                {layerKey === 'satellite' ? 'SAT' : layerKey === 'dark' ? 'DRK' : 'TOPO'}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowSearch((v) => !v)}
            title="Keyless place, airport, coordinate & geo: URI search"
            className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[9px] font-mono uppercase border ${
              showSearch ? 'bg-cyan-500/25 border-cyan-400/60 text-cyan-100' : 'bg-[#0a0a0f]/85 border-slate-700/70 text-slate-300 hover:text-white'
            }`}
          >
            <Search className="h-3 w-3 shrink-0" />
            Search
          </button>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (cameraMode === 'pilot') setCameraMode('free');
              else if (trackedTrackId) setCameraMode('pilot');
              else lockTrackByDomain('flight', 'pilot');
            }}
            title="Pilot cockpit view (C)"
            className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[9px] font-mono uppercase border ${
              cameraMode !== 'free' ? 'bg-emerald-500/25 border-emerald-400/60 text-emerald-100' : 'bg-[#0a0a0f]/85 border-slate-700/70 text-slate-300 hover:text-white'
            }`}
          >
            <Navigation className="h-3 w-3 shrink-0" />
            Pilot
          </button>

          <button
            type="button"
            onClick={() => lockTrackByDomain('military')}
            title="Lock nearest military aircraft (T)"
            className="inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[9px] font-mono uppercase border bg-[#0a0a0f]/85 border-slate-700/70 text-slate-300 hover:text-orange-200"
          >
            <Plane className="h-3 w-3 text-orange-400 shrink-0" />
            Track
          </button>

          <button
            type="button"
            onClick={() => setDetectionEnabled((v) => !v)}
            title="Toggle warped detection brackets (D)"
            className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[9px] font-mono uppercase border ${
              detectionEnabled ? 'bg-cyan-500/25 border-cyan-400/60 text-cyan-100' : 'bg-[#0a0a0f]/85 border-slate-700/70 text-slate-300 hover:text-white'
            }`}
          >
            <Scan className="h-3 w-3 shrink-0" />
            Det
          </button>

          <button
            type="button"
            onClick={() => setSonarEnabled((v) => !v)}
            title="Toggle Cyber Sonar sweep (P)"
            className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[9px] font-mono uppercase border ${
              sonarEnabled ? 'bg-cyan-500/25 border-cyan-400/60 text-cyan-100' : 'bg-[#0a0a0f]/85 border-slate-700/70 text-slate-300 hover:text-white'
            }`}
          >
            <Radar className={`h-3 w-3 shrink-0 ${sonarEnabled ? 'animate-pulse' : ''}`} />
            Sonar
          </button>

          <button
            type="button"
            onClick={() => {
              setShowRadio((v) => {
                const n = !v;
                if (n) {
                  setShowDirector(false);
                  setShowCities(false);
                  void ensureRadioLoaded();
                }
                return n;
              });
            }}
            title="Global Public Radio (A)"
            className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[9px] font-mono uppercase border ${
              showRadio || radioPlaying ? 'bg-cyan-500/25 border-cyan-400/60 text-cyan-100' : 'bg-[#0a0a0f]/85 border-slate-700/70 text-slate-300 hover:text-white'
            }`}
          >
            <Radio className={`h-3 w-3 shrink-0 ${radioPlaying ? 'text-emerald-400 animate-pulse' : ''}`} />
            Radio
          </button>

          <button
            type="button"
            onClick={() => { setShowDirector((v) => !v); setShowCities(false); setShowRadio(false); }}
            title="Scene Director camera tour"
            className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[9px] font-mono uppercase border ${
              showDirector || playingTour ? 'bg-amber-500/20 border-amber-400/60 text-amber-100' : 'bg-[#0a0a0f]/85 border-slate-700/70 text-slate-300 hover:text-white'
            }`}
          >
            <Camera className="h-3 w-3 shrink-0" />
            Scenes
          </button>

          <button
            type="button"
            onClick={() => { setShowContext((v) => !v); setShowInspector(false); }}
            title="Context Inspect (MGRS, Weather, AQI, Launches)"
            className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[9px] font-mono uppercase border ${
              showContext ? 'bg-cyan-500/25 border-cyan-400/60 text-cyan-100' : 'bg-[#0a0a0f]/85 border-slate-700/70 text-slate-300 hover:text-white'
            }`}
          >
            <Database className="h-3 w-3 shrink-0" />
            Inspect
          </button>

          <button
            type="button"
            onClick={() => setOrbitActive((v) => !v)}
            title="Toggle smooth orbit (O)"
            className={`p-1 rounded-md border ${
              orbitActive ? 'bg-cyan-500/25 border-cyan-400/60 text-cyan-100' : 'bg-[#0a0a0f]/85 border-slate-700/70 text-slate-300 hover:text-white'
            }`}
          >
            <Orbit className={`h-3 w-3 ${orbitActive ? 'animate-spin' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => setScopeEnabled((v) => !v)}
            title="Keyhole scope mask (S)"
            className={`p-1 rounded-md border ${
              scopeEnabled ? 'bg-cyan-500/25 border-cyan-400/60 text-cyan-100' : 'bg-[#0a0a0f]/85 border-slate-700/70 text-slate-300 hover:text-white'
            }`}
          >
            <Crosshair className="h-3 w-3" />
          </button>

          <button
            type="button"
            onClick={() => { setOrbitActive(false); setPlayingTour(false); setCameraMode('free'); setTrackedTrackId(null); flyTo(20.5, 24.0, 3.1, 'GLOBAL OVERWATCH'); setSelectedEntity(null); }}
            title="Reset globe (R)"
            className="p-1 rounded-md bg-[#0a0a0f]/85 border border-slate-700/70 text-slate-300 hover:text-white"
          >
            <Globe2 className="h-3 w-3" />
          </button>

          <button
            type="button"
            onClick={() => void loadFeeds(false)}
            disabled={loadingFeeds}
            title="Sync live feeds"
            className="p-1 rounded-md bg-[#0a0a0f]/85 border border-slate-700/70 text-slate-300 hover:text-white disabled:opacity-50"
          >
            <RefreshCw className={`h-3 w-3 ${loadingFeeds ? 'animate-spin' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => { setShowCities((v) => !v); setShowDirector(false); setShowRadio(false); }}
            title="City & Landmark Presets (45 POIs)"
            className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[9px] font-mono uppercase border ${
              showCities ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-100' : 'bg-[#0a0a0f]/85 border-slate-700/70 text-slate-300 hover:text-white'
            }`}
          >
            <MapPin className="h-3 w-3 shrink-0" />
            Cities
          </button>

          <button
            type="button"
            onClick={() => { setShowInspector((v) => !v); setShowContext(false); }}
            title="Optics, HUD Styles & Data Layers"
            className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[9px] font-mono uppercase border ${
              showInspector ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-100' : 'bg-[#0a0a0f]/85 border-slate-700/70 text-slate-300 hover:text-white'
            }`}
          >
            <SlidersHorizontal className="h-3 w-3 shrink-0" />
            Layers
          </button>

          <button
            type="button"
            onClick={() => setFullscreen((v) => !v)}
            title={fullscreen ? 'Exit full-screen console (F/Esc)' : 'Expand full-screen God\'s Eye console (F)'}
            className={`p-1 rounded-md border ${
              fullscreen ? 'bg-cyan-500/25 border-cyan-400 text-cyan-100' : 'bg-[#0a0a0f]/85 border-slate-700/70 text-slate-300 hover:text-white'
            }`}
          >
            {fullscreen ? <Minimize2 className="h-3 w-3" /> : <Maximize2 className="h-3 w-3" />}
          </button>

          <button
            type="button"
            onClick={() => setShowAttribution((v) => !v)}
            aria-label="Source attribution and license"
            className="p-1 rounded-md bg-[#0a0a0f]/85 border border-slate-700/70 text-slate-300 hover:text-cyan-200"
          >
            <Info className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* Keyless Search Omnibar dropdown */}
      {showSearch && (
        <div className="absolute left-1/2 -translate-x-1/2 top-14 z-30 w-[340px] max-w-[calc(100%-1.5rem)] rounded-lg bg-[#0a0a0f]/96 border border-cyan-500/50 backdrop-blur-md shadow-2xl overflow-hidden">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runSearch(searchQuery);
            }}
            className="flex items-center gap-1.5 px-2.5 py-2 border-b border-slate-800"
          >
            <Search className="h-3.5 w-3.5 text-cyan-300 shrink-0" />
            <input
              type="text"
              autoFocus
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="City, IATA (JFK), 35.67, 139.65"
              className="flex-1 bg-transparent font-mono text-[11px] text-white placeholder:text-slate-500 focus:outline-none"
            />
            <button type="button" onClick={() => setShowSearch(false)} aria-label="Close search" className="text-slate-400 hover:text-white">
              <X className="h-3.5 w-3.5" />
            </button>
          </form>
          <div className="max-h-60 overflow-y-auto p-1.5 space-y-1">
            {searching && searchResults.length === 0 && (
              <p className="font-mono text-[10px] text-slate-400 px-2 py-1">Searching Photon / Nominatim...</p>
            )}
            {searchResults.map((r, i) => (
              <button
                key={`${r.name}-${i}`}
                type="button"
                onClick={() => {
                  flyTo(r.lat, r.lon, 1.48, r.name);
                  setShowSearch(false);
                }}
                className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded bg-slate-900/60 hover:bg-cyan-950/60 border border-slate-800 text-left"
              >
                <div className="min-w-0">
                  <p className="text-[11px] text-white font-medium truncate">{r.name}</p>
                  <p className="font-mono text-[9px] text-slate-400 truncate">{r.subtitle}</p>
                </div>
                <span className="font-mono text-[8.5px] text-cyan-300 shrink-0">{r.source}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Scene Director Drawer */}
      {showDirector && (
        <SceneDirectorDrawer
          shots={shots}
          playing={playingTour}
          activeShotId={activeShotId}
          onCaptureShot={() => {
            const shot: SceneShot = {
              id: `shot-${Date.now()}`,
              label: `${placeLabel.slice(0, 18)}`,
              lat: camStateRef.current.lat,
              lon: camStateRef.current.lon,
              distance: camStateRef.current.distance,
              sensorStyle,
              hudStyle,
              holdSec: 3.5,
            };
            setShots((prev) => [...prev, shot]);
            onNotify?.(`Captured shot "${shot.label}".`);
          }}
          onJumpShot={(shot) => {
            setPlayingTour(false);
            setActiveShotId(shot.id);
            setSensorStyle(shot.sensorStyle);
            setHudStyle(shot.hudStyle);
            flyTo(shot.lat, shot.lon, shot.distance, shot.label);
          }}
          onDeleteShot={(id) => setShots((prev) => prev.filter((s) => s.id !== id))}
          onTogglePlay={() => setPlayingTour((v) => !v)}
          onCopyShareLink={copyShareLink}
          onExportJson={exportScenesJson}
          onClose={() => setShowDirector(false)}
        />
      )}

      {/* City & Landmark Presets Drawer */}
      {showCities && (
        <aside className="absolute left-2.5 sm:left-3 top-12 sm:top-14 z-20 w-[min(14.5rem,calc(100%-1.25rem))] max-h-[calc(100%-9.25rem)] flex flex-col rounded-lg bg-[#0a0a0f]/92 border border-slate-700/70 backdrop-blur-md overflow-hidden">
          <div className="flex items-center justify-between px-2.5 py-2 border-b border-slate-800">
            <span className="font-mono text-[10px] uppercase tracking-widest text-cyan-300 font-semibold">
              City Presets ({GOD_EYE_CITY_KEYS.length})
            </span>
            <button type="button" onClick={() => setShowCities(false)} className="text-slate-400 hover:text-white">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="p-2 flex flex-wrap gap-1 border-b border-slate-800/80">
            {GOD_EYE_CITY_KEYS.map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setActiveCityKey(key);
                  const firstPoi = CITY_POIS[key].pois[0];
                  if (firstPoi) flyToPoi(CITY_POIS[key].name, firstPoi);
                }}
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono ${
                  activeCityKey === key ? 'bg-cyan-500/25 text-cyan-100 border border-cyan-400/50' : 'bg-slate-900/70 text-slate-400 border border-slate-800 hover:text-white'
                }`}
              >
                {CITY_POIS[key].name}
              </button>
            ))}
          </div>
          <div className="overflow-y-auto p-1.5 space-y-1">
            {activeCity.pois.map((poi) => (
              <button
                key={poi.name}
                type="button"
                onClick={() => flyToPoi(activeCity.name, poi)}
                className="w-full flex items-center justify-between gap-1.5 px-2 py-1.5 rounded bg-slate-900/50 hover:bg-cyan-950/50 border border-slate-800 hover:border-cyan-500/40 text-left"
              >
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-slate-100 truncate">{poi.name}</p>
                  <p className="font-mono text-[9px] text-slate-400">{poi.lat.toFixed(3)}°, {poi.lon.toFixed(3)}° · {poi.buildingHeight}m</p>
                </div>
                <ChevronRight className="h-3 w-3 text-cyan-400/70 shrink-0" />
              </button>
            ))}
          </div>
        </aside>
      )}

      {/* Live Public Radio Browser Drawer */}
      {showRadio && (
        <RadioDrawer
          stations={radioStations}
          loading={loadingRadio}
          activeStation={activeStation}
          isPlaying={radioPlaying}
          errorMsg={radioError}
          onPlay={playRadioStation}
          onTogglePause={toggleRadioPause}
          onNext={() => void nextRadioStation()}
          onStop={stopRadio}
          onClose={() => setShowRadio(false)}
          onFocusStation={(st) => { if (st.lat !== null && st.lng !== null) flyTo(st.lat, st.lng, 1.55, st.name); }}
        />
      )}

      {/* Context Inspect Drawer (Weather, AQI, MGRS, Nearest Airport, Rocket Launches) */}
      {showContext && (
        <ContextInspectDrawer
          lat={cameraHud.lat}
          lon={cameraHud.lon}
          weather={weather}
          loadingWeather={loadingWeather}
          nearestAirport={nearestAirport}
          launches={launches}
          infraCounts={{
            cables: infra.cables.length,
            dams: infra.dams.length,
            datacenters: infra.datacenters.length,
            airports: infra.airports.length,
          }}
          sectorFusion={sectorFusion}
          onBriefSector={() => {
            const prompt = `Brief this ${sectorFusion.radiusKm}km sector at ${cameraHud.lat.toFixed(2)}, ${cameraHud.lon.toFixed(2)}: ${sectorFusion.military} military aircraft, ${sectorFusion.flights} civil flights, ${sectorFusion.vessels} ships, ${sectorFusion.satellites} sats, ${sectorFusion.quakes} earthquakes, ${sectorFusion.fires} active fires, ${sectorFusion.airports} major airports, ${sectorFusion.datacenters} datacenters.`;
            setAiInput(prompt);
            setShowContext(false);
            void submitAiCommand(prompt);
          }}
          onFlyTo={(lat, lon, dist) => flyTo(lat, lon, dist ?? 1.48)}
          onRefreshWeather={() => void sampleCameraWeather()}
          onCopyMgrs={(mgrs) => {
            navigator.clipboard?.writeText(mgrs).catch(() => {});
            onNotify?.(`Copied MGRS ${mgrs}`);
          }}
          onClose={() => setShowContext(false)}
        />
      )}

      {/* Right collapsible Optics, Keyhole HUD Style Switcher & Searchable Data Layers Drawer */}
      {showInspector && (
        <aside className="absolute right-2.5 sm:right-3 top-12 sm:top-14 z-30 w-[min(16rem,calc(100%-1.25rem))] max-h-[calc(100%-9.25rem)] overflow-y-auto rounded-lg bg-[#0a0a0f]/94 border border-slate-700/70 backdrop-blur-md p-3 space-y-3 shadow-2xl">
          <div className="flex items-center justify-between border-b border-slate-800 pb-1.5">
            <span className="font-mono text-[10px] uppercase tracking-widest text-cyan-300 font-semibold">
              Display &amp; Data Layers
            </span>
            <button type="button" onClick={() => setShowInspector(false)} className="text-slate-400 hover:text-white">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Authentic Keyhole HUD Theme & Density */}
          <div className="space-y-1.5">
            <span className="font-mono text-[9.5px] uppercase tracking-wider text-slate-400">HUD Style (Original)</span>
            <div className="grid grid-cols-2 gap-1">
              {(['dual-reg', 'vault', 'dual-bezel', 'classic'] as GodEyeHudStyle[]).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setHudStyle(st)}
                  className={`py-1 px-1.5 rounded font-mono text-[9.5px] uppercase border ${
                    hudStyle === st ? 'bg-cyan-500/25 border-cyan-400/60 text-white' : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-1">
              {(['tactical', 'minimal', 'clean'] as GodEyeHudVariant[]).map((vr) => (
                <button
                  key={vr}
                  type="button"
                  onClick={() => setHudVariant(vr)}
                  className={`py-0.5 rounded font-mono text-[9px] uppercase border ${
                    hudVariant === vr ? 'bg-amber-500/20 border-amber-400/60 text-amber-100' : 'bg-slate-900 border-slate-800 text-slate-400'
                  }`}
                >
                  {vr}
                </button>
              ))}
            </div>
          </div>

          {/* Active Sensor Uniforms */}
          {activePreset.uniforms.length > 0 && (
            <div className="border-t border-slate-800 pt-2 space-y-2">
              <span className="font-mono text-[9.5px] uppercase tracking-wider text-cyan-300">{activePreset.label}</span>
              {activePreset.uniforms.map((u) => {
                const value = sensorParams[u.key] ?? u.default;
                const isToggle = u.max === 1 && u.step === 1;
                return (
                  <div key={u.key} className="space-y-0.5">
                    <div className="flex items-center justify-between text-[9.5px] font-mono">
                      <span className="text-slate-300">{u.label}</span>
                      <span className="text-cyan-300">
                        {isToggle ? (u.key === 'mode' ? (value >= 0.5 ? 'BHOT' : 'WHOT') : value >= 0.5 ? 'ON' : 'OFF') : value.toFixed(2)}
                      </span>
                    </div>
                    {isToggle ? (
                      <button
                        type="button"
                        onClick={() => setSensorParams((prev) => ({ ...prev, [u.key]: value >= 0.5 ? 0 : 1 }))}
                        className={`w-full py-0.5 rounded text-[9.5px] font-mono border uppercase ${value >= 0.5 ? 'bg-amber-500/20 border-amber-400/50 text-amber-200' : 'bg-slate-900 border-slate-700 text-slate-300'}`}
                      >
                        Toggle {u.label}
                      </button>
                    ) : (
                      <input
                        type="range"
                        min={u.min}
                        max={u.max}
                        step={u.step ?? 0.01}
                        value={value}
                        onChange={(e) => setSensorParams((prev) => ({ ...prev, [u.key]: Number(e.target.value) }))}
                        className="w-full accent-cyan-400 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
                      />
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Searchable Layer Finder */}
          <div className="border-t border-slate-800 pt-2 space-y-1.5">
            <div className="flex items-center justify-between font-mono text-[9.5px] uppercase tracking-wider text-slate-300">
              <span className="inline-flex items-center gap-1"><Layers className="h-3 w-3 text-cyan-300" /> Data Layers ({layerItems.length})</span>
            </div>
            <input
              type="text"
              value={layerQuery}
              onChange={(e) => setLayerQuery(e.target.value)}
              placeholder="Filter layers..."
              className="w-full px-2 py-1 rounded bg-slate-900 border border-slate-700 font-mono text-[10px] text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
            />
            <div className="space-y-1">
              {filteredLayerItems.map(({ key, label, count, icon: Icon, color }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setLayers((prev) => ({ ...prev, [key]: !prev[key] }))}
                  className={`w-full flex items-center justify-between px-2 py-1 rounded text-[10px] font-mono border transition-colors ${
                    layers[key] ? 'bg-slate-800/80 border-cyan-500/40 text-slate-100' : 'bg-slate-950/60 border-slate-800/60 text-slate-500'
                  }`}
                >
                  <span className="flex items-center gap-1.5">
                    <Icon className={`h-3 w-3 ${layers[key] ? color : 'text-slate-600'}`} />
                    {label}
                  </span>
                  {count !== null && <span className="tabular-nums text-[9px]">{count}</span>}
                </button>
              ))}
            </div>
          </div>
        </aside>
      )}

      {/* Selected Entity Target Card */}
      {selectedEntity && (
        <div className="absolute right-3 bottom-24 z-20 w-72 rounded-lg bg-[#0a0a0f]/95 border border-cyan-500/50 backdrop-blur-md p-3 text-[11px] shadow-2xl space-y-2">
          <div className="flex items-start justify-between gap-2 border-b border-slate-800 pb-1.5">
            <div className="min-w-0">
              <p className="font-mono text-[9.5px] uppercase tracking-widest text-cyan-300">
                {selectedEntity.kind === 'track' ? `${selectedEntity.data.type}${selectedEntity.data.military ? ' · military' : ''}`
                  : selectedEntity.kind === 'quake' ? 'USGS Seismic Event'
                  : selectedEntity.kind === 'event' ? `NASA EONET · ${selectedEntity.data.category}`
                  : selectedEntity.kind === 'launch' ? `Launch Library 2 · ${selectedEntity.data.status}`
                  : selectedEntity.kind === 'annotation' ? 'AI Globe Annotation'
                  : `${selectedEntity.cityName} · Landmark`}
              </p>
              <p className="font-semibold text-white truncate">
                {selectedEntity.kind === 'track' ? selectedEntity.data.callsign
                  : selectedEntity.kind === 'quake' ? selectedEntity.data.title
                  : selectedEntity.kind === 'event' ? selectedEntity.data.title
                  : selectedEntity.kind === 'launch' ? selectedEntity.data.name
                  : selectedEntity.kind === 'annotation' ? selectedEntity.data.label
                  : selectedEntity.data.name}
              </p>
            </div>
            <button type="button" onClick={() => setSelectedEntity(null)} className="text-slate-400 hover:text-white">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          {selectedEntity.kind === 'track' && (
            <>
              <div className="font-mono text-[10px] text-slate-300 space-y-0.5">
                <div>POS: {formatLatLonHud(selectedEntity.data.lat, selectedEntity.data.lng)}</div>
                <div>ALT: {Math.round(selectedEntity.data.altitudeMeters)} m · SPD: {Math.round(selectedEntity.data.speedKnots)} kt · HDG: {Math.round(selectedEntity.data.heading)}°</div>
                {selectedEntity.data.organization && <div className="text-slate-400 truncate">{selectedEntity.data.organization}</div>}
                <div className="text-cyan-400/80 text-[9.5px]">{selectedEntity.data.source}</div>
              </div>
              <div className="flex items-center gap-1 pt-0.5">
                {(['pilot', 'chase', 'overhead'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => enterTrackMode(selectedEntity.data, m)}
                    className={`flex-1 py-1 rounded text-[9.5px] font-mono uppercase border ${
                      cameraMode === m && trackedTrackId === selectedEntity.data.id
                        ? 'bg-emerald-500/25 border-emerald-400 text-emerald-100'
                        : 'bg-slate-900 hover:bg-cyan-950 border-slate-700 text-slate-200'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </>
          )}
          {selectedEntity.kind === 'launch' && (
            <div className="font-mono text-[10px] text-slate-300 space-y-0.5">
              <div>{selectedEntity.data.provider} · {selectedEntity.data.rocket}</div>
              <div className="text-slate-400 truncate">{selectedEntity.data.pad}</div>
              <div className="text-amber-300">NET: {selectedEntity.data.net ? selectedEntity.data.net.slice(0, 19).replace('T', ' ') + 'Z' : 'TBD'}</div>
            </div>
          )}
          {selectedEntity.kind === 'quake' && (
            <div className="font-mono text-[10px] text-slate-300 space-y-0.5">
              <div>MAG: M{selectedEntity.data.mag.toFixed(1)} · DEPTH: {selectedEntity.data.depthKm.toFixed(1)} km</div>
              <div>POS: {formatLatLonHud(selectedEntity.data.lat, selectedEntity.data.lng)}</div>
            </div>
          )}
          {selectedEntity.kind === 'event' && (
            <div className="font-mono text-[10px] text-slate-300 space-y-0.5">
              <div>POS: {formatLatLonHud(selectedEntity.data.lat, selectedEntity.data.lng)}</div>
              <div className="text-orange-300/90 text-[9.5px]">NASA EONET Open API v3</div>
            </div>
          )}
          {selectedEntity.kind === 'annotation' && (
            <div className="font-mono text-[10px] text-slate-300 space-y-1">
              <div>POS: {formatLatLonHud(selectedEntity.data.lat, selectedEntity.data.lon)}</div>
              <div className="text-slate-400">{selectedEntity.data.note}</div>
              <button type="button" onClick={() => { setAnnotations((prev) => prev.filter((a) => a.id !== selectedEntity.data.id)); setSelectedEntity(null); }} className="text-[9.5px] text-rose-300 hover:underline">Remove pin</button>
            </div>
          )}
          {selectedEntity.kind === 'poi' && (
            <div className="font-mono text-[10px] text-slate-300 space-y-0.5">
              <div>POS: {formatLatLonHud(selectedEntity.data.lat, selectedEntity.data.lon)}</div>
              <div>RANGE: {selectedEntity.data.alt}m · PITCH: {selectedEntity.data.pitch}° · EST {selectedEntity.data.buildingHeight}m AGL</div>
            </div>
          )}
        </div>
      )}

      {/* Attribution Modal */}
      {showAttribution && (
        <div className="absolute right-3 top-14 z-40 w-80 rounded-lg bg-[#0a0a0f]/96 border border-cyan-500/50 backdrop-blur-md p-3.5 text-[11px] space-y-2 shadow-2xl">
          <div className="flex items-center justify-between border-b border-slate-800 pb-1.5">
            <span className="font-mono text-[10px] uppercase tracking-wider text-cyan-300 font-semibold">
              Original Source &amp; Open Data Credits
            </span>
            <button type="button" onClick={() => setShowAttribution(false)} className="text-slate-400 hover:text-white">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <p className="text-slate-300 leading-relaxed">
            Optical shaders, barrel lens math, circular scope mask, orbit logic, Keyhole HUD themes,
            and 45 city landmarks ported from{' '}
            <a href="https://github.com/bilawalsidhu/gods-eye-view" target="_blank" rel="noopener noreferrer" className="text-cyan-300 underline">
              bilawalsidhu/gods-eye-view
            </a>{' '}
            (MIT License, © 2026 Bilawal Sidhu).
          </p>
          <p className="text-[10px] font-mono text-slate-400 leading-relaxed">
            Open datasets: © TeleGeography Submarine Cable Map (CC BY-NC-SA 3.0 · 712 cables),
            OurAirports (Public Domain · 1,172 airports), OpenStreetMap (699 dams · 900 datacenters).
            Live APIs: ADSB.lol/fi, Digitraffic AIS/Rail, USGS, NASA EONET v3, Launch Library 2,
            Open-Meteo Weather/AQ, Photon/Nominatim, Radio Browser API.
          </p>
        </div>
      )}

      {/* AI "Ask the Planet" Command Bar */}
      <div className="mt-auto relative z-20 flex flex-col items-center gap-1.5 px-3 pb-1.5">
        {aiReply && (
          <div className="max-w-xl w-full flex items-center justify-between gap-2 px-3 py-1 rounded-md bg-[#0a0a0f]/92 border border-cyan-500/40 backdrop-blur-md text-[10px] font-mono">
            <div className="flex items-center gap-2 min-w-0">
              <Sparkles className="h-3 w-3 text-cyan-300 shrink-0" />
              <span className="text-slate-100 truncate">{aiReply.text}</span>
            </div>
            <button type="button" onClick={() => setAiReply(null)} className="text-slate-400 hover:text-white shrink-0">
              <X className="h-3 w-3" />
            </button>
          </div>
        )}

        <form
          onSubmit={(e) => { e.preventDefault(); void submitAiCommand(); }}
          className="max-w-2xl w-full flex items-center gap-1.5 px-2 py-1.5 rounded-lg bg-[#0a0a0f]/92 border border-cyan-500/40 backdrop-blur-md shadow-xl"
        >
          <Sparkles className="h-3.5 w-3.5 text-cyan-300 shrink-0 ml-1" />
          <input
            type="text"
            value={aiInput}
            onChange={(e) => setAiInput(e.target.value)}
            placeholder='Ask the Planet: "FLIR Tokyo", "Pilot jet", "Sonar", "Radio"'
            className="flex-1 min-w-0 bg-transparent text-[11px] font-mono text-white placeholder:text-slate-500 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => setVoiceSpeak((v) => !v)}
            title={voiceSpeak ? 'Mute spoken replies' : 'Speak replies aloud'}
            className={`p-1 rounded border ${voiceSpeak ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-200' : 'border-transparent text-slate-400 hover:text-white'}`}
          >
            {voiceSpeak ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={toggleVoiceMic}
            title="Voice command microphone"
            className={`p-1 rounded border ${listening ? 'bg-rose-500/25 border-rose-400 text-rose-200 animate-pulse' : 'border-transparent text-slate-400 hover:text-cyan-200'}`}
          >
            {listening ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
          </button>
          <button
            type="submit"
            disabled={aiBusy || !aiInput.trim()}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-cyan-500/25 hover:bg-cyan-500/35 border border-cyan-400/50 text-[10px] font-mono uppercase text-cyan-100 disabled:opacity-40"
          >
            <Send className="h-3 w-3" />
            {aiBusy ? '...' : 'Run'}
          </button>
        </form>
      </div>

      {/* Bottom Sensor Mode Switcher + 4D Time-Lapse Scrubber + Telemetry Strip */}
      <div className="relative z-20 flex items-center justify-between gap-2 px-2.5 py-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden bg-gradient-to-t from-[#0a0a0f]/95 via-[#0a0a0f]/82 to-transparent border-t border-slate-800/40 shrink-0">
        <div className="flex items-center gap-1 shrink-0">
          {GOD_EYE_SENSOR_PRESETS.map((preset) => {
            const active = sensorStyle === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => setSensorStyle(preset.id)}
                title={`${preset.label} (${preset.hotkey})`}
                className={`px-1.5 sm:px-2 py-0.5 rounded-md font-mono text-[9px] sm:text-[9.5px] font-semibold uppercase tracking-wider border transition-colors whitespace-nowrap ${
                  active ? 'bg-cyan-500/25 border-cyan-400/70 text-white shadow-[0_0_12px_rgba(0,212,255,0.22)]' : 'bg-[#0a0a0f]/85 border-slate-700/70 text-slate-400 hover:text-white'
                }`}
              >
                <span className="opacity-55 mr-0.5">{preset.hotkey}</span>
                {preset.shortLabel}
              </button>
            );
          })}
        </div>

        {/* 4D Time-Lapse Playback Control (video-inspired live kinematics replay speed) */}
        <div className="flex items-center gap-1 rounded-md bg-[#0a0a0f]/85 border border-slate-700/70 px-1.5 py-0.5 font-mono text-[9px] shrink-0">
          <button
            type="button"
            onClick={() => setSimPaused((v) => !v)}
            aria-label={simPaused ? 'Resume live simulation' : 'Pause live simulation'}
            className="text-cyan-300 hover:text-white"
          >
            {simPaused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
          </button>
          {[1, 4, 16, 60].map((spd) => (
            <button
              key={spd}
              type="button"
              onClick={() => { setSimPaused(false); setSimSpeed(spd); }}
              className={`px-1 rounded ${!simPaused && simSpeed === spd ? 'bg-cyan-500/25 text-cyan-100' : 'text-slate-400 hover:text-white'}`}
            >
              {spd}×
            </button>
          ))}
          <button
            type="button"
            onClick={() => { setSimPaused(false); setSimSpeed(1); void loadFeeds(false); }}
            className="ml-0.5 inline-flex items-center gap-1 px-1 rounded text-emerald-300 hover:bg-emerald-500/15"
            title="Snap back to live 1x telemetry"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            LIVE
          </button>
        </div>

        <div className="hidden lg:flex items-center gap-2 font-mono text-[9.5px] text-cyan-200/90 tabular-nums shrink-0 whitespace-nowrap">
          <span>{formatLatLonHud(cameraHud.lat, cameraHud.lon)}</span>
          <span className="text-slate-400">ALT {cameraHud.altKm.toLocaleString()} KM</span>
          <span className="text-slate-400">HDG {String(cameraHud.heading).padStart(3, '0')}°</span>
          <span className="text-slate-400">PIT {cameraHud.pitch}°</span>
          <span className="text-slate-300 border-l border-slate-700 pl-2">{clockText.utc} · {clockText.ist}</span>
        </div>
      </div>
    </div>
  );
}
