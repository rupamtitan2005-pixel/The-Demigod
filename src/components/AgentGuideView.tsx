import { ArrowRight, CheckCircle2, Circle } from 'lucide-react';
import type { NavSection, OsintTab } from '../types/intel';

interface AgentGuideViewProps {
  completedSteps: string[];
  onToggleStep: (stepId: string) => void;
  onNavigate: (section: NavSection, tab?: OsintTab) => void;
  onResetWorkspace: () => void;
}

const GUIDE_STEPS: Array<{
  id: string;
  title: string;
  summary: string;
  details: string;
  section: NavSection;
  tab?: OsintTab;
  actionLabel: string;
}> = [
  {
    id: 'guide-1',
    title: '01. Establish a Case Dossier',
    summary: 'Every collection item—satellite pins, sources, news clips, and notes—rolls up into a numbered case.',
    details:
      'Use New Case in the top bar to assign a region, priority, and executive summary. Export Markdown or JSON packages at any time to share offline briefs with partner teams.',
    section: 'cases',
    actionLabel: 'Open Cases',
  },
  {
    id: 'guide-2',
    title: '02. Collect Satellite Imagery & Map Pins',
    summary: 'Switch between Hybrid, Satellite, Terrain, and Roadmap layers to inspect sites and log coordinates.',
    details:
      'Search locations with autocomplete, enable Drop Pin to capture exact Lat/Lng + DMS + Grid references from the imagery, and add radius AOIs or corridor overlays to mark patrol or transit zones.',
    section: 'maps',
    actionLabel: 'Open Satellite & Maps',
  },
  {
    id: 'guide-3',
    title: '03. Run Grounded Live News Sweeps',
    summary: 'Gather verifiable open-source reporting with clickable citations directly attached.',
    details:
      'Combine a specific keyword with a geographic region and analytical lens (e.g., Maritime & Logistics). Review cited links before saving the dispatch to your case timeline.',
    section: 'news',
    actionLabel: 'Open Live News',
  },
  {
    id: 'guide-4',
    title: '04. Grade Human Sources & Run Technical OSINT',
    summary: 'Separate source reliability (A–F) from individual report credibility (1–6).',
    details:
      'Use the NATO Admiralty Matrix for every HUMINT debrief, inspect raw email headers locally for SPF/DKIM/DMARC verdicts and IP hops, and map key relationships in the Entity Link Graph.',
    section: 'osint',
    tab: 'admiralty',
    actionLabel: 'Open OSINT & HUMINT',
  },
  {
    id: 'guide-5',
    title: '05. Coordinate via Agency Comms',
    summary: 'Post Routine, Priority, or Flash dispatches with linked cases and map pins.',
    details:
      'Create dedicated operational channels for active investigations, reply inline to keep verification threads traceable, and avoid circulating single-source claims as confirmed facts.',
    section: 'comms',
    actionLabel: 'Open Comms',
  },
];

export function AgentGuideView({
  completedSteps,
  onToggleStep,
  onNavigate,
  onResetWorkspace,
}: AgentGuideViewProps) {
  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-8">
      <div className="pb-5 border-b border-[#E2E6EA] flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F172A]">
            New Agent Orientation &amp; Field Guide
          </h1>
          <p className="text-sm text-slate-600">
            Standard workflow for new researchers, analysts, and field agents using Meridian Desk.
          </p>
        </div>
        <span className="font-mono text-xs text-slate-500 tabular-nums shrink-0">
          {completedSteps.length} / {GUIDE_STEPS.length} completed
        </span>
      </div>

      <div className="divide-y divide-[#E2E6EA] bg-white border border-[#E2E6EA] rounded-lg overflow-hidden">
        {GUIDE_STEPS.map((step) => {
          const done = completedSteps.includes(step.id);
          return (
            <div key={step.id} className="p-5 sm:p-6 flex items-start gap-4">
              <button
                type="button"
                onClick={() => onToggleStep(step.id)}
                aria-label={done ? `Mark ${step.title} incomplete` : `Mark ${step.title} complete`}
                className="mt-0.5 text-[#0F4C5C] shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F4C5C] rounded-full"
              >
                {done ? (
                  <CheckCircle2 className="h-5 w-5" />
                ) : (
                  <Circle className="h-5 w-5 text-slate-300 hover:text-[#0F4C5C]" />
                )}
              </button>
              <div className="flex-1 space-y-1.5 min-w-0">
                <h2
                  className={`font-display text-base font-semibold ${
                    done ? 'text-slate-500 line-through' : 'text-slate-900'
                  }`}
                >
                  {step.title}
                </h2>
                <p className="text-sm font-medium text-slate-700">{step.summary}</p>
                <p className="text-xs text-slate-600 leading-relaxed">{step.details}</p>
                <div className="pt-1.5">
                  <button
                    type="button"
                    onClick={() => onNavigate(step.section, step.tab)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#0F4C5C] hover:underline"
                  >
                    {step.actionLabel}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Concise Analytical Discipline Notes */}
      <section className="bg-white border border-[#E2E6EA] rounded-lg p-6 space-y-3">
        <h2 className="font-display text-sm font-semibold text-slate-900">
          Operational &amp; Research Standards
        </h2>
        <ul className="space-y-2 text-xs text-slate-600 leading-relaxed list-disc pl-4">
          <li>
            Always distinguish between <strong className="text-slate-900">raw observation</strong>,{' '}
            <strong className="text-slate-900">source claim</strong>, and{' '}
            <strong className="text-slate-900">analyst assessment</strong> in case notes.
          </li>
          <li>
            Use two independent sources or direct imagery verification before upgrading a HUMINT
            report to credibility grade 1 (Confirmed).
          </li>
          <li>
            Keep email header analysis and sensitive drafts local—the Header Forensics and Geo &amp;
            Bearing tools run entirely in your browser.
          </li>
        </ul>
        <div className="pt-3 border-t border-[#E2E6EA] flex items-center justify-between gap-4">
          <p className="text-xs text-slate-500">
            Workspace changes are saved automatically in this browser.
          </p>
          <button
            type="button"
            onClick={onResetWorkspace}
            className="text-xs font-medium text-slate-600 hover:text-red-700 underline whitespace-nowrap"
          >
            Reset sample workspace
          </button>
        </div>
      </section>
    </div>
  );
}
