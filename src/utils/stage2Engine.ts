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

export interface Icd203LikelihoodBand {
  label:
    | 'Almost Certain'
    | 'Very Likely'
    | 'Likely'
    | 'Roughly Even Chance'
    | 'Unlikely'
    | 'Very Unlikely'
    | 'Remote';
  range: string;
}

export interface AchHypothesisResult {
  hypothesisId: string;
  code: string;
  label: string;
  priorPct: number;
  posteriorPct: number;
  priorToPosteriorDeltaPct: number;
  logLikelihoodShift: number;
  likelihoodRatioVsNeutral: number;
  icd203Band: Icd203LikelihoodBand;
  inconsistencyScore: number;
  weightedInconsistency: number;
  ccCount: number;
  cCount: number;
  iCount: number;
  iiCount: number;
  naCount: number;
  rank: number;
  strongestSupportRowId: string | null;
  strongestRefuteRowId: string | null;
}

export interface AchRowDiagnosticity {
  rowId: string;
  score: number; // Shannon/range diagnosticity metric (bits-scaled 0..4)
  spread: number;
  infoGainBits: number;
  label: 'High' | 'Moderate' | 'Non-Diagnostic';
}

export interface AchSensitivityFinding {
  rowId: string;
  statement: string;
  swingPct: number;
  wouldFlipLead: boolean;
  newLeadCode?: string;
}

