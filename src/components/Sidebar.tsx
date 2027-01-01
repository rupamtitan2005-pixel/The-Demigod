import { useState } from 'react';
import {
  AlertTriangle,
  Archive,
  BookOpen,
  CalendarClock,
  Compass,
  Crown,
  Eye,
  FileBarChart2,
  FolderOpen,
  GitBranch,
  GitFork,
  Globe2,
  Languages,
  LayoutDashboard,
  Lock,
  Maximize2,
  Network,
  Newspaper,
  Radar,
  Scale,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Video,
  X,
} from 'lucide-react';
import type { LabTab, NavSection, OsintTab } from '../types/intel';
import { getAgentById, CURRENT_AGENT_ID } from '../data/seedData';
import { Avatar } from './Avatar';
import { MeridianLogo, MeridianObservatoryModal } from './MeridianLogo';

interface SidebarProps {
  activeSection: NavSection;
  activeOsintTab: OsintTab;
  activeLabTab: LabTab;
  onSelect: (section: NavSection, opts?: { osintTab?: OsintTab; labTab?: LabTab }) => void;
  activeCaseCount: number;
  countryCount: number;
  pinCount: number;
  pendingApprovalCount: number;
  activeWarningCount?: number;
  isOwner: boolean;
  ownerEmail: string;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

interface NavItem {
  key: string;
  section: NavSection;
  osintTab?: OsintTab;
  labTab?: LabTab;
  code?: string;
  label: string;
  icon: typeof LayoutDashboard;
}

interface NavGroup {
  heading: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    heading: 'Strategic Research Desk',
    items: [
      { key: '01', code: '01', section: 'overview', label: 'Command Dashboard', icon: LayoutDashboard },
      { key: '02', code: '02', section: 'osint', osintTab: 'admiralty', label: 'OSINT Centre', icon: Radar },
      { key: '03', code: '03', section: 'maps', label: 'GEOINT Laboratory', icon: Compass },
      { key: '03b', code: '03b', section: 'gods-eye', label: "God's Eye View", icon: Eye },
      { key: '04', code: '04', section: 'countries', label: 'Country Intelligence', icon: Globe2 },
      { key: '05', code: '05', section: 'analysis', labTab: 'engine', label: 'Analysis Engine', icon: Scale },
      { key: '05b', section: 'analysis', labTab: 'ach', label: 'ACH & Bayesian', icon: Scale },
      { key: '05c', section: 'analysis', labTab: 'causal', label: 'Causal Analysis', icon: GitBranch },
      { key: '05d', section: 'analysis', labTab: 'conclusions', label: 'Evidence Conclusions', icon: GitBranch },
      { key: '06', code: '06', section: 'analysis', labTab: 'risk', label: 'Network Analysis', icon: Network },
      { key: '07', code: '07', section: 'analysis', labTab: 'scenarios', label: 'Forecasting', icon: TrendingUp },
      { key: '08', code: '08', section: 'osint', osintTab: 'graph', label: 'Knowledge Graph', icon: GitFork },
      { key: '09', code: '09', section: 'library', label: 'Research Archive', icon: Archive },
      { key: '10', code: '10', section: 'reports', label: 'Report Studio', icon: FileBarChart2 },
      { key: '11', code: '11', section: 'warnings', label: 'Early Warning', icon: AlertTriangle },
      { key: '12', code: '12', section: 'directorate', label: 'AI Directorate', icon: Sparkles },
    ],
  },
  {
    heading: 'Communications',
    items: [
      { key: 'chat', section: 'chat', label: 'Encrypted Live Chat', icon: Lock },
      { key: 'video', section: 'video', label: 'Video & Voice', icon: Video },
      { key: 'translate', section: 'translate', label: 'Live Translator', icon: Languages },
    ],
  },
  {
    heading: 'Operations',
    items: [
      { key: 'intels', section: 'intels', label: 'Intels', icon: Radar },
      { key: 'news', section: 'news', label: 'Live News', icon: Newspaper },
      { key: 'timeline', section: 'timeline', label: 'Timeline Engine', icon: CalendarClock },
      { key: 'cases', section: 'cases', label: 'Cases', icon: FolderOpen },
      { key: 'club', section: 'club', label: 'Users & Owner Club', icon: Crown },
      { key: 'approvals', section: 'approvals', label: 'Owner Approvals', icon: ShieldCheck },
      { key: 'guide', section: 'guide', label: 'Agent Guide', icon: BookOpen },
    ],
  },
];

function isItemActive(
  item: NavItem,
  activeSection: NavSection,
  activeOsintTab: OsintTab,
  activeLabTab: LabTab
): boolean {
  if (activeSection !== item.section) return false;
  if (item.section === 'osint') {
    if (item.osintTab === 'graph') return activeOsintTab === 'graph';
    return activeOsintTab !== 'graph';
  }
  if (item.section === 'analysis') {
    if (item.labTab === 'ach') return activeLabTab === 'ach';
    if (item.labTab === 'causal') return activeLabTab === 'causal';
    if (item.labTab === 'conclusions') return activeLabTab === 'conclusions';
    if (item.labTab === 'risk') return activeLabTab === 'risk';
    if (item.labTab === 'scenarios') return activeLabTab === 'scenarios';
    return (
      activeLabTab !== 'risk' &&
      activeLabTab !== 'scenarios' &&
      activeLabTab !== 'ach' &&
      activeLabTab !== 'causal' &&
      activeLabTab !== 'conclusions'
    );
  }
  return true;
}

