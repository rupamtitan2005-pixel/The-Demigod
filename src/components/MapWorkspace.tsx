import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AdvancedMarker,
  APILoadingStatus,
  InfoWindow,
  Map as GoogleMap,
  Pin,
  useApiLoadingStatus,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import type { MapCameraChangedEvent, MapMouseEvent } from '@vis.gl/react-google-maps';
import {
  Activity,
  ChevronDown,
  Circle as CircleIcon,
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
  PanelLeftClose,
  PanelLeftOpen,
  Pause,
  PhoneCall,
  Play,
  Plus,
  Radar,
  Radio,
  RotateCcw,
  RotateCw,
  Route,
  Satellite,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  CountryProfile,
  HistoricalObservation,
  IntelCase,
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
  buildGoogleEarthUrl,
  parseGeoJsonToPins,
  pinsAndOverlaysToGeoJson,
  pinsAndOverlaysToKml,
} from '../utils/research';
import { buildMaritimeAndInfraSummary } from '../utils/analytics';
import { downloadTextFile } from '../utils/storage';
import { useAutocompleteSuggestions } from './useAutocompleteSuggestions';
import type { CommsHubContext } from './LiveCommsModal';
import { AiAutofillBar } from './AiAutofillBar';

interface MapWorkspaceProps {
  cases: IntelCase[];
  countries: CountryProfile[];
  activeCaseId: string;
  pins: MapPin[];
  overlays: MapOverlay[];
  historicalObservations?: HistoricalObservation[];
  apiKeyAvailable: boolean;
  focusRequest?: { lat: number; lng: number; label: string; nonce: number } | null;
  onAddPin: (pin: Omit<MapPin, 'id' | 'capturedAt' | 'addedById'>) => void;
  onDeletePin: (pinId: string) => void;
  onAddOverlay: (overlay: Omit<MapOverlay, 'id'>) => void;
  onDeleteOverlay: (overlayId: string) => void;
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

export type RealTimeSatelliteFeedId =
  | 'none'
  | 'nasa-gibs-truecolor'
  | 'viirs-thermal'
  | 'global-clouds';

export interface RealTimeAsset {
  id: string;
  callsign: string;
  type: 'Satellite' | 'Vessel' | 'Airborne' | 'Ground Unit';
  lat: number;
  lng: number;
  heading: number;
  speedKnots: number;
  altitudeMeters?: number;
  mission: string;
  status: 'Transmitting' | 'Surveillance' | 'Transit' | 'Standby';
  lastPingIso: string;
  trail: Array<{ lat: number; lng: number }>;
}

const INITIAL_REALTIME_ASSETS: RealTimeAsset[] = [
  {
    id: 'asset-sat-sentinel',
    callsign: 'SENTINEL-2C (ESA/EU)',
    type: 'Satellite',
    lat: 52.48,
    lng: 4.85,
    heading: 198,
    speedKnots: 14600,
    altitudeMeters: 786000,
    mission: 'High-Res Optical Earth Observation Pass',
    status: 'Surveillance',
    lastPingIso: new Date().toISOString(),
    trail: [
      { lat: 54.1, lng: 3.9 },
      { lat: 53.3, lng: 4.4 },
      { lat: 52.48, lng: 4.85 },
    ],
  },
  {
    id: 'asset-ais-tanker',
    callsign: 'MV NORDIC MERIDIAN (AIS: 244780000)',
    type: 'Vessel',
    lat: 51.98,
    lng: 3.82,
    heading: 235,
    speedKnots: 15.8,
    altitudeMeters: 0,
    mission: 'Commercial Energy Transit (Rotterdam Gateway)',
    status: 'Transit',
    lastPingIso: new Date().toISOString(),
    trail: [
      { lat: 52.05, lng: 4.12 },
      { lat: 52.01, lng: 3.96 },
      { lat: 51.98, lng: 3.82 },
    ],
  },
  {
    id: 'asset-sigint-recon',
    callsign: 'ARES-91 (G550 CAEW Recon)',
    type: 'Airborne',
    lat: 51.75,
    lng: 4.45,
    heading: 85,
    speedKnots: 420,
    altitudeMeters: 12500,
    mission: 'Regional SIGINT / Maritime Surveillance Orbit',
    status: 'Surveillance',
    lastPingIso: new Date().toISOString(),
    trail: [
      { lat: 51.65, lng: 3.95 },
      { lat: 51.7, lng: 4.2 },
      { lat: 51.75, lng: 4.45 },
    ],
  },
];

function RealTimeSatelliteTileLayer({ feed }: { feed: RealTimeSatelliteFeedId }) {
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

    const today = new Date().toISOString().slice(0, 10);
    const layer = new google.maps.ImageMapType({
      getTileUrl: (coord, zoom) => {
        if (zoom > 9) return '';
        if (feed === 'nasa-gibs-truecolor') {
          return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/MODIS_Terra_CorrectedReflectance_TrueColor/default/${today}/GoogleMapsCompatible_Level9/${zoom}/${coord.y}/${coord.x}.jpg`;
        }
        if (feed === 'viirs-thermal') {
          return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_SNPP_Thermal_Anomalies_375m_All/default/${today}/GoogleMapsCompatible_Level9/${zoom}/${coord.y}/${coord.x}.png`;
        }
        if (feed === 'global-clouds') {
          return `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/MODIS_Terra_Cloud_Top_Pressure_Day/default/${today}/GoogleMapsCompatible_Level9/${zoom}/${coord.y}/${coord.x}.png`;
        }
        return '';
      },
      tileSize: new google.maps.Size(256, 256),
      opacity: 0.72,
      name: feed,
      maxZoom: 9,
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
  }, [map, feed]);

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

function RealTimeAssetTrailsLayer({ assets }: { assets: RealTimeAsset[] }) {
  const map = useMap();
  const polylinesRef = useRef<Map<string, google.maps.Polyline>>(new Map());

  useEffect(() => {
    if (!map) return;

    assets.forEach((asset) => {
      let line = polylinesRef.current.get(asset.id);
      const color =
        asset.type === 'Satellite'
          ? '#C084FC'
          : asset.type === 'Vessel'
          ? '#38BDF8'
          : asset.type === 'Airborne'
          ? '#FBBF24'
          : '#34D399';

      const path = [...asset.trail, { lat: asset.lat, lng: asset.lng }];
      if (!line) {
        line = new google.maps.Polyline({
          map,
          path,
          strokeColor: color,
          strokeOpacity: 0.8,
          strokeWeight: 2.5,
          geodesic: true,
          clickable: false,
        });
        polylinesRef.current.set(asset.id, line);
      } else {
        line.setPath(path);
      }
    });

    return () => {
      polylinesRef.current.forEach((l) => l.setMap(null));
      polylinesRef.current.clear();
    };
  }, [map, assets]);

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
}: {
  target: {
    lat: number;
    lng: number;
    zoom?: number;
    tilt?: number;
    heading?: number;
    nonce: number;
  } | null;
}) {
  const map = useMap();
  useEffect(() => {
    if (!map || !target) return;
    map.panTo({ lat: target.lat, lng: target.lng });
    if (typeof target.zoom === 'number') {
      map.setZoom(target.zoom);
    }
    if (typeof target.tilt === 'number' && typeof map.setTilt === 'function') {
      map.setTilt(target.tilt);
    }
    if (typeof target.heading === 'number' && typeof map.setHeading === 'function') {
      map.setHeading(target.heading);
    }
  }, [map, target?.lat, target?.lng, target?.zoom, target?.tilt, target?.heading, target?.nonce]);
  return null;
}

export function MapWorkspace({
  cases,
  countries,
  activeCaseId,
  pins,
  overlays,
  historicalObservations = [],
  apiKeyAvailable,
  focusRequest,
  onAddPin,
  onDeletePin,
  onAddOverlay,
  onDeleteOverlay,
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
  const [activeGisLayers, setActiveGisLayers] = useState<string[]>([
    'sat_base',
    'admin_country',
    'maritime_ports',
    'shipping_lanes',
    'infra_public',
    'energy_grid',
    'change_detect',
  ]);
  const [showLayerMatrix, setShowLayerMatrix] = useState(false);
  const [showChangeDrawer, setShowChangeDrawer] = useState(false);
  const [obsTitle, setObsTitle] = useState('');
  const [obsBaseDate, setObsBaseDate] = useState('2024-06-01');
  const [obsCurrDate, setObsCurrDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [obsBaseSum, setObsBaseSum] = useState('');
  const [obsCurrSum, setObsCurrSum] = useState('');
  const [obsChange, setObsChange] = useState('');
  const [obsSeverity, setObsSeverity] = useState<'Major' | 'Moderate' | 'Minor'>('Moderate');
  const [dropMode, setDropMode] = useState(false);
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);
  const [cameraCenter, setCameraCenter] = useState({ lat: 51.9542, lng: 4.0226 });
  const [cameraZoom, setCameraZoom] = useState(11);
  const [cameraTilt, setCameraTilt] = useState(0);
  const [cameraHeading, setCameraHeading] = useState(0);
  const [panTarget, setPanTarget] = useState<{
    lat: number;
    lng: number;
    zoom?: number;
    tilt?: number;
    heading?: number;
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

  // Live Satellite Imagery Feed State
  const [satelliteFeed, setSatelliteFeed] = useState<RealTimeSatelliteFeedId>('none');

  // Real-Time GPS Tracking State
  const [isGpsTracking, setIsGpsTracking] = useState(false);
  const [gpsPosition, setGpsPosition] = useState<{
    lat: number;
    lng: number;
    accuracy: number | null;
    speedKnots: number | null;
    heading: number | null;
    altitudeMeters: number | null;
    timestamp: number;
  } | null>(null);
  const [followGps, setFollowGps] = useState(false);
  const gpsWatchIdRef = useRef<number | null>(null);

  // Real-Time Intelligence Asset Tracking Stream
  const [realtimeAssets, setRealtimeAssets] = useState<RealTimeAsset[]>(INITIAL_REALTIME_ASSETS);
  const [isAssetStreaming, setIsAssetStreaming] = useState(true);
  const [selectedAssetId, setSelectedAssetId] = useState<string | null>(null);
  const [showTrackingHud, setShowTrackingHud] = useState(false);
  const [panelCollapsed, setPanelCollapsed] = useState(true);
  const [activeDropdown, setActiveDropdown] = useState<'none' | 'imagery' | 'tracking' | 'layers' | 'tools'>('none');
  const dropdownRef = useRef<HTMLDivElement | null>(null);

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

  // GPS Tracking Watcher
  useEffect(() => {
    if (!isGpsTracking) {
      if (gpsWatchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(gpsWatchIdRef.current);
        gpsWatchIdRef.current = null;
      }
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      onNotify('Geolocation is not supported in this browser environment.');
      setIsGpsTracking(false);
      return;
    }

    gpsWatchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const speedKnots =
          typeof pos.coords.speed === 'number' && Number.isFinite(pos.coords.speed)
            ? Number((pos.coords.speed * 1.94384).toFixed(1))
            : null;
        const newPos = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
          speedKnots,
          heading: pos.coords.heading,
          altitudeMeters: pos.coords.altitude ? Math.round(pos.coords.altitude) : null,
          timestamp: pos.timestamp,
        };
        setGpsPosition(newPos);
        if (followGps) {
          focusCoords(newPos.lat, newPos.lng, 14, cameraTilt, newPos.heading ?? cameraHeading);
        }
      },
      (err) => {
        onNotify(`GPS signal error: ${err.message}`);
      },
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 10000 }
    );

    return () => {
      if (gpsWatchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(gpsWatchIdRef.current);
        gpsWatchIdRef.current = null;
      }
    };
  }, [isGpsTracking, followGps, cameraTilt, cameraHeading, onNotify]);

  // Live Recon Asset Telemetry Streaming
  useEffect(() => {
    if (!isAssetStreaming) return;

    const interval = setInterval(() => {
      setRealtimeAssets((prev) =>
        prev.map((asset) => {
          const distKm = (asset.speedKnots * 1.852 * 2.5) / 3600;
          const drift = (Math.random() - 0.5) * 1.5;
          const nextHeading = (asset.heading + drift + 360) % 360;
          const nextCoord = projectPosition(
            { lat: asset.lat, lng: asset.lng },
            nextHeading,
            Math.max(distKm, 0.05)
          );

          const trail = [...asset.trail, { lat: asset.lat, lng: asset.lng }].slice(-16);
          return {
            ...asset,
            lat: nextCoord.lat,
            lng: nextCoord.lng,
            heading: Math.round(nextHeading),
            lastPingIso: new Date().toISOString(),
            trail,
          };
        })
      );
    }, 2500);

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

  const toggleGisLayer = (id: string) => {
    setActiveGisLayers((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
    if (id === 'terrain_elev') {
      setMapType('terrain');
    } else if (id === 'sat_base') {
      setMapType('hybrid');
    }
  };

  const disabledCategories = new Set(
    GIS_LAYERS.filter((l) => l.mapCategory && !activeGisLayers.includes(l.id)).map(
      (l) => l.mapCategory as MapPinCategory
    )
  );

  const visiblePins = pins.filter((p) => {
    if (caseFilter !== 'all' && p.caseId !== caseFilter) return false;
    if (layerFilter !== 'all' && p.category !== layerFilter) return false;
    if (layerFilter === 'all' && disabledCategories.has(p.category)) return false;
    return true;
  });
  const visibleOverlays =
    caseFilter === 'all' ? overlays : overlays.filter((o) => o.caseId === caseFilter);

  const selectedPin = visiblePins.find((p) => p.id === selectedPinId) ?? null;
  const selectedAsset = realtimeAssets.find((a) => a.id === selectedAssetId) ?? null;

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
    heading?: number
  ) => {
    setPanTarget({ lat, lng, zoom, tilt, heading, nonce: Date.now() });
    setCameraCenter({ lat, lng });
    setCameraZoom(zoom);
    if (typeof tilt === 'number') setCameraTilt(tilt);
    if (typeof heading === 'number') setCameraHeading(((heading % 360) + 360) % 360);
  };

  const handleToggleTilt = () => {
    const nextTilt = cameraTilt >= 30 ? 0 : 45;
    const nextZoom = nextTilt === 45 && cameraZoom < 15 ? 15 : cameraZoom;
    focusCoords(cameraCenter.lat, cameraCenter.lng, nextZoom, nextTilt, cameraHeading);
    onNotify(
      nextTilt === 45
        ? 'Switched to 45° oblique 3D perspective (available where 3D satellite imagery exists).'
        : 'Returned to flat 2D nadir view.'
    );
  };

  const handleRotateHeading = (delta: number) => {
    const nextHeading = ((cameraHeading + delta) % 360 + 360) % 360;
    focusCoords(cameraCenter.lat, cameraCenter.lng, cameraZoom, cameraTilt, nextHeading);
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
    loadingStatus === APILoadingStatus.AUTH_FAILURE;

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

      {/* Main Satellite Map Canvas */}
      <div className="flex-1 relative min-h-[380px] bg-slate-900 overflow-hidden">
        {/* Top Control Bar with Clean Dropdowns & Full Map View Toggle */}
        <div className="absolute top-3 left-3 right-3 z-20 flex flex-wrap items-center justify-between gap-2 pointer-events-none" ref={dropdownRef}>
          {/* Left Group: Broad View Toggle + Search Location Badge */}
          <div className="pointer-events-auto flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                setPanelCollapsed((v) => !v);
                onNotify(!panelCollapsed ? 'Broad full-width map active.' : 'Side collection panel restored.');
              }}
              title={panelCollapsed ? 'Show collection sidebar' : 'Expand full-width map'}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B1220]/95 hover:bg-[#162238] text-white border border-[#1E293B] text-xs font-semibold shadow-md transition-all whitespace-nowrap"
            >
              {panelCollapsed ? (
                <>
                  <PanelLeftOpen className="h-3.5 w-3.5 text-teal-300" />
                  <span>Show Panel</span>
                </>
              ) : (
                <>
                  <Maximize2 className="h-3.5 w-3.5 text-teal-300" />
                  <span className="hidden sm:inline">Broad View</span>
                </>
              )}
            </button>

            {/* Quick Map Mode Badge */}
            <div className="hidden md:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0B1220]/80 backdrop-blur-sm border border-[#1E293B] text-slate-300 text-[11px] font-mono">
              <span className="text-teal-400 capitalize">{mapType}</span>
              <span className="text-slate-500">·</span>
              <span>{cameraTilt >= 30 ? '3D 45°' : '2D'}</span>
              {cameraHeading !== 0 && (
                <>
                  <span className="text-slate-500">·</span>
                  <span>{cameraHeading}°</span>
                </>
              )}
            </div>
          </div>

          {/* Right Group: 4 Elegant Dropdowns + HUD quick button */}
          <div className="pointer-events-auto flex flex-wrap items-center gap-1.5">
            {/* 1. Imagery & Feeds Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setActiveDropdown(activeDropdown === 'imagery' ? 'none' : 'imagery')}
                className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-medium border shadow-sm transition-colors whitespace-nowrap ${
                  activeDropdown === 'imagery' || satelliteFeed !== 'none'
                    ? 'bg-[#0F4C5C] text-white border-[#0F4C5C]'
                    : 'bg-white/95 text-slate-800 border-[#DFE4EA] hover:bg-white'
                }`}
              >
                <Satellite className="h-3.5 w-3.5 text-teal-400" />
                <span>Imagery &amp; Feeds</span>
                <ChevronDown className="h-3 w-3 opacity-70" />
              </button>

              {activeDropdown === 'imagery' && (
                <div className="absolute right-0 mt-2 w-72 bg-white rounded-xl shadow-2xl border border-[#DFE4EA] p-3 text-xs z-50 space-y-3">
                  <div>
                    <p className="font-semibold text-slate-900 text-[11px] uppercase tracking-wider mb-1.5">
                      Base Map Mode
                    </p>
                    <div className="grid grid-cols-4 gap-1">
                      {(['hybrid', 'satellite', 'terrain', 'roadmap'] as MapTypeId[]).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => {
                            setMapType(mode);
                            setActiveDropdown('none');
                          }}
                          className={`py-1 rounded text-center font-medium capitalize text-[11px] transition-colors ${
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

                  <div className="border-t border-[#E2E6EA] pt-2">
                    <p className="font-semibold text-slate-900 text-[11px] uppercase tracking-wider mb-1.5">
                      Live Satellite Feed Overlay
                    </p>
                    <div className="space-y-1">
                      {[
                        { id: 'none', label: '🛰️ Standard Google Satellite', desc: 'High-res basemap' },
                        { id: 'nasa-gibs-truecolor', label: '🌍 NASA GIBS Optical (Live)', desc: 'Daily MODIS TrueColor' },
                        { id: 'viirs-thermal', label: '🔥 VIIRS Thermal Anomalies', desc: 'Nighttime heat & flares' },
                        { id: 'global-clouds', label: '☁️ Global Cloud Top Radar', desc: 'Cloud pressure & storm fronts' },
                      ].map((feed) => (
                        <button
                          key={feed.id}
                          type="button"
                          onClick={() => {
                            setSatelliteFeed(feed.id as RealTimeSatelliteFeedId);
                            setActiveDropdown('none');
                            onNotify(`${feed.label} selected.`);
                          }}
                          className={`w-full text-left p-1.5 rounded transition-colors ${
                            satelliteFeed === feed.id
                              ? 'bg-teal-50 border border-teal-200 text-[#0F4C5C] font-semibold'
                              : 'hover:bg-slate-50 text-slate-700'
                          }`}
                        >
                          <div className="text-[11px] font-medium">{feed.label}</div>
                          <div className="text-[10px] text-slate-500">{feed.desc}</div>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="border-t border-[#E2E6EA] pt-2">
                    <p className="font-semibold text-slate-900 text-[11px] uppercase tracking-wider mb-1.5">
                      3D Perspective &amp; Heading
                    </p>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={handleToggleTilt}
                        className={`flex-1 py-1 rounded border text-center font-mono font-medium text-[11px] transition-colors ${
                          cameraTilt >= 30 ? 'bg-teal-600 text-white border-teal-700' : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {cameraTilt >= 30 ? '3D 45° Active' : 'Enable 3D (45°)'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRotateHeading(-45)}
                        title="Rotate -45°"
                        className="p-1 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRotateHeading(45)}
                        title="Rotate +45°"
                        className="p-1 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700"
                      >
                        <RotateCw className="h-3.5 w-3.5" />
                      </button>
                      {cameraHeading !== 0 && (
                        <button
                          type="button"
                          onClick={() => focusCoords(cameraCenter.lat, cameraCenter.lng, cameraZoom, cameraTilt, 0)}
                          title="Reset North"
                          className="px-1.5 py-1 rounded bg-teal-50 text-teal-800 font-mono font-bold text-[11px]"
                        >
                          N
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleGlobePreset}
                        title="Globe view"
                        className="p-1 rounded border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700"
                      >
                        <Globe2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* 2. Real-Time Tracking Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setActiveDropdown(activeDropdown === 'tracking' ? 'none' : 'tracking')}
                className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-medium border shadow-sm transition-colors whitespace-nowrap ${
                  activeDropdown === 'tracking' || isGpsTracking || isAssetStreaming
                    ? 'bg-[#0B1220]/95 text-emerald-300 border-emerald-500/40'
                    : 'bg-white/95 text-slate-800 border-[#DFE4EA] hover:bg-white'
                }`}
              >
                <Radar className={`h-3.5 w-3.5 ${isAssetStreaming ? 'text-emerald-400 animate-spin' : 'text-slate-400'}`} />
                <span>Live Tracking</span>
                <ChevronDown className="h-3 w-3 opacity-70" />
              </button>

              {activeDropdown === 'tracking' && (
                <div className="absolute right-0 mt-2 w-72 bg-white rounded-xl shadow-2xl border border-[#DFE4EA] p-3 text-xs z-50 space-y-3">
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
                      <span>{showTrackingHud ? 'Close Telemetry HUD' : 'Open Telemetry HUD Drawer'}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* 3. GIS Layers & Compare Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setActiveDropdown(activeDropdown === 'layers' ? 'none' : 'layers')}
                className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-medium border shadow-sm transition-colors whitespace-nowrap ${
                  activeDropdown === 'layers' || showLayerMatrix || showChangeDrawer
                    ? 'bg-[#0F4C5C] text-white border-[#0F4C5C]'
                    : 'bg-white/95 text-slate-800 border-[#DFE4EA] hover:bg-white'
                }`}
              >
                <Layers className="h-3.5 w-3.5 text-teal-400" />
                <span>GIS &amp; Analysis</span>
                <ChevronDown className="h-3 w-3 opacity-70" />
              </button>

              {activeDropdown === 'layers' && (
                <div className="absolute right-0 mt-2 w-64 bg-white rounded-xl shadow-2xl border border-[#DFE4EA] p-3 text-xs z-50 space-y-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowLayerMatrix(true);
                      setShowChangeDrawer(false);
                      setShowTrackingHud(false);
                      setActiveDropdown('none');
                    }}
                    className="w-full text-left p-2 rounded-lg hover:bg-slate-50 border border-slate-100 flex items-center justify-between"
                  >
                    <div>
                      <div className="font-semibold text-slate-900">16-Layer GIS Stack</div>
                      <div className="text-[10px] text-slate-500">Shipping, chokepoints, radar, pipelines</div>
                    </div>
                    <span className="font-mono text-xs font-bold text-[#0F4C5C]">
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
                    className="w-full text-left p-2 rounded-lg hover:bg-slate-50 border border-slate-100 flex items-center justify-between"
                  >
                    <div>
                      <div className="font-semibold text-slate-900">Temporal Comparison</div>
                      <div className="text-[10px] text-slate-500">Baseline vs current observation</div>
                    </div>
                    <span className="font-mono text-xs font-bold text-amber-700">
                      {historicalObservations.length}
                    </span>
                  </button>
                </div>
              )}
            </div>

            {/* 4. Tools & Export Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setActiveDropdown(activeDropdown === 'tools' ? 'none' : 'tools')}
                className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-medium border shadow-sm transition-colors whitespace-nowrap ${
                  activeDropdown === 'tools' || dropMode
                    ? 'bg-amber-600 text-white border-amber-700'
                    : 'bg-white/95 text-slate-800 border-[#DFE4EA] hover:bg-white'
                }`}
              >
                <Crosshair className="h-3.5 w-3.5" />
                <span>Tools &amp; Export</span>
                <ChevronDown className="h-3 w-3 opacity-70" />
              </button>

              {activeDropdown === 'tools' && (
                <div className="absolute right-0 mt-2 w-64 bg-white rounded-xl shadow-2xl border border-[#DFE4EA] p-3 text-xs z-50 space-y-2">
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

                  <div className="border-t border-[#E2E6EA] pt-2 grid grid-cols-2 gap-1.5">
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
                      <span>KML Earth</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Quick Telemetry HUD Drawer Toggle */}
            <button
              type="button"
              onClick={() => {
                setShowTrackingHud((v) => !v);
                setShowLayerMatrix(false);
                setShowChangeDrawer(false);
              }}
              title="Toggle Live Telemetry HUD Drawer"
              className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold shadow-sm transition-colors whitespace-nowrap shrink-0 ${
                showTrackingHud
                  ? 'bg-teal-700 text-white'
                  : 'bg-[#0B1220]/95 text-teal-300 border border-[#1E293B] hover:bg-[#162238]'
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              <span>HUD</span>
            </button>
          </div>
        </div>

        {/* 16-Layer Multi-Layer GIS Matrix Panel */}
        {showLayerMatrix && (
          <div className="absolute top-14 right-3 z-30 w-[330px] max-w-[92vw] max-h-[70vh] overflow-y-auto desk-scroll bg-white/97 backdrop-blur-sm border border-[#DFE4EA] rounded-xl shadow-2xl p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-[#E2E6EA] pb-2">
              <div>
                <h3 className="text-xs font-semibold text-slate-900">
                  Multi-Layer GIS Stack ({activeGisLayers.length}/{GIS_LAYERS.length} active)
                </h3>
                <p className="text-[10px] text-slate-500">
                  Toggle analytical datasets independently for QGIS / GeoJSON work.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowLayerMatrix(false)}
                aria-label="Close GIS layers panel"
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-1.5">
              {GIS_LAYERS.map((layer) => {
                const enabled = activeGisLayers.includes(layer.id);
                return (
                  <label
                    key={layer.id}
                    className={`flex items-start gap-2.5 p-2 rounded-lg border cursor-pointer text-xs transition-colors ${
                      enabled
                        ? 'border-[#0F4C5C]/40 bg-[#0F4C5C]/[0.06]'
                        : 'border-[#E2E6EA] bg-white hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={enabled}
                      onChange={() => toggleGisLayer(layer.id)}
                      className="mt-0.5 accent-[#0F4C5C]"
                    />
                    <span className="min-w-0">
                      <span className="block font-medium text-slate-900 leading-tight">
                        {layer.label}
                      </span>
                      <span className="block text-[10px] text-slate-500">{layer.description}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        )}

        {/* Historical Imagery Comparison & Change Detection Drawer */}
        {showChangeDrawer && (
          <div className="absolute top-14 right-3 z-30 w-[360px] max-w-[92vw] max-h-[72vh] overflow-y-auto desk-scroll bg-white/97 backdrop-blur-sm border border-[#DFE4EA] rounded-xl shadow-2xl p-4 space-y-3">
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
        )}

        {/* Map Component or Graceful Fallback */}
        {mapUnavailable ? (
          <div className="h-full w-full flex items-center justify-center p-8 bg-slate-900 text-slate-200">
            <div className="max-w-md text-center space-y-3">
              <MapPinIcon className="h-8 w-8 text-slate-400 mx-auto" />
              <h3 className="font-display text-lg font-semibold text-white">
                Satellite Layer Unavailable
              </h3>
              <p className="text-sm text-slate-400 leading-relaxed">
                Google Maps Platform tiles could not be loaded in this environment. You can still
                add, filter, inspect, and export all collection pins and coordinates using the
                sidebar panel.
              </p>
            </div>
          </div>
        ) : (
          <div className={`w-full h-full ${dropMode ? 'cursor-crosshair' : ''}`}>
            <GoogleMap
              style={{ width: '100%', height: '100%' }}
              defaultCenter={{ lat: 51.9542, lng: 4.0226 }}
              defaultZoom={11}
              mapTypeId={mapType}
              mapId="DEMO_MAP_ID"
              gestureHandling="greedy"
              disableDefaultUI={false}
              mapTypeControl={false}
              streetViewControl={true}
              fullscreenControl={false}
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              onCameraChanged={handleCameraChanged}
              onClick={handleMapClick}
            >
              <MapCameraSync target={panTarget} />
              <VectorOverlaysLayer overlays={visibleOverlays} />
              <RealTimeSatelliteTileLayer feed={satelliteFeed} />
              <RealTimeGpsCircle position={gpsPosition} accuracy={gpsPosition?.accuracy ?? null} />
              <RealTimeAssetTrailsLayer assets={realtimeAssets} />

              {/* Real-time GPS User Position Marker */}
              {gpsPosition && (
                <AdvancedMarker
                  position={{ lat: gpsPosition.lat, lng: gpsPosition.lng }}
                  title="My Live GPS Position"
                  onClick={() => {
                    onNotify(
                      `GPS Telemetry: ${formatCoordPair(gpsPosition.lat, gpsPosition.lng)} · Accuracy ±${Math.round(
                        gpsPosition.accuracy ?? 0
                      )}m · Speed: ${gpsPosition.speedKnots ?? 0} kt`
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

              {/* Real-time Tracked Intelligence Assets Markers */}
              {realtimeAssets.map((asset) => {
                const isSelected = selectedAssetId === asset.id;
                return (
                  <AdvancedMarker
                    key={asset.id}
                    position={{ lat: asset.lat, lng: asset.lng }}
                    title={`${asset.callsign} (${asset.type})`}
                    onClick={() => {
                      setSelectedAssetId(asset.id);
                      setSelectedPinId(null);
                    }}
                  >
                    <div className="relative cursor-pointer group">
                      <div
                        className={`px-2 py-1 rounded-md text-[10px] font-mono font-bold text-white shadow-lg flex items-center gap-1 border transition-transform ${
                          isSelected
                            ? 'ring-2 ring-white scale-110 border-white'
                            : 'border-white/50 group-hover:scale-105'
                        }`}
                        style={{
                          backgroundColor:
                            asset.type === 'Satellite'
                              ? '#7C3AED'
                              : asset.type === 'Vessel'
                              ? '#0284C7'
                              : asset.type === 'Airborne'
                              ? '#D97706'
                              : '#059669',
                        }}
                      >
                        {asset.type === 'Satellite' ? (
                          <Satellite className="h-3 w-3 animate-pulse" />
                        ) : asset.type === 'Airborne' ? (
                          <Navigation
                            className="h-3 w-3 transition-transform"
                            style={{ transform: `rotate(${asset.heading}deg)` }}
                          />
                        ) : (
                          <Radio className="h-3 w-3 animate-pulse" />
                        )}
                        <span className="truncate max-w-[85px]">{asset.callsign.split(' ')[0]}</span>
                      </div>
                    </div>
                  </AdvancedMarker>
                );
              })}

              {/* InfoWindow for Real-Time Tracked Asset */}
              {selectedAsset && (
                <InfoWindow
                  position={{ lat: selectedAsset.lat, lng: selectedAsset.lng }}
                  pixelOffset={[0, -32]}
                  onCloseClick={() => setSelectedAssetId(null)}
                >
                  <div className="max-w-[260px] p-1 text-slate-900 space-y-2">
                    <div className="border-b border-slate-200 pb-1.5 flex items-start justify-between gap-1">
                      <div>
                        <span className="text-[10px] font-mono uppercase px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-bold">
                          {selectedAsset.type}
                        </span>
                        <h4 className="text-xs font-bold text-slate-900 mt-1 leading-tight">
                          {selectedAsset.callsign}
                        </h4>
                      </div>
                      <span className="h-2 w-2 rounded-full bg-emerald-500 animate-ping mt-1 shrink-0" />
                    </div>
                    <p className="text-[11px] text-slate-600 leading-snug">{selectedAsset.mission}</p>
                    <div className="grid grid-cols-2 gap-1.5 text-[10px] font-mono bg-slate-50 p-1.5 rounded border border-slate-200">
                      <div>
                        <span className="text-slate-400 block text-[9px]">SPEED</span>
                        <span className="font-semibold text-slate-800">{selectedAsset.speedKnots} kt</span>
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
                        <span className="text-slate-400 block text-[9px]">STATUS</span>
                        <span className="font-semibold text-emerald-700">{selectedAsset.status}</span>
                      </div>
                    </div>
                    <p className="text-[10px] font-mono text-slate-500 tabular-nums">
                      {formatCoordPair(selectedAsset.lat, selectedAsset.lng)} · {toGridLocator(selectedAsset.lat, selectedAsset.lng)}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        focusCoords(selectedAsset.lat, selectedAsset.lng, 13);
                        onNotify(`Locked camera on ${selectedAsset.callsign}`);
                      }}
                      className="w-full py-1 text-center text-[10px] font-semibold bg-[#0F4C5C] hover:bg-[#0A3642] text-white rounded transition-colors"
                    >
                      Center Camera on Target
                    </button>
                  </div>
                </InfoWindow>
              )}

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
            </GoogleMap>
          </div>
        )}

        {/* Real-Time Tracking Telemetry HUD */}
        {showTrackingHud && (
          <div className="absolute top-14 right-3 z-30 w-[330px] max-w-[92vw] max-h-[80vh] overflow-y-auto desk-scroll bg-[#0B1220]/97 backdrop-blur-md border border-[#1E293B] rounded-xl shadow-2xl p-4 space-y-3 text-slate-200">
            <div className="flex items-center justify-between border-b border-slate-800 pb-2">
              <div className="flex items-center gap-1.5">
                <Radar className="h-4 w-4 text-emerald-400 animate-spin" />
                <span className="text-xs font-bold text-white uppercase tracking-wider font-mono">
                  Live Telemetry HUD
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-semibold flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  LIVE
                </span>
                <button
                  type="button"
                  onClick={() => setShowTrackingHud(false)}
                  className="text-slate-400 hover:text-white p-0.5"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="space-y-1.5 text-[11px] font-mono">
              <div className="flex justify-between items-center text-slate-400">
                <span>Satellite Feed:</span>
                <span className="text-teal-300 font-medium truncate max-w-[150px]">
                  {satelliteFeed === 'none'
                    ? 'Google Satellite'
                    : satelliteFeed === 'nasa-gibs-truecolor'
                    ? 'NASA GIBS (Live)'
                    : satelliteFeed === 'viirs-thermal'
                    ? 'VIIRS Thermal'
                    : 'Cloud Radar'}
                </span>
              </div>
              <div className="flex justify-between items-center text-slate-400">
                <span>GPS Device:</span>
                <span className={isGpsTracking ? 'text-sky-300 font-bold' : 'text-slate-500'}>
                  {isGpsTracking
                    ? gpsPosition
                      ? `Locked (±${Math.round(gpsPosition.accuracy ?? 0)}m)`
                      : 'Acquiring...'
                    : 'Standby'}
                </span>
              </div>
              <div className="flex justify-between items-center text-slate-400">
                <span>Active Targets:</span>
                <span className="text-emerald-300 font-bold">{realtimeAssets.length} In-Transit</span>
              </div>
            </div>

            {selectedAsset ? (
              <div className="p-2 rounded bg-slate-900/90 border border-slate-800 space-y-1 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-white truncate max-w-[160px]">
                    {selectedAsset.callsign}
                  </span>
                  <span className="text-[10px] text-teal-300 font-mono">
                    {selectedAsset.speedKnots} kt
                  </span>
                </div>
                <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                  <span>HDG: {selectedAsset.heading}°</span>
                  <span>{compassDirection(selectedAsset.heading)}</span>
                  <span>{formatCoordPair(selectedAsset.lat, selectedAsset.lng)}</span>
                </div>
              </div>
            ) : gpsPosition ? (
              <div className="p-2 rounded bg-slate-900/90 border border-slate-800 space-y-1 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-sky-300">My Coordinates</span>
                  <span className="text-[10px] text-slate-300 font-mono">
                    {gpsPosition.speedKnots ?? 0} kt
                  </span>
                </div>
                <p className="text-[10px] font-mono text-slate-400">
                  {formatCoordPair(gpsPosition.lat, gpsPosition.lng)}
                </p>
              </div>
            ) : (
              <p className="text-[10px] text-slate-400 italic">
                Select any live tracked asset or click Track GPS for real-time telemetry lock.
              </p>
            )}

            <div className="flex items-center gap-1.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  if (selectedAsset) {
                    focusCoords(selectedAsset.lat, selectedAsset.lng, 13);
                  } else if (gpsPosition) {
                    focusCoords(gpsPosition.lat, gpsPosition.lng, 14);
                  } else {
                    onNotify('Select an asset to focus.');
                  }
                }}
                className="flex-1 py-1 text-center text-[10px] font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 rounded transition-colors"
              >
                Center Target
              </button>
              <button
                type="button"
                onClick={() => setFollowGps((f) => !f)}
                className={`px-2 py-1 text-center text-[10px] font-semibold rounded transition-colors ${
                  followGps
                    ? 'bg-sky-600 text-white'
                    : 'bg-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                {followGps ? 'Following' : 'Free Cam'}
              </button>
            </div>
          </div>
        )}

        {/* Executive Bottom Coordinate & Telemetry Readout Bar */}
        <div className="hidden sm:flex items-center gap-2.5 px-3.5 py-2 bg-[#0B1220]/94 backdrop-blur-md border border-[#1E293B] rounded-xl shadow-lg text-[11px] font-mono text-slate-200 tabular-nums absolute bottom-3 left-3 z-20">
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
      </div>
    </div>
  );
}

// Re-export helper so unused warning never fires if needed
export { CURRENT_AGENT_ID };
