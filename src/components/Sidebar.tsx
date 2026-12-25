import {
  Archive,
  BookOpen,
  CalendarClock,
  Compass,
  FileBarChart2,
  FolderOpen,
  Globe2,
  LayoutDashboard,
  MessageSquare,
  Newspaper,
  Radar,
  Scale,
  X,
} from 'lucide-react';
import type { NavSection } from '../types/intel';
import { getAgentById, CURRENT_AGENT_ID } from '../data/seedData';
import { Avatar } from './Avatar';

interface SidebarProps {
  activeSection: NavSection;
  onSelect: (section: NavSection) => void;
  activeCaseCount: number;
  countryCount: number;
  pinCount: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

interface NavItem {
  id: NavSection;
  label: string;
  icon: typeof LayoutDashboard;
}

interface NavGroup {
  heading: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    heading: 'Command',
    items: [
      { id: 'overview', label: 'Command Center', icon: LayoutDashboard },
      { id: 'countries', label: 'Country Profiles', icon: Globe2 },
      { id: 'library', label: 'Research Library', icon: Archive },
    ],
  },
  {
    heading: 'Atlas & Analysis',
    items: [
      { id: 'maps', label: 'Satellite & Atlas', icon: Compass },
      { id: 'analysis', label: 'Analysis Lab', icon: Scale },
      { id: 'timeline', label: 'Timeline Engine', icon: CalendarClock },
      { id: 'reports', label: 'Report Studio', icon: FileBarChart2 },
    ],
  },
  {
    heading: 'Operations',
    items: [
      { id: 'news', label: 'Live News', icon: Newspaper },
      { id: 'osint', label: 'OSINT & HUMINT', icon: Radar },
      { id: 'cases', label: 'Cases', icon: FolderOpen },
      { id: 'comms', label: 'Agency Comms', icon: MessageSquare },
      { id: 'guide', label: 'Agent Guide', icon: BookOpen },
    ],
  },
];

export function Sidebar({
  activeSection,
  onSelect,
  activeCaseCount,
  countryCount,
  pinCount,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const currentAgent = getAgentById(CURRENT_AGENT_ID);

  const navContent = (
    <div className="flex h-full flex-col bg-white border-r border-[#E2E6EA]">
      <div className="flex items-center justify-between px-5 h-16 border-b border-[#E2E6EA] shrink-0">
        <button
          type="button"
          onClick={() => {
            onSelect('overview');
            onCloseMobile();
          }}
          className="font-display text-lg font-bold tracking-tight text-[#0F172A] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C5C] rounded"
        >
          Meridian Desk
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden p-1.5 text-slate-500 hover:text-slate-900 rounded-md"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav aria-label="Workspace navigation" className="flex-1 overflow-y-auto desk-scroll px-3 py-4 space-y-5">
        {NAV_GROUPS.map((group) => (
          <div key={group.heading} className="space-y-1">
            <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              {group.heading}
            </p>
            {group.items.map((item) => {
              const Icon = item.icon;
              const active = activeSection === item.id;
              const count =
                item.id === 'cases'
                  ? activeCaseCount
                  : item.id === 'maps'
                  ? pinCount
                  : item.id === 'countries'
                  ? countryCount
                  : null;

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onSelect(item.id);
                    onCloseMobile();
                  }}
                  aria-current={active ? 'page' : undefined}
                  className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C5C] ${
                    active
                      ? 'bg-[#0F4C5C]/10 text-[#0F4C5C]'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {count !== null && (
                    <span
                      className={`text-xs font-mono tabular-nums ${
                        active ? 'text-[#0F4C5C]' : 'text-slate-400'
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

      <div className="p-4 border-t border-[#E2E6EA] shrink-0">
        <div className="flex items-center gap-3">
          <Avatar agent={currentAgent} size="md" />
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-900 truncate">{currentAgent.name}</p>
            <p className="text-xs text-slate-500 truncate">{currentAgent.unit}</p>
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
            className="fixed inset-0 bg-slate-900/40"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <div className="relative z-10 w-64 max-w-[80vw] h-full shadow-xl">{navContent}</div>
        </div>
      )}
    </>
  );
}
