import type {
  AchCellScore,
  AchCredibility,
  AchMatrix,
  ConfidenceRating,
  EvidenceConclusion,
  ForecastBacktestRecord,
  ResearchItem,
  SourceReliability,
} from '../types/intel';
import { assessSourceFreshness, detectContradictions, type ContradictionFinding } from './analytics';

export interface AchHypothesisResult {
  hypothesisId: string;
  code: string;
  label: string;
  priorPct: number;
  posteriorPct: number;
  inconsistencyScore: number;
  weightedInconsistency: number;
  ccCount: number;
  cCount: number;
  iCount: number;
  iiCount: number;
  rank: number;
}

export interface AchRowDiagnosticity {
  rowId: string;
  score: number;
  label: 'High' | 'Moderate' | 'Non-Diagnostic';
}

export interface AchEvaluationResult {
  hypotheses: AchHypothesisResult[];
  leadingHypothesisId: string | null;
  leastInconsistentHypothesisId: string | null;
  rowDiagnosticity: Record<string, AchRowDiagnosticity>;
  totalEvidenceRows: number;
}

export interface ConclusionRigorReport {
  supportingCount: number;
  contradictoryCount: number;
  uniqueIndependentSources: number;
  corroborationStatus: 'Corroborated' | 'Partially Corroborated' | 'Single-Source Warning';
  avgReliabilityScore: number;
  freshnessBreakdown: {
    Fresh: number;
    Aging: number;
    Stale: number;
    Undated: number;
  };
  openRedTeamCount: number;
  recommendedConfidence: ConfidenceRating;
  calibrationStatus: 'Well-Calibrated' | 'Overconfident Warning' | 'Underconfident';
  calibrationNotes: string[];
  matchedContradictions: ContradictionFinding[];
}

export interface BacktestCalibrationBucket {
  label: string;
  minPct: number;
  maxPct: number;
  count: number;
  avgPredictedPct: number;
  actualOutcomePct: number;
  calibrationErrorPct: number;
}

export interface ForecastBacktestSummary {
  totalCount: number;
  resolvedCount: number;
  pendingCount: number;
  brierScore: number | null;
  hitRatePct: number | null;
  calibrationBuckets: BacktestCalibrationBucket[];
}

const CREDIBILITY_WEIGHT: Record<AchCredibility, number> = {
  H: 1.5,
  M: 1.0,
  L: 0.6,
};

const LIKELIHOOD_EXPONENT: Record<AchCredibility, number> = {
  H: 1.25,
  M: 1.0,
  L: 0.55,
};

const BASE_LIKELIHOOD: Record<AchCellScore, number> = {
  CC: 1.55,
  C: 1.15,
  'N/A': 1.0,
  I: 0.58,
  II: 0.25,
};

const DIAGNOSTIC_VALUE: Record<AchCellScore, number> = {
  CC: 2,
  C: 1,
  'N/A': 0,
  I: -1,
  II: -2,
};

const RELIABILITY_NUMERIC: Record<SourceReliability, number> = {
  A: 95,
  B: 82,
  C: 68,
  D: 50,
  E: 35,
  F: 25,
};

const CONFIDENCE_RANK: Record<ConfidenceRating, number> = {
  Low: 1,
  Moderate: 2,
  High: 3,
};

export function cycleAchScore(current: AchCellScore | undefined): AchCellScore {
  const order: AchCellScore[] = ['CC', 'C', 'I', 'II', 'N/A'];
  if (!current) return 'C';
  const idx = order.indexOf(current);
  return order[(idx + 1) % order.length];
}

