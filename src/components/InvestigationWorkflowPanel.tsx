import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  CheckCircle2,
  Database,
  FileBarChart2,
  GitBranch,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  Scale,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  EVIDENCE_CLASSES,
  WARNING_CATEGORIES,
  type AchMatrix,
  type CausalEdge,
  type CausalNode,
  type ConfidenceAssumptionEntry,
  type ConfidenceRating,
  type ContradictionRecord,
  type CountryProfile,
  type EvidenceClass,
  type EvidenceConclusion,
  type HumintSource,
  type IndicatorAlert,
  type InfoCredibility,
  type InformationGapRecord,
  type InformationRequirement,
  type IntelCase,
  type IntelligenceInvestigation,
  type InvestigationIndicator,
  type LabTab,
  type MapPin,
  type NewsDispatch,
  type NormalizedEvidenceItem,
  type PestleBoard,
  type RequirementPriority,
  type RequirementStatus,
  type ResearchItem,
  type RiskDependencyItem,
  type ScenarioModel,
  type SourceReliability,
  type SwotBoard,
  type TimelineEvent,
  type WarningCategory,
} from '../types/intel';
import {
  analyzeCausalChain,
  auditInformationRequirements,
  computeAssumptionConfidenceAssessment,
  computeMissingProvenance,
  detectInvestigationContradictionsAndGaps,
  harvestWorkspaceEvidence,
  summarizeEvidencePool,
  validateConclusionTraceability,
} from '../utils/analysisEngine';
import { computeAchEvaluation } from '../utils/stage2Engine';
import { createAiDraftMeta, runInvestigationAssistAi } from '../utils/ai';
import { nowIstDate, nowIstLabel } from '../utils/time';
import { AiDraftNotice } from './AiDraftNotice';
import { CausalAnalysisPanel } from './CausalAnalysisPanel';

type WorkflowStage =
  | 'question_pir'
  | 'evidence'
  | 'contradictions_gaps'
  | 'frameworks'
  | 'confidence'
  | 'judgment_brief';

interface InvestigationWorkflowPanelProps {
  investigations: IntelligenceInvestigation[];
  selectedInvestigationId?: string;
  onSelectInvestigation?: (id: string) => void;
  countries: CountryProfile[];
  cases: IntelCase[];
  researchItems: ResearchItem[];
  humintSources: HumintSource[];
  alerts: IndicatorAlert[];
  pins: MapPin[];
  newsDispatches: NewsDispatch[];
  timelineEvents: TimelineEvent[];
  achMatrices: AchMatrix[];
  conclusions: EvidenceConclusion[];
  swotByCountry: Record<string, SwotBoard>;
  pestleByCountry: Record<string, PestleBoard>;
  riskDependencies: RiskDependencyItem[];
  scenarios: ScenarioModel[];
  currentReviewerLabel?: string;
  onSaveInvestigation: (inv: IntelligenceInvestigation) => void;
  onDeleteInvestigation: (id: string) => void;
  onSaveAchMatrix: (matrix: AchMatrix) => void;
  onJumpToTab: (tab: LabTab) => void;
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
  onNotify: (msg: string) => void;
}

const STAGES: Array<{ id: WorkflowStage; label: string }> = [
  { id: 'question_pir', label: '1. Question & PIRs' },
  { id: 'evidence', label: '2. Evidence & Provenance' },
  { id: 'contradictions_gaps', label: '3. Contradictions & Gaps' },
  { id: 'frameworks', label: '4. ACH, Causal & Matrices' },
  { id: 'confidence', label: '5. Assumptions & Confidence' },
  { id: 'judgment_brief', label: '6. Indicators & Executive Brief' },
];

