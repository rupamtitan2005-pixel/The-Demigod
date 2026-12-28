import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Anchor,
  Building2,
  Check,
  ChevronDown,
  Compass,
  Copy,
  Crosshair,
  Download,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  MapPin,
  PlaneLanding,
  PlaneTakeoff,
  Radar,
  RefreshCw,
  RotateCcw,
  Route,
  Satellite,
  Search,
  ShieldAlert,
  Ship,
  Sparkles,
  TrainFront,
  Users,
  X,
} from 'lucide-react';
import { formatIstDateTime, formatIstShortTime } from '../utils/time';
import type { RealTimeAsset } from './MapWorkspace';
import { compassDirection, formatCoordPair, haversineDistanceKm, toGridLocator } from '../utils/geo';
import {
  buildTelemetryBriefText,
  countEnabledDomains,
  getAssetDomainKey,
  GLOBAL_TELEMETRY_HUBS,
  resolveGeoHub,
  sortTelemetryAssets,
  TELEMETRY_THEATER_PRESETS,
  type AssetDossierAiResponse,
  type LiveAssetDetailsResponse,
  type LiveAssetVisibility,
  type LiveDomainKey,
  type LiveRouteDisplayMode,
  type LiveTelemetryFilters,
  type ScopeFilter,
  type TelemetrySortMode,
} from '../utils/telemetry';
import {
  enrichLiveRoutesBatch,
  fetchLiveAssetDetails,
  generateAssetDossierAi,
  parseTelemetrySearchAi,
  type LiveRouteEnrichmentItem,
} from '../utils/ai';
import { downloadReportPdf } from '../utils/pdf';

interface TelemetryHudProps {
  assets: RealTimeAsset[];
  filteredAssets: RealTimeAsset[];
  selectedAsset: RealTimeAsset | null;
  cameraCenter: { lat: number; lng: number };
  trackLock: boolean;
  liveCounts: {
    flights: number;
    militaryFlights: number;
    vessels: number;
    satellites: number;
    trains?: number;
    domesticFlights?: number;
    internationalFlights?: number;
    domesticTrains?: number;
    internationalTrains?: number;
    referenceCorridors: number;
  };
  liveFeedStatus: Record<string, string>;
  liveTrackLoading: boolean;
  liveEarthquakeCount: number;
  satelliteFeedLabel: string;
  isGpsTracking: boolean;
  gpsAccuracy: number | null;
  followGps: boolean;
  visibility: LiveAssetVisibility;
  routeMode: LiveRouteDisplayMode;
  filters: LiveTelemetryFilters;
  domainFocus: 'ALL' | LiveDomainKey;
  scopeFilter: ScopeFilter;
  showRailLines: boolean;
  onChangeVisibility: (next: LiveAssetVisibility) => void;
  onChangeRouteMode: (mode: LiveRouteDisplayMode) => void;
  onChangeFilters: (next: LiveTelemetryFilters) => void;
  onChangeDomainFocus: (domain: 'ALL' | LiveDomainKey) => void;
  onChangeScopeFilter: (next: ScopeFilter) => void;
  onToggleRailLines: () => void;
  onSelectAsset: (asset: RealTimeAsset, focus?: boolean) => void;
  onToggleTrackLock: () => void;
  onEnrichAssets: (routes: Record<string, LiveRouteEnrichmentItem>) => void;
  onScanViewport: (coords?: { lat: number; lng: number; dist?: number; label?: string }) => void;
  onRefreshAll: () => void;
  onToggleFollowGps: () => void;
  onCenterTarget: () => void;
  onPinAsset: (asset: RealTimeAsset) => void;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

type HudTab = 'search' | 'tracks' | 'inspector';

const DOMAIN_META: Record<
  LiveDomainKey,
  { label: string; short: string; activeCls: string; dotCls: string }
> = {
  FLT: {
    label: 'Civil Planes',
    short: 'FLT',
    activeCls: 'bg-amber-500/20 border-amber-400/60 text-amber-200',
    dotCls: 'bg-amber-400',
  },
  MIL: {
    label: 'Military / State',
    short: 'MIL',
    activeCls: 'bg-red-500/20 border-red-400/60 text-red-200',
    dotCls: 'bg-red-400',
  },
  SEA: {
    label: 'Live Vessels',
    short: 'SEA',
    activeCls: 'bg-sky-500/20 border-sky-400/60 text-sky-200',
    dotCls: 'bg-sky-400',
  },
  SUB: {
    label: 'Submarines',
    short: 'SUB',
    activeCls: 'bg-teal-500/20 border-teal-400/60 text-teal-200',
    dotCls: 'bg-teal-400',
  },
  SAT: {
    label: 'Satellites',
    short: 'SAT',
    activeCls: 'bg-violet-500/20 border-violet-400/60 text-violet-200',
    dotCls: 'bg-violet-400',
  },
  TRN: {
    label: 'Trains & Rail',
    short: 'TRN',
    activeCls: 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200',
    dotCls: 'bg-emerald-400',
  },
  REF: {
    label: 'Ref Lanes',
    short: 'REF',
    activeCls: 'bg-cyan-500/15 border-cyan-400/50 text-cyan-200',
    dotCls: 'bg-cyan-400',
  },
};

const QUICK_COUNTRIES = [
  { label: 'All', value: '' },
  { label: 'India', value: 'India' },
  { label: 'UK', value: 'United Kingdom' },
  { label: 'France', value: 'France' },
  { label: 'Germany', value: 'Germany' },
  { label: 'Japan', value: 'Japan' },
  { label: 'China', value: 'China' },
  { label: 'USA', value: 'United States' },
  { label: 'UAE', value: 'United Arab Emirates' },
  { label: 'Finland', value: 'Finland' },
  { label: 'Australia', value: 'Australia' },
];

function SearchCombobox({
  label,
  value,
  options,
  placeholder,
  ariaLabel,
  icon,
  onChange,
  onScan,
}: {
  label: string;
  value: string;
  options: Array<{ value: string; sub?: string }>;
  placeholder: string;
  ariaLabel: string;
  icon?: React.ReactNode;
  onChange: (next: string) => void;
  onScan?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const handleOut = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    if (open) document.addEventListener('mousedown', handleOut);
    return () => document.removeEventListener('mousedown', handleOut);
  }, [open]);

  const filtered = useMemo(() => {
    const q = value.trim().toLowerCase();
    if (!q) return options.slice(0, 12);
    return options
      .filter((o) => o.value.toLowerCase().includes(q) || (o.sub && o.sub.toLowerCase().includes(q)))
      .slice(0, 12);
  }, [options, value]);