export function computeAchEvaluation(matrix: AchMatrix): AchEvaluationResult {
  const hyps = matrix.hypotheses;
  if (hyps.length === 0) {
    return {
      hypotheses: [],
      leadingHypothesisId: null,
      leastInconsistentHypothesisId: null,
      rowDiagnosticity: {},
      totalEvidenceRows: matrix.evidenceRows.length,
    };
  }

  const rawPriorSum = hyps.reduce((sum, h) => sum + Math.max(0.1, h.priorPct), 0);
  const normalizedPriors = hyps.map((h) => (Math.max(0.1, h.priorPct) / rawPriorSum) * 100);

  const rowDiagnosticity: Record<string, AchRowDiagnosticity> = {};
  for (const row of matrix.evidenceRows) {
    const vals = hyps.map((h) => DIAGNOSTIC_VALUE[row.scores[h.id] ?? 'N/A']);
    const spread = Math.max(...vals) - Math.min(...vals);
    rowDiagnosticity[row.id] = {
      rowId: row.id,
      score: spread,
      label: spread >= 2 ? 'High' : spread === 1 ? 'Moderate' : 'Non-Diagnostic',
    };
  }

  const unnormalizedPosteriors: number[] = [];
  const prelim = hyps.map((h, idx) => {
    let inconsistencyScore = 0;
    let weightedInconsistency = 0;
    let ccCount = 0;
    let cCount = 0;
    let iCount = 0;
    let iiCount = 0;
    let likelihoodProduct = 1;

    for (const row of matrix.evidenceRows) {
      const score = row.scores[h.id] ?? 'N/A';
      const cred = row.credibility ?? 'M';
      if (score === 'CC') ccCount += 1;
      else if (score === 'C') cCount += 1;
      else if (score === 'I') {
        iCount += 1;
        inconsistencyScore += 1;
        weightedInconsistency += CREDIBILITY_WEIGHT[cred];
      } else if (score === 'II') {
        iiCount += 1;
        inconsistencyScore += 2;
        weightedInconsistency += 2 * CREDIBILITY_WEIGHT[cred];
      }

      const factor = Math.pow(BASE_LIKELIHOOD[score], LIKELIHOOD_EXPONENT[cred]);
      likelihoodProduct *= factor;
    }

    const prior = normalizedPriors[idx] / 100;
    unnormalizedPosteriors.push(prior * likelihoodProduct);

    return {
      hypothesisId: h.id,
      code: h.code,
      label: h.label,
      priorPct: Math.round(normalizedPriors[idx] * 10) / 10,
      inconsistencyScore,
      weightedInconsistency: Math.round(weightedInconsistency * 10) / 10,
      ccCount,
      cCount,
      iCount,
      iiCount,
    };
  });

  const postSum = unnormalizedPosteriors.reduce((a, b) => a + b, 0) || 1;
  const posteriors = unnormalizedPosteriors.map((p) => (p / postSum) * 100);

  const combined = prelim.map((item, idx) => ({
    ...item,
    posteriorPct: Math.round(posteriors[idx] * 10) / 10,
    rank: 1,
  }));

  // Assign ranks by Bayesian posterior descending, tie-broken by lower inconsistencyScore
  const rankedOrder = [...combined].sort((a, b) => {
    if (b.posteriorPct !== a.posteriorPct) return b.posteriorPct - a.posteriorPct;
    return a.inconsistencyScore - b.inconsistencyScore;
  });

  const rankById = new Map<string, number>();
  rankedOrder.forEach((entry, i) => rankById.set(entry.hypothesisId, i + 1));

  const hypotheses: AchHypothesisResult[] = combined.map((c) => ({
    ...c,
    rank: rankById.get(c.hypothesisId) ?? 1,
  }));

  const leastInconsistent = [...hypotheses].sort((a, b) => {
    if (a.inconsistencyScore !== b.inconsistencyScore) {
      return a.inconsistencyScore - b.inconsistencyScore;
    }
    return b.posteriorPct - a.posteriorPct;
  })[0];

  return {
    hypotheses,
    leadingHypothesisId: rankedOrder[0]?.hypothesisId ?? null,
    leastInconsistentHypothesisId: leastInconsistent?.hypothesisId ?? null,
    rowDiagnosticity,
    totalEvidenceRows: matrix.evidenceRows.length,
  };
}

