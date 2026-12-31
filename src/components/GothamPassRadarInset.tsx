import { useState } from 'react';
import { ChevronDown, ChevronUp, Radar } from 'lucide-react';
import type { OpticMode, SensorPassWindow } from '../utils/gothamTaskingEngine';

interface GothamPassRadarInsetProps {
  activePass?: SensorPassWindow | null;
  allPasses: SensorPassWindow[];
  passProgress: number;
  swarmMode: 'all' | 'focused' | 'off' | boolean;
  opticMode: OpticMode;
  liveSatCount: number;
  positionClass?: string;
}

function polarToSvg(azDeg: number, elDeg: number, radius = 40, cx = 48, cy = 48) {
  const clampedEl = Math.max(0, Math.min(90, elDeg));
  const r = ((90 - clampedEl) / 90) * radius;
  const rad = ((azDeg - 90) * Math.PI) / 180;
  return {
    x: cx + r * Math.cos(rad),
    y: cy + r * Math.sin(rad),
  };
}

export function GothamPassRadarInset({
  activePass,
  allPasses,
  passProgress,
  swarmMode,
  opticMode,
  liveSatCount,
  positionClass = 'top-[3.55rem] right-3',
}: GothamPassRadarInsetProps) {
  const [expanded, setExpanded] = useState(false);
  const hasPass = Boolean(activePass && activePass.skyplotArc.length > 0);
  const clampedProg = Math.max(0, Math.min(1, passProgress));

  const arcPath = hasPass
    ? activePass!.skyplotArc
        .map((pt, i) => {
          const p = polarToSvg(pt.azDeg, Math.max(0, pt.elDeg));
          return `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`;
        })
        .join(' ')
    : '';

  const markerIdx = hasPass
    ? Math.min(
        activePass!.skyplotArc.length - 1,
        Math.round(clampedProg * (activePass!.skyplotArc.length - 1))
      )
    : 0;
  const markerPt = hasPass
    ? polarToSvg(
        activePass!.skyplotArc[markerIdx].azDeg,
        Math.max(0, activePass!.skyplotArc[markerIdx].elDeg)
      )
    : null;

  return (
    <div
      aria-label="Live Satellite Look-Angle Skyplot"
      className={`pointer-events-auto gotham-corner-frame absolute ${positionClass} z-20 w-[170px] rounded-[2px] bg-[#060C18]/94 border border-white/15 shadow-xl text-slate-100`}
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="w-full flex items-center justify-between gap-1 px-2 py-1.5 border-b border-white/10 hover:bg-slate-800/60 text-[9.5px] font-mono text-cyan-300"
      >
        <span className="inline-flex items-center gap-1 uppercase tracking-wider">
          <Radar className="h-3 w-3 shrink-0" />
          <span>Skyplot {activePass ? `(${activePass.platformName})` : ''}</span>
        </span>
        {expanded ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
      </button>

      {expanded && (
        <div className="p-2 space-y-1">
          <div className="flex items-center gap-2">
            <svg viewBox="0 0 96 96" className="h-[68px] w-[68px] shrink-0" aria-hidden="true">
              <circle cx="48" cy="48" r="40" fill="#040812" stroke="rgba(148,163,184,0.28)" strokeWidth="1" />
              <circle cx="48" cy="48" r="26.7" fill="none" stroke="rgba(148,163,184,0.18)" strokeDasharray="2 2" strokeWidth="0.8" />
              <circle cx="48" cy="48" r="13.3" fill="none" stroke="rgba(148,163,184,0.18)" strokeDasharray="2 2" strokeWidth="0.8" />
              <line x1="8" y1="48" x2="88" y2="48" stroke="rgba(148,163,184,0.2)" strokeWidth="0.7" />
              <line x1="48" y1="8" x2="48" y2="88" stroke="rgba(148,163,184,0.2)" strokeWidth="0.7" />
              <text x="48" y="6.5" textAnchor="middle" fill="#94A3B8" fontSize="6.5" fontFamily="monospace">N</text>
              <text x="91" y="50" textAnchor="middle" fill="#64748B" fontSize="6" fontFamily="monospace">E</text>
              <text x="48" y="94.5" textAnchor="middle" fill="#64748B" fontSize="6" fontFamily="monospace">S</text>
              <text x="4.5" y="50" textAnchor="middle" fill="#64748B" fontSize="6" fontFamily="monospace">W</text>

              {arcPath && (
                <path
                  d={arcPath}
                  fill="none"
                  stroke={activePass?.color || '#38BDF8'}
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
              )}
              {markerPt && (
                <>
                  <circle cx={markerPt.x} cy={markerPt.y} r="4.5" fill={activePass?.color || '#38BDF8'} opacity="0.28" />
                  <circle cx={markerPt.x} cy={markerPt.y} r="2.2" fill="#FDE047" />
                </>
              )}
            </svg>

            <div className="min-w-0 flex-1 space-y-0.5 text-[8.5px] font-mono">
              {activePass ? (
                <>
                  <div className="truncate font-semibold text-slate-100" title={activePass.platformName}>
                    {activePass.platformName}
                  </div>
                  <div className="text-cyan-300">
                    AZ {Math.round(activePass.currentAzDeg)}° · EL {Math.round(activePass.currentElDeg)}°
                  </div>
                  <div className="text-slate-400">
                    {activePass.slantRangeKm} km
                  </div>
                  <div className="text-amber-300">
                    Max EL {Math.round(activePass.maxElevationDeg)}°
                  </div>
                </>
              ) : (
                <>
                  <div className="text-slate-200 font-semibold">
                    {liveSatCount} Sats
                  </div>
                  <div className="text-slate-400">
                    {allPasses.length} Pass{allPasses.length === 1 ? '' : 'es'}
                  </div>
                  <div className="text-slate-500 leading-tight">
                    Task target for skyplot
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
