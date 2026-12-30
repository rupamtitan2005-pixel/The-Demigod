import type {
  AchMatrix,
  CausalEdge,
  CausalNode,
  ConfidenceAssumptionEntry,
  ConfidenceRating,
  ContradictionRecord,
  CountryProfile,
  EvidenceClass,
  EvidenceConclusion,
  HumintSource,
  IndicatorAlert,
  InfoCredibility,
  InformationGapRecord,
  InformationRequirement,
  IntelligenceInvestigation,
  MapPin,
  NewsDispatch,
  NormalizedEvidenceItem,
  PestleBoard,
  PublicOsintRecord,
  ResearchItem,
  RiskDependencyItem,
  ScenarioModel,
  SourceReliability,
  SwotBoard,
  TimelineEvent,
  WorkspaceState,
} from '../types/intel';
import { assessSourceFreshness, detectContradictions } from './analytics';
import { computeAchEvaluation, evaluateConclusionRigor, getIcd203LikelihoodBand } from './stage2Engine';

export interface EvidenceAuditSummary {
  totalCount: number;
  byClassification: Record<EvidenceClass, number>;
  uniqueSourceFamilies: number;
  corroboratedCount: number;
  singleSourceCount: number;
  missingProvenanceCount: number;
  staleCount: number;
  aiDraftPendingCount: number;
}

export interface RequirementCoverageAudit {
  totalCount: number;
  pirCount: number;
  satisfiedCount: number;
  partiallyMetCount: number;
  openCount: number;
  gapCount: number;
  coveragePct: number;
  unansweredPirIds: string[];
}

export interface CausalAnalysisReport {
  nodeCount: number;
  edgeCount: number;
  driverNodeIds: string[];
  outcomeNodeIds: string[];
  confounderNodeIds: string[];
  ungroundedEdgeIds: string[];
  assumedEdgeIds: string[];
  hasCycle: boolean;
  cycleSample: string[];
  longestChainLabels: string[];
  findings: string[];
}

export interface TransparentConfidenceBreakdown {
  evidenceQualityScore: number; // 0..100
  provenanceCompletenessPct: number; // 0..100
  corroborationDiversityScore: number; // 0..100
  assumptionFragilityPenalty: number; // 0..45
  contradictionPenalty: number; // 0..35
  gapPenalty: number; // 0..25
  compositeRigorScore: number; // 0..100
  computedConfidence: ConfidenceRating;
  suggestedProbabilityBand: { low: number; high: number; icdLabel: string };
  analystConfidence: ConfidenceRating;
  analystProbabilityPct: number;
  calibrationStatus: 'Aligned' | 'Overconfident Warning' | 'Underconfident';
  calibrationNote: string;
  formulaSteps: string[];
}

export interface ConclusionTraceabilityAudit {
  hasJudgment: boolean;
  hasExecutiveBrief: boolean;
  supportingLinkedCount: number;
  contradictoryLinkedCount: number;
  unverifiedSupportingCount: number;
  aiDraftPendingReview: boolean;
  humanApproved: boolean;
  readyForExecutiveRelease: boolean;
  blockers: string[];
  warnings: string[];
}

const RELIABILITY_SCORE: Record<SourceReliability, number> = {
  A: 96,
  B: 82,
  C: 66,
  D: 48,
  E: 34,
  F: 20,
};

const EVIDENCE_CLASS_WEIGHT: Record<EvidenceClass, number> = {
  'Verified fact': 95,
  'Multiple-source corroboration': 82,
  'Analytical inference': 62,
  'Single-source reporting': 50,
  Hypothesis: 34,
  'Unverified claim': 22,
};

const CONFIDENCE_RANK: Record<ConfidenceRating, number> = {
  Low: 1,
  Moderate: 2,
  High: 3,
};

export function computeMissingProvenance(item: {
  source?: string;
  dateStr?: string;
  author?: string;
  reliability?: SourceReliability;
}): Array<'source' | 'date' | 'author' | 'reliability'> {
  const missing: Array<'source' | 'date' | 'author' | 'reliability'> = [];
  const src = (item.source || '').trim();
  const dt = (item.dateStr || '').trim();
  const auth = (item.author || '').trim();

  if (!src || /^unrecorded$/i.test(src) || /^unknown$/i.test(src)) {
    missing.push('source');
  }
  if (!dt || /^unrecorded$/i.test(dt) || /^unknown/i.test(dt) || /^n\.d\.$/i.test(dt)) {
    missing.push('date');
  }
  if (!auth || /^unrecorded$/i.test(auth) || /^unknown$/i.test(auth)) {
    missing.push('author');
  }
  if (!item.reliability || item.reliability === 'F') {
    missing.push('reliability');
  }
  return missing;
}

export function normalizeResearchToEvidence(item: ResearchItem): NormalizedEvidenceItem {
  const source = item.sourceUrl?.trim() || item.projectTag?.trim() || 'Unrecorded';
  const dateStr = item.citationYear?.trim() || item.updatedAt?.slice(0, 10) || 'Unrecorded';
  const author = item.citationAuthor?.trim() || 'Unrecorded';
  const reliability: SourceReliability =
    item.evidenceClass === 'Verified fact'
      ? 'A'
      : item.evidenceClass === 'Multiple-source corroboration'
      ? 'B'
      : item.evidenceClass === 'Single-source reporting'
      ? 'C'
      : item.evidenceClass === 'Analytical inference'
      ? 'C'
      : 'E';
  const credibility: InfoCredibility =
    item.evidenceClass === 'Verified fact'
      ? '1'
      : item.evidenceClass === 'Multiple-source corroboration'
      ? '2'
      : item.evidenceClass === 'Single-source reporting'
      ? '3'
      : '6';

  return {
    id: `ev-res-${item.id}`,
    sourceOriginId: item.id,
    originModule: 'Research Archive',
    title: item.title,
    summary: item.facts || item.assumptions || 'No fact summary recorded.',
    classification: item.evidenceClass,
    source,
    sourceUrl: item.sourceUrl || undefined,
    dateStr,
    author,
    reliability,
    credibility,
    independentGroup: `${author} / ${item.projectTag || item.id}`,
    missingProvenance: computeMissingProvenance({ source, dateStr, author, reliability }),
    stance: 'Diagnostic / Neutral',
    aiDraftMeta: item.aiDraftMeta,
  };
}