export function InvestigationWorkflowPanel({
  investigations,
  selectedInvestigationId,
  onSelectInvestigation,
  countries,
  cases,
  researchItems,
  humintSources,
  alerts,
  pins,
  newsDispatches,
  timelineEvents,
  achMatrices,
  conclusions,
  swotByCountry,
  pestleByCountry,
  riskDependencies,
  scenarios,
  currentReviewerLabel = 'Analyst',
  onSaveInvestigation,
  onDeleteInvestigation,
  onSaveAchMatrix,
  onJumpToTab,
  onPromoteIndicatorToAlert,
  onSyncCausalToGraph,
  onOpenReportForInvestigation,
  onNotify,
}: InvestigationWorkflowPanelProps) {
  const [localSelectedId, setLocalSelectedId] = useState<string>(
    selectedInvestigationId || investigations[0]?.id || ''
  );
  const [stage, setStage] = useState<WorkflowStage>('question_pir');
  const [showNewForm, setShowNewForm] = useState(false);

  // New investigation modal/inline fields
  const [newTitle, setNewTitle] = useState('');
  const [newQuestion, setNewQuestion] = useState('');
  const [newScope, setNewScope] = useState('');
  const [newCountryId, setNewCountryId] = useState(countries[0]?.id ?? '');
  const [newCaseId, setNewCaseId] = useState(cases[0]?.id ?? '');

  // Stage 1: PIR / IR creation fields
  const [irQuestion, setIrQuestion] = useState('');
  const [irPriority, setIrPriority] = useState<RequirementPriority>('PIR');
  const [irDomain, setIrDomain] = useState('Maritime & Trade');
  const [irRationale, setIrRationale] = useState('');
  const [irGapNote, setIrGapNote] = useState('');

  // Stage 2: Custom public-source evidence form
  const [evTitle, setEvTitle] = useState('');
  const [evClass, setEvClass] = useState<EvidenceClass>('Single-source reporting');
  const [evSource, setEvSource] = useState('');
  const [evUrl, setEvUrl] = useState('');
  const [evDate, setEvDate] = useState(nowIstDate());
  const [evAuthor, setEvAuthor] = useState('');
  const [evRel, setEvRel] = useState<SourceReliability>('C');
  const [evCred, setEvCred] = useState<InfoCredibility>('3');
  const [evGroup, setEvGroup] = useState('');
  const [evSummary, setEvSummary] = useState('');
  const [evStance, setEvStance] =
    useState<NormalizedEvidenceItem['stance']>('Diagnostic / Neutral');

  // Stage 3: Manual contradiction & gap forms
  const [contraKind, setContraKind] =
    useState<ContradictionRecord['kind']>('Cross-Source Conflict');
  const [contraSeverity, setContraSeverity] = useState<'High' | 'Moderate'>('Moderate');
  const [contraDesc, setContraDesc] = useState('');
  const [gapDesc, setGapDesc] = useState('');
  const [gapDomain, setGapDomain] = useState('Collection');
  const [gapSeverity, setGapSeverity] = useState<InformationGapRecord['severity']>('Moderate');
  const [gapPlan, setGapPlan] = useState('');

  // Stage 5: Assumption form
  const [asmStatement, setAsmStatement] = useState('');
  const [asmCrit, setAsmCrit] =
    useState<ConfidenceAssumptionEntry['criticality']>('Keystone');
  const [asmPlaus, setAsmPlaus] =
    useState<ConfidenceAssumptionEntry['plausibility']>('Moderate');
  const [asmImpact, setAsmImpact] =
    useState<ConfidenceAssumptionEntry['impactIfFalse']>('Shifts Confidence Down');

  // Stage 6: Indicator form
  const [indTitle, setIndTitle] = useState('');
  const [indDomain, setIndDomain] = useState<WarningCategory>('Maritime disruption');
  const [indPolarity, setIndPolarity] =
    useState<InvestigationIndicator['polarity']>('Confirming');
  const [indThreshold, setIndThreshold] = useState('');
  const [indBaseline, setIndBaseline] = useState('');
  const [indCurrent, setIndCurrent] = useState('');

  // AI loading state
  const [aiModeBusy, setAiModeBusy] = useState<string | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);

  const effectiveId = selectedInvestigationId || localSelectedId;
  const activeInv =
    investigations.find((i) => i.id === effectiveId) ?? investigations[0] ?? null;

  const selectInv = (id: string) => {
    setLocalSelectedId(id);
    onSelectInvestigation?.(id);
  };

  const patchInv = (patch: Partial<IntelligenceInvestigation>) => {
    if (!activeInv) return;
    onSaveInvestigation({
      ...activeInv,
      ...patch,
      updatedAt: nowIstLabel(),
    });
  };

  const activeCountry = countries.find((c) => c.id === activeInv?.countryId);
  const activeCase = cases.find((c) => c.id === activeInv?.caseId);

  const evidenceSummary = useMemo(
    () => (activeInv ? summarizeEvidencePool(activeInv.evidencePool) : null),
    [activeInv]
  );
  const reqAudit = useMemo(
    () =>
      activeInv
        ? auditInformationRequirements(activeInv.requirements, activeInv.evidencePool)
        : null,
    [activeInv]
  );
  const confidenceReport = useMemo(
    () => (activeInv ? computeAssumptionConfidenceAssessment(activeInv) : null),
    [activeInv]
  );
  const traceability = useMemo(
    () => (activeInv ? validateConclusionTraceability(activeInv) : null),
    [activeInv]
  );
  const causalReport = useMemo(
    () =>
      activeInv ? analyzeCausalChain(activeInv.causalNodes, activeInv.causalEdges) : null,
    [activeInv]
  );

  const linkedAch = achMatrices.find((m) => m.id === activeInv?.linkedAchMatrixId);
  const linkedAchEval = useMemo(
    () => (linkedAch ? computeAchEvaluation(linkedAch) : null),
    [linkedAch]
  );
  const linkedConclusion = conclusions.find((c) => c.id === activeInv?.linkedConclusionId);

  const handleCreateInvestigation = (e: React.FormEvent) => {
    e.preventDefault();
    if (newTitle.trim().length < 4 || newQuestion.trim().length < 10) return;
    const harvested = harvestWorkspaceEvidence(
      { researchItems, humintSources, alerts, pins, newsDispatches, timelineEvents, countries },
      { countryId: newCountryId || undefined, caseId: newCaseId || undefined }
    );
    const created: IntelligenceInvestigation = {
      id: `inv-${Date.now()}`,
      title: newTitle.trim(),
      intelligenceQuestion: newQuestion.trim(),
      scopeNote: newScope.trim() || '30–90 day strategic scope',
      countryId: newCountryId || undefined,
      caseId: newCaseId || undefined,
      createdAt: nowIstLabel(),
      updatedAt: nowIstLabel(),
      requirements: [],
      evidencePool: harvested,
      contradictions: [],
      gaps: [],
      linkedScenarioIds: [],
      linkedRiskIds: [],
      causalNodes: [],
      causalEdges: [],
      assumptions: [],
      indicators: [],
      analystJudgment: '',
      executiveBriefSummary: '',
      judgmentProbabilityPct: 50,
      judgmentConfidence: 'Low',
      supportingEvidenceIds: [],
      contradictoryEvidenceIds: [],
    };
    onSaveInvestigation(created);
    selectInv(created.id);
    setShowNewForm(false);
    setNewTitle('');
    setNewQuestion('');
    setNewScope('');
    onNotify(`Created investigation "${created.title}" with ${harvested.length} harvested records.`);
  };

  const handleHarvestFromWorkspace = () => {
    if (!activeInv) return;
    const candidates = harvestWorkspaceEvidence(
      { researchItems, humintSources, alerts, pins, newsDispatches, timelineEvents, countries },
      { countryId: activeInv.countryId, caseId: activeInv.caseId }
    );
    const existingIds = new Set(activeInv.evidencePool.map((e) => e.id));
    const additions = candidates.filter((c) => !existingIds.has(c.id));
    if (additions.length === 0) {
      onNotify('All matching Research, HUMINT, Country, GEOINT, Alert, News & Timeline items are already in this investigation.');
      return;
    }
    patchInv({ evidencePool: [...activeInv.evidencePool, ...additions] });
    onNotify(`Harvested ${additions.length} additional public-source evidence item(s) across modules.`);
  };

  const handleAddRequirement = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeInv || !irQuestion.trim()) return;
    const nextReq: InformationRequirement = {
      id: `ir-${Date.now()}`,
      question: irQuestion.trim(),
      priority: irPriority,
      domain: irDomain.trim() || 'Strategic',
      status: 'Open',
      rationale: irRationale.trim() || 'Addresses core intelligence question.',
      linkedEvidenceIds: [],
      gapNote: irGapNote.trim() || undefined,
    };
    patchInv({ requirements: [...activeInv.requirements, nextReq] });
    setIrQuestion('');
    setIrRationale('');
    setIrGapNote('');
  };

  const handleAddCustomEvidence = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeInv || !evTitle.trim() || !evSummary.trim()) return;
    const source = evSource.trim() || 'Unrecorded';
    const dateStr = evDate.trim() || 'Unrecorded';
    const author = evAuthor.trim() || 'Unrecorded';
    const item: NormalizedEvidenceItem = {
      id: `ev-pub-${Date.now()}`,
      originModule: 'Custom Public Source',
      title: evTitle.trim(),
      summary: evSummary.trim(),
      classification: evClass,
      source,
      sourceUrl: evUrl.trim() || undefined,
      dateStr,
      author,
      reliability: evRel,
      credibility: evCred,
      independentGroup: evGroup.trim() || source,
      missingProvenance: computeMissingProvenance({ source, dateStr, author, reliability: evRel }),
      stance: evStance,
    };
    const nextSup =
      evStance === 'Supports Judgment'
        ? [...activeInv.supportingEvidenceIds, item.id]
        : activeInv.supportingEvidenceIds;
    const nextCon =
      evStance === 'Contradicts Judgment'
        ? [...activeInv.contradictoryEvidenceIds, item.id]
        : activeInv.contradictoryEvidenceIds;
    patchInv({
      evidencePool: [item, ...activeInv.evidencePool],
      supportingEvidenceIds: nextSup,
      contradictoryEvidenceIds: nextCon,
    });
    setEvTitle('');
    setEvSource('');
    setEvUrl('');
    setEvAuthor('');
    setEvGroup('');
    setEvSummary('');
    onNotify('Added public-source evidence item with provenance validation.');
  };

  const toggleEvidenceStanceLink = (evId: string, target: 'support' | 'contradict') => {
    if (!activeInv) return;
    if (target === 'support') {
      const has = activeInv.supportingEvidenceIds.includes(evId);
      const nextSup = has
        ? activeInv.supportingEvidenceIds.filter((id) => id !== evId)
        : [...activeInv.supportingEvidenceIds, evId];
      const nextCon = activeInv.contradictoryEvidenceIds.filter((id) => id !== evId);
      const nextPool = activeInv.evidencePool.map((ev) =>
        ev.id === evId
          ? {
              ...ev,
              stance: (has ? 'Diagnostic / Neutral' : 'Supports Judgment') as NormalizedEvidenceItem['stance'],
            }
          : ev
      );
      patchInv({
        supportingEvidenceIds: nextSup,
        contradictoryEvidenceIds: nextCon,
        evidencePool: nextPool,
      });
    } else {
      const has = activeInv.contradictoryEvidenceIds.includes(evId);
      const nextCon = has
        ? activeInv.contradictoryEvidenceIds.filter((id) => id !== evId)
        : [...activeInv.contradictoryEvidenceIds, evId];
      const nextSup = activeInv.supportingEvidenceIds.filter((id) => id !== evId);
      const nextPool = activeInv.evidencePool.map((ev) =>
        ev.id === evId
          ? {
              ...ev,
              stance: (has ? 'Diagnostic / Neutral' : 'Contradicts Judgment') as NormalizedEvidenceItem['stance'],
            }
          : ev
      );
      patchInv({
        supportingEvidenceIds: nextSup,
        contradictoryEvidenceIds: nextCon,
        evidencePool: nextPool,
      });
    }
  };

  const handleRunContradictionGapScan = () => {
    if (!activeInv) return;
    const scopedResearch = activeInv.countryId
      ? researchItems.filter((r) => r.countryId === activeInv.countryId || !r.countryId)
      : researchItems;
    const scan = detectInvestigationContradictionsAndGaps(
      activeInv,
      scopedResearch,
      humintSources
    );
    patchInv({
      contradictions: scan.contradictions,
      gaps: scan.gaps,
    });
    onNotify(
      `Audit complete: ${scan.contradictions.length} contradiction(s) and ${scan.gaps.length} gap(s) logged.`
    );
  };

  const handleCreateLinkedAchMatrix = () => {
    if (!activeInv) return;
    const matrixId = `ach-${Date.now()}`;
    const h1Id = `${matrixId}-h1`;
    const h2Id = `${matrixId}-h2`;
    const h3Id = `${matrixId}-h3`;
    const rows = activeInv.evidencePool.slice(0, 8).map((ev, idx) => ({
      id: `${matrixId}-row-${idx + 1}`,
      statement: `${ev.title}: ${ev.summary.slice(0, 140)}`,
      infoType: (ev.classification === 'Hypothesis' || ev.classification === 'Analytical inference'
        ? 'Assumption'
        : 'Report') as AchMatrix['evidenceRows'][number]['infoType'],
      credibility: (ev.reliability === 'A' || ev.reliability === 'B'
        ? 'H'
        : ev.reliability === 'C'
        ? 'M'
        : 'L') as AchMatrix['evidenceRows'][number]['credibility'],
      sourceRef: `${ev.author} (${ev.source})`,
      sourceReliability: ev.reliability,
      dateStr: ev.dateStr,
      scores: {
        [h1Id]: (ev.stance === 'Supports Judgment' ? 'CC' : ev.stance === 'Contradicts Judgment' ? 'II' : 'C') as AchMatrix['evidenceRows'][number]['scores'][string],
        [h2Id]: (ev.stance === 'Contradicts Judgment' ? 'CC' : 'C') as AchMatrix['evidenceRows'][number]['scores'][string],
        [h3Id]: 'N/A' as AchMatrix['evidenceRows'][number]['scores'][string],
      },
    }));
    const newMatrix: AchMatrix = {
      id: matrixId,
      title: `ACH — ${activeInv.title}`,
      question: activeInv.intelligenceQuestion,
      countryId: activeInv.countryId,
      caseId: activeInv.caseId,
      updatedAt: nowIstDate(),
      hypotheses: [
        { id: h1Id, code: 'H1', label: 'Primary structural hypothesis (aligns with leading assessment)', priorPct: 40 },
        { id: h2Id, code: 'H2', label: 'Alternative exogenous / cyclical driver', priorPct: 35 },
        { id: h3Id, code: 'H3', label: 'Noise, reporting artifact, or transient disruption', priorPct: 25 },
      ],
      evidenceRows: rows,
    };
    onSaveAchMatrix(newMatrix);
    patchInv({ linkedAchMatrixId: matrixId });
    onNotify(`Created and linked ACH matrix with ${rows.length} evidence rows.`);
  };

  const handleAiAssist = async (
    mode: 'requirements' | 'contradictions_gaps' | 'indicators' | 'executive_brief'
  ) => {
    if (!activeInv) return;
    setAiModeBusy(mode);
    setAiError(null);
    try {
      const evidenceSummary = activeInv.evidencePool
        .slice(0, 14)
        .map(
          (e) =>
            `[${e.id}] (${e.classification}, ${e.reliability}${e.credibility}, ${e.dateStr}, Author:${e.author}) ${e.title}: ${e.summary}`
        )
        .join('\n');
      const res = await runInvestigationAssistAi({
        mode,
        intelligenceQuestion: activeInv.intelligenceQuestion,
        scopeNote: activeInv.scopeNote,
        evidenceSummary,
      });
      const aiMeta = createAiDraftMeta(res.generatedAt, res.aiModel);

      if (mode === 'requirements') {
        const raw = Array.isArray(res.result.requirements) ? res.result.requirements : [];
        const added: InformationRequirement[] = raw.slice(0, 5).map((r, i) => {
          const obj = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>;
          return {
            id: `ir-ai-${Date.now()}-${i}`,
            question: String(obj.question || 'Collection requirement'),
            priority: obj.priority === 'PIR' ? 'PIR' : 'IR',
            domain: String(obj.domain || 'Strategic'),
            status: 'Open',
            rationale: String(obj.rationale || ''),
            linkedEvidenceIds: [],
            gapNote: typeof obj.gapNote === 'string' ? obj.gapNote : undefined,
            aiDraftMeta: aiMeta,
          };
        });
        patchInv({ requirements: [...activeInv.requirements, ...added] });
        onNotify(`Added ${added.length} AI-drafted Information Requirements (Pending Human Review).`);
      } else if (mode === 'contradictions_gaps') {
        const rawC = Array.isArray(res.result.contradictions) ? res.result.contradictions : [];
        const rawG = Array.isArray(res.result.gaps) ? res.result.gaps : [];
        const validIds = new Set(activeInv.evidencePool.map((e) => e.id));
        const addedC: ContradictionRecord[] = rawC.slice(0, 4).map((c, i) => {
          const obj = (c && typeof c === 'object' ? c : {}) as Record<string, unknown>;
          return {
            id: `contra-ai-${Date.now()}-${i}`,
            kind: (['Cross-Source Conflict', 'Credibility Mismatch', 'Temporal Divergence', 'Analytical Challenge'].includes(
              String(obj.kind)
            )
              ? String(obj.kind)
              : 'Analytical Challenge') as ContradictionRecord['kind'],
            severity: obj.severity === 'High' ? 'High' : 'Moderate',
            description: String(obj.description || ''),
            linkedEvidenceIds: Array.isArray(obj.linkedEvidenceIds)
              ? obj.linkedEvidenceIds.map(String).filter((id) => validIds.has(id))
              : [],
            resolutionStatus: 'Unresolved',
            aiDraftMeta: aiMeta,
          };
        });
        const addedG: InformationGapRecord[] = rawG.slice(0, 4).map((g, i) => {
          const obj = (g && typeof g === 'object' ? g : {}) as Record<string, unknown>;
          return {
            id: `gap-ai-${Date.now()}-${i}`,
            description: String(obj.description || ''),
            domain: String(obj.domain || 'Collection'),
            severity:
              obj.severity === 'Critical' || obj.severity === 'Minor' ? obj.severity : 'Moderate',
            collectionPlan: String(obj.collectionPlan || 'Verify via primary sources'),
            status: 'Open',
            aiDraftMeta: aiMeta,
          };
        });
        patchInv({
          contradictions: [...activeInv.contradictions, ...addedC],
          gaps: [...activeInv.gaps, ...addedG],
        });
        onNotify(
          `Added ${addedC.length} contradiction draft(s) and ${addedG.length} gap draft(s) for review.`
        );
      } else if (mode === 'indicators') {
        const rawI = Array.isArray(res.result.indicators) ? res.result.indicators : [];
        const addedI: InvestigationIndicator[] = rawI.slice(0, 5).map((ind, i) => {
          const obj = (ind && typeof ind === 'object' ? ind : {}) as Record<string, unknown>;
          const domainVal = WARNING_CATEGORIES.includes(obj.domain as WarningCategory)
            ? (obj.domain as WarningCategory)
            : 'Economic deterioration';
          return {
            id: `ind-ai-${Date.now()}-${i}`,
            title: String(obj.title || 'Watch indicator'),
            domain: domainVal,
            polarity: obj.polarity === 'Disconfirming' ? 'Disconfirming' : 'Confirming',
            threshold: String(obj.threshold || 'Verify threshold'),
            baseline: String(obj.baseline || 'Baseline unrecorded'),
            currentReading: 'Pending observation',
            linkedHypothesisCode:
              typeof obj.linkedHypothesisCode === 'string' ? obj.linkedHypothesisCode : undefined,
            status: 'Watching',
            aiDraftMeta: aiMeta,
          };
        });
        patchInv({ indicators: [...activeInv.indicators, ...addedI] });
        onNotify(`Added ${addedI.length} AI-drafted indicators (Pending Human Review).`);
      } else if (mode === 'executive_brief') {
        const rawAsms = Array.isArray(res.result.keystoneAssumptions)
          ? res.result.keystoneAssumptions
          : [];
        const existingSet = new Set(activeInv.assumptions.map((a) => a.statement.toLowerCase()));
        const addedAsms: ConfidenceAssumptionEntry[] = rawAsms
          .map(String)
          .filter((s) => s.trim() && !existingSet.has(s.trim().toLowerCase()))
          .slice(0, 3)
          .map((s, i) => ({
            id: `asm-ai-${Date.now()}-${i}`,
            statement: s.trim(),
            criticality: 'Keystone',
            plausibility: 'Moderate',
            impactIfFalse: 'Shifts Confidence Down',
            status: 'Active',
            linkedEvidenceIds: [],
            aiDraftMeta: aiMeta,
          }));
        const recConf = String(res.result.recommendedConfidence || 'Moderate');
        const nextConf: ConfidenceRating =
          recConf === 'High' || recConf === 'Low' ? recConf : 'Moderate';

        patchInv({
          analystJudgment: String(res.result.analystJudgment || activeInv.analystJudgment),
          executiveBriefSummary: String(
            res.result.executiveBriefSummary || activeInv.executiveBriefSummary
          ),
          judgmentConfidence: nextConf,
          assumptions: [...activeInv.assumptions, ...addedAsms],
          aiDraftMeta: aiMeta,
          humanApprovedBy: undefined,
          humanApprovedAt: undefined,
        });
        onNotify('Generated AI judgment & executive brief draft — awaiting human review.');
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI assist request failed.');
    } finally {
      setAiModeBusy(null);
    }
  };

  if (!activeInv) {
    return (
      <div className="rounded-lg border border-[#E2E6EA] bg-white p-6 text-center space-y-3">
        <p className="text-sm font-medium text-[#0F172A]">
          No intelligence investigations created yet.
        </p>
        <button
          type="button"
          onClick={() => setShowNewForm(true)}
          className="inline-flex items-center gap-1.5 rounded bg-[#0F4C5C] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0B3A47]"
        >
          <Plus className="h-4 w-4" />
          Start Intelligence Investigation
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Top Investigation Selector & Summary Header */}
      <div className="rounded-lg border border-[#E2E6EA] bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">
            <label htmlFor="investigation-select" className="text-xs font-semibold text-[#475569]">
              Active Investigation:
            </label>
            <select
              id="investigation-select"
              value={activeInv.id}
              onChange={(e) => selectInv(e.target.value)}
              className="rounded border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-semibold text-[#0F172A] max-w-full sm:max-w-md"
            >
              {investigations.map((inv) => (
                <option key={inv.id} value={inv.id}>
                  {inv.title}
                </option>
              ))}
            </select>
            {activeCountry && (
              <span className="rounded border border-[#E2E6EA] bg-[#F8FAFC] px-2 py-1 text-[11px] font-medium text-[#334155]">
                Country: {activeCountry.name}
              </span>
            )}
            {activeCase && (
              <span className="rounded border border-[#E2E6EA] bg-[#F8FAFC] px-2 py-1 text-[11px] font-medium text-[#334155]">
                Case: {activeCase.code}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowNewForm((prev) => !prev)}
              className="inline-flex items-center gap-1.5 rounded bg-[#0F4C5C] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0B3A47]"
            >
              <Plus className="h-3.5 w-3.5" />
              New Investigation
            </button>
            {onOpenReportForInvestigation && (
              <button
                type="button"
                onClick={() => onOpenReportForInvestigation(activeInv.id)}
                className="inline-flex items-center gap-1.5 rounded border border-[#0F4C5C]/40 bg-white px-3 py-1.5 text-xs font-semibold text-[#0F4C5C] hover:bg-[#0F4C5C]/5"
              >
                <FileBarChart2 className="h-3.5 w-3.5" />
                Open in Report Studio
              </button>
            )}
            {investigations.length > 1 && (
              <button
                type="button"
                aria-label={`Delete investigation ${activeInv.title}`}
                onClick={() => onDeleteInvestigation(activeInv.id)}
                className="inline-flex items-center gap-1 rounded border border-red-200 px-2.5 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* New Investigation Form */}
        {showNewForm && (
          <form
            onSubmit={handleCreateInvestigation}
            className="rounded border border-[#CBD5E1] bg-[#F8FAFC] p-3 grid grid-cols-1 sm:grid-cols-2 gap-3"
          >
            <div>
              <label className="block text-[11px] font-medium text-[#475569] mb-1">
                Investigation Title
              </label>
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="e.g., Red Sea Feeder Rerouting Impact Assessment"
                required
                className="w-full rounded border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#475569] mb-1">
                Scope &amp; Time Horizon
              </label>
              <input
                type="text"
                value={newScope}
                onChange={(e) => setNewScope(e.target.value)}
                placeholder="e.g., Q1–Q2 maritime transit & insurance exposure"
                className="w-full rounded border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-medium text-[#475569] mb-1">
                Core Intelligence Question
              </label>
              <input
                type="text"
                value={newQuestion}
                onChange={(e) => setNewQuestion(e.target.value)}
                placeholder="What specific causal or strategic question must the evidence resolve?"
                required
                className="w-full rounded border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#475569] mb-1">
                Primary Country Focus
              </label>
              <select
                value={newCountryId}
                onChange={(e) => setNewCountryId(e.target.value)}
                className="w-full rounded border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="">Global / Multi-Country</option>
                {countries.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.isoCode})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-[#475569] mb-1">
                Linked Case
              </label>
              <select
                value={newCaseId}
                onChange={(e) => setNewCaseId(e.target.value)}
                className="w-full rounded border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="">No specific case</option>
                {cases.map((cs) => (
                  <option key={cs.id} value={cs.id}>
                    {cs.code}: {cs.title}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowNewForm(false)}
                className="rounded border border-[#CBD5E1] bg-white px-3 py-1.5 text-xs font-medium text-[#475569]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded bg-[#0F4C5C] px-4 py-1.5 text-xs font-semibold text-white hover:bg-[#0B3A47]"
              >
                Create &amp; Auto-Harvest Evidence
              </button>
            </div>
          </form>
        )}

        {/* Executive Epistemic Metrics Strip (Flat, Tabular Numerals, Zero Decorative Dots) */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 pt-1">
          <div className="rounded border border-[#E2E6EA] bg-[#F8FAFC] px-3 py-2">
            <div className="text-[11px] text-[#64748B]">PIR / IR Coverage</div>
            <div className="font-mono text-sm font-semibold text-[#0F172A] tabular-nums">
              {reqAudit?.satisfiedCount ?? 0}/{reqAudit?.totalCount ?? 0} ({reqAudit?.coveragePct ?? 0}%)
            </div>
          </div>
          <div className="rounded border border-[#E2E6EA] bg-[#F8FAFC] px-3 py-2">
            <div className="text-[11px] text-[#64748B]">Evidence &amp; Families</div>
            <div className="font-mono text-sm font-semibold text-[#0F172A] tabular-nums">
              {evidenceSummary?.totalCount ?? 0} items · {evidenceSummary?.uniqueSourceFamilies ?? 0} fam
            </div>
          </div>
          <div className="rounded border border-[#E2E6EA] bg-[#F8FAFC] px-3 py-2">
            <div className="text-[11px] text-[#64748B]">Conflicts / Open Gaps</div>
            <div className="font-mono text-sm font-semibold text-amber-800 tabular-nums">
              {activeInv.contradictions.filter((c) => c.resolutionStatus !== 'Resolved').length} /{' '}
              {activeInv.gaps.filter((g) => g.status !== 'Closed').length}
            </div>
          </div>
          <div className="rounded border border-[#E2E6EA] bg-[#F8FAFC] px-3 py-2">
            <div className="text-[11px] text-[#64748B]">Computed Rigor</div>
            <div className="font-mono text-sm font-semibold text-[#0F172A] tabular-nums">
              {confidenceReport?.compositeRigorScore ?? 0}/100 ({confidenceReport?.computedConfidence})
            </div>
          </div>
          <div className="rounded border border-[#E2E6EA] bg-[#F8FAFC] px-3 py-2 col-span-2 sm:col-span-1">
            <div className="text-[11px] text-[#64748B]">Release Readiness</div>
            <div
              className={`text-xs font-semibold mt-0.5 ${
                traceability?.readyForExecutiveRelease ? 'text-emerald-800' : 'text-amber-800'
              }`}
            >
              {traceability?.readyForExecutiveRelease
                ? 'Traceable & Ready'
                : `${traceability?.blockers.length ?? 0} Gate Blocker(s)`}
            </div>
          </div>
        </div>

        {/* AI Governance Banner if applicable */}
        <AiDraftNotice
          meta={activeInv.aiDraftMeta}
          onAcceptReview={() =>
            patchInv({
              aiDraftMeta: activeInv.aiDraftMeta
                ? {
                    ...activeInv.aiDraftMeta,
                    reviewStatus: 'Reviewed & Accepted',
                    reviewedBy: currentReviewerLabel,
                    reviewedAt: nowIstLabel(),
                  }
                : undefined,
              humanApprovedBy: currentReviewerLabel,
              humanApprovedAt: nowIstLabel(),
            })
          }
          onRejectDraft={() =>
            patchInv({
              aiDraftMeta: activeInv.aiDraftMeta
                ? { ...activeInv.aiDraftMeta, reviewStatus: 'Rejected' }
                : undefined,
            })
          }
        />

        {aiError && (
          <div className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
            {aiError}
          </div>
        )}

        {/* Stage Tabs */}
        <div className="flex flex-wrap gap-1 border-b border-[#E2E6EA] pt-1">
          {STAGES.map((st) => {
            const active = stage === st.id;
            return (
              <button
                key={st.id}
                type="button"
                onClick={() => setStage(st.id)}
                className={`px-3 py-2 text-xs font-semibold border-b-2 transition-colors ${
                  active
                    ? 'border-[#0F4C5C] text-[#0F4C5C] bg-[#0F4C5C]/5'
                    : 'border-transparent text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                {st.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* STAGE 1: QUESTION & INFORMATION REQUIREMENTS */}
      {stage === 'question_pir' && (
        <div className="space-y-4">
          <div className="rounded-lg border border-[#E2E6EA] bg-white p-4 space-y-3">
            <h3 className="font-display text-sm font-semibold text-[#0F172A]">
              Step 1 · Define Intelligence Question &amp; Scope
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-[11px] font-medium text-[#475569] mb-1">
                  Core Intelligence Question
                </label>
                <textarea
                  rows={2}
                  value={activeInv.intelligenceQuestion}
                  onChange={(e) => patchInv({ intelligenceQuestion: e.target.value })}
                  className="w-full rounded border border-[#CBD5E1] px-3 py-2 text-xs text-[#0F172A]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-[#475569] mb-1">
                  Decision Context &amp; Time Horizon
                </label>
                <input
                  type="text"
                  value={activeInv.scopeNote}
                  onChange={(e) => patchInv({ scopeNote: e.target.value })}
                  className="w-full rounded border border-[#CBD5E1] px-2.5 py-1.5 text-xs"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-medium text-[#475569] mb-1">Country</label>
                  <select
                    value={activeInv.countryId || ''}
                    onChange={(e) => patchInv({ countryId: e.target.value || undefined })}
                    className="w-full rounded border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="">Global</option>
                    {countries.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#475569] mb-1">Case</label>
                  <select
                    value={activeInv.caseId || ''}
                    onChange={(e) => patchInv({ caseId: e.target.value || undefined })}
                    className="w-full rounded border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs"
                  >
                    <option value="">Unscoped</option>
                    {cases.map((cs) => (
                      <option key={cs.id} value={cs.id}>
                        {cs.code}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-[#E2E6EA] bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-semibold text-[#0F172A]">
                  Step 2 · Priority Information Requirements (PIR / IR)
                </h3>
                <p className="text-xs text-[#475569]">
                  Specify what facts must be collected to resolve the intelligence question and avoid premature closure.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleAiAssist('requirements')}
                disabled={aiModeBusy !== null}
                className="inline-flex items-center gap-1.5 rounded border border-[#0F4C5C]/30 bg-[#0F4C5C]/5 px-3 py-1.5 text-xs font-semibold text-[#0F4C5C] hover:bg-[#0F4C5C]/10 disabled:opacity-60"
              >
                {aiModeBusy === 'requirements' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                Suggest PIRs (AI Draft)
              </button>
            </div>

            <form
              onSubmit={handleAddRequirement}
              className="grid grid-cols-1 sm:grid-cols-6 gap-2 rounded border border-[#E2E6EA] bg-[#F8FAFC] p-3"
            >
              <div className="sm:col-span-3">
                <input
                  type="text"
                  value={irQuestion}
                  onChange={(e) => setIrQuestion(e.target.value)}
                  placeholder="Collection question (e.g., Official port customs shift roster?)"
                  className="w-full rounded border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <select
                  value={irPriority}
                  onChange={(e) => setIrPriority(e.target.value as RequirementPriority)}
                  className="w-full rounded border border-[#CBD5E1] bg-white px-2 py-1.5 text-xs"
                >
                  <option value="PIR">PIR (Priority)</option>
                  <option value="IR">IR (Standard)</option>
                </select>
              </div>
              <div>
                <input
                  type="text"
                  value={irDomain}
                  onChange={(e) => setIrDomain(e.target.value)}
                  placeholder="Domain"
                  className="w-full rounded border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <button
                  type="submit"
                  className="w-full rounded bg-[#0F4C5C] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0B3A47]"
                >
                  Add PIR / IR
                </button>
              </div>
              <div className="sm:col-span-3">
                <input
                  type="text"
                  value={irRationale}
                  onChange={(e) => setIrRationale(e.target.value)}
                  placeholder="Analytical rationale (which hypotheses does this separate?)"
                  className="w-full rounded border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div className="sm:col-span-3">
                <input
                  type="text"
                  value={irGapNote}
                  onChange={(e) => setIrGapNote(e.target.value)}
                  placeholder="Collection gap note (if missing)"
                  className="w-full rounded border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
            </form>

            <div className="space-y-2">
              {activeInv.requirements.map((req) => (
                <div
                  key={req.id}
                  className="rounded border border-[#E2E6EA] p-3 space-y-2"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5 mb-1">
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                            req.priority === 'PIR'
                              ? 'bg-[#0F4C5C] text-white border-[#0F4C5C]'
                              : 'bg-slate-100 text-slate-700 border-slate-300'
                          }`}
                        >
                          {req.priority}
                        </span>
                        <span className="text-[11px] font-medium text-[#64748B]">{req.domain}</span>
                        {req.aiDraftMeta?.isAiDraft && (
                          <span className="rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                            {req.aiDraftMeta.reviewStatus}
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-semibold text-[#0F172A]">{req.question}</p>
                      <p className="text-[11px] text-[#475569] mt-0.5">{req.rationale}</p>
                      {req.gapNote && (
                        <p className="text-[11px] text-amber-800 mt-1">Collection note: {req.gapNote}</p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <select
                        aria-label={`Status for ${req.question}`}
                        value={req.status}
                        onChange={(e) => {
                          const status = e.target.value as RequirementStatus;
                          patchInv({
                            requirements: activeInv.requirements.map((r) =>
                              r.id === req.id ? { ...r, status } : r
                            ),
                          });
                        }}
                        className="rounded border border-[#CBD5E1] bg-white px-2 py-1 text-xs font-medium"
                      >
                        <option value="Open">Open</option>
                        <option value="Partially Met">Partially Met</option>
                        <option value="Satisfied">Satisfied</option>
                        <option value="Gap">Gap</option>
                      </select>
                      <button
                        type="button"
                        aria-label={`Delete requirement ${req.question}`}
                        onClick={() =>
                          patchInv({
                            requirements: activeInv.requirements.filter((r) => r.id !== req.id),
                          })
                        }
                        className="text-slate-400 hover:text-red-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  {activeInv.evidencePool.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[#F1F5F9]">
                      <span className="text-[10.5px] font-medium text-[#64748B]">Linked Evidence:</span>
                      {activeInv.evidencePool.slice(0, 8).map((ev) => {
                        const linked = req.linkedEvidenceIds.includes(ev.id);
                        return (
                          <button
                            key={ev.id}
                            type="button"
                            onClick={() => {
                              const nextLinks = linked
                                ? req.linkedEvidenceIds.filter((x) => x !== ev.id)
                                : [...req.linkedEvidenceIds, ev.id];
                              patchInv({
                                requirements: activeInv.requirements.map((r) =>
                                  r.id === req.id
                                    ? {
                                        ...r,
                                        linkedEvidenceIds: nextLinks,
                                        status:
                                          nextLinks.length > 0 && r.status === 'Open'
                                            ? 'Partially Met'
                                            : r.status,
                                      }
                                    : r
                                ),
                              });
                            }}
                            className={`rounded border px-2 py-0.5 text-[10.5px] ${
                              linked
                                ? 'border-[#0F4C5C] bg-[#0F4C5C]/10 font-semibold text-[#0F4C5C]'
                                : 'border-[#E2E6EA] bg-white text-[#475569] hover:border-[#94A3B8]'
                            }`}
                          >
                            {linked ? '✓ ' : '+ '}
                            {ev.title.slice(0, 32)}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* STAGE 2: PUBLIC-SOURCE EVIDENCE & STRICT PROVENANCE */}
      {stage === 'evidence' && (
        <div className="space-y-4">
          <div className="rounded-lg border border-[#E2E6EA] bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-semibold text-[#0F172A]">
                  Step 3–5 · Collect, Classify &amp; Audit Evidence Provenance
                </h3>
                <p className="text-xs text-[#475569]">
                  Every item requires classification, source, date, author, and Admiralty reliability. Missing fields stay marked &quot;Unrecorded&quot; rather than fabricated.
                </p>
              </div>
              <button
                type="button"
                onClick={handleHarvestFromWorkspace}
                className="inline-flex items-center gap-1.5 rounded bg-[#0F4C5C] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0B3A47]"
              >
                <Database className="h-3.5 w-3.5" />
                Harvest Workspace Modules
              </button>
            </div>

            {/* Add Public-Source Evidence Item */}
            <form
              onSubmit={handleAddCustomEvidence}
              className="rounded border border-[#E2E6EA] bg-[#F8FAFC] p-3 grid grid-cols-1 sm:grid-cols-4 gap-2.5"
            >
              <div className="sm:col-span-2">
                <label className="block text-[10.5px] font-medium text-[#475569] mb-1">
                  Evidence Claim / Title
                </label>
                <input
                  type="text"
                  value={evTitle}
                  onChange={(e) => setEvTitle(e.target.value)}
                  placeholder="Concise factual claim or observation title"
                  required
                  className="w-full rounded border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10.5px] font-medium text-[#475569] mb-1">
                  Epistemic Classification
                </label>
                <select
                  value={evClass}
                  onChange={(e) => setEvClass(e.target.value as EvidenceClass)}
                  className="w-full rounded border border-[#CBD5E1] bg-white px-2 py-1.5 text-xs"
                >
                  {EVIDENCE_CLASSES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[10.5px] font-medium text-[#475569] mb-1">
                  Admiralty Reliability / Credibility
                </label>
                <div className="flex gap-1.5">
                  <select
                    value={evRel}
                    onChange={(e) => setEvRel(e.target.value as SourceReliability)}
                    className="w-1/2 rounded border border-[#CBD5E1] bg-white px-2 py-1.5 text-xs font-mono"
                  >
                    {(['A', 'B', 'C', 'D', 'E', 'F'] as SourceReliability[]).map((r) => (
                      <option key={r} value={r}>
                        Rel {r}
                      </option>
                    ))}
                  </select>
                  <select
                    value={evCred}
                    onChange={(e) => setEvCred(e.target.value as InfoCredibility)}
                    className="w-1/2 rounded border border-[#CBD5E1] bg-white px-2 py-1.5 text-xs font-mono"
                  >
                    {(['1', '2', '3', '4', '5', '6'] as InfoCredibility[]).map((c) => (
                      <option key={c} value={c}>
                        Cred {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-[10.5px] font-medium text-[#475569] mb-1">
                  Public Source / Agency
                </label>
                <input
                  type="text"
                  value={evSource}
                  onChange={(e) => setEvSource(e.target.value)}
                  placeholder="e.g., Port Authority Bulletin"
                  className="w-full rounded border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10.5px] font-medium text-[#475569] mb-1">
                  Author / Originating Unit
                </label>
                <input
                  type="text"
                  value={evAuthor}
                  onChange={(e) => setEvAuthor(e.target.value)}
                  placeholder="Author or publishing entity"
                  className="w-full rounded border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <label className="block text-[10.5px] font-medium text-[#475569] mb-1">
                  Publication / Observation Date
                </label>
                <input
                  type="text"
                  value={evDate}
                  onChange={(e) => setEvDate(e.target.value)}
                  placeholder="YYYY-MM-DD"
                  className="w-full rounded border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[10.5px] font-medium text-[#475569] mb-1">
                  Judgment Stance
                </label>
                <select
                  value={evStance}
                  onChange={(e) =>
                    setEvStance(e.target.value as NormalizedEvidenceItem['stance'])
                  }
                  className="w-full rounded border border-[#CBD5E1] bg-white px-2 py-1.5 text-xs"
                >
                  <option value="Supports Judgment">Supports Judgment</option>
                  <option value="Contradicts Judgment">Contradicts Judgment</option>
                  <option value="Diagnostic / Neutral">Diagnostic / Neutral</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <input
                  type="text"
                  value={evUrl}
                  onChange={(e) => setEvUrl(e.target.value)}
                  placeholder="Canonical public URL (leave blank if unrecorded)"
                  className="w-full rounded border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div className="sm:col-span-2">
                <input
                  type="text"
                  value={evGroup}
                  onChange={(e) => setEvGroup(e.target.value)}
                  placeholder="Independent source family (avoids circular corroboration)"
                  className="w-full rounded border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div className="sm:col-span-3">
                <input
                  type="text"
                  value={evSummary}
                  onChange={(e) => setEvSummary(e.target.value)}
                  placeholder="Factual evidence summary…"
                  required
                  className="w-full rounded border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs"
                />
              </div>
              <div>
                <button
                  type="submit"
                  className="w-full rounded bg-[#0F4C5C] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0B3A47]"
                >
                  Log Evidence Item
                </button>
              </div>
            </form>

            {/* Evidence & Provenance Table */}
            <div className="overflow-x-auto rounded border border-[#E2E6EA]">
              <table className="w-full text-left border-collapse text-xs">
                <thead className="bg-[#F8FAFC] text-[11px] uppercase tracking-wider text-[#475569] border-b border-[#E2E6EA]">
                  <tr>
                    <th className="py-2 px-3">Evidence &amp; Origin</th>
                    <th className="py-2 px-3">Classification</th>
                    <th className="py-2 px-3">Provenance (Source / Author / Date)</th>
                    <th className="py-2 px-3">Grade</th>
                    <th className="py-2 px-3">Conclusion Linkage</th>
                    <th className="py-2 px-3 text-right">Remove</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E6EA]">
                  {activeInv.evidencePool.map((ev) => {
                    const isSup = activeInv.supportingEvidenceIds.includes(ev.id);
                    const isCon = activeInv.contradictoryEvidenceIds.includes(ev.id);
                    return (
                      <tr key={ev.id} className="align-top hover:bg-[#FAFBFC]">
                        <td className="py-2.5 px-3 max-w-xs">
                          <div className="text-[10.5px] font-semibold uppercase tracking-wide text-[#0F4C5C]">
                            {ev.originModule}
                          </div>
                          <div className="font-semibold text-[#0F172A] mt-0.5">{ev.title}</div>
                          <p className="text-[11px] text-[#475569] mt-0.5 line-clamp-2">{ev.summary}</p>
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <select
                            aria-label={`Classification for ${ev.title}`}
                            value={ev.classification}
                            onChange={(e) => {
                              const nextCls = e.target.value as EvidenceClass;
                              patchInv({
                                evidencePool: activeInv.evidencePool.map((item) =>
                                  item.id === ev.id ? { ...item, classification: nextCls } : item
                                ),
                              });
                            }}
                            className="rounded border border-[#CBD5E1] bg-white px-2 py-1 text-[11px]"
                          >
                            {EVIDENCE_CLASSES.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2.5 px-3 text-[11px]">
                          <div className="text-[#0F172A] font-medium">{ev.source}</div>
                          <div className="text-[#475569]">
                            Author: {ev.author} · Date: <span className="font-mono">{ev.dateStr}</span>
                          </div>
                          {ev.missingProvenance.length > 0 && (
                            <div className="mt-1 inline-block rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                              Missing: {ev.missingProvenance.join(', ')}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 font-mono font-semibold text-[#0F172A] whitespace-nowrap">
                          {ev.reliability}{ev.credibility}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <div className="flex flex-col gap-1">
                            <button
                              type="button"
                              onClick={() => toggleEvidenceStanceLink(ev.id, 'support')}
                              className={`rounded border px-2 py-0.5 text-[11px] font-medium text-left ${
                                isSup
                                  ? 'border-emerald-600 bg-emerald-50 text-emerald-900 font-semibold'
                                  : 'border-[#CBD5E1] bg-white text-[#475569]'
                              }`}
                            >
                              {isSup ? '✓ Supporting' : '+ Link Supporting'}
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleEvidenceStanceLink(ev.id, 'contradict')}
                              className={`rounded border px-2 py-0.5 text-[11px] font-medium text-left ${
                                isCon
                                  ? 'border-red-600 bg-red-50 text-red-900 font-semibold'
                                  : 'border-[#CBD5E1] bg-white text-[#475569]'
                              }`}
                            >
                              {isCon ? '✓ Contradicting' : '+ Link Contradicting'}
                            </button>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            aria-label={`Remove evidence ${ev.title}`}
                            onClick={() =>
                              patchInv({
                                evidencePool: activeInv.evidencePool.filter((i) => i.id !== ev.id),
                                supportingEvidenceIds: activeInv.supportingEvidenceIds.filter(
                                  (id) => id !== ev.id
                                ),
                                contradictoryEvidenceIds: activeInv.contradictoryEvidenceIds.filter(
                                  (id) => id !== ev.id
                                ),
                              })
                            }
                            className="text-slate-400 hover:text-red-700"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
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

      {/* STAGE 3: CONTRADICTIONS & INFORMATION GAPS */}
      {stage === 'contradictions_gaps' && (
        <div className="space-y-4">
          <div className="rounded-lg border border-[#E2E6EA] bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-semibold text-[#0F172A]">
                  Step 6 · Contradictions &amp; Information Gaps Ledger
                </h3>
                <p className="text-xs text-[#475569]">
                  Run cross-source conflict detection across workspace records, audit uncorroborated single-source claims, and log collection plans.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handleRunContradictionGapScan}
                  className="inline-flex items-center gap-1.5 rounded bg-[#0F4C5C] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0B3A47]"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Run Cross-Module Conflict &amp; Gap Scan
                </button>
                <button
                  type="button"
                  onClick={() => void handleAiAssist('contradictions_gaps')}
                  disabled={aiModeBusy !== null}
                  className="inline-flex items-center gap-1.5 rounded border border-[#0F4C5C]/30 bg-[#0F4C5C]/5 px-3 py-1.5 text-xs font-semibold text-[#0F4C5C] hover:bg-[#0F4C5C]/10 disabled:opacity-60"
                >
                  {aiModeBusy === 'contradictions_gaps' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  AI Challenge &amp; Gap Audit
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Contradictions */}
              <div className="space-y-3">
                <h4 className="font-display text-xs font-semibold uppercase tracking-wide text-[#0F172A]">
                  Contradictions ({activeInv.contradictions.length})
                </h4>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!contraDesc.trim()) return;
                    patchInv({
                      contradictions: [
                        ...activeInv.contradictions,
                        {
                          id: `contra-${Date.now()}`,
                          kind: contraKind,
                          severity: contraSeverity,
                          description: contraDesc.trim(),
                          linkedEvidenceIds: [],
                          resolutionStatus: 'Unresolved',
                        },
                      ],
                    });
                    setContraDesc('');
                  }}
                  className="rounded border border-[#E2E6EA] bg-[#F8FAFC] p-2.5 space-y-2"
                >
                  <div className="flex gap-2">
                    <select
                      value={contraKind}
                      onChange={(e) =>
                        setContraKind(e.target.value as ContradictionRecord['kind'])
                      }
                      className="flex-1 rounded border border-[#CBD5E1] bg-white px-2 py-1 text-xs"
                    >
                      <option value="Cross-Source Conflict">Cross-Source Conflict</option>
                      <option value="Credibility Mismatch">Credibility Mismatch</option>
                      <option value="Temporal Divergence">Temporal Divergence</option>
                      <option value="Analytical Challenge">Analytical Challenge</option>
                    </select>
                    <select
                      value={contraSeverity}
                      onChange={(e) =>
                        setContraSeverity(e.target.value as 'High' | 'Moderate')
                      }
                      className="rounded border border-[#CBD5E1] bg-white px-2 py-1 text-xs"
                    >
                      <option value="High">High</option>
                      <option value="Moderate">Moderate</option>
                    </select>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={contraDesc}
                      onChange={(e) => setContraDesc(e.target.value)}
                      placeholder="Describe conflicting claim or timeline…"
                      className="flex-1 rounded border border-[#CBD5E1] bg-white px-2.5 py-1 text-xs"
                    />
                    <button
                      type="submit"
                      className="rounded bg-[#0F4C5C] px-3 py-1 text-xs font-semibold text-white"
                    >
                      Log
                    </button>
                  </div>
                </form>

                <div className="space-y-2">
                  {activeInv.contradictions.map((c) => (
                    <div key={c.id} className="rounded border border-[#E2E6EA] p-3 text-xs space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                            c.severity === 'High'
                              ? 'border-red-200 bg-red-50 text-red-800'
                              : 'border-amber-200 bg-amber-50 text-amber-800'
                          }`}
                        >
                          {c.severity} · {c.kind}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <select
                            aria-label={`Contradiction status ${c.id}`}
                            value={c.resolutionStatus}
                            onChange={(e) =>
                              patchInv({
                                contradictions: activeInv.contradictions.map((item) =>
                                  item.id === c.id
                                    ? {
                                        ...item,
                                        resolutionStatus: e.target
                                          .value as ContradictionRecord['resolutionStatus'],
                                      }
                                    : item
                                ),
                              })
                            }
                            className="rounded border border-[#CBD5E1] bg-white px-2 py-0.5 text-[11px]"
                          >
                            <option value="Unresolved">Unresolved</option>
                            <option value="Investigating">Investigating</option>
                            <option value="Resolved">Resolved</option>
                          </select>
                          <button
                            type="button"
                            aria-label="Delete contradiction"
                            onClick={() =>
                              patchInv({
                                contradictions: activeInv.contradictions.filter(
                                  (item) => item.id !== c.id
                                ),
                              })
                            }
                            className="text-slate-400 hover:text-red-700"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                      <p className="text-[#0F172A]">{c.description}</p>
                      {c.aiDraftMeta?.isAiDraft && (
                        <span className="inline-block rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                          {c.aiDraftMeta.reviewStatus}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              {/* Information Gaps */}
              <div className="space-y-3">
                <h4 className="font-display text-xs font-semibold uppercase tracking-wide text-[#0F172A]">
                  Information Gaps ({activeInv.gaps.length})
                </h4>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!gapDesc.trim()) return;
                    patchInv({
                      gaps: [
                        ...activeInv.gaps,
                        {
                          id: `gap-${Date.now()}`,
                          description: gapDesc.trim(),
                          domain: gapDomain.trim() || 'Collection',
                          severity: gapSeverity,
                          collectionPlan: gapPlan.trim() || 'Task targeted OSINT collection',
                          status: 'Open',
                        },
                      ],
                    });
                    setGapDesc('');
                    setGapPlan('');
                  }}
                  className="rounded border border-[#E2E6EA] bg-[#F8FAFC] p-2.5 space-y-2"
                >
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={gapDomain}
                      onChange={(e) => setGapDomain(e.target.value)}
                      placeholder="Domain"
                      className="w-1/2 rounded border border-[#CBD5E1] bg-white px-2 py-1 text-xs"
                    />
                    <select
                      value={gapSeverity}
                      onChange={(e) =>
                        setGapSeverity(e.target.value as InformationGapRecord['severity'])
                      }
                      className="w-1/2 rounded border border-[#CBD5E1] bg-white px-2 py-1 text-xs"
                    >
                      <option value="Critical">Critical Gap</option>
                      <option value="Moderate">Moderate Gap</option>
                      <option value="Minor">Minor Gap</option>
                    </select>
                  </div>
                  <input
                    type="text"
                    value={gapDesc}
                    onChange={(e) => setGapDesc(e.target.value)}
                    placeholder="What critical fact or provenance is missing?"
                    className="w-full rounded border border-[#CBD5E1] bg-white px-2.5 py-1 text-xs"
                  />
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={gapPlan}
                      onChange={(e) => setGapPlan(e.target.value)}
                      placeholder="Proposed collection plan…"
                      className="flex-1 rounded border border-[#CBD5E1] bg-white px-2.5 py-1 text-xs"
                    />
                    <button
                      type="submit"
                      className="rounded bg-[#0F4C5C] px-3 py-1 text-xs font-semibold text-white"
                    >
                      Add Gap
                    </button>
                  </div>
                </form>

                <div className="space-y-2">
                  {activeInv.gaps.map((g) => (
                    <div key={g.id} className="rounded border border-[#E2E6EA] p-3 text-xs space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                            g.severity === 'Critical'
                              ? 'border-red-200 bg-red-50 text-red-800'
                              : 'border-slate-200 bg-slate-100 text-slate-700'
                          }`}
                        >
                          {g.severity} · {g.domain}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <select
                            aria-label={`Gap status ${g.id}`}
                            value={g.status}
                            onChange={(e) =>
                              patchInv({
                                gaps: activeInv.gaps.map((item) =>
                                  item.id === g.id
                                    ? {
                                        ...item,
                                        status: e.target
                                          .value as InformationGapRecord['status'],
                                      }
                                    : item
                                ),
                              })
                            }
                            className="rounded border border-[#CBD5E1] bg-white px-2 py-0.5 text-[11px]"
                          >
                            <option value="Open">Open</option>
                            <option value="Collecting">Collecting</option>
                            <option value="Closed">Closed</option>
                          </select>
                          <button
                            type="button"
                            aria-label="Delete gap"
                            onClick={() =>
                              patchInv({
                                gaps: activeInv.gaps.filter((item) => item.id !== g.id),
                              })
                            }
                            className="text-slate-400 hover:text-red-700"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                      <p className="font-medium text-[#0F172A]">{g.description}</p>
                      <p className="text-[11px] text-[#475569]">Plan: {g.collectionPlan}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* STAGE 4: COMPETING HYPOTHESES (ACH + BAYESIAN), CAUSAL & MATRICES */}
      {stage === 'frameworks' && (
        <div className="space-y-4">
          {/* ACH & Bayesian Bridge */}
          <div className="rounded-lg border border-[#E2E6EA] bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-semibold text-[#0F172A]">
                  Step 7–8 · Competing Hypotheses (ACH) &amp; Bayesian Reasoning
                </h3>
                <p className="text-xs text-[#475569]">
                  Connect this investigation directly to a structured ACH matrix with Jeffrey-tempered Bayesian log-space updates.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <select
                  aria-label="Linked ACH Matrix"
                  value={activeInv.linkedAchMatrixId || ''}
                  onChange={(e) =>
                    patchInv({ linkedAchMatrixId: e.target.value || undefined })
                  }
                  className="rounded border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="">Select existing ACH Matrix…</option>
                  {achMatrices.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.title}
                    </option>
                  ))}
                </select>
                {!linkedAch && (
                  <button
                    type="button"
                    onClick={handleCreateLinkedAchMatrix}
                    className="inline-flex items-center gap-1.5 rounded bg-[#0F4C5C] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0B3A47]"
                  >
                    <Scale className="h-3.5 w-3.5" />
                    Seed ACH Matrix from Evidence Pool
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onJumpToTab('ach')}
                  className="inline-flex items-center gap-1.5 rounded border border-[#0F4C5C]/40 bg-white px-3 py-1.5 text-xs font-semibold text-[#0F4C5C] hover:bg-[#0F4C5C]/5"
                >
                  Open Full ACH &amp; Bayesian Matrix
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {linkedAch && linkedAchEval ? (
              <div className="space-y-2.5">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                  {linkedAchEval.hypotheses
                    .slice()
                    .sort((a, b) => a.rank - b.rank)
                    .map((h) => (
                      <div
                        key={h.hypothesisId}
                        className={`rounded border p-3 ${
                          h.rank === 1
                            ? 'border-[#0F4C5C] bg-[#0F4C5C]/5'
                            : 'border-[#E2E6EA] bg-[#F8FAFC]'
                        }`}
                      >
                        <div className="flex items-center justify-between text-xs font-semibold">
                          <span className="text-[#0F4C5C]">
                            #{h.rank} {h.code}
                          </span>
                          <span className="font-mono text-[#0F172A] tabular-nums">
                            {h.posteriorPct}% ({h.icd203Band.label})
                          </span>
                        </div>
                        <p className="text-xs text-[#0F172A] mt-1 font-medium">{h.label}</p>
                        <div className="text-[11px] font-mono text-[#475569] mt-1.5 tabular-nums">
                          Prior {h.priorPct}% → Post {h.posteriorPct}% · Inconsistency:{' '}
                          {h.inconsistencyScore}
                        </div>
                      </div>
                    ))}
                </div>
                <div className="text-xs text-[#334155]">
                  <strong>Bayes Factor (Leader vs Runner-Up):</strong>{' '}
                  <span className="font-mono">{linkedAchEval.bayesFactorVsRunnerUp ?? 'N/A'}×</span> —{' '}
                  {linkedAchEval.bayesFactorInterpretation}
                </div>
                {linkedAchEval.divergenceWarning && (
                  <div className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                    {linkedAchEval.divergenceWarning}
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded border border-dashed border-[#CBD5E1] p-4 text-xs text-[#64748B]">
                No ACH matrix linked yet. Link an existing matrix or click &quot;Seed ACH Matrix from Evidence Pool&quot;.
              </div>
            )}
          </div>

          {/* Embedded Causal Chain Model */}
          <CausalAnalysisPanel
            intelligenceQuestion={activeInv.intelligenceQuestion}
            scopeNote={activeInv.scopeNote}
            nodes={activeInv.causalNodes}
            edges={activeInv.causalEdges}
            evidencePool={activeInv.evidencePool}
            onChange={(causalNodes, causalEdges) => patchInv({ causalNodes, causalEdges })}
            onSyncToKnowledgeGraph={
              onSyncCausalToGraph
                ? (nodes, edges) => onSyncCausalToGraph(nodes, edges, activeInv)
                : undefined
            }
            onNotify={onNotify}
          />

          {/* Structural Matrices (SWOT / PESTLE / Risk / Scenarios) Cross-Module Bridge */}
          <div className="rounded-lg border border-[#E2E6EA] bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-semibold text-[#0F172A]">
                  SWOT, PESTLE, Risk Matrix &amp; Scenario Integration
                </h3>
                <p className="text-xs text-[#475569]">
                  Inspect live structural posture for {activeCountry?.name || 'selected country'} and jump straight to matrix workbenches.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => onJumpToTab('swot')}
                  className="rounded border border-[#CBD5E1] bg-white px-2.5 py-1 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC]"
                >
                  Open SWOT &amp; PESTLE
                </button>
                <button
                  type="button"
                  onClick={() => onJumpToTab('risk')}
                  className="rounded border border-[#CBD5E1] bg-white px-2.5 py-1 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC]"
                >
                  Open Risk Matrix
                </button>
                <button
                  type="button"
                  onClick={() => onJumpToTab('scenarios')}
                  className="rounded border border-[#CBD5E1] bg-white px-2.5 py-1 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC]"
                >
                  Open Scenarios
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="rounded border border-[#E2E6EA] bg-[#F8FAFC] p-3">
                <div className="font-semibold text-[#0F172A]">SWOT Summary</div>
                {activeCountry && swotByCountry[activeCountry.id] ? (
                  <div className="font-mono text-[#475569] mt-1 tabular-nums">
                    S({swotByCountry[activeCountry.id].strengths.length}) · W(
                    {swotByCountry[activeCountry.id].weaknesses.length}) · O(
                    {swotByCountry[activeCountry.id].opportunities.length}) · T(
                    {swotByCountry[activeCountry.id].threats.length})
                  </div>
                ) : (
                  <div className="text-[#64748B] mt-1">Select a country to inspect SWOT.</div>
                )}
              </div>
              <div className="rounded border border-[#E2E6EA] bg-[#F8FAFC] p-3">
                <div className="font-semibold text-[#0F172A]">PESTLE Coverage</div>
                {activeCountry && pestleByCountry[activeCountry.id] ? (
                  <div className="font-mono text-[#475569] mt-1 tabular-nums">
                    P({pestleByCountry[activeCountry.id].political.length}) E(
                    {pestleByCountry[activeCountry.id].economic.length}) S(
                    {pestleByCountry[activeCountry.id].social.length}) T(
                    {pestleByCountry[activeCountry.id].technological.length}) L(
                    {pestleByCountry[activeCountry.id].legal.length}) Env(
                    {pestleByCountry[activeCountry.id].environmental.length})
                  </div>
                ) : (
                  <div className="text-[#64748B] mt-1">Select a country to inspect PESTLE.</div>
                )}
              </div>
              <div className="rounded border border-[#E2E6EA] bg-[#F8FAFC] p-3">
                <div className="font-semibold text-[#0F172A]">Country Risk &amp; Scenarios</div>
                <div className="font-mono text-[#475569] mt-1 tabular-nums">
                  {riskDependencies.filter((r) => !activeCountry || r.countryId === activeCountry.id).length} Risks ·{' '}
                  {scenarios.filter((s) => !activeCountry || s.countryId === activeCountry.id).length} Scenarios
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* STAGE 5: KEY ASSUMPTIONS & TRANSPARENT CONFIDENCE MODEL */}
      {stage === 'confidence' && confidenceReport && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-lg border border-[#E2E6EA] bg-white p-4 space-y-3">
            <h3 className="font-display text-sm font-semibold text-[#0F172A]">
              Step 9 · Key Assumptions Ledger
            </h3>
            <p className="text-xs text-[#475569]">
              Explicitly track Keystone vs Supporting assumptions. Weakened or Falsified Keystone assumptions automatically penalize calculated confidence.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!asmStatement.trim()) return;
                patchInv({
                  assumptions: [
                    ...activeInv.assumptions,
                    {
                      id: `asm-${Date.now()}`,
                      statement: asmStatement.trim(),
                      criticality: asmCrit,
                      plausibility: asmPlaus,
                      impactIfFalse: asmImpact,
                      status: 'Active',
                      linkedEvidenceIds: [],
                    },
                  ],
                });
                setAsmStatement('');
              }}
              className="rounded border border-[#E2E6EA] bg-[#F8FAFC] p-3 space-y-2"
            >
              <input
                type="text"
                value={asmStatement}
                onChange={(e) => setAsmStatement(e.target.value)}
                placeholder="State explicit analytical assumption…"
                className="w-full rounded border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs"
              />
              <div className="grid grid-cols-3 gap-2">
                <select
                  value={asmCrit}
                  onChange={(e) =>
                    setAsmCrit(e.target.value as ConfidenceAssumptionEntry['criticality'])
                  }
                  className="rounded border border-[#CBD5E1] bg-white px-2 py-1 text-xs"
                >
                  <option value="Keystone">Keystone</option>
                  <option value="Supporting">Supporting</option>
                  <option value="Contextual">Contextual</option>
                </select>
                <select
                  value={asmPlaus}
                  onChange={(e) =>
                    setAsmPlaus(e.target.value as ConfidenceAssumptionEntry['plausibility'])
                  }
                  className="rounded border border-[#CBD5E1] bg-white px-2 py-1 text-xs"
                >
                  <option value="High">High Plausibility</option>
                  <option value="Moderate">Moderate Plausibility</option>
                  <option value="Low">Low Plausibility</option>
                </select>
                <select
                  value={asmImpact}
                  onChange={(e) =>
                    setAsmImpact(e.target.value as ConfidenceAssumptionEntry['impactIfFalse'])
                  }
                  className="rounded border border-[#CBD5E1] bg-white px-2 py-1 text-xs"
                >
                  <option value="Invalidates Conclusion">Invalidates Conclusion</option>
                  <option value="Shifts Confidence Down">Shifts Confidence Down</option>
                  <option value="Minor Adjustment">Minor Adjustment</option>
                </select>
              </div>
              <button
                type="submit"
                className="rounded bg-[#0F4C5C] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0B3A47]"
              >
                Add Assumption
              </button>
            </form>

            <div className="space-y-2">
              {activeInv.assumptions.map((a) => (
                <div key={a.id} className="rounded border border-[#E2E6EA] p-3 text-xs space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#0F4C5C]">
                      {a.criticality} · Plausibility: {a.plausibility}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <select
                        aria-label={`Assumption status ${a.id}`}
                        value={a.status}
                        onChange={(e) =>
                          patchInv({
                            assumptions: activeInv.assumptions.map((item) =>
                              item.id === a.id
                                ? {
                                    ...item,
                                    status: e.target.value as ConfidenceAssumptionEntry['status'],
                                  }
                                : item
                            ),
                          })
                        }
                        className="rounded border border-[#CBD5E1] bg-white px-2 py-0.5 text-[11px]"
                      >
                        <option value="Active">Active</option>
                        <option value="Validated">Validated</option>
                        <option value="Weakened">Weakened</option>
                        <option value="Falsified">Falsified</option>
                      </select>
                      <button
                        type="button"
                        aria-label="Delete assumption"
                        onClick={() =>
                          patchInv({
                            assumptions: activeInv.assumptions.filter((item) => item.id !== a.id),
                          })
                        }
                        className="text-slate-400 hover:text-red-700"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <p className="font-medium text-[#0F172A]">{a.statement}</p>
                  <p className="text-[11px] text-[#64748B]">If false: {a.impactIfFalse}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-lg border border-[#E2E6EA] bg-white p-4 space-y-3">
            <h3 className="font-display text-sm font-semibold text-[#0F172A]">
              Transparent Assumption-Based Confidence Model
            </h3>
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="rounded border border-[#E2E6EA] bg-[#F8FAFC] p-2.5">
                <div className="text-[11px] text-[#64748B]">Evidence Quality</div>
                <div className="font-mono text-sm font-semibold text-[#0F172A] tabular-nums">
                  {confidenceReport.evidenceQualityScore}/100
                </div>
              </div>
              <div className="rounded border border-[#E2E6EA] bg-[#F8FAFC] p-2.5">
                <div className="text-[11px] text-[#64748B]">Source Diversity</div>
                <div className="font-mono text-sm font-semibold text-[#0F172A] tabular-nums">
                  {confidenceReport.corroborationDiversityScore}/100
                </div>
              </div>
              <div className="rounded border border-[#E2E6EA] bg-[#F8FAFC] p-2.5">
                <div className="text-[11px] text-[#64748B]">Provenance Completeness</div>
                <div className="font-mono text-sm font-semibold text-[#0F172A] tabular-nums">
                  {confidenceReport.provenanceCompletenessPct}%
                </div>
              </div>
              <div className="rounded border border-[#E2E6EA] bg-[#F8FAFC] p-2.5">
                <div className="text-[11px] text-[#64748B]">Fragility / Conflict Deductions</div>
                <div className="font-mono text-sm font-semibold text-amber-800 tabular-nums">
                  -{confidenceReport.assumptionFragilityPenalty} asm / -{confidenceReport.contradictionPenalty} con / -{confidenceReport.gapPenalty} gap
                </div>
              </div>
            </div>

            <div
              className={`rounded border p-3 text-xs ${
                confidenceReport.calibrationStatus === 'Overconfident Warning'
                  ? 'border-amber-300 bg-amber-50 text-amber-950'
                  : 'border-emerald-200 bg-emerald-50/70 text-emerald-950'
              }`}
            >
              <div className="font-semibold">
                {confidenceReport.calibrationStatus}: Rigor {confidenceReport.compositeRigorScore}/100 · Computed Baseline {confidenceReport.computedConfidence}
              </div>
              <p className="mt-1">{confidenceReport.calibrationNote}</p>
              <p className="mt-1 font-mono">
                Uncertainty Band: {confidenceReport.suggestedProbabilityBand.low}%–
                {confidenceReport.suggestedProbabilityBand.high}% (ICD 203 &quot;
                {confidenceReport.suggestedProbabilityBand.icdLabel}&quot;)
              </p>
            </div>

            <div className="space-y-1.5 pt-1">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[#475569]">
                Transparent Calculation Audit
              </div>
              {confidenceReport.formulaSteps.map((step, i) => (
                <div
                  key={i}
                  className="rounded border border-[#E2E6EA] bg-[#FAFBFC] px-2.5 py-1.5 font-mono text-[11px] text-[#334155]"
                >
                  {step}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* STAGE 6: INDICATORS, ANALYST JUDGMENT & EXECUTIVE BRIEF */}
      {stage === 'judgment_brief' && traceability && confidenceReport && (
        <div className="space-y-4">
          {/* Step 10: Indicators & Early Warning Signposts */}
          <div className="rounded-lg border border-[#E2E6EA] bg-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-semibold text-[#0F172A]">
                  Step 10 · Indicators &amp; Early Warning Signposts
                </h3>
                <p className="text-xs text-[#475569]">
                  Track Confirming and Disconfirming observables and promote critical indicators straight to the Early Warning monitor.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleAiAssist('indicators')}
                disabled={aiModeBusy !== null}
                className="inline-flex items-center gap-1.5 rounded border border-[#0F4C5C]/30 bg-[#0F4C5C]/5 px-3 py-1.5 text-xs font-semibold text-[#0F4C5C] hover:bg-[#0F4C5C]/10 disabled:opacity-60"
              >
                {aiModeBusy === 'indicators' ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                Suggest Indicators (AI Draft)
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!indTitle.trim() || !indThreshold.trim()) return;
                patchInv({
                  indicators: [
                    ...activeInv.indicators,
                    {
                      id: `ind-${Date.now()}`,
                      title: indTitle.trim(),
                      domain: indDomain,
                      polarity: indPolarity,
                      threshold: indThreshold.trim(),
                      baseline: indBaseline.trim() || 'Normal baseline',
                      currentReading: indCurrent.trim() || 'Monitoring',
                      status: 'Watching',
                    },
                  ],
                });
                setIndTitle('');
                setIndThreshold('');
                setIndBaseline('');
                setIndCurrent('');
              }}
              className="rounded border border-[#E2E6EA] bg-[#F8FAFC] p-3 grid grid-cols-1 sm:grid-cols-6 gap-2"
            >
              <input
                type="text"
                value={indTitle}
                onChange={(e) => setIndTitle(e.target.value)}
                placeholder="Observable indicator…"
                className="sm:col-span-2 rounded border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs"
              />
              <select
                value={indDomain}
                onChange={(e) => setIndDomain(e.target.value as WarningCategory)}
                className="rounded border border-[#CBD5E1] bg-white px-2 py-1.5 text-xs"
              >
                {WARNING_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <select
                value={indPolarity}
                onChange={(e) =>
                  setIndPolarity(e.target.value as InvestigationIndicator['polarity'])
                }
                className="rounded border border-[#CBD5E1] bg-white px-2 py-1.5 text-xs"
              >
                <option value="Confirming">Confirming</option>
                <option value="Disconfirming">Disconfirming</option>
              </select>
              <input
                type="text"
                value={indThreshold}
                onChange={(e) => setIndThreshold(e.target.value)}
                placeholder="Trigger threshold"
                className="rounded border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs"
              />
              <button
                type="submit"
                className="rounded bg-[#0F4C5C] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0B3A47]"
              >
                Add Indicator
              </button>
              <input
                type="text"
                value={indBaseline}
                onChange={(e) => setIndBaseline(e.target.value)}
                placeholder="Normal baseline reading"
                className="sm:col-span-3 rounded border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs"
              />
              <input
                type="text"
                value={indCurrent}
                onChange={(e) => setIndCurrent(e.target.value)}
                placeholder="Current observed reading"
                className="sm:col-span-3 rounded border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs"
              />
            </form>

            <div className="space-y-2">
              {activeInv.indicators.map((ind) => (
                <div
                  key={ind.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#E2E6EA] p-3 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5 mb-0.5">
                      <span
                        className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${
                          ind.polarity === 'Confirming'
                            ? 'border-teal-200 bg-teal-50 text-[#0F4C5C]'
                            : 'border-amber-200 bg-amber-50 text-amber-900'
                        }`}
                      >
                        {ind.polarity}
                      </span>
                      <span className="text-[11px] text-[#64748B]">{ind.domain}</span>
                    </div>
                    <div className="font-semibold text-[#0F172A]">{ind.title}</div>
                    <div className="text-[11px] text-[#475569]">
                      Threshold: {ind.threshold} · Baseline: {ind.baseline} · Current:{' '}
                      {ind.currentReading}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <select
                      aria-label={`Indicator status ${ind.title}`}
                      value={ind.status}
                      onChange={(e) =>
                        patchInv({
                          indicators: activeInv.indicators.map((item) =>
                            item.id === ind.id
                              ? {
                                  ...item,
                                  status: e.target.value as InvestigationIndicator['status'],
                                }
                              : item
                          ),
                        })
                      }
                      className="rounded border border-[#CBD5E1] bg-white px-2 py-1 text-[11px]"
                    >
                      <option value="Watching">Watching</option>
                      <option value="Triggered">Triggered</option>
                      <option value="Cleared">Cleared</option>
                    </select>
                    {onPromoteIndicatorToAlert && (
                      <button
                        type="button"
                        onClick={() => onPromoteIndicatorToAlert(ind, activeInv)}
                        className="inline-flex items-center gap-1 rounded border border-[#0F4C5C]/30 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#0F4C5C] hover:bg-[#0F4C5C]/5"
                      >
                        <Bell className="h-3 w-3" />
                        Promote to Early Warning
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={`Delete indicator ${ind.title}`}
                      onClick={() =>
                        patchInv({
                          indicators: activeInv.indicators.filter((i) => i.id !== ind.id),
                        })
                      }
                      className="text-slate-400 hover:text-red-700"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Step 11: Analyst Judgment, Traceability & Executive Brief */}
          <div className="rounded-lg border border-[#E2E6EA] bg-white p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-semibold text-[#0F172A]">
                  Step 11 · Analyst Judgment, Traceability Gate &amp; Executive Brief
                </h3>
                <p className="text-xs text-[#475569]">
                  Conclusions require explicit links to both Supporting and Contradictory evidence plus Human Review sign-off before executive release.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleAiAssist('executive_brief')}
                  disabled={aiModeBusy !== null}
                  className="inline-flex items-center gap-1.5 rounded border border-[#0F4C5C]/30 bg-[#0F4C5C]/5 px-3 py-1.5 text-xs font-semibold text-[#0F4C5C] hover:bg-[#0F4C5C]/10 disabled:opacity-60"
                >
                  {aiModeBusy === 'executive_brief' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  Draft Judgment &amp; Brief (AI)
                </button>
                <button
                  type="button"
                  onClick={() =>
                    patchInv({
                      aiDraftMeta: activeInv.aiDraftMeta
                        ? {
                            ...activeInv.aiDraftMeta,
                            reviewStatus: 'Reviewed & Accepted',
                            reviewedBy: currentReviewerLabel,
                            reviewedAt: nowIstLabel(),
                          }
                        : undefined,
                      humanApprovedBy: currentReviewerLabel,
                      humanApprovedAt: nowIstLabel(),
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-800"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Human Review Sign-Off
                </button>
              </div>
            </div>

            {activeInv.humanApprovedBy && (
              <div className="rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900 flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-emerald-700 shrink-0" />
                <span>
                  Human Sign-Off recorded by <strong>{activeInv.humanApprovedBy}</strong> ({activeInv.humanApprovedAt})
                </span>
              </div>
            )}

            {/* Gate Blockers */}
            {!traceability.readyForExecutiveRelease && (
              <div className="rounded border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 space-y-1">
                <div className="font-semibold flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 text-amber-700" />
                  Executive Release Gate — Action Required
                </div>
                {traceability.blockers.map((b, idx) => (
                  <div key={idx}>• {b}</div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="space-y-3">
                <div>
                  <label className="block text-[11px] font-medium text-[#475569] mb-1">
                    Analyst Judgment
                  </label>
                  <textarea
                    rows={4}
                    value={activeInv.analystJudgment}
                    onChange={(e) => patchInv({ analystJudgment: e.target.value })}
                    placeholder="State calibrated intelligence judgment referencing verified evidence and key assumptions…"
                    className="w-full rounded border border-[#CBD5E1] px-3 py-2 text-xs text-[#0F172A]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-[#475569] mb-1">
                    Executive Brief Narrative
                  </label>
                  <textarea
                    rows={4}
                    value={activeInv.executiveBriefSummary}
                    onChange={(e) => patchInv({ executiveBriefSummary: e.target.value })}
                    placeholder="Concise decision-ready executive summary…"
                    className="w-full rounded border border-[#CBD5E1] px-3 py-2 text-xs text-[#0F172A]"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-[#475569] mb-1">
                      Stated Likelihood ({activeInv.judgmentProbabilityPct}%)
                    </label>
                    <input
                      type="range"
                      min={5}
                      max={95}
                      value={activeInv.judgmentProbabilityPct}
                      onChange={(e) =>
                        patchInv({ judgmentProbabilityPct: Number(e.target.value) })
                      }
                      className="w-full accent-[#0F4C5C]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-[#475569] mb-1">
                      Stated Analyst Confidence (Computed:{' '}
                      {confidenceReport.computedConfidence})
                    </label>
                    <select
                      value={activeInv.judgmentConfidence}
                      onChange={(e) =>
                        patchInv({ judgmentConfidence: e.target.value as ConfidenceRating })
                      }
                      className="w-full rounded border border-[#CBD5E1] bg-white px-2.5 py-1.5 text-xs"
                    >
                      <option value="High">High</option>
                      <option value="Moderate">Moderate</option>
                      <option value="Low">Low</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Explicit Supporting vs. Contradicting Traceability Matrix */}
              <div className="space-y-3">
                <div className="rounded border border-emerald-200 bg-emerald-50/40 p-3 space-y-2">
                  <div className="text-xs font-semibold text-emerald-950 flex items-center justify-between">
                    <span>Supporting Evidence Linked ({traceability.supportingLinkedCount})</span>
                    <span className="text-[11px] font-normal text-emerald-800">
                      Click items in Step 2 to link/unlink
                    </span>
                  </div>
                  {traceability.supportingLinkedCount === 0 ? (
                    <p className="text-xs text-red-700">
                      Required: Link at least one supporting evidence item.
                    </p>
                  ) : (
                    <ul className="space-y-1 text-xs text-[#0F172A]">
                      {activeInv.evidencePool
                        .filter((e) => activeInv.supportingEvidenceIds.includes(e.id))
                        .map((e) => (
                          <li key={e.id} className="flex items-start gap-1.5">
                            <Link2 className="h-3.5 w-3.5 text-emerald-700 shrink-0 mt-0.5" />
                            <span>
                              <strong>[{e.classification} · {e.reliability}{e.credibility}]</strong> {e.title}{' '}
                              <span className="text-[#64748B]">({e.author}, {e.dateStr})</span>
                            </span>
                          </li>
                        ))}
                    </ul>
                  )}
                </div>

                <div className="rounded border border-red-200 bg-red-50/40 p-3 space-y-2">
                  <div className="text-xs font-semibold text-red-950 flex items-center justify-between">
                    <span>
                      Contradicting / Disconfirming Evidence Linked (
                      {traceability.contradictoryLinkedCount})
                    </span>
                    <span className="text-[11px] font-normal text-red-800">
                      Mandatory disconfirmation check
                    </span>
                  </div>
                  {traceability.contradictoryLinkedCount === 0 ? (
                    <p className="text-xs text-red-700">
                      Required: Link at least one contradicting or alternative evidence record.
                    </p>
                  ) : (
                    <ul className="space-y-1 text-xs text-[#0F172A]">
                      {activeInv.evidencePool
                        .filter((e) => activeInv.contradictoryEvidenceIds.includes(e.id))
                        .map((e) => (
                          <li key={e.id} className="flex items-start gap-1.5">
                            <GitBranch className="h-3.5 w-3.5 text-red-700 shrink-0 mt-0.5" />
                            <span>
                              <strong>[{e.classification} · {e.reliability}{e.credibility}]</strong> {e.title}{' '}
                              <span className="text-[#64748B]">({e.author}, {e.dateStr})</span>
                            </span>
                          </li>
                        ))}
                    </ul>
                  )}
                </div>

                {linkedConclusion && (
                  <div className="rounded border border-[#E2E6EA] bg-[#F8FAFC] p-3 text-xs text-[#334155]">
                    Linked Evidence Conclusion: <strong>{linkedConclusion.title}</strong> (
                    {linkedConclusion.confidence} · {linkedConclusion.probabilityPct}%)
                  </div>
                )}

                {causalReport && (
                  <div className="rounded border border-[#E2E6EA] bg-[#F8FAFC] p-3 text-xs text-[#334155]">
                    Causal Model Status: {causalReport.nodeCount} nodes · {causalReport.edgeCount}{' '}
                    links · {causalReport.ungroundedEdgeIds.length} ungrounded link(s)
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
