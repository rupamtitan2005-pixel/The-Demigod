import { useEffect, useState } from 'react';
import {
  Activity,
  Anchor,
  Building2,
  Compass,
  Download,
  Eye,
  EyeOff,
  Loader2,
  MapPin,
  Navigation,
  PlaneLanding,
  PlaneTakeoff,
  Radar,
  RefreshCw,
  Route,
  Satellite,
  Search,
  ShieldAlert,
  Ship,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import type { RealTimeAsset } from './MapWorkspace';
import { compassDirection, formatCoordPair, toGridLocator } from '../utils/geo';
import {
  countEnabledDomains,
  getAssetDomainKey,
  GLOBAL_TELEMETRY_HUBS,
  resolveGeoHub,
  type AssetDossierAiResponse,
  type LiveAssetDetailsResponse,
  type LiveAssetVisibility,
  type LiveDomainKey,
  type LiveRouteDisplayMode,
  type LiveTelemetryFilters,
} from '../utils/telemetry';
import {
  fetchLiveAssetDetails,
  generateAssetDossierAi,
  parseTelemetrySearchAi,
} from '../utils/ai';
import { downloadReportPdf } from '../utils/pdf';

interface TelemetryHudProps {
  assets: RealTimeAsset[];
  filteredAssets: RealTimeAsset[];
  selectedAsset: RealTimeAsset | null;
  liveCounts: {
    flights: number;
    militaryFlights: number;
    vessels: number;
    satellites: number;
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
  onChangeVisibility: (next: LiveAssetVisibility) => void;
  onChangeRouteMode: (mode: LiveRouteDisplayMode) => void;
  onChangeFilters: (next: LiveTelemetryFilters) => void;
  onChangeDomainFocus: (domain: 'ALL' | LiveDomainKey) => void;
  onSelectAsset: (asset: RealTimeAsset, focus?: boolean) => void;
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
  SAT: {
    label: 'Satellites',
    short: 'SAT',
    activeCls: 'bg-violet-500/20 border-violet-400/60 text-violet-200',
    dotCls: 'bg-violet-400',
  },
  REF: {
    label: 'Ref Lanes',
    short: 'REF',
    activeCls: 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200',
    dotCls: 'bg-emerald-400',
  },
};

export function TelemetryHud({
  assets,
  filteredAssets,
  selectedAsset,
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
  onChangeVisibility,
  onChangeRouteMode,
  onChangeFilters,
  onChangeDomainFocus,
  onSelectAsset,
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
  useEffect(() => {
    if (!selectedAsset || detailsCache[selectedAsset.id]) return;
    let cancelled = false;
    setDetailsLoadingId(selectedAsset.id);

    const apiType =
      selectedAsset.type === 'Airborne'
        ? 'flight'
        : selectedAsset.type === 'Satellite'
          ? 'satellite'
          : selectedAsset.type === 'Submarine'
            ? 'submarine'
            : 'vessel';

    fetchLiveAssetDetails({
      id: selectedAsset.id,
      callsign: selectedAsset.callsign,
      type: apiType,
      hex: selectedAsset.id.startsWith('flt-') ? selectedAsset.id.slice(4) : undefined,
      reg: selectedAsset.registration,
      org: selectedAsset.organization,
      mmsi: selectedAsset.mmsi,
      imo: selectedAsset.imo,
      shipType: selectedAsset.aircraftOrVesselType,
      dest: selectedAsset.destination,
    })
      .then((res) => {
        if (!cancelled) {
          setDetailsCache((prev) => ({ ...prev, [selectedAsset.id]: res }));
        }
      })
      .catch(() => {
        // graceful fallback to base transponder fields
      })
      .finally(() => {
        if (!cancelled) setDetailsLoadingId(null);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedAsset, detailsCache]);

  const activeDetails = selectedAsset ? detailsCache[selectedAsset.id] : undefined;
  const activeDossier = selectedAsset ? dossierCache[selectedAsset.id] : undefined;
  const enabledDomainsCount = countEnabledDomains(visibility);
  const hasFilters = Boolean(
    filters.query.trim() || filters.country.trim() || filters.departure.trim() || filters.landing.trim()
  );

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
          dist: 250,
          label: parsed.scanLabel || parsed.country || raw,
        });
      }
      setTab('tracks');
      onNotify(`AI autofilled telemetry search: ${parsed.scanLabel || parsed.country || raw}`);
    } catch (err) {
      // Fallback gracefully using built-in global hub dictionary
      const hub = resolveGeoHub(raw);
      if (hub) {
        onChangeFilters({ query: '', country: hub.country, departure: '', landing: '' });
        onScanViewport({ lat: hub.lat, lng: hub.lng, dist: 250, label: hub.label });
        setAiNote(`Matched hub directory: ${hub.label} (AI parser unavailable).`);
        setTab('tracks');
      } else {
        setAiNote(err instanceof Error ? err.message : 'Unable to run AI telemetry autofill.');
      }
    } finally {
      setAiBusy(false);
    }
  };

  const handleScanByField = (raw: string) => {
    const hub = resolveGeoHub(raw);
    if (!hub) {
      onNotify(`No built-in coordinates for "${raw}". Try AI Autofill or pan the map and click Scan View.`);
      return;
    }
    onScanViewport({ lat: hub.lat, lng: hub.lng, dist: 250, label: hub.label });
    onNotify(`Scanning live traffic around ${hub.label}...`);
  };

  const handleLoadDossier = async () => {
    if (!selectedAsset) return;
    setDossierLoadingId(selectedAsset.id);
    setDossierError(null);
    try {
      const originLabel = activeDetails?.route.origin
        ? `${activeDetails.route.origin.name} (${activeDetails.route.origin.icao})`
        : undefined;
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
              : selectedAsset.originCountry || 'Unknown'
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

  const countryOptions = Array.from(new Set(GLOBAL_TELEMETRY_HUBS.map((h) => h.country))).sort();
  const airportOptions = GLOBAL_TELEMETRY_HUBS.map((h) => `${h.code} — ${h.label}`);

  const domainCounts: Record<LiveDomainKey, number> = {
    FLT: Math.max(0, liveCounts.flights - liveCounts.militaryFlights),
    MIL: liveCounts.militaryFlights,
    SEA: liveCounts.vessels,
    SAT: liveCounts.satellites,
    REF: liveCounts.referenceCorridors,
  };

  return (
    <div className="absolute top-14 right-3 z-30 w-[380px] sm:w-[416px] max-w-[94vw] max-h-[82vh] flex flex-col bg-[#08101E]/97 backdrop-blur-md border border-slate-700/80 rounded-2xl shadow-2xl overflow-hidden text-slate-200">
      {/* Header */}
      <div className="px-4 py-3 bg-gradient-to-r from-[#0B1729] to-[#0D2134] border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="h-7 w-7 rounded-lg bg-teal-500/15 border border-teal-400/30 flex items-center justify-center shrink-0">
            <Radar className="h-4 w-4 text-teal-300 animate-spin" style={{ animationDuration: '8s' }} />
          </div>
          <div className="min-w-0">
            <h3 className="text-xs font-bold text-white uppercase tracking-wider font-mono truncate">
              Telemetry Command
            </h3>
            <p className="text-[10px] font-mono text-slate-400 truncate">
              {filteredAssets.length}/{assets.length} shown · {satelliteFeedLabel}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 font-semibold flex items-center gap-1">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
            LIVE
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

      {/* Compact Status Strip */}
      <div className="px-4 py-2 bg-[#060C18] border-b border-slate-800/80 grid grid-cols-3 gap-2 text-[10px] font-mono shrink-0">
        <div>
          <span className="text-slate-500 block text-[9px]">VISIBLE LAYERS</span>
          <span className="text-teal-300 font-semibold">{enabledDomainsCount}/5 domains</span>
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
      <div className="flex-1 overflow-y-auto desk-scroll p-3.5 space-y-3.5">
        {tab === 'search' && (
          <>
            {/* AI Smart Search & Autofill */}
            <form
              onSubmit={(e) => void handleAiSearch(e)}
              className="rounded-xl bg-gradient-to-br from-[#0E2433] to-[#0A1626] border border-teal-500/30 p-3 space-y-2"
            >
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono uppercase tracking-wider text-teal-300 font-bold flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5" />
                  AI Telemetry Search &amp; Autofill
                </span>
                <span className="text-[9px] text-slate-400 font-mono">NL → Filters + Scan</span>
              </div>
              <div className="flex gap-1.5">
                <input
                  type="text"
                  value={aiQuery}
                  onChange={(e) => setAiQuery(e.target.value)}
                  placeholder='e.g. "Military flights near Qatar" or "DEL to LHR"'
                  aria-label="AI telemetry search prompt"
                  className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg bg-[#060C18] border border-slate-700 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-teal-400"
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
                <p className="text-[10px] text-teal-200/90 leading-snug bg-teal-950/50 border border-teal-500/20 rounded-md px-2 py-1">
                  {aiNote}
                </p>
              )}
            </form>

            {/* Structured Country, Departure & Landing Filters */}
            <div className="rounded-xl bg-slate-900/75 border border-slate-800 p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono uppercase tracking-wider text-slate-300 font-bold">
                  Country &amp; Route Search
                </span>
                {hasFilters && (
                  <button
                    type="button"
                    onClick={() => {
                      onChangeFilters({ query: '', country: '', departure: '', landing: '' });
                      setAiNote(null);
                    }}
                    className="text-[10px] text-amber-300 hover:text-amber-200 underline"
                  >
                    Clear Filters
                  </button>
                )}
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-mono text-slate-400 flex items-center justify-between">
                  <span>COUNTRY / REGION</span>
                  {filters.country.trim() && (
                    <button
                      type="button"
                      onClick={() => handleScanByField(filters.country)}
                      className="text-teal-300 hover:text-teal-200 underline"
                    >
                      Scan Country Live
                    </button>
                  )}
                </label>
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    list="telemetry-country-list"
                    value={filters.country}
                    onChange={(e) => onChangeFilters({ ...filters, country: e.target.value })}
                    placeholder="India, United Kingdom, Qatar, USA..."
                    aria-label="Filter telemetry by country"
                    className="w-full pl-8 pr-2.5 py-1.5 rounded-lg bg-[#060C18] border border-slate-700 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-teal-400"
                  />
                  <datalist id="telemetry-country-list">
                    {countryOptions.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <label className="text-[10px] font-mono text-slate-400 flex items-center gap-1">
                    <PlaneTakeoff className="h-3 w-3 text-emerald-400" />
                    <span>DEPART / ORIGIN</span>
                  </label>
                  <input
                    list="telemetry-airport-list"
                    value={filters.departure}
                    onChange={(e) => onChangeFilters({ ...filters, departure: e.target.value.split(' — ')[0] })}
                    placeholder="DEL, JFK, LHR..."
                    aria-label="Filter by departure airport or origin"
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#060C18] border border-slate-700 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-emerald-400"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[10px] font-mono text-slate-400 flex items-center gap-1">
                    <PlaneLanding className="h-3 w-3 text-amber-400" />
                    <span>LANDING / DEST</span>
                  </label>
                  <input
                    list="telemetry-airport-list"
                    value={filters.landing}
                    onChange={(e) => onChangeFilters({ ...filters, landing: e.target.value.split(' — ')[0] })}
                    placeholder="DXB, CDG, HEL..."
                    aria-label="Filter by landing airport or destination"
                    className="w-full px-2.5 py-1.5 rounded-lg bg-[#060C18] border border-slate-700 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-amber-400"
                  />
                </div>
                <datalist id="telemetry-airport-list">
                  {airportOptions.map((opt) => (
                    <option key={opt} value={opt} />
                  ))}
                </datalist>
              </div>

              <div className="space-y-1">
                <label className="text-[10px] font-mono text-slate-400">CALLSIGN / OPERATOR / MMSI / TYPE</label>
                <input
                  type="text"
                  value={filters.query}
                  onChange={(e) => onChangeFilters({ ...filters, query: e.target.value })}
                  placeholder="e.g. QTR, Emirates, B788, Sentinel, tanker..."
                  aria-label="Search callsign or operator"
                  className="w-full px-2.5 py-1.5 rounded-lg bg-[#060C18] border border-slate-700 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:ring-1 focus:ring-teal-400"
                />
              </div>
            </div>

            {/* Map Decongestion: Visibility & Routes Toggles */}
            <div className="rounded-xl bg-slate-900/75 border border-slate-800 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-mono uppercase tracking-wider text-slate-300 font-bold flex items-center gap-1.5">
                  <Eye className="h-3.5 w-3.5 text-teal-400" />
                  Map Visibility (Decongest)
                </span>
                <div className="flex items-center gap-1.5 text-[10px]">
                  <button
                    type="button"
                    onClick={() =>
                      onChangeVisibility({ FLT: true, MIL: true, SEA: true, SAT: true, REF: true })
                    }
                    className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-teal-300"
                  >
                    Show All
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onChangeVisibility({ FLT: false, MIL: false, SEA: false, SAT: false, REF: false });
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
                {(['FLT', 'MIL', 'SEA', 'SAT', 'REF'] as LiveDomainKey[]).map((key) => {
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
                      <span className="font-mono text-[10px] shrink-0">{domainCounts[key]}</span>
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

            <p className="text-[9px] font-mono text-slate-500 leading-relaxed">
              ADSB.lol: {liveFeedStatus.flights || 'syncing'} · AIS: {liveFeedStatus.vessels || 'syncing'} · Satellites: {liveFeedStatus.satellites || 'syncing'} · USGS EQ: {liveEarthquakeCount}
            </p>
          </>
        )}

        {tab === 'tracks' && (
          <div className="space-y-2.5">
            <div className="grid grid-cols-6 gap-1 text-[9px] font-mono">
              {(['ALL', 'FLT', 'MIL', 'SEA', 'SAT', 'REF'] as const).map((id) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => onChangeDomainFocus(id)}
                  className={`py-1.5 rounded-md border text-center transition-colors ${
                    domainFocus === id
                      ? 'bg-[#0F4C5C] border-teal-400/60 text-white font-bold'
                      : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                  }`}
                >
                  {id}
                </button>
              ))}
            </div>

            {filteredAssets.length === 0 ? (
              <div className="rounded-xl bg-slate-900/60 border border-slate-800 p-5 text-center space-y-2">
                <p className="text-xs text-slate-300 font-medium">No live targets match your current filters.</p>
                <p className="text-[11px] text-slate-500">
                  Enable domains in Search &amp; Layers, clear Country/Route filters, or scan your current viewport.
                </p>
                <button
                  type="button"
                  onClick={() => setTab('search')}
                  className="mt-1 px-3 py-1.5 rounded-lg bg-[#0F4C5C] text-white text-xs font-medium"
                >
                  Adjust Search &amp; Visibility
                </button>
              </div>
            ) : (
              <div className="space-y-1.5">
                {filteredAssets.slice(0, 80).map((a) => {
                  const dk = getAssetDomainKey(a);
                  const isSel = selectedAsset?.id === a.id;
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
                          <div className="flex items-center gap-1.5">
                            <span className={`h-2 w-2 rounded-full shrink-0 ${DOMAIN_META[dk].dotCls}`} />
                            <span className="text-xs font-bold font-mono truncate">{a.callsign}</span>
                          </div>
                          <p className="text-[10px] text-slate-400 truncate mt-0.5">
                            {a.organization || a.originCountry || a.type}
                          </p>
                        </div>
                        <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-slate-950 border border-slate-700 text-slate-300 shrink-0 font-bold">
                          {dk}
                        </span>
                      </div>
                      <div className="mt-1.5 flex items-center justify-between text-[10px] font-mono text-slate-400">
                        <span className="truncate max-w-[200px]">
                          {a.destination
                            ? `→ ${a.destination}`
                            : a.aircraftOrVesselType || a.originCountry || a.status}
                        </span>
                        <span className="shrink-0 text-slate-300">
                          {a.speedKnots} kt · {a.heading}°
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
                  Click any plane, vessel, or satellite on the map — or pick one from the Tracks tab — to inspect real registry data, origin/landing airports, crew-role structure, and hangar/base details.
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
                          {selectedAsset.verifiedLive ? 'Verified Live' : 'Unclassified Ref'}
                        </span>
                      </div>
                      <h4 className="text-sm font-bold text-white font-mono truncate">
                        {selectedAsset.callsign}
                      </h4>
                      <p className="text-[11px] text-teal-300 font-medium truncate">
                        {activeDetails?.registry.registeredOwner || selectedAsset.organization || selectedAsset.originCountry}
                      </p>
                    </div>
                    {selectedAsset.type === 'Airborne' ? (
                      <Navigation className="h-5 w-5 text-amber-400 shrink-0" style={{ transform: `rotate(${selectedAsset.heading}deg)` }} />
                    ) : selectedAsset.type === 'Satellite' ? (
                      <Satellite className="h-5 w-5 text-violet-400 shrink-0" />
                    ) : (
                      <Ship className="h-5 w-5 text-sky-400 shrink-0" />
                    )}
                  </div>

                  {/* 4-Card Telemetry Readout */}
                  <div className="grid grid-cols-2 gap-1.5 text-[10px] font-mono">
                    <div className="rounded-lg bg-[#060C18] border border-slate-800 p-2">
                      <span className="text-slate-500 block text-[9px]">SPEED</span>
                      <span className="text-white font-bold text-xs">{selectedAsset.speedKnots} kt</span>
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
                      <span className="text-slate-500 block text-[9px]">GRID / COORD</span>
                      <span className="text-teal-300 font-bold text-[11px] truncate block">
                        {toGridLocator(selectedAsset.lat, selectedAsset.lng)}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Verified Live Registry & Route (HexDB / AIS) */}
                <div className="rounded-xl bg-slate-900/80 border border-slate-800 p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-slate-300 font-bold flex items-center gap-1.5">
                      <Building2 className="h-3.5 w-3.5 text-teal-400" />
                      Registry &amp; Flight / Sea Route
                    </span>
                    {detailsLoadingId === selectedAsset.id && (
                      <Loader2 className="h-3.5 w-3.5 text-teal-400 animate-spin" />
                    )}
                  </div>

                  {/* Origin -> Destination Banner */}
                  {(activeDetails?.route.origin || activeDetails?.route.destination || selectedAsset.destination) && (
                    <div className="rounded-lg bg-[#060C18] border border-slate-800 p-2.5 flex items-center justify-between gap-2 text-[11px]">
                      <div className="min-w-0">
                        <span className="text-[9px] font-mono text-emerald-400 block">DEPART</span>
                        <span className="font-mono font-bold text-white truncate block">
                          {activeDetails?.route.origin
                            ? `${activeDetails.route.origin.iata || activeDetails.route.origin.icao}`
                            : selectedAsset.originCountry || '—'}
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
                  </p>
                </div>

                {/* Pilots / Crew & Hangar / Home-Base Intelligence */}
                <div className="rounded-xl bg-gradient-to-br from-[#0D1E2E] to-[#08121F] border border-teal-500/25 p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-teal-300 font-bold flex items-center gap-1.5">
                      <Users className="h-3.5 w-3.5" />
                      {selectedAsset.type === 'Vessel' ? 'Crew & Home Port' : 'Pilots / Crew & Hangar'}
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
                      Projected Path &amp; UTC Timings
                    </p>
                    <div className="max-h-28 overflow-y-auto desk-scroll space-y-1">
                      {selectedAsset.waypoints.slice(0, 8).map((wp, idx) => (
                        <div
                          key={idx}
                          className="flex items-center justify-between text-[10px] font-mono text-slate-300"
                        >
                          <span className="truncate">{wp.label || `WP-${idx + 1}`}</span>
                          <span className="text-slate-400 tabular-nums shrink-0">
                            {wp.lat.toFixed(2)}, {wp.lng.toFixed(2)} · {new Date(wp.timestamp).toISOString().slice(11, 16)}Z
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Quick Actions */}
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={onCenterTarget}
                    className="py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-semibold"
                  >
                    Center
                  </button>
                  <button
                    type="button"
                    onClick={() => onPinAsset(selectedAsset)}
                    className="py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-teal-300 text-[10px] font-semibold inline-flex items-center justify-center gap-1"
                  >
                    <MapPin className="h-3 w-3" />
                    Pin
                  </button>
                  <button
                    type="button"
                    onClick={handleExportTargetPdf}
                    className="py-1.5 rounded-lg bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-[10px] font-semibold inline-flex items-center justify-center gap-1"
                  >
                    <Download className="h-3 w-3" />
                    PDF
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Footer Quick Bar */}
      <div className="px-3.5 py-2 bg-[#060C18] border-t border-slate-800 flex items-center justify-between gap-2 shrink-0 text-[10px] font-mono">
        <button
          type="button"
          onClick={onToggleFollowGps}
          className={`px-2 py-1 rounded-md font-semibold transition-colors ${
            followGps ? 'bg-sky-600 text-white' : 'bg-slate-800 text-slate-400 hover:text-white'
          }`}
        >
          {followGps ? 'GPS Follow ON' : 'Free Camera'}
        </button>
        <span className="text-slate-500 truncate">
          {selectedAsset ? `${formatCoordPair(selectedAsset.lat, selectedAsset.lng)}` : 'Select target for HexDB + Crew'}
        </span>
      </div>
    </div>
  );
}