export function normalizeHumintToEvidence(src: HumintSource): NormalizedEvidenceItem {
  const classification: EvidenceClass =
    src.corroborationStatus === 'Corroborated'
      ? 'Multiple-source corroboration'
      : 'Single-source reporting';
  const source = `HUMINT Debrief: ${src.codename}`;
  const dateStr = src.lastContact?.trim() || 'Unrecorded';
  const author = src.codename;
  return {
    id: `ev-hum-${src.id}`,
    sourceOriginId: src.id,
    originModule: 'HUMINT',
    title: `${src.codename} — ${src.roleDescription}`,
    summary: src.debriefSummary,
    classification,
    source,
    dateStr,
    author,
    reliability: src.reliability,
    credibility: src.credibility,
    independentGroup: `HUMINT-${src.codename}`,
    missingProvenance: computeMissingProvenance({
      source,
      dateStr,
      author,
      reliability: src.reliability,
    }),
    stance: 'Diagnostic / Neutral',
  };
}

export function normalizeAlertToEvidence(alert: IndicatorAlert): NormalizedEvidenceItem {
  const source = alert.sourceReported?.trim() || 'Early Warning Desk Log';
  const dateStr = alert.date?.trim() || 'Unrecorded';
  const author = alert.sourceReported?.trim() || 'Unrecorded';
  const reliability: SourceReliability = alert.sourceReliability ?? 'C';
  const classification: EvidenceClass =
    reliability === 'A' || reliability === 'B'
      ? 'Multiple-source corroboration'
      : 'Single-source reporting';
  return {
    id: `ev-alt-${alert.id}`,
    sourceOriginId: alert.id,
    originModule: 'Early Warning',
    title: `[${alert.severity}] ${alert.title}`,
    summary: `${alert.indicator}: ${alert.changeNote}`,
    classification,
    source,
    dateStr,
    author,
    reliability,
    credibility: reliability === 'A' ? '1' : reliability === 'B' ? '2' : '3',
    independentGroup: source,
    missingProvenance: computeMissingProvenance({ source, dateStr, author, reliability }),
    stance: 'Diagnostic / Neutral',
  };
}

export function normalizePinToEvidence(pin: MapPin): NormalizedEvidenceItem {
  const classification: EvidenceClass =
    pin.confidence === 'Verified'
      ? 'Verified fact'
      : pin.confidence === 'Probable'
      ? 'Single-source reporting'
      : 'Unverified claim';
  const reliability: SourceReliability =
    pin.confidence === 'Verified' ? 'A' : pin.confidence === 'Probable' ? 'C' : 'E';
  const dateStr = pin.capturedAt?.slice(0, 10) || 'Unrecorded';
  const author = pin.addedById || 'GEOINT Operator';
  const source = `GEOINT (${pin.lat.toFixed(3)}, ${pin.lng.toFixed(3)})`;
  return {
    id: `ev-pin-${pin.id}`,
    sourceOriginId: pin.id,
    originModule: 'GEOINT Pin',
    title: `${pin.title} [${pin.category}]`,
    summary: pin.notes || 'Spatial observation logged in GEOINT Laboratory.',
    classification,
    source,
    dateStr,
    author,
    reliability,
    credibility: pin.confidence === 'Verified' ? '1' : '3',
    independentGroup: `GEOINT-${pin.category}-${pin.id}`,
    missingProvenance: computeMissingProvenance({ source, dateStr, author, reliability }),
    stance: 'Diagnostic / Neutral',
  };
}

export function normalizeNewsToEvidence(dispatch: NewsDispatch): NormalizedEvidenceItem {
  const firstSource = dispatch.sources[0];
  const source = firstSource?.title || firstSource?.url || 'Open-Source News Sweep';
  const dateStr = dispatch.generatedAt?.slice(0, 10) || 'Unrecorded';
  const author = firstSource?.title || 'Open-Source Wire';
  const classification: EvidenceClass =
    dispatch.sources.length >= 2 ? 'Multiple-source corroboration' : 'Single-source reporting';
  const reliability: SourceReliability = dispatch.sources.length >= 2 ? 'B' : 'C';
  return {
    id: `ev-news-${dispatch.id}`,
    sourceOriginId: dispatch.id,
    originModule: 'Live News',
    title: dispatch.query,
    summary: dispatch.summary.slice(0, 420),
    classification,
    source,
    sourceUrl: firstSource?.url,
    dateStr,
    author,
    reliability,
    credibility: dispatch.sources.length >= 2 ? '2' : '3',
    independentGroup: `News-${dispatch.region || 'Global'}-${firstSource?.title || dispatch.id}`,
    missingProvenance: computeMissingProvenance({ source, dateStr, author, reliability }),
    stance: 'Diagnostic / Neutral',
  };
}

export function normalizeTimelineToEvidence(ev: TimelineEvent): NormalizedEvidenceItem {
  const source = ev.sourceRef?.trim() || 'Unrecorded';
  const dateStr = ev.date?.trim() || 'Unrecorded';
  const author = ev.sourceRef?.trim() || 'Unrecorded';
  const reliability: SourceReliability =
    ev.evidenceClass === 'Verified fact'
      ? 'A'
      : ev.evidenceClass === 'Multiple-source corroboration'
      ? 'B'
      : 'C';
  return {
    id: `ev-tl-${ev.id}`,
    sourceOriginId: ev.id,
    originModule: 'Timeline',
    title: `${ev.date} — ${ev.title}`,
    summary: ev.description,
    classification: ev.evidenceClass,
    source,
    dateStr,
    author,
    reliability,
    credibility: ev.evidenceClass === 'Verified fact' ? '1' : '2',
    independentGroup: source,
    missingProvenance: computeMissingProvenance({ source, dateStr, author, reliability }),
    stance: 'Diagnostic / Neutral',
  };
}

