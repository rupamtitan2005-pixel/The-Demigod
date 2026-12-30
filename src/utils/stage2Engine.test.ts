import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_WORKSPACE_STATE } from '../data/seedData';
import { computeAchEvaluation, computeBacktestMetrics, evaluateConclusionRigor } from './stage2Engine';

test('computeAchEvaluation calculates log-space Bayesian posteriors and diagnosticity', () => {
  const matrix = INITIAL_WORKSPACE_STATE.achMatrices![0];
  const result = computeAchEvaluation(matrix);
  assert.equal(result.hypotheses.length, matrix.hypotheses.length);
  const sumPosterior = result.hypotheses.reduce((acc, h) => acc + h.posteriorPct, 0);
  assert.ok(Math.abs(sumPosterior - 100) <= 1.0);
  assert.ok(result.diagnosticRowCount >= 1);
  assert.ok(result.leadingHypothesisId !== null);
});

test('evaluateConclusionRigor detects open red-team challenges and corroboration diversity', () => {
  const conc = INITIAL_WORKSPACE_STATE.conclusions![0];
  const rigor = evaluateConclusionRigor(
    conc,
    INITIAL_WORKSPACE_STATE.researchItems,
    Date.parse('2026-12-28T00:00:00Z')
  );
  assert.equal(rigor.corroborationStatus, 'Corroborated');
  assert.equal(rigor.openRedTeamCount, 1);
  assert.ok(rigor.calibrationNotes.length >= 2);
});

test('computeBacktestMetrics computes Brier score and hit rate for resolved forecasts', () => {
  const metrics = computeBacktestMetrics(INITIAL_WORKSPACE_STATE.forecastBacktests ?? []);
  assert.equal(metrics.resolvedCount, 3);
  assert.equal(metrics.pendingCount, 1);
  assert.ok(metrics.brierScore !== null && metrics.brierScore < 0.2);
  assert.equal(metrics.hitRatePct, 100);
});