export function evaluateConclusionRigor(
  conclusion: EvidenceConclusion,
  researchItems: ResearchItem[] = [],
  nowMs: number = Date.now()
): ConclusionRigorReport {
  const supporting = conclusion.supportingEvidence;
  const contradictory = conclusion.contradictoryEvidence;

  const groupKeys = new Set(
    supporting
      .map((ev) => (ev.independentGroup || ev.sourceRef || ev.label).trim().toLowerCase())
      .filter(Boolean)
  );
  const uniqueIndependentSources = groupKeys.size;

  const hasCorroboratedClass = supporting.some(
    (ev) =>
      ev.evidenceClass === 'Verified fact' ||
      ev.evidenceClass === 'Multiple-source corroboration'
  );

  const corroborationStatus: ConclusionRigorReport['corroborationStatus'] =
    uniqueIndependentSources >= 2 && supporting.length >= 2
      ? 'Corroborated'
      : supporting.length >= 1 && hasCorroboratedClass
      ? 'Partially Corroborated'
      : 'Single-Source Warning';

  const allEvidence = [...supporting, ...contradictory];
  const avgReliabilityScore =
    supporting.length > 0
      ? Math.round(
          supporting.reduce((s, ev) => s + (RELIABILITY_NUMERIC[ev.reliability] ?? 50), 0) /
            supporting.length
        )
      : 0;

  const freshnessBreakdown = {
    Fresh: 0,
    Aging: 0,
    Stale: 0,
    Undated: 0,
  };
  for (const ev of allEvidence) {
    const f = assessSourceFreshness(ev.dateStr, nowMs);
    freshnessBreakdown[f.label] += 1;
  }

  const openRedTeamCount = conclusion.redTeamReviews.filter((r) => r.status === 'Open').length;

  const scopedResearch = conclusion.countryId
    ? researchItems.filter((r) => r.countryId === conclusion.countryId || !r.countryId)
    : researchItems;
  const matchedContradictions = detectContradictions(scopedResearch);

  let recommendedConfidence: ConfidenceRating = 'Low';
  if (
    uniqueIndependentSources >= 2 &&
    avgReliabilityScore >= 72 &&
    contradictory.length < supporting.length &&
    freshnessBreakdown.Stale <= Math.floor(allEvidence.length / 2)
  ) {
    recommendedConfidence = 'High';
  } else if (supporting.length >= 1 && avgReliabilityScore >= 52) {
    recommendedConfidence = 'Moderate';
  }

  const statedRank = CONFIDENCE_RANK[conclusion.confidence];
  const recRank = CONFIDENCE_RANK[recommendedConfidence];

  const calibrationNotes: string[] = [];
  if (corroborationStatus === 'Single-Source Warning') {
    calibrationNotes.push(
      `Only ${uniqueIndependentSources} independent source family supports this claim; corroborate independently before escalation.`
    );
  } else {
    calibrationNotes.push(
      `Backed by ${uniqueIndependentSources} independent source families (avg reliability ${avgReliabilityScore}/100).`
    );
  }

  if (contradictory.length > 0) {
    calibrationNotes.push(
      `${contradictory.length} contradictory evidence ${contradictory.length === 1 ? 'item' : 'items'} logged against this conclusion.`
    );
  }

  if (freshnessBreakdown.Stale > 0) {
    calibrationNotes.push(
      `${freshnessBreakdown.Stale} linked source(s) are stale (>180 days old) and need re-verification.`
    );
  }

  if (openRedTeamCount > 0) {
    calibrationNotes.push(
      `${openRedTeamCount} open Red-Team challenge(s) awaiting analytical resolution.`
    );
  }

  if (conclusion.assumptions.length === 0) {
    calibrationNotes.push('No explicit analyst assumptions documented yet.');
  }

  let calibrationStatus: ConclusionRigorReport['calibrationStatus'] = 'Well-Calibrated';
  const highProbWithoutCorroboration =
    conclusion.probabilityPct >= 75 && corroborationStatus === 'Single-Source Warning';
  const unresolvedPushback =
    conclusion.confidence === 'High' &&
    (openRedTeamCount > 0 || (contradictory.length >= supporting.length && supporting.length > 0));

  if (statedRank > recRank || highProbWithoutCorroboration || unresolvedPushback) {
    calibrationStatus = 'Overconfident Warning';
    calibrationNotes.unshift(
      `Stated confidence (${conclusion.confidence} · ${conclusion.probabilityPct}%) exceeds evidence-calibrated baseline (${recommendedConfidence}).`
    );
  } else if (statedRank < recRank && openRedTeamCount === 0 && contradictory.length === 0) {
    calibrationStatus = 'Underconfident';
    calibrationNotes.unshift(
      `Evidence base supports higher confidence (${recommendedConfidence}) than currently stated (${conclusion.confidence}).`
    );
  }

  return {
    supportingCount: supporting.length,
    contradictoryCount: contradictory.length,
    uniqueIndependentSources,
    corroborationStatus,
    avgReliabilityScore,
    freshnessBreakdown,
    openRedTeamCount,
    recommendedConfidence,
    calibrationStatus,
    calibrationNotes,
    matchedContradictions,
  };
}