export function normalizePublicOsintToEvidence(
  record: PublicOsintRecord
): NormalizedEvidenceItem {
  const classification: EvidenceClass =
    record.sourceLayer === 'Analyst Interpretation'
      ? 'Analytical inference'
      : record.processingStatus === 'Verified' && record.sourceLayer === 'Primary Source'
        ? 'Verified fact'
        : record.duplicateOfId || (record.reliability === 'A' && record.sourceLayer === 'Primary Source')
          ? 'Multiple-source corroboration'
          : 'Single-source reporting';

  const summarySource =
    record.translatedText?.trim() ||
    record.originalText.trim() ||
    record.analystInterpretation.trim() ||
    'Public source record collected.';

  const source = record.sourceUrl || record.sourceName || 'Unrecorded';
  const dateStr = record.publishedAt || record.collectedAt.slice(0, 10) || 'Unrecorded';
  const author = record.sourceName || 'Unrecorded';
  const reliability: SourceReliability = record.reliability || 'C';
  const credibility: InfoCredibility = record.credibility || '3';

  return {
    id: `ev-osint-${record.id}`,
    sourceOriginId: record.id,
    originModule: 'OSINT Public Source',
    title: `[${record.sourceLayer}] ${record.title}`,
    summary: summarySource.slice(0, 420),
    classification,
    source,
    sourceUrl: record.sourceUrl || undefined,
    dateStr,
    author,
    reliability,
    credibility,
    independentGroup: `${record.sourceLayer}-${record.sourceName || record.id}`,
    missingProvenance: computeMissingProvenance({ source, dateStr, author, reliability }),
    stance: 'Diagnostic / Neutral',
    aiDraftMeta: record.aiDraftMeta,
  };
}

export function harvestWorkspaceEvidence(
  state: Pick<
    WorkspaceState,
    'researchItems' | 'humintSources' | 'alerts' | 'pins' | 'newsDispatches' | 'timelineEvents' | 'countries'
  > & { osintRecords?: PublicOsintRecord[] },
  scope: { countryId?: string; caseId?: string }
): NormalizedEvidenceItem[] {
  const candidates: NormalizedEvidenceItem[] = [];
  const cId = scope.countryId;
  const kId = scope.caseId;

  for (const r of state.researchItems) {
    if ((!cId || r.countryId === cId) && (!kId || !r.caseId || r.caseId === kId)) {
      candidates.push(normalizeResearchToEvidence(r));
    }
  }
  for (const o of state.osintRecords ?? []) {
    if ((!cId || !o.countryId || o.countryId === cId) && (!kId || !o.linkedCaseId || o.linkedCaseId === kId)) {
      candidates.push(normalizePublicOsintToEvidence(o));
    }
  }
  for (const h of state.humintSources) {
    if (!kId || h.caseId === kId) {
      candidates.push(normalizeHumintToEvidence(h));
    }
  }
  for (const a of state.alerts) {
    if (!cId || a.countryId === cId) {
      candidates.push(normalizeAlertToEvidence(a));
    }
  }
  for (const p of state.pins) {
    if (!kId || p.caseId === kId) {
      candidates.push(normalizePinToEvidence(p));
    }
  }
  for (const n of state.newsDispatches) {
    if (!kId || !n.caseId || n.caseId === kId) {
      candidates.push(normalizeNewsToEvidence(n));
    }
  }
  for (const t of state.timelineEvents) {
    if (!cId || t.countryId === cId) {
      candidates.push(normalizeTimelineToEvidence(t));
    }
  }

  // Country dossier statistical indicators as verified/documented public records
  if (cId) {
    const country = state.countries.find((c) => c.id === cId);
    if (country) {
      for (const ind of country.indicators.slice(0, 8)) {
        const source = ind.source?.trim() || 'Unrecorded';
        const dateStr = ind.year?.trim() || 'Unrecorded';
        const author = ind.source?.trim() || 'Unrecorded';
        const reliability: SourceReliability = source.toLowerCase().includes('world bank') || source.toLowerCase().includes('imf') || source.toLowerCase().includes('un') ? 'A' : 'B';
        candidates.push({
          id: `ev-ind-${ind.id}`,
          sourceOriginId: ind.id,
          originModule: 'Country Dossier',
          title: `${country.name}: ${ind.label} (${ind.value}${ind.unit ? ` ${ind.unit}` : ''})`,
          summary: `${ind.category} indicator recorded for ${ind.year}: ${ind.value}${ind.unit ? ` ${ind.unit}` : ''}.`,
          classification: reliability === 'A' ? 'Verified fact' : 'Multiple-source corroboration',
          source,
          dateStr,
          author,
          reliability,
          credibility: reliability === 'A' ? '1' : '2',
          independentGroup: source,
          missingProvenance: computeMissingProvenance({ source, dateStr, author, reliability }),
          stance: 'Diagnostic / Neutral',
        });
      }
    }
  }

  return candidates;
}

export function summarizeEvidencePool(pool: NormalizedEvidenceItem[], nowMs: number = Date.now()): EvidenceAuditSummary {
  const byClassification: Record<EvidenceClass, number> = {
    'Verified fact': 0,
    'Multiple-source corroboration': 0,
    'Single-source reporting': 0,
    'Analytical inference': 0,
    'Unverified claim': 0,
    Hypothesis: 0,
  };
  const families = new Set<string>();
  let corroboratedCount = 0;
  let singleSourceCount = 0;
  let missingProvenanceCount = 0;
  let staleCount = 0;
  let aiDraftPendingCount = 0;

  for (const item of pool) {
    byClassification[item.classification] = (byClassification[item.classification] ?? 0) + 1;
    const fam = item.independentGroup.trim().toLowerCase() || item.source.trim().toLowerCase();
    if (fam && fam !== 'unrecorded') families.add(fam);
    if (item.classification === 'Verified fact' || item.classification === 'Multiple-source corroboration') {
      corroboratedCount += 1;
    }
    if (item.classification === 'Single-source reporting') {
      singleSourceCount += 1;
    }
    if (item.missingProvenance.length > 0) {
      missingProvenanceCount += 1;
    }
    if (assessSourceFreshness(item.dateStr, nowMs).label === 'Stale') {
      staleCount += 1;
    }
    if (item.aiDraftMeta?.isAiDraft && item.aiDraftMeta.reviewStatus === 'Pending Human Review') {
      aiDraftPendingCount += 1;
    }
  }

  return {
    totalCount: pool.length,
    byClassification,
    uniqueSourceFamilies: families.size,
    corroboratedCount,
    singleSourceCount,
    missingProvenanceCount,
    staleCount,
    aiDraftPendingCount,
  };
}

