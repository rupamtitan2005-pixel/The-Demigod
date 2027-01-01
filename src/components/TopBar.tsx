import { useEffect, useState, type ReactNode } from 'react';
import { Lock, Menu, Plus, Search } from 'lucide-react';
import type { IntelCase, LabTab, NavSection, OsintTab } from '../types/intel';
import { formatIstClock } from '../utils/time';
import { PWAInstallButton } from './PWAInstallButton';

interface TopBarProps {
  activeSection: NavSection;
  activeOsintTab: OsintTab;
  activeLabTab: LabTab;
  activeCase?: IntelCase;
  cloudControl?: ReactNode;
  onOpenMobile: () => void;
  onNewCase: () => void;
  onOpenSearch: () => void;
  onGoToSection: (section: NavSection) => void;
}

const SECTION_TITLES: Record<NavSection, string> = {
  overview: 'Command Dashboard',
  osint: 'OSINT Centre',
  maps: 'GEOINT Laboratory',
  'gods-eye': "God's Eye View",
  countries: 'Country Intelligence',
  analysis: 'Analysis Engine',
  library: 'Research Archive',
  reports: 'Report Studio',
  warnings: 'Early Warning',
  directorate: 'AI Directorate',
  news: 'Live News',
  intels: 'Intels',
  timeline: 'Timeline Engine',
  cases: 'Cases',
  video: 'Video & Voice',
  translate: 'Live Translator',
  chat: 'Agent Chat',
  club: 'Users & Owner Club',
  approvals: 'Owner Approvals',
  guide: 'Agent Guide',
};

function resolveTopTitle(section: NavSection, osintTab: OsintTab, labTab: LabTab): string {
  if (section === 'osint' && osintTab === 'graph') return 'Knowledge Graph';
  if (section === 'analysis' && labTab === 'ach') return 'ACH & Bayesian Matrix';
  if (section === 'analysis' && labTab === 'causal') return 'Causal Analysis';
  if (section === 'analysis' && labTab === 'conclusions') return 'Evidence Conclusions';
  if (section === 'analysis' && labTab === 'risk') return 'Network Analysis';
  if (section === 'analysis' && labTab === 'scenarios') return 'Forecasting';
  return SECTION_TITLES[section];
}

export function TopBar({
  activeSection,
  activeOsintTab,
  activeLabTab,
  activeCase,
  cloudControl,
  onOpenMobile,
  onNewCase,
  onOpenSearch,
  onGoToSection,
}: TopBarProps) {
  const [istTime, setIstTime] = useState(() => formatIstClock(new Date(), true));

  useEffect(() => {
    const id = window.setInterval(() => setIstTime(formatIstClock(new Date(), true)), 1000);
    return () => window.clearInterval(id);
  }, []);

  return (
    <header className="min-h-16 pt-[env(safe-area-inset-top)] bg-white border-b border-[#DFE4EA] px-[max(1rem,env(safe-area-inset-left))] sm:px-6 flex items-center justify-between gap-2 sm:gap-3 shrink-0">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobile}
          aria-label="Open navigation menu"
          className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C5C]"
        >
          <Menu className="h-5 w-5" />
        </button>

        <div className="flex items-center gap-2 text-sm min-w-0 flex-1">
          <span className="font-display font-semibold text-slate-900 truncate sm:overflow-visible sm:whitespace-nowrap sm:shrink-0">
            {resolveTopTitle(activeSection, activeOsintTab, activeLabTab)}
          </span>
          {activeCase && (
            <>
              <span className="text-slate-300 hidden md:inline shrink-0" aria-hidden="true">
                /
              </span>
              <button
                type="button"
                onClick={() => onGoToSection('cases')}
                className="hidden md:inline text-slate-500 hover:text-slate-900 truncate max-w-[130px] xl:max-w-[190px] transition-colors text-xs"
                title={`${activeCase.code} ${activeCase.title}`}
              >
                <span className="font-mono text-slate-700 tabular-nums">{activeCase.code}</span>{' '}
                {activeCase.title}
              </button>
            </>
          )}
        </div>
      </div>

      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        <span
          data-testid="topbar-ist-clock"
          className="hidden xl:inline-flex items-center font-mono text-xs text-slate-500 tabular-nums pr-2 mr-1 border-r border-[#DFE4EA] whitespace-nowrap"
          title="Current India Standard Time (24-Hour IST)"
        >
          {istTime}
        </span>

        <button
          type="button"
          onClick={onOpenSearch}
          aria-label="Search dossiers, cases, and atlas pins"
          className="inline-flex items-center gap-2 px-2 sm:px-3 py-2 rounded-lg border border-[#DFE4EA] bg-[#F8FAFC] hover:bg-slate-100 text-slate-600 hover:text-slate-900 text-xs transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C5C]"
        >
          <Search className="h-3.5 w-3.5 text-slate-500" />
          <span className="hidden sm:inline">Search</span>
          <span className="hidden lg:inline font-mono text-[10px] text-slate-400">Ctrl K</span>
        </button>

        <button
          type="button"
          onClick={() => onGoToSection('chat')}
          aria-label="Open Encrypted Live Chat"
          className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-2 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C5C] ${
            activeSection === 'chat'
              ? 'bg-[#0F4C5C] text-white border-[#0F4C5C]'
              : 'border-[#0F4C5C]/30 bg-[#0F4C5C]/5 hover:bg-[#0F4C5C]/10 text-[#0F4C5C]'
          }`}
          title="Encrypted Live Chat & Custom Rooms"
        >
          <Lock className={`h-3.5 w-3.5 ${activeSection === 'chat' ? 'text-teal-300' : 'text-[#0F4C5C]'}`} />
          <span className="hidden sm:inline">Encrypted Chat</span>
        </button>

        <PWAInstallButton />

        {cloudControl}

        <button
          type="button"
          onClick={onNewCase}
          className="inline-flex items-center gap-1.5 px-2.5 sm:px-4 py-2 rounded-lg bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#0F4C5C]"
        >
          <Plus className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">New Case</span>
        </button>
      </div>
    </header>
  );
}