export function computeBacktestMetrics(
  records: ForecastBacktestRecord[]
): ForecastBacktestSummary {
  const resolved = records.filter(
    (r) => r.outcome === 'Occurred' || r.outcome === 'Did Not Occur'
  );
  const pendingCount = records.length - resolved.length;

  let brierScore: number | null = null;
  let hitRatePct: number | null = null;

  if (resolved.length > 0) {
    let brierSum = 0;
    let hits = 0;
    for (const r of resolved) {
      const p = Math.min(1, Math.max(0, r.predictedPct / 100));
      const y = r.outcome === 'Occurred' ? 1 : 0;
      brierSum += (p - y) * (p - y);
      const predictedYes = r.predictedPct >= 50;
      if ((predictedYes && y === 1) || (!predictedYes && y === 0)) {
        hits += 1;
      }
    }
    brierScore = Math.round((brierSum / resolved.length) * 1000) / 1000;
    hitRatePct = Math.round((hits / resolved.length) * 100);
  }

  const bucketDefs = [
    { label: 'Low (0–35%)', minPct: 0, maxPct: 35 },
    { label: 'Moderate (36–64%)', minPct: 36, maxPct: 64 },
    { label: 'High (65–100%)', minPct: 65, maxPct: 100 },
  ];

  const calibrationBuckets: BacktestCalibrationBucket[] = bucketDefs.map((b) => {
    const inBucket = resolved.filter(
      (r) => r.predictedPct >= b.minPct && r.predictedPct <= b.maxPct
    );
    if (inBucket.length === 0) {
      return {
        ...b,
        count: 0,
        avgPredictedPct: 0,
        actualOutcomePct: 0,
        calibrationErrorPct: 0,
      };
    }
    const avgPredictedPct = Math.round(
      inBucket.reduce((s, r) => s + r.predictedPct, 0) / inBucket.length
    );
    const actualOutcomePct = Math.round(
      (inBucket.filter((r) => r.outcome === 'Occurred').length / inBucket.length) * 100
    );
    return {
      ...b,
      count: inBucket.length,
      avgPredictedPct,
      actualOutcomePct,
      calibrationErrorPct: Math.abs(avgPredictedPct - actualOutcomePct),
    };
  });

  return {
    totalCount: records.length,
    resolvedCount: resolved.length,
    pendingCount,
    brierScore,
    hitRatePct,
    calibrationBuckets,
  };
}

const VALID_CELL_SCORES: AchCellScore[] = ['CC', 'C', 'I', 'II', 'N/A'];
const VALID_INFO_TYPES: AchMatrix['evidenceRows'][number]['infoType'][] = [
  'Statement',
  'Report',
  'Assumption',
  'Absence of Evidence',
];

export function normalizeAchCellScore(raw: unknown): AchCellScore {
  if (typeof raw === 'string') {
    const trimmed = raw.trim().toUpperCase();
    if (trimmed === 'N/A' || trimmed === 'NA') return 'N/A';
    if (VALID_CELL_SCORES.includes(trimmed as AchCellScore)) {
      return trimmed as AchCellScore;
    }
  }
  return 'N/A';
}

export function normalizeAchCredibility(raw: unknown): AchCredibility {
  if (typeof raw === 'string') {
    const upper = raw.trim().toUpperCase();
    if (upper === 'H' || upper === 'M' || upper === 'L') return upper;
  }
  return 'M';
}

export function normalizeAchInfoType(
  raw: unknown
): AchMatrix['evidenceRows'][number]['infoType'] {
  if (typeof raw === 'string') {
    const found = VALID_INFO_TYPES.find((t) => t.toLowerCase() === raw.trim().toLowerCase());
    if (found) return found;
  }
  return 'Report';
}