export function auditInformationRequirements(
  requirements: InformationRequirement[],
  evidencePool: NormalizedEvidenceItem[]
): RequirementCoverageAudit {
  const evidenceIds = new Set(evidencePool.map((e) => e.id));
  let pirCount = 0;
  let satisfiedCount = 0;
  let partiallyMetCount = 0;
  let openCount = 0;
  let gapCount = 0;
  const unansweredPirIds: string[] = [];

  for (const req of requirements) {
    if (req.priority === 'PIR') pirCount += 1;
    const validLinks = req.linkedEvidenceIds.filter((id) => evidenceIds.has(id));
    if (req.status === 'Satisfied' && validLinks.length > 0) {
      satisfiedCount += 1;
    } else if (req.status === 'Partially Met' || (req.status === 'Satisfied' && validLinks.length === 0)) {
      partiallyMetCount += 1;
      if (req.priority === 'PIR') unansweredPirIds.push(req.id);
    } else if (req.status === 'Gap') {
      gapCount += 1;
      if (req.priority === 'PIR') unansweredPirIds.push(req.id);
    } else {
      openCount += 1;
      if (req.priority === 'PIR') unansweredPirIds.push(req.id);
    }
  }

  const weighted = satisfiedCount * 1.0 + partiallyMetCount * 0.5;
  const coveragePct =
    requirements.length > 0 ? Math.round((weighted / requirements.length) * 100) : 0;

  return {
    totalCount: requirements.length,
    pirCount,
    satisfiedCount,
    partiallyMetCount,
    openCount,
    gapCount,
    coveragePct,
    unansweredPirIds,
  };
}

export function detectInvestigationContradictionsAndGaps(
  investigation: IntelligenceInvestigation,
  scopedResearch: ResearchItem[],
  humintSources: HumintSource[]
): { contradictions: ContradictionRecord[]; gaps: InformationGapRecord[] } {
  const existingContraIds = new Set(investigation.contradictions.map((c) => c.id));
  const detectedContras: ContradictionRecord[] = [...investigation.contradictions];

  // 1. Cross-source Research contradictions
  const resContras = detectContradictions(scopedResearch);
  for (const c of resContras) {
    const id = `auto-${c.id}`;
    if (!existingContraIds.has(id)) {
      existingContraIds.add(id);
      detectedContras.push({
        id,
        kind: 'Cross-Source Conflict',
        severity: c.severity,
        description: `${c.reason} between "${c.itemATitle}" and "${c.itemBTitle}".`,
        linkedEvidenceIds: [`ev-res-${c.itemAId}`, `ev-res-${c.itemBId}`],
        resolutionStatus: 'Unresolved',
      });
    }
  }

  // 2. Stance tension inside evidence pool (when strong support and strong contradiction coexist)
  const supportItems = investigation.evidencePool.filter((e) =>
    investigation.supportingEvidenceIds.includes(e.id)
  );
  const contraItems = investigation.evidencePool.filter((e) =>
    investigation.contradictoryEvidenceIds.includes(e.id)
  );
  if (
    contraItems.some((e) => e.reliability === 'A' || e.reliability === 'B') &&
    supportItems.length > 0 &&
    !existingContraIds.has('auto-high-rel-disconfirmation')
  ) {
    const strongContra = contraItems.find((e) => e.reliability === 'A' || e.reliability === 'B')!;
    detectedContras.push({
      id: 'auto-high-rel-disconfirmation',
      kind: 'Credibility Mismatch',
      severity: 'High',
      description: `High-reliability evidence "${strongContra.title}" (${strongContra.reliability}${strongContra.credibility}) contradicts the primary judgment and must be explicitly reconciled.`,
      linkedEvidenceIds: [strongContra.id],
      resolutionStatus: 'Unresolved',
    });
  }

  // 3. Auto-detect Information Gaps
  const existingGapIds = new Set(investigation.gaps.map((g) => g.id));
  const detectedGaps: InformationGapRecord[] = [...investigation.gaps];

  for (const req of investigation.requirements) {
    if (req.status === 'Gap' || (req.priority === 'PIR' && req.linkedEvidenceIds.length === 0)) {
      const gapId = `auto-gap-req-${req.id}`;
      if (!existingGapIds.has(gapId)) {
        existingGapIds.add(gapId);
        detectedGaps.push({
          id: gapId,
          description: `Unanswered ${req.priority}: "${req.question}" lacks linked public-source evidence.`,
          domain: req.domain,
          severity: req.priority === 'PIR' ? 'Critical' : 'Moderate',
          linkedRequirementId: req.id,
          collectionPlan: req.gapNote || 'Task OSINT & country desk collection against primary official releases.',
          status: 'Open',
        });
      }
    }
  }

  const uncorroboratedHumint = humintSources.filter(
    (h) => h.corroborationStatus !== 'Corroborated' && (!investigation.caseId || h.caseId === investigation.caseId)
  );
  if (uncorroboratedHumint.length > 0 && !existingGapIds.has('auto-gap-humint-corrob')) {
    detectedGaps.push({
      id: 'auto-gap-humint-corrob',
      description: `${uncorroboratedHumint.length} HUMINT debrief(s) (${uncorroboratedHumint.map((h) => h.codename).join(', ')}) remain single-source or pending independent corroboration.`,
      domain: 'HUMINT / Field',
      severity: 'Moderate',
      collectionPlan: 'Cross-check field debrief claims against port/regulatory bulletins or satellite imagery.',
      status: 'Open',
    });
  }

  const missingProvItems = investigation.evidencePool.filter((e) => e.missingProvenance.length >= 2);
  if (missingProvItems.length > 0 && !existingGapIds.has('auto-gap-provenance')) {
    detectedGaps.push({
      id: 'auto-gap-provenance',
      description: `${missingProvItems.length} collected evidence item(s) lack complete source/date/author provenance.`,
      domain: 'Source Provenance',
      severity: 'Moderate',
      collectionPlan: 'Verify primary document publication date, author/agency, and canonical URL.',
      status: 'Open',
    });
  }

  return { contradictions: detectedContras, gaps: detectedGaps };
}

