import {
  Camera,
  Cloud,
  Copy,
  Download,
  Pause,
  Play,
  PlaneTakeoff,
  Plus,
  Rocket,
  Share2,
  Sparkles,
  Trash2,
  Wind,
  X,
} from 'lucide-react';
import {
  computeGsdLabel,
  computeOnaLabel,
  latLonToMgrs,
  type GodEyeHudStyle,
  type GodEyeHudVariant,
  type SceneShot,
  type SectorFusionCounts,
} from '../godsEye/geoTelemetry';
import type {
  CameraWeatherSnapshot,
  GlobalAirport,
  RocketLaunch,
} from '../godsEye/infraData';
import { formatLatLonHud } from '../godsEye/liveFeeds';

interface HudThemePalette {
  accent: string;
  secondary: string;
  text: string;
  border: string;
  bezel?: string;
}

const HUD_THEME_PALETTES: Record<GodEyeHudStyle, HudThemePalette> = {
  'dual-reg': {
    accent: 'text-slate-200/90',
    secondary: 'text-amber-300/85',
    text: 'text-slate-100/90',
    border: 'border-amber-300/55',
  },
  vault: {
    accent: 'text-emerald-300',
    secondary: 'text-amber-300',
    text: 'text-cyan-100',
    border: 'border-emerald-300/70',
  },
  'dual-bezel': {
    accent: 'text-amber-300',
    secondary: 'text-amber-200/80',
    text: 'text-amber-50',
    border: 'border-amber-400/70',
    bezel: 'ring-1 ring-inset ring-amber-400/25 shadow-[inset_0_0_24px_rgba(255,179,0,0.08)]',
  },
  classic: {
    accent: 'text-cyan-300',
    secondary: 'text-cyan-200/80',
    text: 'text-cyan-50',
    border: 'border-cyan-300/65',
  },
};

interface IntelHudOverlayProps {
  hudStyle: GodEyeHudStyle;
  hudVariant: GodEyeHudVariant;
  sensorLabel: string;
  lat: number;
  lon: number;
  altKm: number;
  pitchDeg: number;
  headingDeg: number;
  clockUtc: string;
  totalLiveCount: number;
  placeLabel: string;
  lockedCallsign: string | null;
  hiddenForPilot: boolean;
}

/**
 * Faithful React port of bilawalsidhu/gods-eye-view's IntelHudView.vue
 * supporting all four authentic Keyhole HUD styles (dual-reg, vault,
 * dual-bezel, classic) and three density variants (tactical, minimal, clean).
 */
