import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileDown,
  Info,
  Loader2,
  Plus,
  Scale,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  AchCellScore,
  AchCredibility,
  AchEvidenceRow,
  AchEvidenceType,
  AchMatrix,
  CountryProfile,
  HumintSource,
  ResearchItem,
} from '../types/intel';
import {
  applyAiAchCellUpdates,
  buildAiAchSeedParts,
  CELL_CONDITIONAL_PROB,
  computeAchEvaluation,
  CREDIBILITY_WEIGHT,
  cycleAchScore,
  LIKELIHOOD_EXPONENT,
  mergeAiSuggestedAchRows,
} from '../utils/stage2Engine';
import { nowIstDate, nowIstLabel } from '../utils/time';
import { buildCountryContext, createAiDraftMeta, runAchAssistAi } from '../utils/ai';
import { downloadReportPdf, type PdfReportSection } from '../utils/pdf';
import { AiAutofillBar } from './AiAutofillBar';
import { AiDraftNotice } from './AiDraftNotice';

interface AchMatrixPanelProps {
  matrices: AchMatrix[];
  countries: CountryProfile[];
  researchItems: ResearchItem[];
  humintSources: HumintSource[];
  onSaveMatrix: (matrix: AchMatrix) => void;
  onDeleteMatrix: (id: string) => void;
  onNotify: (msg: string) => void;
}

const SCORE_STYLES: Record<AchCellScore, string> = {
  CC: 'bg-emerald-50 text-emerald-900 border-emerald-300 font-semibold',
  C: 'bg-teal-50 text-teal-900 border-teal-200',
  'N/A': 'bg-slate-50 text-slate-500 border-slate-200',
  I: 'bg-amber-50 text-amber-900 border-amber-300 font-semibold',
  II: 'bg-rose-50 text-rose-900 border-rose-300 font-bold',
};

const SCORE_MEANING: Record<AchCellScore, string> = {
  CC: 'Very Consistent',
  C: 'Consistent',
  I: 'Inconsistent',
  II: 'Very Inconsistent',
  'N/A': 'Not Applicable',
};

const INFO_TYPES: AchEvidenceType[] = [
  'Statement',
  'Report',
  'Assumption',
  'Absence of Evidence',
];