export function Sidebar({
  activeSection,
  activeOsintTab,
  activeLabTab,
  onSelect,
  activeCaseCount,
  countryCount,
  pinCount,
  pendingApprovalCount,
  activeWarningCount = 0,
  isOwner,
  ownerEmail,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const currentAgent = getAgentById(CURRENT_AGENT_ID);
  const [observatoryOpen, setObservatoryOpen] = useState(false);

  const navContent = (
    <div className="flex h-full flex-col bg-[#0B1220] text-slate-200 border-r border-[#1E293B] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      <div className="relative px-4 py-4 border-b border-[#1E293B] shrink-0">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <MeridianLogo
              className="h-16 w-16"
              depthScale={1.15}
              label="Meridian Desk 3D mark"
              showTooltip
              onOpenObservatory={() => setObservatoryOpen(true)}
            />
            <button
              type="button"
              onClick={() => {
                onSelect('overview');
                onCloseMobile();
              }}
              className="group flex flex-col items-start leading-none text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 rounded-md py-1"
            >
              <span className="font-display text-[17px] font-bold tracking-tight text-white group-hover:text-teal-300 transition-colors">
                Meridian
              </span>
              <span className="mt-1 font-display text-[13px] font-medium text-slate-300">
                Desk
              </span>
              <span className="mt-1.5 font-mono text-[9.5px] tracking-wider text-teal-300/80">
                Strategic Research
              </span>
            </button>
          </div>

          <div className="flex flex-col items-end gap-1">
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close navigation menu"
              className="lg:hidden p-1.5 text-slate-400 hover:text-white rounded-md"
            >
              <X className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={() => setObservatoryOpen(true)}
              title="Open Interactive 3D Meridian Observatory"
              aria-label="Open Interactive 3D Meridian Observatory"
              className="p-1.5 rounded-md border border-[#1E293B] bg-[#101A2C] hover:bg-[#192842] text-slate-400 hover:text-teal-300 transition-colors"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      <nav
        aria-label="Workspace navigation"
        className="flex-1 overflow-y-auto rail-scroll px-3 py-4 space-y-5"
      >
        {NAV_GROUPS.map((group) => (
          <div key={group.heading} className="space-y-0.5">
            <p className="px-3 pb-1.5 text-[11px] font-medium tracking-wide text-slate-500">
              {group.heading}
            </p>
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = isItemActive(item, activeSection, activeOsintTab, activeLabTab);
              const count =
                item.section === 'cases'
                  ? activeCaseCount
                  : item.section === 'maps'
                  ? pinCount
                  : item.section === 'countries'
                  ? countryCount
                  : item.section === 'approvals'
                  ? pendingApprovalCount
                  : item.section === 'warnings'
                  ? activeWarningCount
                  : null;
              const isAlertBadge =
                (item.section === 'approvals' && pendingApprovalCount > 0) ||
                (item.section === 'warnings' && activeWarningCount > 0);

              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    onSelect(item.section, {
                      osintTab: item.osintTab,
                      labTab: item.labTab,
                    });
                    onCloseMobile();
                  }}
                  aria-current={active ? 'page' : undefined}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg text-[12.5px] font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 ${
                    active
                      ? 'bg-[#173042] text-white'
                      : 'text-slate-300/85 hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        active ? 'text-teal-300' : 'text-slate-400'
                      }`}
                    />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {count !== null && (
                    <span
                      className={`text-[11px] font-mono tabular-nums ${
                        isAlertBadge
                          ? 'px-1.5 py-0.5 rounded-full bg-amber-500 text-[#0B1220] font-bold leading-none'
                          : active
                          ? 'text-teal-200'
                          : 'text-slate-500'
                      }`}
                    >
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="p-4 border-t border-[#1E293B] bg-[#0D1526] shrink-0">
        <div className="flex items-center gap-3">
          <Avatar agent={currentAgent} size="md" darkSurface />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-white truncate">{currentAgent.name}</p>
            <p className="text-[11px] text-slate-400 truncate">
              {isOwner ? `Owner · ${ownerEmail}` : currentAgent.unit}
            </p>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block w-60 shrink-0 h-full">{navContent}</aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-[#0B1220]/65"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 w-64 max-w-[82vw] h-full shadow-2xl">{navContent}</div>
        </div>
      )}

      <MeridianObservatoryModal
        open={observatoryOpen}
        onClose={() => setObservatoryOpen(false)}
        onNavigate={(section) => {
          onSelect(section);
          onCloseMobile();
        }}
      />
    </>
  );
}
