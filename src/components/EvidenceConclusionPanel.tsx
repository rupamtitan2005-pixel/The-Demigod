import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  GitBranch,
  Loader2,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  EVIDENCE_CLASSES,
  type ConfidenceRating,
  type CountryProfile,
  type EvidenceClass,
  type EvidenceConclusion,
  type EvidenceLinkRef,
  type HumintSource,
  type IndicatorAlert,
  type MapPin,
  type RedTeamChallenge,
  type ResearchItem,
  type SourceReliability,
} from '../types/intel';
import { assessSourceFreshness } from '../utils/analytics';
import { evaluateConclusionRigor } from '../utils/stage2Engine';
import { normalizeConfidence, normalizeEvidenceClass, createAiDraftMeta, runRedTeamCritiqueAi } from '../utils/ai';
import { nowIstDate, nowIstLabel } from '../utils/time';
import { AiAutofillBar } from './AiAutofillBar';
import { AiDraftNotice } from './AiDraftNotice';

interface EvidenceConclusionPanelProps {
  conclusions: EvidenceConclusion[];
  countries: CountryProfile[];
  researchItems: ResearchItem[];
  humintSources: HumintSource[];
  alerts: IndicatorAlert[];
  pins: MapPin[];
  onSaveConclusion: (conclusion: EvidenceConclusion) => void;
  onDeleteConclusion: (id: string) => void;
  onNotify: (msg: string) => void;
  currentReviewerLabel?: string;
}

const RELIABILITY_OPTIONS: SourceReliability[] = ['A', 'B', 'C', 'D', 'E', 'F'];

