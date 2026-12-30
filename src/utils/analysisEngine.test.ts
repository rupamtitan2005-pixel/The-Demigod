import test from 'node:test';
import assert from 'node:assert/strict';
import { INITIAL_WORKSPACE_STATE } from '../data/seedData';
import {
  analyzeCausalChain,
  auditInformationRequirements,
  compileInvestigationBrief,
  computeAssumptionConfidenceAssessment,
  computeMissingProvenance,
  detectInvestigationContradictionsAndGaps,
  harvestWorkspaceEvidence,
  summarizeEvidencePool,
  validateConclusionTraceability,
} from './analysisEngine';
import type { IntelligenceInvestigation } from '../types/intel';

test('computeMissingProvenance flags missing or unrecorded fields without fabrication', () => {
  const missing = computeMissingProvenance({
    source: 'Unrecorded',
    dateStr: '',
    author: 'Unknown',
    reliability: 'F',
  });
  assert.deepEqual(missing, ['source', 'date', 'author', 'reliability']);

  const complete = computeMissingProvenance({
    source: 'Port Authority Bulletin',
    dateStr: '2026-12-24',
    author: 'Port Telemetry Unit',
    reliability: 'A',
  });
  assert.deepEqual(complete, []);
});

test('harvestWorkspaceEvidence aggregates multi-module public records preserving explicit missing provenance', () => {
  const pool = harvestWorkspaceEvidence(INITIAL_WORKSPACE_STATE, {
    countryId: 'ctry-netherlands',
    caseId: 'case-1',
  });
  assert.ok(pool.length >= 4);
  const origins = new Set(pool.map((e) => e.originModule));
  assert.ok(origins.has('Research Archive'));
  assert.ok(origins.has('HUMINT'));
  assert.ok(origins.has('GEOINT Pin'));

  const summary = summarizeEvidencePool(pool, Date.parse('2026-12-28T00:00:00Z'));
  assert.equal(summary.totalCount, pool.length);
  assert.ok(summary.uniqueSourceFamilies >= 2);
});

test('auditInformationRequirements computes coverage and identifies unanswered PIRs', () => {
  const pool = harvestWorkspaceEvidence(INITIAL_WORKSPACE_STATE, {
    countryId: 'ctry-netherlands',
    caseId: 'case-1',
  });
  const firstId = pool[0].id;
  const audit = auditInformationRequirements(
    [
      {
        id: 'ir-1',
        question: 'Are customs gates staffed below baseline?',
        priority: 'PIR',
        domain: 'Logistics',
        status: 'Satisfied',
        rationale: 'Tests H1',
        linkedEvidenceIds: [firstId],
      },
      {
        id: 'ir-2',
        question: 'Did Rhine barge water levels fall?',
        priority: 'PIR',
        domain: 'Infrastructure',
        status: 'Gap',
        rationale: 'Rules out barge bottleneck',
        linkedEvidenceIds: [],
      },
    ],
    pool
  );
  assert.equal(audit.totalCount, 2);
  assert.equal(audit.satisfiedCount, 1);
  assert.equal(audit.gapCount, 1);
  assert.equal(audit.coveragePct, 50);
  assert.deepEqual(audit.unansweredPirIds, ['ir-2']);
});

test('analyzeCausalChain detects primary causal path, ungrounded links, and feedback cycles', () => {
  const report = analyzeCausalChain(
    [
      { id: 'n1', label: 'Fog Closure', role: 'Driver', domain: 'Weather', evidenceIds: ['ev-1'], confidence: 'High' },
      { id: 'n2', label: 'Berth Backlog', role: 'Mechanism', domain: 'Maritime', evidenceIds: ['ev-1'], confidence: 'High' },
      { id: 'n3', label: 'Cold-Chain Dwell >24h', role: 'Outcome', domain: 'Trade', evidenceIds: ['ev-2'], confidence: 'Moderate' },
    ],
    [
      {
        id: 'e1',
        fromNodeId: 'n1',
        toNodeId: 'n2',
        polarity: '+',
        strength: 'Direct',
        mechanism: 'Delayed pilot boarding queues feeders',
        evidenceIds: ['ev-1'],
        isAssumed: false,
      },
      {
        id: 'e2',
        fromNodeId: 'n2',
        toNodeId: 'n3',
        polarity: '+',
        strength: 'Direct',
        mechanism: 'Compressed terminal reefer plug slots',
        evidenceIds: [],
        isAssumed: true,
      },
    ]
  );

  assert.equal(report.hasCycle, false);
  assert.deepEqual(report.ungroundedEdgeIds, ['e2']);
  assert.deepEqual(report.assumedEdgeIds, ['e2']);
  assert.deepEqual(report.longestChainLabels, ['Fog Closure', 'Berth Backlog', 'Cold-Chain Dwell >24h']);

  const cyclic = analyzeCausalChain(
    [
      { id: 'a', label: 'Backlog', role: 'Mechanism', domain: 'Maritime', evidenceIds: [], confidence: 'Moderate' },
      { id: 'b', label: 'Yard Saturation', role: 'Condition', domain: 'Maritime', evidenceIds: [], confidence: 'Moderate' },
    ],
    [
      { id: 'c1', fromNodeId: 'a', toNodeId: 'b', polarity: '+', strength: 'Direct', mechanism: 'Fills slots', evidenceIds: [], isAssumed: false },
      { id: 'c2', fromNodeId: 'b', toNodeId: 'a', polarity: '+', strength: 'Direct', mechanism: 'Slows crane discharge', evidenceIds: [], isAssumed: false },
    ]
  );
  assert.equal(cyclic.hasCycle, true);
});

