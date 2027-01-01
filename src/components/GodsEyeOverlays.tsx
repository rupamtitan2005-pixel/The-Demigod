import {
  Pause,
  Play,
  Radio,
  SkipForward,
  Square,
  Volume2,
  X,
} from 'lucide-react';
import type { GodEyeRadioStation, GodEyeTrack } from '../godsEye/liveFeeds';
import type { GodEyeCameraMode } from '../godsEye/aiActions';

/** Extracted constant from bilawalsidhu/gods-eye-view detectionPresentation.js */
export const COCKPIT_BRACKET_OPACITY = 0.45;

interface PilotHudOverlayProps {
  mode: GodEyeCameraMode;
  track: GodEyeTrack | null;
  liveLat: number;
  liveLon: number;
  headingDeg: number;
  speedKnots: number;
  altitudeMeters: number;
  onChangeMode: (mode: GodEyeCameraMode) => void;
}

/**
 * Authentic first-person Pilot / Cockpit HUD overlay with compass heading tape,
 * artificial horizon & pitch ladder, airspeed (KT/Mach) and altitude (FT/M) tapes.
 */
export function PilotHudOverlay({
  mode,
  track,
  liveLat,
  liveLon,
  headingDeg,
  speedKnots,
  altitudeMeters,
  onChangeMode,
}: PilotHudOverlayProps) {
  if (mode === 'free') return null;

  const isPilot = mode === 'pilot';
  const normalizedHdg = ((Math.round(headingDeg) % 360) + 360) % 360;
  const altFeet = Math.round(altitudeMeters * 3.28084);
  const mach = (speedKnots / 661.47).toFixed(2);
  const pitchOffset = isPilot ? -6 : mode === 'chase' ? -18 : -90;

  // Build 9 heading tick marks around current heading
  const ticks: Array<{ offset: number; deg: number; label: string }> = [];
  for (let d = -40; d <= 40; d += 10) {
    const deg = ((normalizedHdg + d) % 360 + 360) % 360;
    const label =
      deg === 0
        ? 'N'
        : deg === 90
        ? 'E'
        : deg === 180
        ? 'S'
        : deg === 270
        ? 'W'
        : String(deg).padStart(3, '0');
    ticks.push({ offset: d, deg, label });
  }

  return (
    <div
      className="pointer-events-none absolute inset-0 z-15 flex flex-col justify-between px-4 py-14 font-mono text-emerald-300/90"
      aria-label="Cockpit flight HUD"
    >
      {/* Top Heading Compass Tape */}
      <div className="mx-auto flex flex-col items-center gap-1">
        <div className="flex items-center gap-2 rounded bg-[#030a0f]/75 px-3 py-1 border border-emerald-400/40 backdrop-blur-sm">
          <span className="text-[9.5px] uppercase tracking-[0.2em] text-emerald-400">
            {mode.toUpperCase()} LOCK
          </span>
          {track && (
            <span className="text-[10.5px] font-bold text-white border-l border-emerald-500/40 pl-2">
              {track.callsign}
            </span>
          )}
          <span className="text-[10px] text-cyan-200 border-l border-emerald-500/40 pl-2 tabular-nums">
            HDG {String(normalizedHdg).padStart(3, '0')}°
          </span>
        </div>

        <div className="relative h-6 w-80 max-w-[70vw] overflow-hidden border-b border-emerald-400/45 bg-[#02080d]/45">
          <div className="absolute left-1/2 bottom-0 h-2.5 w-0.5 -translate-x-1/2 bg-amber-300" />
          {ticks.map((t) => (
            <div
              key={t.offset}
              className="absolute bottom-0 flex flex-col items-center"
              style={{ left: `${50 + t.offset * 1.15}%`, transform: 'translateX(-50%)' }}
            >
              <span className="text-[8.5px] leading-none text-emerald-200/90 tabular-nums">
                {t.label}
              </span>
              <span className="mt-0.5 h-1.5 w-px bg-emerald-400/75" />
            </div>
          ))}
        </div>
      </div>

      {/* Center Artificial Horizon, Pitch Ladder & Speed/Alt Tapes */}
      <div className="flex items-center justify-between px-4 sm:px-10">
        {/* Left Airspeed Tape */}
        <div className="flex flex-col items-end rounded bg-[#02080d]/60 border border-emerald-400/40 px-2.5 py-2 backdrop-blur-sm">
          <span className="text-[8.5px] uppercase tracking-widest text-emerald-400/80">IAS / KT</span>
          <span className="text-lg font-bold text-emerald-100 tabular-nums leading-tight">
            {Math.round(speedKnots)}
          </span>
          <span className="text-[9.5px] text-cyan-200/90 tabular-nums">M {mach}</span>
          <div className="mt-1.5 h-16 w-10 flex flex-col justify-between items-end border-r border-emerald-400/45 pr-1 text-[8px] text-emerald-300/60 tabular-nums">
            <span>{Math.round(speedKnots + 40)}</span>
            <span>{Math.round(speedKnots + 20)}</span>
            <span className="text-emerald-200 font-bold">{Math.round(speedKnots)}</span>
            <span>{Math.max(0, Math.round(speedKnots - 20))}</span>
            <span>{Math.max(0, Math.round(speedKnots - 40))}</span>
          </div>
        </div>

        {/* Center Horizon & Pitch Ladder */}
        {isPilot && (
          <div className="relative flex items-center justify-center w-56 h-40">
            {/* Pitch rungs */}
            {[-20, -10, 10, 20].map((rung) => (
              <div
                key={rung}
                className="absolute left-1/2 -translate-x-1/2 flex items-center justify-between w-28"
                style={{ top: `${50 - rung * 1.9}%` }}
              >
                <span className="h-px w-8 bg-emerald-400/55" />
                <span className="text-[8px] text-emerald-300/75 tabular-nums">
                  {rung > 0 ? `+${rung}` : rung}
                </span>
                <span className="h-px w-8 bg-emerald-400/55" />
              </div>
            ))}
            {/* Main Artificial Horizon Line */}
            <div className="absolute left-0 right-0 top-1/2 flex items-center justify-between">
              <span className="h-px w-20 bg-emerald-300/85" />
              <span className="h-px w-20 bg-emerald-300/85" />
            </div>
            {/* Bore-sight / flight path vector */}
            <div className="relative flex items-center justify-center">
              <div className="h-3 w-3 rounded-full border border-amber-300/90" />
              <span className="absolute -left-3 h-px w-3 bg-amber-300/90" />
              <span className="absolute -right-3 h-px w-3 bg-amber-300/90" />
              <span className="absolute -top-2 w-px h-2 bg-amber-300/90" />
            </div>
          </div>
        )}

        {/* Right Altitude Tape */}
        <div className="flex flex-col items-start rounded bg-[#02080d]/60 border border-emerald-400/40 px-2.5 py-2 backdrop-blur-sm">
          <span className="text-[8.5px] uppercase tracking-widest text-emerald-400/80">ALT / FT</span>
          <span className="text-lg font-bold text-emerald-100 tabular-nums leading-tight">
            {altFeet.toLocaleString()}
          </span>
          <span className="text-[9.5px] text-cyan-200/90 tabular-nums">
            {Math.round(altitudeMeters).toLocaleString()} m
          </span>
          <div className="mt-1.5 h-16 w-14 flex flex-col justify-between items-start border-l border-emerald-400/45 pl-1 text-[8px] text-emerald-300/60 tabular-nums">
            <span>{Math.round(altFeet + 2000).toLocaleString()}</span>
            <span>{Math.round(altFeet + 1000).toLocaleString()}</span>
            <span className="text-emerald-200 font-bold">{altFeet.toLocaleString()}</span>
            <span>{Math.max(0, Math.round(altFeet - 1000)).toLocaleString()}</span>
            <span>{Math.max(0, Math.round(altFeet - 2000)).toLocaleString()}</span>
          </div>
        </div>
      </div>

      {/* Bottom Mode Strip */}
      <div className="pointer-events-auto mx-auto mb-14 flex items-center gap-1.5 rounded-md bg-[#02080d]/80 border border-emerald-400/40 px-2 py-1 backdrop-blur-sm">
        <span className="text-[9px] text-emerald-300/80 pr-1.5 border-r border-emerald-500/30 tabular-nums">
          {liveLat.toFixed(3)}°, {liveLon.toFixed(3)}° · P {pitchOffset}°
        </span>
        {(['pilot', 'chase', 'overhead', 'free'] as GodEyeCameraMode[]).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => onChangeMode(m)}
            className={`px-2 py-0.5 rounded text-[9.5px] uppercase tracking-wider border transition-colors ${
              mode === m
                ? 'bg-emerald-500/25 border-emerald-300 text-white'
                : 'border-transparent text-emerald-300/75 hover:text-white hover:bg-emerald-950/60'
            }`}
          >
            {m === 'free' ? 'Exit' : m}
          </button>
        ))}
      </div>
    </div>
  );
}

