import { useMemo, useState } from 'react';
import {
  Check,
  Crosshair,
  Plus,
  Radar,
  RefreshCw,
  Send,
  SlidersHorizontal,
  Video,
  X,
} from 'lucide-react';
import {
  TASKING_STATUS_COLOR,
  TASKING_STATUS_LABEL,
  computePassPointAtProgress,
  computeSensorPassWindows,
  formatEtaLabel,
  getAllowedTaskTransitions,
  type OpticMode,
  type SensorModality,
  type SensorPassWindow,
  type SensorPlatform,
  type SensorTaskOrder,
  type TaskingPriority,
  type TaskingRule,
  type TaskingStatus,
} from '../utils/gothamTaskingEngine';
import { formatCoordPair, toGridLocator } from '../utils/geo';

interface GothamTaskingConsoleProps {
  open: boolean;
  onClose: () => void;
  bottomOffsetClass?: string;
  orders: SensorTaskOrder[];
  rules: TaskingRule[];
  platforms: SensorPlatform[];
  opticMode: OpticMode;
  onSelectOpticMode: (mode: OpticMode) => void;
  cameraCenter: { lat: number; lng: number };
  selectedOrderId: string | null;
  onSelectOrder: (orderId: string | null) => void;
  passProgress?: number;
  onPassProgressChange?: (p: number) => void;
  onFocusCoords: (lat: number, lng: number, zoom?: number) => void;
  onTransitionOrder: (
    orderId: string,
    nextStatus: TaskingStatus,
    note?: string,
    overridePlatformId?: string
  ) => void;
  onToggleRule: (ruleId: string) => void;
  onUpdateRuleThreshold: (ruleId: string, threshold: number) => void;
  onEvaluateRulesNow: () => void;
  onCreateManualOrder: (input: {
    title: string;
    targetName: string;
    targetLat: number;
    targetLng: number;
    modality: SensorModality;
    priority: TaskingPriority;
    platformId: string;
    note: string;
  }) => void;
}

type ConsoleTab = 'queue' | 'feed' | 'rules' | 'manual';

const DOMAIN_LABEL: Record<string, string> = {
  space: 'Space',
  air: 'Air / ISR',
  maritime: 'Maritime',
  land_edge: 'Land / Edge',
};

const MODALITIES: SensorModality[] = ['EO', 'SAR', 'FLIR', 'AIS', 'SIGINT', 'SEISMIC'];
const PRIORITIES: TaskingPriority[] = ['Critical', 'High', 'Routine'];

