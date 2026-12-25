import { useState } from 'react';
import {
  ArrowRight,
  Bell,
  BookOpen,
  CalendarClock,
  Check,
  Compass,
  FileBarChart2,
  Globe2,
  Newspaper,
  Plus,
  Scale,
  Star,
} from 'lucide-react';
import type { NavSection, OsintTab, WorkspaceState } from '../types/intel';
import { getAgentById } from '../data/seedData';
import { Avatar } from './Avatar';

interface OverviewViewProps {
  state: WorkspaceState;
  onNavigate: (section: NavSection, osintTab?: OsintTab) => void;
  onSelectCase: (caseId: string) => void;
  onSelectCountry: (countryId: string) => void;
  onAckAlert: (alertId: string) => void;
  onToggleTask: (taskId: string) => void;
  onAddTask: (title: string, dueDate: string) => void;
}

const TOTAL_GUIDE_STEPS = 5;

export function OverviewView({
  state,
  onNavigate,
  onSelectCase,
  onSelectCountry,
  onAckAlert,
  onToggleTask,
  onAddTask,
}: OverviewViewProps) {
  const [taskTitle, setTaskTitle] = useState('');
  const [taskDue, setTaskDue] = useState('2026-12-31');

  const activeCases = state.cases.filter((c) => c.status !== 'Archived');
  const watchedCountries = state.countries.filter((c) => c.watched);
  const openAlerts = state.alerts.filter((a) => !a.acknowledged);
  const recentMessages = [...state.messages].slice(-3).reverse();
  const completedCount = state.completedGuideSteps.length;
  const guidePct = Math.round(
    (Math.min(completedCount, TOTAL_GUIDE_STEPS) / TOTAL_GUIDE_STEPS) * 100
  );

  const completedCountries = state.countries.filter((c) => c.researchStatus === 'Completed').length;
  const activeCountries = state.countries.filter((c) => c.researchStatus === 'Active').length;

  const handleTaskSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!taskTitle.trim()) return;
    onAddTask(taskTitle.trim(), taskDue || '2026-12-31');
    setTaskTitle('');
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-[#E2E6EA]">
        <div className="space-y-1.5 max-w-2xl">
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-[#0F172A]">
            Intelligence Command Center
          </h1>
          <p className="text-sm sm:text-base text-slate-600 leading-relaxed">
            Global situation overview, country watchlist, indicator alerts, daily briefing
            controls, and active research tracking across all dossiers.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('news')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg border border-[#E2E6EA] bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium whitespace-nowrap"
          >
            <Newspaper className="h-4 w-4 text-[#0F4C5C]" />
            Daily Briefing
          </button>
          <button
            type="button"
            onClick={() => onNavigate('maps')}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#0F172A] hover:bg-slate-800 text-white text-xs font-medium transition-colors whitespace-nowrap"
          >
            Open Satellite Atlas
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Live derived workspace totals — flat hairline dividers */}
      <section
        aria-label="Workspace summary"
        className="grid grid-cols-2 lg:grid-cols-4 border border-[#E2E6EA] bg-white rounded-lg overflow-hidden"
      >
        <div className="p-5 border-b lg:border-b-0 border-r border-[#E2E6EA]">
          <p className="text-xs font-medium text-slate-500">Country Dossiers</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {state.countries.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {activeCountries} active · {completedCountries} completed
          </p>
        </div>
        <div className="p-5 border-b lg:border-b-0 lg:border-r border-[#E2E6EA]">
          <p className="text-xs font-medium text-slate-500">Active Cases</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {activeCases.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {openAlerts.length} open indicator {openAlerts.length === 1 ? 'alert' : 'alerts'}
          </p>
        </div>
        <div className="p-5 border-r border-[#E2E6EA]">
          <p className="text-xs font-medium text-slate-500">Atlas Collection</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {state.pins.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {state.overlays.length} AOI overlays · {state.humintSources.length} sources
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Research Archive</p>
          <p className="mt-1.5 font-mono text-2xl font-semibold text-slate-900 tabular-nums">
            {state.researchItems.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {state.timelineEvents.length} timeline events
          </p>
        </div>
      </section>

      {/* Country Watchlist + Indicator Alerts */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <section className="lg:col-span-2 bg-white border border-[#E2E6EA] rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E2E6EA] flex items-center justify-between gap-4">
            <h2 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
              <Globe2 className="h-4 w-4 text-[#0F4C5C] shrink-0" />
              Country Watchlist &amp; Strategic Indicators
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
                <tr className="border-b border-[#E2E6EA] bg-[#F8F9FA] text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-5">Country</th>
                  <th className="py-2.5 px-4 hidden sm:table-cell">Status</th>
                  <th className="py-2.5 px-4 hidden md:table-cell">Headline Indicator</th>
                  <th className="py-2.5 px-4">Confidence</th>
                  <th className="py-2.5 px-5 text-right">Dossier</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E6EA] text-sm">
                {watchedCountries.map((country) => {
                  const firstInd = country.indicators[0];
                  return (
                    <tr key={country.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3.5 px-5">
                        <div className="font-medium text-slate-900 flex items-center gap-1.5">
                          <Star className="h-3.5 w-3.5 text-amber-500 fill-amber-500 shrink-0" />
                          <span>{country.name}</span>
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500 font-mono">
                          {country.isoCode} · {country.region}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-700 hidden sm:table-cell">
                        {country.researchStatus}
                      </td>
                      <td className="py-3.5 px-4 text-xs text-slate-600 hidden md:table-cell">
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
                      <td className="py-3.5 px-4 text-xs text-slate-700">
                        {country.confidenceRating}
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            onSelectCountry(country.id);
                            onNavigate('countries');
                          }}
                          className="text-xs font-medium text-[#0F4C5C] hover:underline whitespace-nowrap"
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
        </section>

        <section className="bg-white border border-[#E2E6EA] rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E2E6EA] flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
              <Bell className="h-4 w-4 text-[#0F4C5C] shrink-0" />
              Intelligence Alerts
            </h2>
            <span className="font-mono text-xs text-slate-500 tabular-nums">
              {openAlerts.length} open
            </span>
          </div>
          <div className="divide-y divide-[#E2E6EA]">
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
                  className={`p-4 space-y-1.5 ${alert.acknowledged ? 'opacity-60' : ''}`}
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className={`font-semibold ${tone}`}>
                      {alert.severity} · {cname}
                    </span>
                    <span className="font-mono text-slate-400 tabular-nums">{alert.date}</span>
                  </div>
                  <p className="text-xs font-semibold text-slate-900">{alert.title}</p>
                  <p className="text-xs text-slate-600 leading-relaxed">{alert.changeNote}</p>
                  <button
                    type="button"
                    onClick={() => onAckAlert(alert.id)}
                    className="text-[11px] font-medium text-[#0F4C5C] hover:underline pt-0.5"
                  >
                    {alert.acknowledged ? 'Reopen alert' : 'Acknowledge'}
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Active Investigations + Research Calendar + Recent Comms */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <section className="lg:col-span-2 bg-white border border-[#E2E6EA] rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E2E6EA] flex items-center justify-between gap-4">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Active Investigations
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
                  <tr className="border-b border-[#E2E6EA] bg-[#F8F9FA] text-xs font-medium text-slate-500">
                    <th className="py-2.5 px-5">Case</th>
                    <th className="py-2.5 px-4 hidden sm:table-cell">Region</th>
                    <th className="py-2.5 px-4">Priority</th>
                    <th className="py-2.5 px-4 text-right">Pins</th>
                    <th className="py-2.5 px-5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E6EA] text-sm">
                  {state.cases.map((intelCase) => {
                    const pinCount = state.pins.filter((p) => p.caseId === intelCase.id).length;
                    const priorityTone =
                      intelCase.priority === 'High'
                        ? 'text-red-700 font-medium'
                        : intelCase.priority === 'Elevated'
                        ? 'text-amber-700 font-medium'
                        : 'text-slate-600';

                    return (
                      <tr key={intelCase.id} className="hover:bg-slate-50 transition-colors">
                        <td className="py-3.5 px-5">
                          <div className="font-medium text-slate-900">{intelCase.title}</div>
                          <div className="mt-0.5 text-xs text-slate-500 font-mono tabular-nums">
                            {intelCase.code} · {intelCase.status}
                          </div>
                        </td>
                        <td className="py-3.5 px-4 text-slate-600 hidden sm:table-cell">
                          {intelCase.region}
                        </td>
                        <td className={`py-3.5 px-4 text-xs ${priorityTone}`}>
                          {intelCase.priority}
                        </td>
                        <td className="py-3.5 px-4 text-right font-mono text-xs text-slate-700 tabular-nums">
                          {pinCount}
                        </td>
                        <td className="py-3.5 px-5 text-right">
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

        <section className="bg-white border border-[#E2E6EA] rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E2E6EA] flex items-center gap-2">
            <CalendarClock className="h-4 w-4 text-[#0F4C5C] shrink-0" />
            <h2 className="font-display text-base font-semibold text-slate-900">
              Research Calendar
            </h2>
          </div>
          <div className="divide-y divide-[#E2E6EA]">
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
              </div>
            ))}
          </div>
          <form onSubmit={handleTaskSubmit} className="p-3 bg-[#F8F9FA] border-t border-[#E2E6EA] flex gap-2">
            <input
              type="text"
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              placeholder="New research task..."
              aria-label="New research task"
              className="flex-1 min-w-0 text-xs bg-white border border-[#E2E6EA] rounded px-2.5 py-1.5"
            />
            <input
              type="date"
              value={taskDue}
              onChange={(e) => setTaskDue(e.target.value)}
              aria-label="Task due date"
              className="text-[11px] font-mono bg-white border border-[#E2E6EA] rounded px-1.5 py-1.5 w-[108px]"
            />
            <button
              type="submit"
              aria-label="Add task"
              className="p-1.5 rounded bg-[#0F4C5C] text-white shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </form>
        </section>
      </div>

      {/* Recent Comms + Agent Guide + Quick Modules */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <section className="bg-white border border-[#E2E6EA] rounded-lg overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E2E6EA] flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-slate-900">Recent Comms</h2>
            <button
              type="button"
              onClick={() => onNavigate('comms')}
              className="text-xs font-medium text-[#0F4C5C] hover:underline whitespace-nowrap shrink-0"
            >
              Open board
            </button>
          </div>
          <div className="divide-y divide-[#E2E6EA]">
            {recentMessages.map((msg) => {
              const author = getAgentById(msg.authorId);
              return (
                <div key={msg.id} className="p-4 flex gap-3">
                  <Avatar agent={author} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-900 truncate">{author.name}</span>
                      <span className="font-mono text-slate-400 tabular-nums whitespace-nowrap">
                        {msg.timestamp.slice(5, 16)}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-600 line-clamp-2 leading-relaxed">
                      {msg.text}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-400">
                      {msg.priority} · {msg.replies.length}{' '}
                      {msg.replies.length === 1 ? 'reply' : 'replies'}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-4">
          {[
            {
              icon: Compass,
              title: 'Global Atlas & GeoJSON',
              desc: 'Live satellite imagery, layer categories, AOI overlays, and QGIS/OpenStreetMap GeoJSON import & export.',
              action: () => onNavigate('maps'),
              cta: 'Open Atlas',
            },
            {
              icon: Scale,
              title: 'Strategic Analysis Lab',
              desc: 'Compare countries across 15 parameters, run SWOT/PESTLE boards, model scenarios, and score custom frameworks.',
              action: () => onNavigate('analysis'),
              cta: 'Open Lab',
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
              desc: 'Structured onboarding covering satellite collection, news sweeps, Admiralty grading, and header forensics.',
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
                className="text-left bg-white border border-[#E2E6EA] hover:border-slate-300 rounded-lg p-5 transition-colors flex flex-col justify-between gap-4"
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
        </div>
      </div>
    </div>
  );
}
