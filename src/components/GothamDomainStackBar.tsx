import { useState } from 'react';
import { ChevronDown, ChevronUp, CircleDot, Eye, Layers } from 'lucide-react';
import {
  DOMAIN_STACK_TIERS,
  OPTIC_MODES,
  type OperationalDomain,
  type OpticMode,
} from '../utils/gothamTaskingEngine';
import { GothamSilhouetteHud } from './GothamSilhouetteHud';

interface GothamDomainStackBarProps {
  open: boolean;
  onToggleOpen: () => void;
  activeDomain: OperationalDomain;
  onSelectDomain: (domain: OperationalDomain) => void;
  opticMode: OpticMode;
  onSelectOpticMode: (mode: OpticMode) => void;
  showRangeRings: boolean;
  onToggleRangeRings: () => void;
  domainCounts: Record<'space' | 'air' | 'maritime' | 'land_edge', number>;
  bottomOffsetClass?: string;
}

export function GothamDomainStackBar({
  open,
  onToggleOpen,
  activeDomain,
  onSelectDomain,
  opticMode,
  onSelectOpticMode,
  showRangeRings,
  onToggleRangeRings,
  domainCounts,
  bottomOffsetClass = 'bottom-12',
}: GothamDomainStackBarProps) {
  const [hoveredPlane, setHoveredPlane] = useState<string | null>(null);
  const totalCount =
    domainCounts.space + domainCounts.air + domainCounts.maritime + domainCounts.land_edge;

  return (
    <div
      data-testid="gotham-domain-stack"
      className={`pointer-events-auto absolute left-3 ${bottomOffsetClass} z-[48] flex flex-col items-start gap-1.5`}
    >
      {open && (
        <div className="relative gotham-drawer-enter gotham-corner-frame w-[258px] max-h-[calc(100vh-185px)] overflow-y-auto rail-scroll rounded-[2px] bg-[#060A12]/96 border border-white/15 shadow-2xl p-2 text-slate-100 space-y-2">
          {/* Header */}
          <div className="flex items-center justify-between gap-2 pb-1 border-b border-white/10">
            <div className="flex items-center gap-1.5 min-w-0">
              <Layers className="h-3.5 w-3.5 text-cyan-300 shrink-0" />
              <span className="text-[11px] font-semibold tracking-tight text-slate-100 truncate">
                Multi-Domain Stack
              </span>
            </div>
            <span className="text-[10px] font-mono tabular-nums text-slate-400 shrink-0">
              {totalCount.toLocaleString()}
            </span>
          </div>

          {/* Animated 3D Isometric 4-Plane Wireframe Stack (Video 2, 00:04) */}
          <div
            className="gotham-iso-stage relative h-[64px] w-full flex items-center justify-center overflow-hidden bg-[#040810] border border-white/10"
            onMouseLeave={() => setHoveredPlane(null)}
          >
            {[...DOMAIN_STACK_TIERS].reverse().map((tier, revIdx) => {
              const isSelected = activeDomain === tier.id;
              const isHovered = hoveredPlane === tier.id;
              const baseOffsetY = (revIdx - 1.5) * -10;
              const activeLift = isSelected || isHovered ? -3 : 0;
              const strokeOpacity = isSelected ? 0.95 : isHovered ? 0.8 : activeDomain === 'all' ? 0.55 : 0.25;

              return (
                <button
                  key={`plane-${tier.id}`}
                  type="button"
                  onMouseEnter={() => setHoveredPlane(tier.id)}
                  onClick={() => onSelectDomain(isSelected ? 'all' : tier.id)}
                  aria-label={`Select ${tier.label} plane`}
                  className="gotham-iso-plane absolute w-[112px] h-[46px] border focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-cyan-300"
                  style={{
                    color: isSelected || isHovered ? tier.color : `rgba(226, 232, 240, ${strokeOpacity * 0.45})`,
                    borderColor:
                      isSelected || isHovered
                        ? tier.color
                        : `rgba(226, 232, 240, ${strokeOpacity})`,
                    backgroundColor: isSelected
                      ? 'rgba(14, 165, 233, 0.18)'
                      : isHovered
                      ? 'rgba(255, 255, 255, 0.08)'
                      : 'rgba(6, 12, 24, 0.28)',
                    transform: `translate3d(0, ${(baseOffsetY + activeLift).toFixed(1)}px, 0) rotateX(64deg) rotateZ(-34deg)`,
                    zIndex: revIdx + 1,
                  }}
                />
              );
            })}
            <div className="pointer-events-none absolute top-1 left-1.5 text-[8.5px] font-mono text-slate-400">
              {hoveredPlane
                ? DOMAIN_STACK_TIERS.find((t) => t.id === hoveredPlane)?.label
                : activeDomain === 'all'
                ? '4-Layer Mesh'
                : DOMAIN_STACK_TIERS.find((t) => t.id === activeDomain)?.label}
            </div>
            <div className="pointer-events-none absolute bottom-1 right-1.5 text-[8.5px] font-mono text-slate-500">
              Space → Edge
            </div>
          </div>

          {/* 4-Tier Stack Selector List */}
          <div className="space-y-1">
            <button
              type="button"
              onClick={() => onSelectDomain('all')}
              aria-pressed={activeDomain === 'all'}
              className={`w-full flex items-center justify-between px-2 py-1 rounded-[2px] text-[10.5px] font-medium transition-colors border ${
                activeDomain === 'all'
                  ? 'bg-white text-slate-950 border-white font-semibold'
                  : 'bg-[#0A101D] border-white/10 text-slate-300 hover:bg-white/5'
              }`}
            >
              <span className="whitespace-nowrap">All Domains</span>
              <span className={`font-mono text-[10px] tabular-nums ${activeDomain === 'all' ? 'text-slate-700' : 'text-slate-400'}`}>
                {totalCount.toLocaleString()}
              </span>
            </button>

            {DOMAIN_STACK_TIERS.map((tier) => {
              const active = activeDomain === tier.id;
              const count = domainCounts[tier.id];
              return (
                <button
                  key={tier.id}
                  type="button"
                  onMouseEnter={() => setHoveredPlane(tier.id)}
                  onMouseLeave={() => setHoveredPlane(null)}
                  onClick={() => onSelectDomain(active ? 'all' : tier.id)}
                  aria-pressed={active}
                  title={`${tier.label} — ${tier.subtitle}`}
                  className={`w-full text-left px-2 py-1 rounded-[2px] border transition-colors flex items-center justify-between gap-2 ${
                    active
                      ? 'bg-[#0E1C2F] border-cyan-400/75 text-white'
                      : 'bg-[#080E1A] border-white/10 text-slate-300 hover:bg-[#101B2E]'
                  }`}
                >
                  <div className="min-w-0 flex items-center gap-2 leading-tight">
                    <span
                      className="h-1.5 w-3 shrink-0"
                      style={{ backgroundColor: tier.color, opacity: active ? 1 : 0.7 }}
                      aria-hidden="true"
                    />
                    <span className="text-[10.5px] font-medium truncate">{tier.shortLabel}</span>
                    <span className="text-[9px] font-mono text-slate-500 truncate">
                      {tier.altitudeBand}
                    </span>
                  </div>
                  <span className="font-mono text-[10px] tabular-nums text-slate-400 shrink-0">
                    {count.toLocaleString()}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Optic / Spectrum Filter Mode */}
          <div className="pt-1.5 border-t border-white/10 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[10px] font-medium text-slate-400">
                <Eye className="h-3 w-3 text-cyan-300 shrink-0" />
                <span>Optics</span>
              </div>
              <button
                type="button"
                onClick={onToggleRangeRings}
                aria-pressed={showRangeRings}
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-[2px] border text-[10px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  showRangeRings
                    ? 'bg-cyan-950 border-cyan-400/65 text-cyan-100'
                    : 'bg-[#080E1A] border-white/10 text-slate-400 hover:text-slate-100'
                }`}
              >
                <CircleDot className="h-2.5 w-2.5 shrink-0" />
                <span>Rings</span>
              </button>
            </div>
            <div className="grid grid-cols-5 gap-1">
              {OPTIC_MODES.map((opt) => {
                const selected = opticMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onSelectOpticMode(opt.id)}
                    aria-pressed={selected}
                    title={`${opt.label} — ${opt.description}`}
                    className={`py-1 rounded-[2px] text-[10px] font-mono font-semibold border transition-colors whitespace-nowrap ${
                      selected
                        ? 'bg-slate-100 text-slate-950 border-white'
                        : 'bg-[#080E1A] text-slate-400 border-white/10 hover:text-slate-100 hover:border-white/30'
                    }`}
                  >
                    {opt.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Signature Video-2 Wireframe Schematic & Azimuth Sweep HUD */}
          <GothamSilhouetteHud
            activeDomain={activeDomain}
            opticMode={opticMode}
            compact
          />
        </div>
      )}

      {/* Sharp architectural toggle button */}
      <button
        type="button"
        onClick={onToggleOpen}
        aria-expanded={open}
        aria-label="Toggle Multi-Domain Stack and Optics"
        className="relative gotham-corner-frame inline-flex items-center gap-1.5 px-2.5 py-1 rounded-[2px] bg-[#060A12]/95 border border-white/20 hover:border-white/45 text-[10px] font-semibold text-slate-100 shadow-lg whitespace-nowrap shrink-0 transition-colors"
      >
        <Layers className="h-3 w-3 text-cyan-300 shrink-0" />
        <span>
          {activeDomain === 'all'
            ? 'Domains'
            : DOMAIN_STACK_TIERS.find((t) => t.id === activeDomain)?.shortLabel ?? 'Domains'}
        </span>
        <span className="text-slate-600" aria-hidden="true">·</span>
        <span className="font-mono text-cyan-300">
          {OPTIC_MODES.find((o) => o.id === opticMode)?.shortLabel ?? 'STD'}
        </span>
        {showRangeRings && (
          <>
            <span className="text-slate-600" aria-hidden="true">·</span>
            <span className="text-emerald-300">Rings</span>
          </>
        )}
        {open ? (
          <ChevronDown className="h-3 w-3 text-slate-400 shrink-0" />
        ) : (
          <ChevronUp className="h-3 w-3 text-slate-400 shrink-0" />
        )}
      </button>
    </div>
  );
}
