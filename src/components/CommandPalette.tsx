import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  BookOpen,
  CalendarClock,
  Compass,
  CornerDownLeft,
  Crown,
  FileBarChart2,
  FolderOpen,
  GitBranch,
  GitFork,
  Globe2,
  Languages,
  LayoutDashboard,
  MapPin,
  MessageSquare,
  Network,
  Newspaper,
  Radar,
  Scale,
  Search,
  Sparkles,
  TrendingUp,
  UserCheck,
  Video,
  X,
} from 'lucide-react';
import type { LabTab, NavSection, OsintTab, WorkspaceState } from '../types/intel';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  state: WorkspaceState;
  onNavigate: (section: NavSection, opts?: { osintTab?: OsintTab; labTab?: LabTab }) => void;
  onSelectCountry: (countryId: string) => void;
  onSelectCase: (caseId: string) => void;
  onJumpToMap: (lat: number, lng: number, label: string) => void;
}

interface SearchResult {
  id: string;
  group: 'Modules' | 'Country Dossiers' | 'Cases' | 'Atlas Pins' | 'HUMINT Sources' | 'Research Archive' | 'Timeline';
  title: string;
  subtitle: string;
  icon: typeof Search;
  action: () => void;
}

const MODULE_ITEMS: Array<{
  key: string;
  id: NavSection;
  osintTab?: OsintTab;
  labTab?: LabTab;
  title: string;
  subtitle: string;
  icon: typeof Search;
}> = [
  { key: '01', id: 'overview', title: 'Command Dashboard', subtitle: 'Briefings, watchlist posture, and activity', icon: LayoutDashboard },
  { key: '02', id: 'osint', osintTab: 'admiralty', title: 'OSINT Centre', subtitle: 'Sources, Admiralty grading, headers, pivots', icon: Radar },
  { key: '03', id: 'maps', title: 'GEOINT Laboratory', subtitle: 'Satellite maps, 3D tilt, KML & Google Earth', icon: Compass },
  { key: '04', id: 'countries', title: 'Country Intelligence', subtitle: '15-parameter dossiers and live World Bank data', icon: Globe2 },
  { key: '05', id: 'analysis', labTab: 'compare', title: 'Analysis Centre', subtitle: 'Evidence comparisons, SWOT/PESTLE, weighted index', icon: Scale },
  { key: '05b', id: 'analysis', labTab: 'ach', title: 'ACH & Bayesian Matrix', subtitle: 'Competing hypotheses matrix, inconsistency score, Bayesian updating', icon: Scale },
  { key: '05c', id: 'analysis', labTab: 'conclusions', title: 'Evidence-to-Conclusion', subtitle: 'Supporting/contradictory trails, corroboration, Red-Team review', icon: GitBranch },
  { key: '06', id: 'analysis', labTab: 'risk', title: 'Network Analysis', subtitle: 'Relationships, risk matrix, and dependencies', icon: Network },
  { key: '07', id: 'analysis', labTab: 'scenarios', title: 'Forecasting', subtitle: 'Scenarios, backtesting Brier score, watch indicators', icon: TrendingUp },
  { key: '08', id: 'osint', osintTab: 'graph', title: 'Knowledge Graph', subtitle: 'Connected entity and relationship link graph', icon: GitFork },
  { key: '09', id: 'library', title: 'Research Archive', subtitle: 'Notes, documents, evidence grades, and audit trail', icon: Archive },
  { key: '10', id: 'reports', title: 'Report Studio', subtitle: 'PDF, HTML, Word, Markdown, CSV, GeoJSON, BibTeX & review', icon: FileBarChart2 },
  { key: '11', id: 'warnings', title: 'Early Warning', subtitle: '8-domain strategic warning & indicator alert engine', icon: AlertTriangle },
  { key: '12', id: 'directorate', title: 'AI Directorate', subtitle: '8 specialized analytical workflows linked to workspace evidence', icon: Sparkles },
  { key: 'chat', id: 'chat', title: 'Agent Chat', subtitle: 'Real-time team channels with translation and voice notes', icon: MessageSquare },
  { key: 'video', id: 'video', title: 'Video & Voice', subtitle: 'HD video conferences, voice briefings, and live captions', icon: Video },
  { key: 'translate', id: 'translate', title: 'Live Translator', subtitle: 'Multi-language voice and text translation studio', icon: Languages },
  { key: 'club', id: 'club', title: 'Users & Owner Club', subtitle: 'Owner charter, member designations, tiers, and live activities', icon: Crown },
  { key: 'approvals', id: 'approvals', title: 'Owner Approvals', subtitle: 'Review permission requests for The Demigod (rupamtitan2005@gmail.com)', icon: UserCheck },
  { key: 'intels', id: 'intels', title: 'Intels', subtitle: 'Automated daily fusion of News, Alerts, OSINT, GEOINT, and HUMINT', icon: Radar },
  { key: 'news', id: 'news', title: 'Live News', subtitle: 'Real-time open-source news briefings and citations', icon: Newspaper },
  { key: 'timeline', id: 'timeline', title: 'Timeline Engine', subtitle: 'Chronological events and milestone ledger', icon: CalendarClock },
  { key: 'cases', id: 'cases', title: 'Cases', subtitle: 'Active investigation dossiers and field notes', icon: FolderOpen },
  { key: 'guide', id: 'guide', title: 'Agent Guide', subtitle: 'Workflow standards and full JSON backup / restore', icon: BookOpen },
];