export function IntelHudOverlay({
  hudStyle,
  hudVariant,
  sensorLabel,
  lat,
  lon,
  altKm,
  pitchDeg,
  headingDeg,
  clockUtc,
  totalLiveCount,
  placeLabel,
  lockedCallsign,
  hiddenForPilot,
}: IntelHudOverlayProps) {
  if (hudVariant === 'clean' || hiddenForPilot) return null;

  const pal = HUD_THEME_PALETTES[hudStyle];
  const mgrs = latLonToMgrs(lat, lon, 4);
  const gsd = computeGsdLabel(altKm * 1000);
  const ona = computeOnaLabel(pitchDeg);
  const isTactical = hudVariant === 'tactical';

  return (
    <div
      className={`pointer-events-none absolute inset-0 z-10 font-mono tabular-nums ${pal.bezel || ''}`}
      data-hud-style={hudStyle}
      data-hud-variant={hudVariant}
      aria-hidden="true"
    >
      {/* Top-Left Corner L-Mark + Classification */}
      <div className="absolute left-3.5 sm:left-4 top-12 sm:top-14 flex flex-col gap-0.5 max-w-[200px] sm:max-w-[250px]">
        <span className={`absolute -left-2 -top-1.5 h-3.5 w-3.5 border-l-2 border-t-2 ${pal.border}`} />
        <div className="text-[9px] sm:text-[9.5px] tracking-[0.14em] uppercase flex items-center gap-1">
          <span className={`font-bold ${pal.accent}`}>KEYHOLE</span>
          <span className="opacity-45">//</span>
          <span className={pal.secondary}>{hudStyle.toUpperCase()}</span>
        </div>
        <div className={`text-[10px] sm:text-[10.5px] font-semibold truncate ${pal.text}`}>
          {lockedCallsign ? `TGT ${lockedCallsign}` : placeLabel}
        </div>
        {isTactical && (
          <div className="text-[8.5px] sm:text-[9px] text-slate-300/75 tracking-wider">
            {totalLiveCount.toLocaleString()} LIVE · {sensorLabel}
          </div>
        )}
      </div>

      {/* Top-Right Corner L-Mark + Live Status Tally */}
      <div className="absolute right-3.5 sm:right-4 top-12 sm:top-14 flex flex-col items-end gap-0.5">
        <span className={`absolute -right-2 -top-1.5 h-3.5 w-3.5 border-r-2 border-t-2 ${pal.border}`} />
        <div className="flex items-center gap-1.5 text-[9px] sm:text-[9.5px] tracking-[0.14em] uppercase">
          <span className="h-1.5 w-1.5 rounded-full bg-rose-500 animate-pulse" />
          <span className="text-rose-300 font-semibold">LIVE</span>
          <span className={`ml-0.5 ${pal.text}`}>{clockUtc}</span>
        </div>
        {isTactical && (
          <div className={`text-[8.5px] sm:text-[9px] tracking-wider ${pal.secondary}`}>
            ORB-PASS · HDG {String(headingDeg).padStart(3, '0')}°
          </div>
        )}
      </div>

      {/* Dual-Bezel top-center azimuth tick strip */}
      {hudStyle === 'dual-bezel' && isTactical && (
        <div className="absolute left-1/2 top-14 -translate-x-1/2 hidden lg:flex items-end gap-2 opacity-60">
          {[-20, -10, 0, 10, 20].map((d) => (
            <div key={d} className="flex flex-col items-center">
              <span className="text-[7.5px] text-amber-200/80">
                {String(((headingDeg + d) % 360 + 360) % 360).padStart(3, '0')}
              </span>
              <span className={`w-px ${d === 0 ? 'h-2.5 bg-amber-300' : 'h-1.5 bg-amber-400/50'}`} />
            </div>
          ))}
        </div>
      )}

      {/* Bottom-Left Corner L-Mark + MGRS & Lat/Lon */}
      <div className="absolute left-4 bottom-[5.8rem] hidden md:flex flex-col gap-0.5">
        <span className={`absolute -left-2 -bottom-1.5 h-3.5 w-3.5 border-l-2 border-b-2 ${pal.border}`} />
        <div className={`text-[9.5px] font-semibold tracking-wider ${pal.accent}`}>
          MGRS {mgrs}
        </div>
        <div className="text-[8.5px] text-slate-300/80">
          {formatLatLonHud(lat, lon)}
        </div>
      </div>

      {/* Bottom-Right Corner L-Mark + GSD / Altitude */}
      <div className="absolute right-4 bottom-[5.8rem] hidden md:flex flex-col items-end gap-0.5">
        <span className={`absolute -right-2 -bottom-1.5 h-3.5 w-3.5 border-r-2 border-b-2 ${pal.border}`} />
        <div className={`text-[9.5px] font-semibold tracking-wider ${pal.secondary}`}>
          GSD {gsd}
        </div>
        <div className="text-[8.5px] text-slate-300/80">
          ALT {altKm.toLocaleString()} KM · ONA {ona}
        </div>
      </div>

      {/* Left-Edge vertical sensor callouts (tactical mode only) */}
      {isTactical && (
        <div className="absolute left-3.5 top-1/2 -translate-y-1/2 hidden xl:flex flex-col gap-1 text-[8.5px] tracking-widest opacity-60">
          <span className={pal.accent}>COLL · EO/IR</span>
          <span className={pal.secondary}>ONA · {ona}</span>
        </div>
      )}
    </div>
  );
}

interface SceneDirectorDrawerProps {
  shots: SceneShot[];
  playing: boolean;
  activeShotId: string | null;
  onCaptureShot: () => void;
  onJumpShot: (shot: SceneShot) => void;
  onDeleteShot: (id: string) => void;
  onTogglePlay: () => void;
  onCopyShareLink: () => void;
  onExportJson: () => void;
  onClose: () => void;
}

