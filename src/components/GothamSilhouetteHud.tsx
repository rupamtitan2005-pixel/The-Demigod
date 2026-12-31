import {
  DOMAIN_STACK_TIERS,
  OPTIC_MODES,
  type OperationalDomain,
  type OpticMode,
} from '../utils/gothamTaskingEngine';

interface GothamSilhouetteHudProps {
  activeDomain: OperationalDomain;
  opticMode: OpticMode;
  compact?: boolean;
}

export function GothamSilhouetteHud({
  activeDomain,
  opticMode,
  compact = false,
}: GothamSilhouetteHudProps) {
  const domainTier = DOMAIN_STACK_TIERS.find((t) => t.id === activeDomain);
  const opticSpec = OPTIC_MODES.find((o) => o.id === opticMode);
  const accent = domainTier?.color || opticSpec?.accentColor || '#38BDF8';

  return (
    <div
      className={`relative rounded-[2px] bg-[#040810] border border-white/10 ${
        compact ? 'p-1.5' : 'p-2'
      } space-y-1`}
    >
      <div className="flex items-center justify-between text-[8.5px] font-mono text-slate-400">
        <span className="truncate">
          {domainTier ? domainTier.label.toUpperCase() : 'ALL-DOMAIN MESH'}
        </span>
        <span className="text-cyan-300 shrink-0">{opticSpec?.shortLabel || 'STD'}</span>
      </div>

      <div className="relative flex items-center justify-between gap-2">
        <svg viewBox="0 0 120 34" className="h-[30px] w-[112px] shrink-0" aria-hidden="true">
          <rect x="2" y="2" width="116" height="30" fill="none" stroke="rgba(148,163,184,0.2)" strokeWidth="0.8" />
          <line x1="2" y1="17" x2="118" y2="17" stroke="rgba(148,163,184,0.16)" strokeDasharray="2 2" strokeWidth="0.7" />
          <polyline
            points="8,24 28,24 38,14 58,14 68,20 92,10 112,24"
            fill="none"
            stroke={accent}
            strokeWidth="1.2"
            opacity="0.85"
          />
          <circle cx="92" cy="10" r="2.2" fill={accent} />
        </svg>

        <svg viewBox="0 0 32 32" className="h-7 w-7 shrink-0" aria-hidden="true">
          <circle cx="16" cy="16" r="13" fill="none" stroke="rgba(148,163,184,0.26)" strokeWidth="1" />
          <circle cx="16" cy="16" r="6.5" fill="none" stroke="rgba(148,163,184,0.2)" strokeWidth="0.8" />
          <line
            x1="16"
            y1="16"
            x2="16"
            y2="3"
            stroke={accent}
            strokeWidth="1.3"
            className="gotham-sweep-rotate"
          />
        </svg>
      </div>

      <div className="h-[2px] w-full bg-white/10 overflow-hidden">
        <div
          className="h-full w-full gotham-hairline-progress"
          style={{ backgroundColor: accent }}
        />
      </div>
    </div>
  );
}
