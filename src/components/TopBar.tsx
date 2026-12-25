import { Menu, Plus } from 'lucide-react';
import type { IntelCase, NavSection } from '../types/intel';

interface TopBarProps {
  activeSection: NavSection;
  activeCase?: IntelCase;
  onOpenMobile: () => void;
  onNewCase: () => void;
  onGoToSection: (section: NavSection) => void;
}

const SECTION_TITLES: Record<NavSection, string> = {
  overview: 'Command Center',
  countries: 'Country Profiles',
  library: 'Research Library',
  maps: 'Satellite & Atlas',
  analysis: 'Analysis Lab',
  timeline: 'Timeline Engine',
  reports: 'Report Studio',
  news: 'Live News',
  osint: 'OSINT & HUMINT',
  cases: 'Cases',
  comms: 'Agency Comms',
  guide: 'Agent Guide',
};

export function TopBar({
  activeSection,
  activeCase,
  onOpenMobile,
  onNewCase,
  onGoToSection,
}: TopBarProps) {
  return (
    <header className="h-16 bg-white border-b border-[#E2E6EA] px-4 sm:px-6 flex items-center justify-between gap-4 shrink-0">
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobile}
          aria-label="Open navigation menu"
          className="lg:hidden p-2 -ml-2 text-slate-600 hover:text-slate-900 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C5C]"
        >
          <Menu className="h-5 w-5" />
        </button>

        <div className="flex items-center gap-2 text-sm min-w-0">
          <span className="font-display font-semibold text-slate-900 whitespace-nowrap shrink-0">
            {SECTION_TITLES[activeSection]}
          </span>
          {activeCase && (
            <>
              <span className="text-slate-300 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <button
                type="button"
                onClick={() => onGoToSection('cases')}
                className="hidden sm:inline text-slate-500 hover:text-slate-900 truncate max-w-[260px] md:max-w-[380px] transition-colors"
                title={`${activeCase.code} ${activeCase.title}`}
              >
                <span className="font-mono text-xs tabular-nums">{activeCase.code}</span>{' '}
                {activeCase.title}
              </button>
            </>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={onNewCase}
        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[#0F4C5C]"
      >
        <Plus className="h-4 w-4" />
        New Case
      </button>
    </header>
  );
}