export function analyzeCausalChain(
  nodes: CausalNode[],
  edges: CausalEdge[]
): CausalAnalysisReport {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const adj = new Map<string, string[]>();
  for (const n of nodes) adj.set(n.id, []);

  const ungroundedEdgeIds: string[] = [];
  const assumedEdgeIds: string[] = [];

  for (const e of edges) {
    if (nodeMap.has(e.fromNodeId) && nodeMap.has(e.toNodeId)) {
      adj.get(e.fromNodeId)!.push(e.toNodeId);
    }
    if (e.evidenceIds.length === 0) ungroundedEdgeIds.push(e.id);
    if (e.isAssumed) assumedEdgeIds.push(e.id);
  }

  // Cycle detection via 3-color DFS
  const color = new Map<string, 0 | 1 | 2>();
  const parent = new Map<string, string | null>();
  let cycleSample: string[] = [];
  let hasCycle = false;

  const dfs = (u: string) => {
    if (hasCycle) return;
    color.set(u, 1);
    for (const v of adj.get(u) ?? []) {
      const c = color.get(v) ?? 0;
      if (c === 1) {
        hasCycle = true;
        const path: string[] = [nodeMap.get(v)?.label ?? v];
        let cur: string | null | undefined = u;
        while (cur && cur !== v && path.length < 12) {
          path.unshift(nodeMap.get(cur)?.label ?? cur);
          cur = parent.get(cur);
        }
        cycleSample = path;
        return;
      }
      if (c === 0) {
        parent.set(v, u);
        dfs(v);
      }
    }
    color.set(u, 2);
  };

  for (const n of nodes) {
    if ((color.get(n.id) ?? 0) === 0) {
      parent.set(n.id, null);
      dfs(n.id);
    }
  }

  // Longest DAG path (guarded against cycles with visited set per walk)
  let longestChain: string[] = [];
  const walk = (u: string, trail: string[], seen: Set<string>) => {
    if (trail.length > longestChain.length) {
      longestChain = [...trail];
    }
    for (const v of adj.get(u) ?? []) {
      if (!seen.has(v)) {
        seen.add(v);
        walk(v, [...trail, v], seen);
        seen.delete(v);
      }
    }
  };

  const roots = nodes.filter(
    (n) => n.role === 'Driver' || !edges.some((e) => e.toNodeId === n.id)
  );
  for (const r of roots) {
    walk(r.id, [r.id], new Set([r.id]));
  }

  const longestChainLabels = longestChain.map((id) => nodeMap.get(id)?.label ?? id);
  const driverNodeIds = nodes.filter((n) => n.role === 'Driver').map((n) => n.id);
  const outcomeNodeIds = nodes.filter((n) => n.role === 'Outcome').map((n) => n.id);
  const confounderNodeIds = nodes.filter((n) => n.role === 'Confounder').map((n) => n.id);

  const findings: string[] = [];
  if (nodes.length === 0) {
    findings.push('No causal nodes defined yet. Add Drivers, Mechanisms, Confounders, and Outcomes.');
  } else {
    if (outcomeNodeIds.length === 0) {
      findings.push('Missing explicit Outcome node to anchor the intelligence question.');
    }
    if (confounderNodeIds.length === 0 && nodes.length >= 3) {
      findings.push('No Confounder node modeled yet — evaluate alternative exogenous causes.');
    }
    if (ungroundedEdgeIds.length > 0) {
      findings.push(
        `${ungroundedEdgeIds.length} causal link(s) have no attached evidence records and rest on structural judgment.`
      );
    }
    if (hasCycle) {
      findings.push(`Reinforcing feedback loop detected: ${cycleSample.join(' -> ')}.`);
    } else if (longestChainLabels.length >= 2) {
      findings.push(`Primary causal chain (${longestChainLabels.length} steps): ${longestChainLabels.join(' -> ')}.`);
    }
  }

  return {
    nodeCount: nodes.length,
    edgeCount: edges.length,
    driverNodeIds,
    outcomeNodeIds,
    confounderNodeIds,
    ungroundedEdgeIds,
    assumedEdgeIds,
    hasCycle,
    cycleSample,
    longestChainLabels,
    findings,
  };
}