export interface AchEvaluationResult {
  hypotheses: AchHypothesisResult[];
  leadingHypothesisId: string | null;
  leastInconsistentHypothesisId: string | null;
  divergenceWarning: string | null;
  bayesFactorVsRunnerUp: number | null;
  bayesFactorInterpretation: string;
  analyticConfidence: ConfidenceRating;
  analyticConfidenceRationale: string;
  rowDiagnosticity: Record<string, AchRowDiagnosticity>;
  topDiagnosticRowIds: string[];
  sensitivityFinding: AchSensitivityFinding | null;
  explanationSummary: string[];
  totalEvidenceRows: number;
  diagnosticRowCount: number;
  highCredibilityRowCount: number;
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

// Heuer inconsistency penalty weights by evidence credibility (H/M/L)
export const CREDIBILITY_WEIGHT: Record<AchCredibility, number> = {
  H: 1.5,
  M: 1.0,
  L: 0.5,
};

// Jeffrey-tempered Bayesian update exponents by evidence credibility (admiralty-aligned)
// High reliability (A-B) applies full evidential update; Low (E-F / assumption) is dampened.
export const LIKELIHOOD_EXPONENT: Record<AchCredibility, number> = {
  H: 1.0,
  M: 0.65,
  L: 0.35,
};

// Calibrated conditional probabilities P(E|H) relative to neutral P(E)=0.50
// Disconfirming evidence (I / II) carries asymmetric refutation weight per Heuer's ACH tradecraft.
export const CELL_CONDITIONAL_PROB: Record<AchCellScore, number> = {
  CC: 0.80, // LR = 1.60 vs neutral
  C: 0.65,  // LR = 1.30 vs neutral
  'N/A': 0.50, // LR = 1.00 (no update)
  I: 0.25,  // LR = 0.50 vs neutral
  II: 0.08, // LR = 0.16 vs neutral (strong refutation)
};

export const BASE_LIKELIHOOD: Record<AchCellScore, number> = {
  CC: CELL_CONDITIONAL_PROB.CC / 0.5,
  C: CELL_CONDITIONAL_PROB.C / 0.5,
  'N/A': 1.0,
  I: CELL_CONDITIONAL_PROB.I / 0.5,
  II: CELL_CONDITIONAL_PROB.II / 0.5,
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

export function getIcd203LikelihoodBand(posteriorPct: number): Icd203LikelihoodBand {
  if (posteriorPct >= 95) return { label: 'Almost Certain', range: '95–99%' };
  if (posteriorPct >= 80) return { label: 'Very Likely', range: '80–94%' };
  if (posteriorPct >= 55) return { label: 'Likely', range: '55–79%' };
  if (posteriorPct >= 45) return { label: 'Roughly Even Chance', range: '45–54%' };
  if (posteriorPct >= 20) return { label: 'Unlikely', range: '20–44%' };
  if (posteriorPct >= 5) return { label: 'Very Unlikely', range: '5–19%' };
  return { label: 'Remote', range: '1–4%' };
}

export function interpretBayesFactor(bf: number | null): string {
  if (bf === null || !Number.isFinite(bf)) return 'Insufficient comparison data';
  if (bf >= 100) return 'Decisive evidence (Jeffreys scale)';
  if (bf >= 30) return 'Very strong evidence (Jeffreys scale)';
  if (bf >= 10) return 'Strong evidence (Jeffreys scale)';
  if (bf >= 3) return 'Moderate / substantial evidence';
  if (bf >= 1.5) return 'Weak / anecdotal edge';
  return 'Inconclusive / essentially tied';
}

export function cycleAchScore(current: AchCellScore | undefined): AchCellScore {
  const order: AchCellScore[] = ['CC', 'C', 'I', 'II', 'N/A'];
  if (!current) return 'C';
  const idx = order.indexOf(current);
  return order[(idx + 1) % order.length];
}

function solveLogSpacePosteriors(
  normalizedPriorsPct: number[],
  logLikelihoodSums: number[]
): number[] {
  const logPosts = normalizedPriorsPct.map(
    (pPct, idx) => Math.log(Math.max(1e-6, pPct / 100)) + logLikelihoodSums[idx]
  );
  const maxLog = Math.max(...logPosts);
  const exps = logPosts.map((lp) => Math.exp(lp - maxLog));
  const sumExp = exps.reduce((a, b) => a + b, 0) || 1;
  return exps.map((e) => (e / sumExp) * 100);
}

export function computeAchEvaluation(matrix: AchMatrix): AchEvaluationResult {
  const hyps = matrix.hypotheses;
  if (hyps.length === 0) {
    return {
      hypotheses: [],
      leadingHypothesisId: null,
      leastInconsistentHypothesisId: null,
      divergenceWarning: null,
      bayesFactorVsRunnerUp: null,
      bayesFactorInterpretation: 'No hypotheses defined',
      analyticConfidence: 'Low',
      analyticConfidenceRationale: 'Add at least two competing hypotheses to run ACH.',
      rowDiagnosticity: {},
      topDiagnosticRowIds: [],
      sensitivityFinding: null,
      explanationSummary: ['Add competing hypotheses and evidence rows to generate an evaluation.'],
      totalEvidenceRows: matrix.evidenceRows.length,
      diagnosticRowCount: 0,
      highCredibilityRowCount: 0,
    };
  }

  const rawPriorSum = hyps.reduce((sum, h) => sum + Math.max(0.1, h.priorPct), 0);
  const normalizedPriors = hyps.map((h) => (Math.max(0.1, h.priorPct) / rawPriorSum) * 100);

  // Per-row diagnosticity: range spread + credibility-weighted information variance (in bits)
  const rowDiagnosticity: Record<string, AchRowDiagnosticity> = {};
  let diagnosticRowCount = 0;
  let highCredibilityRowCount = 0;

  for (const row of matrix.evidenceRows) {
    const cred = row.credibility ?? 'M';
    if (cred === 'H') highCredibilityRowCount += 1;

    const vals = hyps.map((h) => DIAGNOSTIC_VALUE[row.scores[h.id] ?? 'N/A']);
    const spread = Math.max(...vals) - Math.min(...vals);

    const logLRs = hyps.map((h) => {
      const score = row.scores[h.id] ?? 'N/A';
      return LIKELIHOOD_EXPONENT[cred] * Math.log2(BASE_LIKELIHOOD[score]);
    });
    const meanLLR = logLRs.reduce((a, b) => a + b, 0) / logLRs.length;
    const stdLLR = Math.sqrt(
      logLRs.reduce((s, v) => s + (v - meanLLR) * (v - meanLLR), 0) / logLRs.length
    );
    const infoGainBits = Math.round(stdLLR * 100) / 100;

    const label: AchRowDiagnosticity['label'] =
      spread >= 2 ? 'High' : spread === 1 ? 'Moderate' : 'Non-Diagnostic';
    if (label !== 'Non-Diagnostic') diagnosticRowCount += 1;

    rowDiagnosticity[row.id] = {
      rowId: row.id,
      score: Math.round((spread + stdLLR) * 100) / 100,
      spread,
      infoGainBits,
      label,
    };
  }

  // Exact log-space Bayesian posterior calculation (immune to IEEE-754 underflow)
  const rowLogContributions: number[][] = hyps.map(() => []);
  const logLikelihoodSums: number[] = [];

  const prelim = hyps.map((h, hIdx) => {
    let inconsistencyScore = 0;
    let weightedInconsistency = 0;
    let ccCount = 0;
    let cCount = 0;
    let iCount = 0;
    let iiCount = 0;
    let naCount = 0;
    let logLikelihoodShift = 0;

    let strongestSupportRowId: string | null = null;
    let strongestSupportVal = 0;
    let strongestRefuteRowId: string | null = null;
    let strongestRefuteVal = 0;

    for (const row of matrix.evidenceRows) {
      const score = row.scores[h.id] ?? 'N/A';
      const cred = row.credibility ?? 'M';
      if (score === 'CC') ccCount += 1;
      else if (score === 'C') cCount += 1;
      else if (score === 'N/A') naCount += 1;
      else if (score === 'I') {
        iCount += 1;
        inconsistencyScore += 1;
        weightedInconsistency += CREDIBILITY_WEIGHT[cred];
      } else if (score === 'II') {
        iiCount += 1;
        inconsistencyScore += 2;
        weightedInconsistency += 2 * CREDIBILITY_WEIGHT[cred];
      }

      const logContrib = LIKELIHOOD_EXPONENT[cred] * Math.log(BASE_LIKELIHOOD[score]);
      logLikelihoodShift += logContrib;
      rowLogContributions[hIdx].push(logContrib);

      if (logContrib > strongestSupportVal) {
        strongestSupportVal = logContrib;
        strongestSupportRowId = row.id;
      }
      if (logContrib < strongestRefuteVal) {
        strongestRefuteVal = logContrib;
        strongestRefuteRowId = row.id;
      }
    }

    logLikelihoodSums.push(logLikelihoodShift);

    return {
      hypothesisId: h.id,
      code: h.code,
      label: h.label,
      priorPct: Math.round(normalizedPriors[hIdx] * 10) / 10,
      logLikelihoodShift: Math.round(logLikelihoodShift * 100) / 100,
      likelihoodRatioVsNeutral: Math.round(Math.exp(Math.min(10, Math.max(-10, logLikelihoodShift))) * 100) / 100,
      inconsistencyScore,
      weightedInconsistency: Math.round(weightedInconsistency * 10) / 10,
      ccCount,
      cCount,
      iCount,
      iiCount,
      naCount,
      strongestSupportRowId,
      strongestRefuteRowId,
    };
  });

  const posteriors = solveLogSpacePosteriors(normalizedPriors, logLikelihoodSums);

  const combined = prelim.map((item, idx) => {
    const posteriorPct = Math.round(posteriors[idx] * 10) / 10;
    return {
      ...item,
      posteriorPct,
      priorToPosteriorDeltaPct: Math.round((posteriorPct - item.priorPct) * 10) / 10,
      icd203Band: getIcd203LikelihoodBand(posteriorPct),
      rank: 1,
    };
  });

  const rankedOrder = [...combined].sort((a, b) => {
    if (b.posteriorPct !== a.posteriorPct) return b.posteriorPct - a.posteriorPct;
    return a.weightedInconsistency - b.weightedInconsistency;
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
    if (a.weightedInconsistency !== b.weightedInconsistency) {
      return a.weightedInconsistency - b.weightedInconsistency;
    }
    return b.posteriorPct - a.posteriorPct;
  })[0];

  const leader = rankedOrder[0];
  const runnerUp = rankedOrder[1] ?? null;

  // Bayes Factor of leader vs runner-up (independent of priors!)
  let bayesFactorVsRunnerUp: number | null = null;
  if (leader && runnerUp) {
    const diffLogLik = leader.logLikelihoodShift - runnerUp.logLikelihoodShift;
    bayesFactorVsRunnerUp = Math.round(Math.exp(Math.min(12, Math.max(-12, diffLogLik))) * 10) / 10;
  }

  // Prior Bias / Heuer Divergence Check
  const divergenceWarning =
    leader && leastInconsistent && leader.hypothesisId !== leastInconsistent.hypothesisId
      ? `Prior-bias warning: ${leader.code} leads on Bayesian posterior (${leader.posteriorPct}%) driven by your prior weight (${leader.priorPct}%), while ${leastInconsistent.code} has fewer inconsistencies (${leastInconsistent.inconsistencyScore} vs ${leader.inconsistencyScore}). Re-examine priors before briefing.`
      : null;

  // Leave-one-out Sensitivity Check: which single row most alters the winning hypothesis?
  let sensitivityFinding: AchSensitivityFinding | null = null;
  if (leader && matrix.evidenceRows.length > 0) {
    const leaderIdx = hyps.findIndex((h) => h.id === leader.hypothesisId);
    let maxSwing = 0;
    for (let rIdx = 0; rIdx < matrix.evidenceRows.length; rIdx++) {
      const reducedLogs = logLikelihoodSums.map(
        (sum, hIdx) => sum - rowLogContributions[hIdx][rIdx]
      );
      const reducedPosts = solveLogSpacePosteriors(normalizedPriors, reducedLogs);
      const swing = Math.abs(posteriors[leaderIdx] - reducedPosts[leaderIdx]);
      if (swing > maxSwing) {
        maxSwing = swing;
        let altBestIdx = 0;
        reducedPosts.forEach((p, idx) => {
          if (p > reducedPosts[altBestIdx]) altBestIdx = idx;
        });
        const wouldFlip = altBestIdx !== leaderIdx;
        sensitivityFinding = {
          rowId: matrix.evidenceRows[rIdx].id,
          statement: matrix.evidenceRows[rIdx].statement,
          swingPct: Math.round(swing * 10) / 10,
          wouldFlipLead: wouldFlip,
          newLeadCode: wouldFlip ? hyps[altBestIdx].code : undefined,
        };
      }
    }
  }

  // ICD 203 Analytic Confidence assessment
  let analyticConfidence: ConfidenceRating = 'Low';
  let analyticConfidenceRationale = '';
  const hasLowCredWarning = highCredibilityRowCount === 0 && matrix.evidenceRows.length > 0;
  if (
    diagnosticRowCount >= 4 &&
    highCredibilityRowCount >= 2 &&
    !divergenceWarning &&
    (bayesFactorVsRunnerUp ?? 0) >= 3
  ) {
    analyticConfidence = 'High';
    analyticConfidenceRationale = `${diagnosticRowCount} diagnostic rows (${highCredibilityRowCount} high-credibility), aligned Bayesian & Heuer leaders, and ${bayesFactorVsRunnerUp}× Bayes Factor over runner-up.`;
  } else if (diagnosticRowCount >= 2 && !hasLowCredWarning) {
    analyticConfidence = 'Moderate';
    analyticConfidenceRationale = `${diagnosticRowCount} diagnostic rows support differentiation, though additional high-credibility corroboration or lower sensitivity would increase confidence.`;
  } else {
    analyticConfidence = 'Low';
    analyticConfidenceRationale = `Only ${diagnosticRowCount} diagnostic row(s) or insufficient high-credibility sources (${highCredibilityRowCount}). Treat rankings as provisional until corroborated.`;
  }

  const topDiagnosticRowIds = Object.values(rowDiagnosticity)
    .filter((r) => r.label !== 'Non-Diagnostic')
    .sort((a, b) => b.infoGainBits - a.infoGainBits || b.spread - a.spread)
    .slice(0, 3)
    .map((r) => r.rowId);

  // Plain-English Executive Explanation
  const explanationSummary: string[] = [];
  if (leader) {
    explanationSummary.push(
      `${leader.code} ("${leader.label}") ranks #1 at ${leader.posteriorPct}% — ICD 203 band: ${leader.icd203Band.label} (${leader.icd203Band.range}), shifting ${leader.priorToPosteriorDeltaPct >= 0 ? '+' : ''}${leader.priorToPosteriorDeltaPct} pp from its normalized prior of ${leader.priorPct}%.`
    );
    if (runnerUp && bayesFactorVsRunnerUp !== null) {
      explanationSummary.push(
        `Evidence alone favors ${leader.code} over runner-up ${runnerUp.code} (${runnerUp.posteriorPct}%) by a Bayes Factor of ${bayesFactorVsRunnerUp}× (${interpretBayesFactor(bayesFactorVsRunnerUp).toLowerCase()}).`
      );
    }
    explanationSummary.push(
      `Disconfirmation test (Heuer ACH): ${leader.code} records ${leader.inconsistencyScore} inconsistency point(s) (weighted ${leader.weightedInconsistency}) across ${matrix.evidenceRows.length} total row(s), ${diagnosticRowCount} of which are diagnostic.`
    );
    if (sensitivityFinding && sensitivityFinding.swingPct >= 2) {
      explanationSummary.push(
        `Keystone sensitivity: Removing "${sensitivityFinding.statement.slice(0, 80)}${sensitivityFinding.statement.length > 80 ? '…' : ''}" swings ${leader.code} by ±${sensitivityFinding.swingPct} pp${sensitivityFinding.wouldFlipLead ? ` and flips the lead to ${sensitivityFinding.newLeadCode}` : ''}.`
      );
    }
  }

  return {
    hypotheses,
    leadingHypothesisId: leader?.hypothesisId ?? null,
    leastInconsistentHypothesisId: leastInconsistent?.hypothesisId ?? null,
    divergenceWarning,
    bayesFactorVsRunnerUp,
    bayesFactorInterpretation: interpretBayesFactor(bayesFactorVsRunnerUp),
    analyticConfidence,
    analyticConfidenceRationale,
    rowDiagnosticity,
    topDiagnosticRowIds,
    sensitivityFinding,
    explanationSummary,
    totalEvidenceRows: matrix.evidenceRows.length,
    diagnosticRowCount,
    highCredibilityRowCount,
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

