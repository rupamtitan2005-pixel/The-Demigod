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
  Circle as CircleIcon,
  Compass,
  Crosshair,
  Download,
  ExternalLink,
  Globe2,
  History,
  Layers,
  MapPin as MapPinIcon,
  PhoneCall,
  Plus,
  RotateCcw,
  RotateCw,
  Route,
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
  decimalToDMS,
  formatCoordPair,
  isValidLatLng,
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
    <div className="h-[calc(100dvh-4rem-env(safe-area-inset-top))] flex flex-col lg:flex-row overflow-hidden">
      {/* Left Collection Panel */}
      <div className="w-full lg:w-[340px] xl:w-[360px] shrink-0 bg-white border-b lg:border-b-0 lg:border-r border-[#E2E6EA] flex flex-col max-h-[42vh] lg:max-h-full overflow-hidden">
        <div className="p-4 border-b border-[#E2E6EA] space-y-3 shrink-0">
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
        {/* Map Layer, 3D Earth Controls & Drop Pin Toolbar */}
        <div className="absolute top-3 left-3 right-3 z-20 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
          <div className="pointer-events-auto flex flex-wrap items-center gap-1.5">
            <div
              role="group"
              aria-label="Map imagery layer"
              className="inline-flex items-center gap-0.5 bg-white/95 backdrop-blur-sm border border-[#DFE4EA] rounded-lg p-1 shadow-sm"
            >
              <Layers className="h-3.5 w-3.5 text-slate-500 mx-1.5 hidden sm:block" />
              {(['hybrid', 'satellite', 'terrain', 'roadmap'] as MapTypeId[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setMapType(mode)}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium capitalize transition-colors whitespace-nowrap shrink-0 ${
                    mapType === mode
                      ? 'bg-[#0F4C5C] text-white'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>

            <div
              role="group"
              aria-label="3D perspective and heading controls"
              className="inline-flex items-center gap-0.5 bg-[#0B1220]/95 backdrop-blur-sm border border-[#1E293B] rounded-lg p-1 shadow-sm text-slate-200"
            >
              <button
                type="button"
                onClick={handleToggleTilt}
                title="Toggle 45° 3D oblique satellite perspective"
                className={`px-2 py-1 rounded-md text-xs font-medium font-mono transition-colors whitespace-nowrap shrink-0 ${
                  cameraTilt >= 30
                    ? 'bg-teal-500/25 text-teal-200'
                    : 'text-slate-200 hover:bg-white/10'
                }`}
              >
                {cameraTilt >= 30 ? '3D 45°' : '2D'}
              </button>
              <button
                type="button"
                onClick={() => handleRotateHeading(-45)}
                aria-label="Rotate camera counter-clockwise 45 degrees"
                title="Rotate −45°"
                className="p-1.5 rounded-md text-slate-300 hover:text-white hover:bg-white/10"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => handleRotateHeading(45)}
                aria-label="Rotate camera clockwise 45 degrees"
                title="Rotate +45°"
                className="p-1.5 rounded-md text-slate-300 hover:text-white hover:bg-white/10"
              >
                <RotateCw className="h-3.5 w-3.5" />
              </button>
              {cameraHeading !== 0 && (
                <button
                  type="button"
                  onClick={() => focusCoords(cameraCenter.lat, cameraCenter.lng, cameraZoom, cameraTilt, 0)}
                  aria-label="Reset heading to North"
                  title="Reset North (0°)"
                  className="inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-[11px] font-mono text-teal-300 hover:bg-white/10"
                >
                  <Compass className="h-3 w-3" />
                  N
                </button>
              )}
              <button
                type="button"
                onClick={handleGlobePreset}
                aria-label="Zoom out to global view"
                title="Globe Overview"
                className="p-1.5 rounded-md text-slate-300 hover:text-white hover:bg-white/10"
              >
                <Globe2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="pointer-events-auto flex items-center gap-1.5">
            <a
              href={liveEarthUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0B1220]/95 hover:bg-[#162238] text-white border border-[#1E293B] text-xs font-medium shadow-sm transition-colors whitespace-nowrap shrink-0"
              title="Open current view or selected pin in Google Earth 3D"
            >
              <Globe2 className="h-3.5 w-3.5 text-teal-300" />
              <span className="hidden sm:inline">Open in Google Earth</span>
              <span className="sm:hidden">Earth</span>
              <ExternalLink className="h-3 w-3 text-slate-400" />
            </a>

            <button
              type="button"
              onClick={() => {
                setShowLayerMatrix((v) => !v);
                setShowChangeDrawer(false);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border shadow-sm transition-colors whitespace-nowrap shrink-0 ${
                showLayerMatrix
                  ? 'bg-[#0F4C5C] text-white border-[#0F4C5C]'
                  : 'bg-white/95 text-slate-800 border-[#DFE4EA] hover:bg-white'
              }`}
            >
              <Layers className="h-3.5 w-3.5" />
              GIS Layers ({activeGisLayers.length}/{GIS_LAYERS.length})
            </button>

            <button
              type="button"
              onClick={() => {
                setShowChangeDrawer((v) => !v);
                setShowLayerMatrix(false);
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border shadow-sm transition-colors whitespace-nowrap shrink-0 ${
                showChangeDrawer
                  ? 'bg-[#0F4C5C] text-white border-[#0F4C5C]'
                  : 'bg-white/95 text-slate-800 border-[#DFE4EA] hover:bg-white'
              }`}
            >
              <History className="h-3.5 w-3.5" />
              Compare ({historicalObservations.length})
            </button>

            <button
              type="button"
              onClick={() => {
                setDropMode((d) => !d);
                onNotify(
                  !dropMode
                    ? 'Click anywhere on the map to capture coordinates and drop a pin.'
                    : 'Pin drop mode canceled.'
                );
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border shadow-sm transition-colors whitespace-nowrap shrink-0 ${
                dropMode
                  ? 'bg-amber-600 text-white border-amber-700'
                  : 'bg-white/95 text-slate-800 border-[#DFE4EA] hover:bg-white'
              }`}
            >
              <Crosshair className="h-3.5 w-3.5" />
              {dropMode ? 'Click Map to Pin' : 'Drop Pin'}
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

        {/* Quiet Bottom Coordinate Readout Bar */}
        <div className="hidden sm:flex items-center justify-between gap-3 px-3.5 py-2 bg-[#0B1220]/92 backdrop-blur-sm border border-[#1E293B] rounded-lg shadow-sm text-[11px] font-mono text-slate-200 tabular-nums absolute bottom-3 left-3 z-20">
          <span>{decimalToDMS(cameraCenter.lat, 'lat')}</span>
          <span className="text-slate-600">|</span>
          <span>{decimalToDMS(cameraCenter.lng, 'lng')}</span>
          <span className="text-slate-600">|</span>
          <span className="text-teal-300">Grid {toGridLocator(cameraCenter.lat, cameraCenter.lng)}</span>
          <span className="text-slate-600">|</span>
          <span>Z{cameraZoom} · T{cameraTilt}° · H{cameraHeading}°</span>
        </div>
      </div>
    </div>
  );
}

// Re-export helper so unused warning never fires if needed
export { CURRENT_AGENT_ID };
