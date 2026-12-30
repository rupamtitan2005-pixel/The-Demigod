import { useState } from 'react';
import {
  AlertTriangle,
  Loader2,
  Play,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  COUNTRY_PARAMETERS,
  type AchMatrix,
  type CausalEdge,
  type CausalNode,
  type CountryProfile,
  type EvidenceConclusion,
  type ForecastBacktestOutcome,
  type ForecastBacktestRecord,
  type FrameworkCriterion,
  type FrameworkScoreRow,
  type HumintSource,
  type IndicatorAlert,
  type IntelCase,
  type IntelligenceInvestigation,
  type InvestigationIndicator,
  type LabTab,
  type MapPin,
  type NewsDispatch,
  type PestleBoard,
  type ResearchItem,
  type RiskDependencyItem,
  type ScenarioModel,
  type SwotBoard,
  type TimelineEvent,
} from '../types/intel';
import { computeWeightedScore } from '../utils/research';
import {
  buildCountryContext,
  createAiDraftMeta,
  generatePestleAi,
  generateRisksAi,
  generateScenariosAi,
  generateSwotAi,
  runScenarioSimulationAi,
  type GeneratedScenarioDraft,
  type RiskDraftItem,
  type SimulationResponse,
} from '../utils/ai';
import { nowIstLabel } from '../utils/time';
import { AchMatrixPanel } from './AchMatrixPanel';
import { AiDraftNotice } from './AiDraftNotice';
import { CausalAnalysisPanel } from './CausalAnalysisPanel';
import { EvidenceConclusionPanel } from './EvidenceConclusionPanel';
import { ForecastBacktestPanel } from './ForecastBacktestPanel';
import { InvestigationWorkflowPanel } from './InvestigationWorkflowPanel';
import { RiskQuadrantMatrix, SectionMasthead } from './ExecutiveGraphics';

interface AnalysisLabViewProps {
  activeTab: LabTab;
  onTabChange: (tab: LabTab) => void;
  countries: CountryProfile[];
  cases?: IntelCase[];
  researchItems: ResearchItem[];
  humintSources: HumintSource[];
  alerts: IndicatorAlert[];
  pins: MapPin[];
  newsDispatches?: NewsDispatch[];
  timelineEvents?: TimelineEvent[];
  swotByCountry: Record<string, SwotBoard>;
  pestleByCountry: Record<string, PestleBoard>;
  riskDependencies: RiskDependencyItem[];
  scenarios: ScenarioModel[];
  frameworkCriteria: FrameworkCriterion[];
  frameworkScores: FrameworkScoreRow[];
  achMatrices: AchMatrix[];
  conclusions: EvidenceConclusion[];
  forecastBacktests: ForecastBacktestRecord[];
  investigations?: IntelligenceInvestigation[];
  selectedInvestigationId?: string;
  onSelectInvestigation?: (id: string) => void;
  onSaveInvestigation?: (inv: IntelligenceInvestigation) => void;
  onDeleteInvestigation?: (id: string) => void;
  onPromoteIndicatorToAlert?: (
    ind: InvestigationIndicator,
    inv: IntelligenceInvestigation
  ) => void;
  onSyncCausalToGraph?: (
    nodes: CausalNode[],
    edges: CausalEdge[],
    inv: IntelligenceInvestigation
  ) => void;
  onOpenReportForInvestigation?: (invId: string) => void;
  onUpdateSwot: (countryId: string, board: SwotBoard) => void;
  onUpdatePestle: (countryId: string, board: PestleBoard) => void;
  onAddRisk: (item: Omit<RiskDependencyItem, 'id'>) => void;
  onDeleteRisk: (id: string) => void;
  onAddScenario: (item: Omit<ScenarioModel, 'id'>) => void;
  onDeleteScenario: (id: string) => void;
  onUpdateCriterionWeight: (id: string, weight: number) => void;
  onUpdateFrameworkScore: (countryId: string, criterionId: string, score: number) => void;
  onAddCriterion: (label: string, weight: number) => void;
  onDeleteCriterion: (id: string) => void;
  onSaveAchMatrix: (matrix: AchMatrix) => void;
  onDeleteAchMatrix: (id: string) => void;
  onSaveConclusion: (conclusion: EvidenceConclusion) => void;
  onDeleteConclusion: (id: string) => void;
  onAddBacktest: (record: Omit<ForecastBacktestRecord, 'id'>) => void;
  onResolveBacktest: (id: string, outcome: ForecastBacktestOutcome, actualNotes?: string) => void;
  onDeleteBacktest: (id: string) => void;
  currentReviewerLabel?: string;
  onNotify: (msg: string) => void;
}

const EMPTY_SWOT: SwotBoard = { strengths: [], weaknesses: [], opportunities: [], threats: [] };
const EMPTY_PESTLE: PestleBoard = {
  political: [],
  economic: [],
  social: [],
  technological: [],
  legal: [],
  environmental: [],
};

