import { useMemo, useState } from 'react';
import {
  Archive,
  ArrowRight,
  Bell,
  BookOpen,
  CalendarClock,
  Check,
  Compass,
  FileBarChart2,
  GitFork,
  Globe2,
  LayoutDashboard,
  MapPin,
  Network,
  Newspaper,
  Plus,
  Radar,
  Scale,
  Search,
  Star,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import type { LabTab, NavSection, OsintTab, WorkspaceState } from '../types/intel';
import { nowIstDate } from '../utils/time';
import { DonutArcGauge, WorldCoordinatePlot } from './ExecutiveGraphics';
import { MeridianLogo, MeridianObservatoryModal } from './MeridianLogo';

interface OverviewViewProps {
  state: WorkspaceState;
  onNavigate: (section: NavSection, opts?: { osintTab?: OsintTab; labTab?: LabTab }) => void;
  onSelectCase: (caseId: string) => void;
  onSelectCountry: (countryId: string) => void;
  onJumpToMap: (lat: number, lng: number, label: string) => void;
  onOpenSearch: () => void;
  onSelectInvestigation?: (id: string) => void;
  onOpenReportForInvestigation?: (invId: string) => void;
  onAckAlert: (alertId: string) => void;
  onDeleteAlert: (alertId: string) => void;
  onToggleTask: (taskId: string) => void;
  onAddTask: (title: string, dueDate: string) => void;
  onDeleteTask: (taskId: string) => void;
}

const TOTAL_GUIDE_STEPS = 5;
const TOTAL_PARAMETERS = 15;

const DESK_MODULES: Array<{
  num: string;
  title: string;
  subtitle: string;
  section: NavSection;
  osintTab?: OsintTab;
  labTab?: LabTab;
  icon: typeof LayoutDashboard;
}> = [
  { num: '01', title: 'Command Dashboard', subtitle: 'Briefings and activity', section: 'overview', icon: LayoutDashboard },
  { num: '02', title: 'OSINT Centre', subtitle: 'Sources and collection', section: 'osint', osintTab: 'admiralty', icon: Radar },
  { num: '03', title: 'GEOINT Laboratory', subtitle: 'Maps, 3D tilt & Google Earth', section: 'maps', icon: Compass },
  { num: '04', title: 'Country Intelligence', subtitle: 'Dossiers and comparison', section: 'countries', icon: Globe2 },
  { num: '05', title: 'Analysis Engine', subtitle: 'Evidence & structured hypotheses', section: 'analysis', labTab: 'engine', icon: Scale },
  { num: '06', title: 'Network Analysis', subtitle: 'Relationships and dependencies', section: 'analysis', labTab: 'risk', icon: Network },
  { num: '07', title: 'Forecasting', subtitle: 'Scenarios and indicators', section: 'analysis', labTab: 'scenarios', icon: TrendingUp },
  { num: '08', title: 'Knowledge Graph', subtitle: 'Connected research', section: 'osint', osintTab: 'graph', icon: GitFork },
  { num: '09', title: 'Research Archive', subtitle: 'Notes and documents', section: 'library', icon: Archive },
  { num: '10', title: 'Report Studio', subtitle: 'Professional publications', section: 'reports', icon: FileBarChart2 },
];

export function OverviewView({
  state,
  onNavigate,
  onSelectCase,
  onSelectCountry,
  onJumpToMap,
  onOpenSearch,
  onSelectInvestigation,
  onOpenReportForInvestigation,
  onAckAlert,
  onDeleteAlert,
  onToggleTask,
  onAddTask,
  onDeleteTask,
}: OverviewViewProps) {
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDue, setTaskDue] = useState('2026-12-31');
  const [observatoryOpen, setObservatoryOpen] = useState(false);

  const activeCases = state.cases.filter((c) => c.status !== 'Archived');
  const watchedCountries = state.countries.filter((c) => c.watched);
  const openAlerts = state.alerts.filter((a) => !a.acknowledged);
  const completedCount = state.completedGuideSteps.length;
  const guidePct = Math.round(
    (Math.min(completedCount, TOTAL_GUIDE_STEPS) / TOTAL_GUIDE_STEPS) * 100
  );

  const completedCountries = state.countries.filter((c) => c.researchStatus === 'Completed').length;
  const activeCountries = state.countries.filter((c) => c.researchStatus === 'Active').length;

  const countryCoverage = useMemo(() => {
    const map = new Map<string, number>();
    let totalFilled = 0;
    for (const c of state.countries) {
      const filled = Object.values(c.parameters).filter((p) => Boolean(p?.notes?.trim())).length;
      map.set(c.id, filled);
      totalFilled += filled;
    }
    const avg =
      state.countries.length > 0
        ? Math.round((totalFilled / state.countries.length) * 10) / 10
        : 0;
    return { map, avg };
  }, [state.countries]);

  const evidenceBreakdown = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of state.researchItems) {
      const key = item.evidenceClass;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const total = Math.max(state.researchItems.length, 1);
    const ordered = [
      { key: 'Verified fact', label: 'Verified Fact', color: 'bg-[#0F4C5C]' },
      { key: 'Multiple-source corroboration', label: 'Corroborated', color: 'bg-teal-600' },
      { key: 'Single-source reporting', label: 'Single Source', color: 'bg-amber-600' },
      { key: 'Analytical inference', label: 'Inference', color: 'bg-slate-500' },
    ];
    return ordered.map((entry) => {
      const value = counts.get(entry.key) ?? 0;
      return {
        ...entry,
        value,
        pct: Math.round((value / total) * 100),
      };
    });
  }, [state.researchItems]);

  const priorityBreakdown = useMemo(() => {
    const high = activeCases.filter((c) => c.priority === 'High').length;
    const elevated = activeCases.filter((c) => c.priority === 'Elevated').length;
    const routine = activeCases.filter((c) => c.priority === 'Routine').length;
    const total = Math.max(activeCases.length, 1);
    return [
      { label: 'High Priority', value: high, pct: Math.round((high / total) * 100), color: 'bg-red-700' },
      { label: 'Elevated', value: elevated, pct: Math.round((elevated / total) * 100), color: 'bg-amber-600' },
      { label: 'Routine', value: routine, pct: Math.round((routine / total) * 100), color: 'bg-[#0F4C5C]' },
    ];
  }, [activeCases]);

  const humintSummary = useMemo(() => {
    const reliable = state.humintSources.filter((s) => s.reliability === 'A' || s.reliability === 'B').length;
    const fairlyReliable = state.humintSources.filter((s) => s.reliability === 'C').length;
    const unverified = state.humintSources.length - reliable - fairlyReliable;
    const corroborated = state.humintSources.filter((s) => s.corroborationStatus === 'Corroborated').length;
    return { reliable, fairlyReliable, unverified, corroborated, total: state.humintSources.length };
  }, [state.humintSources]);

  const deskDateLabel = nowIstDate();

  const handleTaskSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    onAddTask(taskTitle.trim(), taskDue || '2026-12-31');
    setTaskTitle('');
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      {/* Authoritative Situation Room Masthead */}
      <section className="rounded-xl bg-[#0B1220] text-white border border-[#1E293B] desk-graticule overflow-hidden">
        <div className="px-6 py-6 sm:px-7 sm:py-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-3 max-w-2xl">
            <div className="space-y-1.5">
              <p className="font-mono text-[11px] tracking-wide text-teal-300 tabular-nums">
                Daily Desk Brief · {deskDateLabel} IST · Open-Source &amp; Field Research
              </p>
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-white">
                Intelligence Command Center
              </h1>
              <p className="text-sm text-slate-300 leading-relaxed">
                Consolidated watchlist monitoring, 15-parameter country coverage, active case
                posture, indicator alerts, and live satellite tasking across your dossiers.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0 pt-0.5">
              <button
                type="button"
                onClick={onOpenSearch}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-white/15 bg-white/[0.06] hover:bg-white/[0.12] text-white text-xs font-medium transition-colors whitespace-nowrap"
              >
                <Search className="h-3.5 w-3.5 text-teal-300" />
                Quick Search
              </button>
              <button
                type="button"
                onClick={() => onNavigate('news')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-white/15 bg-white/[0.06] hover:bg-white/[0.12] text-white text-xs font-medium transition-colors whitespace-nowrap"
              >
                <Newspaper className="h-3.5 w-3.5 text-teal-300" />
                Daily Briefing
              </button>
              <button
                type="button"
                onClick={() => onNavigate('maps')}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0F4C5C] hover:bg-[#146175] text-white text-xs font-medium transition-colors whitespace-nowrap"
              >
                Open Satellite Atlas
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="shrink-0 flex flex-col sm:flex-row items-center gap-4 lg:gap-5">
            <div className="flex flex-col items-center gap-2">
              <MeridianLogo
                className="h-36 w-36 sm:h-40 sm:w-40"
                depthScale={1.8}
                interactive
                showTooltip
                onOpenObservatory={() => setObservatoryOpen(true)}
              />
              <button
                type="button"
                onClick={() => setObservatoryOpen(true)}
                className="font-mono text-[10px] tracking-wide text-teal-300/90 hover:text-teal-200 underline-offset-2 hover:underline transition-colors"
              >
                Open 3D Observatory
              </button>
            </div>
            <div className="w-full sm:w-[240px] xl:w-[270px]">
              <WorldCoordinatePlot
                countries={state.countries}
                pins={state.pins}
                activeCountryId={watchedCountries[0]?.id ?? state.countries[0]?.id}
                caption="Tracked dossiers & GEOINT pins"
              />
            </div>
          </div>
        </div>

        <MeridianObservatoryModal
          open={observatoryOpen}
          onClose={() => setObservatoryOpen(false)}
          onNavigate={(section) => onNavigate(section)}
        />

        {/* Hairline masthead metric rail — live derived workspace totals */}
        <div className="grid grid-cols-2 lg:grid-cols-4 border-t border-[#1E293B] bg-[#0D1628]/85">
          <div className="px-6 py-4 border-b lg:border-b-0 border-r border-[#1E293B]">
            <p className="text-[11px] font-medium text-slate-400">Country Dossiers</p>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-semibold text-white tabular-nums">
                {state.countries.length}
              </span>
              <span className="text-[11px] font-mono text-teal-300 tabular-nums">
                avg {countryCoverage.avg}/{TOTAL_PARAMETERS}
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-slate-400">
              {activeCountries} active · {completedCountries} completed
            </p>
          </div>
          <div className="px-6 py-4 border-b lg:border-b-0 lg:border-r border-[#1E293B]">
            <p className="text-[11px] font-medium text-slate-400">Active Investigations</p>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-semibold text-white tabular-nums">
                {activeCases.length}
              </span>
              <span className="text-[11px] font-mono text-amber-300 tabular-nums">
                {openAlerts.length} open {openAlerts.length === 1 ? 'alert' : 'alerts'}
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-slate-400">
              {state.cases.filter((c) => c.priority === 'High').length} high priority
            </p>
          </div>
          <div className="px-6 py-4 border-r border-[#1E293B]">
            <p className="text-[11px] font-medium text-slate-400">Geospatial Collection</p>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-semibold text-white tabular-nums">
                {state.pins.length}
              </span>
              <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                {state.overlays.length} AOIs
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-slate-400">
              {state.humintSources.length} HUMINT sources logged
            </p>
          </div>
          <div className="px-6 py-4">
            <p className="text-[11px] font-medium text-slate-400">Evidence Archive</p>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="font-mono text-2xl font-semibold text-white tabular-nums">
                {state.researchItems.length}
              </span>
              <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                {state.timelineEvents.length} events
              </span>
            </div>
            <p className="mt-0.5 text-[11px] text-slate-400">
              {state.newsDispatches.length} saved dispatches
            </p>
          </div>
        </div>
      </section>

      {/* Strategic Research Desk — 01–10 Module Architecture Grid */}
      <section
        aria-label="Strategic Research Desk modules"
        className="rounded-xl bg-[#0B1220] border border-[#1E293B] p-5 sm:p-6 space-y-4"
      >
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="font-display text-sm sm:text-base font-semibold tracking-tight text-white">
              Strategic Research Desk
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Dark analytical dashboard, light research dossiers, interactive Google Earth maps, and printable reports.
            </p>
          </div>
          <span className="font-mono text-[11px] text-teal-300 tabular-nums">
            10 integrated modules
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
          {DESK_MODULES.map((mod) => {
            const Icon = mod.icon;
            return (
              <button
                key={mod.num}
                type="button"
                onClick={() => onNavigate(mod.section, { osintTab: mod.osintTab, labTab: mod.labTab })}
                className="group text-left rounded-lg bg-[#111A2E] hover:bg-[#17233B] border border-[#1E293B] hover:border-teal-400/50 p-3.5 transition-colors flex flex-col justify-between gap-3"
              >
                <Icon className="h-4 w-4 text-slate-400 group-hover:text-teal-300 shrink-0" />
                <div className="space-y-0.5">
                  <h3 className="font-display text-[13px] font-semibold text-white leading-snug">
                    {mod.title}
                  </h3>
                  <p className="text-[11px] text-slate-400 leading-snug">
                    {mod.subtitle}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Analytical Posture Strip — 100% live derived distributions */}
      <section
        aria-label="Analytical posture summary"
        className="grid grid-cols-1 md:grid-cols-3 bg-white border border-[#DFE4EA] rounded-xl overflow-hidden divide-y md:divide-y-0 md:divide-x divide-[#DFE4EA]"
      >
        <div className="p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-xs font-semibold text-slate-900">
              Evidence Classification
            </h2>
            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
              {state.researchItems.length} items
            </span>
          </div>
          <div className="space-y-2">
            {evidenceBreakdown.map((row) => (
              <div key={row.label} className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-600">{row.label}</span>
                  <span className="font-mono text-slate-900 tabular-nums">
                    {row.value} ({row.pct}%)
                  </span>
                </div>
                <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full ${row.color}`}
                    style={{ width: `${Math.max(row.pct, row.value > 0 ? 6 : 0)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-xs font-semibold text-slate-900">
              Active Case Priority Mix
            </h2>
            <span className="font-mono text-[11px] text-slate-400 tabular-nums">
              {activeCases.length} open
            </span>
          </div>
          <div className="space-y-2">
            {priorityBreakdown.map((row) => (
              <div key={row.label} className="space-y-1">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-600">{row.label}</span>
                  <span className="font-mono text-slate-900 tabular-nums">
                    {row.value} ({row.pct}%)
                  </span>
                </div>
                <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full ${row.color}`}
                    style={{ width: `${Math.max(row.pct, row.value > 0 ? 6 : 0)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="p-5 space-y-3 flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-xs font-semibold text-slate-900">
                HUMINT Reliability Posture
              </h2>
              <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                Admiralty A–F
              </span>
            </div>
            <div className="pt-1">
              <DonutArcGauge
                value={humintSummary.reliable}
                max={Math.max(1, humintSummary.total)}
                label="Grades A–B Share"
                sublabel={`${humintSummary.corroborated} corroborated · ${humintSummary.fairlyReliable} Grade C`}
                size={68}
                strokeColor="#0F4C5C"
              />
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('osint', { osintTab: 'admiralty' })}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#0F4C5C] hover:underline pt-2"
          >
            Open Admiralty Matrix
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </section>

      {/* Analytical Backbone — Active Investigations */}
      <section
        aria-label="Analytical Backbone Active Investigations"
        className="bg-white border border-[#DFE4EA] rounded-xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-[#DFE4EA] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Scale className="h-4 w-4 text-[#0F4C5C] shrink-0" />
              Analytical Backbone — Active Investigations
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Central evidence pool, PIR coverage, competing hypotheses, causal reasoning, and traceable judgments powering Meridian modules.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('analysis', { labTab: 'engine' })}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
          >
            Open Investigation Engine
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {(state.investigations ?? []).length === 0 ? (
          <div className="p-5 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600">
            <span>
              No active structured investigations yet. Launch one from any country dossier or in the Analysis Engine.
            </span>
            <button
              type="button"
              onClick={() => onNavigate('analysis', { labTab: 'engine' })}
              className="text-[#0F4C5C] font-semibold hover:underline"
            >
              Launch First Investigation
            </button>
          </div>
        ) : (
          <div className="divide-y divide-[#DFE4EA]">
            {(state.investigations ?? []).slice(0, 4).map((inv) => {
              const satisfiedPirs = inv.requirements.filter((r) => r.status === 'Satisfied').length;
              const openGaps = inv.gaps.filter((g) => g.status === 'Open').length;
              const openContra = inv.contradictions.filter((c) => c.resolutionStatus !== 'Resolved').length;
              const supCount = inv.supportingEvidenceIds.length;
              const conCount = inv.contradictoryEvidenceIds.length;
              const traceable = supCount > 0 && conCount > 0;
              return (
                <div
                  key={inv.id}
                  className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-slate-50/70 transition-colors"
                >
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-sm font-semibold text-slate-900">
                        {inv.title}
                      </span>
                      <span className="font-mono text-[11px] px-2 py-0.5 rounded border border-[#E2E6EA] bg-[#F8FAFC] text-slate-700 tabular-nums">
                        {inv.judgmentConfidence} · {inv.judgmentProbabilityPct}%
                      </span>
                      <span
                        className={`text-[11px] font-medium px-2 py-0.5 rounded border ${
                          traceable
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : 'bg-amber-50 text-amber-800 border-amber-200'
                        }`}
                      >
                        {traceable ? 'Traceability Gate Met' : 'Needs Supporting & Disconfirming Links'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 line-clamp-2">
                      {inv.intelligenceQuestion}
                    </p>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono text-slate-500 tabular-nums">
                      <span>Evidence: {inv.evidencePool.length}</span>
                      <span>PIRs: {satisfiedPirs}/{inv.requirements.length} satisfied</span>
                      <span>Support/Contra: +{supCount} / -{conCount}</span>
                      <span>Open Gaps: {openGaps}</span>
                      <span>Contradictions: {openContra}</span>
                      <span>Causal Nodes: {inv.causalNodes.length}</span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        onSelectInvestigation?.(inv.id);
                        onNavigate('analysis', { labTab: 'engine' });
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#0F4C5C]/35 bg-[#0F4C5C]/5 hover:bg-[#0F4C5C]/10 text-xs font-semibold text-[#0F4C5C]"
                    >
                      Open Investigation Engine
                    </button>
                    {onOpenReportForInvestigation && (
                      <button
                        type="button"
                        onClick={() => onOpenReportForInvestigation(inv.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#DFE4EA] bg-white hover:bg-slate-50 text-xs font-medium text-slate-700"
                      >
                        Compile Report
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Country Watchlist Matrix + Indicator Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <section className="lg:col-span-2 bg-white border border-[#DFE4EA] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#DFE4EA] flex items-center justify-between gap-4">
            <h2 className="font-display text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Globe2 className="h-4 w-4 text-[#0F4C5C] shrink-0" />
              Country Watchlist &amp; Coverage Matrix
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('countries')}
              className="text-xs font-medium text-[#0F4C5C] hover:underline whitespace-nowrap shrink-0"
            >
              Manage profiles
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#DFE4EA] bg-[#F8FAFC] text-[11px] font-semibold text-slate-500">
                  <th className="py-2.5 px-5">Country</th>
                  <th className="py-2.5 px-4 hidden sm:table-cell">15-Param Coverage</th>
                  <th className="py-2.5 px-4 hidden md:table-cell">Headline Indicator</th>
                  <th className="py-2.5 px-4">Confidence</th>
                  <th className="py-2.5 px-5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#DFE4EA] text-sm">
                {watchedCountries.map((country) => {
                  const firstInd = country.indicators[0];
                  const filled = countryCoverage.map.get(country.id) ?? 0;
                  const pct = Math.round((filled / TOTAL_PARAMETERS) * 100);
                  return (
                    <tr key={country.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3 px-5">
                        <div className="font-medium text-slate-900 flex items-center gap-1.5 text-[13px]">
                          <Star className="h-3.5 w-3.5 text-amber-500 fill-amber-500 shrink-0" />
                          <span>{country.name}</span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500 font-mono">
                          {country.isoCode} · {country.region}
                        </div>
                      </td>
                      <td className="py-3 px-4 hidden sm:table-cell">
                        <div className="flex items-center gap-2">
                          <div className="w-20 h-1.5 bg-slate-100 rounded-full overflow-hidden shrink-0">
                            <div
                              className="h-full bg-[#0F4C5C] rounded-full"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="font-mono text-[11px] text-slate-600 tabular-nums">
                            {filled}/{TOTAL_PARAMETERS}
                          </span>
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 hidden md:table-cell">
                        {firstInd ? (
                          <>
                            <span className="text-slate-500">{firstInd.label}:</span>{' '}
                            <span className="font-mono text-slate-900 tabular-nums">
                              {firstInd.value}
                            </span>
                          </>
                        ) : (
                          'Pending baseline'
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700">
                        {country.confidenceRating}
                      </td>
                      <td className="py-3 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => onJumpToMap(country.lat, country.lng, country.name)}
                            aria-label={`Locate ${country.name} on Satellite Atlas`}
                            title="Open on Satellite Atlas"
                            className="text-slate-400 hover:text-[#0F4C5C] transition-colors"
                          >
                            <MapPin className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onSelectCountry(country.id);
                              onNavigate('countries');
                            }}
                            className="text-xs font-medium text-[#0F4C5C] hover:underline"
                          >
                            Open
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section className="bg-white border border-[#DFE4EA] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#DFE4EA] flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-slate-900 flex items-center gap-2">
              <Bell className="h-4 w-4 text-[#0F4C5C] shrink-0" />
              Intelligence Alerts
            </h2>
            <span className="font-mono text-[11px] text-slate-500 tabular-nums">
              {openAlerts.length} open
            </span>
          </div>
          <div className="divide-y divide-[#DFE4EA]">
            {state.alerts.length === 0 && (
              <p className="p-5 text-xs text-slate-500 text-center">No active alerts.</p>
            )}
            {state.alerts.map((alert) => {
              const cname =
                state.countries.find((c) => c.id === alert.countryId)?.name ?? 'Global';
              const tone =
                alert.severity === 'High'
                  ? 'text-red-700'
                  : alert.severity === 'Elevated'
                  ? 'text-amber-700'
                  : 'text-slate-500';
              return (
                <div
                  key={alert.id}
                  className={`p-4 space-y-1.5 ${alert.acknowledged ? 'opacity-55' : ''}`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className={`font-semibold ${tone}`}>
                      {alert.severity} · {cname}
                    </span>
                    <span className="font-mono text-slate-400 tabular-nums">{alert.date}</span>
                  </div>
                  <p className="text-xs font-semibold text-slate-900">{alert.title}</p>
                  <p className="text-xs text-slate-600 leading-relaxed">{alert.changeNote}</p>
                  <div className="flex items-center justify-between pt-0.5">
                    <button
                      type="button"
                      onClick={() => onAckAlert(alert.id)}
                      className="text-[11px] font-medium text-[#0F4C5C] hover:underline"
                    >
                      {alert.acknowledged ? 'Reopen alert' : 'Acknowledge'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteAlert(alert.id)}
                      aria-label={`Delete alert ${alert.title}`}
                      title="Delete alert"
                      className="p-1 text-slate-400 hover:text-red-600 rounded transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Active Investigations + Research Calendar */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <section className="lg:col-span-2 bg-white border border-[#DFE4EA] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#DFE4EA] flex items-center justify-between gap-4">
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Active Investigations Ledger
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('cases')}
              className="text-xs font-medium text-[#0F4C5C] hover:underline whitespace-nowrap shrink-0"
            >
              View all cases
            </button>
          </div>
          {state.cases.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No cases logged yet. Click New Case to begin an investigation.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[#DFE4EA] bg-[#F8FAFC] text-[11px] font-semibold text-slate-500">
                    <th className="py-2.5 px-5">Case</th>
                    <th className="py-2.5 px-4 hidden sm:table-cell">Region</th>
                    <th className="py-2.5 px-4">Priority</th>
                    <th className="py-2.5 px-4 text-right">Pins</th>
                    <th className="py-2.5 px-5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DFE4EA] text-sm">
                  {state.cases.map((intelCase) => {
                    const pinCount = state.pins.filter((p) => p.caseId === intelCase.id).length;
                    const priorityTone =
                      intelCase.priority === 'High'
                        ? 'text-red-700 font-semibold'
                        : intelCase.priority === 'Elevated'
                        ? 'text-amber-700 font-semibold'
                        : 'text-slate-600';

                    return (
                      <tr key={intelCase.id} className="hover:bg-slate-50/80 transition-colors">
                        <td className="py-3 px-5">
                          <div className="font-medium text-slate-900 text-[13px]">
                            {intelCase.title}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500 font-mono tabular-nums">
                            {intelCase.code} · {intelCase.status}
                          </div>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600 hidden sm:table-cell">
                          {intelCase.region}
                        </td>
                        <td className={`py-3 px-4 text-xs ${priorityTone}`}>
                          {intelCase.priority}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-xs text-slate-700 tabular-nums">
                          {pinCount}
                        </td>
                        <td className="py-3 px-5 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              onSelectCase(intelCase.id);
                              onNavigate('cases');
                            }}
                            className="text-xs font-medium text-[#0F4C5C] hover:underline whitespace-nowrap shrink-0"
                          >
                            Open
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="bg-white border border-[#DFE4EA] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#DFE4EA] flex items-center gap-2">
            <CalendarClock className="h-4 w-4 text-[#0F4C5C] shrink-0" />
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Research Calendar
            </h2>
          </div>
          <div className="divide-y divide-[#DFE4EA]">
            {state.calendarTasks.length === 0 && (
              <p className="p-5 text-xs text-slate-500 text-center">No scheduled tasks.</p>
            )}
            {state.calendarTasks.map((task) => (
              <div key={task.id} className="px-4 py-3 flex items-start gap-2.5">
                <button
                  type="button"
                  onClick={() => onToggleTask(task.id)}
                  aria-label={`Toggle task ${task.title}`}
                  className={`mt-0.5 h-4 w-4 rounded border flex items-center justify-center shrink-0 ${
                    task.completed
                      ? 'bg-[#0F4C5C] border-[#0F4C5C] text-white'
                      : 'border-slate-300 bg-white'
                  }`}
                >
                  {task.completed && <Check className="h-3 w-3" />}
                </button>
                <div className="min-w-0 flex-1">
                  <p
                    className={`text-xs leading-snug ${
                      task.completed ? 'line-through text-slate-400' : 'text-slate-800'
                    }`}
                  >
                    {task.title}
                  </p>
                  <p className="mt-0.5 font-mono text-[10px] text-slate-400 tabular-nums">
                    Due {task.dueDate}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onDeleteTask(task.id)}
                  aria-label={`Delete task ${task.title}`}
                  title="Delete task"
                  className="p-1 text-slate-400 hover:text-red-600 rounded shrink-0 transition-colors"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
          <form onSubmit={handleTaskSubmit} className="p-3 bg-[#F8FAFC] border-t border-[#DFE4EA] flex gap-2">
            <input
              type="text"
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder="New research task..."
              aria-label="New research task"
              className="flex-1 min-w-0 text-xs bg-white border border-[#DFE4EA] rounded px-2.5 py-1.5"
            />
            <input
              type="date"
              value={taskDue}
              onChange={(e) => setTaskDue(e.target.value)}
              aria-label="Task due date"
              className="text-[11px] font-mono bg-white border border-[#DFE4EA] rounded px-1.5 py-1.5 w-[108px]"
            />
            <button
              type="submit"
              aria-label="Add task"
              className="p-1.5 rounded bg-[#0F4C5C] hover:bg-[#0A3642] text-white shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </form>
        </section>
      </div>

      {/* Core Workflows & Orientation */}
      <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            icon: Compass,
            title: 'GEOINT & Google Earth',
            desc: 'Live satellite imagery, 3D 45° tilt, heading rotation, KML export, and one-click Google Earth Web inspection.',
            action: () => onNavigate('maps'),
            cta: 'Open GEOINT Lab',
          },
          {
            icon: Scale,
            title: 'Analysis Engine & Forecasting',
            desc: 'Run evidence-driven investigations, ACH Bayesian weighting, causal models, SWOT/PESTLE, and forecasts.',
            action: () => onNavigate('analysis', { labTab: 'engine' }),
            cta: 'Open Analysis Engine',
          },
          {
            icon: FileBarChart2,
            title: 'Report Studio & Citations',
            desc: 'Generate executive dossiers and export to PDF/Print, Word (.doc), Markdown, CSV, GeoJSON, and Zotero BibTeX.',
            action: () => onNavigate('reports'),
            cta: 'Build Report',
          },
          {
            icon: BookOpen,
            title: `Agent Guide (${completedCount}/${TOTAL_GUIDE_STEPS})`,
            desc: 'Structured onboarding covering satellite collection, news sweeps, Admiralty grading, and JSON workspace backup.',
            action: () => onNavigate('guide'),
            cta: `${guidePct}% complete`,
          },
        ].map((tile) => {
          const Icon = tile.icon;
          return (
            <button
              key={tile.title}
              type="button"
              onClick={tile.action}
              className="text-left bg-white border border-[#DFE4EA] hover:border-slate-400 rounded-xl p-5 transition-colors flex flex-col justify-between gap-4"
            >
              <div className="space-y-1.5">
                <Icon className="h-5 w-5 text-[#0F4C5C]" />
                <h3 className="font-display text-sm font-semibold text-slate-900">
                  {tile.title}
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed">{tile.desc}</p>
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-medium text-[#0F4C5C]">
                {tile.cta}
                <ArrowRight className="h-3.5 w-3.5" />
              </span>
            </button>
          );
        })}
      </section>
    </div>
  );
}