export function SceneDirectorDrawer({
  shots,
  playing,
  activeShotId,
  onCaptureShot,
  onJumpShot,
  onDeleteShot,
  onTogglePlay,
  onCopyShareLink,
  onExportJson,
  onClose,
}: SceneDirectorDrawerProps) {
  return (
    <aside className="absolute left-2.5 sm:left-3 top-12 sm:top-14 z-30 w-[min(16rem,calc(100%-1.25rem))] max-h-[calc(100%-9.25rem)] flex flex-col rounded-lg bg-[#0a0a0f]/94 border border-cyan-500/40 backdrop-blur-md overflow-hidden shadow-2xl">
      <div className="flex items-center justify-between px-3 py-2 border-b border-slate-800">
        <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-widest text-cyan-300 font-semibold">
          <Camera className="h-3.5 w-3.5" />
          Scene Director ({shots.length})
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-slate-400 hover:text-white"
          aria-label="Close scene director"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="p-2 flex items-center gap-1.5 border-b border-slate-800">
        <button
          type="button"
          onClick={onTogglePlay}
          disabled={shots.length < 2}
          className={`flex-1 inline-flex items-center justify-center gap-1 py-1 rounded text-[10px] font-mono uppercase tracking-wider border transition-colors disabled:opacity-40 ${
            playing
              ? 'bg-amber-500/20 border-amber-400 text-amber-100'
              : 'bg-cyan-500/20 border-cyan-400/60 text-cyan-100 hover:bg-cyan-500/30'
          }`}
        >
          {playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
          {playing ? 'Stop Tour' : 'Play Tour'}
        </button>
        <button
          type="button"
          onClick={onCaptureShot}
          className="inline-flex items-center gap-1 px-2 py-1 rounded text-[10px] font-mono bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-100"
          title="Capture current view as a shot"
        >
          <Plus className="h-3 w-3" />
          Shot
        </button>
      </div>

      <div className="overflow-y-auto p-1.5 space-y-1 flex-1">
        {shots.map((shot, idx) => {
          const isActive = activeShotId === shot.id;
          return (
            <div
              key={shot.id}
              className={`flex items-center justify-between gap-1.5 px-2 py-1.5 rounded border transition-colors ${
                isActive
                  ? 'bg-cyan-500/20 border-cyan-400/60'
                  : 'bg-slate-900/60 border-slate-800 hover:border-slate-600'
              }`}
            >
              <button
                type="button"
                onClick={() => onJumpShot(shot)}
                className="min-w-0 flex-1 text-left"
              >
                <p className="text-[10.5px] font-medium text-white truncate">
                  {idx + 1}. {shot.label}
                </p>
                <p className="font-mono text-[9px] text-slate-400 uppercase">
                  {shot.sensorStyle} · {shot.hudStyle}
                </p>
              </button>
              <button
                type="button"
                onClick={() => onDeleteShot(shot.id)}
                className="p-1 text-slate-500 hover:text-rose-300"
                aria-label={`Delete ${shot.label}`}
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </div>
          );
        })}
      </div>

      <div className="p-2 border-t border-slate-800 flex items-center gap-1.5">
        <button
          type="button"
          onClick={onCopyShareLink}
          className="flex-1 inline-flex items-center justify-center gap-1 py-1 rounded text-[9.5px] font-mono bg-slate-900 hover:bg-slate-800 border border-slate-700 text-cyan-200"
        >
          <Share2 className="h-3 w-3" />
          Share URL
        </button>
        <button
          type="button"
          onClick={onExportJson}
          className="inline-flex items-center gap-1 px-2 py-1 rounded text-[9.5px] font-mono bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200"
          title="Export scene tour JSON"
        >
          <Download className="h-3 w-3" />
          JSON
        </button>
      </div>
    </aside>
  );
}

interface ContextInspectDrawerProps {
  lat: number;
  lon: number;
  weather: CameraWeatherSnapshot | null;
  loadingWeather: boolean;
  nearestAirport: { airport: GlobalAirport; distKm: number } | null;
  launches: RocketLaunch[];
  infraCounts: { cables: number; dams: number; datacenters: number; airports: number };
  sectorFusion: SectorFusionCounts;
  onBriefSector: () => void;
  onFlyTo: (lat: number, lon: number, dist?: number) => void;
  onRefreshWeather: () => void;
  onCopyMgrs: (mgrs: string) => void;
  onClose: () => void;
}

export function ContextInspectDrawer({
  lat,
  lon,
  weather,
  loadingWeather,
  nearestAirport,
  launches,
  infraCounts,
  sectorFusion,
  onBriefSector,
  onFlyTo,
  onRefreshWeather,
  onCopyMgrs,
  onClose,
}: ContextInspectDrawerProps) {
  const mgrs = latLonToMgrs(lat, lon, 4);

  return (
    <aside className="absolute right-2.5 sm:right-3 top-12 sm:top-14 z-30 w-[min(17.5rem,calc(100%-1.25rem))] max-h-[calc(100%-9.25rem)] flex flex-col rounded-lg bg-[#0a0a0f]/94 border border-cyan-500/40 backdrop-blur-md overflow-hidden shadow-2xl">
      <div className="flex items-center justify-between px-3 py-2 border-b border-slate-800">
        <span className="font-mono text-[10px] uppercase tracking-widest text-cyan-300 font-semibold">
          Context Inspect
        </span>
        <button
          type="button"
          onClick={onClose}
          className="text-slate-400 hover:text-white"
          aria-label="Close context inspect"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="overflow-y-auto p-3 space-y-3 text-[10.5px]">
        {/* Position + MGRS copy */}
        <div className="rounded bg-slate-900/70 border border-slate-800 p-2 space-y-1">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[9px] uppercase text-slate-400">Camera Nadir</span>
            <button
              type="button"
              onClick={() => onCopyMgrs(mgrs)}
              className="inline-flex items-center gap-1 font-mono text-[9px] text-cyan-300 hover:text-cyan-100"
            >
              <Copy className="h-2.5 w-2.5" /> Copy MGRS
            </button>
          </div>
          <p className="font-mono text-white font-semibold">{mgrs}</p>
          <p className="font-mono text-[9.5px] text-slate-400">{formatLatLonHud(lat, lon)}</p>
        </div>

        {/* Live Open-Meteo Weather & Air Quality */}
        <div className="rounded bg-slate-900/70 border border-slate-800 p-2 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1 font-mono text-[9px] uppercase text-cyan-300">
              <Cloud className="h-3 w-3" /> Weather &amp; Air (Open-Meteo)
            </span>
            <button
              type="button"
              onClick={onRefreshWeather}
              className="font-mono text-[9px] text-slate-300 hover:text-white underline"
            >
              {loadingWeather ? '...' : 'Sample'}
            </button>
          </div>
          {weather?.weather ? (
            <div className="grid grid-cols-2 gap-1 font-mono text-[9.5px] text-slate-200">
              <div>TEMP: {weather.weather.temperatureC.toFixed(1)}°C</div>
              <div>RH: {weather.weather.humidityPct}%</div>
              <div className="inline-flex items-center gap-1">
                <Wind className="h-2.5 w-2.5 text-cyan-300" />
                {weather.weather.windKmh.toFixed(1)} km/h
              </div>
              <div>CLD: {weather.weather.cloudCoverPct}%</div>
              <div>PRS: {Math.round(weather.weather.pressureHpa)} hPa</div>
              {weather.airQuality && (
                <div className={weather.airQuality.usAqi > 100 ? 'text-amber-300' : 'text-emerald-300'}>
                  AQI: {Math.round(weather.airQuality.usAqi)}
                </div>
              )}
            </div>
          ) : (
            <p className="font-mono text-[9.5px] text-slate-400">
              {loadingWeather ? 'Sampling live atmosphere...' : 'Click Sample for live weather & AQI.'}
            </p>
          )}
        </div>

        {/* Nearest OurAirports hub */}
        {nearestAirport && (
          <button
            type="button"
            onClick={() => onFlyTo(nearestAirport.airport.lat, nearestAirport.airport.lon, 1.38)}
            className="w-full text-left rounded bg-slate-900/70 hover:bg-cyan-950/50 border border-slate-800 hover:border-cyan-500/40 p-2 space-y-0.5 transition-colors"
          >
            <div className="flex items-center justify-between font-mono text-[9px] uppercase text-cyan-300">
              <span className="inline-flex items-center gap-1">
                <PlaneTakeoff className="h-3 w-3" /> Nearest Airport
              </span>
              <span>{Math.round(nearestAirport.distKm)} km</span>
            </div>
            <p className="font-semibold text-white truncate">
              {nearestAirport.airport.iata} — {nearestAirport.airport.name}
            </p>
            <p className="font-mono text-[9px] text-slate-400">
              {nearestAirport.airport.city}, {nearestAirport.airport.cc} · {nearestAirport.airport.runways} RWY
            </p>
          </button>
        )}

        {/* Live Sector Intelligence Fusion (Video-inspired spatial fusion query) */}
        <div className="rounded bg-slate-900/70 border border-cyan-500/30 p-2 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="font-mono text-[9px] uppercase text-cyan-300 font-semibold">
              Sector Fusion · {sectorFusion.radiusKm.toLocaleString()} km
            </span>
            <button
              type="button"
              onClick={onBriefSector}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/50 font-mono text-[8.5px] uppercase text-cyan-100"
            >
              <Sparkles className="h-2.5 w-2.5" />
              AI Brief
            </button>
          </div>
          <div className="grid grid-cols-4 gap-1 font-mono text-[9px] text-center">
            <div className="rounded bg-slate-950/70 border border-orange-500/30 py-1">
              <div className="text-orange-300 font-bold">{sectorFusion.military}</div>
              <div className="text-[7.5px] text-slate-400">MIL</div>
            </div>
            <div className="rounded bg-slate-950/70 border border-sky-500/30 py-1">
              <div className="text-sky-300 font-bold">{sectorFusion.flights}</div>
              <div className="text-[7.5px] text-slate-400">AIR</div>
            </div>
            <div className="rounded bg-slate-950/70 border border-cyan-500/30 py-1">
              <div className="text-cyan-300 font-bold">{sectorFusion.vessels}</div>
              <div className="text-[7.5px] text-slate-400">AIS</div>
            </div>
            <div className="rounded bg-slate-950/70 border border-violet-500/30 py-1">
              <div className="text-violet-300 font-bold">{sectorFusion.satellites}</div>
              <div className="text-[7.5px] text-slate-400">SAT</div>
            </div>
            <div className="rounded bg-slate-950/70 border border-rose-500/30 py-1">
              <div className="text-rose-300 font-bold">{sectorFusion.quakes}</div>
              <div className="text-[7.5px] text-slate-400">EQ</div>
            </div>
            <div className="rounded bg-slate-950/70 border border-amber-500/30 py-1">
              <div className="text-amber-300 font-bold">{sectorFusion.fires}</div>
              <div className="text-[7.5px] text-slate-400">FIRE</div>
            </div>
            <div className="rounded bg-slate-950/70 border border-amber-300/30 py-1">
              <div className="text-amber-200 font-bold">{sectorFusion.airports}</div>
              <div className="text-[7.5px] text-slate-400">APT</div>
            </div>
            <div className="rounded bg-slate-950/70 border border-emerald-500/30 py-1">
              <div className="text-emerald-300 font-bold">{sectorFusion.datacenters}</div>
              <div className="text-[7.5px] text-slate-400">DC</div>
            </div>
          </div>
        </div>

        {/* Extracted Global Infrastructure Counts */}
        <div className="rounded bg-slate-900/70 border border-slate-800 p-2 space-y-1">
          <p className="font-mono text-[9px] uppercase text-slate-400">Loaded Open Datasets</p>
          <div className="grid grid-cols-2 gap-1 font-mono text-[9.5px] text-slate-200">
            <span>Cables: {infraCounts.cables}</span>
            <span>Dams: {infraCounts.dams}</span>
            <span>Datacenters: {infraCounts.datacenters}</span>
            <span>Airports: {infraCounts.airports}</span>
          </div>
        </div>

        {/* Launch Library 2 Upcoming Launches */}
        <div className="space-y-1.5">
          <div className="inline-flex items-center gap-1 font-mono text-[9px] uppercase text-orange-300">
            <Rocket className="h-3 w-3" /> Upcoming Launches ({launches.length})
          </div>
          {launches.length === 0 ? (
            <p className="font-mono text-[9.5px] text-slate-400">No launch schedule loaded yet.</p>
          ) : (
            launches.slice(0, 5).map((l) => (
              <button
                key={l.id}
                type="button"
                onClick={() => onFlyTo(l.lat, l.lng, 1.48)}
                className="w-full text-left rounded bg-slate-900/60 hover:bg-orange-950/35 border border-slate-800 hover:border-orange-400/40 p-2 transition-colors"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-semibold text-white truncate">{l.rocket}</span>
                  <span className="font-mono text-[8.5px] text-amber-300 shrink-0">{l.status}</span>
                </div>
                <p className="font-mono text-[9px] text-slate-400 truncate">{l.location}</p>
                <p className="font-mono text-[8.5px] text-cyan-300/80">
                  NET {l.net ? l.net.slice(0, 16).replace('T', ' ') + 'Z' : 'TBD'}
                </p>
              </button>
            ))
          )}
        </div>
      </div>
    </aside>
  );
}
