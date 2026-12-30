import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ExternalLink,
  MapPin,
  Plane,
  Radar,
  RefreshCw,
  Search,
  Wind,
  X,
} from 'lucide-react';
import {
  AIRLINE_TYPE_BY_ID,
  AIRLINE_TYPE_CATEGORIES,
  WORLD_AIRLINE_HUBS,
  type AdsbFlightPhase,
  type AirlineTypeId,
  type AirportBoardResponse,
  type OsmNearbyAirport,
  type WorldAirlineHub,
} from '../data/globalAllAirlineTypes';

interface WorldAirlineExplorerPanelProps {
  selectedHub: WorldAirlineHub | null;
  mapCenter: { lat: number; lng: number };
  onSelectHub: (hub: WorldAirlineHub) => void;
  onFocusCoords: (lat: number, lng: number, zoom?: number) => void;
  onClose: () => void;
  onNotify?: (message: string) => void;
}

type AirTab = 'board' | 'types' | 'nearby';
type PhaseFilter = 'all' | AdsbFlightPhase;

function phaseBadge(phase: AdsbFlightPhase): { label: string; cls: string } {
  if (phase === 'departure') return { label: 'DEP ↑', cls: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' };
  if (phase === 'arrival') return { label: 'ARR ↓', cls: 'bg-sky-500/20 text-sky-300 border-sky-500/40' };
  if (phase === 'on_ground') return { label: 'GND', cls: 'bg-amber-500/20 text-amber-200 border-amber-500/40' };
  return { label: 'OVR', cls: 'bg-slate-700/50 text-slate-300 border-slate-600' };
}

export function WorldAirlineExplorerPanel({
  selectedHub,
  mapCenter,
  onSelectHub,
  onFocusCoords,
  onClose,
  onNotify,
}: WorldAirlineExplorerPanelProps) {
  const [activeTab, setActiveTab] = useState<AirTab>(selectedHub ? 'board' : 'types');
  const [typeFilter, setTypeFilter] = useState<'all' | AirlineTypeId>('all');
  const [hubSearch, setHubSearch] = useState('');
  const [phaseFilter, setPhaseFilter] = useState<PhaseFilter>('all');

  const [boardData, setBoardData] = useState<AirportBoardResponse | null>(null);
  const [boardLoading, setBoardLoading] = useState(false);
  const [boardError, setBoardError] = useState<string | null>(null);
  const [boardReloadNonce, setBoardReloadNonce] = useState(0);

  const [nearbyRadiusKm, setNearbyRadiusKm] = useState<number>(35);
  const [nearbyAirports, setNearbyAirports] = useState<OsmNearbyAirport[]>([]);
  const [nearbySourceUrl, setNearbySourceUrl] = useState<string | null>(null);
  const [nearbyLoading, setNearbyLoading] = useState(false);
  const [nearbyError, setNearbyError] = useState<string | null>(null);
  const [nearbyScannedCoords, setNearbyScannedCoords] = useState<{ lat: number; lng: number } | null>(null);

  const hub = selectedHub;

  useEffect(() => {
    if (selectedHub) {
      setActiveTab('board');
    }
  }, [selectedHub?.id]);

  useEffect(() => {
    if (!hub) {
      setBoardData(null);
      setBoardError(null);
      return;
    }
    let cancelled = false;
    setBoardLoading(true);
    setBoardError(null);
    fetch(`/api/aviation/airport-board?hubId=${encodeURIComponent(hub.id)}`)
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error || `HTTP ${res.status}`);
        return json as AirportBoardResponse;
      })
      .then((data) => {
        if (!cancelled) setBoardData(data);
      })
      .catch((err) => {
        if (!cancelled) {
          setBoardData(null);
          setBoardError(err instanceof Error ? err.message : 'Unable to fetch airport board.');
        }
      })
      .finally(() => {
        if (!cancelled) setBoardLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [hub?.id, boardReloadNonce]);

  const filteredHubs = useMemo(() => {
    const q = hubSearch.trim().toLowerCase();
    return WORLD_AIRLINE_HUBS.filter((h) => {
      if (typeFilter !== 'all' && !h.airlineTypes.includes(typeFilter)) return false;
      if (!q) return true;
      return (
        h.name.toLowerCase().includes(q) ||
        h.iata.toLowerCase().includes(q) ||
        h.icao.toLowerCase().includes(q) ||
        h.city.toLowerCase().includes(q) ||
        h.country.toLowerCase().includes(q) ||
        h.primaryAirline.toLowerCase().includes(q)
      );
    });
  }, [typeFilter, hubSearch]);

  const filteredFlights = useMemo(() => {
    const rows = boardData?.flights || [];
    if (phaseFilter === 'all') return rows;
    return rows.filter((f) => f.phase === phaseFilter);
  }, [boardData, phaseFilter]);

  const handleScanNearbyOsm = async () => {
    setNearbyLoading(true);
    setNearbyError(null);
    try {
      const lat = Number(mapCenter.lat.toFixed(4));
      const lng = Number(mapCenter.lng.toFixed(4));
      const res = await fetch(
        `/api/aviation/nearby-airports?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}&radiusKm=${encodeURIComponent(nearbyRadiusKm)}`
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || `Overpass API HTTP ${res.status}`);
      const list = Array.isArray(json?.stations) ? (json.stations as OsmNearbyAirport[]) : [];
      setNearbyAirports(list);
      setNearbySourceUrl(json?.sourceUrl || 'https://overpass-api.de/');
      setNearbyScannedCoords({ lat, lng });
      onNotify?.(`Found ${list.length} real OSM airfields/heliports within ${nearbyRadiusKm} km.`);
    } catch (err) {
      setNearbyAirports([]);
      setNearbyError(err instanceof Error ? err.message : 'Unable to query OpenStreetMap Overpass API.');
    } finally {
      setNearbyLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="World Airlines & Airport Boards"
      className="fixed bottom-11 left-3 z-[70] w-[min(600px,95vw)] max-h-[75vh] flex flex-col rounded-xl bg-[#070D19]/95 border border-sky-500/40 shadow-2xl backdrop-blur-md text-slate-100 overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 px-3 py-2 bg-[#0B1426] border-b border-slate-700/80 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="h-6 w-6 rounded-md bg-sky-500/20 border border-sky-400/40 flex items-center justify-center shrink-0">
            <Plane className="h-3.5 w-3.5 text-sky-300" />
          </div>
          <div className="min-w-0">
            <h2 className="text-[12px] font-bold tracking-wide text-slate-100 truncate">
              World Airlines &amp; Airport Boards
            </h2>
            <p className="text-[10px] text-slate-400 truncate">
              All 10 airline types · {WORLD_AIRLINE_HUBS.length} global hubs · Live ADS-B + METAR + ref schedules
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close World Airline Explorer"
          className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Tabs */}
      <div
        role="tablist"
        aria-label="World Airline sections"
        className="flex items-center gap-1 px-2.5 py-1.5 bg-[#091120] border-b border-slate-800 shrink-0"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'board'}
          onClick={() => setActiveTab('board')}
          className={`flex-1 inline-flex items-center justify-center gap-1.5 px-2 py-1 rounded-md text-[10.5px] font-semibold transition-colors ${
            activeTab === 'board'
              ? 'bg-sky-950/90 text-sky-200 border border-sky-400/50'
              : 'text-slate-400 hover:text-slate-200 border border-transparent hover:bg-slate-800/60'
          }`}
        >
          <Plane className="h-3 w-3 shrink-0" />
          <span>Live Board &amp; METAR</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'types'}
          onClick={() => setActiveTab('types')}
          className={`flex-1 inline-flex items-center justify-center gap-1.5 px-2 py-1 rounded-md text-[10.5px] font-semibold transition-colors ${
            activeTab === 'types'
              ? 'bg-sky-950/90 text-sky-200 border border-sky-400/50'
              : 'text-slate-400 hover:text-slate-200 border border-transparent hover:bg-slate-800/60'
          }`}
        >
          <Search className="h-3 w-3 shrink-0" />
          <span>All Airline Types (10)</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'nearby'}
          onClick={() => setActiveTab('nearby')}
          className={`flex-1 inline-flex items-center justify-center gap-1.5 px-2 py-1 rounded-md text-[10.5px] font-semibold transition-colors ${
            activeTab === 'nearby'
              ? 'bg-sky-950/90 text-sky-200 border border-sky-400/50'
              : 'text-slate-400 hover:text-slate-200 border border-transparent hover:bg-slate-800/60'
          }`}
        >
          <Radar className="h-3 w-3 shrink-0" />
          <span>Nearby OSM</span>
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3 text-[11px]">
        {/* TAB 1: LIVE BOARD & METAR */}
        {activeTab === 'board' && (
          <>
            {!hub ? (
              <div className="py-6 text-center space-y-2.5">
                <p className="text-slate-300 font-medium">Select an airport/hub to inspect live ADS-B traffic, METAR &amp; airline services.</p>
                <div className="flex flex-wrap justify-center gap-1.5 pt-1">
                  {WORLD_AIRLINE_HUBS.slice(0, 6).map((h) => (
                    <button
                      key={h.id}
                      type="button"
                      onClick={() => {
                        onSelectHub(h);
                        onFocusCoords(h.lat, h.lng, 10);
                      }}
                      className="px-2 py-1 rounded bg-sky-950/70 hover:bg-sky-900 border border-sky-500/40 text-sky-200 text-[10px] font-medium"
                    >
                      {h.iata !== '—' ? `${h.iata} / ` : ''}{h.icao} · {h.city}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('types')}
                  className="mt-2 px-3 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10.5px] font-semibold"
                >
                  Browse All {WORLD_AIRLINE_HUBS.length} Hubs &amp; 10 Airline Types
                </button>
              </div>
            ) : (
              <>
                {/* Hub Header Card */}
                <div className="rounded-lg bg-[#0C1628] border border-slate-700/80 p-2.5 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold text-[13px] text-white">{hub.name}</span>
                        <span className="px-1.5 py-0.5 rounded bg-slate-800 text-sky-200 font-mono text-[9.5px]">
                          {hub.iata !== '—' ? `${hub.iata} / ` : ''}{hub.icao}
                        </span>
                        {boardData?.live ? (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/50 text-emerald-300 font-bold text-[9px] uppercase tracking-wider">
                            LIVE ADS-B
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/50 text-amber-200 font-bold text-[9px] uppercase tracking-wider">
                            REF SCHEDULE
                          </span>
                        )}
                      </div>
                      <p className="text-[10.5px] text-slate-400 mt-0.5">
                        {hub.city}, {hub.country} · {hub.primaryAirline} · {hub.timezone}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onFocusCoords(hub.lat, hub.lng, 11)}
                        title="Center map on airport"
                        aria-label="Center map on airport"
                        className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
                      >
                        <MapPin className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setBoardReloadNonce((n) => n + 1)}
                        disabled={boardLoading}
                        title="Refresh live radar & METAR"
                        aria-label="Refresh airport board"
                        className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 disabled:opacity-50"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${boardLoading ? 'animate-spin' : ''}`} />
                      </button>
                      <a
                        href={hub.officialUrl}
                        target="_blank"
                        rel="noreferrer"
                        title="Open official airport site"
                        aria-label="Open official airport site"
                        className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-sky-300"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  </div>

                  {/* Airline Type Badges */}
                  <div className="flex flex-wrap gap-1">
                    {hub.airlineTypes.map((at) => {
                      const cat = AIRLINE_TYPE_BY_ID[at];
                      return (
                        <span
                          key={at}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-semibold bg-slate-900 border border-slate-700 text-slate-200"
                        >
                          <span
                            className="h-2 w-2 rounded-full shrink-0"
                            style={{ backgroundColor: cat?.color || '#38BDF8' }}
                          />
                          {cat?.shortLabel || at}
                        </span>
                      );
                    })}
                  </div>

                  {/* Specs */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-1 text-[9.5px]">
                    <div className="bg-slate-900/70 rounded px-2 py-1 border border-slate-800">
                      <div className="text-slate-400">Runways / Pad</div>
                      <div className="text-slate-200 truncate" title={hub.runways}>{hub.runways}</div>
                    </div>
                    <div className="bg-slate-900/70 rounded px-2 py-1 border border-slate-800">
                      <div className="text-slate-400">Operator</div>
                      <div className="text-slate-200 truncate" title={hub.operator}>{hub.operator}</div>
                    </div>
                    <div className="bg-slate-900/70 rounded px-2 py-1 border border-slate-800">
                      <div className="text-slate-400">Terminals</div>
                      <div className="font-mono text-slate-200">{hub.terminals || 'FBO / Pad'}</div>
                    </div>
                    <div className="bg-slate-900/70 rounded px-2 py-1 border border-slate-800">
                      <div className="text-slate-400">Elevation</div>
                      <div className="font-mono text-slate-200">{hub.elevationM} m</div>
                    </div>
                  </div>

                  {/* Official NOAA METAR Strip */}
                  {boardData?.metar && (
                    <div className="rounded bg-slate-950/90 border border-sky-500/30 px-2 py-1.5 text-[9.5px] space-y-0.5">
                      <div className="flex items-center gap-2 flex-wrap text-sky-200 font-semibold">
                        <Wind className="h-3 w-3 shrink-0" />
                        <span>Live METAR ({boardData.metar.icaoId})</span>
                        {boardData.metar.tempC !== null && <span className="text-slate-200 font-mono">{boardData.metar.tempC}°C</span>}
                        {boardData.metar.windSpeedKt !== null && (
                          <span className="text-slate-200 font-mono">
                            Wind {boardData.metar.windDirDeg ?? 'VRB'}°/{boardData.metar.windSpeedKt}kt
                          </span>
                        )}
                        {boardData.metar.visibility && <span className="text-slate-200 font-mono">Vis {boardData.metar.visibility}</span>}
                        {boardData.metar.altimHpa !== null && <span className="text-slate-200 font-mono">QNH {boardData.metar.altimHpa}</span>}
                      </div>
                      <div className="font-mono text-[9px] text-slate-400 break-all">{boardData.metar.rawOb}</div>
                    </div>
                  )}
                  <p className="text-[10px] text-slate-400 leading-snug">{hub.notes}</p>
                </div>

                {boardLoading && (
                  <div className="py-4 text-center text-slate-300 flex items-center justify-center gap-2">
                    <RefreshCw className="h-3.5 w-3.5 animate-spin text-sky-400" />
                    <span>Querying live ADS-B radar, route lookup &amp; METAR…</span>
                  </div>
                )}

                {boardError && (
                  <div className="rounded-md bg-rose-950/60 border border-rose-500/40 px-2.5 py-2 text-rose-200 text-[10px] flex items-start gap-2">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                    <span>Live board fetch failed ({boardError}). Showing published reference flights below.</span>
                  </div>
                )}

                {/* LIVE ADS-B TABLE */}
                {!boardLoading && boardData?.flights && boardData.flights.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="text-[10px] text-sky-300 font-medium">
                        {boardData.flights.length} live aircraft within 22 NM ·{' '}
                        <a href={boardData.sourceUrl} target="_blank" rel="noreferrer" className="underline hover:text-sky-200">
                          ADSB.lol
                        </a>
                      </div>
                      <div className="inline-flex rounded bg-slate-900 border border-slate-700 p-[2px] text-[9.5px]">
                        {(
                          [
                            { id: 'all', label: 'All' },
                            { id: 'departure', label: 'Dep' },
                            { id: 'arrival', label: 'Arr' },
                            { id: 'on_ground', label: 'Gnd' },
                            { id: 'overflight', label: 'Ovr' },
                          ] as const
                        ).map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => setPhaseFilter(p.id)}
                            className={`px-1.5 py-0.5 rounded font-semibold ${
                              phaseFilter === p.id ? 'bg-sky-700 text-white' : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="overflow-x-auto rounded-lg border border-slate-700/80">
                      <table className="w-full text-left border-collapse text-[10px]">
                        <thead className="bg-slate-900/90 text-slate-400 uppercase text-[9px] tracking-wide">
                          <tr>
                            <th className="px-2 py-1.5">Flight</th>
                            <th className="px-1.5 py-1.5">Phase</th>
                            <th className="px-2 py-1.5">Airline / Route</th>
                            <th className="px-1.5 py-1.5">Type / Reg</th>
                            <th className="px-1.5 py-1.5">Alt ft</th>
                            <th className="px-1.5 py-1.5">Spd kt</th>
                            <th className="px-1.5 py-1.5">V/S</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/80">
                          {filteredFlights.map((f) => {
                            const pb = phaseBadge(f.phase);
                            return (
                              <tr key={f.id} className="hover:bg-slate-800/40">
                                <td className="px-2 py-1.5 font-mono font-semibold text-slate-100 whitespace-nowrap">
                                  <div>{f.callsign}</div>
                                  <div className="text-[8.5px] text-slate-400">{f.distanceNm} NM</div>
                                </td>
                                <td className="px-1.5 py-1.5 whitespace-nowrap">
                                  <span className={`px-1 py-0.5 rounded border text-[8.5px] font-bold ${pb.cls}`}>
                                    {pb.label}
                                  </span>
                                </td>
                                <td className="px-2 py-1.5 max-w-[130px]">
                                  <div className="text-slate-100 truncate" title={f.airline || 'Unknown operator'}>
                                    {f.airline || 'Live ADS-B'}
                                  </div>
                                  <div className="text-[9px] font-mono text-sky-300 truncate">
                                    {f.origin || f.destination ? `${f.origin || '?'} → ${f.destination || '?'}` : '—'}
                                  </div>
                                </td>
                                <td className="px-1.5 py-1.5 font-mono text-slate-300 whitespace-nowrap">
                                  <div>{f.aircraftType || '—'}</div>
                                  <div className="text-[8.5px] text-slate-400">{f.registration || f.hex}</div>
                                </td>
                                <td className="px-1.5 py-1.5 font-mono text-slate-200 whitespace-nowrap">
                                  {f.altitudeFt !== null ? f.altitudeFt.toLocaleString() : '—'}
                                </td>
                                <td className="px-1.5 py-1.5 font-mono text-slate-200 whitespace-nowrap">
                                  {f.groundSpeedKt ?? '—'}
                                </td>
                                <td className="px-1.5 py-1.5 font-mono whitespace-nowrap">
                                  {f.verticalRateFpm !== null ? (
                                    <span className={f.verticalRateFpm > 200 ? 'text-emerald-300' : f.verticalRateFpm < -200 ? 'text-sky-300' : 'text-slate-400'}>
                                      {f.verticalRateFpm > 0 ? `+${f.verticalRateFpm}` : f.verticalRateFpm}
                                    </span>
                                  ) : (
                                    '—'
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Transparency Notice + Published Reference Flights */}
                <div className="space-y-1.5 pt-1">
                  <div className="rounded-md bg-amber-950/45 border border-amber-500/35 px-2.5 py-1.5 text-amber-200 text-[9.5px] leading-snug">
                    <span className="font-bold">Transparency &amp; Ref Schedule: </span>
                    {boardData?.limitations ||
                      'Live ADS-B shows nearby airborne/ground radar traffic — not airline gate assignments or delay estimates.'}
                  </div>
                  <div className="overflow-x-auto rounded-lg border border-slate-700/80">
                    <table className="w-full text-left border-collapse text-[10px]">
                      <thead className="bg-slate-900/90 text-slate-400 uppercase text-[9px] tracking-wide">
                        <tr>
                          <th className="px-2 py-1.5">Dep</th>
                          <th className="px-2 py-1.5">Arr</th>
                          <th className="px-2 py-1.5">Flight</th>
                          <th className="px-2 py-1.5">Route</th>
                          <th className="px-2 py-1.5">Aircraft</th>
                          <th className="px-2 py-1.5">Freq / Dur</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/80">
                        {hub.referenceFlights.map((rf, idx) => (
                          <tr key={`${rf.flightCode}-${idx}`} className="hover:bg-slate-800/40">
                            <td className="px-2 py-1.5 font-mono text-slate-100 whitespace-nowrap">{rf.scheduledDepLocal}</td>
                            <td className="px-2 py-1.5 font-mono text-slate-300 whitespace-nowrap">{rf.scheduledArrLocal}</td>
                            <td className="px-2 py-1.5">
                              <div className="font-semibold text-slate-100 whitespace-nowrap">{rf.flightCode}</div>
                              <div className="text-[9px] text-slate-400 truncate max-w-[115px]">{rf.airline}</div>
                            </td>
                            <td className="px-2 py-1.5 font-mono text-slate-200 whitespace-nowrap">
                              {rf.origin} → {rf.destination}
                            </td>
                            <td className="px-2 py-1.5 text-slate-300 whitespace-nowrap">{rf.aircraft}</td>
                            <td className="px-2 py-1.5 text-slate-300 whitespace-nowrap">
                              <div>{rf.frequency}</div>
                              <div className="text-[9px] text-slate-400">{rf.duration}</div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </>
        )}

        {/* TAB 2: ALL 10 AIRLINE TYPES */}
        {activeTab === 'types' && (
          <div className="space-y-2.5">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={hubSearch}
                onChange={(e) => setHubSearch(e.target.value)}
                placeholder="Search airport, IATA/ICAO, airline, city, or country…"
                aria-label="Search world airline hubs"
                className="w-full pl-8 pr-3 py-1.5 rounded-md bg-slate-900 border border-slate-700 text-[11px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
              />
            </div>

            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() => setTypeFilter('all')}
                className={`px-2 py-0.5 rounded-full text-[9.5px] font-semibold border transition-colors ${
                  typeFilter === 'all'
                    ? 'bg-sky-700/80 text-white border-sky-400'
                    : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
                }`}
              >
                All ({WORLD_AIRLINE_HUBS.length})
              </button>
              {AIRLINE_TYPE_CATEGORIES.map((cat) => {
                const count = WORLD_AIRLINE_HUBS.filter((h) => h.airlineTypes.includes(cat.id)).length;
                const active = typeFilter === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setTypeFilter(cat.id)}
                    title={cat.description}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-semibold border transition-colors ${
                      active
                        ? 'bg-slate-800 text-white border-sky-400'
                        : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
                    }`}
                  >
                    <span className="h-1.5 w-1.5 rounded-full shrink-0" style={{ backgroundColor: cat.color }} />
                    <span>{cat.shortLabel}</span>
                    <span className="text-slate-400">{count}</span>
                  </button>
                );
              })}
            </div>

            {typeFilter !== 'all' && (
              <div className="rounded-md bg-slate-900/90 border border-slate-700/70 px-2.5 py-1.5 text-[10px] text-slate-300">
                <div className="font-semibold text-white">{AIRLINE_TYPE_BY_ID[typeFilter].label}</div>
                <div className="text-slate-400 mt-0.5">{AIRLINE_TYPE_BY_ID[typeFilter].description}</div>
                <div className="text-[9.5px] text-slate-400 mt-0.5">
                  Fleet: <span className="text-slate-200">{AIRLINE_TYPE_BY_ID[typeFilter].fleetExamples}</span> · Range:{' '}
                  <span className="text-slate-200">{AIRLINE_TYPE_BY_ID[typeFilter].typicalRange}</span>
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              {filteredHubs.map((h) => {
                const cat = AIRLINE_TYPE_BY_ID[h.primaryType];
                const isSelected = hub?.id === h.id;
                return (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => {
                      onSelectHub(h);
                      onFocusCoords(h.lat, h.lng, 10);
                      setActiveTab('board');
                    }}
                    className={`w-full text-left rounded-lg px-2.5 py-2 border transition-colors ${
                      isSelected
                        ? 'bg-sky-950/60 border-sky-400/70'
                        : 'bg-[#0C1628] border-slate-800 hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="h-2 w-2 rounded-full shrink-0"
                          style={{ backgroundColor: cat?.color || '#38BDF8' }}
                        />
                        <span className="font-semibold text-slate-100 truncate">{h.name}</span>
                        <span className="text-[9px] font-mono text-sky-300 shrink-0">
                          {h.iata !== '—' ? h.iata : h.icao}
                        </span>
                      </div>
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/35 text-[8.5px] font-bold uppercase shrink-0">
                        ADS-B
                      </span>
                    </div>
                    <div className="text-[9.5px] text-slate-400 mt-0.5 flex flex-wrap gap-x-2">
                      <span>{h.city}, {h.country}</span>
                      <span>· {h.primaryAirline}</span>
                      <span className="text-slate-300">· {cat?.shortLabel}</span>
                    </div>
                  </button>
                );
              })}
              {filteredHubs.length === 0 && (
                <div className="py-6 text-center text-slate-400 text-[10.5px]">
                  No airline hubs match the current filter.
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: NEARBY OSM */}
        {activeTab === 'nearby' && (
          <div className="space-y-2.5">
            <div className="rounded-lg bg-[#0C1628] border border-slate-700/80 p-2.5 space-y-2">
              <p className="text-[10px] text-slate-300 leading-snug">
                Query real-world OpenStreetMap international airports, regional airfields, heliports, seaplane bases, airstrips, and military airbases around the current map center.
              </p>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="text-[10px] font-mono text-slate-400">
                  Center: {mapCenter.lat.toFixed(4)}°, {mapCenter.lng.toFixed(4)}°
                </div>
                <div className="flex items-center gap-1.5">
                  <select
                    aria-label="Aviation search radius in km"
                    value={nearbyRadiusKm}
                    onChange={(e) => setNearbyRadiusKm(Number(e.target.value))}
                    className="px-2 py-1 rounded bg-slate-900 border border-slate-700 text-[10px] text-slate-200"
                  >
                    <option value={15}>15 km</option>
                    <option value={35}>35 km</option>
                    <option value={60}>60 km</option>
                    <option value={80}>80 km</option>
                  </select>
                  <button
                    type="button"
                    onClick={handleScanNearbyOsm}
                    disabled={nearbyLoading}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-500 text-white text-[10.5px] font-semibold disabled:opacity-50"
                  >
                    {nearbyLoading ? <RefreshCw className="h-3 w-3 animate-spin" /> : <Radar className="h-3 w-3" />}
                    <span>{nearbyLoading ? 'Scanning…' : 'Scan Map Area'}</span>
                  </button>
                </div>
              </div>
            </div>

            {nearbyError && (
              <div className="rounded-md bg-rose-950/60 border border-rose-500/40 px-2.5 py-2 text-rose-200 text-[10px]">
                {nearbyError}
              </div>
            )}

            {nearbyScannedCoords && !nearbyLoading && (
              <div className="text-[9.5px] text-slate-400 flex items-center justify-between">
                <span>
                  {nearbyAirports.length} OSM aerodromes/heliports near {nearbyScannedCoords.lat.toFixed(3)}°, {nearbyScannedCoords.lng.toFixed(3)}°
                </span>
                {nearbySourceUrl && (
                  <a href={nearbySourceUrl} target="_blank" rel="noreferrer" className="text-sky-300 underline">
                    Overpass API
                  </a>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              {nearbyAirports.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  onClick={() => onFocusCoords(a.lat, a.lng, 13)}
                  className="w-full text-left rounded-lg px-2.5 py-2 bg-[#0C1628] border border-slate-800 hover:border-sky-500/50 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-100 truncate">
                      {a.name} {a.iata || a.icao ? `(${a.iata || a.icao})` : ''}
                    </span>
                    <span className="text-[9.5px] font-mono text-sky-300 shrink-0">
                      {a.distanceKm.toFixed(1)} km
                    </span>
                  </div>
                  <div className="text-[9.5px] text-slate-400 mt-0.5 flex flex-wrap gap-x-2">
                    <span className="text-cyan-300 font-medium">{a.aerowayType}</span>
                    {a.operator && <span>· {a.operator}</span>}
                    {a.surface && <span>· Surface: {a.surface}</span>}
                    {a.elevationM && <span>· {a.elevationM} m</span>}
                  </div>
                </button>
              ))}
              {!nearbyLoading && nearbyScannedCoords && nearbyAirports.length === 0 && !nearbyError && (
                <div className="py-5 text-center text-slate-400 text-[10.5px]">
                  No OpenStreetMap aerodromes found in that radius. Increase radius or pan over a metro area.
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
