import { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Layers, Search, X } from 'lucide-react';

export interface GothamLayerTreeItem {
  id: string;
  label: string;
  group: 'tactical' | 'tracks' | 'infra';
  color: string;
  enabled: boolean;
  count?: number;
  onToggle: () => void;
}

export interface GothamVantagePreset {
  id: 'strategic' | 'wireframe' | 'horizon' | 'aoi_focus' | 'mud_dive';
  label: string;
  subtitle: string;
}

interface GothamLayerTreeDrawerProps {
  open: boolean;
  onClose: () => void;
  items: GothamLayerTreeItem[];
  onApplyVantage: (presetId: GothamVantagePreset['id']) => void;
}

const VANTAGE_PRESETS: GothamVantagePreset[] = [
  { id: 'strategic', label: 'Strategic', subtitle: 'Slate global view' },
  { id: 'wireframe', label: 'Wireframe', subtitle: 'Graticule & rings' },
  { id: 'horizon', label: 'Horizon', subtitle: 'Oblique limb arc' },
  { id: 'aoi_focus', label: 'AOI Focus', subtitle: 'Lock active target' },
  { id: 'mud_dive', label: 'Space → Mud', subtitle: 'Oblique z13 + OSM 3D' },
];

const GROUP_LABEL: Record<GothamLayerTreeItem['group'], string> = {
  tactical: 'Geodesic Overlays',
  tracks: 'Live Feeds',
  infra: 'Reference Network',
};

export function GothamLayerTreeDrawer({
  open,
  onClose,
  items,
  onApplyVantage,
}: GothamLayerTreeDrawerProps) {
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const grouped = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = q
      ? items.filter((it) => it.label.toLowerCase().includes(q) || it.group.includes(q))
      : items;
    return {
      tactical: filtered.filter((i) => i.group === 'tactical'),
      tracks: filtered.filter((i) => i.group === 'tracks'),
      infra: filtered.filter((i) => i.group === 'infra'),
    };
  }, [items, query]);

  if (!open) return null;

  return (
    <aside
      aria-label="Gotham 3D Layer Stack and Vantage Modes"
      className="pointer-events-auto gotham-drawer-enter gotham-corner-frame absolute top-[3.55rem] left-3 z-30 w-[236px] max-h-[calc(100vh-195px)] overflow-y-auto rail-scroll rounded-[2px] bg-[#060C18]/95 border border-white/15 shadow-2xl p-2 space-y-2 text-slate-100"
    >
      <div className="flex items-center justify-between gap-2 pb-1 border-b border-white/10">
        <div className="flex items-center gap-1.5 min-w-0">
          <Layers className="h-3.5 w-3.5 text-amber-300 shrink-0" />
          <span className="text-[11px] font-semibold tracking-tight text-slate-100 truncate">
            Layer Stack
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close layer stack"
          className="p-0.5 text-slate-400 hover:text-white"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Vantage Presets */}
      <div className="space-y-1">
        <div className="text-[9px] font-mono uppercase tracking-wider text-slate-400">
          Vantage Modes
        </div>
        <div className="grid grid-cols-2 gap-1">
          {VANTAGE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => onApplyVantage(preset.id)}
              className={`${
                preset.id === 'mud_dive' ? 'col-span-2 border-red-400/40 bg-red-950/35 hover:bg-red-900/45' : 'border-white/10 bg-[#0A1324] hover:bg-[#10203A]'
              } text-left px-2 py-1 rounded-[2px] border transition-colors`}
            >
              <div className="text-[10px] font-semibold text-slate-100 leading-tight">
                {preset.label}
              </div>
              <div className="text-[8.5px] font-mono text-slate-400 truncate">
                {preset.subtitle}
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Layer Search */}
      <div className="relative">
        <Search className="h-3 w-3 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter layers…"
          aria-label="Filter layer stack"
          className="w-full pl-6 pr-2 py-1 rounded-[2px] bg-[#0A1324] border border-slate-700 text-[10px] text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400"
        />
      </div>

      {/* Layer Groups */}
      <div className="space-y-1.5">
        {(['tactical', 'tracks', 'infra'] as const).map((groupKey) => {
          const list = grouped[groupKey];
          if (!list.length) return null;
          const isCollapsed = Boolean(collapsed[groupKey]);
          return (
            <div key={groupKey} className="space-y-1">
              <button
                type="button"
                onClick={() => setCollapsed((c) => ({ ...c, [groupKey]: !c[groupKey] }))}
                className="w-full flex items-center justify-between text-[9px] font-mono uppercase tracking-wider text-slate-400 hover:text-slate-200"
              >
                <span>{GROUP_LABEL[groupKey]}</span>
                {isCollapsed ? (
                  <ChevronRight className="h-3 w-3" />
                ) : (
                  <ChevronDown className="h-3 w-3" />
                )}
              </button>
              {!isCollapsed && (
                <div className="space-y-0.5">
                  {list.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={item.onToggle}
                      aria-pressed={item.enabled}
                      className={`w-full flex items-center justify-between gap-2 px-2 py-1 rounded-[2px] border text-[10px] transition-colors ${
                        item.enabled
                          ? 'bg-[#0C182D] border-cyan-500/45 text-slate-100'
                          : 'bg-[#070C16] border-white/5 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="h-2 w-2 rounded-full shrink-0"
                          style={{
                            backgroundColor: item.color,
                            opacity: item.enabled ? 1 : 0.35,
                          }}
                          aria-hidden="true"
                        />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {typeof item.count === 'number' && (
                        <span className="text-[9px] font-mono tabular-nums text-slate-400 shrink-0">
                          {item.count.toLocaleString()}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </aside>
  );
}