export function CommandPalette({
  open,
  onClose,
  state,
  onNavigate,
  onSelectCountry,
  onSelectCase,
  onJumpToMap,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  const allItems = useMemo<SearchResult[]>(() => {
    const items: SearchResult[] = [];

    for (const mod of MODULE_ITEMS) {
      items.push({
        id: `mod-${mod.key}`,
        group: 'Modules',
        title: mod.title,
        subtitle: mod.subtitle,
        icon: mod.icon,
        action: () => {
          onNavigate(mod.id, { osintTab: mod.osintTab, labTab: mod.labTab });
          onClose();
        },
      });
    }

    for (const c of state.countries) {
      items.push({
        id: `country-${c.id}`,
        group: 'Country Dossiers',
        title: `${c.name} (${c.isoCode})`,
        subtitle: `${c.region} · ${c.researchStatus} · ${c.confidenceRating} confidence`,
        icon: Globe2,
        action: () => {
          onSelectCountry(c.id);
          onNavigate('countries');
          onClose();
        },
      });
    }

    for (const intelCase of state.cases) {
      items.push({
        id: `case-${intelCase.id}`,
        group: 'Cases',
        title: intelCase.title,
        subtitle: `${intelCase.code} · ${intelCase.region} · ${intelCase.priority} priority`,
        icon: FolderOpen,
        action: () => {
          onSelectCase(intelCase.id);
          onNavigate('cases');
          onClose();
        },
      });
    }

    for (const pin of state.pins) {
      items.push({
        id: `pin-${pin.id}`,
        group: 'Atlas Pins',
        title: pin.title,
        subtitle: `${pin.lat.toFixed(4)}, ${pin.lng.toFixed(4)} · ${pin.category} · ${pin.confidence}`,
        icon: MapPin,
        action: () => {
          onJumpToMap(pin.lat, pin.lng, pin.title);
          onClose();
        },
      });
    }

    for (const src of state.humintSources) {
      items.push({
        id: `src-${src.id}`,
        group: 'HUMINT Sources',
        title: src.codename,
        subtitle: `Admiralty ${src.reliability}${src.credibility} · ${src.corroborationStatus} · ${src.lastContact}`,
        icon: UserCheck,
        action: () => {
          onNavigate('osint', { osintTab: 'admiralty' });
          onClose();
        },
      });
    }

    for (const doc of state.researchItems) {
      items.push({
        id: `doc-${doc.id}`,
        group: 'Research Archive',
        title: doc.title,
        subtitle: `${doc.itemType} · ${doc.evidenceClass} · ${doc.createdAt}`,
        icon: Archive,
        action: () => {
          onNavigate('library');
          onClose();
        },
      });
    }

    for (const ev of state.timelineEvents) {
      items.push({
        id: `ev-${ev.id}`,
        group: 'Timeline',
        title: ev.title,
        subtitle: `${ev.date} · ${ev.category} · ${ev.evidenceClass}`,
        icon: CalendarClock,
        action: () => {
          onNavigate('timeline');
          onClose();
        },
      });
    }

    for (const m of state.achMatrices ?? []) {
      items.push({
        id: `ach-${m.id}`,
        group: 'Research Archive',
        title: `ACH: ${m.title}`,
        subtitle: `${m.hypotheses.length} hypotheses · ${m.evidenceRows.length} evidence rows`,
        icon: Scale,
        action: () => {
          onNavigate('analysis', { labTab: 'ach' });
          onClose();
        },
      });
    }

    for (const conc of state.conclusions ?? []) {
      items.push({
        id: `conc-${conc.id}`,
        group: 'Research Archive',
        title: conc.title,
        subtitle: `${conc.confidence} confidence (${conc.probabilityPct}%) · ${conc.redTeamReviews.length} Red-Team review(s)`,
        icon: GitBranch,
        action: () => {
          onNavigate('analysis', { labTab: 'conclusions' });
          onClose();
        },
      });
    }

    return items;
  }, [state, onNavigate, onSelectCountry, onSelectCase, onJumpToMap, onClose]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) {
      return allItems.slice(0, 14);
    }
    return allItems
      .filter(
        (item) =>
          item.title.toLowerCase().includes(q) ||
          item.subtitle.toLowerCase().includes(q) ||
          item.group.toLowerCase().includes(q)
      )
      .slice(0, 20);
  }, [allItems, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (filtered.length === 0 ? 0 : (prev + 1) % filtered.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) =>
        filtered.length === 0 ? 0 : (prev - 1 + filtered.length) % filtered.length
      );
    } else if (e.key === 'Enter' && filtered[activeIndex]) {
      e.preventDefault();
      filtered[activeIndex].action();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-[#0B1220]/60 backdrop-blur-[2px] p-4 pt-[12vh]"
      role="dialog"
      aria-modal="true"
      aria-label="Global intelligence search"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl bg-white border border-[#DFE4EA] rounded-xl shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-[#DFE4EA]">
          <Search className="h-4 w-4 text-slate-400 shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search dossiers, cases, atlas pins, sources, documents, or modules..."
            aria-label="Search workspace records"
            className="flex-1 min-w-0 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search palette"
            className="p-1 text-slate-400 hover:text-slate-700 rounded"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[55vh] overflow-y-auto desk-scroll divide-y divide-slate-100">
          {filtered.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No matching dossiers, pins, sources, or modules found for &ldquo;{query}&rdquo;.
            </div>
          ) : (
            filtered.map((item, idx) => {
              const Icon = item.icon;
              const isSelected = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={item.action}
                  className={`w-full px-4 py-2.5 text-left flex items-center justify-between gap-3 transition-colors ${
                    isSelected ? 'bg-[#0F4C5C]/8 text-slate-900' : 'hover:bg-slate-50 text-slate-800'
                  }`}
                >
                  <span className="flex items-center gap-3 min-w-0">
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        isSelected ? 'text-[#0F4C5C]' : 'text-slate-400'
                      }`}
                    />
                    <span className="min-w-0">
                      <span className="block text-sm font-medium truncate">{item.title}</span>
                      <span className="block text-xs text-slate-500 truncate">{item.subtitle}</span>
                    </span>
                  </span>
                  <span className="flex items-center gap-2 shrink-0 text-[11px] font-mono text-slate-400">
                    <span className="hidden sm:inline">{item.group}</span>
                    {isSelected && <CornerDownLeft className="h-3.5 w-3.5 text-[#0F4C5C]" />}
                  </span>
                </button>
              );
            })
          )}
        </div>

        <div className="px-4 py-2 bg-[#F8FAFC] border-t border-[#DFE4EA] flex items-center justify-between text-[11px] text-slate-500 font-mono">
          <span>Use ↑ ↓ to navigate · Enter to open · Esc to close</span>
          <span className="tabular-nums">{allItems.length} indexed records</span>
        </div>
      </div>
    </div>
  );
}
