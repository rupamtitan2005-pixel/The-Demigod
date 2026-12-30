import { useEffect, useMemo, useState } from 'react';
import {
  Clock,
  ExternalLink,
  MapPin,
  Radar,
  RefreshCw,
  Search,
  TrainFront,
  X,
  AlertCircle,
} from 'lucide-react';
import {
  RAIL_TYPE_BY_ID,
  RAIL_TYPE_CATEGORIES,
  WORLD_RAIL_STATIONS,
  type LiveStationBoardResponse,
  type OsmNearbyRailStation,
  type RailTypeId,
  type WorldRailStation,
} from '../data/globalAllRailTypes';

interface WorldRailExplorerPanelProps {
  selectedStation: WorldRailStation | null;
  mapCenter: { lat: number; lng: number };
  onSelectStation: (station: WorldRailStation) => void;
  onFocusCoords: (lat: number, lng: number, zoom?: number) => void;
  onClose: () => void;
  onNotify?: (message: string) => void;
}

type RailTab = 'board' | 'types' | 'nearby';
type DirectionFilter = 'all' | 'departure' | 'arrival';

export function WorldRailExplorerPanel({
  selectedStation,
  mapCenter,
  onSelectStation,
  onFocusCoords,
  onClose,
  onNotify,
}: WorldRailExplorerPanelProps) {
  const [activeTab, setActiveTab] = useState<RailTab>(selectedStation ? 'board' : 'types');
  const [typeFilter, setTypeFilter] = useState<'all' | RailTypeId>('all');
  const [stationSearch, setStationSearch] = useState('');
  const [directionFilter, setDirectionFilter] = useState<DirectionFilter>('all');

  const [boardData, setBoardData] = useState<LiveStationBoardResponse | null>(null);
  const [boardLoading, setBoardLoading] = useState(false);
  const [boardError, setBoardError] = useState<string | null>(null);
  const [boardReloadNonce, setBoardReloadNonce] = useState(0);

  const [nearbyRadiusKm, setNearbyRadiusKm] = useState<number>(18);
  const [nearbyStations, setNearbyStations] = useState<OsmNearbyRailStation[]>([]);
  const [nearbySourceUrl, setNearbySourceUrl] = useState<string | null>(null);
  const [nearbyLoading, setNearbyLoading] = useState(false);
  const [nearbyError, setNearbyError] = useState<string | null>(null);
  const [nearbyScannedCoords, setNearbyScannedCoords] = useState<{ lat: number; lng: number } | null>(null);

  const station = selectedStation;

  useEffect(() => {
    if (selectedStation) {
      setActiveTab('board');
    }
  }, [selectedStation?.id]);

  useEffect(() => {
    if (!station) {
      setBoardData(null);
      setBoardError(null);
      return;
    }
    let cancelled = false;
    setBoardLoading(true);
    setBoardError(null);
    fetch(`/api/rail/station-board?stationId=${encodeURIComponent(station.id)}`)
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json?.error || `HTTP ${res.status}`);
        }
        return json as LiveStationBoardResponse;
      })
      .then((data) => {
        if (!cancelled) {
          setBoardData(data);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setBoardData(null);
          setBoardError(err instanceof Error ? err.message : 'Unable to fetch station board.');
        }
      })
      .finally(() => {
        if (!cancelled) setBoardLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [station?.id, boardReloadNonce]);

  const filteredStations = useMemo(() => {
    const q = stationSearch.trim().toLowerCase();
    return WORLD_RAIL_STATIONS.filter((st) => {
      if (typeFilter !== 'all' && !st.railTypes.includes(typeFilter)) return false;
      if (!q) return true;
      return (
        st.name.toLowerCase().includes(q) ||
        st.code.toLowerCase().includes(q) ||
        st.city.toLowerCase().includes(q) ||
        st.country.toLowerCase().includes(q) ||
        st.operator.toLowerCase().includes(q) ||
        st.traction.toLowerCase().includes(q) ||
        st.gauges.toLowerCase().includes(q)
      );
    });
  }, [typeFilter, stationSearch]);

  const filteredDepartures = useMemo(() => {
    const rows = boardData?.departures || [];
    if (directionFilter === 'all') return rows;
    return rows.filter((d) => d.direction === directionFilter);
  }, [boardData, directionFilter]);

  const handleScanNearbyOsm = async () => {
    setNearbyLoading(true);
    setNearbyError(null);
    try {
      const lat = Number(mapCenter.lat.toFixed(4));
      const lng = Number(mapCenter.lng.toFixed(4));
      const res = await fetch(
        `/api/rail/nearby-stations?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}&radiusKm=${encodeURIComponent(nearbyRadiusKm)}`
      );
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error || `Overpass API HTTP ${res.status}`);
      }
      const list = Array.isArray(json?.stations) ? (json.stations as OsmNearbyRailStation[]) : [];
      setNearbyStations(list);
      setNearbySourceUrl(json?.sourceUrl || 'https://overpass-api.de/');
      setNearbyScannedCoords({ lat, lng });
      onNotify?.(`Found ${list.length} real OSM rail stations within ${nearbyRadiusKm} km.`);
    } catch (err) {
      setNearbyStations([]);
      setNearbyError(err instanceof Error ? err.message : 'Unable to query OpenStreetMap Overpass API.');
    } finally {
      setNearbyLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="World Rail Types & Station Boards"
      className="fixed bottom-11 left-3 z-[70] w-[min(580px,95vw)] max-h-[75vh] flex flex-col rounded-xl bg-[#070D19]/95 border border-emerald-500/40 shadow-2xl backdrop-blur-md text-slate-100 overflow-hidden"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 px-3 py-2 bg-[#0B1426] border-b border-slate-700/80 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="h-6 w-6 rounded-md bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center shrink-0">
            <TrainFront className="h-3.5 w-3.5 text-emerald-300" />
          </div>
          <div className="min-w-0">
            <h2 className="text-[12px] font-bold tracking-wide text-slate-100 truncate">
              World Rail &amp; Station Boards
            </h2>
            <p className="text-[10px] text-slate-400 truncate">
              All 10 rail types · {WORLD_RAIL_STATIONS.length} global hubs · Live keyless feeds + ref timetables
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close World Rail Explorer"
          className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Tabs */}
      <div
        role="tablist"
        aria-label="World Rail sections"
        className="flex items-center gap-1 px-2.5 py-1.5 bg-[#091120] border-b border-slate-800 shrink-0"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'board'}
          onClick={() => setActiveTab('board')}
          className={`flex-1 inline-flex items-center justify-center gap-1.5 px-2 py-1 rounded-md text-[10.5px] font-semibold transition-colors ${
            activeTab === 'board'
              ? 'bg-emerald-950/90 text-emerald-200 border border-emerald-400/50'
              : 'text-slate-400 hover:text-slate-200 border border-transparent hover:bg-slate-800/60'
          }`}
        >
          <Clock className="h-3 w-3 shrink-0" />
          <span>Board &amp; Timings</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'types'}
          onClick={() => setActiveTab('types')}
          className={`flex-1 inline-flex items-center justify-center gap-1.5 px-2 py-1 rounded-md text-[10.5px] font-semibold transition-colors ${
            activeTab === 'types'
              ? 'bg-emerald-950/90 text-emerald-200 border border-emerald-400/50'
              : 'text-slate-400 hover:text-slate-200 border border-transparent hover:bg-slate-800/60'
          }`}
        >
          <TrainFront className="h-3 w-3 shrink-0" />
          <span>All Rail Types (10)</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'nearby'}
          onClick={() => setActiveTab('nearby')}
          className={`flex-1 inline-flex items-center justify-center gap-1.5 px-2 py-1 rounded-md text-[10.5px] font-semibold transition-colors ${
            activeTab === 'nearby'
              ? 'bg-emerald-950/90 text-emerald-200 border border-emerald-400/50'
              : 'text-slate-400 hover:text-slate-200 border border-transparent hover:bg-slate-800/60'
          }`}
        >
          <Radar className="h-3 w-3 shrink-0" />
          <span>Nearby OSM</span>
        </button>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3 text-[11px]">
        {/* TAB 1: BOARD & TIMINGS */}
        {activeTab === 'board' && (
          <>
            {!station ? (
              <div className="py-6 text-center space-y-2.5">
                <p className="text-slate-300 font-medium">Select a station to view departures, arrivals &amp; traction details.</p>
                <p className="text-[10px] text-slate-400">
                  Quick-jump to live keyless public station boards or browse all 10 rail categories:
                </p>
                <div className="flex flex-wrap justify-center gap-1.5 pt-1">
                  {WORLD_RAIL_STATIONS.filter((s) => Boolean(s.liveFeed)).slice(0, 6).map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => {
                        onSelectStation(s);
                        onFocusCoords(s.lat, s.lng, 11);
                      }}
                      className="px-2 py-1 rounded bg-emerald-950/70 hover:bg-emerald-900 border border-emerald-500/40 text-emerald-200 text-[10px] font-medium"
                    >
                      {s.name} ({s.code})
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('types')}
                  className="mt-2 px-3 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10.5px] font-semibold"
                >
                  Browse All 34 Stations &amp; 10 Rail Types
                </button>
              </div>
            ) : (
              <>
                {/* Station Header Card */}
                <div className="rounded-lg bg-[#0C1628] border border-slate-700/80 p-2.5 space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold text-[13px] text-white">{station.name}</span>
                        <span className="px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 font-mono text-[9.5px]">
                          {station.code}
                        </span>
                        {boardData?.live ? (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/50 text-emerald-300 font-bold text-[9px] uppercase tracking-wider">
                            LIVE
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/50 text-amber-200 font-bold text-[9px] uppercase tracking-wider">
                            REF SCHEDULE
                          </span>
                        )}
                      </div>
                      <p className="text-[10.5px] text-slate-400 mt-0.5">
                        {station.city}, {station.country} · {station.operator} · {station.timezone}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onFocusCoords(station.lat, station.lng, 12)}
                        title="Center map on station"
                        aria-label="Center map on station"
                        className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
                      >
                        <MapPin className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setBoardReloadNonce((n) => n + 1)}
                        disabled={boardLoading}
                        title="Refresh station board"
                        aria-label="Refresh station board"
                        className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 disabled:opacity-50"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${boardLoading ? 'animate-spin' : ''}`} />
                      </button>
                      <a
                        href={station.officialUrl}
                        target="_blank"
                        rel="noreferrer"
                        title="Open official operator site"
                        aria-label="Open official operator site"
                        className="p-1.5 rounded bg-slate-800 hover:bg-slate-700 text-emerald-300"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  </div>

                  {/* Rail Type Badges */}
                  <div className="flex flex-wrap gap-1">
                    {station.railTypes.map((rt) => {
                      const cat = RAIL_TYPE_BY_ID[rt];
                      return (
                        <span
                          key={rt}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9.5px] font-semibold bg-slate-900 border border-slate-700 text-slate-200"
                        >
                          <span
                            className="h-2 w-2 rounded-full shrink-0"
                            style={{ backgroundColor: cat?.color || '#10B981' }}
                          />
                          {cat?.shortLabel || rt}
                        </span>
                      );
                    })}
                  </div>

                  {/* Specs Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 pt-1 text-[9.5px]">
                    <div className="bg-slate-900/70 rounded px-2 py-1 border border-slate-800">
                      <div className="text-slate-400">Gauge</div>
                      <div className="font-mono text-slate-200 truncate" title={station.gauges}>
                        {station.gauges}
                      </div>
                    </div>
                    <div className="bg-slate-900/70 rounded px-2 py-1 border border-slate-800">
                      <div className="text-slate-400">Traction</div>
                      <div className="font-medium text-slate-200 truncate" title={station.traction}>
                        {station.traction}
                      </div>
                    </div>
                    <div className="bg-slate-900/70 rounded px-2 py-1 border border-slate-800">
                      <div className="text-slate-400">Platforms</div>
                      <div className="font-mono text-slate-200">{station.platforms}</div>
                    </div>
                    <div className="bg-slate-900/70 rounded px-2 py-1 border border-slate-800">
                      <div className="text-slate-400">Elevation</div>
                      <div className="font-mono text-slate-200">
                        {station.elevationM !== undefined ? `${station.elevationM} m` : '—'}
                      </div>
                    </div>
                  </div>
                  <p className="text-[10px] text-slate-400 leading-snug">{station.notes}</p>
                </div>

                {/* Loading / Error */}
                {boardLoading && (
                  <div className="py-4 text-center text-slate-300 flex items-center justify-center gap-2">
                    <RefreshCw className="h-3.5 w-3.5 animate-spin text-emerald-400" />
                    <span>Querying station board…</span>
                  </div>
                )}

                {boardError && (
                  <div className="rounded-md bg-rose-950/60 border border-rose-500/40 px-2.5 py-2 text-rose-200 text-[10px] flex items-start gap-2">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                    <span>Live board fetch failed ({boardError}). Showing published reference timetable below.</span>
                  </div>
                )}

                {/* LIVE DEPARTURE / ARRIVAL TABLE */}
                {!boardLoading && boardData?.live && boardData.departures.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="text-[10px] text-emerald-300 font-medium">
                        Source: <a href={boardData.sourceUrl} target="_blank" rel="noreferrer" className="underline hover:text-emerald-200">{boardData.provider}</a>
                      </div>
                      <div className="inline-flex rounded bg-slate-900 border border-slate-700 p-[2px] text-[9.5px]">
                        {(['all', 'departure', 'arrival'] as const).map((dir) => (
                          <button
                            key={dir}
                            type="button"
                            onClick={() => setDirectionFilter(dir)}
                            className={`px-1.5 py-0.5 rounded capitalize font-semibold ${
                              directionFilter === dir ? 'bg-emerald-700 text-white' : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {dir === 'all' ? 'All' : dir === 'departure' ? 'Dep' : 'Arr'}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div className="overflow-x-auto rounded-lg border border-slate-700/80">
                      <table className="w-full text-left border-collapse text-[10px]">
                        <thead className="bg-slate-900/90 text-slate-400 uppercase text-[9px] tracking-wide">
                          <tr>
                            <th className="px-2 py-1.5">Sched</th>
                            <th className="px-1.5 py-1.5">Exp</th>
                            <th className="px-1.5 py-1.5">Delay</th>
                            <th className="px-2 py-1.5">Train / Line</th>
                            <th className="px-2 py-1.5">Dest / Origin</th>
                            <th className="px-1.5 py-1.5">Plat</th>
                            <th className="px-2 py-1.5">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/80">
                          {filteredDepartures.map((d) => (
                            <tr key={d.id} className="hover:bg-slate-800/40">
                              <td className="px-2 py-1.5 font-mono text-slate-100 whitespace-nowrap">{d.scheduledTime}</td>
                              <td className="px-1.5 py-1.5 font-mono text-slate-300 whitespace-nowrap">{d.expectedTime || '—'}</td>
                              <td className="px-1.5 py-1.5 font-mono whitespace-nowrap">
                                {d.delayMin !== null && d.delayMin > 0 ? (
                                  <span className="text-amber-300">+{d.delayMin}m</span>
                                ) : (
                                  <span className="text-emerald-400">0m</span>
                                )}
                              </td>
                              <td className="px-2 py-1.5">
                                <div className="font-semibold text-slate-100 whitespace-nowrap">{d.line || d.trainCode}</div>
                                <div className="text-[9px] text-slate-400 truncate max-w-[110px]" title={d.tractionHint || d.operator}>
                                  {d.tractionHint || d.operator}
                                </div>
                              </td>
                              <td className="px-2 py-1.5 text-slate-200 max-w-[130px] truncate" title={d.direction === 'arrival' && d.origin ? `From ${d.origin}` : d.destination}>
                                {d.direction === 'arrival' && d.origin ? `← ${d.origin}` : `→ ${d.destination}`}
                              </td>
                              <td className="px-1.5 py-1.5 font-mono text-slate-300 whitespace-nowrap">{d.platform || '—'}</td>
                              <td className="px-2 py-1.5 text-[9.5px] whitespace-nowrap">
                                <span
                                  className={
                                    d.status.toLowerCase().includes('cancel')
                                      ? 'text-rose-400 font-semibold'
                                      : d.delayMin && d.delayMin > 0
                                      ? 'text-amber-300'
                                      : 'text-emerald-300'
                                  }
                                >
                                  {d.status}
                                </span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* HONEST REFERENCE TIMETABLE FALLBACK */}
                {!boardLoading && (!boardData?.live || boardData.departures.length === 0) && (
                  <div className="space-y-2">
                    <div className="rounded-md bg-amber-950/50 border border-amber-500/40 px-2.5 py-1.5 text-amber-200 text-[10px] leading-snug">
                      <span className="font-bold">Transparency Notice: </span>
                      {boardData?.limitations ||
                        'No free keyless real-time departure API is publicly available for this operator. Displaying published reference timetable & official links (no simulated live delays).'}
                    </div>
                    <div className="overflow-x-auto rounded-lg border border-slate-700/80">
                      <table className="w-full text-left border-collapse text-[10px]">
                        <thead className="bg-slate-900/90 text-slate-400 uppercase text-[9px] tracking-wide">
                          <tr>
                            <th className="px-2 py-1.5">Dep</th>
                            <th className="px-2 py-1.5">Arr</th>
                            <th className="px-2 py-1.5">Service</th>
                            <th className="px-2 py-1.5">Route</th>
                            <th className="px-2 py-1.5">Freq / Dur</th>
                            <th className="px-2 py-1.5">Traction</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-800/80">
                          {station.referenceServices.map((svc, idx) => (
                            <tr key={`${svc.trainCode}-${idx}`} className="hover:bg-slate-800/40">
                              <td className="px-2 py-1.5 font-mono text-slate-100 whitespace-nowrap">{svc.scheduledDepLocal}</td>
                              <td className="px-2 py-1.5 font-mono text-slate-300 whitespace-nowrap">{svc.scheduledArrLocal}</td>
                              <td className="px-2 py-1.5">
                                <div className="font-semibold text-slate-100 whitespace-nowrap">{svc.trainCode}</div>
                                <div className="text-[9px] text-slate-400 truncate max-w-[115px]">{svc.name}</div>
                              </td>
                              <td className="px-2 py-1.5 text-slate-200 max-w-[130px] truncate" title={`${svc.origin} → ${svc.destination}`}>
                                {svc.origin} → {svc.destination}
                              </td>
                              <td className="px-2 py-1.5 text-slate-300 whitespace-nowrap">
                                <div>{svc.frequency}</div>
                                <div className="text-[9px] text-slate-400">{svc.duration}</div>
                              </td>
                              <td className="px-2 py-1.5 text-[9.5px] text-slate-300 max-w-[110px] truncate" title={svc.traction}>
                                {svc.traction}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </>
            )}
          </>
        )}

        {/* TAB 2: ALL 10 RAIL TYPES & STATIONS */}
        {activeTab === 'types' && (
          <div className="space-y-2.5">
            {/* Search */}
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={stationSearch}
                onChange={(e) => setStationSearch(e.target.value)}
                placeholder="Search station, country, operator, traction, or gauge…"
                aria-label="Search world rail stations"
                className="w-full pl-8 pr-3 py-1.5 rounded-md bg-slate-900 border border-slate-700 text-[11px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-emerald-400"
              />
            </div>

            {/* 10 Rail Type Filter Chips */}
            <div className="flex flex-wrap gap-1">
              <button
                type="button"
                onClick={() => setTypeFilter('all')}
                className={`px-2 py-0.5 rounded-full text-[9.5px] font-semibold border transition-colors ${
                  typeFilter === 'all'
                    ? 'bg-emerald-700/80 text-white border-emerald-400'
                    : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
                }`}
              >
                All ({WORLD_RAIL_STATIONS.length})
              </button>
              {RAIL_TYPE_CATEGORIES.map((cat) => {
                const count = WORLD_RAIL_STATIONS.filter((s) => s.railTypes.includes(cat.id)).length;
                const active = typeFilter === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setTypeFilter(cat.id)}
                    title={cat.description}
                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9.5px] font-semibold border transition-colors ${
                      active
                        ? 'bg-slate-800 text-white border-emerald-400'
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

            {/* Active Category Description */}
            {typeFilter !== 'all' && (
              <div className="rounded-md bg-slate-900/90 border border-slate-700/70 px-2.5 py-1.5 text-[10px] text-slate-300">
                <div className="font-semibold text-white">{RAIL_TYPE_BY_ID[typeFilter].label}</div>
                <div className="text-slate-400 mt-0.5">{RAIL_TYPE_BY_ID[typeFilter].description}</div>
                <div className="text-[9.5px] text-slate-400 mt-0.5">
                  Typical gauge: <span className="text-slate-200">{RAIL_TYPE_BY_ID[typeFilter].typicalGauge}</span> · Traction:{' '}
                  <span className="text-slate-200">{RAIL_TYPE_BY_ID[typeFilter].tractionExamples}</span>
                </div>
              </div>
            )}

            {/* Station Rows */}
            <div className="space-y-1.5">
              {filteredStations.map((st) => {
                const cat = RAIL_TYPE_BY_ID[st.primaryType];
                const isSelected = station?.id === st.id;
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => {
                      onSelectStation(st);
                      onFocusCoords(st.lat, st.lng, 11);
                      setActiveTab('board');
                    }}
                    className={`w-full text-left rounded-lg px-2.5 py-2 border transition-colors ${
                      isSelected
                        ? 'bg-emerald-950/60 border-emerald-400/70'
                        : 'bg-[#0C1628] border-slate-800 hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="h-2 w-2 rounded-full shrink-0"
                          style={{ backgroundColor: cat?.color || '#10B981' }}
                        />
                        <span className="font-semibold text-slate-100 truncate">{st.name}</span>
                        <span className="text-[9px] font-mono text-slate-400 shrink-0">{st.code}</span>
                      </div>
                      {st.liveFeed ? (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 text-[8.5px] font-bold uppercase shrink-0">
                          LIVE
                        </span>
                      ) : (
                        <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[8.5px] font-bold uppercase shrink-0">
                          REF
                        </span>
                      )}
                    </div>
                    <div className="text-[9.5px] text-slate-400 mt-0.5 flex flex-wrap gap-x-2">
                      <span>{st.city}, {st.country}</span>
                      <span>· {st.gauges}</span>
                      <span>· {st.platforms} plat</span>
                      <span className="text-slate-300">· {st.traction}</span>
                    </div>
                  </button>
                );
              })}
              {filteredStations.length === 0 && (
                <div className="py-6 text-center text-slate-400 text-[10.5px]">
                  No stations match the current rail type or search filter.
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 3: NEARBY OSM (ANY LOCATION) */}
        {activeTab === 'nearby' && (
          <div className="space-y-2.5">
            <div className="rounded-lg bg-[#0C1628] border border-slate-700/80 p-2.5 space-y-2">
              <p className="text-[10px] text-slate-300 leading-snug">
                Query real-world OpenStreetMap railway stations, halts, tram stops, metro entrances, monorails, heritage lines, and freight yards around the current map center.
              </p>
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="text-[10px] font-mono text-slate-400">
                  Center: {mapCenter.lat.toFixed(4)}°, {mapCenter.lng.toFixed(4)}°
                </div>
                <div className="flex items-center gap-1.5">
                  <select
                    aria-label="Search radius in km"
                    value={nearbyRadiusKm}
                    onChange={(e) => setNearbyRadiusKm(Number(e.target.value))}
                    className="px-2 py-1 rounded bg-slate-900 border border-slate-700 text-[10px] text-slate-200"
                  >
                    <option value={5}>5 km</option>
                    <option value={12}>12 km</option>
                    <option value={18}>18 km</option>
                    <option value={30}>30 km</option>
                  </select>
                  <button
                    type="button"
                    onClick={handleScanNearbyOsm}
                    disabled={nearbyLoading}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[10.5px] font-semibold disabled:opacity-50"
                  >
                    {nearbyLoading ? (
                      <RefreshCw className="h-3 w-3 animate-spin" />
                    ) : (
                      <Radar className="h-3 w-3" />
                    )}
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
                  {nearbyStations.length} OSM stations near {nearbyScannedCoords.lat.toFixed(3)}°, {nearbyScannedCoords.lng.toFixed(3)}°
                </span>
                {nearbySourceUrl && (
                  <a href={nearbySourceUrl} target="_blank" rel="noreferrer" className="text-emerald-300 underline">
                    Overpass API
                  </a>
                )}
              </div>
            )}

            <div className="space-y-1.5">
              {nearbyStations.map((ns) => (
                <button
                  key={ns.id}
                  type="button"
                  onClick={() => onFocusCoords(ns.lat, ns.lng, 15)}
                  className="w-full text-left rounded-lg px-2.5 py-2 bg-[#0C1628] border border-slate-800 hover:border-emerald-500/50 transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-100 truncate">{ns.name}</span>
                    <span className="text-[9.5px] font-mono text-emerald-300 shrink-0">
                      {ns.distanceKm.toFixed(1)} km
                    </span>
                  </div>
                  <div className="text-[9.5px] text-slate-400 mt-0.5 flex flex-wrap gap-x-2">
                    <span className="text-cyan-300 font-medium">{ns.railType}</span>
                    {ns.operator && <span>· {ns.operator}</span>}
                    {ns.gauge && <span>· {ns.gauge} mm</span>}
                    {ns.electrified && <span>· Elec: {ns.electrified}</span>}
                    {ns.platforms && <span>· {ns.platforms} plat</span>}
                  </div>
                </button>
              ))}
              {!nearbyLoading && nearbyScannedCoords && nearbyStations.length === 0 && !nearbyError && (
                <div className="py-5 text-center text-slate-400 text-[10.5px]">
                  No OpenStreetMap rail stations found in that radius. Pan over a city or increase radius.
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
