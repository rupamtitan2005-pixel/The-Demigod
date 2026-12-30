import { useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpenCheck,
  Compass,
  FileSearch,
  Globe2,
  Loader2,
  Play,
  Radar,
  ShieldAlert,
  Sparkles,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import type {
  ConfidenceRating,
  DirectorateCitation,
  DirectorateRoleId,
  DirectorateRunRecord,
  WorkspaceState,
} from '../types/intel';
import { nowIstLabel } from '../utils/time';
import {
  DirectorateTopologyGraphic,
  SectionMasthead,
  SegmentedDistributionGraphic,
} from './ExecutiveGraphics';
import { AiDraftNotice } from './AiDraftNotice';

interface AiDirectorateViewProps {
  state: WorkspaceState;
  onSaveRun: (run: Omit<DirectorateRunRecord, 'id'>) => void;
  onDeleteRun: (runId: string) => void;
  onFeedOutputToInvestigation?: (run: DirectorateRunRecord) => void;
  onNotify: (msg: string) => void;
}

interface RoleDef {
  id: DirectorateRoleId;
  label: string;
  shortTitle: string;
  purpose: string;
  icon: typeof Globe2;
  samplePrompt: string;
}

const DIRECTORATE_ROLES: RoleDef[] = [
  {
    id: 'strategic',
    label: 'Strategic Analyst',
    shortTitle: 'Strategic',
    purpose: 'Synthesizes geopolitical and long-horizon strategic assessments across dossiers.',
    icon: Globe2,
    samplePrompt: 'Synthesize the strategic posture, regional leverage, and diplomatic priorities across tracked countries.',
  },
  {
    id: 'osint',
    label: 'OSINT Researcher',
    shortTitle: 'OSINT',
    purpose: 'Organizes and evaluates open-source records using Admiralty reliability logic.',
    icon: Radar,
    samplePrompt: 'Audit current sources and research records for single-source gaps and priority corroboration checks.',
  },
  {
    id: 'geoint',
    label: 'GEOINT Analyst',
    shortTitle: 'GEOINT',
    purpose: 'Interprets geographic sites, ports, infrastructure nodes, and spatial corridors.',
    icon: Compass,
    samplePrompt: 'Assess concentration risks across mapped maritime ports, energy sites, and transport corridors.',
  },
  {
    id: 'economic',
    label: 'Economic Analyst',
    shortTitle: 'Economic',
    purpose: 'Examines trade flows, indicators, energy exports, and economic dependencies.',
    icon: TrendingUp,
    samplePrompt: 'Compare trade partners, macro indicators, and import/export vulnerabilities across active dossiers.',
  },
  {
    id: 'risk',
    label: 'Risk Analyst',
    shortTitle: 'Risk',
    purpose: 'Evaluates vulnerabilities, chokepoint exposure, warnings, and uncertainty bounds.',
    icon: ShieldAlert,
    samplePrompt: 'Rank the highest-exposure risks and active warnings with key uncertainty drivers over the next 12 months.',
  },
  {
    id: 'redteam',
    label: 'Red-Team Analyst',
    shortTitle: 'Red-Team',
    purpose: 'Challenges assumptions, exposes blind spots, and proposes alternative explanations.',
    icon: AlertCircle,
    samplePrompt: 'Challenge the main assumptions in our active dossiers and propose plausible alternative explanations.',
  },
  {
    id: 'document',
    label: 'Document Analyst',
    shortTitle: 'Documents',
    purpose: 'Extracts and cross-references evidence across library records and reports.',
    icon: FileSearch,
    samplePrompt: 'Cross-reference all library records to highlight corroborations, contradictions, and missing citations.',
  },
  {
    id: 'editorial',
    label: 'Editorial Analyst',
    shortTitle: 'Editorial',
    purpose: 'Checks citation traceability, analytical consistency, and publication quality.',
    icon: BookOpenCheck,
    samplePrompt: 'Review our current dossier and research library quality for consistency, clarity, and source traceability.',
  },
];

const CONFIDENCE_BADGE: Record<ConfidenceRating, string> = {
  High: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  Moderate: 'bg-amber-50 text-amber-800 border-amber-200',
  Low: 'bg-red-50 text-red-800 border-red-200',
};

export function AiDirectorateView({
  state,
  onSaveRun,
  onDeleteRun,
  onFeedOutputToInvestigation,
  onNotify,
}: AiDirectorateViewProps) {
  const [roleId, setRoleId] = useState<DirectorateRoleId>('strategic');
  const [scopeCountryId, setScopeCountryId] = useState<string>('all');
  const [question, setQuestion] = useState(DIRECTORATE_ROLES[0].samplePrompt);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeRunId, setActiveRunId] = useState<string | null>(null);

  const selectedRole = DIRECTORATE_ROLES.find((r) => r.id === roleId) ?? DIRECTORATE_ROLES[0];
  const savedRuns = state.directorateRuns ?? [];
  const activeRun =
    savedRuns.find((r) => r.id === activeRunId) ??
    savedRuns.find((r) => r.roleId === roleId) ??
    savedRuns[0] ??
    null;

  const evidenceBundle = useMemo(() => {
    const scopeCountries =
      scopeCountryId === 'all'
        ? state.countries
        : state.countries.filter((c) => c.id === scopeCountryId);
    const scopeResearch =
      scopeCountryId === 'all'
        ? state.researchItems
        : state.researchItems.filter((r) => !r.countryId || r.countryId === scopeCountryId);
    const scopeRisks =
      scopeCountryId === 'all'
        ? state.riskDependencies
        : state.riskDependencies.filter((r) => r.countryId === scopeCountryId);
    const scopeAlerts =
      scopeCountryId === 'all'
        ? state.alerts
        : state.alerts.filter((a) => a.countryId === scopeCountryId);

    const lines: string[] = [];
    for (const inv of state.investigations ?? []) {
      if (scopeCountryId === 'all' || inv.countryId === scopeCountryId) {
        lines.push(
          `[Investigation Backbone] refId=${inv.id} | title="${inv.title}" | question="${inv.intelligenceQuestion}" | statedConfidence=${inv.judgmentConfidence} (${inv.judgmentProbabilityPct}%) | supporting=${inv.supportingEvidenceIds.length} | contradictory=${inv.contradictoryEvidenceIds.length} | openGaps=${inv.gaps.filter((g) => g.status === 'Open').length} | openContradictions=${inv.contradictions.filter((c) => c.resolutionStatus !== 'Resolved').length} | causalNodes=${inv.causalNodes.length} | causalEdges=${inv.causalEdges.length} | keyAssumptions=${inv.assumptions.map((a) => `${a.statement} (${a.criticality}/${a.plausibility})`).join('; ')}`
        );
      }
    }
    for (const c of scopeCountries) {
      lines.push(
        `[Country] refId=${c.id} | title="${c.name} (${c.isoCode})" | conf=${c.confidenceRating} | overview=${c.overview} | trade=${c.parameters.trade.notes} | energy=${c.parameters.energy.notes} | strategic=${c.parameters.strategic.notes}`
      );
    }
    for (const r of scopeResearch.slice(0, 18)) {
      lines.push(
        `[Research] refId=${r.id} | title="${r.title}" | class=${r.evidenceClass} | facts=${r.facts.slice(0, 320)} | assumptions=${r.assumptions.slice(0, 180)}`
      );
    }
    for (const rk of scopeRisks.slice(0, 12)) {
      lines.push(
        `[Risk] refId=${rk.id} | title="${rk.subject} (${rk.domain})" | exposure=${rk.exposure} | detail=${rk.dependencyOrRisk}`
      );
    }
    for (const al of scopeAlerts.slice(0, 10)) {
      lines.push(
        `[Warning] refId=${al.id} | title="${al.title}" | severity=${al.severity} | indicator=${al.indicator} | note=${al.changeNote}`
      );
    }
    for (const p of state.pins.slice(0, 12)) {
      lines.push(
        `[GEOINT Pin] refId=${p.id} | title="${p.title}" | category=${p.category} | coords=${p.lat.toFixed(3)},${p.lng.toFixed(3)} | note=${p.notes}`
      );
    }
    for (const src of state.humintSources.slice(0, 8)) {
      lines.push(
        `[HUMINT] refId=${src.id} | title="${src.codename}" | grade=${src.reliability}${src.credibility} | summary=${src.debriefSummary.slice(0, 220)}`
      );
    }
    for (const ev of state.timelineEvents.slice(0, 10)) {
      lines.push(
        `[Timeline] refId=${ev.id} | title="${ev.date} ${ev.title}" | class=${ev.evidenceClass} | desc=${ev.description.slice(0, 180)}`
      );
    }
    return {
      text: lines.join('\n').slice(0, 21000),
      recordCount: lines.length,
    };
  }, [scopeCountryId, state]);

  const handleSelectRole = (next: DirectorateRoleId) => {
    setRoleId(next);
    const meta = DIRECTORATE_ROLES.find((r) => r.id === next);
    if (meta) setQuestion(meta.samplePrompt);
    setError(null);
  };

  const handleRunWorkflow = async (e: React.FormEvent) => {
    e.preventDefault();
    const q = question.trim();
    if (q.length < 5) {
      setError('Enter an analytical question of at least 5 characters.');
      return;
    }
    setLoading(true);
    setError(null);

    const scopeLabel =
      scopeCountryId === 'all'
        ? 'Full Workspace Repository'
        : state.countries.find((c) => c.id === scopeCountryId)?.name ?? 'Selected Country';

    try {
      const resp = await fetch('/api/ai/directorate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roleId,
          question: q,
          scopeLabel,
          evidenceContext: evidenceBundle.text,
        }),
      });
      const data = (await resp.json()) as {
        roleId?: DirectorateRoleId;
        roleLabel?: string;
        scopeLabel?: string;
        summary?: string;
        confidenceRating?: ConfidenceRating;
        findings?: Array<{ heading: string; detail: string; confidence: ConfidenceRating }>;
        citations?: DirectorateCitation[];
        gapsAndUncertainties?: string[];
        recommendedActions?: string[];
        error?: string;
      };
      if (!resp.ok) {
        setError(data.error || 'Workflow analysis failed.');
        return;
      }

      const newRun: Omit<DirectorateRunRecord, 'id'> = {
        roleId,
        roleLabel: data.roleLabel || selectedRole.label,
        question: q,
        scopeLabel: data.scopeLabel || scopeLabel,
        summary: data.summary || 'Structured assessment completed.',
        findings: Array.isArray(data.findings) ? data.findings : [],
        citations: Array.isArray(data.citations) ? data.citations : [],
        gapsAndUncertainties: Array.isArray(data.gapsAndUncertainties)
          ? data.gapsAndUncertainties
          : [],
        recommendedActions: Array.isArray(data.recommendedActions)
          ? data.recommendedActions
          : [],
        confidenceRating:
          data.confidenceRating === 'High' || data.confidenceRating === 'Low'
            ? data.confidenceRating
            : 'Moderate',
        createdAt: nowIstLabel(),
      };
      onSaveRun(newRun);
      setActiveRunId(null);
      onNotify(`${selectedRole.label} completed structured evidence-linked brief.`);
    } catch {
      setError('Network error reaching the Directorate workflow service.');
    } finally {
      setLoading(false);
    }
  };

  const totalCitations = savedRuns.reduce((s, r) => s + r.citations.length, 0);
  const highConfRuns = savedRuns.filter((r) => r.confidenceRating === 'High').length;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      <SectionMasthead
        kicker="Module 12 · Eight-Discipline Synthesis · Evidence-Linked Briefs"
        title="Meridian Intelligence Directorate"
        description="Structured analyst workflows operating against your shared workspace repository. Every assessment returns traceable citations, explicit uncertainty gaps, and calibrated confidence ratings."
        graphic={
          <DirectorateTopologyGraphic
            activeRoleId={roleId}
            recordCount={evidenceBundle.recordCount}
          />
        }
        metrics={[
          {
            label: 'Indexed Evidence',
            value: evidenceBundle.recordCount,
            detail: 'Records in active scope',
            tone: 'teal',
          },
          {
            label: 'Active Discipline',
            value: selectedRole.shortTitle,
            detail: selectedRole.label,
          },
          {
            label: 'Saved Briefs',
            value: savedRuns.length,
            detail: `${highConfRuns} high confidence`,
          },
          {
            label: 'Linked Citations',
            value: totalCitations,
            detail: 'Traceable source refs',
            tone: 'emerald',
          },
        ]}
      />

      {/* 8 Specialized Workflow Selector Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {DIRECTORATE_ROLES.map((r, idx) => {
          const Icon = r.icon;
          const active = r.id === roleId;
          const runCount = savedRuns.filter((run) => run.roleId === r.id).length;
          const indexLabel = String(idx + 1).padStart(2, '0');
          return (
            <button
              key={r.id}
              type="button"
              onClick={() => handleSelectRole(r.id)}
              className={`group p-4 rounded-xl border text-left transition-colors space-y-2 ${
                active
                  ? 'border-[#0F4C5C] bg-[#0B1220] text-white'
                  : 'border-[#DFE4EA] bg-white hover:bg-slate-50 text-slate-900'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2">
                  <span
                    className={`font-mono text-[10px] tabular-nums ${
                      active ? 'text-teal-300' : 'text-slate-400'
                    }`}
                  >
                    {indexLabel}
                  </span>
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active ? 'text-teal-300' : 'text-slate-500 group-hover:text-[#0F4C5C]'
                    }`}
                  />
                </span>
                {runCount > 0 && (
                  <span
                    className={`font-mono text-[10px] tabular-nums ${
                      active ? 'text-slate-300' : 'text-slate-500'
                    }`}
                  >
                    {runCount} saved
                  </span>
                )}
              </div>
              <p
                className={`font-display text-sm font-semibold ${
                  active ? 'text-white' : 'text-slate-900'
                }`}
              >
                {r.label}
              </p>
              <p
                className={`text-[11px] leading-snug ${
                  active ? 'text-slate-300' : 'text-slate-600'
                }`}
              >
                {r.purpose}
              </p>
            </button>
          );
        })}
      </div>

      {/* Workflow Execution Desk */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-5 space-y-4">
          <form
            onSubmit={handleRunWorkflow}
            className="bg-white border border-[#E2E6EA] rounded-lg p-5 space-y-3.5"
          >
            <div className="space-y-0.5">
              <p className="font-mono text-[10px] uppercase tracking-wider text-[#0F4C5C] font-semibold">
                Active Workflow
              </p>
              <h2 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[#0F4C5C]" />
                {selectedRole.label}
              </h2>
              <p className="text-xs text-slate-500">{selectedRole.purpose}</p>
            </div>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700">Evidence Scope</span>
              <select
                value={scopeCountryId}
                onChange={(e) => setScopeCountryId(e.target.value)}
                className="w-full text-xs bg-white border border-[#E2E6EA] rounded-md px-2.5 py-2"
              >
                <option value="all">Full Workspace Repository ({state.countries.length} countries)</option>
                {state.countries.map((c) => (
                  <option key={c.id} value={c.id}>
                    Focus: {c.name} ({c.isoCode})
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-medium text-slate-700">Structured Tasking Prompt</span>
              <textarea
                rows={4}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Specify the analytical question, hypothesis, or review scope..."
                className="w-full text-sm border border-[#E2E6EA] rounded-md px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
              />
            </label>

            {error && (
              <div role="alert" className="p-2.5 rounded-md bg-red-50 border border-red-200 text-xs text-red-800">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#0F4C5C] hover:bg-[#0A3642] disabled:opacity-60 text-white text-xs font-semibold"
            >
              {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
              {loading ? `Running ${selectedRole.shortTitle} Workflow...` : `Execute ${selectedRole.label} Workflow`}
            </button>
          </form>

          {/* Saved Brief History */}
          <div className="bg-white border border-[#E2E6EA] rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-[#E2E6EA] bg-[#F8F9FA]">
              <h3 className="text-xs font-semibold text-slate-900">
                Saved Workflow Briefs ({savedRuns.length})
              </h3>
            </div>
            <div className="divide-y divide-[#E2E6EA] max-h-[340px] overflow-y-auto desk-scroll">
              {savedRuns.length === 0 ? (
                <div className="p-5 text-xs text-slate-500 text-center">
                  Run any of the 8 workflows above to save an evidence-linked brief here.
                </div>
              ) : (
                savedRuns.map((run) => {
                  const isActive = activeRun?.id === run.id;
                  return (
                    <div
                      key={run.id}
                      className={`p-3.5 flex items-start justify-between gap-2 ${
                        isActive ? 'bg-[#0F4C5C]/8' : 'hover:bg-slate-50'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveRunId(run.id)}
                        className="text-left min-w-0 flex-1 space-y-0.5"
                      >
                        <p className="text-xs font-semibold text-slate-900 truncate">
                          {run.roleLabel} · {run.scopeLabel}
                        </p>
                        <p className="text-[11px] text-slate-600 line-clamp-2">{run.question}</p>
                        <p className="font-mono text-[10px] text-slate-400">{run.createdAt}</p>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteRun(run.id)}
                        aria-label={`Delete brief ${run.roleLabel}`}
                        className="p-1 text-slate-400 hover:text-red-600 shrink-0"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>

        {/* Structured Output Viewer */}
        <div className="xl:col-span-7">
          {!activeRun ? (
            <div className="bg-white border border-[#E2E6EA] rounded-lg p-10 text-center space-y-2">
              <Sparkles className="h-7 w-7 text-[#0F4C5C] mx-auto" />
              <h3 className="font-display text-base font-semibold text-slate-900">
                Structured Evidence-Linked Output
              </h3>
              <p className="text-xs text-slate-600 max-w-md mx-auto">
                Select one of the eight analyst workflows and execute it against your workspace
                repository to generate traceable findings, citations, and gap checks.
              </p>
            </div>
          ) : (
            <article className="bg-white border border-[#E2E6EA] rounded-lg p-6 space-y-5">
              <AiDraftNotice
                compact
                isAiGeneratedFallback
                generatedAtFallback={activeRun.createdAt}
              />
              <div className="pb-4 border-b border-[#E2E6EA] space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-[10px] uppercase tracking-wider font-bold text-[#0F4C5C]">
                      {activeRun.roleLabel}
                    </span>
                    <span className="text-slate-300">·</span>
                    <span className="text-xs text-slate-600">{activeRun.scopeLabel}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {onFeedOutputToInvestigation && (
                      <button
                        type="button"
                        onClick={() => onFeedOutputToInvestigation(activeRun)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#0F4C5C]/35 bg-[#0F4C5C]/5 hover:bg-[#0F4C5C]/10 text-[11px] font-semibold text-[#0F4C5C]"
                      >
                        Feed Finding to Investigation
                      </button>
                    )}
                    <span
                      className={`text-[11px] font-semibold px-2 py-0.5 rounded border ${CONFIDENCE_BADGE[activeRun.confidenceRating]}`}
                    >
                      Confidence: {activeRun.confidenceRating}
                    </span>
                  </div>
                </div>
                <p className="text-xs text-slate-500">Task: {activeRun.question}</p>
                <p className="text-sm text-slate-800 leading-relaxed font-medium">
                  {activeRun.summary}
                </p>
                {activeRun.findings.length > 0 && (
                  <div className="pt-2">
                    <SegmentedDistributionGraphic
                      title="Finding Confidence Distribution"
                      dark={false}
                      segments={[
                        {
                          label: 'High Confidence',
                          value: activeRun.findings.filter((f) => f.confidence === 'High').length,
                          color: '#047857',
                        },
                        {
                          label: 'Moderate',
                          value: activeRun.findings.filter((f) => f.confidence === 'Moderate').length,
                          color: '#D97706',
                        },
                        {
                          label: 'Low / Tentative',
                          value: activeRun.findings.filter((f) => f.confidence === 'Low').length,
                          color: '#B91C1C',
                        },
                        {
                          label: 'Citations Linked',
                          value: activeRun.citations.length,
                          color: '#0F4C5C',
                        },
                      ]}
                    />
                  </div>
                )}
              </div>

              {activeRun.findings.length > 0 && (
                <div className="space-y-2.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Structured Findings
                  </h3>
                  <div className="space-y-2.5">
                    {activeRun.findings.map((f, idx) => (
                      <div key={idx} className="p-3.5 rounded-lg bg-[#F8F9FA] border border-[#E2E6EA] space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-slate-900">{f.heading}</p>
                          <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${CONFIDENCE_BADGE[f.confidence]}`}>
                            {f.confidence}
                          </span>
                        </div>
                        <p className="text-xs text-slate-700 leading-relaxed">{f.detail}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {activeRun.citations.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Traceable Evidence Citations ({activeRun.citations.length})
                  </h3>
                  <div className="border border-[#E2E6EA] rounded-lg divide-y divide-[#E2E6EA]">
                    {activeRun.citations.map((cit, idx) => (
                      <div key={idx} className="p-3 text-xs space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-700">
                            {cit.refType}
                          </span>
                          <span className="font-semibold text-slate-900">{cit.title}</span>
                          <span className="font-mono text-[10px] text-slate-400">[{cit.refId}]</span>
                        </div>
                        <p className="text-slate-600">{cit.evidenceNote}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-[#E2E6EA]">
                <div className="space-y-1.5">
                  <h3 className="text-xs font-semibold text-amber-900">Gaps &amp; Uncertainties</h3>
                  <ul className="list-disc pl-4 text-xs text-slate-700 space-y-1">
                    {activeRun.gapsAndUncertainties.map((g, i) => (
                      <li key={i}>{g}</li>
                    ))}
                  </ul>
                </div>
                <div className="space-y-1.5">
                  <h3 className="text-xs font-semibold text-[#0F4C5C]">Recommended Next Actions</h3>
                  <ul className="list-disc pl-4 text-xs text-slate-700 space-y-1">
                    {activeRun.recommendedActions.map((act, i) => (
                      <li key={i}>{act}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </article>
          )}
        </div>
      </div>
    </div>
  );
}
