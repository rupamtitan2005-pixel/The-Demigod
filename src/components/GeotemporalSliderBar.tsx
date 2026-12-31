import {
  AlertTriangle,
  Clock,
  Crosshair,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Sparkles,
  X,
} from 'lucide-react';
import type { GeotemporalAnomaly, GeotemporalMode } from '../utils/geotemporalOntology';

interface GeotemporalSliderBarProps {
  open: boolean;
  mode: GeotemporalMode;
  windowStartMs: number;
  windowEndMs: number;
  cursorMs: number;
  isPlaying: boolean;
  playbackSpeed: 1 | 4 | 12;
  anomalies: GeotemporalAnomaly[];
  selectedAnomalyId: string | null;
  gibsSyncActive: boolean;
  onClose: () => void;
  onChangeMode: (mode: GeotemporalMode) => void;
  onChangeCursorMs: (ms: number) => void;
  onTogglePlay: () => void;
  onCycleSpeed: () => void;
  onResetToPresent: () => void;
  onToggleGibsSync: () => void;
  onSelectAnomaly: (anomaly: GeotemporalAnomaly) => void;
  onPinAnomaly: (anomaly: GeotemporalAnomaly) => void;
}

function formatReadout(ms: number, mode: GeotemporalMode): string {
  const d = new Date(ms);
  if (mode === 'eo_decade') {
    return d.toISOString().slice(0, 10);
  }
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const min = String(d.getUTCMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${min} UTC`;
}

export function GeotemporalSliderBar({
  open,
  mode,
  windowStartMs,
  windowEndMs,
  cursorMs,
  isPlaying,
  playbackSpeed,
  anomalies,
  selectedAnomalyId,
  gibsSyncActive,
  onClose,
  onChangeMode,
  onChangeCursorMs,
  onTogglePlay,
  onCycleSpeed,
  onResetToPresent,
  onToggleGibsSync,
  onSelectAnomaly,
  onPinAnomaly,
}: GeotemporalSliderBarProps) {
  if (!open) return null;

  const span = Math.max(1, windowEndMs - windowStartMs);
  const progress = Math.max(0, Math.min(1000, Math.round(((cursorMs - windowStartMs) / span) * 1000)));
  const stepMs = mode === 'track_72h' ? 3_600_000 * 3 : 86_400_000 * 90;

  return (
    <section
      aria-label="Geotemporal Analysis Scrubber"
      data-testid="geotemporal-bar"
      className="pointer-events-auto absolute bottom-3 left-1/2 -translate-x-1/2 z-30 w-[min(920px,96vw)] rounded-xl bg-[#0B1220]/96 border border-[#1E293B] shadow-2xl px-3.5 py-2.5 text-slate-100 space-y-2"
    >
      {/* Row 1: Header, Mode Selector, Playback Controls, Timestamp Readout */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
            <Clock className="h-3.5 w-3.5 text-amber-400 shrink-0" />
            <span>Geotemporal Analysis</span>
          </div>

          <div
            className="inline-flex rounded-md bg-[#0F172A] border border-[#1E293B] p-0.5 text-[10px]"
            role="group"
            aria-label="Geotemporal window mode"
          >
            <button
              type="button"
              onClick={() => onChangeMode('track_72h')}
              className={`px-2 py-0.5 rounded font-medium whitespace-nowrap shrink-0 transition-colors ${
                mode === 'track_72h'
                  ? 'bg-amber-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              72h Tracks &amp; Loitering
            </button>
            <button
              type="button"
              onClick={() => onChangeMode('eo_decade')}
              className={`px-2 py-0.5 rounded font-medium whitespace-nowrap shrink-0 transition-colors ${
                mode === 'eo_decade'
                  ? 'bg-amber-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              2016–2026 EO Construction
            </button>
          </div>

          {mode === 'eo_decade' && (
            <button
              type="button"
              onClick={onToggleGibsSync}
              className={`px-2 py-0.5 rounded text-[10px] font-medium whitespace-nowrap shrink-0 border transition-colors ${
                gibsSyncActive
                  ? 'bg-teal-900/90 text-teal-200 border-teal-500/60'
                  : 'bg-[#0F172A] text-slate-300 border-[#1E293B] hover:border-teal-500/50'
              }`}
            >
              {gibsSyncActive ? 'NASA GIBS Date Synced' : 'Sync NASA GIBS Imagery'}
            </button>
          )}
        </div>

        {/* Transport & Tabular Timestamp */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onChangeCursorMs(Math.max(windowStartMs, cursorMs - stepMs))}
            aria-label="Step timeline backward"
            title="Step backward"
            className="p-1 rounded bg-[#0F172A] hover:bg-slate-800 border border-[#1E293B] text-slate-200"
          >
            <SkipBack className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause geotemporal playback' : 'Play geotemporal playback'}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-500 text-white text-[10.5px] font-semibold whitespace-nowrap shrink-0"
          >
            {isPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
            <span>{isPlaying ? 'Pause' : 'Play'}</span>
          </button>
          <button
            type="button"
            onClick={() => onChangeCursorMs(Math.min(windowEndMs, cursorMs + stepMs))}
            aria-label="Step timeline forward"
            title="Step forward"
            className="p-1 rounded bg-[#0F172A] hover:bg-slate-800 border border-[#1E293B] text-slate-200"
          >
            <SkipForward className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onCycleSpeed}
            aria-label="Cycle playback speed"
            className="px-2 py-0.5 rounded bg-[#0F172A] hover:bg-slate-800 border border-[#1E293B] font-mono text-[10px] text-amber-300 tabular-nums whitespace-nowrap shrink-0"
          >
            {playbackSpeed}×
          </button>
          <button
            type="button"
            onClick={onResetToPresent}
            aria-label="Reset timeline to present"
            title="Jump to latest timestamp"
            className="p-1 rounded bg-[#0F172A] hover:bg-slate-800 border border-[#1E293B] text-slate-300 hover:text-white"
          >
            <RotateCcw className="h-3 w-3" />
          </button>
          <span
            data-testid="geotemporal-readout"
            className="px-2 py-0.5 rounded bg-[#0F172A] border border-[#1E293B] font-mono text-[10.5px] text-amber-200 tabular-nums whitespace-nowrap"
          >
            {formatReadout(cursorMs, mode)}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close geotemporal scrubber"
            className="p-1 rounded text-slate-400 hover:text-white hover:bg-slate-800"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Row 2: Range Scrubber with Anomaly Tick Markers */}
      <div className="relative pt-1 pb-0.5">
        <div className="relative h-2 pointer-events-none mb-0.5">
          {anomalies.slice(0, 14).map((anom) => {
            const pct = Math.max(
              1,
              Math.min(99, ((anom.peakMs - windowStartMs) / span) * 100)
            );
            const active = selectedAnomalyId === anom.id;
            return (
              <button
                key={`tick-${anom.id}`}
                type="button"
                onClick={() => onSelectAnomaly(anom)}
                title={`${anom.title} — ${anom.summary}`}
                aria-label={`Jump to anomaly: ${anom.title}`}
                style={{ left: `${pct}%` }}
                className={`pointer-events-auto absolute top-0 -translate-x-1/2 h-2.5 w-2.5 rounded-full border transition-transform ${
                  active
                    ? 'bg-red-500 border-white scale-125'
                    : anom.severity === 'High'
                      ? 'bg-amber-500 border-[#0B1220] hover:scale-125'
                      : 'bg-sky-400 border-[#0B1220] hover:scale-125'
                }`}
              />
            );
          })}
        </div>
        <input
          type="range"
          min={0}
          max={1000}
          step={1}
          value={progress}
          onChange={(e) => {
            const frac = Number(e.target.value) / 1000;
            onChangeCursorMs(Math.round(windowStartMs + span * frac));
          }}
          aria-label="Geotemporal timeline scrubber"
          data-testid="geotemporal-range"
          className="w-full accent-amber-500 h-1.5 cursor-pointer"
        />
        <div className="flex items-center justify-between text-[9.5px] font-mono text-slate-400 tabular-nums mt-0.5">
          <span>{formatReadout(windowStartMs, mode)}</span>
          <span>
            {anomalies.length} detected{' '}
            {mode === 'track_72h' ? 'loiter / AIS anomalies' : 'construction / land-use shifts'}
          </span>
          <span>{formatReadout(windowEndMs, mode)}</span>
        </div>
      </div>

      {/* Row 3: Detected Anomalies Strip */}
      <div className="flex items-stretch gap-2 overflow-x-auto desk-scroll pb-0.5">
        {anomalies.length === 0 ? (
          <div className="text-[10.5px] text-slate-400 py-1">
            No anomalies detected in the current track window.
          </div>
        ) : (
          anomalies.slice(0, 6).map((anom) => {
            const selected = selectedAnomalyId === anom.id;
            return (
              <div
                key={anom.id}
                className={`min-w-[260px] max-w-[295px] shrink-0 rounded-lg border px-2.5 py-1.5 flex flex-col justify-between gap-1 transition-colors ${
                  selected
                    ? 'bg-amber-950/50 border-amber-400'
                    : 'bg-[#0F172A] border-[#1E293B] hover:border-slate-600'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onSelectAnomaly(anom)}
                    className="text-left min-w-0 flex-1"
                  >
                    <p className="text-[10.5px] font-semibold text-white truncate flex items-center gap-1">
                      <AlertTriangle
                        className={`h-3 w-3 shrink-0 ${
                          anom.severity === 'High' ? 'text-red-400' : 'text-amber-400'
                        }`}
                      />
                      <span className="truncate">{anom.title}</span>
                    </p>
                    <p className="text-[9.5px] text-slate-400 font-mono tabular-nums truncate mt-0.5">
                      {anom.kind === 'vessel_loitering'
                        ? `${anom.dwellHours}h · ${anom.dispersionKm} km rad · ${anom.avgSpeedKnots} kt`
                        : `${anom.subject} · ${anom.progressPct ?? 0}% delta`}
                    </p>
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => onSelectAnomaly(anom)}
                      title="Inspect anomaly on map & scrub to peak"
                      aria-label={`Inspect ${anom.title}`}
                      className="p-1 rounded bg-slate-800 hover:bg-amber-600 text-amber-300 hover:text-white"
                    >
                      <Crosshair className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onPinAnomaly(anom)}
                      title="Create Event Pin & Ontology node from anomaly"
                      aria-label={`Log ${anom.title} as pin`}
                      className="p-1 rounded bg-slate-800 hover:bg-teal-600 text-teal-300 hover:text-white"
                    >
                      <Sparkles className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