export function computeAssumptionConfidenceAssessment(
  investigation: IntelligenceInvestigation,
  nowMs: number = Date.now()
): TransparentConfidenceBreakdown {
  const supporting = investigation.evidencePool.filter((e) =>
    investigation.supportingEvidenceIds.includes(e.id)
  );
  const contradicting = investigation.evidencePool.filter((e) =>
    investigation.contradictoryEvidenceIds.includes(e.id)
  );
  const activeEvidence = supporting.length > 0 ? supporting : investigation.evidencePool;

  // 1. Evidence quality score (Admiralty + class weighted)
  let evidenceQualityScore = 0;
  if (activeEvidence.length > 0) {
    const sum = activeEvidence.reduce((acc, ev) => {
      const rel = RELIABILITY_SCORE[ev.reliability] ?? 45;
      const cls = EVIDENCE_CLASS_WEIGHT[ev.classification] ?? 45;
      const freshPenalty = assessSourceFreshness(ev.dateStr, nowMs).label === 'Stale' ? -10 : 0;
      return acc + Math.max(10, Math.round(rel * 0.5 + cls * 0.5 + freshPenalty));
    }, 0);
    evidenceQualityScore = Math.round(sum / activeEvidence.length);
  }

  // 2. Provenance completeness (% of 4 required fields present across pool)
  let provenanceCompletenessPct = 0;
  if (investigation.evidencePool.length > 0) {
    const ratioSum = investigation.evidencePool.reduce(
      (acc, ev) => acc + (4 - ev.missingProvenance.length) / 4,
      0
    );
    provenanceCompletenessPct = Math.round((ratioSum / investigation.evidencePool.length) * 100);
  }

  // 3. Corroboration diversity
  const uniqueFamilies = new Set(
    supporting
      .map((s) => s.independentGroup.trim().toLowerCase())
      .filter((g) => g && g !== 'unrecorded')
  ).size;
  const corroborationDiversityScore = Math.min(
    100,
    uniqueFamilies === 0 ? 10 : uniqueFamilies === 1 ? 42 : uniqueFamilies === 2 ? 74 : 92
  );

  // 4. Assumption fragility penalty
  let assumptionFragilityPenalty = 0;
  for (const a of investigation.assumptions) {
    if (a.status === 'Validated') continue;
    const base =
      a.criticality === 'Keystone' ? 8 : a.criticality === 'Supporting' ? 4 : 2;
    const plausMult = a.plausibility === 'Low' ? 2.0 : a.plausibility === 'Moderate' ? 1.25 : 0.7;
    const statusMult = a.status === 'Falsified' ? 2.4 : a.status === 'Weakened' ? 1.6 : 1.0;
    assumptionFragilityPenalty += Math.round(base * plausMult * statusMult);
  }
  if (investigation.assumptions.length === 0) {
    assumptionFragilityPenalty = 12; // Unstated assumptions are risky
  }
  assumptionFragilityPenalty = Math.min(45, assumptionFragilityPenalty);

  // 5. Contradiction & refutation penalty
  const unresolvedContras = investigation.contradictions.filter(
    (c) => c.resolutionStatus !== 'Resolved'
  );
  const contradictionPenalty = Math.min(
    35,
    unresolvedContras.reduce((acc, c) => acc + (c.severity === 'High' ? 9 : 5), 0) +
      contradicting.length * 4
  );

  // 6. Information gap penalty
  const openGaps = investigation.gaps.filter((g) => g.status !== 'Closed');
  const gapPenalty = Math.min(
    25,
    openGaps.reduce(
      (acc, g) => acc + (g.severity === 'Critical' ? 8 : g.severity === 'Moderate' ? 4 : 2),
      0
    )
  );

  const rawPositive = Math.round(
    evidenceQualityScore * 0.45 +
      corroborationDiversityScore * 0.35 +
      provenanceCompletenessPct * 0.2
  );
  const compositeRigorScore = Math.max(
    5,
    Math.min(100, rawPositive - Math.round((assumptionFragilityPenalty + contradictionPenalty + gapPenalty) * 0.55))
  );

  const computedConfidence: ConfidenceRating =
    compositeRigorScore >= 72 &&
    uniqueFamilies >= 2 &&
    !investigation.assumptions.some((a) => a.status === 'Falsified' && a.criticality === 'Keystone')
      ? 'High'
      : compositeRigorScore >= 46
      ? 'Moderate'
      : 'Low';

  const center = Math.max(15, Math.min(90, investigation.judgmentProbabilityPct || 50));
  const halfWidth =
    computedConfidence === 'High' ? 10 : computedConfidence === 'Moderate' ? 16 : 24;
  const low = Math.max(5, center - halfWidth);
  const high = Math.min(95, center + halfWidth);
  const icdLabel = getIcd203LikelihoodBand(center).label;

  const statedRank = CONFIDENCE_RANK[investigation.judgmentConfidence];
  const compRank = CONFIDENCE_RANK[computedConfidence];
  const hasFalsifiedKeystone = investigation.assumptions.some(
    (a) => a.criticality === 'Keystone' && a.status === 'Falsified'
  );

  let calibrationStatus: TransparentConfidenceBreakdown['calibrationStatus'] = 'Aligned';
  let calibrationNote = `Analyst confidence (${investigation.judgmentConfidence}) matches structural evidence rigor (${compositeRigorScore}/100).`;
  if (statedRank > compRank || hasFalsifiedKeystone) {
    calibrationStatus = 'Overconfident Warning';
    calibrationNote = hasFalsifiedKeystone
      ? 'A Keystone assumption is marked Falsified; downgrade confidence until judgment is revised.'
      : `Stated ${investigation.judgmentConfidence} confidence exceeds assumption-adjusted baseline (${computedConfidence}, rigor ${compositeRigorScore}/100).`;
  } else if (statedRank < compRank && unresolvedContras.length === 0) {
    calibrationStatus = 'Underconfident';
    calibrationNote = `Supporting corroboration (${uniqueFamilies} families, rigor ${compositeRigorScore}/100) warrants ${computedConfidence} confidence.`;
  }

  const formulaSteps = [
    `Positive Base (${rawPositive}/100) = 45% Evidence Quality (${evidenceQualityScore}) + 35% Source Diversity (${corroborationDiversityScore}) + 20% Provenance Completeness (${provenanceCompletenessPct}%)`,
    `Fragility Deductions = Assumptions (-${assumptionFragilityPenalty}) + Unresolved Contradictions (-${contradictionPenalty}) + Open Gaps (-${gapPenalty}) weighted at 55%`,
    `Net Rigor Score = ${compositeRigorScore}/100 -> Algorithmic Confidence Baseline: ${computedConfidence}`,
    `Uncertainty Band around ${center}% = ±${halfWidth} pp (${low}%–${high}%, ICD 203 "${icdLabel}")`,
  ];

  return {
    evidenceQualityScore,
    provenanceCompletenessPct,
    corroborationDiversityScore,
    assumptionFragilityPenalty,
    contradictionPenalty,
    gapPenalty,
    compositeRigorScore,
    computedConfidence,
    suggestedProbabilityBand: { low, high, icdLabel },
    analystConfidence: investigation.judgmentConfidence,
    analystProbabilityPct: investigation.judgmentProbabilityPct,
    calibrationStatus,
    calibrationNote,
    formulaSteps,
  };
}

