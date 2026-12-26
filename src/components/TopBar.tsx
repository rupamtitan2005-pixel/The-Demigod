import { useEffect, useState } from 'react';
import { Languages, Menu, Plus, Search, Video } from 'lucide-react';
import type { IntelCase, LabTab, NavSection, OsintTab } from '../types/intel';
import { PWAInstallButton } from './PWAInstallButton';
import type { CommsHubTab } from './LiveCommsModal';

interface TopBarProps {
  activeSection: NavSection;
  activeOsintTab: OsintTab;
  activeLabTab: LabTab;
  activeCase?: IntelCase;
  onOpenMobile: () => void;
  onNewCase: () => void;
  onOpenSearch: () => void;
  onOpenComms: (tab: CommsHubTab) => void;
  onGoToSection: (section: NavSection) => void;
}

const SECTION_TITLES: Record<NavSection, string> = {
  overview: 'Command Dashboard',
  osint: 'OSINT Centre',
  maps: 'GEOINT Laboratory',
  countries: 'Country Intelligence',
  analysis: 'Analysis Centre',
  library: 'Research Archive',
  reports: 'Report Studio',
  news: 'Live News',
  timeline: 'Timeline Engine',
  cases: 'Cases',
  guide: 'Agent Guide',
};

function resolveTopTitle(section: NavSection, osintTab: OsintTab, labTab: LabTab): string {
  if (section === 'osint' && osintTab === 'graph') return 'Knowledge Graph';
  if (section === 'analysis' && labTab === 'risk') return 'Network Analysis';
  if (section === 'analysis' && labTab === 'scenarios') return 'Forecasting';
  return SECTION_TITLES[section];
}

function formatZuluTime(now: Date): string {
  const hh = String(now.getUTCHours()).padStart(2, '0');
  const mm = String(now.getUTCMinutes()).padStart(2, '0');
  const ss = String(now.getUTCSeconds()).padStart(2, '0');
  return `${hh}:${mm}:${ss}Z`;
}

export function TopBar({
  activeSection,
  activeOsintTab,
  activeLabTab,
  activeCase,
  onOpenMobile,
  onNewCase,
  onOpenSearch,
  onOpenComms,
  onGoToSection,
}: TopBarProps) {
  const [zulu, setZulu] = useState(() => formatZuluTime(new Date()));

  useEffect(() => {
    const id = window.setInterval(() => setZulu(formatZuluTime(new Date())), 1000);
    return () => window.clearInterval(id);
  }, []);

  return (
    <header className="h-16 bg-white border-b border-[#DFE4EA] px-4 sm:px-6 flex items-center justify-between gap-3 shrink-0">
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
          <span className="font-display font-semibold text-slate-900 truncate">
            {resolveTopTitle(activeSection, activeOsintTab, activeLabTab)}
          </span>
          {activeCase && (
            <>
              <span className="text-slate-300 hidden md:inline" aria-hidden="true">
                /
              </span>
              <button
                type="button"
                onClick={() => onGoToSection('cases')}
                className="hidden md:inline text-slate-500 hover:text-slate-900 truncate max-w-[180px] xl:max-w-[300px] transition-colors text-xs"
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
          className="hidden xl:inline-flex items-center font-mono text-xs text-slate-500 tabular-nums pr-2 mr-1 border-r border-[#DFE4EA] whitespace-nowrap"
          title="Current Coordinated Universal Time (Zulu)"
        >
          {zulu}
        </span>

        <button
          type="button"
          onClick={() => onOpenComms('video')}
          aria-label="Open voice call and video conference hub"
          title="Call & Video Conference"
          className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-2 rounded-lg border border-[#DFE4EA] bg-[#F8FAFC] hover:bg-slate-100 text-slate-700 hover:text-slate-900 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C5C]"
        >
          <Video className="h-3.5 w-3.5 text-[#0F4C5C]" />
          <span className="hidden md:inline">Call / Video</span>
        </button>

        <button
          type="button"
          onClick={() => onOpenComms('translate')}
          aria-label="Open live voice and text translator"
          title="Live Translate"
          className="inline-flex items-center gap-1.5 px-2 sm:px-2.5 py-2 rounded-lg border border-[#DFE4EA] bg-[#F8FAFC] hover:bg-slate-100 text-slate-700 hover:text-slate-900 text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C5C]"
        >
          <Languages className="h-3.5 w-3.5 text-[#0F4C5C]" />
          <span className="hidden xl:inline">Translate</span>
        </button>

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

        <PWAInstallButton />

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