export function buildAiAchSeedParts(
  matrixId: string,
  fields: Record<string, unknown>,
  dateStr: string
): {
  hypotheses: AchMatrix['hypotheses'];
  evidenceRows: AchMatrix['evidenceRows'];
} {
  const rawHyps = Array.isArray(fields.hypotheses) ? fields.hypotheses : [];
  const hypotheses: AchMatrix['hypotheses'] =
    rawHyps.length >= 2
      ? rawHyps.slice(0, 6).map((item, idx) => {
          const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
          return {
            id: `${matrixId}-h${idx + 1}`,
            code: `H${idx + 1}`,
            label:
              typeof obj.label === 'string' && obj.label.trim()
                ? obj.label.trim()
                : `Competing Hypothesis ${idx + 1}`,
            priorPct: Math.min(99, Math.max(1, Number(obj.priorPct) || Math.round(100 / Math.max(2, rawHyps.length)))),
          };
        })
      : [
          { id: `${matrixId}-h1`, code: 'H1', label: 'Primary institutional / structural driver', priorPct: 50 },
          { id: `${matrixId}-h2`, code: 'H2', label: 'External shock or deliberate actor intervention', priorPct: 50 },
        ];

  const rawRows = Array.isArray(fields.starterRows) ? fields.starterRows : [];
  const evidenceRows: AchMatrix['evidenceRows'] = rawRows
    .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
    .slice(0, 10)
    .map((obj, rIdx) => {
      const cellArray = Array.isArray(obj.cellScores) ? obj.cellScores : [];
      const scores: Record<string, AchCellScore> = {};
      hypotheses.forEach((h, hIdx) => {
        scores[h.id] = normalizeAchCellScore(cellArray[hIdx]);
      });
      return {
        id: `${matrixId}-ev-${rIdx + 1}`,
        statement:
          typeof obj.statement === 'string' && obj.statement.trim()
            ? obj.statement.trim()
            : 'Desk observation',
        infoType: normalizeAchInfoType(obj.infoType),
        credibility: normalizeAchCredibility(obj.credibility),
        sourceRef:
          typeof obj.sourceRef === 'string' && obj.sourceRef.trim()
            ? obj.sourceRef.trim()
            : 'AI Structured Draft',
        dateStr,
        scores,
      };
    });

  return { hypotheses, evidenceRows };
}

export function mergeAiSuggestedAchRows(
  matrix: AchMatrix,
  suggestedRows: Array<{
    statement: string;
    infoType: unknown;
    credibility: unknown;
    sourceRef: string;
    cellScores: Array<{ hypCode: string; score: unknown }>;
  }>,
  dateStr: string
): AchMatrix {
  const existingNormalized = new Set(
    matrix.evidenceRows.map((r) => r.statement.trim().toLowerCase())
  );
  const newRows: AchMatrix['evidenceRows'] = [];

  suggestedRows.forEach((sr, idx) => {
    const cleanStatement = String(sr.statement || '').trim();
    if (!cleanStatement || existingNormalized.has(cleanStatement.toLowerCase())) return;
    existingNormalized.add(cleanStatement.toLowerCase());

    const byCode = new Map<string, AchCellScore>();
    for (const pair of sr.cellScores || []) {
      byCode.set(String(pair.hypCode || '').trim().toUpperCase(), normalizeAchCellScore(pair.score));
    }

    const scores: Record<string, AchCellScore> = {};
    for (const h of matrix.hypotheses) {
      scores[h.id] = byCode.get(h.code.toUpperCase()) ?? 'N/A';
    }

    newRows.push({
      id: `ev-${Date.now()}-${idx}`,
      statement: cleanStatement,
      infoType: normalizeAchInfoType(sr.infoType),
      credibility: normalizeAchCredibility(sr.credibility),
      sourceRef: String(sr.sourceRef || '').trim() || 'AI Diagnostic Assist',
      dateStr,
      scores,
    });
  });

  return {
    ...matrix,
    updatedAt: dateStr,
    evidenceRows: [...matrix.evidenceRows, ...newRows],
  };
}

export function applyAiAchCellUpdates(
  matrix: AchMatrix,
  cellUpdates: Array<{
    rowId: string;
    cellScores: Array<{ hypCode: string; score: unknown }>;
  }>,
  dateStr: string
): AchMatrix {
  const updateMap = new Map<string, Map<string, AchCellScore>>();
  for (const u of cellUpdates || []) {
    const inner = new Map<string, AchCellScore>();
    for (const pair of u.cellScores || []) {
      inner.set(String(pair.hypCode || '').trim().toUpperCase(), normalizeAchCellScore(pair.score));
    }
    updateMap.set(u.rowId, inner);
  }

  return {
    ...matrix,
    updatedAt: dateStr,
    evidenceRows: matrix.evidenceRows.map((row) => {
      const patch = updateMap.get(row.id);
      if (!patch) return row;
      const nextScores = { ...row.scores };
      for (const h of matrix.hypotheses) {
        const val = patch.get(h.code.toUpperCase());
        if (val) nextScores[h.id] = val;
      }
      return { ...row, scores: nextScores };
    }),
  };
}