test('computeAssumptionConfidenceAssessment penalizes falsified keystone assumptions and detects overconfidence', () => {
  const baseInv: IntelligenceInvestigation = {
    ...(INITIAL_WORKSPACE_STATE.investigations![0]),
    judgmentConfidence: 'High',
    judgmentProbabilityPct: 88,
    assumptions: [
      {
        id: 'a1',
        statement: 'Customs shift shortage persists',
        criticality: 'Keystone',
        plausibility: 'Low',
        impactIfFalse: 'Invalidates Conclusion',
        status: 'Falsified',
        linkedEvidenceIds: [],
      },
    ],
  };
  const breakdown = computeAssumptionConfidenceAssessment(baseInv, Date.parse('2026-12-28T00:00:00Z'));
  assert.equal(breakdown.calibrationStatus, 'Overconfident Warning');
  assert.ok(breakdown.assumptionFragilityPenalty > 20);
  assert.ok(breakdown.formulaSteps.length >= 4);
});

test('validateConclusionTraceability blocks release if supporting/contradictory links or AI review are missing', () => {
  const base = INITIAL_WORKSPACE_STATE.investigations![0];
  const invalidDraft: IntelligenceInvestigation = {
    ...base,
    contradictoryEvidenceIds: [],
    aiDraftMeta: {
      isAiDraft: true,
      reviewStatus: 'Pending Human Review',
      aiModel: 'gemini-helium',
      generatedAt: '2026-12-28 10:00 IST',
    },
  };
  const audit = validateConclusionTraceability(invalidDraft);
  assert.equal(audit.readyForExecutiveRelease, false);
  assert.equal(audit.aiDraftPendingReview, true);
  assert.ok(audit.blockers.length >= 2);

  const validApproved: IntelligenceInvestigation = {
    ...base,
    aiDraftMeta: undefined,
    humanApprovedBy: 'The Demigod',
    humanApprovedAt: '2026-12-28 10:15 IST',
  };
  const validAudit = validateConclusionTraceability(validApproved);
  assert.equal(validAudit.readyForExecutiveRelease, true);
});

test('detectInvestigationContradictionsAndGaps and compileInvestigationBrief produce full traceable output', () => {
  const inv = INITIAL_WORKSPACE_STATE.investigations![0];
  const detected = detectInvestigationContradictionsAndGaps(
    inv,
    INITIAL_WORKSPACE_STATE.researchItems.filter((r) => r.countryId === 'ctry-netherlands'),
    INITIAL_WORKSPACE_STATE.humintSources
  );
  assert.ok(detected.gaps.length >= 1);

  const brief = compileInvestigationBrief(inv, {
    country: INITIAL_WORKSPACE_STATE.countries.find((c) => c.id === inv.countryId),
    achMatrices: INITIAL_WORKSPACE_STATE.achMatrices ?? [],
    conclusions: INITIAL_WORKSPACE_STATE.conclusions ?? [],
    riskDependencies: INITIAL_WORKSPACE_STATE.riskDependencies,
    scenarios: INITIAL_WORKSPACE_STATE.scenarios,
    swotByCountry: INITIAL_WORKSPACE_STATE.swotByCountry,
    pestleByCountry: INITIAL_WORKSPACE_STATE.pestleByCountry,
    researchItems: INITIAL_WORKSPACE_STATE.researchItems,
    humintSources: INITIAL_WORKSPACE_STATE.humintSources,
  });
  assert.ok(brief.sections.length >= 7);
  assert.ok(brief.bibliography.length >= 2);
});