function SensorFeedCanvas({
  order,
  opticMode,
  feedSubTab,
  onChangeFeedSubTab,
  platform,
  cameraCenter,
}: {
  order: SensorTaskOrder | null;
  opticMode: OpticMode;
  feedSubTab: 'video' | 'details';
  onChangeFeedSubTab: (tab: 'video' | 'details') => void;
  platform: SensorPlatform | null;
  cameraCenter: { lat: number; lng: number };
}) {
  const accent =
    opticMode === 'nvg'
      ? '#34D399'
      : opticMode === 'flir'
      ? '#F59E0B'
      : opticMode === 'eo_obsidian'
      ? '#38BDF8'
      : '#22D3EE';

  const bgGradient =
    opticMode === 'nvg'
      ? 'from-[#03160D] via-[#062417] to-[#020E08]'
      : opticMode === 'flir'
      ? 'from-[#17120A] via-[#261D10] to-[#0E0B07]'
      : 'from-[#050B14] via-[#0B1626] to-[#040810]';

  const lat = order?.targetLat ?? cameraCenter.lat;
  const lng = order?.targetLng ?? cameraCenter.lng;
  const grid = toGridLocator(lat, lng);

  return (
    <div className="space-y-2.5">
      {/* GEOMETRY | DETAILS segmented toggle */}
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex rounded bg-[#0A1324] border border-slate-800 p-0.5">
          <button
            type="button"
            onClick={() => onChangeFeedSubTab('video')}
            aria-pressed={feedSubTab === 'video'}
            className={`px-2.5 py-1 rounded text-[10px] font-semibold transition-colors whitespace-nowrap ${
              feedSubTab === 'video'
                ? 'bg-slate-100 text-slate-950'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            Geometry
          </button>
          <button
            type="button"
            onClick={() => onChangeFeedSubTab('details')}
            aria-pressed={feedSubTab === 'details'}
            className={`px-2.5 py-1 rounded text-[10px] font-semibold transition-colors whitespace-nowrap ${
              feedSubTab === 'details'
                ? 'bg-slate-100 text-slate-950'
                : 'text-slate-400 hover:text-slate-100'
            }`}
          >
            Details
          </button>
        </div>
        <span className="text-[10px] font-mono tabular-nums text-slate-400 truncate">
          {order ? `${order.modality} · ${DOMAIN_LABEL[order.domain] ?? order.domain}` : 'Standby'}
        </span>
      </div>

      {feedSubTab === 'video' ? (
        <div
          className={`gotham-corner-frame relative rounded-[2px] border border-white/15 overflow-hidden bg-gradient-to-b ${bgGradient}`}
          data-testid="sensor-feed-viewport"
        >
          <svg viewBox="0 0 320 190" className="w-full h-[182px] block" aria-label="Target geometry projection">
            <defs>
              <pattern id="gothamFeedGrid" width="24" height="24" patternUnits="userSpaceOnUse">
                <path
                  d="M 24 0 L 0 0 0 24"
                  fill="none"
                  stroke={accent}
                  strokeWidth="0.4"
                  strokeOpacity="0.16"
                />
              </pattern>
              <radialGradient id="gothamSwathGrad" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor={accent} stopOpacity="0.16" />
                <stop offset="70%" stopColor={accent} stopOpacity="0.04" />
                <stop offset="100%" stopColor={accent} stopOpacity="0" />
              </radialGradient>
            </defs>

            <rect width="320" height="190" fill="url(#gothamFeedGrid)" />

            {/* Geodesic Range Reference Rings */}
            <circle cx="160" cy="86" r="62" fill="url(#gothamSwathGrad)" />
            <circle cx="160" cy="86" r="54" fill="none" stroke={accent} strokeWidth="0.7" strokeDasharray="3 4" strokeOpacity="0.55" />
            <circle cx="160" cy="86" r="32" fill="none" stroke={accent} strokeWidth="0.8" strokeOpacity="0.65" />
            <circle className="gotham-reticle-lock" cx="160" cy="86" r="12" fill="none" stroke={order ? '#EF4444' : accent} strokeWidth="1.2" strokeOpacity="0.9" />

            {/* Exact Sensor Line-of-Sight Azimuth Vector */}
            {order && (
              <line
                x1="160"
                y1="86"
                x2={160 + Math.cos(((order.bearingDeg - 90) * Math.PI) / 180) * 58}
                y2={86 + Math.sin(((order.bearingDeg - 90) * Math.PI) / 180) * 58}
                stroke="#F8FAFC"
                strokeWidth="1.3"
                className="gotham-arc-flow"
                strokeOpacity="0.9"
              />
            )}

            {/* Crosshair Bracket Reticle */}
            <line x1="124" y1="86" x2="148" y2="86" stroke={accent} strokeWidth="1" strokeOpacity="0.8" />
            <line x1="172" y1="86" x2="196" y2="86" stroke={accent} strokeWidth="1" strokeOpacity="0.8" />
            <line x1="160" y1="50" x2="160" y2="74" stroke={accent} strokeWidth="1" strokeOpacity="0.8" />
            <line x1="160" y1="98" x2="160" y2="122" stroke={accent} strokeWidth="1" strokeOpacity="0.8" />

            {/* Corner Framing Brackets */}
            <path d="M 10,22 L 10,10 L 22,10" fill="none" stroke={accent} strokeWidth="1.2" strokeOpacity="0.7" />
            <path d="M 298,10 L 310,10 L 310,22" fill="none" stroke={accent} strokeWidth="1.2" strokeOpacity="0.7" />
            <path d="M 10,168 L 10,180 L 22,180" fill="none" stroke={accent} strokeWidth="1.2" strokeOpacity="0.7" />
            <path d="M 298,180 L 310,180 L 310,168" fill="none" stroke={accent} strokeWidth="1.2" strokeOpacity="0.7" />

            {/* Center target dot */}
            <circle cx="160" cy="86" r="2.6" fill={order ? '#EF4444' : accent} />

            {/* Honest Geometry & Stream Telemetry Labels */}
            <text x="16" y="22" fill={accent} fontSize="8.5" fontFamily="monospace" fontWeight="600">
              {order ? order.platformName.slice(0, 26) : 'NO TARGET LOCKED'}
            </text>
            <text x="304" y="22" fill={accent} fontSize="8.5" fontFamily="monospace" textAnchor="end">
              {order ? `BRG ${Math.round(order.bearingDeg)}° · ${order.distanceKm} km` : 'BRG ---'}
            </text>
            <text x="160" y="156" fill="#94A3B8" fontSize="7" fontFamily="monospace" textAnchor="middle">
              {order ? 'NO LIVE FMV STREAM ($0 OPEN DATA · GEOMETRY ONLY)' : 'SELECT ORDER TO COMPUTE GEOMETRY'}
            </text>
            <text x="16" y="174" fill="#E2E8F0" fontSize="8" fontFamily="monospace">
              {formatCoordPair(lat, lng)}
            </text>
            <text x="304" y="174" fill={accent} fontSize="8" fontFamily="monospace" textAnchor="end">
              {grid}
            </text>
          </svg>
        </div>
      ) : (
        <div className="rounded border border-slate-800 bg-[#0A1120] p-2.5 space-y-2 text-[11px]">
          {order ? (
            <>
              <div className="flex items-start justify-between gap-2 pb-1.5 border-b border-slate-800">
                <div className="min-w-0">
                  <div className="font-semibold text-slate-100 truncate">{order.targetName}</div>
                  <div className="text-[10px] text-slate-400">{order.title}</div>
                </div>
                <span
                  className="text-[10px] font-mono font-semibold shrink-0"
                  style={{ color: TASKING_STATUS_COLOR[order.status] }}
                >
                  {TASKING_STATUS_LABEL[order.status]}
                </span>
              </div>
              <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-[10px] font-mono tabular-nums">
                <div>
                  <dt className="text-slate-500">Platform</dt>
                  <dd className="text-slate-200 truncate">{order.platformName}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Source</dt>
                  <dd className="text-slate-200 truncate">{platform?.source ?? 'Live Feed Unavailable'}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Range / Bearing</dt>
                  <dd className="text-slate-200">
                    {order.distanceKm.toLocaleString()} km · {Math.round(order.bearingDeg)}°
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">ETA / Footprint</dt>
                  <dd className="text-cyan-300">
                    {formatEtaLabel(order.etaMinutes)} · {order.footprintRadiusKm} km
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Rule Confidence</dt>
                  <dd className="text-slate-200">{order.confidencePct}%</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Grid Locator</dt>
                  <dd className="text-slate-200">{grid}</dd>
                </div>
              </dl>
              <div className="pt-1.5 border-t border-slate-800 space-y-1">
                <div className="text-[10px] font-medium text-slate-400">Audit Trail</div>
                {order.audit.slice(-4).map((entry, i) => (
                  <div key={`${order.id}-audit-${i}`} className="text-[10px] text-slate-300 leading-snug">
                    <span className="font-mono text-slate-500">{entry.actor}</span>
                    <span className="text-slate-600" aria-hidden="true"> · </span>
                    <span className="text-cyan-300">{entry.action}</span>
                    <span className="text-slate-600" aria-hidden="true"> · </span>
                    <span>{entry.note}</span>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="py-6 text-center text-slate-400 text-[11px]">
              Select a tasking order from Queue to inspect full sensor geometry and audit trail.
            </div>
          )}
        </div>
      )}

      {order && (
        <div className="text-[10px] text-slate-400 leading-relaxed">
          {order.rationale}
        </div>
      )}
    </div>
  );
}

export function GothamTaskingConsole({
  open,
  onClose,
  bottomOffsetClass = 'bottom-16',
  orders,
  rules,
  platforms,
  opticMode,
  onSelectOpticMode,
  cameraCenter,
  selectedOrderId,
  onSelectOrder,
  passProgress = 0.42,
  onPassProgressChange,
  onFocusCoords,
  onTransitionOrder,
  onToggleRule,
  onUpdateRuleThreshold,
  onEvaluateRulesNow,
  onCreateManualOrder,
}: GothamTaskingConsoleProps) {
  const [tab, setTab] = useState<ConsoleTab>('queue');
  const [feedSubTab, setFeedSubTab] = useState<'video' | 'details'>('video');
  const [overrideOrderId, setOverrideOrderId] = useState<string | null>(null);
  const [overridePlatformId, setOverridePlatformId] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<'active' | 'pending' | 'all'>('active');
  const [localProgress, setLocalProgress] = useState(0.42);
  const activePassProgress = onPassProgressChange ? passProgress : localProgress;
  const setPassProgress = (p: number) => {
    const clamped = Math.max(0, Math.min(1, p));
    if (onPassProgressChange) onPassProgressChange(clamped);
    else setLocalProgress(clamped);
  };

  // Manual tasking form state
  const [manualTitle, setManualTitle] = useState('');
  const [manualTargetName, setManualTargetName] = useState('');
  const [manualLat, setManualLat] = useState('');
  const [manualLng, setManualLng] = useState('');
  const [manualModality, setManualModality] = useState<SensorModality>('EO');
  const [manualPriority, setManualPriority] = useState<TaskingPriority>('High');
  const [manualPlatformId, setManualPlatformId] = useState<string>(platforms[0]?.id ?? '');
  const [manualNote, setManualNote] = useState('');
  const [manualError, setManualError] = useState<string | null>(null);

  const stats = useMemo(() => {
    const pending = orders.filter((o) => o.status === 'pending_review').length;
    const active = orders.filter((o) =>
      ['approved', 'dispatched', 'collecting', 'overridden'].includes(o.status)
    ).length;
    const done = orders.filter((o) => o.status === 'completed').length;
    return { pending, active, done };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const list =
      statusFilter === 'pending'
        ? orders.filter((o) => o.status === 'pending_review')
        : statusFilter === 'active'
        ? orders.filter((o) => o.status !== 'rejected' && o.status !== 'completed')
        : orders;
    const priorityRank: Record<TaskingPriority, number> = { Critical: 0, High: 1, Routine: 2 };
    return [...list].sort((a, b) => priorityRank[a.priority] - priorityRank[b.priority]);
  }, [orders, statusFilter]);

  const selectedOrder = useMemo(() => {
    if (selectedOrderId) {
      return orders.find((o) => o.id === selectedOrderId) ?? null;
    }
    return filteredOrders[0] ?? orders[0] ?? null;
  }, [orders, filteredOrders, selectedOrderId]);

  const selectedPlatform = useMemo(() => {
    if (!selectedOrder) return null;
    return platforms.find((p) => p.id === selectedOrder.platformId) ?? null;
  }, [platforms, selectedOrder]);

  const passWindows = useMemo<SensorPassWindow[]>(() => {
    const byId = new Map(platforms.map((p) => [p.id, p]));
    const list: SensorPassWindow[] = [];
    for (const o of orders) {
      if (o.status === 'rejected' || o.status === 'completed') continue;
      const win = computeSensorPassWindows(o, byId.get(o.platformId) ?? null);
      if (win) list.push(win);
      if (list.length >= 5) break;
    }
    return list;
  }, [orders, platforms]);

  const activePass = useMemo(() => {
    if (!passWindows.length) return null;
    return passWindows.find((p) => p.orderId === selectedOrder?.id) ?? passWindows[0];
  }, [passWindows, selectedOrder]);

  const activePassSample = useMemo(() => {
    if (!activePass) return null;
    return computePassPointAtProgress(activePass, activePassProgress);
  }, [activePass, activePassProgress]);

  if (!open) return null;

  const handleSubmitManual = (ev: React.FormEvent) => {
    ev.preventDefault();
    const lat = manualLat.trim() === '' ? cameraCenter.lat : Number(manualLat);
    const lng = manualLng.trim() === '' ? cameraCenter.lng : Number(manualLng);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
      setManualError('Enter a valid latitude between -90 and 90.');
      return;
    }
    if (!Number.isFinite(lng) || lng < -180 || lng > 180) {
      setManualError('Enter a valid longitude between -180 and 180.');
      return;
    }
    const chosenPlatform = platforms.find((p) => p.id === manualPlatformId) ?? platforms[0];
    if (!chosenPlatform) {
      setManualError('No sensor platform available.');
      return;
    }
    setManualError(null);
    onCreateManualOrder({
      title: manualTitle.trim() || `${manualModality} Tasking Order`,
      targetName: manualTargetName.trim() || `AOI ${lat.toFixed(2)}, ${lng.toFixed(2)}`,
      targetLat: lat,
      targetLng: lng,
      modality: manualModality,
      priority: manualPriority,
      platformId: chosenPlatform.id,
      note: manualNote.trim(),
    });
    setManualTitle('');
    setManualTargetName('');
    setManualNote('');
    setTab('queue');
    setStatusFilter('active');
  };

  return (
    <aside
      data-testid="gotham-tasking-console"
      aria-label="Sensor and Asset Tasking Console"
      className={`gotham-panel-enter gotham-corner-frame pointer-events-auto absolute top-[4.15rem] right-3 ${bottomOffsetClass} z-[52] w-[min(368px,calc(100vw-1.5rem))] flex flex-col rounded-[2px] bg-[#060A12]/96 border border-white/15 shadow-2xl text-slate-100 overflow-hidden`}
    >
      {/* Header */}
      <div className="px-3 py-2.5 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <Radar className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
            <h2 className="text-[12px] font-semibold tracking-tight text-slate-100 truncate">
              Sensor Tasking Engine
            </h2>
          </div>
          <div className="mt-0.5 text-[10px] font-mono tabular-nums text-slate-400 flex items-center gap-1.5">
            <span className="text-amber-300">{stats.pending} awaiting</span>
            <span aria-hidden="true">·</span>
            <span className="text-cyan-300">{stats.active} active</span>
            <span aria-hidden="true">·</span>
            <span>{stats.done} done</span>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onEvaluateRulesNow}
            title="Re-evaluate autonomous tasking rules against active targets"
            aria-label="Evaluate tasking rules"
            className="p-1.5 rounded bg-[#0B1220] hover:bg-slate-800 border border-slate-800 text-cyan-300 transition-colors"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Sensor Tasking Console"
            className="p-1.5 rounded bg-[#0B1220] hover:bg-slate-800 border border-slate-800 text-slate-300 transition-colors"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Primary Segmented Tabs */}
      <div className="px-3 pt-2 pb-2 border-b border-slate-800 shrink-0">
        <div className="grid grid-cols-4 gap-1 p-0.5 rounded bg-[#0A1324] border border-slate-800">
          {(
            [
              { id: 'queue', label: 'Queue', icon: Crosshair },
              { id: 'feed', label: 'Sensor', icon: Video },
              { id: 'rules', label: 'Rules', icon: SlidersHorizontal },
              { id: 'manual', label: 'Manual', icon: Plus },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                aria-pressed={active}
                className={`inline-flex items-center justify-center gap-1 py-1.5 rounded text-[10px] font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-cyan-700 text-white'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                <Icon className="h-3 w-3 shrink-0" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable Tab Body */}
      <div className="flex-1 overflow-y-auto rail-scroll p-3 space-y-2.5">
        {tab === 'queue' && (
          <>
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex rounded bg-[#0A1324] border border-slate-800 p-0.5">
                {(
                  [
                    { id: 'active', label: 'Active' },
                    { id: 'pending', label: `Pending (${stats.pending})` },
                    { id: 'all', label: 'All' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setStatusFilter(f.id)}
                    aria-pressed={statusFilter === f.id}
                    className={`px-2 py-0.5 rounded text-[10px] font-medium transition-colors whitespace-nowrap ${
                      statusFilter === f.id
                        ? 'bg-slate-200 text-slate-950'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <span className="text-[10px] text-slate-500 whitespace-nowrap">HITL Control</span>
            </div>

            {/* Real-time Topocentric Look Angles for active live platforms */}
            {passWindows.length > 0 && (
              <div
                data-testid="collection-window-timeline"
                className="rounded-[2px] border border-white/12 bg-[#050912] p-2 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2 text-[9.5px] font-mono tabular-nums">
                  <span className="text-slate-300 uppercase tracking-wider">Live Look Angles</span>
                  <span className="text-cyan-300">
                    {activePassSample
                      ? `${activePassSample.phase} · EL ${Math.round(activePassSample.elDeg)}°`
                      : 'STANDBY'}
                  </span>
                </div>
                <div className="space-y-1">
                  {passWindows.map((pw) => {
                    const isSel = pw.orderId === activePass?.orderId;
                    const elPct = Math.max(4, Math.min(100, (pw.currentElDeg / 90) * 100));
                    return (
                      <button
                        key={pw.orderId}
                        type="button"
                        onClick={() => onSelectOrder(pw.orderId)}
                        className="w-full text-left group space-y-0.5"
                      >
                        <div className="flex items-center justify-between gap-1 text-[9px] font-mono text-slate-400">
                          <span className={`truncate ${isSel ? 'text-slate-100' : 'group-hover:text-slate-200'}`}>
                            {pw.modality} · {pw.platformName.split(' ')[0]}
                          </span>
                          <span className="shrink-0 tabular-nums">
                            {Math.round(pw.currentElDeg)}° · {Math.round(pw.slantRangeKm).toLocaleString()} km
                          </span>
                        </div>
                        <div className="relative h-2 w-full rounded-[1px] bg-[#0B1528] border border-white/15 overflow-hidden">
                          <div
                            className="absolute inset-y-0 left-0 rounded-[1px]"
                            style={{
                              width: `${pw.aboveHorizon ? elPct : 4}%`,
                              backgroundColor: pw.aboveHorizon ? pw.color : '#475569',
                              opacity: isSel ? 0.95 : 0.62,
                            }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
                {activePass?.hasEphemeris && (
                  <div className="flex items-center gap-2 pt-0.5">
                    <span className="text-[8.5px] font-mono text-slate-500 uppercase">TLE</span>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      value={Math.round(activePassProgress * 100)}
                      onChange={(ev) => setPassProgress(Number(ev.target.value) / 100)}
                      aria-label="Scrub real ephemeris track"
                      className="flex-1 h-1 accent-cyan-400 cursor-pointer"
                    />
                    <span className="text-[8.5px] font-mono text-slate-500 uppercase">END</span>
                  </div>
                )}
              </div>
            )}

            {filteredOrders.length === 0 ? (
              <div className="rounded border border-slate-800 bg-[#0A1120] p-4 text-center space-y-2">
                <p className="text-[11px] text-slate-300">
                  {platforms.length === 0
                    ? 'Waiting for live telemetry feeds.'
                    : 'No tasking orders in this filter.'}
                </p>
                <p className="text-[10px] text-slate-500">
                  {platforms.length === 0
                    ? 'No synthetic platforms are injected. Once live aircraft, satellite, or AIS feeds load, you can evaluate rules or create manual tasks.'
                    : 'Run the rule engine or submit a manual sensor task to begin orchestration.'}
                </p>
                <button
                  type="button"
                  onClick={onEvaluateRulesNow}
                  className="px-3 py-1.5 rounded bg-cyan-700 hover:bg-cyan-600 text-white text-[10px] font-semibold"
                >
                  Scan Live Targets
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                {filteredOrders.map((order) => {
                  const selected = selectedOrder?.id === order.id;
                  const allowed = getAllowedTaskTransitions(order.status);
                  const statusColor = TASKING_STATUS_COLOR[order.status];
                  const isOverriding = overrideOrderId === order.id;

                  return (
                    <div
                      key={order.id}
                      onClick={() => onSelectOrder(order.id)}
                      className={`rounded border p-2.5 space-y-2 transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[#0C192C] border-cyan-500/65'
                          : 'bg-[#0A1120] border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-[11px] font-semibold text-slate-100 leading-snug">
                            {order.title}
                          </div>
                          <div className="mt-0.5 text-[10px] text-slate-400 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 font-mono tabular-nums">
                            <span style={{ color: statusColor }}>{TASKING_STATUS_LABEL[order.status]}</span>
                            <span aria-hidden="true">·</span>
                            <span>{order.priority}</span>
                            <span aria-hidden="true">·</span>
                            <span>{order.modality}</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(ev) => {
                            ev.stopPropagation();
                            onSelectOrder(order.id);
                            onFocusCoords(order.targetLat, order.targetLng, 7);
                          }}
                          title="Focus target on map"
                          aria-label={`Focus ${order.targetName}`}
                          className="p-1 rounded bg-[#0B1220] hover:bg-slate-800 border border-slate-800 text-cyan-300 shrink-0"
                        >
                          <Crosshair className="h-3 w-3" />
                        </button>
                      </div>

                      <div className="text-[10px] text-slate-400 font-mono tabular-nums flex items-center justify-between gap-2">
                        <span className="truncate">{order.platformName}</span>
                        <span className="shrink-0 text-slate-300">
                          ETA {formatEtaLabel(order.etaMinutes)} · {order.confidencePct}%
                        </span>
                      </div>

                      {/* Action Controls */}
                      <div
                        className="flex flex-wrap items-center gap-1 pt-1 border-t border-slate-800/80"
                        onClick={(ev) => ev.stopPropagation()}
                      >
                        {allowed.includes('approved') && (
                          <button
                            type="button"
                            onClick={() => onTransitionOrder(order.id, 'approved')}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-700 hover:bg-emerald-600 text-white text-[10px] font-semibold"
                          >
                            <Check className="h-2.5 w-2.5" />
                            <span>Approve</span>
                          </button>
                        )}
                        {allowed.includes('dispatched') && (
                          <button
                            type="button"
                            onClick={() => onTransitionOrder(order.id, 'dispatched')}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-cyan-700 hover:bg-cyan-600 text-white text-[10px] font-semibold"
                          >
                            <Send className="h-2.5 w-2.5" />
                            <span>Dispatch</span>
                          </button>
                        )}
                        {allowed.includes('collecting') && (
                          <button
                            type="button"
                            onClick={() => onTransitionOrder(order.id, 'collecting')}
                            className="px-2 py-1 rounded bg-teal-700 hover:bg-teal-600 text-white text-[10px] font-semibold"
                          >
                            Start Collect
                          </button>
                        )}
                        {allowed.includes('completed') && (
                          <button
                            type="button"
                            onClick={() => onTransitionOrder(order.id, 'completed')}
                            className="px-2 py-1 rounded bg-slate-700 hover:bg-slate-600 text-white text-[10px] font-semibold"
                          >
                            Complete
                          </button>
                        )}
                        {allowed.includes('overridden') && (
                          <button
                            type="button"
                            onClick={() => {
                              setOverrideOrderId(isOverriding ? null : order.id);
                              setOverridePlatformId(order.platformId);
                            }}
                            className="px-2 py-1 rounded bg-[#0B1220] hover:bg-slate-800 border border-slate-700 text-slate-200 text-[10px] font-medium"
                          >
                            Override
                          </button>
                        )}
                        {allowed.includes('rejected') && (
                          <button
                            type="button"
                            onClick={() => onTransitionOrder(order.id, 'rejected')}
                            className="px-2 py-1 rounded bg-[#0B1220] hover:bg-rose-950 border border-slate-800 text-slate-400 hover:text-rose-200 text-[10px] font-medium"
                          >
                            Reject
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            onSelectOrder(order.id);
                            setTab('feed');
                          }}
                          className="ml-auto px-1.5 py-1 rounded text-[10px] text-cyan-300 hover:text-cyan-100 font-medium"
                        >
                          Feed
                        </button>
                      </div>

                      {isOverriding && (
                        <div
                          className="pt-2 border-t border-slate-800 space-y-1.5"
                          onClick={(ev) => ev.stopPropagation()}
                        >
                          <label className="block text-[10px] text-slate-400">
                            Reassign Sensor Platform
                          </label>
                          <select
                            value={overridePlatformId}
                            onChange={(ev) => setOverridePlatformId(ev.target.value)}
                            className="w-full px-2 py-1 rounded bg-[#060C18] border border-slate-700 text-[10px] text-slate-100"
                          >
                            {platforms.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name} ({DOMAIN_LABEL[p.domain]})
                              </option>
                            ))}
                          </select>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                onTransitionOrder(
                                  order.id,
                                  'overridden',
                                  'Manual platform override applied.',
                                  overridePlatformId
                                );
                                setOverrideOrderId(null);
                              }}
                              className="px-2.5 py-1 rounded bg-purple-700 hover:bg-purple-600 text-white text-[10px] font-semibold"
                            >
                              Apply Override
                            </button>
                            <button
                              type="button"
                              onClick={() => setOverrideOrderId(null)}
                              className="px-2 py-1 rounded text-[10px] text-slate-400 hover:text-slate-200"
                            >
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {tab === 'feed' && (
          <div className="space-y-3">
            <SensorFeedCanvas
              order={selectedOrder}
              opticMode={opticMode}
              feedSubTab={feedSubTab}
              onChangeFeedSubTab={setFeedSubTab}
              platform={selectedPlatform}
              cameraCenter={cameraCenter}
            />

            <div className="pt-2 border-t border-slate-800 space-y-1.5">
              <div className="text-[10px] font-medium text-slate-400">Optic Spectrum Mode</div>
              <div className="grid grid-cols-5 gap-1">
                {(
                  [
                    { id: 'standard', label: 'STD' },
                    { id: 'eo_obsidian', label: 'EO' },
                    { id: 'nvg', label: 'NVG' },
                    { id: 'flir', label: 'FLIR' },
                    { id: 'tactical_grid', label: 'GRID' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onSelectOpticMode(m.id)}
                    aria-pressed={opticMode === m.id}
                    className={`py-1 rounded text-[10px] font-mono font-semibold border transition-colors ${
                      opticMode === m.id
                        ? 'bg-slate-100 text-slate-950 border-white'
                        : 'bg-[#0A1120] text-slate-400 border-slate-800 hover:text-slate-100'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {selectedOrder && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    onFocusCoords(selectedOrder.targetLat, selectedOrder.targetLng, 8)
                  }
                  className="flex-1 py-1.5 rounded bg-cyan-700 hover:bg-cyan-600 text-white text-[10px] font-semibold"
                >
                  Center Target
                </button>
                <button
                  type="button"
                  onClick={() => setTab('queue')}
                  className="px-3 py-1.5 rounded bg-[#0A1120] hover:bg-slate-800 border border-slate-700 text-slate-200 text-[10px] font-medium"
                >
                  Back to Queue
                </button>
              </div>
            )}
          </div>
        )}

        {tab === 'rules' && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[10px] text-slate-400">
                Autonomous rules propose HITL tasks when thresholds are crossed.
              </p>
              <button
                type="button"
                onClick={onEvaluateRulesNow}
                className="px-2 py-1 rounded bg-cyan-700 hover:bg-cyan-600 text-white text-[10px] font-semibold shrink-0"
              >
                Run
              </button>
            </div>
            {rules.map((rule) => (
              <div
                key={rule.id}
                className="rounded border border-slate-800 bg-[#0A1120] p-2.5 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold text-slate-100">{rule.name}</div>
                    <div className="text-[10px] text-slate-400 leading-snug mt-0.5">
                      {rule.description}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onToggleRule(rule.id)}
                    aria-pressed={rule.enabled}
                    className={`px-2 py-0.5 rounded text-[10px] font-semibold border shrink-0 transition-colors ${
                      rule.enabled
                        ? 'bg-emerald-950 border-emerald-500/60 text-emerald-300'
                        : 'bg-[#060C18] border-slate-700 text-slate-500'
                    }`}
                  >
                    {rule.enabled ? 'On' : 'Off'}
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2 text-[10px] font-mono tabular-nums text-slate-400">
                  <span>
                    {DOMAIN_LABEL[rule.preferredDomain]} · {rule.preferredModality}
                  </span>
                  <span className="text-cyan-300">
                    ≥ {rule.threshold} {rule.thresholdUnit}
                  </span>
                </div>
                <input
                  type="range"
                  min={rule.thresholdMin}
                  max={rule.thresholdMax}
                  step={rule.thresholdStep}
                  value={rule.threshold}
                  aria-label={`${rule.name} threshold`}
                  onChange={(ev) =>
                    onUpdateRuleThreshold(rule.id, Number(ev.target.value))
                  }
                  className="w-full accent-cyan-400"
                />
              </div>
            ))}
          </div>
        )}

        {tab === 'manual' && (
          <form onSubmit={handleSubmitManual} className="space-y-2.5 text-[11px]">
            <div>
              <label htmlFor="task-title" className="block text-[10px] text-slate-400 mb-1">
                Task Title
              </label>
              <input
                id="task-title"
                type="text"
                value={manualTitle}
                onChange={(ev) => setManualTitle(ev.target.value)}
                placeholder="e.g. Harbor berth revisit"
                className="w-full px-2.5 py-1.5 rounded bg-[#0A1120] border border-slate-700 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
              />
            </div>
            <div>
              <label htmlFor="task-target" className="block text-[10px] text-slate-400 mb-1">
                Target / AOI Name
              </label>
              <input
                id="task-target"
                type="text"
                value={manualTargetName}
                onChange={(ev) => setManualTargetName(ev.target.value)}
                placeholder="Defaults to map center"
                className="w-full px-2.5 py-1.5 rounded bg-[#0A1120] border border-slate-700 text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="task-lat" className="block text-[10px] text-slate-400 mb-1">
                  Latitude
                </label>
                <input
                  id="task-lat"
                  type="number"
                  step="any"
                  value={manualLat}
                  onChange={(ev) => setManualLat(ev.target.value)}
                  placeholder={cameraCenter.lat.toFixed(3)}
                  className="w-full px-2 py-1.5 rounded bg-[#0A1120] border border-slate-700 font-mono text-[10px] tabular-nums text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
                />
              </div>
              <div>
                <label htmlFor="task-lng" className="block text-[10px] text-slate-400 mb-1">
                  Longitude
                </label>
                <input
                  id="task-lng"
                  type="number"
                  step="any"
                  value={manualLng}
                  onChange={(ev) => setManualLng(ev.target.value)}
                  placeholder={cameraCenter.lng.toFixed(3)}
                  className="w-full px-2 py-1.5 rounded bg-[#0A1120] border border-slate-700 font-mono text-[10px] tabular-nums text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="task-mod" className="block text-[10px] text-slate-400 mb-1">
                  Sensor Modality
                </label>
                <select
                  id="task-mod"
                  value={manualModality}
                  onChange={(ev) => setManualModality(ev.target.value as SensorModality)}
                  className="w-full px-2 py-1.5 rounded bg-[#0A1120] border border-slate-700 text-[10px] text-slate-100"
                >
                  {MODALITIES.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="task-prio" className="block text-[10px] text-slate-400 mb-1">
                  Priority
                </label>
                <select
                  id="task-prio"
                  value={manualPriority}
                  onChange={(ev) => setManualPriority(ev.target.value as TaskingPriority)}
                  className="w-full px-2 py-1.5 rounded bg-[#0A1120] border border-slate-700 text-[10px] text-slate-100"
                >
                  {PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label htmlFor="task-plat" className="block text-[10px] text-slate-400 mb-1">
                Assigned Platform
              </label>
              <select
                id="task-plat"
                value={manualPlatformId}
                onChange={(ev) => setManualPlatformId(ev.target.value)}
                disabled={platforms.length === 0}
                className="w-full px-2 py-1.5 rounded bg-[#0A1120] border border-slate-700 text-[10px] text-slate-100 disabled:opacity-50"
              >
                {platforms.length === 0 ? (
                  <option value="">No live sensor platforms loaded</option>
                ) : (
                  platforms.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({DOMAIN_LABEL[p.domain]})
                    </option>
                  ))
                )}
              </select>
            </div>
            <div>
              <label htmlFor="task-note" className="block text-[10px] text-slate-400 mb-1">
                Collection Note
              </label>
              <textarea
                id="task-note"
                rows={2}
                value={manualNote}
                onChange={(ev) => setManualNote(ev.target.value)}
                placeholder="Collection guidance or analyst rationale"
                className="w-full px-2.5 py-1.5 rounded bg-[#0A1120] border border-slate-700 text-[10px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400 resize-none"
              />
            </div>
            {manualError && (
              <p className="text-[10px] text-rose-400">{manualError}</p>
            )}
            <button
              type="submit"
              className="w-full py-2 rounded bg-cyan-700 hover:bg-cyan-600 text-white text-[11px] font-semibold transition-colors"
            >
              Create & Approve Task Order
            </button>
          </form>
        )}
      </div>
    </aside>
  );
}