export function AnalysisLabView({
  activeTab: tab,
  onTabChange: setTab,
  countries,
  cases = [],
  researchItems,
  humintSources,
  alerts,
  pins,
  newsDispatches = [],
  timelineEvents = [],
  swotByCountry,
  pestleByCountry,
  riskDependencies,
  scenarios,
  frameworkCriteria,
  frameworkScores,
  achMatrices,
  conclusions,
  forecastBacktests,
  investigations = [],
  selectedInvestigationId,
  onSelectInvestigation,
  onSaveInvestigation,
  onDeleteInvestigation,
  onPromoteIndicatorToAlert,
  onSyncCausalToGraph,
  onOpenReportForInvestigation,
  onUpdateSwot,
  onUpdatePestle,
  onAddRisk,
  onDeleteRisk,
  onAddScenario,
  onDeleteScenario,
  onUpdateCriterionWeight,
  onUpdateFrameworkScore,
  onAddCriterion,
  onDeleteCriterion,
  onSaveAchMatrix,
  onDeleteAchMatrix,
  onSaveConclusion,
  onDeleteConclusion,
  onAddBacktest,
  onResolveBacktest,
  onDeleteBacktest,
  currentReviewerLabel,
  onNotify,
}: AnalysisLabViewProps) {
  const [compareIds, setCompareIds] = useState<string[]>(() =>
    countries.slice(0, 3).map((c) => c.id)
  );
  const [boardCountryId, setBoardCountryId] = useState<string>(countries[0]?.id ?? '');
  const [boardMode, setBoardMode] = useState<'swot' | 'pestle'>('swot');
  const [boardDraftKey, setBoardDraftKey] = useState<string>('strengths');
  const [boardDraftText, setBoardDraftText] = useState('');

  // Risk form
  const [rkCountry, setRkCountry] = useState(countries[0]?.id ?? '');
  const [rkDomain, setRkDomain] = useState<RiskDependencyItem['domain']>('Trade');
  const [rkSubject, setRkSubject] = useState('');
  const [rkDetail, setRkDetail] = useState('');
  const [rkExposure, setRkExposure] = useState<RiskDependencyItem['exposure']>('Moderate');
  const [rkLikelihood, setRkLikelihood] = useState<RiskDependencyItem['likelihood']>('Moderate');
  const [rkMitigation, setRkMitigation] = useState('');

  // Scenario form
  const [scTitle, setScTitle] = useState('');
  const [scHorizon, setScHorizon] = useState('6–12 Months');
  const [scCountry, setScCountry] = useState(countries[0]?.id ?? '');
  const [scAssumptions, setScAssumptions] = useState('');
  const [scOutcomes, setScOutcomes] = useState('');
  const [scIndicators, setScIndicators] = useState('');

  // Custom framework new criterion
  const [newCritLabel, setNewCritLabel] = useState('');
  const [newCritWeight, setNewCritWeight] = useState('15');

  // AI Risk & Dependency state
  const [riskAiCountryId, setRiskAiCountryId] = useState(countries[0]?.id ?? '');
  const [riskAiLoading, setRiskAiLoading] = useState(false);
  const [riskAiError, setRiskAiError] = useState<string | null>(null);
  const [riskAiDrafts, setRiskAiDrafts] = useState<RiskDraftItem[]>([]);

  // AI SWOT / PESTLE state
  const [boardAiLoading, setBoardAiLoading] = useState(false);
  const [boardAiError, setBoardAiError] = useState<string | null>(null);
  const [boardAiDraftMeta, setBoardAiDraftMeta] = useState<ReturnType<typeof createAiDraftMeta> | null>(null);

  // AI Scenario & Forecast Builder state
  const [aiScTopic, setAiScTopic] = useState('');
  const [aiScCountryId, setAiScCountryId] = useState(countries[0]?.id ?? '');
  const [aiScHorizon, setAiScHorizon] = useState('6–12 Months');
  const [aiScInitialAssumptions, setAiScInitialAssumptions] = useState('');
  const [aiScLoading, setAiScLoading] = useState(false);
  const [aiScError, setAiScError] = useState<string | null>(null);
  const [aiScOverview, setAiScOverview] = useState<string | null>(null);
  const [aiScDrafts, setAiScDrafts] = useState<GeneratedScenarioDraft[]>([]);

  // AI What-If Simulation state (per scenario card)
  const [simScenarioId, setSimScenarioId] = useState<string | null>(null);
  const [simShockPrompt, setSimShockPrompt] = useState('');
  const [simLoadingId, setSimLoadingId] = useState<string | null>(null);
  const [simErrorById, setSimErrorById] = useState<Record<string, string>>({});
  const [simResultById, setSimResultById] = useState<Record<string, SimulationResponse>>({});

  const toggleCompare = (id: string) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) {
        return prev.length > 1 ? prev.filter((x) => x !== id) : prev;
      }
      if (prev.length >= 4) return [...prev.slice(1), id];
      return [...prev, id];
    });
  };

  const comparedCountries = countries.filter((c) => compareIds.includes(c.id));
  const swotBoard = swotByCountry[boardCountryId] ?? EMPTY_SWOT;
  const pestleBoard = pestleByCountry[boardCountryId] ?? EMPTY_PESTLE;

  const totalWeight = frameworkCriteria.reduce((s, c) => s + Math.max(0, c.weight), 0);

  const handleAddBoardEntry = (e: React.FormEvent) => {
    e.preventDefault();
    const text = boardDraftText.trim();
    if (!text || !boardCountryId) return;
    if (boardMode === 'swot') {
      const k = (['strengths', 'weaknesses', 'opportunities', 'threats'].includes(boardDraftKey)
        ? boardDraftKey
        : 'strengths') as keyof SwotBoard;
      onUpdateSwot(boardCountryId, {
        ...swotBoard,
        [k]: [...swotBoard[k], text],
      });
    } else {
      const k = ([
        'political',
        'economic',
        'social',
        'technological',
        'legal',
        'environmental',
      ].includes(boardDraftKey)
        ? boardDraftKey
        : 'political') as keyof PestleBoard;
      onUpdatePestle(boardCountryId, {
        ...pestleBoard,
        [k]: [...pestleBoard[k], text],
      });
    }
    setBoardDraftText('');
  };

  const handleAddRisk = (e: React.FormEvent) => {
    e.preventDefault();
    if (!rkSubject.trim() || !rkDetail.trim()) return;
    onAddRisk({
      countryId: rkCountry,
      domain: rkDomain,
      subject: rkSubject.trim(),
      dependencyOrRisk: rkDetail.trim(),
      exposure: rkExposure,
      likelihood: rkLikelihood,
      mitigationNote: rkMitigation.trim() || 'Continue open-source monitoring.',
    });
    setRkSubject('');
    setRkDetail('');
    setRkMitigation('');
    onNotify('Added risk / dependency entry.');
  };

  const handleAddScenario = (e: React.FormEvent) => {
    e.preventDefault();
    if (!scTitle.trim()) return;
    onAddScenario({
      title: scTitle.trim(),
      countryId: scCountry || undefined,
      horizon: scHorizon.trim() || '6–12 Months',
      assumptions: scAssumptions
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
      projectedOutcomes: scOutcomes
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
      watchIndicators: scIndicators
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
      confidence: 'Moderate',
    });
    setScTitle('');
    setScAssumptions('');
    setScOutcomes('');
    setScIndicators('');
    onNotify('Saved scenario model.');
  };

  const getCountryName = (id?: string) =>
    countries.find((c) => c.id === id)?.name ?? 'Global';

  const dedupeAppend = (existing: string[], incoming: string[]) => {
    const seen = new Set(existing.map((s) => s.trim().toLowerCase()));
    const merged = [...existing];
    for (const item of incoming) {
      const clean = item.trim();
      if (!clean || seen.has(clean.toLowerCase())) continue;
      seen.add(clean.toLowerCase());
      merged.push(clean);
    }
    return merged;
  };

  const handleGenerateRisks = async () => {
    const country = countries.find((c) => c.id === riskAiCountryId) ?? countries[0];
    if (!country) return;
    setRiskAiLoading(true);
    setRiskAiError(null);
    try {
      const drafts = await generateRisksAi(country.name, buildCountryContext(country));
      setRiskAiDrafts(drafts);
      onNotify(`Drafted ${drafts.length} AI risk & dependency entries for ${country.name}.`);
    } catch (err) {
      setRiskAiError(err instanceof Error ? err.message : 'Unable to generate risk matrix.');
    } finally {
      setRiskAiLoading(false);
    }
  };

  const handleGenerateBoard = async () => {
    const country = countries.find((c) => c.id === boardCountryId);
    if (!country) return;
    setBoardAiLoading(true);
    setBoardAiError(null);
    try {
      if (boardMode === 'swot') {
        const draft = await generateSwotAi(country.name, buildCountryContext(country));
        onUpdateSwot(country.id, {
          strengths: dedupeAppend(swotBoard.strengths, draft.strengths ?? []),
          weaknesses: dedupeAppend(swotBoard.weaknesses, draft.weaknesses ?? []),
          opportunities: dedupeAppend(swotBoard.opportunities, draft.opportunities ?? []),
          threats: dedupeAppend(swotBoard.threats, draft.threats ?? []),
        });
        setBoardAiDraftMeta(createAiDraftMeta('swot-ai'));
        onNotify(`Merged AI SWOT draft into ${country.name} — mark reviewed after verification.`);
      } else {
        const draft = await generatePestleAi(country.name, buildCountryContext(country));
        onUpdatePestle(country.id, {
          political: dedupeAppend(pestleBoard.political, draft.political ?? []),
          economic: dedupeAppend(pestleBoard.economic, draft.economic ?? []),
          social: dedupeAppend(pestleBoard.social, draft.social ?? []),
          technological: dedupeAppend(pestleBoard.technological, draft.technological ?? []),
          legal: dedupeAppend(pestleBoard.legal, draft.legal ?? []),
          environmental: dedupeAppend(pestleBoard.environmental, draft.environmental ?? []),
        });
        setBoardAiDraftMeta(createAiDraftMeta('pestle-ai'));
        onNotify(`Merged AI PESTLE draft into ${country.name} — mark reviewed after verification.`);
      }
    } catch (err) {
      setBoardAiError(err instanceof Error ? err.message : 'Unable to draft board.');
    } finally {
      setBoardAiLoading(false);
    }
  };

  const handleGenerateScenarios = async (e: React.FormEvent) => {
    e.preventDefault();
    const topic = aiScTopic.trim();
    if (topic.length < 5) {
      setAiScError('Enter a scenario question or trigger (at least 5 characters).');
      return;
    }
    const country = countries.find((c) => c.id === aiScCountryId);
    setAiScLoading(true);
    setAiScError(null);
    try {
      const res = await generateScenariosAi({
        topic,
        countryName: country?.name ?? 'Global',
        countryContext: buildCountryContext(country),
        horizon: aiScHorizon,
        existingAssumptions: aiScInitialAssumptions.trim() || undefined,
      });
      setAiScOverview(res.overview);
      setAiScDrafts(res.scenarios);
      onNotify(`Generated ${res.scenarios.length} forecast branches.`);
    } catch (err) {
      setAiScError(err instanceof Error ? err.message : 'Scenario generation failed.');
    } finally {
      setAiScLoading(false);
    }
  };

  const saveScenarioDraft = (draft: GeneratedScenarioDraft) => {
    onAddScenario({
      title: `${draft.title}${draft.branchType ? ` (${draft.branchType})` : ''}`,
      countryId: aiScCountryId || undefined,
      horizon: draft.horizon || aiScHorizon,
      assumptions: draft.assumptions,
      projectedOutcomes: draft.projectedOutcomes,
      watchIndicators: draft.watchIndicators,
      confidence: draft.confidence,
    });
    setAiScDrafts((prev) => prev.filter((item) => item !== draft));
    onNotify(`Saved scenario "${draft.title}".`);
  };

  const handleRunSimulation = async (scenario: ScenarioModel) => {
    const shock = simShockPrompt.trim();
    if (shock.length < 5) {
      setSimErrorById((prev) => ({
        ...prev,
        [scenario.id]: 'Describe a shock or what-if change (at least 5 characters).',
      }));
      return;
    }
    const country = countries.find((c) => c.id === scenario.countryId);
    setSimLoadingId(scenario.id);
    setSimErrorById((prev) => {
      const next = { ...prev };
      delete next[scenario.id];
      return next;
    });
    try {
      const res = await runScenarioSimulationAi({
        scenario,
        shockPrompt: shock,
        countryContext: buildCountryContext(country),
      });
      setSimResultById((prev) => ({ ...prev, [scenario.id]: res }));
      onNotify(`Simulation completed for "${scenario.title}".`);
    } catch (err) {
      setSimErrorById((prev) => ({
        ...prev,
        [scenario.id]: err instanceof Error ? err.message : 'Simulation failed.',
      }));
    } finally {
      setSimLoadingId(null);
    }
  };

  const highExposureCount = riskDependencies.filter(
    (r) => r.exposure === 'High'
  ).length;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
      <SectionMasthead
        kicker="Modules 05–07 · Structured Analytic Techniques & Forecasting"
        title="Strategic Analysis Laboratory"
        description="Comparative country matrices, ACH and Bayesian hypothesis testing, evidence-to-conclusion chains, risk dependency mapping, SWOT/PESTLE boards, and weighted scenario models."
        graphic={<RiskQuadrantMatrix risks={riskDependencies} dark />}
        metrics={[
          {
            label: 'Countries Compared',
            value: comparedCountries.length,
            detail: `of ${countries.length} tracked dossiers`,
          },
          {
            label: 'Risk Dependencies',
            value: riskDependencies.length,
            detail: `${highExposureCount} high exposure`,
            tone: highExposureCount > 0 ? 'amber' : 'teal',
          },
          {
            label: 'ACH & Conclusions',
            value: `${achMatrices.length} / ${conclusions.length}`,
            detail: 'Matrices & analytic lines',
            tone: 'teal',
          },
          {
            label: 'Active Scenarios',
            value: scenarios.length,
            detail: `${forecastBacktests.length} backtest logs`,
            tone: 'emerald',
          },
        ]}
      />

      <div
        role="tablist"
        aria-label="Analysis laboratory tools"
        className="inline-flex flex-wrap items-center gap-1 bg-[#EAECEF] p-1 rounded-lg"
      >
        {(
          [
            { id: 'engine', label: `Intelligence Engine (${investigations.length})` },
            { id: 'ach', label: `ACH & Bayesian (${achMatrices.length})` },
            { id: 'causal', label: 'Causal Analysis' },
            { id: 'conclusions', label: `Evidence-to-Conclusion (${conclusions.length})` },
            { id: 'risk', label: `Risk & Dependency (${riskDependencies.length})` },
            { id: 'swot', label: 'SWOT & PESTLE' },
            { id: 'scenarios', label: `Scenario & Backtesting (${scenarios.length})` },
            { id: 'compare', label: 'Country Compare' },
            { id: 'framework', label: 'Custom Framework' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
              tab === t.id
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'engine' && (
        <InvestigationWorkflowPanel
          investigations={investigations}
          selectedInvestigationId={selectedInvestigationId}
          onSelectInvestigation={onSelectInvestigation}
          countries={countries}
          cases={cases}
          researchItems={researchItems}
          humintSources={humintSources}
          alerts={alerts}
          pins={pins}
          newsDispatches={newsDispatches}
          timelineEvents={timelineEvents}
          achMatrices={achMatrices}
          conclusions={conclusions}
          swotByCountry={swotByCountry}
          pestleByCountry={pestleByCountry}
          riskDependencies={riskDependencies}
          scenarios={scenarios}
          currentReviewerLabel={currentReviewerLabel}
          onSaveInvestigation={onSaveInvestigation ?? (() => {})}
          onDeleteInvestigation={onDeleteInvestigation ?? (() => {})}
          onSaveAchMatrix={onSaveAchMatrix}
          onJumpToTab={setTab}
          onPromoteIndicatorToAlert={onPromoteIndicatorToAlert}
          onSyncCausalToGraph={onSyncCausalToGraph}
          onOpenReportForInvestigation={onOpenReportForInvestigation}
          onNotify={onNotify}
        />
      )}

      {tab === 'causal' && (() => {
        const activeInv =
          investigations.find((i) => i.id === selectedInvestigationId) ?? investigations[0] ?? null;
        if (!activeInv) {
          return (
            <div className="bg-white border border-[#E2E6EA] rounded-lg p-6 text-xs text-slate-600 flex items-center justify-between gap-3">
              <span>Create or open an investigation in the Intelligence Engine first to model causal pathways.</span>
              <button
                type="button"
                onClick={() => setTab('engine')}
                className="px-3 py-1.5 rounded bg-[#0F4C5C] text-white font-medium"
              >
                Open Intelligence Engine
              </button>
            </div>
          );
        }
        return (
          <div className="space-y-4">
            <div className="bg-white border border-[#E2E6EA] rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-[11px] font-mono uppercase tracking-wider text-slate-500">
                  Active Investigation Causal Model
                </p>
                <p className="text-sm font-semibold text-slate-900">{activeInv.title}</p>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={activeInv.id}
                  onChange={(e) => onSelectInvestigation?.(e.target.value)}
                  aria-label="Select investigation for causal modeling"
                  className="text-xs border border-[#E2E6EA] rounded-md px-2.5 py-1.5 bg-[#F8F9FA]"
                >
                  {investigations.map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.title}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setTab('engine')}
                  className="px-3 py-1.5 rounded-md border border-[#E2E6EA] text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Return to Engine
                </button>
              </div>
            </div>
            <CausalAnalysisPanel
              intelligenceQuestion={activeInv.intelligenceQuestion}
              scopeNote={activeInv.scopeNote}
              nodes={activeInv.causalNodes}
              edges={activeInv.causalEdges}
              evidencePool={activeInv.evidencePool}
              onChange={(nextNodes, nextEdges) =>
                onSaveInvestigation?.({
                  ...activeInv,
                  updatedAt: nowIstLabel(),
                  causalNodes: nextNodes,
                  causalEdges: nextEdges,
                })
              }
              onSyncToKnowledgeGraph={
                onSyncCausalToGraph
                  ? (nodes, edges) => onSyncCausalToGraph(nodes, edges, activeInv)
                  : undefined
              }
              onNotify={onNotify}
            />
          </div>
        );
      })()}

      {tab === 'ach' && (
        <AchMatrixPanel
          matrices={achMatrices}
          countries={countries}
          researchItems={researchItems}
          humintSources={humintSources}
          onSaveMatrix={onSaveAchMatrix}
          onDeleteMatrix={onDeleteAchMatrix}
          onNotify={onNotify}
        />
      )}

      {tab === 'conclusions' && (
        <EvidenceConclusionPanel
          conclusions={conclusions}
          countries={countries}
          researchItems={researchItems}
          humintSources={humintSources}
          alerts={alerts}
          pins={pins}
          onSaveConclusion={onSaveConclusion}
          onDeleteConclusion={onDeleteConclusion}
          onNotify={onNotify}
          currentReviewerLabel={currentReviewerLabel}
        />
      )}

      {tab === 'compare' && (
        <div className="space-y-4">
          <div className="bg-white border border-[#E2E6EA] rounded-lg p-4 flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-500 mr-1">
              Select 2–4 countries:
            </span>
            {countries.map((c) => {
              const active = compareIds.includes(c.id);
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => toggleCompare(c.id)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-colors ${
                    active
                      ? 'bg-[#0F4C5C] text-white border-[#0F4C5C]'
                      : 'bg-white text-slate-700 border-[#E2E6EA] hover:bg-slate-50'
                  }`}
                >
                  {c.isoCode} · {c.name}
                </button>
              );
            })}
          </div>

          <div className="bg-white border border-[#E2E6EA] rounded-lg overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[700px]">
              <thead>
                <tr className="bg-[#F8F9FA] border-b border-[#E2E6EA]">
                  <th className="py-3 px-4 text-xs font-semibold text-slate-500 w-56">Parameter</th>
                  {comparedCountries.map((c) => (
                    <th key={c.id} className="py-3 px-4 text-sm font-semibold text-slate-900 border-l border-[#E2E6EA]">
                      <div>{c.name}</div>
                      <div className="font-normal text-[11px] text-slate-500">
                        {c.region} · Confidence: {c.confidenceRating}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E6EA] text-xs">
                <tr className="bg-[#FCFDFE]">
                  <td className="py-3 px-4 font-semibold text-slate-700">Key Indicators</td>
                  {comparedCountries.map((c) => (
                    <td key={c.id} className="py-3 px-4 border-l border-[#E2E6EA] align-top space-y-1">
                      {c.indicators.map((ind) => (
                        <div key={ind.id} className="text-slate-700">
                          <span className="text-slate-500">{ind.label}:</span>{' '}
                          <span className="font-mono text-slate-900">{ind.value}</span>
                        </div>
                      ))}
                    </td>
                  ))}
                </tr>
                {COUNTRY_PARAMETERS.map((meta) => (
                  <tr key={meta.key}>
                    <td className="py-3 px-4 font-medium text-slate-800 align-top">
                      <span className="font-mono text-[11px] text-[#0F4C5C] mr-1.5">
                        {String(meta.index).padStart(2, '0')}
                      </span>
                      {meta.label}
                    </td>
                    {comparedCountries.map((c) => {
                      const p = c.parameters[meta.key];
                      return (
                        <td
                          key={c.id}
                          className="py-3 px-4 border-l border-[#E2E6EA] align-top text-slate-600 leading-relaxed"
                        >
                          <p>{p.notes || 'Not yet recorded.'}</p>
                          <p className="mt-1 text-[10px] text-slate-400">{p.evidenceClass}</p>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'risk' && (
        <div className="space-y-5">
          {/* AI Risk & Dependency Identification */}
          <div className="bg-[#0B1220] text-white rounded-lg p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <h2 className="font-display text-sm font-semibold flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-[#6FD0DF]" />
                  AI Risk &amp; Dependency Identifier
                </h2>
                <p className="text-xs text-slate-300">
                  Scan a country&apos;s 15-parameter dossier to surface structural risks, exposure levels, and monitoring cues.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={riskAiCountryId}
                  onChange={(e) => setRiskAiCountryId(e.target.value)}
                  aria-label="Target country for AI risk analysis"
                  className="text-xs bg-slate-900 text-white border border-white/15 rounded-md px-2.5 py-2"
                >
                  {countries.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={riskAiLoading}
                  onClick={handleGenerateRisks}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#0F4C5C] hover:bg-[#146478] disabled:opacity-60 text-white text-xs font-medium whitespace-nowrap"
                >
                  {riskAiLoading ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  {riskAiLoading ? 'Scanning...' : 'Identify Risks with AI'}
                </button>
              </div>
            </div>

            {riskAiError && (
              <div role="alert" className="p-3 rounded-md bg-red-950/70 border border-red-400/40 text-xs text-red-100">
                {riskAiError}
              </div>
            )}

            {riskAiDrafts.length > 0 && (
              <div className="space-y-3 pt-2 border-t border-white/10">
                <AiDraftNotice compact isAiGeneratedFallback />
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium text-slate-200">
                    {riskAiDrafts.length} suggested entries ready to review
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        riskAiDrafts.forEach((d) =>
                          onAddRisk({ ...d, countryId: riskAiCountryId })
                        );
                        setRiskAiDrafts([]);
                        onNotify(`Added ${riskAiDrafts.length} risk entries to matrix.`);
                      }}
                      className="px-2.5 py-1 rounded bg-white text-slate-900 text-[11px] font-medium hover:bg-slate-100"
                    >
                      Add All
                    </button>
                    <button
                      type="button"
                      onClick={() => setRiskAiDrafts([])}
                      className="text-[11px] text-slate-300 hover:text-white"
                    >
                      Dismiss
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {riskAiDrafts.map((draft, idx) => (
                    <div
                      key={`${draft.subject}-${idx}`}
                      className="bg-slate-900/90 border border-white/10 rounded-md p-3.5 space-y-1.5 text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold text-white">{draft.subject}</p>
                          <p className="text-[11px] text-slate-400">
                            {draft.domain} · Exposure: {draft.exposure} · Likelihood: {draft.likelihood}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            onAddRisk({ ...draft, countryId: riskAiCountryId });
                            setRiskAiDrafts((prev) => prev.filter((_, i) => i !== idx));
                            onNotify(`Added "${draft.subject}" to matrix.`);
                          }}
                          className="shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded bg-[#0F4C5C] hover:bg-[#146478] text-white text-[11px] font-medium"
                        >
                          <Plus className="h-3 w-3" />
                          Add
                        </button>
                      </div>
                      <p className="text-slate-300 leading-relaxed">{draft.dependencyOrRisk}</p>
                      <p className="text-[11px] text-[#6FD0DF]">Watch: {draft.mitigationNote}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="bg-white border border-[#E2E6EA] rounded-lg overflow-x-auto">
            <table className="w-full text-left border-collapse min-w-[740px]">
              <thead>
                <tr className="bg-[#F8F9FA] border-b border-[#E2E6EA] text-xs font-medium text-slate-500">
                  <th className="py-2.5 px-4">Country</th>
                  <th className="py-2.5 px-4">Domain</th>
                  <th className="py-2.5 px-4">Risk / Dependency</th>
                  <th className="py-2.5 px-4">Exposure</th>
                  <th className="py-2.5 px-4">Likelihood</th>
                  <th className="py-2.5 px-4">Monitoring Note</th>
                  <th className="py-2.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E6EA] text-xs">
                {riskDependencies.map((item) => (
                  <tr key={item.id}>
                    <td className="py-3 px-4 font-semibold text-slate-900 whitespace-nowrap">
                      {getCountryName(item.countryId)}
                    </td>
                    <td className="py-3 px-4 text-slate-600 whitespace-nowrap">{item.domain}</td>
                    <td className="py-3 px-4">
                      <p className="font-medium text-slate-900">{item.subject}</p>
                      <p className="text-slate-600 mt-0.5">{item.dependencyOrRisk}</p>
                    </td>
                    <td
                      className={`py-3 px-4 font-medium whitespace-nowrap ${
                        item.exposure === 'High'
                          ? 'text-red-700'
                          : item.exposure === 'Moderate'
                          ? 'text-amber-700'
                          : 'text-slate-600'
                      }`}
                    >
                      {item.exposure}
                    </td>
                    <td className="py-3 px-4 text-slate-700 whitespace-nowrap">
                      {item.likelihood}
                    </td>
                    <td className="py-3 px-4 text-slate-600">{item.mitigationNote}</td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => onDeleteRisk(item.id)}
                        aria-label={`Delete risk ${item.subject}`}
                        className="p-1 text-slate-400 hover:text-red-600 rounded"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <form
            onSubmit={handleAddRisk}
            className="bg-white border border-[#E2E6EA] rounded-lg p-5 space-y-3"
          >
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Add Risk or Dependency Assessment
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <select
                value={rkCountry}
                onChange={(e) => setRkCountry(e.target.value)}
                aria-label="Risk country"
                className="text-xs border border-[#E2E6EA] rounded px-2.5 py-2"
              >
                {countries.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <select
                value={rkDomain}
                onChange={(e) => setRkDomain(e.target.value as RiskDependencyItem['domain'])}
                aria-label="Risk domain"
                className="text-xs border border-[#E2E6EA] rounded px-2.5 py-2"
              >
                {(['Political', 'Economic', 'Energy', 'Trade', 'Environmental', 'Maritime'] as const).map(
                  (d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  )
                )}
              </select>
              <select
                value={rkExposure}
                onChange={(e) => setRkExposure(e.target.value as RiskDependencyItem['exposure'])}
                aria-label="Risk exposure"
                className="text-xs border border-[#E2E6EA] rounded px-2.5 py-2"
              >
                <option value="High">Exposure: High</option>
                <option value="Moderate">Exposure: Moderate</option>
                <option value="Low">Exposure: Low</option>
              </select>
              <select
                value={rkLikelihood}
                onChange={(e) =>
                  setRkLikelihood(e.target.value as RiskDependencyItem['likelihood'])
                }
                aria-label="Risk likelihood"
                className="text-xs border border-[#E2E6EA] rounded px-2.5 py-2"
              >
                <option value="High">Likelihood: High</option>
                <option value="Moderate">Likelihood: Moderate</option>
                <option value="Low">Likelihood: Low</option>
              </select>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <input
                type="text"
                required
                value={rkSubject}
                onChange={(e) => setRkSubject(e.target.value)}
                placeholder="Subject (e.g. Fuel import terminal)"
                aria-label="Risk subject"
                className="text-xs border border-[#E2E6EA] rounded px-3 py-2"
              />
              <input
                type="text"
                required
                value={rkDetail}
                onChange={(e) => setRkDetail(e.target.value)}
                placeholder="Dependency or risk description"
                aria-label="Risk description"
                className="text-xs border border-[#E2E6EA] rounded px-3 py-2"
              />
              <input
                type="text"
                value={rkMitigation}
                onChange={(e) => setRkMitigation(e.target.value)}
                placeholder="Monitoring or mitigation cue"
                aria-label="Mitigation note"
                className="text-xs border border-[#E2E6EA] rounded px-3 py-2"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 rounded bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-xs font-medium"
            >
              Add Entry
            </button>
          </form>
        </div>
      )}

      {tab === 'swot' && (
        <div className="space-y-4">
          <div className="bg-white border border-[#E2E6EA] rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <select
                value={boardCountryId}
                onChange={(e) => setBoardCountryId(e.target.value)}
                aria-label="Select country for SWOT or PESTLE"
                className="text-xs bg-white border border-[#E2E6EA] rounded px-2.5 py-1.5"
              >
                {countries.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <div className="inline-flex rounded-md border border-[#E2E6EA] overflow-hidden">
                <button
                  type="button"
                  onClick={() => {
                    setBoardMode('swot');
                    setBoardDraftKey('strengths');
                  }}
                  className={`px-3 py-1.5 text-xs font-medium ${
                    boardMode === 'swot' ? 'bg-[#0F4C5C] text-white' : 'bg-white text-slate-600'
                  }`}
                >
                  SWOT
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBoardMode('pestle');
                    setBoardDraftKey('political');
                  }}
                  className={`px-3 py-1.5 text-xs font-medium ${
                    boardMode === 'pestle' ? 'bg-[#0F4C5C] text-white' : 'bg-white text-slate-600'
                  }`}
                >
                  PESTLE
                </button>
              </div>
              <button
                type="button"
                disabled={boardAiLoading}
                onClick={handleGenerateBoard}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0B1220] hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-medium whitespace-nowrap"
              >
                {boardAiLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-[#6FD0DF]" />
                )}
                {boardAiLoading ? 'Drafting...' : `Draft ${boardMode.toUpperCase()} with AI`}
              </button>
            </div>

            <form onSubmit={handleAddBoardEntry} className="flex flex-wrap items-center gap-2">
              <select
                value={boardDraftKey}
                onChange={(e) => setBoardDraftKey(e.target.value)}
                aria-label="Quadrant or factor"
                className="text-xs bg-white border border-[#E2E6EA] rounded px-2.5 py-1.5 capitalize"
              >
                {(boardMode === 'swot'
                  ? ['strengths', 'weaknesses', 'opportunities', 'threats']
                  : ['political', 'economic', 'social', 'technological', 'legal', 'environmental']
                ).map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={boardDraftText}
                onChange={(e) => setBoardDraftText(e.target.value)}
                placeholder="Add structured factor..."
                aria-label="Factor text"
                className="text-xs border border-[#E2E6EA] rounded px-2.5 py-1.5 w-52"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-[#0F4C5C] text-white text-xs font-medium"
              >
                <Plus className="h-3.5 w-3.5" />
                Add
              </button>
            </form>
          </div>

          {boardAiError && (
            <div role="alert" className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
              {boardAiError}
            </div>
          )}

          {boardAiDraftMeta && (
            <AiDraftNotice
              compact
              meta={boardAiDraftMeta}
              onAcceptReview={() =>
                setBoardAiDraftMeta((prev) =>
                  prev
                    ? {
                        ...prev,
                        reviewStatus: 'Reviewed & Accepted',
                        reviewedBy: currentReviewerLabel || 'Analyst',
                        reviewedAt: nowIstLabel(),
                      }
                    : null
                )
              }
              onRejectDraft={() => setBoardAiDraftMeta(null)}
            />
          )}

          {boardMode === 'swot' ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(['strengths', 'weaknesses', 'opportunities', 'threats'] as const).map((k) => (
                <div key={k} className="bg-white border border-[#E2E6EA] rounded-lg p-5 space-y-3">
                  <h3 className="font-display text-sm font-semibold text-slate-900 capitalize">
                    {k}
                  </h3>
                  <ul className="space-y-2 text-xs text-slate-700">
                    {swotBoard[k].map((entry, idx) => (
                      <li key={idx} className="flex items-start justify-between gap-2 pb-1.5 border-b border-slate-100 last:border-b-0">
                        <span>{entry}</span>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateSwot(boardCountryId, {
                              ...swotBoard,
                              [k]: swotBoard[k].filter((_, i) => i !== idx),
                            })
                          }
                          aria-label={`Remove ${entry}`}
                          className="text-slate-400 hover:text-red-600 shrink-0"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </li>
                    ))}
                    {swotBoard[k].length === 0 && (
                      <li className="text-slate-400">No entries recorded.</li>
                    )}
                  </ul>
                </div>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {(
                ['political', 'economic', 'social', 'technological', 'legal', 'environmental'] as const
              ).map((k) => (
                <div key={k} className="bg-white border border-[#E2E6EA] rounded-lg p-5 space-y-3">
                  <h3 className="font-display text-sm font-semibold text-slate-900 capitalize">
                    {k}
                  </h3>
                  <ul className="space-y-2 text-xs text-slate-700">
                    {pestleBoard[k].map((entry, idx) => (
                      <li key={idx} className="flex items-start justify-between gap-2 pb-1.5 border-b border-slate-100 last:border-b-0">
                        <span>{entry}</span>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdatePestle(boardCountryId, {
                              ...pestleBoard,
                              [k]: pestleBoard[k].filter((_, i) => i !== idx),
                            })
                          }
                          aria-label={`Remove ${entry}`}
                          className="text-slate-400 hover:text-red-600 shrink-0"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </li>
                    ))}
                    {pestleBoard[k].length === 0 && (
                      <li className="text-slate-400">No entries recorded.</li>
                    )}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'scenarios' && (
        <div className="space-y-5">
          {/* AI Scenario & Forecast Generator */}
          <form
            onSubmit={handleGenerateScenarios}
            className="bg-[#0B1220] text-white rounded-lg p-5 space-y-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <h2 className="font-display text-base font-semibold flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-[#6FD0DF]" />
                  AI Scenario &amp; Forecast Generator
                </h2>
                <p className="text-xs text-slate-300 max-w-2xl">
                  Enter a geopolitical trigger or strategic question to generate 3 assumption-explicit branches
                  (Base Case, Stress / Escalation, Stabilization) grounded in your country dossier.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  const cname = countries.find((c) => c.id === aiScCountryId)?.name ?? 'the region';
                  setAiScTopic(
                    `Major energy or maritime supply disruption affecting ${cname} over the next ${aiScHorizon}`
                  );
                }}
                className="text-[11px] text-[#6FD0DF] hover:underline whitespace-nowrap"
              >
                Load sample prompt
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <input
                type="text"
                value={aiScTopic}
                onChange={(e) => setAiScTopic(e.target.value)}
                placeholder="e.g. Sustained shipping rerouting adds 12 days to freight transit..."
                aria-label="AI scenario trigger or forecast question"
                className="md:col-span-2 text-xs bg-slate-900 text-white placeholder:text-slate-400 border border-white/15 rounded-md px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#6FD0DF]"
              />
              <select
                value={aiScCountryId}
                onChange={(e) => setAiScCountryId(e.target.value)}
                aria-label="Target country for AI scenario"
                className="text-xs bg-slate-900 text-white border border-white/15 rounded-md px-2.5 py-2"
              >
                <option value="">Global / Multi-country</option>
                {countries.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <select
                value={aiScHorizon}
                onChange={(e) => setAiScHorizon(e.target.value)}
                aria-label="Forecast horizon"
                className="text-xs bg-slate-900 text-white border border-white/15 rounded-md px-2.5 py-2"
              >
                <option value="3–6 Months">3–6 Months</option>
                <option value="6–12 Months">6–12 Months</option>
                <option value="1–3 Years">1–3 Years</option>
                <option value="3–5 Years">3–5 Years</option>
              </select>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
              <input
                type="text"
                value={aiScInitialAssumptions}
                onChange={(e) => setAiScInitialAssumptions(e.target.value)}
                placeholder="Optional starting assumptions to include or stress-test..."
                aria-label="Initial assumptions for AI scenario"
                className="flex-1 text-xs bg-slate-900 text-white placeholder:text-slate-400 border border-white/15 rounded-md px-3 py-2"
              />
              <button
                type="submit"
                disabled={aiScLoading}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-md bg-[#0F4C5C] hover:bg-[#146478] disabled:opacity-60 text-white text-xs font-medium whitespace-nowrap shrink-0"
              >
                {aiScLoading ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                {aiScLoading ? 'Generating Branches...' : 'Generate 3 Scenario Branches'}
              </button>
            </div>

            {aiScError && (
              <div role="alert" className="p-3 rounded-md bg-red-950/70 border border-red-400/40 text-xs text-red-100">
                {aiScError}
              </div>
            )}

            {aiScDrafts.length > 0 && (
              <div className="space-y-3 pt-3 border-t border-white/10">
                <AiDraftNotice compact isAiGeneratedFallback />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-slate-200 max-w-3xl leading-relaxed">{aiScOverview}</p>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        aiScDrafts.forEach((d) =>
                          onAddScenario({
                            title: `${d.title}${d.branchType ? ` (${d.branchType})` : ''}`,
                            countryId: aiScCountryId || undefined,
                            horizon: d.horizon || aiScHorizon,
                            assumptions: d.assumptions,
                            projectedOutcomes: d.projectedOutcomes,
                            watchIndicators: d.watchIndicators,
                            confidence: d.confidence,
                          })
                        );
                        setAiScDrafts([]);
                        setAiScOverview(null);
                        onNotify('Saved all generated scenario branches.');
                      }}
                      className="px-2.5 py-1.5 rounded bg-white text-slate-900 text-[11px] font-medium hover:bg-slate-100"
                    >
                      Save All ({aiScDrafts.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAiScDrafts([]);
                        setAiScOverview(null);
                      }}
                      className="text-[11px] text-slate-300 hover:text-white"
                    >
                      Clear
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                  {aiScDrafts.map((draft, idx) => (
                    <div
                      key={`${draft.title}-${idx}`}
                      className="bg-slate-900/90 border border-white/10 rounded-lg p-4 flex flex-col justify-between gap-3 text-xs"
                    >
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-mono text-[10px] uppercase tracking-wider text-[#6FD0DF]">
                            {draft.branchType} · {draft.probabilityBand}
                          </span>
                          <span className="font-mono text-[10px] text-slate-300">
                            {draft.confidence}
                          </span>
                        </div>
                        <h3 className="font-display text-sm font-semibold text-white">
                          {draft.title}
                        </h3>
                        <div>
                          <p className="text-[11px] font-semibold text-amber-300 mb-0.5">
                            Assumptions
                          </p>
                          <ul className="list-disc list-inside text-slate-300 space-y-0.5">
                            {draft.assumptions.map((a, i) => (
                              <li key={i}>{a}</li>
                            ))}
                          </ul>
                        </div>
                        <div>
                          <p className="text-[11px] font-semibold text-slate-200 mb-0.5">
                            Projected Outcomes
                          </p>
                          <ul className="list-disc list-inside text-slate-300 space-y-0.5">
                            {draft.projectedOutcomes.map((o, i) => (
                              <li key={i}>{o}</li>
                            ))}
                          </ul>
                        </div>
                        <div>
                          <p className="text-[11px] font-semibold text-slate-200 mb-0.5">
                            Watch Indicators
                          </p>
                          <ul className="list-disc list-inside text-slate-400 space-y-0.5">
                            {draft.watchIndicators.map((w, i) => (
                              <li key={i}>{w}</li>
                            ))}
                          </ul>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => saveScenarioDraft(draft)}
                        className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded bg-[#0F4C5C] hover:bg-[#146478] text-white text-xs font-medium"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Save Scenario Branch
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </form>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {scenarios.map((scn) => {
              const simOpen = simScenarioId === scn.id;
              const simResult = simResultById[scn.id];
              const simErr = simErrorById[scn.id];
              const simBusy = simLoadingId === scn.id;

              return (
                <article
                  key={scn.id}
                  className="bg-white border border-[#E2E6EA] rounded-lg p-5 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="font-display text-base font-semibold text-slate-900">
                        {scn.title}
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {getCountryName(scn.countryId)} · Horizon: {scn.horizon} · Confidence:{' '}
                        {scn.confidence}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setSimScenarioId(simOpen ? null : scn.id);
                          setSimShockPrompt('');
                        }}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium border transition-colors ${
                          simOpen
                            ? 'bg-[#0F4C5C] text-white border-[#0F4C5C]'
                            : 'bg-white text-[#0F4C5C] border-[#0F4C5C]/30 hover:bg-[#0F4C5C]/5'
                        }`}
                      >
                        <Play className="h-3 w-3" />
                        Simulate Shock
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteScenario(scn.id)}
                        aria-label={`Delete scenario ${scn.title}`}
                        className="p-1 text-slate-400 hover:text-red-600 rounded"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2.5 text-xs">
                    <div className="p-3 rounded bg-amber-50 border border-amber-200">
                      <p className="font-semibold text-amber-900 mb-1">
                        Explicit Assumptions (Not Predictions)
                      </p>
                      <ul className="list-disc list-inside text-amber-900/90 space-y-0.5">
                        {scn.assumptions.map((a, idx) => (
                          <li key={idx}>{a}</li>
                        ))}
                      </ul>
                    </div>

                    <div className="p-3 rounded bg-[#F8F9FA] border border-[#E2E6EA]">
                      <p className="font-semibold text-slate-900 mb-1">Projected Outcomes</p>
                      <ul className="list-disc list-inside text-slate-700 space-y-0.5">
                        {scn.projectedOutcomes.map((o, idx) => (
                          <li key={idx}>{o}</li>
                        ))}
                      </ul>
                    </div>

                    <div>
                      <p className="font-semibold text-slate-800 mb-1">Watch Indicators</p>
                      <ul className="list-disc list-inside text-slate-600 space-y-0.5">
                        {scn.watchIndicators.map((w, idx) => (
                          <li key={idx}>{w}</li>
                        ))}
                      </ul>
                    </div>
                  </div>

                  {simOpen && (
                    <div className="pt-3 border-t border-[#E2E6EA] space-y-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-semibold text-slate-900 flex items-center gap-1.5">
                          <Sparkles className="h-3.5 w-3.5 text-[#0F4C5C]" />
                          What-If Red-Team Simulation
                        </p>
                        <button
                          type="button"
                          onClick={() => setSimScenarioId(null)}
                          aria-label="Close simulation panel"
                          className="text-slate-400 hover:text-slate-700"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        {[
                          'Energy prices spike +35% for two quarters',
                          'Key port or corridor disrupted for 21 days',
                          'Sudden regulatory or sanctions policy shift',
                        ].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setSimShockPrompt(preset)}
                            className="px-2 py-1 rounded border border-[#E2E6EA] bg-[#F8F9FA] hover:bg-slate-100 text-[11px] text-slate-700"
                          >
                            {preset}
                          </button>
                        ))}
                      </div>

                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={simShockPrompt}
                          onChange={(e) => setSimShockPrompt(e.target.value)}
                          placeholder="Inject a shock, policy change, or disrupted assumption..."
                          aria-label="What-if simulation shock"
                          className="flex-1 text-xs border border-[#E2E6EA] rounded px-2.5 py-2"
                        />
                        <button
                          type="button"
                          disabled={simBusy}
                          onClick={() => handleRunSimulation(scn)}
                          className="inline-flex items-center gap-1.5 px-3 py-2 rounded bg-[#0B1220] hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-medium whitespace-nowrap"
                        >
                          {simBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Play className="h-3.5 w-3.5" />
                          )}
                          {simBusy ? 'Simulating...' : 'Run'}
                        </button>
                      </div>

                      {simErr && (
                        <div role="alert" className="p-2.5 rounded bg-red-50 border border-red-200 text-red-800">
                          {simErr}
                        </div>
                      )}
                    </div>
                  )}

                  {simResult && (
                    <div className="p-3.5 rounded-md bg-slate-50 border border-slate-300 space-y-2.5 text-xs">
                      <AiDraftNotice compact isAiGeneratedFallback />
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-semibold text-slate-900 flex items-center gap-1.5">
                          <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                          Simulation Result · Updated Confidence:{' '}
                          <span className="font-mono text-[#0F4C5C]">
                            {simResult.updatedConfidence}
                          </span>
                        </p>
                        <button
                          type="button"
                          onClick={() =>
                            setSimResultById((prev) => {
                              const next = { ...prev };
                              delete next[scn.id];
                              return next;
                            })
                          }
                          className="text-[11px] text-slate-500 hover:text-slate-800"
                        >
                          Clear
                        </button>
                      </div>

                      <p className="text-slate-700 leading-relaxed">{simResult.simulationSummary}</p>

                      {simResult.brokenAssumptions.length > 0 && (
                        <div className="space-y-1">
                          <p className="font-semibold text-amber-900">Assumptions Under Stress</p>
                          <ul className="space-y-1">
                            {simResult.brokenAssumptions.map((ba, i) => (
                              <li
                                key={i}
                                className="p-2 rounded bg-amber-50 border border-amber-200 text-amber-950"
                              >
                                <span className="font-semibold">[{ba.severity}] {ba.assumption}:</span>{' '}
                                {ba.whyItBreaks}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      {simResult.cascadingEffects.length > 0 && (
                        <div className="space-y-1">
                          <p className="font-semibold text-slate-900">Cascading Effects</p>
                          <ul className="space-y-1">
                            {simResult.cascadingEffects.map((ce, i) => (
                              <li key={i} className="text-slate-700">
                                <span className="font-mono text-[10px] font-semibold text-[#0F4C5C] mr-1">
                                  {ce.order} ({ce.domain}):
                                </span>
                                {ce.effect}
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                      <p className="text-slate-800">
                        <span className="font-semibold">Forecast Shift:</span> {simResult.forecastShift}
                      </p>

                      {simResult.recommendedWatchIndicators.length > 0 && (
                        <div>
                          <p className="font-semibold text-slate-800 mb-0.5">
                            New Watch Indicators
                          </p>
                          <ul className="list-disc list-inside text-slate-600 space-y-0.5">
                            {simResult.recommendedWatchIndicators.map((ind, i) => (
                              <li key={i}>{ind}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>

          <form
            onSubmit={handleAddScenario}
            className="bg-white border border-[#E2E6EA] rounded-lg p-5 space-y-3"
          >
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Build Scenario Model
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <input
                type="text"
                required
                value={scTitle}
                onChange={(e) => setScTitle(e.target.value)}
                placeholder="Scenario title"
                aria-label="Scenario title"
                className="text-xs border border-[#E2E6EA] rounded px-3 py-2"
              />
              <select
                value={scCountry}
                onChange={(e) => setScCountry(e.target.value)}
                aria-label="Scenario country"
                className="text-xs border border-[#E2E6EA] rounded px-2.5 py-2"
              >
                <option value="">Global / Multi-country</option>
                {countries.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={scHorizon}
                onChange={(e) => setScHorizon(e.target.value)}
                placeholder="Horizon (e.g. 6–12 Months)"
                aria-label="Scenario horizon"
                className="text-xs border border-[#E2E6EA] rounded px-3 py-2"
              />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <textarea
                rows={3}
                value={scAssumptions}
                onChange={(e) => setScAssumptions(e.target.value)}
                placeholder="Assumptions (one per line)..."
                aria-label="Scenario assumptions"
                className="text-xs border border-[#E2E6EA] rounded px-3 py-2"
              />
              <textarea
                rows={3}
                value={scOutcomes}
                onChange={(e) => setScOutcomes(e.target.value)}
                placeholder="Projected outcomes (one per line)..."
                aria-label="Projected outcomes"
                className="text-xs border border-[#E2E6EA] rounded px-3 py-2"
              />
              <textarea
                rows={3}
                value={scIndicators}
                onChange={(e) => setScIndicators(e.target.value)}
                placeholder="Watch indicators (one per line)..."
                aria-label="Watch indicators"
                className="text-xs border border-[#E2E6EA] rounded px-3 py-2"
              />
            </div>
            <button
              type="submit"
              className="px-4 py-2 rounded bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-xs font-medium"
            >
              Save Scenario
            </button>
          </form>

          <ForecastBacktestPanel
            records={forecastBacktests}
            countries={countries}
            onAddBacktest={onAddBacktest}
            onResolveBacktest={onResolveBacktest}
            onDeleteBacktest={onDeleteBacktest}
          />
        </div>
      )}

      {tab === 'framework' && (
        <div className="space-y-5">
          <div className="bg-white border border-[#E2E6EA] rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Custom Weighted Scoring Methodology
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Adjust criteria weights and score countries from 0 to 5. Total weight:{' '}
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {totalWeight}
                  </span>
                </p>
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!newCritLabel.trim()) return;
                  onAddCriterion(newCritLabel.trim(), Number(newCritWeight) || 10);
                  setNewCritLabel('');
                }}
                className="flex items-center gap-2"
              >
                <input
                  type="text"
                  value={newCritLabel}
                  onChange={(e) => setNewCritLabel(e.target.value)}
                  placeholder="New criterion"
                  aria-label="New criterion label"
                  className="text-xs border border-[#E2E6EA] rounded px-2.5 py-1.5 w-36"
                />
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={newCritWeight}
                  onChange={(e) => setNewCritWeight(e.target.value)}
                  aria-label="New criterion weight"
                  className="text-xs font-mono border border-[#E2E6EA] rounded px-2 py-1.5 w-16"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded bg-[#0F4C5C] text-white text-xs font-medium"
                >
                  Add
                </button>
              </form>
            </div>

            <div className="overflow-x-auto border border-[#E2E6EA] rounded-lg">
              <table className="w-full text-left border-collapse min-w-[680px]">
                <thead>
                  <tr className="bg-[#F8F9FA] border-b border-[#E2E6EA] text-xs font-medium text-slate-500">
                    <th className="py-3 px-4">Country</th>
                    {frameworkCriteria.map((crit) => (
                      <th key={crit.id} className="py-3 px-3 border-l border-[#E2E6EA]">
                        <div className="flex items-start justify-between gap-1.5">
                          <span className="text-slate-900 font-semibold">{crit.label}</span>
                          {frameworkCriteria.length > 1 && (
                            <button
                              type="button"
                              onClick={() => onDeleteCriterion(crit.id)}
                              aria-label={`Delete criterion ${crit.label}`}
                              title={`Delete ${crit.label}`}
                              className="p-0.5 text-slate-400 hover:text-red-600 rounded shrink-0"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          )}
                        </div>
                        <label className="mt-1 flex items-center gap-1 text-[10px] text-slate-500">
                          Wt
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={crit.weight}
                            onChange={(e) =>
                              onUpdateCriterionWeight(crit.id, Number(e.target.value) || 0)
                            }
                            aria-label={`Weight for ${crit.label}`}
                            className="w-12 font-mono bg-white border border-[#E2E6EA] rounded px-1 py-0.5 text-slate-900"
                          />
                        </label>
                      </th>
                    ))}
                    <th className="py-3 px-4 text-right border-l border-[#E2E6EA] text-slate-900">
                      Index (0–100)
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E6EA] text-xs">
                  {countries.map((country) => {
                    const row = frameworkScores.find((r) => r.countryId === country.id);
                    const scores = row?.scores ?? {};
                    const idx = computeWeightedScore(frameworkCriteria, scores);
                    return (
                      <tr key={country.id}>
                        <td className="py-3 px-4 font-semibold text-slate-900">
                          {country.name}
                        </td>
                        {frameworkCriteria.map((crit) => (
                          <td key={crit.id} className="py-3 px-3 border-l border-[#E2E6EA]">
                            <input
                              type="number"
                              min={0}
                              max={5}
                              step={0.5}
                              value={scores[crit.id] ?? 0}
                              onChange={(e) =>
                                onUpdateFrameworkScore(
                                  country.id,
                                  crit.id,
                                  Math.min(5, Math.max(0, Number(e.target.value) || 0))
                                )
                              }
                              aria-label={`${country.name} score for ${crit.label}`}
                              className="w-16 font-mono bg-[#F8F9FA] border border-[#E2E6EA] rounded px-2 py-1 text-slate-900 tabular-nums"
                            />
                          </td>
                        ))}
                        <td className="py-3 px-4 text-right border-l border-[#E2E6EA] font-mono text-sm font-semibold text-[#0F4C5C] tabular-nums">
                          {idx}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