interface RadioDrawerProps {
  stations: GodEyeRadioStation[];
  loading: boolean;
  activeStation: GodEyeRadioStation | null;
  isPlaying: boolean;
  errorMsg: string | null;
  onPlay: (station: GodEyeRadioStation) => void;
  onTogglePause: () => void;
  onNext: () => void;
  onStop: () => void;
  onClose: () => void;
  onFocusStation: (station: GodEyeRadioStation) => void;
}

export function RadioDrawer({
  stations,
  loading,
  activeStation,
  isPlaying,
  errorMsg,
  onPlay,
  onTogglePause,
  onNext,
  onStop,
  onClose,
  onFocusStation,
}: RadioDrawerProps) {
  return (
    <aside className="absolute left-3 bottom-24 z-30 w-72 max-h-80 flex flex-col rounded-lg bg-[#050C17]/94 border border-cyan-500/45 backdrop-blur-md overflow-hidden shadow-2xl">
      <div className="flex items-center justify-between px-3 py-2 border-b border-slate-800">
        <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-widest text-cyan-300 font-semibold">
          <Radio className="h-3.5 w-3.5" />
          Global Public Radio
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-slate-400 hover:text-white"
          aria-label="Close radio drawer"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Now Playing controls */}
      <div className="px-3 py-2 bg-slate-900/70 border-b border-slate-800 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-white truncate">
              {activeStation ? activeStation.name : 'Select a live broadcast'}
            </p>
            <p className="font-mono text-[9.5px] text-slate-400 truncate">
              {activeStation
                ? `${activeStation.country} · ${activeStation.codec}${activeStation.bitrate ? ` ${activeStation.bitrate}k` : ''}`
                : 'Radio Browser API (HTTPS)'}
            </p>
          </div>
          {isPlaying && <Volume2 className="h-3.5 w-3.5 text-emerald-400 shrink-0 animate-pulse" />}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onTogglePause}
            disabled={!activeStation}
            className="flex-1 inline-flex items-center justify-center gap-1 py-1 rounded bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-[10px] font-mono text-cyan-100 disabled:opacity-40"
          >
            {isPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
            {isPlaying ? 'Pause' : 'Play'}
          </button>
          <button
            type="button"
            onClick={onNext}
            disabled={stations.length === 0}
            className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 border border-slate-600 text-[10px] font-mono text-slate-200 disabled:opacity-40"
            title="Next station"
          >
            <SkipForward className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={onStop}
            disabled={!activeStation}
            className="px-2.5 py-1 rounded bg-slate-800 hover:bg-rose-950 border border-slate-600 text-[10px] font-mono text-slate-200 disabled:opacity-40"
            title="Stop"
          >
            <Square className="h-3 w-3" />
          </button>
        </div>

        {errorMsg && <p className="text-[9.5px] font-mono text-amber-300">{errorMsg}</p>}
      </div>

      {/* Station list */}
      <div className="overflow-y-auto p-1.5 space-y-1">
        {loading && stations.length === 0 && (
          <p className="text-[10px] font-mono text-slate-400 p-2">Loading live HTTPS stations…</p>
        )}
        {!loading && stations.length === 0 && (
          <p className="text-[10px] font-mono text-slate-400 p-2">No live streams returned right now.</p>
        )}
        {stations.map((st) => {
          const isCurrent = activeStation?.id === st.id;
          return (
            <button
              key={st.id}
              type="button"
              onClick={() => {
                onPlay(st);
                if (st.lat !== null && st.lng !== null) onFocusStation(st);
              }}
              className={`w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded text-left border transition-colors ${
                isCurrent
                  ? 'bg-cyan-500/20 border-cyan-400/50 text-white'
                  : 'bg-slate-900/50 border-slate-800/80 text-slate-300 hover:bg-slate-800/70'
              }`}
            >
              <div className="min-w-0">
                <p className="text-[10.5px] font-medium truncate">{st.name}</p>
                <p className="font-mono text-[9px] text-slate-400 truncate">
                  {st.country} {st.countryCode ? `(${st.countryCode})` : ''}
                </p>
              </div>
              <span className="font-mono text-[9px] text-cyan-300/80 shrink-0">
                {st.codec}
              </span>
            </button>
          );
        })}
      </div>
    </aside>
  );
}