export function EvidenceConclusionPanel({
  conclusions,
  countries,
  researchItems,
  humintSources,
  alerts,
  pins,
  onSaveConclusion,
  onDeleteConclusion,
  onNotify,
  currentReviewerLabel = 'Desk Analyst',
}: EvidenceConclusionPanelProps) {
  const [selectedId, setSelectedId] = useState<string>(conclusions[0]?.id ?? '');
  const activeConclusion = conclusions.find((c) => c.id === selectedId) ?? conclusions[0] ?? null;

  // New conclusion form
  const [showNewForm, setShowNewForm] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newText, setNewText] = useState('');
  const [newCountryId, setNewCountryId] = useState(countries[0]?.id ?? '');
  const [newConfidence, setNewConfidence] = useState<ConfidenceRating>('Moderate');
  const [newProbPct, setNewProbPct] = useState('65');
  const [newAssumption, setNewAssumption] = useState('');
  const [aiPendingAssumptions, setAiPendingAssumptions] = useState<string[]>([]);
  const [aiPendingTriggers, setAiPendingTriggers] = useState<string[]>([]);

  // Link evidence form
  const [evPolarity, setEvPolarity] = useState<'supporting' | 'contradictory'>('supporting');
  const [evSourceChoice, setEvSourceChoice] = useState('custom');
  const [evLabel, setEvLabel] = useState('');
  const [evRef, setEvRef] = useState('');
  const [evGroup, setEvGroup] = useState('');
  const [evClass, setEvClass] = useState<EvidenceClass>('Multiple-source corroboration');
  const [evReliability, setEvReliability] = useState<SourceReliability>('B');
  const [evDate, setEvDate] = useState(() => nowIstDate());

  // Assumption / Disconfirming form
  const [assumptionDraft, setAssumptionDraft] = useState('');
  const [indicatorDraft, setIndicatorDraft] = useState('');

  // Red-Team Review form & AI loading
  const [rtCritique, setRtCritique] = useState('');
  const [rtWeakest, setRtWeakest] = useState('');
  const [rtAlt, setRtAlt] = useState('');
  const [rtTrigger, setRtTrigger] = useState('');
  const [aiRedTeamLoading, setAiRedTeamLoading] = useState(false);
  const [aiRedTeamError, setAiRedTeamError] = useState<string | null>(null);

  const rigor = useMemo(
    () =>
      activeConclusion
        ? evaluateConclusionRigor(activeConclusion, researchItems)
        : null,
    [activeConclusion, researchItems]
  );

  const todayStr = () => nowIstDate();

  const handleRunAiRedTeam = async (applySuggestionsToConclusion = false) => {
    if (!activeConclusion) return;
    setAiRedTeamLoading(true);
    setAiRedTeamError(null);
    try {
      const res = await runRedTeamCritiqueAi({
        title: activeConclusion.title,
        conclusion: activeConclusion.conclusion,
        confidence: activeConclusion.confidence,
        probabilityPct: activeConclusion.probabilityPct,
        supportingSummary: activeConclusion.supportingEvidence
          .map((e) => `- [${e.reliability}] (${e.independentGroup}) ${e.label}`)
          .join('\n'),
        contradictorySummary: activeConclusion.contradictoryEvidence
          .map((e) => `- [${e.reliability}] (${e.independentGroup}) ${e.label}`)
          .join('\n'),
        assumptions: activeConclusion.assumptions,
        disconfirmingIndicators: activeConclusion.disconfirmingIndicators,
      });
      setRtCritique(res.critique || '');
      setRtWeakest(res.weakestAssumption || '');
      setRtAlt(res.alternativeHypothesis || '');
      setRtTrigger(res.disconfirmingTrigger || '');

      if (applySuggestionsToConclusion) {
        const mergedAssumptions = Array.from(
          new Set([
            ...activeConclusion.assumptions,
            ...(res.suggestedAssumptions ?? []).map((s) => s.trim()).filter(Boolean),
          ])
        );
        const mergedTriggers = Array.from(
          new Set([
            ...activeConclusion.disconfirmingIndicators,
            ...(res.suggestedDisconfirmingIndicators ?? []).map((s) => s.trim()).filter(Boolean),
          ])
        );
        onSaveConclusion({
          ...activeConclusion,
          updatedAt: todayStr(),
          assumptions: mergedAssumptions,
          disconfirmingIndicators: mergedTriggers,
          aiDraftMeta: createAiDraftMeta('redteam-critique'),
        });
        onNotify('Added AI-suggested assumptions, disconfirming triggers, and drafted Red-Team critique (Pending Human Review).');
      } else {
        onNotify('Drafted adversarial Red-Team critique — review fields before logging.');
      }
    } catch (err) {
      setAiRedTeamError(err instanceof Error ? err.message : 'Red-Team AI draft failed.');
    } finally {
      setAiRedTeamLoading(false);
    }
  };

  const handleCreateConclusion = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newText.trim()) return;
    const id = `conc-${Date.now()}`;
    const assumptions = Array.from(
      new Set([
        ...(newAssumption.trim() ? [newAssumption.trim()] : []),
        ...aiPendingAssumptions,
      ])
    );
    const created: EvidenceConclusion = {
      id,
      title: newTitle.trim(),
      conclusion: newText.trim(),
      countryId: newCountryId || undefined,
      confidence: newConfidence,
      probabilityPct: Math.min(99, Math.max(1, Number(newProbPct) || 60)),
      assumptions,
      disconfirmingIndicators: aiPendingTriggers,
      supportingEvidence: [],
      contradictoryEvidence: [],
      redTeamReviews: [],
      updatedAt: todayStr(),
    };
    onSaveConclusion(created);
    setSelectedId(id);
    setNewTitle('');
    setNewText('');
    setNewAssumption('');
    setAiPendingAssumptions([]);
    setAiPendingTriggers([]);
    setShowNewForm(false);
    onNotify(`Created analytical conclusion "${created.title}".`);
  };

  const handleSourcePresetChange = (val: string) => {
    setEvSourceChoice(val);
    if (val === 'custom') return;
    const [kind, id] = val.split(':');
    if (kind === 'res') {
      const r = researchItems.find((x) => x.id === id);
      if (r) {
        setEvLabel(r.title);
        setEvRef(`${r.citationAuthor} (${r.citationYear})`);
        setEvGroup(r.citationAuthor || r.projectTag);
        setEvClass(r.evidenceClass);
        setEvDate(r.updatedAt || todayStr());
      }
    } else if (kind === 'hum') {
      const s = humintSources.find((x) => x.id === id);
      if (s) {
        setEvLabel(`${s.codename}: ${s.debriefSummary.slice(0, 110)}`);
        setEvRef(`HUMINT ${s.codename} (${s.reliability}${s.credibility})`);
        setEvGroup(`HUMINT-${s.codename}`);
        setEvReliability(s.reliability);
        setEvClass(
          s.corroborationStatus === 'Corroborated'
            ? 'Multiple-source corroboration'
            : 'Single-source reporting'
        );
        setEvDate(s.lastContact || todayStr());
      }
    } else if (kind === 'alt') {
      const a = alerts.find((x) => x.id === id);
      if (a) {
        setEvLabel(`${a.title}: ${a.changeNote.slice(0, 100)}`);
        setEvRef(a.sourceReported || a.indicator);
        setEvGroup(a.sourceReported || 'Early Warning Desk');
        setEvReliability(a.sourceReliability || 'B');
        setEvClass('Verified fact');
        setEvDate(a.date || todayStr());
      }
    } else if (kind === 'pin') {
      const p = pins.find((x) => x.id === id);
      if (p) {
        setEvLabel(`GEOINT ${p.title}: ${p.notes.slice(0, 100)}`);
        setEvRef(`${p.lat.toFixed(3)}, ${p.lng.toFixed(3)}`);
        setEvGroup('GEOINT Overhead Collection');
        setEvReliability(p.confidence === 'Verified' ? 'A' : p.confidence === 'Probable' ? 'B' : 'D');
        setEvClass(p.confidence === 'Verified' ? 'Verified fact' : 'Analytical inference');
        setEvDate(p.capturedAt.slice(0, 10) || todayStr());
      }
    }
  };

  const handleLinkEvidence = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConclusion || !evLabel.trim()) return;
    const sourceType: EvidenceLinkRef['sourceType'] = evSourceChoice.startsWith('res:')
      ? 'Research'
      : evSourceChoice.startsWith('hum:')
      ? 'HUMINT'
      : evSourceChoice.startsWith('alt:')
      ? 'Alert'
      : evSourceChoice.startsWith('pin:')
      ? 'Pin'
      : 'Custom';

    const newLink: EvidenceLinkRef = {
      id: `evl-${Date.now()}`,
      label: evLabel.trim(),
      sourceType,
      evidenceClass: evClass,
      reliability: evReliability,
      dateStr: evDate || todayStr(),
      sourceRef: evRef.trim() || 'Desk Reference',
      independentGroup: evGroup.trim() || evRef.trim() || `Source-${Date.now()}`,
    };

    const updated: EvidenceConclusion =
      evPolarity === 'supporting'
        ? {
            ...activeConclusion,
            updatedAt: todayStr(),
            supportingEvidence: [...activeConclusion.supportingEvidence, newLink],
          }
        : {
            ...activeConclusion,
            updatedAt: todayStr(),
            contradictoryEvidence: [...activeConclusion.contradictoryEvidence, newLink],
          };

    onSaveConclusion(updated);
    setEvLabel('');
    setEvRef('');
    setEvGroup('');
    setEvSourceChoice('custom');
    onNotify(`Linked ${evPolarity} evidence to "${activeConclusion.title}".`);
  };

  const handleRemoveEvidence = (polarity: 'supporting' | 'contradictory', linkId: string) => {
    if (!activeConclusion) return;
    onSaveConclusion({
      ...activeConclusion,
      updatedAt: todayStr(),
      supportingEvidence:
        polarity === 'supporting'
          ? activeConclusion.supportingEvidence.filter((x) => x.id !== linkId)
          : activeConclusion.supportingEvidence,
      contradictoryEvidence:
        polarity === 'contradictory'
          ? activeConclusion.contradictoryEvidence.filter((x) => x.id !== linkId)
          : activeConclusion.contradictoryEvidence,
    });
  };

  const handleAddAssumption = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConclusion || !assumptionDraft.trim()) return;
    onSaveConclusion({
      ...activeConclusion,
      updatedAt: todayStr(),
      assumptions: [...activeConclusion.assumptions, assumptionDraft.trim()],
    });
    setAssumptionDraft('');
  };

  const handleAddIndicator = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConclusion || !indicatorDraft.trim()) return;
    onSaveConclusion({
      ...activeConclusion,
      updatedAt: todayStr(),
      disconfirmingIndicators: [...activeConclusion.disconfirmingIndicators, indicatorDraft.trim()],
    });
    setIndicatorDraft('');
  };

  const handleAddRedTeam = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeConclusion || !rtCritique.trim()) return;
    const challenge: RedTeamChallenge = {
      id: `rt-${Date.now()}`,
      reviewer: currentReviewerLabel,
      createdAt: todayStr(),
      critique: rtCritique.trim(),
      weakestAssumption: rtWeakest.trim() || 'Primary underlying assumption unverified.',
      alternativeHypothesis: rtAlt.trim() || 'Alternative benign or external driver.',
      disconfirmingTrigger: rtTrigger.trim() || 'Observable reversal in primary indicator.',
      status: 'Open',
    };
    onSaveConclusion({
      ...activeConclusion,
      updatedAt: todayStr(),
      redTeamReviews: [challenge, ...activeConclusion.redTeamReviews],
    });
    setRtCritique('');
    setRtWeakest('');
    setRtAlt('');
    setRtTrigger('');
    onNotify('Logged Red-Team challenge on analytical conclusion.');
  };

  const handleUpdateRedTeamStatus = (rtId: string, status: RedTeamChallenge['status']) => {
    if (!activeConclusion) return;
    onSaveConclusion({
      ...activeConclusion,
      updatedAt: todayStr(),
      redTeamReviews: activeConclusion.redTeamReviews.map((r) =>
        r.id === rtId ? { ...r, status } : r
      ),
    });
  };

  const handleDeleteRedTeam = (rtId: string) => {
    if (!activeConclusion) return;
    onSaveConclusion({
      ...activeConclusion,
      updatedAt: todayStr(),
      redTeamReviews: activeConclusion.redTeamReviews.filter((r) => r.id !== rtId),
    });
  };

  const countryName = (id?: string) =>
    countries.find((c) => c.id === id)?.name ?? 'Global';

  return (
    <div className="space-y-5">
      <div className="bg-white border border-[#E2E6EA] rounded-lg p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
              <GitBranch className="h-4 w-4 text-[#0F4C5C]" />
              Evidence-to-Conclusion Engine &amp; Red-Team Audit
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Connects every analytical judgment to supporting evidence, contradictory items, source reliability, freshness, independent corroboration checks, explicit assumptions, and adversarial Red-Team challenges.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={activeConclusion?.id ?? ''}
              onChange={(e) => setSelectedId(e.target.value)}
              aria-label="Select analytical conclusion"
              className="text-xs border border-[#E2E6EA] rounded-md px-3 py-1.5 bg-[#F8F9FA] text-slate-900 font-medium max-w-[280px]"
            >
              {conclusions.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setShowNewForm((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-xs font-medium"
            >
              <Plus className="h-3.5 w-3.5" />
              New Conclusion
            </button>
            {activeConclusion && conclusions.length > 1 && (
              <button
                type="button"
                onClick={() => onDeleteConclusion(activeConclusion.id)}
                aria-label={`Delete conclusion ${activeConclusion.title}`}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#E2E6EA] text-slate-500 hover:text-red-600 hover:border-red-200 text-xs"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </button>
            )}
          </div>
        </div>

        {showNewForm && (
          <form
            onSubmit={handleCreateConclusion}
            className="p-4 rounded-lg bg-[#F8F9FA] border border-[#E2E6EA] space-y-3"
          >
            <AiAutofillBar
              kind="conclusion"
              placeholder="Describe judgment topic (e.g. Dry-season Bhutan electricity import surge)..."
              seedPrompt={newTitle || newText}
              context={countryName(newCountryId)}
              onNotify={onNotify}
              onFill={(f) => {
                if (typeof f.title === 'string') setNewTitle(f.title);
                if (typeof f.conclusion === 'string') setNewText(f.conclusion);
                if (typeof f.confidence === 'string') setNewConfidence(normalizeConfidence(f.confidence));
                if (typeof f.probabilityPct === 'number') {
                  setNewProbPct(String(Math.min(99, Math.max(1, Math.round(f.probabilityPct)))));
                }
                if (Array.isArray(f.assumptions)) {
                  const arr = f.assumptions.filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
                  if (arr[0]) setNewAssumption(arr[0]);
                  setAiPendingAssumptions(arr.slice(1));
                }
                if (Array.isArray(f.disconfirmingIndicators)) {
                  setAiPendingTriggers(
                    f.disconfirmingIndicators.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
                  );
                }
              }}
            />
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Conclusion headline..."
                aria-label="New conclusion title"
                className="md:col-span-2 text-xs bg-white border border-[#E2E6EA] rounded px-3 py-2"
              />
              <select
                value={newCountryId}
                onChange={(e) => setNewCountryId(e.target.value)}
                aria-label="Conclusion country"
                className="text-xs bg-white border border-[#E2E6EA] rounded px-2.5 py-2"
              >
                <option value="">Global</option>
                {countries.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <div className="flex items-center gap-2">
                <select
                  value={newConfidence}
                  onChange={(e) => setNewConfidence(e.target.value as ConfidenceRating)}
                  aria-label="Confidence rating"
                  className="flex-1 text-xs bg-white border border-[#E2E6EA] rounded px-2 py-2"
                >
                  <option value="High">High</option>
                  <option value="Moderate">Moderate</option>
                  <option value="Low">Low</option>
                </select>
                <input
                  type="number"
                  min={1}
                  max={99}
                  value={newProbPct}
                  onChange={(e) => setNewProbPct(e.target.value)}
                  aria-label="Estimated probability percent"
                  className="w-16 font-mono text-xs bg-white border border-[#E2E6EA] rounded px-2 py-2"
                />
              </div>
            </div>
            <textarea
              rows={2}
              required
              value={newText}
              onChange={(e) => setNewText(e.target.value)}
              placeholder="Core analytical judgment & reasoning..."
              aria-label="Conclusion statement"
              className="w-full text-xs bg-white border border-[#E2E6EA] rounded px-3 py-2"
            />
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={newAssumption}
                onChange={(e) => setNewAssumption(e.target.value)}
                placeholder="Initial keystone analyst assumption (optional)..."
                aria-label="Initial assumption"
                className="flex-1 text-xs bg-white border border-[#E2E6EA] rounded px-3 py-2"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded bg-[#0F4C5C] text-white text-xs font-medium whitespace-nowrap"
              >
                Save Conclusion
              </button>
            </div>
          </form>
        )}

        {activeConclusion && rigor && (
          <div className="space-y-5">
            {activeConclusion.aiDraftMeta?.isAiDraft && (
              <AiDraftNotice
                compact
                meta={activeConclusion.aiDraftMeta}
                onAcceptReview={() => {
                  onSaveConclusion({
                    ...activeConclusion,
                    updatedAt: todayStr(),
                    aiDraftMeta: {
                      ...activeConclusion.aiDraftMeta!,
                      reviewStatus: 'Reviewed & Accepted',
                      reviewedBy: currentReviewerLabel,
                      reviewedAt: nowIstLabel(),
                    },
                  });
                  onNotify(`Marked conclusion "${activeConclusion.title}" as human-reviewed.`);
                }}
              />
            )}

            {(activeConclusion.supportingEvidence.length === 0 ||
              activeConclusion.contradictoryEvidence.length === 0) && (
              <div className="p-3 rounded-lg border border-amber-300 bg-amber-50 text-xs text-amber-950 flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold">Mandatory Traceability Gate:</span>{' '}
                  {activeConclusion.supportingEvidence.length === 0 &&
                    'Link at least one supporting evidence record. '}
                  {activeConclusion.contradictoryEvidence.length === 0 &&
                    'Link at least one contradictory or disconfirming evidence record before release.'}
                </div>
              </div>
            )}

            {/* Core Judgment + Interactive Calibration Controls */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="lg:col-span-2 p-4 rounded-lg border border-[#E2E6EA] bg-[#F8F9FA] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-mono text-[11px] uppercase tracking-wider text-[#0F4C5C] font-semibold">
                    {countryName(activeConclusion.countryId)} · Updated {activeConclusion.updatedAt}
                  </span>
                  <div className="flex items-center gap-2">
                    <label className="text-[11px] text-slate-600 flex items-center gap-1">
                      Confidence:
                      <select
                        value={activeConclusion.confidence}
                        onChange={(e) =>
                          onSaveConclusion({
                            ...activeConclusion,
                            confidence: e.target.value as ConfidenceRating,
                            updatedAt: todayStr(),
                          })
                        }
                        aria-label="Conclusion confidence level"
                        className="font-semibold border border-[#E2E6EA] rounded px-2 py-0.5 bg-white text-slate-900"
                      >
                        <option value="High">High</option>
                        <option value="Moderate">Moderate</option>
                        <option value="Low">Low</option>
                      </select>
                    </label>
                    <label className="text-[11px] text-slate-600 flex items-center gap-1">
                      Prob %:
                      <input
                        type="number"
                        min={1}
                        max={99}
                        value={activeConclusion.probabilityPct}
                        onChange={(e) =>
                          onSaveConclusion({
                            ...activeConclusion,
                            probabilityPct: Math.min(99, Math.max(1, Number(e.target.value) || 1)),
                            updatedAt: todayStr(),
                          })
                        }
                        aria-label="Conclusion probability percent"
                        className="w-14 font-mono font-semibold border border-[#E2E6EA] rounded px-1.5 py-0.5 bg-white text-slate-900 tabular-nums"
                      />
                    </label>
                  </div>
                </div>
                <h3 className="font-display text-base font-bold text-slate-900">
                  {activeConclusion.title}
                </h3>
                <p className="text-sm text-slate-700 leading-relaxed">
                  {activeConclusion.conclusion}
                </p>
              </div>

              {/* Confidence Calibration & Corroboration Scorecard */}
              <div
                className={`p-4 rounded-lg border space-y-2.5 text-xs ${
                  rigor.calibrationStatus === 'Overconfident Warning'
                    ? 'bg-amber-50 border-amber-300'
                    : rigor.calibrationStatus === 'Underconfident'
                    ? 'bg-sky-50 border-sky-200'
                    : 'bg-emerald-50/70 border-emerald-200'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900 flex items-center gap-1.5">
                    {rigor.calibrationStatus === 'Well-Calibrated' ? (
                      <ShieldCheck className="h-4 w-4 text-emerald-700" />
                    ) : (
                      <AlertTriangle className="h-4 w-4 text-amber-700" />
                    )}
                    {rigor.calibrationStatus}
                  </span>
                  <span className="font-mono text-[11px] font-semibold text-slate-700">
                    Rec: {rigor.recommendedConfidence}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1 border-t border-black/10 font-mono text-[11px]">
                  <div>
                    <span className="text-slate-500 block">Corroboration</span>
                    <span className="font-semibold text-slate-900">
                      {rigor.corroborationStatus}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Independent Sources</span>
                    <span className="font-semibold text-slate-900 tabular-nums">
                      {rigor.uniqueIndependentSources}
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Avg Reliability</span>
                    <span className="font-semibold text-slate-900 tabular-nums">
                      {rigor.avgReliabilityScore}/100
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Freshness Mix</span>
                    <span className="font-semibold text-slate-900 tabular-nums">
                      {rigor.freshnessBreakdown.Fresh}F · {rigor.freshnessBreakdown.Aging}A ·{' '}
                      {rigor.freshnessBreakdown.Stale}S
                    </span>
                  </div>
                </div>

                <ul className="space-y-1 text-[11px] text-slate-700 pt-1 border-t border-black/10">
                  {rigor.calibrationNotes.map((note, idx) => (
                    <li key={idx}>• {note}</li>
                  ))}
                </ul>
              </div>
            </div>

            {/* Supporting vs Contradictory Evidence */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Supporting Evidence */}
              <div className="border border-emerald-200 rounded-lg bg-white overflow-hidden">
                <div className="px-4 py-2.5 bg-emerald-50 border-b border-emerald-200 flex items-center justify-between">
                  <span className="text-xs font-semibold text-emerald-950 flex items-center gap-1.5">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
                    Supporting Evidence ({activeConclusion.supportingEvidence.length})
                  </span>
                  <span className="text-[11px] font-mono text-emerald-800">
                    {rigor.uniqueIndependentSources} independent group(s)
                  </span>
                </div>
                <div className="divide-y divide-slate-100">
                  {activeConclusion.supportingEvidence.map((ev) => {
                    const fresh = assessSourceFreshness(ev.dateStr);
                    return (
                      <div key={ev.id} className="p-3.5 text-xs space-y-1">
                        <div className="flex items-start justify-between gap-2">
                          <p className="font-medium text-slate-900">{ev.label}</p>
                          <button
                            type="button"
                            onClick={() => handleRemoveEvidence('supporting', ev.id)}
                            aria-label={`Remove supporting evidence ${ev.label}`}
                            className="p-0.5 text-slate-400 hover:text-red-600 shrink-0"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-slate-500">
                          <span>Rel: {ev.reliability}</span>
                          <span>{ev.evidenceClass}</span>
                          <span>
                            {fresh.label} ({ev.dateStr})
                          </span>
                          <span>Group: {ev.independentGroup}</span>
                        </div>
                      </div>
                    );
                  })}
                  {activeConclusion.supportingEvidence.length === 0 && (
                    <p className="p-4 text-xs text-slate-400">
                      No supporting evidence linked yet.
                    </p>
                  )}
                </div>
              </div>

              {/* Contradictory Evidence */}
              <div className="border border-rose-200 rounded-lg bg-white overflow-hidden">
                <div className="px-4 py-2.5 bg-rose-50 border-b border-rose-200 flex items-center justify-between">
                  <span className="text-xs font-semibold text-rose-950 flex items-center gap-1.5">
                    <ShieldAlert className="h-3.5 w-3.5 text-rose-700" />
                    Contradictory Evidence ({activeConclusion.contradictoryEvidence.length})
                  </span>
                  <span className="text-[11px] font-mono text-rose-800">
                    Disconfirming Trail
                  </span>
                </div>
                <div className="divide-y divide-slate-100">
                  {activeConclusion.contradictoryEvidence.map((ev) => {
                    const fresh = assessSourceFreshness(ev.dateStr);
                    return (
                      <div key={ev.id} className="p-3.5 text-xs space-y-1">
                        <div className="flex items-start justify-between gap-2">
                          <p className="font-medium text-slate-900">{ev.label}</p>
                          <button
                            type="button"
                            onClick={() => handleRemoveEvidence('contradictory', ev.id)}
                            aria-label={`Remove contradictory evidence ${ev.label}`}
                            className="p-0.5 text-slate-400 hover:text-red-600 shrink-0"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-slate-500">
                          <span>Rel: {ev.reliability}</span>
                          <span>{ev.evidenceClass}</span>
                          <span>
                            {fresh.label} ({ev.dateStr})
                          </span>
                          <span>Group: {ev.independentGroup}</span>
                        </div>
                      </div>
                    );
                  })}
                  {activeConclusion.contradictoryEvidence.length === 0 && (
                    <p className="p-4 text-xs text-slate-400">
                      No contradictory items recorded — actively search for disconfirming facts.
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* Link New Supporting / Contradictory Evidence */}
            <form
              onSubmit={handleLinkEvidence}
              className="p-4 rounded-lg bg-[#F8F9FA] border border-[#E2E6EA] space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="font-display text-xs font-semibold uppercase tracking-wider text-slate-700">
                  Connect Evidence to Conclusion
                </h4>
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setEvPolarity('supporting')}
                    className={`px-2.5 py-1 rounded border font-medium ${
                      evPolarity === 'supporting'
                        ? 'bg-emerald-700 text-white border-emerald-700'
                        : 'bg-white text-slate-600 border-[#E2E6EA]'
                    }`}
                  >
                    + Supporting
                  </button>
                  <button
                    type="button"
                    onClick={() => setEvPolarity('contradictory')}
                    className={`px-2.5 py-1 rounded border font-medium ${
                      evPolarity === 'contradictory'
                        ? 'bg-rose-700 text-white border-rose-700'
                        : 'bg-white text-slate-600 border-[#E2E6EA]'
                    }`}
                  >
                    + Contradictory
                  </button>
                </div>
              </div>

              <AiAutofillBar
                kind="evidence_link"
                placeholder="Paste raw evidence note or report snippet to auto-classify & grade..."
                seedPrompt={evLabel}
                context={activeConclusion.title}
                onNotify={onNotify}
                onFill={(f) => {
                  if (typeof f.label === 'string') setEvLabel(f.label);
                  if (typeof f.evidenceClass === 'string') {
                    setEvClass(normalizeEvidenceClass(f.evidenceClass));
                  }
                  if (typeof f.reliability === 'string' && RELIABILITY_OPTIONS.includes(f.reliability as SourceReliability)) {
                    setEvReliability(f.reliability as SourceReliability);
                  }
                  if (typeof f.independentGroup === 'string') setEvGroup(f.independentGroup);
                  if (typeof f.sourceRef === 'string') setEvRef(f.sourceRef);
                }}
              />

              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                <select
                  value={evSourceChoice}
                  onChange={(e) => handleSourcePresetChange(e.target.value)}
                  aria-label="Pick existing workspace record or custom"
                  className="text-xs bg-white border border-[#E2E6EA] rounded px-2.5 py-2"
                >
                  <option value="custom">Custom / Manual Evidence</option>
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
                  {alerts.map((a) => (
                    <option key={a.id} value={`alt:${a.id}`}>
                      Alert: {a.title}
                    </option>
                  ))}
                  {pins.map((p) => (
                    <option key={p.id} value={`pin:${p.id}`}>
                      GEOINT Pin: {p.title}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  value={evLabel}
                  onChange={(e) => setEvLabel(e.target.value)}
                  placeholder="Evidence summary / claim..."
                  aria-label="Linked evidence statement"
                  className="md:col-span-2 text-xs bg-white border border-[#E2E6EA] rounded px-3 py-2"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
                <select
                  value={evClass}
                  onChange={(e) => setEvClass(e.target.value as EvidenceClass)}
                  aria-label="Evidence classification"
                  className="text-xs bg-white border border-[#E2E6EA] rounded px-2 py-2"
                >
                  {EVIDENCE_CLASSES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <select
                  value={evReliability}
                  onChange={(e) => setEvReliability(e.target.value as SourceReliability)}
                  aria-label="Source reliability"
                  className="text-xs font-mono bg-white border border-[#E2E6EA] rounded px-2 py-2"
                >
                  {RELIABILITY_OPTIONS.map((r) => (
                    <option key={r} value={r}>
                      Reliability: {r}
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  value={evDate}
                  onChange={(e) => setEvDate(e.target.value)}
                  aria-label="Information date"
                  className="text-xs font-mono bg-white border border-[#E2E6EA] rounded px-2.5 py-2"
                />
                <input
                  type="text"
                  value={evGroup}
                  onChange={(e) => setEvGroup(e.target.value)}
                  placeholder="Independent source group..."
                  aria-label="Independent source group"
                  className="text-xs bg-white border border-[#E2E6EA] rounded px-3 py-2"
                />
                <button
                  type="submit"
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-xs font-medium"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Link Item
                </button>
              </div>
            </form>

            {/* Analyst Assumptions & Disconfirming Indicators */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="border border-[#E2E6EA] rounded-lg p-4 space-y-3 bg-white">
                <div className="flex items-center justify-between gap-2">
                  <h4 className="font-display text-xs font-semibold uppercase tracking-wider text-slate-800">
                    Explicit Analyst Assumptions ({activeConclusion.assumptions.length})
                  </h4>
                  <button
                    type="button"
                    disabled={aiRedTeamLoading}
                    onClick={() => void handleRunAiRedTeam(true)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[#0F4C5C]/30 text-[#0F4C5C] hover:bg-[#0F4C5C]/5 text-[11px] font-medium disabled:opacity-50"
                  >
                    {aiRedTeamLoading ? (
                      <Loader2 className="h-3 w-3 animate-spin" />
                    ) : (
                      <Sparkles className="h-3 w-3" />
                    )}
                    AI Audit &amp; Suggest
                  </button>
                </div>
                <ul className="space-y-1.5 text-xs text-slate-700">
                  {activeConclusion.assumptions.map((a, idx) => (
                    <li
                      key={idx}
                      className="flex items-start justify-between gap-2 pb-1.5 border-b border-slate-100 last:border-b-0"
                    >
                      <span>• {a}</span>
                      <button
                        type="button"
                        onClick={() =>
                          onSaveConclusion({
                            ...activeConclusion,
                            updatedAt: todayStr(),
                            assumptions: activeConclusion.assumptions.filter((_, i) => i !== idx),
                          })
                        }
                        aria-label="Remove assumption"
                        className="text-slate-400 hover:text-red-600 shrink-0"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </li>
                  ))}
                  {activeConclusion.assumptions.length === 0 && (
                    <li className="text-slate-400">No explicit assumptions listed.</li>
                  )}
                </ul>
                <form onSubmit={handleAddAssumption} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={assumptionDraft}
                    onChange={(e) => setAssumptionDraft(e.target.value)}
                    placeholder="Add keystone assumption..."
                    aria-label="Add analyst assumption"
                    className="flex-1 text-xs border border-[#E2E6EA] rounded px-2.5 py-1.5"
                  />
                  <button
                    type="submit"
                    className="px-3 py-1.5 rounded bg-slate-900 text-white text-xs font-medium"
                  >
                    Add
                  </button>
                </form>
              </div>

              <div className="border border-[#E2E6EA] rounded-lg p-4 space-y-3 bg-white">
                <h4 className="font-display text-xs font-semibold uppercase tracking-wider text-slate-800">
                  What Would Change Our Mind? ({activeConclusion.disconfirmingIndicators.length})
                </h4>
                <ul className="space-y-1.5 text-xs text-slate-700">
                  {activeConclusion.disconfirmingIndicators.map((ind, idx) => (
                    <li
                      key={idx}
                      className="flex items-start justify-between gap-2 pb-1.5 border-b border-slate-100 last:border-b-0"
                    >
                      <span>• {ind}</span>
                      <button
                        type="button"
                        onClick={() =>
                          onSaveConclusion({
                            ...activeConclusion,
                            updatedAt: todayStr(),
                            disconfirmingIndicators:
                              activeConclusion.disconfirmingIndicators.filter((_, i) => i !== idx),
                          })
                        }
                        aria-label="Remove disconfirming indicator"
                        className="text-slate-400 hover:text-red-600 shrink-0"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </li>
                  ))}
                  {activeConclusion.disconfirmingIndicators.length === 0 && (
                    <li className="text-slate-400">No disconfirming triggers defined.</li>
                  )}
                </ul>
                <form onSubmit={handleAddIndicator} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={indicatorDraft}
                    onChange={(e) => setIndicatorDraft(e.target.value)}
                    placeholder="Add falsification / reversal trigger..."
                    aria-label="Add disconfirming indicator"
                    className="flex-1 text-xs border border-[#E2E6EA] rounded px-2.5 py-1.5"
                  />
                  <button
                    type="submit"
                    className="px-3 py-1.5 rounded bg-slate-900 text-white text-xs font-medium"
                  >
                    Add
                  </button>
                </form>
              </div>
            </div>

            {/* Automated Archive Contradiction Check */}
            {rigor.matchedContradictions.length > 0 && (
              <div className="p-4 rounded-lg bg-amber-50/80 border border-amber-200 space-y-2 text-xs">
                <p className="font-semibold text-amber-950 flex items-center gap-1.5">
                  <AlertTriangle className="h-4 w-4 text-amber-700" />
                  Automated Contradiction Scan Across Linked Research Archive ({rigor.matchedContradictions.length})
                </p>
                <div className="space-y-1.5">
                  {rigor.matchedContradictions.slice(0, 3).map((mc) => (
                    <div
                      key={`${mc.itemAId}-${mc.itemBId}`}
                      className="p-2.5 rounded bg-white border border-amber-200/80 text-slate-800"
                    >
                      <span className="font-semibold text-amber-900">
                        [{mc.severity}] {mc.itemATitle} ↔ {mc.itemBTitle}:
                      </span>{' '}
                      {mc.reason}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Red-Team Review of Analytical Conclusions */}
            <div className="border border-[#E2E6EA] rounded-lg p-5 space-y-4 bg-[#0B1220] text-white">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-semibold flex items-center gap-2">
                    <ShieldAlert className="h-4 w-4 text-amber-400" />
                    Red-Team Review &amp; Devil&apos;s Advocate Challenge Log
                  </h3>
                  <p className="text-xs text-slate-300 mt-0.5">
                    Stress-test conclusions against weakest assumptions and adversarial alternative explanations before publishing.
                  </p>
                </div>
                <span className="font-mono text-xs text-amber-300">
                  {rigor.openRedTeamCount} Open Challenge(s)
                </span>
              </div>

              {activeConclusion.redTeamReviews.length > 0 && (
                <div className="space-y-3">
                  {activeConclusion.redTeamReviews.map((rt) => (
                    <div
                      key={rt.id}
                      className="p-4 rounded-lg bg-slate-900 border border-white/10 space-y-2 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="font-mono text-[11px] text-slate-300">
                          <span className="font-semibold text-white">{rt.reviewer}</span> ·{' '}
                          {rt.createdAt} · Status:{' '}
                          <span
                            className={
                              rt.status === 'Open'
                                ? 'text-amber-300 font-semibold'
                                : 'text-emerald-300 font-semibold'
                            }
                          >
                            {rt.status}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleUpdateRedTeamStatus(rt.id, 'Addressed')}
                            className="px-2 py-0.5 rounded border border-emerald-400/40 text-emerald-200 hover:bg-emerald-500/20 text-[11px]"
                          >
                            Mark Addressed
                          </button>
                          <button
                            type="button"
                            onClick={() => handleUpdateRedTeamStatus(rt.id, 'Revised')}
                            className="px-2 py-0.5 rounded border border-sky-400/40 text-sky-200 hover:bg-sky-500/20 text-[11px]"
                          >
                            Revised
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteRedTeam(rt.id)}
                            aria-label="Delete Red-Team challenge"
                            className="p-1 text-slate-400 hover:text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                      <p className="text-slate-100 leading-relaxed">{rt.critique}</p>
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-2 pt-1 text-[11px] text-slate-300">
                        <div>
                          <span className="text-amber-300 font-semibold block">Weakest Assumption</span>
                          {rt.weakestAssumption}
                        </div>
                        <div>
                          <span className="text-[#6FD0DF] font-semibold block">Alternative Hypothesis</span>
                          {rt.alternativeHypothesis}
                        </div>
                        <div>
                          <span className="text-rose-300 font-semibold block">Disconfirming Trigger</span>
                          {rt.disconfirmingTrigger}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <form
                onSubmit={handleAddRedTeam}
                className="p-4 rounded-lg bg-slate-900/70 border border-white/10 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-white">Submit Adversarial Red-Team Critique</p>
                  <button
                    type="button"
                    disabled={aiRedTeamLoading}
                    onClick={() => void handleRunAiRedTeam(false)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-amber-400/40 bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 text-[11px] font-medium disabled:opacity-50"
                  >
                    {aiRedTeamLoading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    AI Draft Red-Team Challenge
                  </button>
                </div>
                {aiRedTeamError && (
                  <p role="alert" className="text-xs text-rose-200 bg-rose-950/60 border border-rose-400/30 rounded px-2.5 py-1.5">
                    {aiRedTeamError}
                  </p>
                )}
                <textarea
                  rows={2}
                  required
                  value={rtCritique}
                  onChange={(e) => setRtCritique(e.target.value)}
                  placeholder="Where could this conclusion be wrong or suffer confirmation bias?"
                  aria-label="Red-Team critique"
                  className="w-full text-xs bg-slate-950 text-white placeholder:text-slate-400 border border-white/15 rounded px-3 py-2"
                />
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                  <input
                    type="text"
                    value={rtWeakest}
                    onChange={(e) => setRtWeakest(e.target.value)}
                    placeholder="Weakest assumption targeted..."
                    aria-label="Weakest assumption"
                    className="text-xs bg-slate-950 text-white placeholder:text-slate-400 border border-white/15 rounded px-3 py-2"
                  />
                  <input
                    type="text"
                    value={rtAlt}
                    onChange={(e) => setRtAlt(e.target.value)}
                    placeholder="Plausible alternative hypothesis..."
                    aria-label="Alternative hypothesis"
                    className="text-xs bg-slate-950 text-white placeholder:text-slate-400 border border-white/15 rounded px-3 py-2"
                  />
                  <input
                    type="text"
                    value={rtTrigger}
                    onChange={(e) => setRtTrigger(e.target.value)}
                    placeholder="Trigger that falsifies conclusion..."
                    aria-label="Disconfirming trigger"
                    className="text-xs bg-slate-950 text-white placeholder:text-slate-400 border border-white/15 rounded px-3 py-2"
                  />
                </div>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded bg-amber-500 hover:bg-amber-400 text-[#0B1220] text-xs font-semibold"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Log Red-Team Challenge
                </button>
              </form>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