export function AchMatrixPanel({
  matrices,
  countries,
  researchItems,
  humintSources,
  onSaveMatrix,
  onDeleteMatrix,
  onNotify,
}: AchMatrixPanelProps) {
  const [selectedId, setSelectedId] = useState<string>(matrices[0]?.id ?? '');
  const activeMatrix = matrices.find((m) => m.id === selectedId) ?? matrices[0] ?? null;

  // New matrix form
  const [showNewMatrix, setShowNewMatrix] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newQuestion, setNewQuestion] = useState('');
  const [newCountryId, setNewCountryId] = useState(countries[0]?.id ?? '');
  const [aiMatrixDraft, setAiMatrixDraft] = useState<Record<string, unknown> | null>(null);

  // AI assist loading / error
  const [aiLoadingMode, setAiLoadingMode] = useState<'suggest_rows' | 'evaluate_cells' | null>(null);
  const [aiAssistError, setAiAssistError] = useState<string | null>(null);

  // New hypothesis form
  const [hypLabel, setHypLabel] = useState('');
  const [hypPrior, setHypPrior] = useState('25');

  // New evidence row form
  const [evStatement, setEvStatement] = useState('');
  const [evType, setEvType] = useState<AchEvidenceType>('Report');
  const [evCred, setEvCred] = useState<AchCredibility>('M');
  const [evSource, setEvSource] = useState('');

  // Workspace import selector & methodology drawer
  const [importKey, setImportKey] = useState('');
  const [showMathAudit, setShowMathAudit] = useState(false);

  const evaluation = useMemo(
    () => (activeMatrix ? computeAchEvaluation(activeMatrix) : null),
    [activeMatrix]
  );

  const todayStr = () => nowIstDate();

  const buildWorkspaceSnippet = (countryId?: string) => {
    const c = countries.find((x) => x.id === countryId);
    const parts: string[] = [];
    if (c) parts.push(buildCountryContext(c).slice(0, 2000));
    if (researchItems.length > 0) {
      parts.push(
        `Research Items:\n${researchItems
          .slice(0, 6)
          .map((r) => `- ${r.title}: ${r.facts.slice(0, 160)}`)
          .join('\n')}`
      );
    }
    if (humintSources.length > 0) {
      parts.push(
        `HUMINT Sources:\n${humintSources
          .slice(0, 5)
          .map((s) => `- ${s.codename} (${s.reliability}${s.credibility}): ${s.debriefSummary.slice(0, 140)}`)
          .join('\n')}`
      );
    }
    return parts.join('\n\n').slice(0, 5500);
  };

  const handleRunAchAi = async (mode: 'suggest_rows' | 'evaluate_cells') => {
    if (!activeMatrix) return;
    setAiLoadingMode(mode);
    setAiAssistError(null);
    try {
      const res = await runAchAssistAi({
        mode,
        question: activeMatrix.question,
        hypotheses: activeMatrix.hypotheses.map((h) => ({
          id: h.id,
          code: h.code,
          label: h.label,
        })),
        existingRows: activeMatrix.evidenceRows.map((r) => ({
          id: r.id,
          statement: r.statement,
          infoType: r.infoType,
          credibility: r.credibility,
        })),
        workspaceContext: buildWorkspaceSnippet(activeMatrix.countryId),
      });

      if (mode === 'suggest_rows' && Array.isArray(res.suggestedRows)) {
        const updated = {
          ...mergeAiSuggestedAchRows(activeMatrix, res.suggestedRows, todayStr()),
          aiDraftMeta: createAiDraftMeta('ach-assist-suggest-rows'),
        };
        const addedCount = updated.evidenceRows.length - activeMatrix.evidenceRows.length;
        onSaveMatrix(updated);
        onNotify(
          addedCount > 0
            ? `Added ${addedCount} AI diagnostic evidence rows to "${activeMatrix.title}" (Pending Human Review).`
            : 'No new distinct rows added.'
        );
      } else if (mode === 'evaluate_cells' && Array.isArray(res.cellUpdates)) {
        const updated = {
          ...applyAiAchCellUpdates(activeMatrix, res.cellUpdates, todayStr()),
          aiDraftMeta: createAiDraftMeta('ach-assist-evaluate-cells'),
        };
        onSaveMatrix(updated);
        onNotify(
          res.rationale
            ? `AI evaluated ACH cells (Pending Human Review): ${res.rationale.slice(0, 120)}`
            : `Updated ACH cell consistency scores for "${activeMatrix.title}" (Pending Human Review).`
        );
      }
    } catch (err) {
      setAiAssistError(err instanceof Error ? err.message : 'ACH AI assistant request failed.');
    } finally {
      setAiLoadingMode(null);
    }
  };

  const handleCreateMatrix = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newQuestion.trim()) return;
    const id = `ach-${Date.now()}`;
    const seeded = aiMatrixDraft
      ? buildAiAchSeedParts(id, aiMatrixDraft, todayStr())
      : {
          hypotheses: [
            { id: `${id}-h1`, code: 'H1', label: 'Primary institutional / structural driver', priorPct: 50 },
            { id: `${id}-h2`, code: 'H2', label: 'External shock or deliberate actor intervention', priorPct: 50 },
          ],
          evidenceRows: [],
        };
    const created: AchMatrix = {
      id,
      title: newTitle.trim(),
      question: newQuestion.trim(),
      countryId: newCountryId || undefined,
      updatedAt: todayStr(),
      hypotheses: seeded.hypotheses,
      evidenceRows: seeded.evidenceRows,
      aiDraftMeta: aiMatrixDraft ? createAiDraftMeta('ach-autofill') : undefined,
    };
    onSaveMatrix(created);
    setSelectedId(id);
    setNewTitle('');
    setNewQuestion('');
    setAiMatrixDraft(null);
    setShowNewMatrix(false);
    onNotify(`Created ACH matrix "${created.title}".`);
  };

  const handleCycleCell = (rowId: string, hypId: string) => {
    if (!activeMatrix) return;
    const updatedRows = activeMatrix.evidenceRows.map((row) =>
      row.id === rowId
        ? {
            ...row,
            scores: {
              ...row.scores,
              [hypId]: cycleAchScore(row.scores[hypId]),
            },
          }
        : row
    );
    onSaveMatrix({
      ...activeMatrix,
      updatedAt: todayStr(),
      evidenceRows: updatedRows,
    });
  };

  const handleSetCell = (rowId: string, hypId: string, val: AchCellScore) => {
    if (!activeMatrix) return;
    const updatedRows = activeMatrix.evidenceRows.map((row) =>
      row.id === rowId
        ? {
            ...row,
            scores: {
              ...row.scores,
              [hypId]: val,
            },
          }
        : row
    );
    onSaveMatrix({
      ...activeMatrix,
      updatedAt: todayStr(),
      evidenceRows: updatedRows,
    });
  };

  const handleRowMetaChange = (
    rowId: string,
    patch: Partial<Pick<AchEvidenceRow, 'infoType' | 'credibility'>>
  ) => {
    if (!activeMatrix) return;
    onSaveMatrix({
      ...activeMatrix,
      updatedAt: todayStr(),
      evidenceRows: activeMatrix.evidenceRows.map((r) =>
        r.id === rowId ? { ...r, ...patch } : r
      ),
    });
  };

  const handleUpdatePrior = (hypId: string, priorPct: number) => {
    if (!activeMatrix) return;
    onSaveMatrix({
      ...activeMatrix,
      updatedAt: todayStr(),
      hypotheses: activeMatrix.hypotheses.map((h) =>
        h.id === hypId ? { ...h, priorPct: Math.max(1, Math.min(99, priorPct || 1)) } : h
      ),
    });
  };

  const handleAddHypothesis = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeMatrix || !hypLabel.trim()) return;
    const nextIdx = activeMatrix.hypotheses.length + 1;
    const newHypId = `h-${Date.now()}`;
    const updatedRows = activeMatrix.evidenceRows.map((r) => ({
      ...r,
      scores: { ...r.scores, [newHypId]: 'N/A' as AchCellScore },
    }));
    onSaveMatrix({
      ...activeMatrix,
      updatedAt: todayStr(),
      hypotheses: [
        ...activeMatrix.hypotheses,
        {
          id: newHypId,
          code: `H${nextIdx}`,
          label: hypLabel.trim(),
          priorPct: Math.max(1, Math.min(99, Number(hypPrior) || 25)),
        },
      ],
      evidenceRows: updatedRows,
    });
    setHypLabel('');
    onNotify(`Added hypothesis H${nextIdx}.`);
  };

  const handleDeleteHypothesis = (hypId: string) => {
    if (!activeMatrix || activeMatrix.hypotheses.length <= 2) {
      onNotify('Keep at least two competing hypotheses for valid comparison.');
      return;
    }
    const remaining = activeMatrix.hypotheses
      .filter((h) => h.id !== hypId)
      .map((h, i) => ({ ...h, code: `H${i + 1}` }));
    const cleanedRows = activeMatrix.evidenceRows.map((r) => {
      const nextScores = { ...r.scores };
      delete nextScores[hypId];
      return { ...r, scores: nextScores };
    });
    onSaveMatrix({
      ...activeMatrix,
      updatedAt: todayStr(),
      hypotheses: remaining,
      evidenceRows: cleanedRows,
    });
    onNotify('Removed competing hypothesis.');
  };

  const handleAddEvidenceRow = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeMatrix || !evStatement.trim()) return;
    const scores: Record<string, AchCellScore> = {};
    for (const h of activeMatrix.hypotheses) scores[h.id] = 'N/A';
    const newRow: AchEvidenceRow = {
      id: `ev-${Date.now()}`,
      statement: evStatement.trim(),
      infoType: evType,
      credibility: evCred,
      sourceRef: evSource.trim() || 'Analyst Desk Entry',
      dateStr: todayStr(),
      scores,
    };
    onSaveMatrix({
      ...activeMatrix,
      updatedAt: todayStr(),
      evidenceRows: [...activeMatrix.evidenceRows, newRow],
    });
    setEvStatement('');
    setEvSource('');
    onNotify('Added evidence row to ACH matrix.');
  };

  const handleDeleteRow = (rowId: string) => {
    if (!activeMatrix) return;
    onSaveMatrix({
      ...activeMatrix,
      updatedAt: todayStr(),
      evidenceRows: activeMatrix.evidenceRows.filter((r) => r.id !== rowId),
    });
  };

  const handleImportWorkspaceEvidence = () => {
    if (!activeMatrix || !importKey) return;
    const [kind, id] = importKey.split(':');
    const scores: Record<string, AchCellScore> = {};
    for (const h of activeMatrix.hypotheses) scores[h.id] = 'N/A';

    if (kind === 'res') {
      const item = researchItems.find((r) => r.id === id);
      if (!item) return;
      const newRow: AchEvidenceRow = {
        id: `ev-${Date.now()}`,
        statement: `${item.title}: ${item.facts.slice(0, 140)}`,
        infoType: item.evidenceClass === 'Hypothesis' ? 'Assumption' : 'Report',
        credibility:
          item.evidenceClass === 'Verified fact' ||
          item.evidenceClass === 'Multiple-source corroboration'
            ? 'H'
            : item.evidenceClass === 'Unverified claim'
            ? 'L'
            : 'M',
        sourceRef: `${item.citationAuthor} (${item.citationYear})`,
        dateStr: item.updatedAt || todayStr(),
        scores,
      };
      onSaveMatrix({
        ...activeMatrix,
        updatedAt: todayStr(),
        evidenceRows: [...activeMatrix.evidenceRows, newRow],
      });
      setImportKey('');
      onNotify(`Imported research note "${item.title}" into ACH matrix.`);
    } else if (kind === 'hum') {
      const src = humintSources.find((s) => s.id === id);
      if (!src) return;
      const newRow: AchEvidenceRow = {
        id: `ev-${Date.now()}`,
        statement: `${src.codename} (${src.reliability}${src.credibility}): ${src.debriefSummary.slice(0, 140)}`,
        infoType: 'Statement',
        credibility:
          src.reliability === 'A' ? 'H' : src.reliability === 'B' || src.reliability === 'C' ? 'M' : 'L',
        sourceRef: `HUMINT ${src.codename} (${src.reliability}${src.credibility})`,
        sourceReliability: src.reliability,
        dateStr: src.lastContact || todayStr(),
        scores,
      };
      onSaveMatrix({
        ...activeMatrix,
        updatedAt: todayStr(),
        evidenceRows: [...activeMatrix.evidenceRows, newRow],
      });
      setImportKey('');
      onNotify(`Imported HUMINT source ${src.codename} into ACH matrix.`);
    }
  };

  return (
    <div className="space-y-5">
      {/* Header & Matrix Picker */}
      <div className="bg-white border border-[#E2E6EA] rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
              <Scale className="h-4 w-4 text-[#0F4C5C]" />
              Analysis of Competing Hypotheses (ACH) &amp; Bayesian Updating
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Seek disconfirming evidence rather than confirmation bias. Lowest Inconsistency Score resists refutation; Bayesian posteriors update priors using cell alignment weighted by credibility (H/M/L).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={activeMatrix?.id ?? ''}
              onChange={(e) => setSelectedId(e.target.value)}
              aria-label="Select ACH matrix"
              className="text-xs border border-[#E2E6EA] rounded-md px-3 py-1.5 bg-[#F8F9FA] text-slate-900 font-medium"
            >
              {matrices.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setShowNewMatrix((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-xs font-medium"
            >
              <Plus className="h-3.5 w-3.5" />
              New Matrix
            </button>
            {activeMatrix && evaluation && (
              <button
                type="button"
                onClick={() => {
                  const sections: PdfReportSection[] = [
                    {
                      heading: 'Analytical Question & Tradecraft Standard',
                      body: [
                        `Matrix: ${activeMatrix.title}`,
                        `Key Question: ${activeMatrix.question}`,
                        `Updated: ${activeMatrix.updatedAt}`,
                        `Analytic Confidence (ICD 203): ${evaluation.analyticConfidence} — ${evaluation.analyticConfidenceRationale}`,
                        evaluation.bayesFactorVsRunnerUp !== null
                          ? `Bayes Factor (Leader vs Runner-Up): ${evaluation.bayesFactorVsRunnerUp}× (${evaluation.bayesFactorInterpretation})`
                          : '',
                        evaluation.divergenceWarning ? `WARNING: ${evaluation.divergenceWarning}` : '',
                      ]
                        .filter(Boolean)
                        .join('\n'),
                    },
                    {
                      heading: 'Executive Analytical Explanation',
                      body: evaluation.explanationSummary.map((line) => `• ${line}`).join('\n'),
                    },
                    {
                      heading: 'Competing Hypotheses — Posterior & Inconsistency Rankings',
                      body: [...evaluation.hypotheses]
                        .sort((a, b) => a.rank - b.rank)
                        .map(
                          (h) =>
                            `#${h.rank} ${h.code}: ${h.label}\n  Prior: ${h.priorPct}% → Posterior: ${h.posteriorPct}% (${h.priorToPosteriorDeltaPct >= 0 ? '+' : ''}${h.priorToPosteriorDeltaPct} pp) | ICD 203: ${h.icd203Band.label} (${h.icd203Band.range})\n  Log-Likelihood Shift: ${h.logLikelihoodShift >= 0 ? '+' : ''}${h.logLikelihoodShift} | Heuer Inconsistency: ${h.inconsistencyScore} (Wt ${h.weightedInconsistency}) | CC:${h.ccCount} C:${h.cCount} I:${h.iCount} II:${h.iiCount}`
                        )
                        .join('\n\n'),
                    },
                    {
                      heading: `Evidence Matrix (${activeMatrix.evidenceRows.length} rows, ${evaluation.diagnosticRowCount} diagnostic)`,
                      body:
                        activeMatrix.evidenceRows
                          .map((r) => {
                            const diag = evaluation.rowDiagnosticity[r.id];
                            const cellSummary = activeMatrix.hypotheses
                              .map((h) => `${h.code}=${r.scores[h.id] ?? 'N/A'}`)
                              .join(', ');
                            return `[${r.infoType} | Cred ${r.credibility} | Diag ${diag?.label ?? 'N/A'} ${diag?.infoGainBits ?? 0}b] ${r.statement}\n  Source: ${r.sourceRef} | Scores: ${cellSummary}`;
                          })
                          .join('\n\n') || 'No evidence rows recorded.',
                    },
                  ];
                  downloadReportPdf(
                    `meridian-ach-${activeMatrix.id}.pdf`,
                    activeMatrix.title,
                    sections,
                    'Meridian Desk · ACH & Bayesian Analytical Memorandum (ICD 203)'
                  );
                  onNotify(`Downloaded ACH memorandum "${activeMatrix.title}" as PDF.`);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#0F4C5C]/35 bg-[#0F4C5C]/5 hover:bg-[#0F4C5C]/10 text-[#0F4C5C] text-xs font-semibold"
              >
                <FileDown className="h-3.5 w-3.5" />
                PDF Memo
              </button>
            )}
            {activeMatrix && matrices.length > 1 && (
              <button
                type="button"
                onClick={() => onDeleteMatrix(activeMatrix.id)}
                aria-label={`Delete ACH matrix ${activeMatrix.title}`}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#E2E6EA] text-slate-500 hover:text-red-600 hover:border-red-200 text-xs"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </button>
            )}
          </div>
        </div>

        {showNewMatrix && (
          <form
            onSubmit={handleCreateMatrix}
            className="p-4 rounded-lg bg-[#F8F9FA] border border-[#E2E6EA] space-y-3"
          >
            <AiAutofillBar
              kind="ach"
              placeholder="Describe competing hypotheses topic (e.g. Cause of Red Sea freight spike)..."
              seedPrompt={newQuestion || newTitle}
              context={countries.find((c) => c.id === newCountryId)?.name}
              onNotify={onNotify}
              onFill={(f) => {
                if (typeof f.title === 'string') setNewTitle(f.title);
                if (typeof f.question === 'string') setNewQuestion(f.question);
                setAiMatrixDraft(f);
              }}
            />
            {aiMatrixDraft && (
              <AiDraftNotice compact isAiGeneratedFallback />
            )}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Matrix title (e.g. Canal Transit Delay Cause)"
                aria-label="New ACH matrix title"
                className="text-xs bg-white border border-[#E2E6EA] rounded px-3 py-2"
              />
              <input
                type="text"
                required
                value={newQuestion}
                onChange={(e) => setNewQuestion(e.target.value)}
                placeholder="Key analytical question..."
                aria-label="New ACH analytical question"
                className="md:col-span-2 text-xs bg-white border border-[#E2E6EA] rounded px-3 py-2"
              />
              <div className="flex items-center gap-2">
                <select
                  value={newCountryId}
                  onChange={(e) => setNewCountryId(e.target.value)}
                  aria-label="Linked country"
                  className="flex-1 text-xs bg-white border border-[#E2E6EA] rounded px-2.5 py-2"
                >
                  <option value="">Global</option>
                  {countries.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  className="px-3 py-2 rounded bg-[#0F4C5C] text-white text-xs font-medium whitespace-nowrap"
                >
                  Create
                </button>
              </div>
            </div>
          </form>
        )}

        {activeMatrix && evaluation && (
          <>
            {activeMatrix.aiDraftMeta?.isAiDraft && (
              <AiDraftNotice
                compact
                meta={activeMatrix.aiDraftMeta}
                onAcceptReview={() => {
                  onSaveMatrix({
                    ...activeMatrix,
                    updatedAt: todayStr(),
                    aiDraftMeta: {
                      ...activeMatrix.aiDraftMeta!,
                      reviewStatus: 'Reviewed & Accepted',
                      reviewedBy: 'Analyst',
                      reviewedAt: nowIstLabel(),
                    },
                  });
                  onNotify(`Marked ACH matrix "${activeMatrix.title}" as reviewed & accepted.`);
                }}
              />
            )}
            <div className="p-3.5 rounded-md bg-[#F8F9FA] border border-[#E2E6EA] flex flex-wrap items-center justify-between gap-2 text-xs">
              <div>
                <span className="font-mono text-[11px] uppercase tracking-wider text-slate-500">
                  Analytical Question:
                </span>{' '}
                <span className="font-semibold text-slate-900">{activeMatrix.question}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={aiLoadingMode !== null}
                  onClick={() => void handleRunAchAi('suggest_rows')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-[#0F4C5C]/40 bg-white hover:bg-[#0F4C5C]/5 text-[#0F4C5C] text-xs font-medium disabled:opacity-50"
                >
                  {aiLoadingMode === 'suggest_rows' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  AI Suggest Disconfirming Rows
                </button>
                <button
                  type="button"
                  disabled={aiLoadingMode !== null || activeMatrix.evidenceRows.length === 0}
                  onClick={() => void handleRunAchAi('evaluate_cells')}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-[#0F4C5C]/40 bg-white hover:bg-[#0F4C5C]/5 text-[#0F4C5C] text-xs font-medium disabled:opacity-50"
                >
                  {aiLoadingMode === 'evaluate_cells' ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  AI Score Matrix Cells
                </button>
              </div>
              <div className="w-full flex flex-wrap items-center gap-3 font-mono text-[11px] text-slate-600 pt-1 border-t border-slate-200/70">
                <span>CC = Very Consistent</span>
                <span>C = Consistent</span>
                <span>I = Inconsistent (1 pt)</span>
                <span>II = Very Inconsistent (2 pts)</span>
              </div>
              {aiAssistError && (
                <p role="alert" className="w-full text-xs text-red-700 bg-red-50 border border-red-200 rounded px-2.5 py-1.5">
                  {aiAssistError}
                </p>
              )}
            </div>

            {/* Executive ICD 203 Assessment & Explanation Banner */}
            <div className="rounded-lg border border-slate-300 bg-[#0B1220] text-slate-100 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-mono uppercase tracking-wider text-[#6FD0DF] font-bold">
                    ICD 203 Assessment &amp; Bayesian Explanation
                  </span>
                  <span
                    className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border ${
                      evaluation.analyticConfidence === 'High'
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                        : evaluation.analyticConfidence === 'Moderate'
                        ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                        : 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                    }`}
                  >
                    Analytic Confidence: {evaluation.analyticConfidence}
                  </span>
                  {evaluation.bayesFactorVsRunnerUp !== null && (
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-800 text-teal-200 border border-slate-700">
                      Bayes Factor: {evaluation.bayesFactorVsRunnerUp}× ({evaluation.bayesFactorInterpretation})
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setShowMathAudit((v) => !v)}
                  className="inline-flex items-center gap-1 text-[11px] font-mono text-[#6FD0DF] hover:text-white"
                >
                  <Info className="h-3.5 w-3.5" />
                  <span>{showMathAudit ? 'Hide Math Audit' : 'Formula & Math Audit'}</span>
                  {showMathAudit ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                </button>
              </div>

              {evaluation.divergenceWarning && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-md bg-amber-950/70 border border-amber-500/50 px-3 py-2 text-xs text-amber-200"
                >
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-amber-400" />
                  <span>{evaluation.divergenceWarning}</span>
                </div>
              )}

              <ul className="space-y-1.5 text-xs text-slate-200 leading-relaxed">
                {evaluation.explanationSummary.map((line, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="text-[#6FD0DF] font-mono mt-0.5">›</span>
                    <span>{line}</span>
                  </li>
                ))}
              </ul>

              <p className="text-[11px] font-mono text-slate-400">
                Confidence basis: {evaluation.analyticConfidenceRationale}
              </p>

              {showMathAudit && (
                <div className="pt-3 border-t border-slate-800 grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px] font-mono text-slate-300">
                  <div className="p-2.5 rounded bg-slate-950/70 border border-slate-800 space-y-1.5">
                    <p className="text-[#6FD0DF] font-bold">Log-Space Bayes Update (Underflow-Safe)</p>
                    <p className="text-slate-300">
                      ln P(H|E) ∝ ln P(H) + Σ [w(cred) × ln(P(E|H) / 0.50)]
                    </p>
                    <p className="text-slate-400 text-[10px]">
                      Normalized via log-sum-exp so posteriors always sum to 100.0% regardless of row count.
                      Bayes Factor compares evidence likelihoods independent of your prior weights.
                    </p>
                  </div>
                  <div className="p-2.5 rounded bg-slate-950/70 border border-slate-800 space-y-1">
                    <p className="text-[#6FD0DF] font-bold">Calibrated Likelihood &amp; Credibility Weights</p>
                    <p>
                      CC: P={CELL_CONDITIONAL_PROB.CC} (LR 1.60×) · C: P={CELL_CONDITIONAL_PROB.C} (LR 1.30×) · N/A: 1.00×
                    </p>
                    <p>
                      I: P={CELL_CONDITIONAL_PROB.I} (LR 0.50×, +1 pt) · II: P={CELL_CONDITIONAL_PROB.II} (LR 0.16×, +2 pts)
                    </p>
                    <p className="text-slate-400">
                      Bayes exponents — H: {LIKELIHOOD_EXPONENT.H}, M: {LIKELIHOOD_EXPONENT.M}, L: {LIKELIHOOD_EXPONENT.L} · Heuer penalty — H: {CREDIBILITY_WEIGHT.H}×, M: {CREDIBILITY_WEIGHT.M}×, L: {CREDIBILITY_WEIGHT.L}×
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Bayesian Posterior & Hypothesis Summary Strip */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {evaluation.hypotheses.map((hyp) => {
                const isWinner = hyp.hypothesisId === evaluation.leadingHypothesisId;
                const isLeastInconsistent =
                  hyp.hypothesisId === evaluation.leastInconsistentHypothesisId;
                const rawHyp = activeMatrix.hypotheses.find((h) => h.id === hyp.hypothesisId);
                return (
                  <div
                    key={hyp.hypothesisId}
                    className={`rounded-lg border p-4 space-y-2.5 ${
                      isWinner
                        ? 'border-[#0F4C5C] bg-[#0F4C5C]/[0.03]'
                        : 'border-[#E2E6EA] bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-xs font-bold text-[#0F4C5C]">
                            {hyp.code}
                          </span>
                          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                            {hyp.icd203Band.label}
                          </span>
                          {isWinner && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Lead
                            </span>
                          )}
                          {isLeastInconsistent && (
                            <span className="text-[10px] font-mono text-teal-700 font-semibold">
                              Least Refuted
                            </span>
                          )}
                        </div>
                        <p className="text-xs font-semibold text-slate-900 mt-1">
                          {hyp.label}
                        </p>
                      </div>
                      {activeMatrix.hypotheses.length > 2 && (
                        <button
                          type="button"
                          onClick={() => handleDeleteHypothesis(hyp.hypothesisId)}
                          aria-label={`Delete hypothesis ${hyp.code}`}
                          className="p-1 text-slate-400 hover:text-red-600 rounded shrink-0"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] text-slate-600">
                        <span>Posterior (Δ {hyp.priorToPosteriorDeltaPct >= 0 ? '+' : ''}{hyp.priorToPosteriorDeltaPct} pp)</span>
                        <span className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                          {hyp.posteriorPct}%
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            isWinner ? 'bg-[#0F4C5C]' : 'bg-slate-400'
                          }`}
                          style={{ width: `${Math.min(100, Math.max(4, hyp.posteriorPct))}%` }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[10px] font-mono text-slate-500">
                        <span>Log-Lik: {hyp.logLikelihoodShift >= 0 ? '+' : ''}{hyp.logLikelihoodShift}</span>
                        <span>CC:{hyp.ccCount} C:{hyp.cCount} I:{hyp.iCount} II:{hyp.iiCount}</span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 text-[11px]">
                      <label className="flex items-center gap-1.5 text-slate-600">
                        Prior Wt:
                        <input
                          type="number"
                          min={1}
                          max={99}
                          value={rawHyp?.priorPct ?? 25}
                          onChange={(e) =>
                            handleUpdatePrior(hyp.hypothesisId, Number(e.target.value))
                          }
                          aria-label={`Prior weight for ${hyp.code}`}
                          className="w-12 font-mono border border-[#E2E6EA] rounded px-1.5 py-0.5 text-slate-900 bg-white tabular-nums"
                        />
                      </label>
                      <span
                        className={`font-mono font-semibold tabular-nums ${
                          hyp.inconsistencyScore === 0
                            ? 'text-emerald-700'
                            : hyp.inconsistencyScore <= 2
                            ? 'text-teal-700'
                            : 'text-rose-700'
                        }`}
                      >
                        Incons: {hyp.inconsistencyScore} (Wt {hyp.weightedInconsistency})
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Interactive ACH Matrix Table */}
            <div className="overflow-x-auto border border-[#E2E6EA] rounded-lg">
              <table className="w-full text-left border-collapse min-w-[780px]">
                <thead>
                  <tr className="bg-[#0B1220] text-white text-xs">
                    <th className="py-3 px-4 font-semibold min-w-[260px]">
                      Relevant Information &amp; Evidence
                    </th>
                    <th className="py-3 px-3 font-semibold w-36 border-l border-white/10">
                      Type
                    </th>
                    <th className="py-3 px-3 font-semibold w-24 border-l border-white/10 text-center">
                      Credibility
                    </th>
                    {activeMatrix.hypotheses.map((h) => (
                      <th
                        key={h.id}
                        className="py-3 px-3 font-semibold w-28 border-l border-white/10 text-center"
                        title={h.label}
                      >
                        <span className="font-mono text-[#6FD0DF]">{h.code}</span>
                        <span className="block text-[10px] font-normal text-slate-300 truncate max-w-[110px] mx-auto">
                          {h.label}
                        </span>
                      </th>
                    ))}
                    <th className="py-3 px-3 font-semibold w-28 border-l border-white/10 text-center">
                      Diagnosticity
                    </th>
                    <th className="py-3 px-2 w-10 border-l border-white/10" aria-label="Row actions" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E6EA] text-xs bg-white">
                  {activeMatrix.evidenceRows.map((row) => {
                    const diag = evaluation.rowDiagnosticity[row.id];
                    return (
                      <tr key={row.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-4 align-top">
                          <p className="text-slate-900 font-medium leading-snug">{row.statement}</p>
                          <p className="text-[11px] font-mono text-slate-500 mt-0.5">
                            {row.sourceRef}
                            {row.dateStr ? ` · ${row.dateStr}` : ''}
                          </p>
                        </td>
                        <td className="py-2.5 px-3 border-l border-[#E2E6EA] align-top">
                          <select
                            value={row.infoType}
                            onChange={(e) =>
                              handleRowMetaChange(row.id, {
                                infoType: e.target.value as AchEvidenceType,
                              })
                            }
                            aria-label={`Information type for ${row.statement}`}
                            className="w-full text-[11px] border border-[#E2E6EA] rounded px-1.5 py-1 bg-[#F8F9FA] text-slate-800"
                          >
                            {INFO_TYPES.map((t) => (
                              <option key={t} value={t}>
                                {t}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2.5 px-3 border-l border-[#E2E6EA] text-center align-top">
                          <select
                            value={row.credibility}
                            onChange={(e) =>
                              handleRowMetaChange(row.id, {
                                credibility: e.target.value as AchCredibility,
                              })
                            }
                            aria-label={`Credibility rating for ${row.statement}`}
                            className="font-mono text-xs font-semibold border border-[#E2E6EA] rounded px-2 py-1 bg-[#F8F9FA] text-slate-900"
                          >
                            <option value="H">H</option>
                            <option value="M">M</option>
                            <option value="L">L</option>
                          </select>
                        </td>
                        {activeMatrix.hypotheses.map((h) => {
                          const score = row.scores[h.id] ?? 'N/A';
                          return (
                            <td
                              key={h.id}
                              className="py-2.5 px-2.5 border-l border-[#E2E6EA] text-center align-middle"
                            >
                              <div className="flex items-center justify-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleCycleCell(row.id, h.id)}
                                  title={`${h.code}: ${SCORE_MEANING[score]} — click to cycle`}
                                  aria-label={`${h.code} cell score ${score} for ${row.statement}`}
                                  className={`px-2.5 py-1 rounded border font-mono text-xs transition-colors ${SCORE_STYLES[score]}`}
                                >
                                  {score}
                                </button>
                                <select
                                  value={score}
                                  onChange={(e) =>
                                    handleSetCell(row.id, h.id, e.target.value as AchCellScore)
                                  }
                                  aria-label={`Select ${h.code} score`}
                                  className="w-4 text-[10px] text-slate-400 bg-transparent cursor-pointer focus:outline-none"
                                >
                                  {(['CC', 'C', 'I', 'II', 'N/A'] as AchCellScore[]).map((opt) => (
                                    <option key={opt} value={opt}>
                                      {opt} ({SCORE_MEANING[opt]})
                                    </option>
                                  ))}
                                </select>
                              </div>
                            </td>
                          );
                        })}
                        <td className="py-2.5 px-3 border-l border-[#E2E6EA] text-center align-middle">
                          <span
                            className={`block font-mono text-[11px] font-semibold ${
                              diag?.label === 'High'
                                ? 'text-emerald-700'
                                : diag?.label === 'Moderate'
                                ? 'text-amber-700'
                                : 'text-slate-400'
                            }`}
                          >
                            {diag?.label ?? 'N/A'}
                          </span>
                          {diag && diag.label !== 'Non-Diagnostic' && (
                            <span className="block font-mono text-[9px] text-slate-400">
                              {diag.infoGainBits} bits
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-2 border-l border-[#E2E6EA] text-center align-middle">
                          <button
                            type="button"
                            onClick={() => handleDeleteRow(row.id)}
                            aria-label={`Delete evidence row ${row.statement}`}
                            className="p-1 text-slate-400 hover:text-red-600 rounded"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {activeMatrix.evidenceRows.length === 0 && (
                    <tr>
                      <td
                        colSpan={5 + activeMatrix.hypotheses.length}
                        className="py-8 text-center text-slate-400"
                      >
                        No evidence rows added yet. Add statements, reports, assumptions, or absences of evidence below.
                      </td>
                    </tr>
                  )}
                </tbody>
                <tfoot className="bg-[#F8F9FA] border-t-2 border-[#0F4C5C]/40 text-xs font-semibold">
                  <tr>
                    <td colSpan={3} className="py-3 px-4 text-slate-900">
                      Inconsistency Score (Lower = Stronger Resistance to Refutation)
                    </td>
                    {evaluation.hypotheses.map((hyp) => {
                      const isLeast =
                        hyp.hypothesisId === evaluation.leastInconsistentHypothesisId;
                      return (
                        <td
                          key={hyp.hypothesisId}
                          className={`py-3 px-3 border-l border-[#E2E6EA] text-center font-mono text-sm tabular-nums ${
                            isLeast ? 'text-emerald-700 bg-emerald-50/70' : 'text-slate-900'
                          }`}
                        >
                          {hyp.inconsistencyScore}
                        </td>
                      );
                    })}
                    <td colSpan={2} className="py-3 px-3 border-l border-[#E2E6EA] text-[11px] font-normal text-slate-500 text-center">
                      I = 1 · II = 2
                    </td>
                  </tr>
                  <tr className="border-t border-[#E2E6EA]">
                    <td colSpan={3} className="py-3 px-4 text-slate-900">
                      Bayesian Posterior Probability (Prior + Credibility-Weighted Likelihood)
                    </td>
                    {evaluation.hypotheses.map((hyp) => {
                      const isLead = hyp.hypothesisId === evaluation.leadingHypothesisId;
                      return (
                        <td
                          key={hyp.hypothesisId}
                          className={`py-3 px-3 border-l border-[#E2E6EA] text-center font-mono text-sm tabular-nums ${
                            isLead ? 'text-[#0F4C5C] bg-[#0F4C5C]/5' : 'text-slate-700'
                          }`}
                        >
                          {hyp.posteriorPct}%
                        </td>
                      );
                    })}
                    <td colSpan={2} className="py-3 px-3 border-l border-[#E2E6EA] text-[11px] font-mono text-slate-500 text-center">
                      Sum = 100%
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            {/* Add Evidence Row, Import Workspace Evidence & Add Hypothesis */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 pt-2">
              <form
                onSubmit={handleAddEvidenceRow}
                className="lg:col-span-2 p-4 rounded-lg bg-[#F8F9FA] border border-[#E2E6EA] space-y-3"
              >
                <h3 className="font-display text-xs font-semibold uppercase tracking-wider text-slate-700">
                  Add Relevant Information Row
                </h3>
                <AiAutofillBar
                  kind="ach_row"
                  placeholder="Describe observation (e.g. customs roster unchanged per union memo)..."
                  seedPrompt={evStatement}
                  context={activeMatrix.question}
                  onNotify={onNotify}
                  onFill={(f) => {
                    if (typeof f.statement === 'string') setEvStatement(f.statement);
                    if (typeof f.sourceRef === 'string') setEvSource(f.sourceRef);
                    if (typeof f.infoType === 'string' && INFO_TYPES.includes(f.infoType as AchEvidenceType)) {
                      setEvType(f.infoType as AchEvidenceType);
                    }
                    if (f.credibility === 'H' || f.credibility === 'M' || f.credibility === 'L') {
                      setEvCred(f.credibility);
                    }
                  }}
                />
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input
                    type="text"
                    required
                    value={evStatement}
                    onChange={(e) => setEvStatement(e.target.value)}
                    placeholder="Evidence item, assumption, or notable absence..."
                    aria-label="Evidence statement"
                    className="sm:col-span-2 text-xs bg-white border border-[#E2E6EA] rounded px-3 py-2"
                  />
                  <input
                    type="text"
                    value={evSource}
                    onChange={(e) => setEvSource(e.target.value)}
                    placeholder="Source ref (e.g. AIS / HUMINT)"
                    aria-label="Evidence source reference"
                    className="text-xs bg-white border border-[#E2E6EA] rounded px-3 py-2"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <select
                    value={evType}
                    onChange={(e) => setEvType(e.target.value as AchEvidenceType)}
                    aria-label="New row information type"
                    className="text-xs bg-white border border-[#E2E6EA] rounded px-2.5 py-2"
                  >
                    {INFO_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                  <select
                    value={evCred}
                    onChange={(e) => setEvCred(e.target.value as AchCredibility)}
                    aria-label="New row credibility"
                    className="text-xs bg-white border border-[#E2E6EA] rounded px-2.5 py-2 font-mono"
                  >
                    <option value="H">Credibility: High (H)</option>
                    <option value="M">Credibility: Medium (M)</option>
                    <option value="L">Credibility: Low (L)</option>
                  </select>
                  <button
                    type="submit"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-xs font-medium"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Evidence Row
                  </button>
                </div>
              </form>

              <div className="space-y-3">
                <form
                  onSubmit={handleAddHypothesis}
                  className="p-4 rounded-lg bg-[#F8F9FA] border border-[#E2E6EA] space-y-2.5"
                >
                  <h3 className="font-display text-xs font-semibold uppercase tracking-wider text-slate-700">
                    Add Competing Hypothesis
                  </h3>
                  <input
                    type="text"
                    required
                    value={hypLabel}
                    onChange={(e) => setHypLabel(e.target.value)}
                    placeholder="Hypothesis statement..."
                    aria-label="New hypothesis label"
                    className="w-full text-xs bg-white border border-[#E2E6EA] rounded px-3 py-2"
                  />
                  <div className="flex items-center gap-2">
                    <label className="text-xs text-slate-600 flex items-center gap-1.5">
                      Prior Wt
                      <input
                        type="number"
                        min={1}
                        max={99}
                        value={hypPrior}
                        onChange={(e) => setHypPrior(e.target.value)}
                        className="w-14 font-mono text-xs bg-white border border-[#E2E6EA] rounded px-2 py-1.5"
                      />
                    </label>
                    <button
                      type="submit"
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add H{activeMatrix.hypotheses.length + 1}
                    </button>
                  </div>
                </form>

                <div className="p-4 rounded-lg bg-[#F8F9FA] border border-[#E2E6EA] space-y-2">
                  <h3 className="font-display text-xs font-semibold uppercase tracking-wider text-slate-700">
                    Import Workspace Record
                  </h3>
                  <div className="flex items-center gap-2">
                    <select
                      value={importKey}
                      onChange={(e) => setImportKey(e.target.value)}
                      aria-label="Select research or HUMINT item to import"
                      className="flex-1 min-w-0 text-xs bg-white border border-[#E2E6EA] rounded px-2.5 py-2"
                    >
                      <option value="">Choose Research or HUMINT...</option>
                      {researchItems.map((r) => (
                        <option key={r.id} value={`res:${r.id}`}>
                          Research: {r.title}
                        </option>
                      ))}
                      {humintSources.map((s) => (
                        <option key={s.id} value={`hum:${s.id}`}>
                          HUMINT: {s.codename} ({s.reliability}{s.credibility})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!importKey}
                      onClick={handleImportWorkspaceEvidence}
                      className="inline-flex items-center gap-1 px-2.5 py-2 rounded border border-[#0F4C5C] text-[#0F4C5C] hover:bg-[#0F4C5C]/5 disabled:opacity-40 text-xs font-medium shrink-0"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Import
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