export function validateConclusionTraceability(
  investigation: IntelligenceInvestigation
): ConclusionTraceabilityAudit {
  const validPoolIds = new Set(investigation.evidencePool.map((e) => e.id));
  const supportingLinked = investigation.supportingEvidenceIds.filter((id) => validPoolIds.has(id));
  const contradictoryLinked = investigation.contradictoryEvidenceIds.filter((id) =>
    validPoolIds.has(id)
  );
  const unverifiedSupportingCount = supportingLinked.filter((id) => {
    const item = investigation.evidencePool.find((e) => e.id === id);
    return item && (item.classification === 'Unverified claim' || item.classification === 'Hypothesis');
  }).length;

  const hasJudgment = investigation.analystJudgment.trim().length >= 25;
  const hasExecutiveBrief = investigation.executiveBriefSummary.trim().length >= 25;
  const aiDraftPendingReview = Boolean(
    investigation.aiDraftMeta?.isAiDraft &&
      investigation.aiDraftMeta.reviewStatus === 'Pending Human Review'
  );
  const humanApproved = Boolean(
    investigation.humanApprovedBy &&
      (!investigation.aiDraftMeta?.isAiDraft ||
        investigation.aiDraftMeta.reviewStatus === 'Reviewed & Accepted')
  );

  const blockers: string[] = [];
  const warnings: string[] = [];

  if (!hasJudgment) {
    blockers.push('Analyst judgment must be written (at least 25 characters).');
  }
  if (supportingLinked.length === 0) {
    blockers.push('At least 1 supporting evidence item must be linked directly to the conclusion.');
  }
  if (contradictoryLinked.length === 0) {
    blockers.push(
      'At least 1 contradicting / disconfirming evidence item must be explicitly linked (or logged to verify absence of refutation).'
    );
  }
  if (aiDraftPendingReview) {
    blockers.push('AI-generated brief/judgment draft is still Pending Human Review.');
  }

  if (!hasExecutiveBrief) {
    warnings.push('Executive brief narrative is incomplete.');
  }
  if (unverifiedSupportingCount > 0) {
    warnings.push(`${unverifiedSupportingCount} supporting link(s) carry Unverified claim / Hypothesis classification.`);
  }
  if (supportingLinked.length === 1) {
    warnings.push('Single-source judgment warning: only 1 supporting evidence record linked.');
  }

  return {
    hasJudgment,
    hasExecutiveBrief,
    supportingLinkedCount: supportingLinked.length,
    contradictoryLinkedCount: contradictoryLinked.length,
    unverifiedSupportingCount,
    aiDraftPendingReview,
    humanApproved,
    readyForExecutiveRelease: blockers.length === 0,
    blockers,
    warnings,
  };
}