  return (
    <div ref={wrapRef} className="space-y-1 relative">
      <div className="flex items-center justify-between gap-1 text-[10px] font-mono text-slate-400">
        <span className="flex items-center gap-1 truncate">
          {icon}
          <span>{label}</span>
        </span>
        {value.trim() && onScan && (
          <button
            type="button"
            onClick={onScan}
            className="text-teal-300 hover:text-teal-200 underline shrink-0"
          >
            Scan Sector
          </button>
        )}
      </div>
      <div className="relative flex items-center">
        <input
          type="text"
          value={value}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
          }}
          placeholder={placeholder}
          aria-label={ariaLabel}
          className="w-full px-2.5 pr-12 py-1.5 rounded-lg bg-[#060C18] border border-slate-700 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-teal-400"
        />
        <div className="absolute right-1.5 flex items-center gap-0.5">
          {value && (
            <button
              type="button"
              aria-label={`Clear ${label}`}
              onClick={() => onChange('')}
              className="p-0.5 rounded text-slate-500 hover:text-white"
            >
              <X className="h-3 w-3" />
            </button>
          )}
          <button
            type="button"
            aria-label={`Toggle ${label} suggestions`}
            onClick={() => setOpen((o) => !o)}
            className="p-0.5 rounded text-slate-500 hover:text-white"
          >
            <ChevronDown className="h-3 w-3" />
          </button>
        </div>
      </div>

      {open && filtered.length > 0 && (
        <div className="absolute left-0 right-0 top-full mt-1 z-40 max-h-44 overflow-y-auto desk-scroll rounded-lg bg-[#0A1322] border border-slate-700 shadow-2xl divide-y divide-slate-800/80">
          {filtered.map((opt) => (
            <button
              key={`${opt.value}-${opt.sub || ''}`}
              type="button"
              onMouseDown={(e) => {
                e.preventDefault();
                onChange(opt.value);
                setOpen(false);
              }}
              className="w-full text-left px-2.5 py-1.5 hover:bg-teal-950/70 transition-colors flex items-center justify-between gap-2 text-[11px]"
            >
              <span className="font-mono font-semibold text-slate-100 truncate">{opt.value}</span>
              {opt.sub && <span className="text-[10px] text-slate-400 truncate">{opt.sub}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function HeadingTriangleIcon({ heading, className }: { heading: number; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <g transform={`rotate(${Math.round(heading || 0)} 12 12)`}>
        <polygon points="12,3 19,20 12,16 5,20" fill="currentColor" />
      </g>
    </svg>
  );
}

export function TelemetryHud({
  assets,
  filteredAssets,
  selectedAsset,
  cameraCenter,
  trackLock,
  liveCounts,
  liveFeedStatus,
  liveTrackLoading,
  liveEarthquakeCount,
  satelliteFeedLabel,
  isGpsTracking,
  gpsAccuracy,
  followGps,
  visibility,
  routeMode,
  filters,
  domainFocus,
  scopeFilter,
  showRailLines,
  onChangeVisibility,
  onChangeRouteMode,
  onChangeFilters,
  onChangeDomainFocus,
  onChangeScopeFilter,
  onToggleRailLines,
  onSelectAsset,
  onToggleTrackLock,
  onEnrichAssets,
  onScanViewport,
  onRefreshAll,
  onToggleFollowGps,
  onCenterTarget,
  onPinAsset,
  onClose,
  onNotify,
}: TelemetryHudProps) {
  const [tab, setTab] = useState<HudTab>(selectedAsset ? 'inspector' : 'search');
  const [aiQuery, setAiQuery] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiNote, setAiNote] = useState<string | null>(null);
  const [enrichBusy, setEnrichBusy] = useState(false);
  const [enrichStatus, setEnrichStatus] = useState<string | null>(null);

  const [sortMode, setSortMode] = useState<TelemetrySortMode>('speed');
  const [trackQuickFilter, setTrackQuickFilter] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [detailsCache, setDetailsCache] = useState<Record<string, LiveAssetDetailsResponse>>({});
  const [detailsLoadingId, setDetailsLoadingId] = useState<string | null>(null);
  const [dossierCache, setDossierCache] = useState<Record<string, AssetDossierAiResponse>>({});
  const [dossierLoadingId, setDossierLoadingId] = useState<string | null>(null);
  const [dossierError, setDossierError] = useState<string | null>(null);

  // Switch to inspector automatically when a new marker is clicked on the map
  useEffect(() => {
    if (selectedAsset) {
      setTab('inspector');
      setDossierError(null);
    }
  }, [selectedAsset?.id]);

  // Auto-fetch live HexDB aircraft registry & filed route when inspecting a target
  const loadAssetDetails = (asset: RealTimeAsset, force = false) => {
    if (!force && detailsCache[asset.id]) return;
    setDetailsLoadingId(asset.id);
    const apiType =
      asset.type === 'Airborne'
        ? 'flight'
        : asset.type === 'Satellite'
          ? 'satellite'
          : asset.type === 'Train'
            ? 'train'
            : asset.type === 'Submarine'
              ? 'submarine'
              : 'vessel';

    fetchLiveAssetDetails({
      id: asset.id,
      callsign: asset.callsign,
      type: apiType,
      hex: asset.id.startsWith('flt-') ? asset.id.slice(4) : undefined,
      reg: asset.registration,
      org: asset.organization,
      mmsi: asset.mmsi,
      imo: asset.imo,
      shipType: asset.aircraftOrVesselType,
      dest: asset.destination,
    })
      .then((res) => {
        setDetailsCache((prev) => ({ ...prev, [asset.id]: res }));
        if (res.route.origin || res.route.destination || res.registry.registration || res.registry.registeredOwner) {
          onEnrichAssets({
            [asset.id]: {
              origin: res.route.origin
                ? res.route.origin.iata
                  ? `${res.route.origin.iata}/${res.route.origin.icao}`
                  : res.route.origin.icao
                : undefined,
              originName: res.route.origin?.name,
              destination: res.route.destination
                ? res.route.destination.iata
                  ? `${res.route.destination.iata}/${res.route.destination.icao}`
                  : res.route.destination.icao
                : res.route.destinationLabel,
              destinationName: res.route.destination?.name,
              rawRoute: res.route.raw,
              registration: res.registry.registration,
              owner: res.registry.registeredOwner,
              model: [res.registry.manufacturer, res.registry.model].filter(Boolean).join(' ') || undefined,
            },
          });
        }
      })
      .catch(() => {
        // graceful fallback to base transponder fields
      })
      .finally(() => {
        setDetailsLoadingId(null);
      });
  };

  useEffect(() => {
    if (!selectedAsset || detailsCache[selectedAsset.id]) return;
    loadAssetDetails(selectedAsset);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedAsset?.id]);

  const activeDetails = selectedAsset ? detailsCache[selectedAsset.id] : undefined;
  const activeDossier = selectedAsset ? dossierCache[selectedAsset.id] : undefined;
  const enabledDomainsCount = countEnabledDomains(visibility);
  const hasFilters = Boolean(
    filters.query.trim() ||
      filters.country.trim() ||
      filters.departure.trim() ||
      filters.landing.trim() ||
      domainFocus !== 'ALL' ||
      scopeFilter !== 'ALL'
  );

  const resetAllFilters = () => {
    onChangeFilters({ query: '', country: '', departure: '', landing: '' });
    onChangeDomainFocus('ALL');
    onChangeScopeFilter('ALL');
    onChangeVisibility({ FLT: true, MIL: true, SEA: true, SUB: true, SAT: true, TRN: true, REF: visibility.REF });
    setAiNote(null);
    setTrackQuickFilter('');
  };

  const handleApplyPreset = (presetId: string) => {
    const preset = TELEMETRY_THEATER_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    onChangeFilters(preset.filters);
    onChangeDomainFocus(preset.domain);
    if (preset.domain === 'ALL') {
      onChangeVisibility({ FLT: true, MIL: true, SEA: true, SUB: true, SAT: true, TRN: true, REF: false });
    } else {
      onChangeVisibility({ ...visibility, [preset.domain]: true });
    }
    if (preset.id === 'rail_global' && !showRailLines) {
      onToggleRailLines();
    }
    if (preset.scanCenter) {
      onScanViewport(preset.scanCenter);
      setAiNote(`Preset active: ${preset.label} — scanning ${preset.scanCenter.label}.`);
    } else {
      setAiNote(`Preset active: ${preset.label}.`);
    }
    onNotify(`Telemetry theater switched to ${preset.label}.`);
  };

  const handleAiSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const raw = aiQuery.trim();
    if (raw.length < 2) return;
    setAiBusy(true);
    setAiNote(null);
    try {
      const parsed = await parseTelemetrySearchAi(raw);
      onChangeFilters({
        query: parsed.keyword || '',
        country: parsed.country || '',
        departure: parsed.departure || '',
        landing: parsed.landing || '',
      });
      if (parsed.domain && parsed.domain !== 'ALL') {
        onChangeDomainFocus(parsed.domain);
        onChangeVisibility({ ...visibility, [parsed.domain]: true });
      } else {
        onChangeDomainFocus('ALL');
        onChangeVisibility({ FLT: true, MIL: true, SEA: true, SUB: true, SAT: true, TRN: true, REF: visibility.REF });
      }
      setAiNote(parsed.rationale);
      if (
        typeof parsed.scanLat === 'number' &&
        typeof parsed.scanLng === 'number' &&
        (Math.abs(parsed.scanLat) > 0.1 || Math.abs(parsed.scanLng) > 0.1)
      ) {
        onScanViewport({
          lat: parsed.scanLat,
          lng: parsed.scanLng,
          dist: 300,
          label: parsed.scanLabel || parsed.country || raw,
        });
      }
      setTab('tracks');
      onNotify(`AI autofilled telemetry search: ${parsed.scanLabel || parsed.country || raw}`);
    } catch (err) {
      const hub = resolveGeoHub(raw);
      if (hub) {
        onChangeFilters({ query: '', country: hub.country, departure: '', landing: '' });
        onChangeDomainFocus('ALL');
        onChangeVisibility({ FLT: true, MIL: true, SEA: true, SUB: true, SAT: true, TRN: true, REF: visibility.REF });
        onScanViewport({ lat: hub.lat, lng: hub.lng, dist: 300, label: hub.label });
        setAiNote(`Matched hub directory: ${hub.label} (AI parser offline).`);
        setTab('tracks');
      } else {
        onChangeFilters({ query: raw, country: '', departure: '', landing: '' });
        setAiNote(
          err instanceof Error
            ? `Applied keyword filter "${raw}" (${err.message}).`
            : `Applied keyword filter "${raw}".`
        );
        setTab('tracks');
      }
    } finally {
      setAiBusy(false);
    }
  };

  const handleScanByField = (raw: string) => {
    const hub = resolveGeoHub(raw);
    if (!hub) {
      onNotify(`No built-in coordinates for "${raw}". Try AI Autofill or pan the map and click Scan Map View.`);
      return;
    }
    onScanViewport({ lat: hub.lat, lng: hub.lng, dist: 320, label: hub.label });
    onNotify(`Scanning live traffic around ${hub.label}...`);
  };

  const handleBatchEnrichRoutes = async () => {
    const candidates = (filteredAssets.length > 0 ? filteredAssets : assets)
      .filter((a) => a.type === 'Airborne' && (!a.origin || !a.destination))
      .slice(0, 14);
    if (candidates.length === 0) {
      setEnrichStatus('Visible airborne targets already have route or registry data.');
      return;
    }
    setEnrichBusy(true);
    setEnrichStatus(`Querying HexDB routes for ${candidates.length} flights...`);
    try {
      const res = await enrichLiveRoutesBatch(
        candidates.map((a) => ({
          id: a.id,
          callsign: a.callsign,
          hex: a.id.startsWith('flt-') ? a.id.slice(4) : undefined,
        }))
      );
      const routes = res.routes || {};
      onEnrichAssets(routes);
      const resolvedCount = Object.values(routes).filter((r) => r.origin || r.destination || r.owner).length;
      setEnrichStatus(
        resolvedCount > 0
          ? `Enriched ${resolvedCount}/${candidates.length} flights with HexDB routes & registry.`
          : `Checked ${candidates.length} flights (public routes unfiled in HexDB).`
      );
      onNotify(`Enriched ${resolvedCount} live flights via HexDB.`);
    } catch (err) {
      setEnrichStatus(err instanceof Error ? err.message : 'Unable to reach HexDB route enrichment.');
    } finally {
      setEnrichBusy(false);
    }
  };

  const handleLoadDossier = async () => {
    if (!selectedAsset) return;
    setDossierLoadingId(selectedAsset.id);
    setDossierError(null);
    try {
      const originLabel = activeDetails?.route.origin
        ? `${activeDetails.route.origin.name} (${activeDetails.route.origin.icao})`
        : selectedAsset.origin;
      const destLabel = activeDetails?.route.destination
        ? `${activeDetails.route.destination.name} (${activeDetails.route.destination.icao})`
        : selectedAsset.destination;

      const dossier = await generateAssetDossierAi({
        callsign: selectedAsset.callsign,
        type: selectedAsset.type,
        organization: activeDetails?.registry.registeredOwner || selectedAsset.organization,
        registration: activeDetails?.registry.registration || selectedAsset.registration,
        aircraftOrVesselType:
          [activeDetails?.registry.manufacturer, activeDetails?.registry.model].filter(Boolean).join(' ') ||
          selectedAsset.aircraftOrVesselType,
        originLabel,
        destinationLabel: destLabel,
        country: selectedAsset.originCountry,
        mmsi: selectedAsset.mmsi,
        imo: selectedAsset.imo,
        squawk: selectedAsset.squawk,
        military: selectedAsset.military,
      });
      setDossierCache((prev) => ({ ...prev, [selectedAsset.id]: dossier }));
      onNotify(`Loaded operator, crew-role & hangar brief for ${selectedAsset.callsign}.`);
    } catch (err) {
      setDossierError(err instanceof Error ? err.message : 'Unable to generate operator/hangar brief.');
    } finally {
      setDossierLoadingId(null);
    }
  };

  const handleCopyBrief = () => {
    if (!selectedAsset) return;
    const text = buildTelemetryBriefText(selectedAsset, activeDetails, activeDossier);
    void navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(selectedAsset.id);
    window.setTimeout(() => setCopiedId((prev) => (prev === selectedAsset.id ? null : prev)), 2000);
    onNotify(`Copied telemetry brief for ${selectedAsset.callsign}.`);
  };

  const handleExportTargetPdf = () => {
    if (!selectedAsset) return;
    const sections = [
      {
        heading: 'Live Target Telemetry',
        body: [
          `Callsign / Name: ${selectedAsset.callsign}`,
          `Domain: ${selectedAsset.military ? 'Military / State Aircraft' : selectedAsset.type}`,
          `Operator: ${activeDetails?.registry.registeredOwner || selectedAsset.organization || 'Unknown'}`,
          `Registration / Tail: ${activeDetails?.registry.registration || selectedAsset.registration || 'N/A'}`,
          `Model / Class: ${
            [activeDetails?.registry.manufacturer, activeDetails?.registry.model].filter(Boolean).join(' ') ||
            selectedAsset.aircraftOrVesselType ||
            'N/A'
          }`,
          `Coordinates: ${formatCoordPair(selectedAsset.lat, selectedAsset.lng)} (${toGridLocator(
            selectedAsset.lat,
            selectedAsset.lng
          )})`,
          `Speed: ${selectedAsset.speedKnots} kt | Heading: ${selectedAsset.heading}° (${compassDirection(
            selectedAsset.heading
          )}) | Altitude: ${Math.round(selectedAsset.altitudeMeters ?? 0)} m`,
          `Last Contact (IST): ${formatIstDateTime(selectedAsset.lastPingIso)}`,
          `Source: ${selectedAsset.source || 'Desk Telemetry'}`,
        ].join('\n'),
      },
      {
        heading: 'Route & Airport / Port Registry',
        body: [
          `Origin: ${
            activeDetails?.route.origin
              ? `${activeDetails.route.origin.name} (${activeDetails.route.origin.icao}${
                  activeDetails.route.origin.iata ? `/${activeDetails.route.origin.iata}` : ''
                })`
              : selectedAsset.origin || selectedAsset.originCountry || 'Unknown'
          }`,
          `Destination: ${
            activeDetails?.route.destination
              ? `${activeDetails.route.destination.name} (${activeDetails.route.destination.icao}${
                  activeDetails.route.destination.iata ? `/${activeDetails.route.destination.iata}` : ''
                })`
              : selectedAsset.destination || 'Unknown'
          }`,
          `Route DB Source: ${activeDetails?.route.source || 'Transponder / AIS'}`,
        ].join('\n'),
      },
      {
        heading: 'Crew / Pilots & Hangar / Base Assessment',
        body: activeDossier
          ? [
              `Crew Privacy & Status: ${activeDossier.crewStatus}`,
              `Standard Crew Roles:\n${activeDossier.typicalCrewRoles.map((r) => `• ${r}`).join('\n')}`,
              `Home Base / Hangar / Port: ${activeDossier.homeBaseHangar}`,
              `Maintenance / MRO Hub: ${activeDossier.maintenanceHub}`,
              `Operator Overview: ${activeDossier.operatorOverview}`,
              `Specs & Profile: ${activeDossier.aircraftOrVesselSpecs}`,
              `Transparency Note: ${activeDossier.dataTransparency}`,
            ].join('\n\n')
          : activeDetails?.crewPrivacyNotice ||
            'Individual pilot/captain names are not publicly broadcast over ADS-B or AIS.',
      },
    ];
    downloadReportPdf(
      `meridian-target-${selectedAsset.callsign.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`,
      `Live Target Dossier — ${selectedAsset.callsign}`,
      sections,
      'Meridian Desk · Live Telemetry Command'
    );
    onNotify(`Downloaded PDF dossier for ${selectedAsset.callsign}.`);
  };

  const countryOptions = useMemo(
    () =>
      Array.from(new Set(GLOBAL_TELEMETRY_HUBS.map((h) => h.country)))
        .sort()
        .map((c) => ({ value: c })),
    []
  );

  const airportOptions = useMemo(
    () =>
      GLOBAL_TELEMETRY_HUBS.map((h) => ({
        value: h.code,
        sub: h.label,
      })),
    []
  );

  const displayedTracks = useMemo(() => {
    const q = trackQuickFilter.trim().toLowerCase();
    const narrowed = q
      ? filteredAssets.filter((a) =>
          [
            a.callsign,
            a.organization,
            a.originCountry,
            a.origin,
            a.destination,
            a.registration,
            a.aircraftOrVesselType,
            a.mmsi,
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase()
            .includes(q)
        )
      : filteredAssets;
    return sortTelemetryAssets(narrowed, sortMode, cameraCenter);
  }, [cameraCenter, filteredAssets, sortMode, trackQuickFilter]);

  const domainCounts: Record<LiveDomainKey, number> = {
    FLT: Math.max(0, liveCounts.flights - liveCounts.militaryFlights),
    MIL: liveCounts.militaryFlights,
    SEA: liveCounts.vessels,
    SUB: assets.filter((a) => a.type === 'Submarine').length,
    SAT: liveCounts.satellites,
    TRN: liveCounts.trains ?? 0,
    REF: liveCounts.referenceCorridors,
  };

  const totalLoadedCount = assets.length;
  const fallbackFlightCount = assets.filter((a) => a.type === 'Airborne' && !a.military).length;
  const fallbackMilCount = assets.filter((a) => a.type === 'Airborne' && a.military).length;
  const fallbackSeaCount = assets.filter((a) => a.type === 'Vessel').length;
  const fallbackSubCount = assets.filter((a) => a.type === 'Submarine').length;
  const fallbackSatCount = assets.filter((a) => a.type === 'Satellite').length;
  const fallbackTrainCount = assets.filter((a) => a.type === 'Train').length;

  const effectiveDomainCounts: Record<LiveDomainKey, number> = {
    FLT: domainCounts.FLT || fallbackFlightCount,
    MIL: domainCounts.MIL || fallbackMilCount,
    SEA: domainCounts.SEA || fallbackSeaCount,
    SUB: domainCounts.SUB || fallbackSubCount,
    SAT: domainCounts.SAT || fallbackSatCount,
    TRN: domainCounts.TRN || fallbackTrainCount,
    REF: domainCounts.REF || assets.filter((a) => a.verifiedLive === false && a.type !== 'Train' && a.type !== 'Submarine').length,
  };

  const domesticTotalCount = assets.filter((a) => (a.type === 'Airborne' || a.type === 'Train') && a.scope === 'domestic').length;
  const internationalTotalCount = assets.filter((a) => (a.type === 'Airborne' || a.type === 'Train') && a.scope === 'international').length;

  return (
    <div
      data-testid="telemetry-hud"
      className="absolute top-14 right-3 z-30 w-[390px] sm:w-[432px] max-w-[94vw] max-h-[82vh] flex flex-col bg-[#08101E]/97 backdrop-blur-md border border-slate-700/80 rounded-2xl shadow-2xl overflow-hidden text-slate-200"
    >
      {/* Header */}
      <div className="px-4 py-3 bg-[#0B1729] border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="h-7 w-7 rounded-lg bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center shrink-0">
            <Radar className="h-4 w-4 text-cyan-300 animate-[spin_8s_linear_infinite]" />
          </div>
          <div className="min-w-0">
            <h3 className="text-xs font-bold text-white uppercase tracking-wider font-mono truncate">
              Telemetry Command
            </h3>
            <p className="text-[10px] font-mono tabular-nums text-slate-400 truncate">
              {filteredAssets.length}/{totalLoadedCount} visible · {satelliteFeedLabel}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-semibold">
            {liveTrackLoading ? '▲ SYNC' : '● LIVE'}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Telemetry HUD"
            className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Compact Precision Status Ribbon */}
      <div className="px-4 py-2 bg-[#060C18] border-b border-slate-800/80 grid grid-cols-3 gap-2 text-[10px] font-mono tabular-nums shrink-0">
        <div>
          <span className="text-slate-500 block text-[9px]">VISIBLE LAYERS</span>
          <span className="text-cyan-300 font-semibold">{enabledDomainsCount}/7 domains</span>
        </div>
        <div>
          <span className="text-slate-500 block text-[9px]">ROUTES / ARCS</span>
          <span className="text-amber-300 font-semibold uppercase">{routeMode}</span>
        </div>
        <div>
          <span className="text-slate-500 block text-[9px]">GPS DEVICE</span>
          <span className={isGpsTracking ? 'text-sky-300 font-semibold' : 'text-slate-400'}>
            {isGpsTracking ? (gpsAccuracy ? `±${Math.round(gpsAccuracy)}m` : 'Locking') : 'Standby'}
          </span>
        </div>
      </div>

      {/* Segmented Navigation Tabs */}
      <div className="px-3 pt-2.5 pb-2 border-b border-slate-800 grid grid-cols-3 gap-1.5 shrink-0 bg-[#0A1322]">
        {(
          [
            { id: 'search', label: 'Search & Layers', icon: Search },
            { id: 'tracks', label: `Tracks (${filteredAssets.length})`, icon: Activity },
            { id: 'inspector', label: selectedAsset ? 'Inspector •' : 'Inspector', icon: Compass },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`py-1.5 px-2 rounded-lg text-[11px] font-medium flex items-center justify-center gap-1.5 transition-colors border ${
                active
                  ? 'bg-[#0F4C5C] border-teal-400/50 text-white shadow-sm'
                  : 'bg-slate-900/70 border-slate-800 text-slate-400 hover:text-slate-200 hover:bg-slate-800/80'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto desk-scroll p-3.5 space-y-3">
        {tab === 'search' && (
          <>
            {/* Quick Theater Presets */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                <span className="uppercase tracking-wider font-bold text-slate-300">
                  Quick Theater Presets
                </span>
                {hasFilters && (
                  <button
                    type="button"
                    onClick={resetAllFilters}
                    className="text-amber-300 hover:text-amber-200 inline-flex items-center gap-1"
                  >
                    <RotateCcw className="h-2.5 w-2.5" />
                    Reset
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1">
                {TELEMETRY_THEATER_PRESETS.map((preset) => {
                  const active =
                    domainFocus === preset.domain &&
                    filters.country === preset.filters.country &&
                    filters.query === preset.filters.query;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleApplyPreset(preset.id)}
                      className={`px-2 py-1 rounded-md text-[10px] font-mono border transition-colors ${
                        active
                          ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200 font-semibold'
                          : 'bg-[#060C18] border-slate-800 text-slate-300 hover:border-slate-600'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* AI Smart Search & Autofill */}
            <form
              onSubmit={(e) => void handleAiSearch(e)}
              className="rounded-xl bg-[#0B1729] border border-cyan-500/30 p-3 space-y-2"
            >
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono uppercase tracking-wider text-cyan-300 font-bold flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5" />
                  AI Telemetry Search &amp; Autofill
                </span>
                <span className="text-[9px] text-emerald-300 font-mono font-semibold">Gemini Helium</span>
              </div>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={aiQuery}
                  onChange={(e) => setAiQuery(e.target.value)}
                  placeholder='e.g. "India flights" or "Military near Qatar"'
                  aria-label="AI telemetry search prompt"
                  className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[#060C18] border border-slate-700 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-cyan-400"
                />
                <button
                  type="submit"
                  disabled={aiBusy || aiQuery.trim().length < 2}
                  className="px-2.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-[11px] font-semibold shrink-0 flex items-center gap-1"
                >
                  {aiBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                  <span>AI Fill</span>
                </button>
              </div>
              {aiNote && (
                <p className="text-[10px] text-cyan-200/90 leading-snug bg-cyan-950/40 border border-cyan-500/20 rounded-md px-2 py-1">
                  {aiNote}
                </p>
              )}
            </form>

            {/* Structured Country, Departure & Landing Filters (Custom Accessible Dark Comboboxes) */}
            <div className="rounded-xl bg-slate-900/75 border border-slate-800 p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono uppercase tracking-wider text-slate-300 font-bold">
                  Country, Corridor &amp; Airport Filter
                </span>
                <span className="text-[10px] font-mono tabular-nums text-cyan-300">
                  {filteredAssets.length} matches
                </span>
              </div>

              {/* Local / International Flights & Trains Toggle + Rail Lines */}
              <div className="rounded-lg bg-[#060C18] border border-slate-800 p-2 space-y-2">
                <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                  <span className="text-slate-300 font-semibold uppercase tracking-wide">
                    Flight &amp; Train Scope
                  </span>
                  <button
                    type="button"
                    onClick={onToggleRailLines}
                    className={`px-2 py-0.5 rounded border text-[9px] font-semibold inline-flex items-center gap-1 transition-colors ${
                      showRailLines
                        ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200'
                        : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-white'
                    }`}
                  >
                    <TrainFront className="h-3 w-3" />
                    <span>Rail Lines {showRailLines ? 'ON' : 'OFF'}</span>
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-1 text-[10px] font-mono">
                  {(
                    [
                      { id: 'ALL' as ScopeFilter, label: 'All Routes', count: domesticTotalCount + internationalTotalCount },
                      { id: 'DOMESTIC' as ScopeFilter, label: 'Local', count: domesticTotalCount },
                      { id: 'INTERNATIONAL' as ScopeFilter, label: 'Intl', count: internationalTotalCount },
                    ]
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onChangeScopeFilter(opt.id)}
                      className={`py-1 px-1.5 rounded-md border flex items-center justify-between gap-1 transition-colors ${
                        scopeFilter === opt.id
                          ? opt.id === 'INTERNATIONAL'
                            ? 'bg-fuchsia-500/25 border-fuchsia-400/60 text-fuchsia-100 font-semibold'
                            : opt.id === 'DOMESTIC'
                              ? 'bg-emerald-500/25 border-emerald-400/60 text-emerald-100 font-semibold'
                              : 'bg-[#0F4C5C] border-teal-400/60 text-white font-semibold'
                          : 'bg-slate-900/70 border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <span className="truncate">{opt.label}</span>
                      <span className="tabular-nums text-[9px] opacity-85">{opt.count}</span>
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {QUICK_COUNTRIES.map((c) => {
                    const active = filters.country.trim().toLowerCase() === c.value.toLowerCase();
                    return (
                      <button
                        key={c.label}
                        type="button"
                        onClick={() => {
                          onChangeFilters({ ...filters, country: c.value });
                          if (c.value) handleScanByField(c.value);
                        }}
                        className={`px-1.5 py-0.5 rounded text-[9px] font-mono border transition-colors ${
                          active
                            ? 'bg-cyan-500/20 border-cyan-400/60 text-cyan-200 font-semibold'
                            : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                        }`}
                      >
                        {c.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <SearchCombobox
                label="COUNTRY / AIRSPACE / RAIL"
                value={filters.country}
                options={countryOptions}
                placeholder="India, United Kingdom, Japan, USA..."
                ariaLabel="Filter telemetry by country"
                icon={<Search className="h-3 w-3 text-slate-500" />}
                onChange={(val) => onChangeFilters({ ...filters, country: val })}
                onScan={() => handleScanByField(filters.country)}
              />

              <div className="grid grid-cols-2 gap-2">
                <SearchCombobox
                  label="DEPART / ORIGIN"
                  value={filters.departure}
                  options={airportOptions}
                  placeholder="DEL, KJFK, EGLL..."
                  ariaLabel="Filter by departure airport or origin"
                  icon={<PlaneTakeoff className="h-3 w-3 text-emerald-400" />}
                  onChange={(val) => onChangeFilters({ ...filters, departure: val })}
                  onScan={() => handleScanByField(filters.departure)}
                />
                <SearchCombobox
                  label="LANDING / DEST"
                  value={filters.landing}
                  options={airportOptions}
                  placeholder="DXB, LFPG, EFHK..."
                  ariaLabel="Filter by landing airport or destination"
                  icon={<PlaneLanding className="h-3 w-3 text-amber-400" />}
                  onChange={(val) => onChangeFilters({ ...filters, landing: val })}
                  onScan={() => handleScanByField(filters.landing)}
                />
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-mono text-slate-400 block">
                  CALLSIGN / OPERATOR / MMSI / TYPE
                </label>
                <div className="relative flex items-center">
                  <input
                    type="text"
                    value={filters.query}
                    onChange={(e) => onChangeFilters({ ...filters, query: e.target.value })}
                    placeholder="e.g. AIC, QTR, Emirates, B788, ISS..."
                    aria-label="Search callsign or operator"
                    className="w-full px-2.5 pr-8 py-1.5 rounded-lg bg-[#060C18] border border-slate-700 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-teal-400"
                  />
                  {filters.query && (
                    <button
                      type="button"
                      aria-label="Clear keyword filter"
                      onClick={() => onChangeFilters({ ...filters, query: '' })}
                      className="absolute right-2 text-slate-500 hover:text-white"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {/* Batch Live HexDB Route Lookup */}
              <div className="pt-1 flex items-center justify-between gap-2">
                <button
                  type="button"
                  disabled={enrichBusy || assets.length === 0}
                  onClick={() => void handleBatchEnrichRoutes()}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 border border-slate-700 text-[10px] font-mono font-semibold text-cyan-200 inline-flex items-center gap-1.5"
                >
                  {enrichBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Route className="h-3 w-3 text-cyan-400" />}
                  <span>Enrich Live Routes (HexDB)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTab('tracks')}
                  className="px-2.5 py-1.5 rounded-lg bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-[10px] font-semibold"
                >
                  View {filteredAssets.length} Tracks →
                </button>
              </div>
              {enrichStatus && (
                <p className="text-[10px] font-mono text-cyan-300/90 leading-snug">{enrichStatus}</p>
              )}
            </div>

            {/* Map Decongestion: Visibility & Routes Toggles */}
            <div className="rounded-xl bg-slate-900/75 border border-slate-800 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-mono uppercase tracking-wider text-slate-300 font-bold flex items-center gap-1.5">
                  <Eye className="h-3.5 w-3.5 text-teal-400" />
                  Domain Layers
                </span>
                <div className="flex items-center gap-1.5 text-[10px]">
                  <button
                    type="button"
                    onClick={() =>
                      onChangeVisibility({ FLT: true, MIL: true, SEA: true, SUB: true, SAT: true, TRN: true, REF: true })
                    }
                    className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-teal-300"
                  >
                    Show All
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onChangeVisibility({ FLT: false, MIL: false, SEA: false, SUB: false, SAT: false, TRN: false, REF: false });
                      onChangeRouteMode('off');
                    }}
                    className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-rose-300 inline-flex items-center gap-1"
                  >
                    <EyeOff className="h-2.5 w-2.5" />
                    Hide All
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {(['FLT', 'MIL', 'SEA', 'SUB', 'SAT', 'TRN', 'REF'] as LiveDomainKey[]).map((key) => {
                  const meta = DOMAIN_META[key];
                  const on = visibility[key];
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => onChangeVisibility({ ...visibility, [key]: !on })}
                      className={`px-2 py-1.5 rounded-lg border text-[11px] flex items-center justify-between gap-1.5 transition-colors ${
                        on
                          ? meta.activeCls
                          : 'bg-[#060C18] border-slate-800 text-slate-500 hover:text-slate-300'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span className={`h-2 w-2 rounded-full shrink-0 ${on ? meta.dotCls : 'bg-slate-600'}`} />
                        <span className="truncate font-medium">{meta.label}</span>
                      </span>
                      <span className="font-mono tabular-nums text-[10px] shrink-0">
                        {effectiveDomainCounts[key]}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="pt-2 border-t border-slate-800 space-y-1.5">
                <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                  <span className="flex items-center gap-1">
                    <Route className="h-3 w-3 text-teal-400" />
                    LIVE ROUTES &amp; ORBIT ARCS
                  </span>
                  <span className="uppercase text-amber-300 font-semibold">{routeMode}</span>
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {(
                    [
                      { id: 'off', label: 'Hidden' },
                      { id: 'selected', label: 'Selected Only' },
                      { id: 'all', label: 'Show All' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onChangeRouteMode(opt.id)}
                      className={`py-1.5 rounded-lg text-[10px] font-semibold border transition-colors ${
                        routeMode === opt.id
                          ? 'bg-[#0F4C5C] border-teal-400/60 text-white'
                          : 'bg-[#060C18] border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Live Scan Actions */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={liveTrackLoading}
                onClick={() => onScanViewport()}
                className="py-2 px-3 rounded-lg bg-amber-600/90 hover:bg-amber-500 disabled:opacity-50 text-white text-[11px] font-semibold flex items-center justify-center gap-1.5"
              >
                <Compass className="h-3.5 w-3.5" />
                <span>Scan Map View</span>
              </button>
              <button
                type="button"
                disabled={liveTrackLoading}
                onClick={onRefreshAll}
                className="py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-teal-300 text-[11px] font-semibold flex items-center justify-center gap-1.5 border border-slate-700"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${liveTrackLoading ? 'animate-spin' : ''}`} />
                <span>{liveTrackLoading ? 'Syncing...' : 'Refresh All'}</span>
              </button>
            </div>

            <div className="rounded-lg bg-[#060C18] border border-slate-800 px-2.5 py-1.5 text-[9px] font-mono text-slate-400 leading-relaxed">
              <div>
                ADSB.lol: <span className="text-slate-200">{liveFeedStatus.flights || 'syncing'}</span> · AIS:{' '}
                <span className="text-slate-200">{liveFeedStatus.vessels || 'syncing'}</span>
              </div>
              <div>
                Satellites: <span className="text-slate-200">{liveFeedStatus.satellites || 'syncing'}</span> · Rail:{' '}
                <span className="text-emerald-300">{liveFeedStatus.trains || 'syncing'}</span> · USGS EQ:{' '}
                <span className="text-amber-300">{liveEarthquakeCount}</span>
              </div>
            </div>
          </>
        )}

        {tab === 'tracks' && (
          <div className="space-y-2.5">
            <div className="flex flex-wrap gap-1 text-[9px] font-mono">
              {(['ALL', 'FLT', 'MIL', 'SEA', 'SUB', 'SAT', 'TRN', 'REF'] as const).map((id) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => onChangeDomainFocus(id)}
                  className={`flex-1 min-w-[38px] py-1.5 rounded-md border text-center transition-colors ${
                    domainFocus === id
                      ? 'bg-[#0F4C5C] border-teal-400/60 text-white font-bold'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                  }`}
                >
                  {id}
                </button>
              ))}
            </div>

            {/* Quick In-Tab Filter + Sort */}
            <div className="flex items-center gap-1.5">
              <div className="relative flex-1 min-w-0">
                <Search className="h-3 w-3 text-slate-500 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={trackQuickFilter}
                  onChange={(e) => setTrackQuickFilter(e.target.value)}
                  placeholder="Filter list by callsign, reg, port..."
                  aria-label="Filter visible tracks"
                  className="w-full pl-7 pr-6 py-1.5 rounded-lg bg-[#060C18] border border-slate-700 text-[11px] text-white placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-cyan-400"
                />
                {trackQuickFilter && (
                  <button
                    type="button"
                    aria-label="Clear tracks filter"
                    onClick={() => setTrackQuickFilter('')}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
              <select
                aria-label="Sort live targets"
                value={sortMode}
                onChange={(e) => setSortMode(e.target.value as TelemetrySortMode)}
                className="px-2 py-1.5 rounded-lg bg-[#060C18] border border-slate-700 text-[11px] font-mono text-slate-200 focus:outline-none focus:ring-1 focus:ring-cyan-400 shrink-0"
              >
                <option value="speed">Speed ↓</option>
                <option value="altitude">Altitude ↓</option>
                <option value="distance">Nearest Map</option>
                <option value="military">Mil First</option>
                <option value="callsign">Callsign A-Z</option>
              </select>
            </div>

            {displayedTracks.length === 0 ? (
              <div className="rounded-xl bg-slate-900/60 border border-slate-800 p-5 text-center space-y-2.5">
                <p className="text-xs text-slate-300 font-medium">No live targets match your current filters.</p>
                <p className="text-[11px] text-slate-500">
                  {enabledDomainsCount === 0
                    ? 'All target domains are currently hidden.'
                    : 'Clear Country/Route filters or scan your current sector to pull local flights.'}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={resetAllFilters}
                    className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-medium"
                  >
                    Reset Filters &amp; Show All
                  </button>
                  <button
                    type="button"
                    onClick={() => onScanViewport()}
                    className="px-3 py-1.5 rounded-lg bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-xs font-medium"
                  >
                    Scan Current Map View
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-1.5">
                {displayedTracks.slice(0, 90).map((a) => {
                  const dk = getAssetDomainKey(a);
                  const isSel = selectedAsset?.id === a.id;
                  const distKm = Math.round(haversineDistanceKm(cameraCenter, { lat: a.lat, lng: a.lng }));
                  return (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => {
                        onSelectAsset(a, true);
                        setTab('inspector');
                      }}
                      className={`w-full text-left p-2.5 rounded-xl border transition-colors ${
                        isSel
                          ? 'bg-teal-950/60 border-teal-400/60 text-white'
                          : 'bg-slate-900/70 border-slate-800 hover:border-slate-600 text-slate-200'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className={`h-2 w-2 rounded-full shrink-0 ${DOMAIN_META[dk].dotCls}`} />
                            <span className="text-xs font-bold font-mono truncate">{a.callsign}</span>
                            {a.scope && (
                              <span
                                className={`text-[8px] font-mono px-1 py-0.5 rounded uppercase font-bold shrink-0 ${
                                  a.scope === 'international'
                                    ? 'bg-fuchsia-500/20 text-fuchsia-200 border border-fuchsia-400/40'
                                    : 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/40'
                                }`}
                              >
                                {a.scope === 'international' ? 'INTL' : 'LOCAL'}
                              </span>
                            )}
                            {a.origin && a.destination && (
                              <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-cyan-950/80 border border-cyan-500/30 text-cyan-200 shrink-0">
                                {a.origin} → {a.destination}
                              </span>
                            )}
                          </div>
                          <p className="text-[10px] text-slate-400 truncate mt-0.5">
                            {a.organization || a.originCountry || a.type}
                          </p>
                        </div>
                        <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-slate-950 border border-slate-700 text-slate-300 shrink-0 font-bold">
                          {dk}
                        </span>
                      </div>
                      <div className="mt-1.5 flex items-center justify-between text-[10px] font-mono tabular-nums text-slate-400">
                        <span className="truncate max-w-[195px]">
                          {!a.origin && a.destination
                            ? `→ ${a.destination}`
                            : a.aircraftOrVesselType || a.originCountry || a.status}
                        </span>
                        <span className="shrink-0 text-slate-300">
                          {a.type === 'Train'
                            ? `${Math.round(a.speedKnots * 1.852)} km/h`
                            : `${a.speedKnots} kt`}{' '}
                          · {distKm} km
                        </span>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {tab === 'inspector' && (
          <>
            {!selectedAsset ? (
              <div className="rounded-xl bg-slate-900/60 border border-slate-800 p-6 text-center space-y-2">
                <Compass className="h-7 w-7 text-slate-500 mx-auto" />
                <p className="text-xs font-semibold text-slate-300">No Live Target Selected</p>
                <p className="text-[11px] text-slate-500">
                  Click any plane, vessel, or satellite on the map — or pick one from the Tracks tab — to inspect live registry data, origin/landing airports, 24h IST timestamps, and hangar/base details.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {/* Target Header */}
                <div className="rounded-xl bg-slate-900/90 border border-slate-700/80 p-3 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 mb-1">
                        <span className="text-[9px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-800 text-slate-200 border border-slate-700 uppercase">
                          {selectedAsset.military ? 'MIL / STATE' : selectedAsset.type}
                        </span>
                        <span
                          className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded uppercase ${
                            selectedAsset.verifiedLive
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                              : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                          }`}
                        >
                          {selectedAsset.verifiedLive
                            ? 'Verified Live'
                            : selectedAsset.type === 'Train'
                              ? 'Corridor Rail'
                              : 'Unclassified Ref'}
                        </span>
                        {selectedAsset.scope && (
                          <span
                            className={`text-[9px] font-mono font-bold px-1.5 py-0.5 rounded uppercase ${
                              selectedAsset.scope === 'international'
                                ? 'bg-fuchsia-500/20 text-fuchsia-200 border border-fuchsia-400/40'
                                : 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/40'
                            }`}
                          >
                            {selectedAsset.scope === 'international' ? 'International' : 'Local / Domestic'}
                          </span>
                        )}
                      </div>
                      <h4 className="text-sm font-bold text-white font-mono truncate">
                        {selectedAsset.callsign}
                      </h4>
                      <p className="text-[11px] text-teal-300 font-medium truncate">
                        {activeDetails?.registry.registeredOwner || selectedAsset.organization || selectedAsset.originCountry}
                      </p>
                    </div>
                    {selectedAsset.type === 'Airborne' ? (
                      <HeadingTriangleIcon
                        heading={selectedAsset.heading}
                        className="h-5 w-5 text-amber-400 shrink-0"
                      />
                    ) : selectedAsset.type === 'Satellite' ? (
                      <Satellite className="h-5 w-5 text-violet-400 shrink-0" />
                    ) : selectedAsset.type === 'Train' ? (
                      <TrainFront className={`h-5 w-5 shrink-0 ${selectedAsset.scope === 'international' ? 'text-fuchsia-400' : 'text-emerald-400'}`} />
                    ) : (
                      <Ship className="h-5 w-5 text-sky-400 shrink-0" />
                    )}
                  </div>

                  {/* 4-Card Telemetry Readout */}
                  <div className="grid grid-cols-2 gap-1.5 text-[10px] font-mono tabular-nums">
                    <div className="rounded-lg bg-[#060C18] border border-slate-800 p-2">
                      <span className="text-slate-500 block text-[9px]">SPEED</span>
                      <span className="text-white font-bold text-xs">
                        {selectedAsset.type === 'Train'
                          ? `${Math.round(selectedAsset.speedKnots * 1.852)} km/h`
                          : `${selectedAsset.speedKnots} kt`}
                      </span>
                    </div>
                    <div className="rounded-lg bg-[#060C18] border border-slate-800 p-2">
                      <span className="text-slate-500 block text-[9px]">HEADING</span>
                      <span className="text-white font-bold text-xs">
                        {selectedAsset.heading}° {compassDirection(selectedAsset.heading)}
                      </span>
                    </div>
                    <div className="rounded-lg bg-[#060C18] border border-slate-800 p-2">
                      <span className="text-slate-500 block text-[9px]">ALTITUDE</span>
                      <span className="text-white font-bold text-xs">
                        {(selectedAsset.altitudeMeters ?? 0) > 1000
                          ? `${((selectedAsset.altitudeMeters ?? 0) / 1000).toFixed(1)} km`
                          : `${Math.round(selectedAsset.altitudeMeters ?? 0)} m`}
                      </span>
                    </div>
                    <div className="rounded-lg bg-[#060C18] border border-slate-800 p-2">
                      <span className="text-slate-500 block text-[9px]">LAST PING (24H IST)</span>
                      <span className="text-cyan-300 font-bold text-[11px] truncate block">
                        {formatIstShortTime(selectedAsset.lastPingIso)}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-slate-400 px-0.5">
                    <span>Grid {toGridLocator(selectedAsset.lat, selectedAsset.lng)}</span>
                    <span>
                      {selectedAsset.etaUtc ? `ETA ${formatIstShortTime(selectedAsset.etaUtc)}` : 'Live Stream'}
                    </span>
                  </div>
                </div>

                {/* Verified Live Registry & Route (HexDB / AIS) */}
                <div className="rounded-xl bg-slate-900/80 border border-slate-800 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-slate-300 font-bold flex items-center gap-1.5">
                      <Building2 className="h-3.5 w-3.5 text-teal-400" />
                      {selectedAsset.type === 'Train' ? 'Operator & Rail Corridor' : 'Registry & Flight / Sea Route'}
                    </span>
                    <button
                      type="button"
                      disabled={detailsLoadingId === selectedAsset.id}
                      onClick={() => loadAssetDetails(selectedAsset, true)}
                      className="text-[10px] font-mono text-cyan-300 hover:text-cyan-200 inline-flex items-center gap-1"
                    >
                      {detailsLoadingId === selectedAsset.id ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <RefreshCw className="h-3 w-3" />
                      )}
                      <span>Lookup Route</span>
                    </button>
                  </div>

                  {/* Origin -> Destination Banner */}
                  {(activeDetails?.route.origin ||
                    activeDetails?.route.destination ||
                    selectedAsset.origin ||
                    selectedAsset.destination) && (
                    <div className="rounded-lg bg-[#060C18] border border-slate-800 p-2.5 flex items-center justify-between gap-2 text-[11px]">
                      <div className="min-w-0">
                        <span className="text-[9px] font-mono text-emerald-400 block">DEPART</span>
                        <span className="font-mono font-bold text-white truncate block">
                          {activeDetails?.route.origin
                            ? `${activeDetails.route.origin.iata || activeDetails.route.origin.icao}`
                            : selectedAsset.origin || selectedAsset.originCountry || '—'}
                        </span>
                        <span className="text-[9px] text-slate-400 truncate block">
                          {activeDetails?.route.origin?.name || 'Transponder region'}
                        </span>
                      </div>
                      <span className="text-slate-500 font-mono text-xs shrink-0">→</span>
                      <div className="min-w-0 text-right">
                        <span className="text-[9px] font-mono text-amber-400 block">LANDING / DEST</span>
                        <span className="font-mono font-bold text-white truncate block">
                          {activeDetails?.route.destination
                            ? `${activeDetails.route.destination.iata || activeDetails.route.destination.icao}`
                            : selectedAsset.destination || '—'}
                        </span>
                        <span className="text-[9px] text-slate-400 truncate block">
                          {activeDetails?.route.destination?.name || activeDetails?.route.destinationLabel || 'Open AIS/ADS-B'}
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[10px] font-mono">
                    <div>
                      <span className="text-slate-500 block text-[9px]">REG / TAIL</span>
                      <span className="text-slate-200 font-semibold">
                        {activeDetails?.registry.registration || selectedAsset.registration || 'N/A'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[9px]">MODEL / CLASS</span>
                      <span className="text-slate-200 font-semibold truncate block">
                        {[activeDetails?.registry.manufacturer, activeDetails?.registry.model].filter(Boolean).join(' ') ||
                          selectedAsset.aircraftOrVesselType ||
                          'N/A'}
                      </span>
                    </div>
                    {selectedAsset.mmsi && (
                      <div>
                        <span className="text-slate-500 block text-[9px]">MMSI</span>
                        <span className="text-slate-200 font-semibold">{selectedAsset.mmsi}</span>
                      </div>
                    )}
                    {selectedAsset.imo && (
                      <div>
                        <span className="text-slate-500 block text-[9px]">IMO</span>
                        <span className="text-slate-200 font-semibold">{selectedAsset.imo}</span>
                      </div>
                    )}
                    {selectedAsset.squawk && (
                      <div>
                        <span className="text-slate-500 block text-[9px]">SQUAWK</span>
                        <span className="text-amber-300 font-semibold">{selectedAsset.squawk}</span>
                      </div>
                    )}
                  </div>
                  <p className="text-[9px] font-mono text-slate-500">
                    {activeDetails?.registry.source || selectedAsset.source}
                    {activeDetails?.route.source ? ` · ${activeDetails.route.source}` : ''}
                    {activeDetails?.fetchedAt ? ` · Synced ${formatIstShortTime(activeDetails.fetchedAt)}` : ''}
                  </p>
                </div>

                {/* Pilots / Crew & Hangar / Home-Base Intelligence */}
                <div className="rounded-xl bg-[#0D1E2E] border border-teal-500/25 p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-teal-300 font-bold flex items-center gap-1.5">
                      <Users className="h-3.5 w-3.5" />
                      {selectedAsset.type === 'Vessel'
                        ? 'Crew & Home Port'
                        : selectedAsset.type === 'Train'
                          ? 'Driver / Crew & Depot'
                          : 'Pilots / Crew & Hangar'}
                    </span>
                    <button
                      type="button"
                      disabled={dossierLoadingId === selectedAsset.id}
                      onClick={() => void handleLoadDossier()}
                      className="px-2 py-1 rounded-md bg-teal-600 hover:bg-teal-500 disabled:opacity-50 text-white text-[10px] font-semibold flex items-center gap-1"
                    >
                      {dossierLoadingId === selectedAsset.id ? (
                        <Loader2 className="h-3 w-3 animate-spin" />
                      ) : (
                        <Sparkles className="h-3 w-3" />
                      )}
                      <span>{activeDossier ? 'Refresh Brief' : 'Load AI Brief'}</span>
                    </button>
                  </div>

                  {/* Honest privacy/real-data notice */}
                  <div className="rounded-lg bg-amber-950/35 border border-amber-500/25 p-2 flex items-start gap-2 text-[10px] text-amber-200/90 leading-snug">
                    <ShieldAlert className="h-3.5 w-3.5 text-amber-400 shrink-0 mt-0.5" />
                    <span>
                      {activeDossier?.crewStatus ||
                        activeDetails?.crewPrivacyNotice ||
                        'Individual pilot/captain names are not publicly broadcast over ADS-B or AIS for privacy and security. Load the AI brief for standard crew roles and operator hangar/home-port context.'}
                    </span>
                  </div>

                  {dossierError && (
                    <p className="text-[10px] text-rose-300 bg-rose-950/40 border border-rose-500/30 rounded px-2 py-1">
                      {dossierError}
                    </p>
                  )}

                  {activeDossier && (
                    <div className="space-y-2 text-[10px] leading-snug">
                      <div className="rounded-lg bg-[#060C18] border border-slate-800 p-2 space-y-1">
                        <span className="text-[9px] font-mono text-teal-400 uppercase font-bold flex items-center gap-1">
                          <Anchor className="h-3 w-3" />
                          {selectedAsset.type === 'Vessel' ? 'Home Port & Flag Registry' : 'Home Base / Main Hangar'}
                        </span>
                        <p className="text-slate-200">{activeDossier.homeBaseHangar}</p>
                        <p className="text-slate-400 pt-0.5">
                          <strong className="text-slate-300">MRO / Maintenance:</strong> {activeDossier.maintenanceHub}
                        </p>
                      </div>

                      <div className="rounded-lg bg-[#060C18] border border-slate-800 p-2 space-y-1">
                        <span className="text-[9px] font-mono text-slate-400 uppercase font-bold">
                          Standard Crew Complement &amp; Roles
                        </span>
                        <ul className="space-y-0.5 text-slate-200 list-disc list-inside">
                          {activeDossier.typicalCrewRoles.map((role, idx) => (
                            <li key={idx}>{role}</li>
                          ))}
                        </ul>
                      </div>

                      <div className="space-y-1 text-slate-300">
                        <p>{activeDossier.operatorOverview}</p>
                        <p className="text-slate-400">
                          <strong className="text-slate-300">Specs:</strong> {activeDossier.aircraftOrVesselSpecs}
                        </p>
                        <p className="text-slate-400">
                          <strong className="text-slate-300">Typical Corridors:</strong> {activeDossier.typicalRoutes}
                        </p>
                        <p className="text-[9px] font-mono text-slate-500 pt-1 border-t border-slate-800">
                          {activeDossier.dataTransparency}
                        </p>
                      </div>
                    </div>
                  )}
                </div>

                {/* Waypoints */}
                {selectedAsset.waypoints && selectedAsset.waypoints.length > 0 && (
                  <div className="rounded-xl bg-slate-900/75 border border-slate-800 p-3 space-y-1.5">
                    <p className="text-[10px] font-mono uppercase text-slate-400 font-bold">
                      Projected Path &amp; IST Timings
                    </p>
                    <div className="max-h-28 overflow-y-auto desk-scroll space-y-1">
                      {selectedAsset.waypoints.slice(0, 8).map((wp, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between text-[10px] font-mono text-slate-300"
                        >
                          <span className="truncate">{wp.label || `WP-${idx + 1}`}</span>
                          <span className="text-slate-400 tabular-nums shrink-0">
                            {wp.lat.toFixed(2)}, {wp.lng.toFixed(2)} · {formatIstShortTime(wp.timestamp)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Quick Actions */}
                <div className="grid grid-cols-5 gap-1.5">
                  <button
                    type="button"
                    onClick={onCenterTarget}
                    className="py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-semibold inline-flex items-center justify-center gap-1"
                  >
                    <Crosshair className="h-3 w-3" />
                    <span>Center</span>
                  </button>
                  <button
                    type="button"
                    onClick={onToggleTrackLock}
                    className={`py-1.5 rounded-lg text-[10px] font-semibold inline-flex items-center justify-center gap-1 border transition-colors ${
                      trackLock
                        ? 'bg-cyan-600 border-cyan-400 text-white'
                        : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200'
                    }`}
                  >
                    <Lock className="h-3 w-3" />
                    <span>{trackLock ? 'Locked' : 'Follow'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyBrief}
                    className="py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-semibold inline-flex items-center justify-center gap-1"
                  >
                    {copiedId === selectedAsset.id ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                    <span>{copiedId === selectedAsset.id ? 'Copied' : 'Brief'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onPinAsset(selectedAsset)}
                    className="py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-teal-300 text-[10px] font-semibold inline-flex items-center justify-center gap-1"
                  >
                    <MapPin className="h-3 w-3" />
                    <span>Pin</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportTargetPdf}
                    className="py-1.5 rounded-lg bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-[10px] font-semibold inline-flex items-center justify-center gap-1"
                  >
                    <Download className="h-3 w-3" />
                    <span>PDF</span>
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Footer Quick Bar */}
      <div className="px-3.5 py-2 bg-[#060C18] border-t border-slate-800 flex items-center justify-between gap-2 shrink-0 text-[10px] font-mono tabular-nums">
        <button
          type="button"
          onClick={onToggleFollowGps}
          className={`px-2 py-1 rounded-md font-semibold transition-colors ${
            followGps ? 'bg-sky-600 text-white' : 'bg-slate-800 text-slate-400 hover:text-white'
          }`}
        >
          {followGps ? 'GPS Follow ON' : 'Free Camera'}
        </button>
        <span className="text-slate-400 truncate">
          {selectedAsset ? formatCoordPair(selectedAsset.lat, selectedAsset.lng) : 'Select target for HexDB + IST brief'}
        </span>
      </div>
    </div>
  );
}
