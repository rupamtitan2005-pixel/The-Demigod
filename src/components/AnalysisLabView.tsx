import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import {
  COUNTRY_PARAMETERS,
  type CountryProfile,
  type FrameworkCriterion,
  type FrameworkScoreRow,
  type PestleBoard,
  type RiskDependencyItem,
  type ScenarioModel,
  type SwotBoard,
} from '../types/intel';
import { computeWeightedScore } from '../utils/research';

interface AnalysisLabViewProps {
  countries: CountryProfile[];
  swotByCountry: Record<string, SwotBoard>;
  pestleByCountry: Record<string, PestleBoard>;
  riskDependencies: RiskDependencyItem[];
  scenarios: ScenarioModel[];
  frameworkCriteria: FrameworkCriterion[];
  frameworkScores: FrameworkScoreRow[];
  onUpdateSwot: (countryId: string, board: SwotBoard) => void;
  onUpdatePestle: (countryId: string, board: PestleBoard) => void;
  onAddRisk: (item: Omit<RiskDependencyItem, 'id'>) => void;
  onDeleteRisk: (id: string) => void;
  onAddScenario: (item: Omit<ScenarioModel, 'id'>) => void;
  onDeleteScenario: (id: string) => void;
  onUpdateCriterionWeight: (id: string, weight: number) => void;
  onUpdateFrameworkScore: (countryId: string, criterionId: string, score: number) => void;
  onAddCriterion: (label: string, weight: number) => void;
  onNotify: (msg: string) => void;
}

type LabTab = 'compare' | 'risk' | 'swot' | 'scenarios' | 'framework';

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
  countries,
  swotByCountry,
  pestleByCountry,
  riskDependencies,
  scenarios,
  frameworkCriteria,
  frameworkScores,
  onUpdateSwot,
  onUpdatePestle,
  onAddRisk,
  onDeleteRisk,
  onAddScenario,
  onDeleteScenario,
  onUpdateCriterionWeight,
  onUpdateFrameworkScore,
  onAddCriterion,
  onNotify,
}: AnalysisLabViewProps) {
  const [tab, setTab] = useState<LabTab>('compare');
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

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
      <div className="pb-5 border-b border-[#E2E6EA] space-y-1">
        <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F172A]">
          Strategic Analysis Laboratory
        </h1>
        <p className="text-sm text-slate-600">
          Structured comparative dossiers, risk and dependency tracking, SWOT / PESTLE boards,
          assumption-explicit scenario modeling, and transparent weighted scoring frameworks.
        </p>
      </div>

      <div
        role="tablist"
        aria-label="Analysis laboratory tools"
        className="inline-flex flex-wrap items-center gap-1 bg-[#EAECEF] p-1 rounded-lg"
      >
        {(
          [
            { id: 'compare', label: 'Country Compare' },
            { id: 'risk', label: `Risk & Dependency (${riskDependencies.length})` },
            { id: 'swot', label: 'SWOT & PESTLE' },
            { id: 'scenarios', label: `Scenario Simulator (${scenarios.length})` },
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
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {scenarios.map((scn) => (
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
                  <button
                    type="button"
                    onClick={() => onDeleteScenario(scn.id)}
                    aria-label={`Delete scenario ${scn.title}`}
                    className="p-1 text-slate-400 hover:text-red-600 rounded"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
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
              </article>
            ))}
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
                        <div className="text-slate-900 font-semibold">{crit.label}</div>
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