export function compileInvestigationBrief(
  investigation: IntelligenceInvestigation,
  context: {
    country?: CountryProfile;
    achMatrices: AchMatrix[];
    conclusions: EvidenceConclusion[];
    riskDependencies: RiskDependencyItem[];
    scenarios: ScenarioModel[];
    swotByCountry: Record<string, SwotBoard>;
    pestleByCountry: Record<string, PestleBoard>;
    researchItems: ResearchItem[];
    humintSources: HumintSource[];
  }
): {
  title: string;
  subtitle: string;
  statusLabel: string;
  reviewerLabel?: string;
  sections: Array<{ heading: string; body: string }>;
  bibliography: string[];
} {
  const evidenceAudit = summarizeEvidencePool(investigation.evidencePool);
  const reqAudit = auditInformationRequirements(
    investigation.requirements,
    investigation.evidencePool
  );
  const causalReport = analyzeCausalChain(investigation.causalNodes, investigation.causalEdges);
  const confidenceReport = computeAssumptionConfidenceAssessment(investigation);
  const traceability = validateConclusionTraceability(investigation);

  const linkedAch = context.achMatrices.find((m) => m.id === investigation.linkedAchMatrixId);
  const achEval = linkedAch ? computeAchEvaluation(linkedAch) : null;

  const linkedConclusion = context.conclusions.find(
    (c) => c.id === investigation.linkedConclusionId
  );
  const concRigor = linkedConclusion
    ? evaluateConclusionRigor(linkedConclusion, context.researchItems)
    : null;

  const country = context.country;
  const swot = country ? context.swotByCountry[country.id] : undefined;
  const pestle = country ? context.pestleByCountry[country.id] : undefined;
  const countryRisks = country
    ? context.riskDependencies.filter((r) => r.countryId === country.id)
    : context.riskDependencies.filter((r) => investigation.linkedRiskIds.includes(r.id));

  const sections: Array<{ heading: string; body: string }> = [];

  const draftNotice = traceability.aiDraftPendingReview
    ? 'NOTICE: THIS ASSESSMENT CONTAINS AI-GENERATED DRAFT ELEMENTS PENDING HUMAN REVIEW.\n\n'
    : '';

  sections.push({
    heading: '1. Intelligence Question & Scope',
    body: `${draftNotice}Question: ${investigation.intelligenceQuestion}\nScope: ${investigation.scopeNote}${country ? `\nPrimary Country Focus: ${country.name} (${country.isoCode})` : ''}\nInformation Requirements Coverage: ${reqAudit.satisfiedCount}/${reqAudit.totalCount} Satisfied (${reqAudit.coveragePct}% weighted · ${reqAudit.gapCount} explicit Gap(s))`,
  });

  sections.push({
    heading: '2. Executive Brief & Analyst Judgment',
    body: `Executive Summary:\n${investigation.executiveBriefSummary || 'Pending executive narrative.'}\n\nAnalyst Judgment:\n${investigation.analystJudgment || 'Pending analyst judgment.'}\n\nStated Assessment: ${investigation.judgmentConfidence} Confidence · ${investigation.judgmentProbabilityPct}% (${getIcd203LikelihoodBand(investigation.judgmentProbabilityPct).label})\nCalibration Check: ${confidenceReport.calibrationStatus} — ${confidenceReport.calibrationNote}`,
  });

  const supItems = investigation.evidencePool.filter((e) =>
    investigation.supportingEvidenceIds.includes(e.id)
  );
  const conItems = investigation.evidencePool.filter((e) =>
    investigation.contradictoryEvidenceIds.includes(e.id)
  );

  sections.push({
    heading: '3. Conclusion Traceability (Supporting vs. Contradictory Evidence)',
    body: [
      `Supporting Evidence (${supItems.length}):`,
      supItems.length > 0
        ? supItems
            .map(
              (e) =>
                `• [${e.classification} · ${e.reliability}${e.credibility}] ${e.title} (${e.author}, ${e.dateStr}, Source: ${e.source})${e.missingProvenance.length > 0 ? ` [Missing: ${e.missingProvenance.join(', ')}]` : ''}`
            )
            .join('\n')
        : '• DEFICIT: No supporting evidence explicitly linked.',
      '',
      `Contradicting / Disconfirming Evidence (${conItems.length}):`,
      conItems.length > 0
        ? conItems
            .map(
              (e) =>
                `• [${e.classification} · ${e.reliability}${e.credibility}] ${e.title} (${e.author}, ${e.dateStr}, Source: ${e.source})`
            )
            .join('\n')
        : '• DEFICIT: No contradicting or alternative evidence explicitly linked.',
      ...(linkedConclusion && concRigor
        ? [
            '',
            `Linked Conclusion Rigor (${linkedConclusion.title}): ${concRigor.corroborationStatus} · ${concRigor.uniqueIndependentSources} source families · Open Red-Team Challenges: ${concRigor.openRedTeamCount}`,
          ]
        : []),
    ].join('\n'),
  });

  sections.push({
    heading: '4. Information Requirements, Contradictions & Knowledge Gaps',
    body: [
      `Requirements (${investigation.requirements.length}):`,
      ...investigation.requirements.map(
        (r) => `• [${r.priority} · ${r.status}] ${r.question} (${r.domain})`
      ),
      '',
      `Contradictions (${investigation.contradictions.length}):`,
      ...(investigation.contradictions.length > 0
        ? investigation.contradictions.map(
            (c) => `• [${c.severity} · ${c.resolutionStatus}] ${c.description}`
          )
        : ['• No unresolved cross-source contradictions flagged.']),
      '',
      `Information Gaps (${investigation.gaps.length}):`,
      ...(investigation.gaps.length > 0
        ? investigation.gaps.map(
            (g) => `• [${g.severity} · ${g.status}] ${g.description} — Collection: ${g.collectionPlan}`
          )
        : ['• No open collection gaps recorded.']),
    ].join('\n'),
  });

  if (achEval && linkedAch) {
    sections.push({
      heading: '5. Competing Hypotheses (ACH) & Structured Bayesian Assessment',
      body: [
        `Matrix: ${linkedAch.title} (${achEval.totalEvidenceRows} evidence rows, ${achEval.diagnosticRowCount} diagnostic)`,
        ...achEval.hypotheses
          .slice()
          .sort((a, b) => a.rank - b.rank)
          .map(
            (h) =>
              `• #${h.rank} ${h.code}: ${h.label} — Prior ${h.priorPct}% -> Posterior ${h.posteriorPct}% (${h.icd203Band.label}) | Inconsistency: ${h.inconsistencyScore} (weighted ${h.weightedInconsistency})`
          ),
        `Bayes Factor (Leader vs Runner-Up): ${achEval.bayesFactorVsRunnerUp ?? 'N/A'}× (${achEval.bayesFactorInterpretation})`,
        ...(achEval.divergenceWarning ? [`WARNING: ${achEval.divergenceWarning}`] : []),
      ].join('\n'),
    });
  }

  sections.push({
    heading: '6. Causal Chain & Structural Matrices (Causal / SWOT / PESTLE / Risk)',
    body: [
      `Causal Model: ${causalReport.nodeCount} nodes, ${causalReport.edgeCount} directed links${causalReport.hasCycle ? ' (Feedback cycle present)' : ''}`,
      ...causalReport.findings.map((f) => `• ${f}`),
      ...(swot
        ? [
            '',
            `SWOT (${country?.name}): Strengths(${swot.strengths.length}) · Weaknesses(${swot.weaknesses.length}) · Opportunities(${swot.opportunities.length}) · Threats(${swot.threats.length})`,
          ]
        : []),
      ...(pestle
        ? [
            `PESTLE (${country?.name}): P(${pestle.political.length}) E(${pestle.economic.length}) S(${pestle.social.length}) T(${pestle.technological.length}) L(${pestle.legal.length}) Env(${pestle.environmental.length})`,
          ]
        : []),
      ...(countryRisks.length > 0
        ? [
            `Linked Risk Matrix Items (${countryRisks.length}):`,
            ...countryRisks.slice(0, 6).map(
              (rk) =>
                `• [${rk.domain} · Exposure ${rk.exposure} / Likelihood ${rk.likelihood}] ${rk.subject}: ${rk.dependencyOrRisk}`
            ),
          ]
        : []),
    ].join('\n'),
  });

  sections.push({
    heading: '7. Transparent Assumption-Based Confidence Model',
    body: [
      ...confidenceReport.formulaSteps.map((s) => `• ${s}`),
      '',
      `Key Assumptions (${investigation.assumptions.length}):`,
      ...(investigation.assumptions.length > 0
        ? investigation.assumptions.map(
            (a) =>
              `• [${a.criticality} · Plausibility ${a.plausibility} · Status ${a.status}] ${a.statement} (If false: ${a.impactIfFalse})`
          )
        : ['• No explicit assumptions logged yet.']),
    ].join('\n'),
  });

  sections.push({
    heading: '8. Indicators & Early Warning Signposts',
    body:
      investigation.indicators.length > 0
        ? investigation.indicators
            .map(
              (ind) =>
                `• [${ind.polarity} · ${ind.status} · ${ind.domain}] ${ind.title} | Threshold: ${ind.threshold} | Current: ${ind.currentReading}`
            )
            .join('\n')
        : 'No structured indicators registered yet.',
  });

  const bibliography = investigation.evidencePool.map(
    (e) =>
      `${e.author} (${e.dateStr}). "${e.title}" [${e.classification}, ${e.reliability}${e.credibility}, ${e.originModule}] — Source: ${e.source}${e.sourceUrl ? ` (${e.sourceUrl})` : ''}`
  );

  return {
    title: investigation.title,
    subtitle: `Evidence Pool: ${evidenceAudit.totalCount} items (${evidenceAudit.uniqueSourceFamilies} independent families) · Updated ${investigation.updatedAt}`,
    statusLabel: traceability.aiDraftPendingReview
      ? 'AI Draft — Pending Human Review'
      : investigation.humanApprovedBy
      ? 'Human Reviewed & Approved'
      : 'Analyst Working Draft',
    reviewerLabel: investigation.humanApprovedBy,
    sections,
    bibliography,
  };
}
