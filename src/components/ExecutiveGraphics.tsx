import type { ReactNode } from 'react';
import type {
  CountryProfile,
  DirectorateRoleId,
  HumintSource,
  IndicatorAlert,
  MapPin,
  RiskDependencyItem,
  TimelineEvent,
} from '../types/intel';

export interface MastheadMetric {
  label: string;
  value: string | number;
  detail?: string;
  tone?: 'default' | 'teal' | 'amber' | 'crimson' | 'emerald';
}

interface SectionMastheadProps {
  kicker: string;
  title: string;
  description: string;
  actions?: ReactNode;
  graphic?: ReactNode;
  metrics?: MastheadMetric[];
  className?: string;
}

const METRIC_TONE_CLASS: Record<NonNullable<MastheadMetric['tone']>, string> = {
  default: 'text-white',
  teal: 'text-teal-300',
  amber: 'text-amber-300',
  crimson: 'text-red-300',
  emerald: 'text-emerald-300',
};

export function SectionMasthead({
  kicker,
  title,
  description,
  actions,
  graphic,
  metrics,
  className = '',
}: SectionMastheadProps) {
  return (
    <section
      className={`rounded-xl bg-[#0B1220] text-white border border-[#1E293B] desk-graticule overflow-hidden ${className}`}
    >
      <div className="px-5 py-5 sm:px-7 sm:py-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
        <div className="space-y-2 max-w-2xl min-w-0">
          <p className="font-mono text-[11px] tracking-wide text-teal-300/90 tabular-nums">
            {kicker}
          </p>
          <h1 className="font-display text-2xl sm:text-[26px] font-bold tracking-tight text-white leading-tight">
            {title}
          </h1>
          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed max-w-2xl">
            {description}
          </p>
          {actions && <div className="pt-2 flex flex-wrap items-center gap-2">{actions}</div>}
        </div>

        {graphic && (
          <div className="shrink-0 w-full lg:w-[290px] xl:w-[320px] flex items-center justify-end">
            {graphic}
          </div>
        )}
      </div>

      {metrics && metrics.length > 0 && (
        <div
          className={`grid grid-cols-2 ${
            metrics.length >= 4 ? 'lg:grid-cols-4' : metrics.length === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'
          } border-t border-[#1E293B] bg-[#0D1628]/85`}
        >
          {metrics.map((m, idx) => (
            <div
              key={m.label}
              className={`px-5 py-3.5 sm:px-6 ${
                idx < metrics.length - 1 ? 'border-r border-[#1E293B]' : ''
              } ${idx < 2 && metrics.length > 2 ? 'border-b lg:border-b-0 border-[#1E293B]' : ''}`}
            >
              <p className="text-[11px] font-medium text-slate-400">{m.label}</p>
              <p
                className={`mt-0.5 font-mono text-xl sm:text-2xl font-semibold tabular-nums ${
                  METRIC_TONE_CLASS[m.tone ?? 'default']
                }`}
              >
                {m.value}
              </p>
              {m.detail && <p className="mt-0.5 text-[11px] text-slate-400 truncate">{m.detail}</p>}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/** Architectural wireframe world coordinate locator plotting real tracked countries and GEOINT pins */
interface WorldCoordinatePlotProps {
  countries: CountryProfile[];
  pins?: MapPin[];
  activeCountryId?: string;
  caption?: string;
}

const SIMPLIFIED_CONTINENTS: string[] = [
  // North America
  'M22,34 L48,26 L76,24 L94,32 L88,48 L72,62 L66,76 L58,78 L52,66 L40,56 L26,48 Z',
  // Greenland
  'M100,14 L126,12 L130,26 L112,32 L102,24 Z',
  // South America
  'M72,82 L92,84 L106,98 L100,122 L88,142 L78,140 L74,116 L66,98 Z',
  // Europe
  'M142,26 L176,22 L184,36 L172,50 L152,54 L142,42 Z',
  // Africa
  'M140,58 L174,58 L192,76 L186,106 L170,130 L156,126 L146,100 L138,80 Z',
  // Eurasia / Asia
  'M178,22 L248,20 L282,34 L276,56 L252,70 L236,88 L216,84 L206,72 L186,68 L176,52 Z',
  // Maritime SE Asia / Japan ticks
  'M264,74 L278,80 L272,92 L258,86 Z',
  // Australia
  'M244,104 L278,100 L288,118 L272,132 L248,128 L240,116 Z',
];

function projectEquirectangular(lat: number, lng: number, w: number, h: number): { x: number; y: number } {
  const x = ((lng + 180) / 360) * w;
  const y = ((90 - lat) / 180) * h;
  return { x: Math.max(4, Math.min(w - 4, x)), y: Math.max(4, Math.min(h - 4, y)) };
}

export function WorldCoordinatePlot({
  countries,
  pins = [],
  activeCountryId,
  caption = 'Global tracked dossier & pin projection',
}: WorldCoordinatePlotProps) {
  const w = 310;
  const h = 152;
  const activeCountry = countries.find((c) => c.id === activeCountryId);
  const activePt = activeCountry ? projectEquirectangular(activeCountry.lat, activeCountry.lng, w, h) : null;

  return (
    <div className="w-full rounded-lg bg-[#08101C] border border-[#1E2E44] p-2.5">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="w-full h-auto block"
        role="img"
        aria-label={caption}
      >
        {/* Graticule parallels & meridians */}
        <g stroke="#1E3046" strokeWidth="0.6" strokeDasharray="2 3">
          {[38, 76, 114].map((y) => (
            <line key={`lat-${y}`} x1="0" y1={y} x2={w} y2={y} />
          ))}
          {[62, 124, 155, 186, 248].map((x) => (
            <line key={`lng-${x}`} x1={x} y1="0" x2={x} y2={h} />
          ))}
        </g>
        {/* Equator & Prime Meridian hairlines */}
        <line x1="0" y1={h / 2} x2={w} y2={h / 2} stroke="#284661" strokeWidth="0.8" />
        <line x1={w / 2} y1="0" x2={w / 2} y2={h} stroke="#284661" strokeWidth="0.8" />

        {/* Subtle landmass silhouettes */}
        <g fill="#122136" stroke="#233852" strokeWidth="0.7">
          {SIMPLIFIED_CONTINENTS.map((d, i) => (
            <path key={i} d={d} />
          ))}
        </g>

        {/* Tracked GEOINT pins */}
        {pins.slice(0, 80).map((pin) => {
          const p = projectEquirectangular(pin.lat, pin.lng, w, h);
          return <circle key={pin.id} cx={p.x} cy={p.y} r="1.4" fill="#64748B" opacity="0.75" />;
        })}

        {/* Tracked Country markers */}
        {countries.map((c) => {
          const p = projectEquirectangular(c.lat, c.lng, w, h);
          const isAct = c.id === activeCountryId;
          if (isAct) return null;
          return (
            <g key={c.id}>
              <circle cx={p.x} cy={p.y} r="2.8" fill="#0F4C5C" stroke="#5EEAD4" strokeWidth="0.9" opacity="0.9" />
            </g>
          );
        })}

        {/* Active country crosshair target reticle */}
        {activePt && (
          <g>
            <line x1={activePt.x} y1="0" x2={activePt.x} y2={h} stroke="#5EEAD4" strokeOpacity="0.28" strokeWidth="0.7" />
            <line x1="0" y1={activePt.y} x2={w} y2={activePt.y} stroke="#5EEAD4" strokeOpacity="0.28" strokeWidth="0.7" />
            <circle cx={activePt.x} cy={activePt.y} r="8" fill="none" stroke="#5EEAD4" strokeOpacity="0.4" strokeWidth="0.9" />
            <circle cx={activePt.x} cy={activePt.y} r="3.4" fill="#5EEAD4" stroke="#08101C" strokeWidth="1" />
          </g>
        )}
      </svg>
      <div className="mt-1.5 flex items-center justify-between text-[10px] font-mono text-slate-400 tabular-nums px-0.5">
        <span className="truncate">
          {activeCountry
            ? `${activeCountry.isoCode} · ${activeCountry.lat.toFixed(2)}°, ${activeCountry.lng.toFixed(2)}°`
            : caption}
        </span>
        <span className="shrink-0 text-teal-300/80">
          {countries.length}C · {pins.length}P
        </span>
      </div>
    </div>
  );
}

/** Crisp thin-stroke SVG Donut Arc Gauge for real completion / verification ratios */
interface DonutArcGaugeProps {
  value: number;
  max: number;
  label: string;
  sublabel?: string;
  size?: number;
  strokeColor?: string;
  dark?: boolean;
}

export function DonutArcGauge({
  value,
  max,
  label,
  sublabel,
  size = 76,
  strokeColor = '#0F4C5C',
  dark = false,
}: DonutArcGaugeProps) {
  const safeMax = Math.max(max, 1);
  const ratio = Math.max(0, Math.min(1, value / safeMax));
  const r = 30;
  const circ = 2 * Math.PI * r;
  const dash = circ * ratio;
  const pct = Math.round(ratio * 100);

  return (
    <div className="flex items-center gap-3">
      <div className="relative shrink-0" style={{ width: size, height: size }}>
        <svg viewBox="0 0 76 76" className="w-full h-full -rotate-90" aria-hidden="true">
          <circle
            cx="38"
            cy="38"
            r={r}
            fill="none"
            stroke={dark ? '#1E2E44' : '#E2E8F0'}
            strokeWidth="5"
          />
          <circle
            cx="38"
            cy="38"
            r={r}
            fill="none"
            stroke={strokeColor}
            strokeWidth="5"
            strokeDasharray={`${dash} ${circ}`}
            strokeLinecap="butt"
          />
        </svg>
        <div className="absolute inset-0 flex items-center justify-center">
          <span
            className={`font-mono text-sm font-semibold tabular-nums ${
              dark ? 'text-white' : 'text-slate-900'
            }`}
          >
            {pct}%
          </span>
        </div>
      </div>
      <div className="min-w-0">
        <p className={`text-xs font-semibold truncate ${dark ? 'text-white' : 'text-slate-900'}`}>
          {label}
        </p>
        <p className={`font-mono text-[11px] tabular-nums ${dark ? 'text-slate-400' : 'text-slate-500'}`}>
          {value} / {max}
        </p>
        {sublabel && (
          <p className={`text-[10.5px] truncate ${dark ? 'text-teal-300/80' : 'text-slate-500'}`}>
            {sublabel}
          </p>
        )}
      </div>
    </div>
  );
}

/** Institutional 6-axis Radar / Spider Polygon Chart for Country Domain Coverage */
export interface RadarAxis {
  label: string;
  value: number; // 0 to 100
}

export function RadarHexChart({
  axes,
  dark = true,
  size = 152,
}: {
  axes: RadarAxis[];
  dark?: boolean;
  size?: number;
}) {
  const cx = 86;
  const cy = 78;
  const radius = 50;
  const count = Math.max(axes.length, 3);

  const pt = (index: number, pct: number) => {
    const angle = (Math.PI * 2 * index) / count - Math.PI / 2;
    const r = (Math.max(0, Math.min(100, pct)) / 100) * radius;
    return { x: cx + Math.cos(angle) * r, y: cy + Math.sin(angle) * r };
  };

  const ringPath = (pct: number) =>
    axes
      .map((_, i) => {
        const p = pt(i, pct);
        return `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`;
      })
      .join(' ') + ' Z';

  const polyPath =
    axes
      .map((a, i) => {
        const p = pt(i, a.value);
        return `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`;
      })
      .join(' ') + ' Z';

  return (
    <svg
      viewBox="0 0 172 156"
      style={{ width: size, height: Math.round((size * 156) / 172) }}
      className="block shrink-0"
      role="img"
      aria-label="Multi-domain dossier coverage radar"
    >
      {[25, 50, 75, 100].map((lvl) => (
        <path
          key={lvl}
          d={ringPath(lvl)}
          fill="none"
          stroke={dark ? '#23354C' : '#CBD5E1'}
          strokeWidth={lvl === 100 ? '0.9' : '0.6'}
        />
      ))}
      {axes.map((_, i) => {
        const outer = pt(i, 100);
        return (
          <line
            key={i}
            x1={cx}
            y1={cy}
            x2={outer.x}
            y2={outer.y}
            stroke={dark ? '#23354C' : '#CBD5E1'}
            strokeWidth="0.6"
          />
        );
      })}
      <path
        d={polyPath}
        fill={dark ? 'rgba(94, 234, 212, 0.16)' : 'rgba(15, 76, 92, 0.16)'}
        stroke={dark ? '#5EEAD4' : '#0F4C5C'}
        strokeWidth="1.5"
      />
      {axes.map((a, i) => {
        const vertex = pt(i, a.value);
        const lbl = pt(i, 126);
        return (
          <g key={a.label}>
            <circle cx={vertex.x} cy={vertex.y} r="2.2" fill={dark ? '#5EEAD4' : '#0F4C5C'} />
            <text
              x={lbl.x}
              y={lbl.y + 3}
              textAnchor="middle"
              className={`font-mono ${dark ? 'fill-slate-300' : 'fill-slate-600'}`}
              fontSize="7.5"
            >
              {a.label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/** Architectural 8-node hub-and-spoke schematic for the AI Directorate */
const TOPOLOGY_NODES: Array<{ id: DirectorateRoleId; short: string }> = [
  { id: 'strategic', short: 'STR' },
  { id: 'osint', short: 'OSI' },
  { id: 'geoint', short: 'GEO' },
  { id: 'economic', short: 'ECO' },
  { id: 'risk', short: 'RSK' },
  { id: 'redteam', short: 'RED' },
  { id: 'document', short: 'DOC' },
  { id: 'editorial', short: 'EDT' },
];

export function DirectorateTopologyGraphic({
  activeRoleId,
  recordCount,
}: {
  activeRoleId: DirectorateRoleId;
  recordCount: number;
}) {
  const cx = 148;
  const cy = 68;
  const rx = 104;
  const ry = 46;

  return (
    <div className="w-full rounded-lg bg-[#08101C] border border-[#1E2E44] p-2.5">
      <svg
        viewBox="0 0 296 136"
        className="w-full h-auto block"
        role="img"
        aria-label="Eight-discipline Directorate synthesis architecture"
      >
        <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill="none" stroke="#1E3046" strokeWidth="0.9" strokeDasharray="3 3" />
        <ellipse cx={cx} cy={cy} rx={rx * 0.56} ry={ry * 0.56} fill="none" stroke="#1B2A3E" strokeWidth="0.6" />

        {TOPOLOGY_NODES.map((node, i) => {
          const angle = (Math.PI * 2 * i) / TOPOLOGY_NODES.length - Math.PI / 2;
          const x = cx + Math.cos(angle) * rx;
          const y = cy + Math.sin(angle) * ry;
          const active = node.id === activeRoleId;
          return (
            <g key={node.id}>
              <line
                x1={cx}
                y1={cy}
                x2={x}
                y2={y}
                stroke={active ? '#5EEAD4' : '#24374F'}
                strokeWidth={active ? 1.5 : 0.7}
                strokeOpacity={active ? 0.9 : 0.8}
              />
              <rect
                x={x - 16}
                y={y - 9}
                width="32"
                height="18"
                rx="3"
                fill={active ? '#0F4C5C' : '#0F1B2E'}
                stroke={active ? '#5EEAD4' : '#334866'}
                strokeWidth={active ? 1.1 : 0.8}
              />
              <text
                x={x}
                y={y + 3}
                textAnchor="middle"
                className="font-mono"
                fontSize="8"
                fill={active ? '#FFFFFF' : '#94A3B8'}
              >
                {node.short}
              </text>
            </g>
          );
        })}

        {/* Central Evidence Repository hub */}
        <circle cx={cx} cy={cy} r="20" fill="#0B1626" stroke="#475569" strokeWidth="1" />
        <text x={cx} y={cy - 1} textAnchor="middle" className="font-mono" fontSize="9.5" fill="#F8FAFC" fontWeight="600">
          {recordCount}
        </text>
        <text x={cx} y={cy + 8.5} textAnchor="middle" className="font-mono" fontSize="6" fill="#94A3B8">
          RECS
        </text>
      </svg>
      <div className="mt-1 flex items-center justify-between text-[10px] font-mono text-slate-400 px-0.5 tabular-nums">
        <span>Shared Repository Topology</span>
        <span className="text-teal-300/80 uppercase">{activeRoleId}</span>
      </div>
    </div>
  );
}

/** 3x3 Institutional Risk Exposure x Likelihood Matrix plotting real risk dependency entries */
const LEVEL_INDEX: Record<string, number> = { Low: 0, Moderate: 1, High: 2, Critical: 2 };

export function RiskQuadrantMatrix({
  risks,
  dark = true,
}: {
  risks: RiskDependencyItem[];
  dark?: boolean;
}) {
  const cells: number[][] = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  for (const r of risks) {
    const col = LEVEL_INDEX[r.likelihood] ?? 1;
    const row = 2 - (LEVEL_INDEX[r.exposure] ?? 1); // high exposure on top
    cells[row][col] += 1;
  }

  const cellColor = (row: number, col: number, count: number) => {
    const score = (2 - row) + col; // 0..4
    if (count === 0) return dark ? '#0F1B2C' : '#F1F5F9';
    if (score >= 3) return dark ? 'rgba(185, 28, 28, 0.58)' : '#FECACA';
    if (score === 2) return dark ? 'rgba(217, 119, 6, 0.5)' : '#FDE68A';
    return dark ? 'rgba(15, 76, 92, 0.65)' : '#CCFBF1';
  };

  return (
    <div className={`w-full rounded-lg p-3 ${dark ? 'bg-[#08101C] border border-[#1E2E44]' : 'bg-white border border-[#DFE4EA]'}`}>
      <div className="flex items-center justify-between mb-2">
        <span className={`font-mono text-[10px] ${dark ? 'text-slate-400' : 'text-slate-500'}`}>
          Exposure × Likelihood
        </span>
        <span className={`font-mono text-[10px] tabular-nums ${dark ? 'text-teal-300' : 'text-[#0F4C5C]'}`}>
          {risks.length} plotted
        </span>
      </div>
      <div className="grid grid-cols-3 gap-1">
        {cells.map((rowArr, r) =>
          rowArr.map((cnt, c) => (
            <div
              key={`${r}-${c}`}
              className={`h-8 rounded flex items-center justify-center font-mono text-xs font-semibold tabular-nums border ${
                dark ? 'border-[#1E2E44] text-white' : 'border-slate-200 text-slate-900'
              }`}
              style={{ backgroundColor: cellColor(r, c, cnt) }}
              title={`Exposure ${r === 0 ? 'High' : r === 1 ? 'Moderate' : 'Low'} / Likelihood ${c === 0 ? 'Low' : c === 1 ? 'Moderate' : 'High'}: ${cnt}`}
            >
              {cnt > 0 ? cnt : '·'}
            </div>
          ))
        )}
      </div>
      <div className={`mt-1.5 flex items-center justify-between text-[9.5px] font-mono ${dark ? 'text-slate-500' : 'text-slate-400'}`}>
        <span>Low Lik.</span>
        <span>Mod.</span>
        <span>High Lik.</span>
      </div>
    </div>
  );
}

/** Compact Admiralty A-F x 1-6 Reliability/Credibility Matrix Graphic */
export function AdmiraltyGridGraphic({ sources }: { sources: HumintSource[] }) {
  const rels = ['A', 'B', 'C', 'D', 'E', 'F'];
  const creds = ['1', '2', '3', '4', '5', '6'];
  const counts = new Map<string, number>();
  for (const s of sources) {
    const k = `${s.reliability}${s.credibility}`;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }

  return (
    <div className="w-full rounded-lg bg-[#08101C] border border-[#1E2E44] p-2.5">
      <div className="flex items-center justify-between mb-1.5 text-[10px] font-mono text-slate-400">
        <span>Admiralty Matrix (A–F / 1–6)</span>
        <span className="text-teal-300 tabular-nums">{sources.length} logged</span>
      </div>
      <div className="grid grid-cols-6 gap-0.5">
        {rels.map((rel) =>
          creds.map((cr) => {
            const key = `${rel}${cr}`;
            const val = counts.get(key) ?? 0;
            const strong = (rel === 'A' || rel === 'B') && (cr === '1' || cr === '2');
            return (
              <div
                key={key}
                title={`Grade ${key}: ${val} source${val === 1 ? '' : 's'}`}
                className={`h-4 rounded-[2px] flex items-center justify-center font-mono text-[8.5px] tabular-nums ${
                  val > 0
                    ? strong
                      ? 'bg-[#0F6C7A] text-white font-semibold'
                      : 'bg-[#334866] text-slate-100 font-semibold'
                    : 'bg-[#0F1B2C] text-slate-600'
                }`}
              >
                {val > 0 ? val : key}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

/** Real chronological bar distribution for Timeline & Early Warning views */
export function TimelineCadenceGraphic({
  dates,
  caption = 'Chronological distribution',
  barColor = '#5EEAD4',
}: {
  dates: string[];
  caption?: string;
  barColor?: string;
}) {
  const bucketMap = new Map<string, number>();
  for (const d of dates) {
    const key = d && d.length >= 7 ? d.slice(0, 7) : 'Undated';
    bucketMap.set(key, (bucketMap.get(key) ?? 0) + 1);
  }
  const buckets = Array.from(bucketMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-10);
  const maxVal = Math.max(1, ...buckets.map((b) => b[1]));

  return (
    <div className="w-full rounded-lg bg-[#08101C] border border-[#1E2E44] p-3">
      <div className="flex items-center justify-between mb-2 text-[10px] font-mono text-slate-400">
        <span>{caption}</span>
        <span className="text-teal-300 tabular-nums">{dates.length} records</span>
      </div>
      {buckets.length === 0 ? (
        <div className="h-14 flex items-center justify-center text-[10px] font-mono text-slate-500">
          No dated records yet
        </div>
      ) : (
        <div className="flex items-end gap-1 h-14">
          {buckets.map(([label, val]) => (
            <div key={label} className="flex-1 flex flex-col items-center gap-1 min-w-0" title={`${label}: ${val}`}>
              <div
                className="w-full rounded-t-[2px] transition-all"
                style={{
                  height: `${Math.max(12, Math.round((val / maxVal) * 44))}px`,
                  backgroundColor: barColor,
                  opacity: 0.72,
                }}
              />
            </div>
          ))}
        </div>
      )}
      {buckets.length > 0 && (
        <div className="mt-1 flex items-center justify-between text-[9px] font-mono text-slate-500 tabular-nums">
          <span>{buckets[0][0]}</span>
          <span>{buckets[buckets.length - 1][0]}</span>
        </div>
      )}
    </div>
  );
}

/** Crisp stacked distribution bar for mastheads & analytical panels */
export function SegmentedDistributionGraphic({
  title,
  segments,
  dark = true,
}: {
  title: string;
  segments: Array<{ label: string; value: number; color: string }>;
  dark?: boolean;
}) {
  const total = Math.max(
    1,
    segments.reduce((s, item) => s + Math.max(0, item.value), 0)
  );
  const sum = segments.reduce((s, item) => s + Math.max(0, item.value), 0);

  return (
    <div
      className={`w-full rounded-lg p-3 space-y-2.5 ${
        dark ? 'bg-[#08101C] border border-[#1E2E44]' : 'bg-white border border-[#DFE4EA]'
      }`}
    >
      <div className="flex items-center justify-between text-[10px] font-mono">
        <span className={dark ? 'text-slate-400' : 'text-slate-500'}>{title}</span>
        <span className={`tabular-nums ${dark ? 'text-teal-300' : 'text-[#0F4C5C]'}`}>{sum} total</span>
      </div>
      <div className={`h-2.5 w-full rounded-sm overflow-hidden flex ${dark ? 'bg-[#122033]' : 'bg-slate-100'}`}>
        {segments.map((seg) =>
          seg.value > 0 ? (
            <div
              key={seg.label}
              title={`${seg.label}: ${seg.value}`}
              style={{
                width: `${(seg.value / total) * 100}%`,
                backgroundColor: seg.color,
              }}
              className="h-full border-r border-[#08101C]/40 last:border-r-0"
            />
          ) : null
        )}
      </div>
      <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[10px]">
        {segments.map((seg) => (
          <div key={seg.label} className="flex items-center justify-between gap-1.5 min-w-0">
            <span className={`inline-flex items-center gap-1.5 truncate ${dark ? 'text-slate-300' : 'text-slate-600'}`}>
              <span className="h-2 w-2 rounded-[1px] shrink-0" style={{ backgroundColor: seg.color }} />
              <span className="truncate">{seg.label}</span>
            </span>
            <span className={`font-mono tabular-nums shrink-0 ${dark ? 'text-slate-200' : 'text-slate-900'}`}>
              {seg.value}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Architectural editorial blueprint graphic for Report Studio / Orientation */
export function EditorialBlueprintGraphic({
  label,
  blocks,
}: {
  label: string;
  blocks: Array<{ code: string; title: string; active?: boolean }>;
}) {
  return (
    <div className="w-full rounded-lg bg-[#08101C] border border-[#1E2E44] p-3 space-y-2">
      <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
        <span>{label}</span>
        <span className="text-teal-300 tabular-nums">{blocks.length} modules</span>
      </div>
      <div className="grid grid-cols-2 gap-1.5">
        {blocks.slice(0, 6).map((b) => (
          <div
            key={b.code}
            className={`px-2 py-1.5 rounded border text-[10px] flex items-center gap-1.5 min-w-0 ${
              b.active
                ? 'bg-[#0F4C5C]/40 border-teal-400/50 text-white'
                : 'bg-[#0E1A2B] border-[#1E2E44] text-slate-400'
            }`}
          >
            <span className="font-mono text-[9px] text-teal-300/90 shrink-0">{b.code}</span>
            <span className="truncate">{b.title}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** Helper to derive alert severity distribution for EarlyWarningView */
export function buildAlertSegments(alerts: IndicatorAlert[]) {
  const high = alerts.filter((a) => a.severity === 'High' && a.status !== 'Resolved').length;
  const elevated = alerts.filter((a) => a.severity === 'Elevated' && a.status !== 'Resolved').length;
  const info = alerts.filter((a) => a.severity === 'Info' && a.status !== 'Resolved').length;
  const resolved = alerts.filter((a) => a.status === 'Resolved').length;
  return [
    { label: 'High Active', value: high, color: '#B91C1C' },
    { label: 'Elevated', value: elevated, color: '#D97706' },
    { label: 'Info Watch', value: info, color: '#0F6C7A' },
    { label: 'Resolved', value: resolved, color: '#047857' },
  ];
}

/** Helper to derive 6-axis domain balance for a country profile */
export function buildCountryRadarAxes(country: CountryProfile): RadarAxis[] {
  const filled = (keys: Array<keyof CountryProfile['parameters']>) => {
    const ok = keys.filter((k) => Boolean(country.parameters[k]?.notes?.trim())).length;
    return Math.round((ok / Math.max(1, keys.length)) * 100);
  };
  return [
    { label: 'POL', value: filled(['geography', 'politics', 'foreignRelations']) },
    { label: 'ECO', value: filled(['economy', 'trade']) },
    { label: 'NRG', value: filled(['naturalResources', 'energy', 'transportation']) },
    { label: 'STR', value: filled(['military', 'strategic']) },
    { label: 'SOC', value: filled(['demographics', 'society', 'foodWater']) },
    { label: 'TEC', value: filled(['technology', 'environment']) },
  ];
}

/** Utility type re-export check for TimelineEvent callers */
export function extractEventDates(events: TimelineEvent[]): string[] {
  return events.map((e) => e.date);
}
