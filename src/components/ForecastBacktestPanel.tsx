import { useMemo, useState } from 'react';
import { BarChart3, CheckCircle2, Plus, Trash2, XCircle } from 'lucide-react';
import type { CountryProfile, ForecastBacktestOutcome, ForecastBacktestRecord } from '../types/intel';
import { computeBacktestMetrics } from '../utils/stage2Engine';
import { nowIstDate } from '../utils/time';
import { AiAutofillBar } from './AiAutofillBar';

interface ForecastBacktestPanelProps {
  records: ForecastBacktestRecord[];
  countries: CountryProfile[];
  onAddBacktest: (record: Omit<ForecastBacktestRecord, 'id'>) => void;
  onResolveBacktest: (id: string, outcome: ForecastBacktestOutcome, actualNotes?: string) => void;
  onDeleteBacktest: (id: string) => void;
}

export function ForecastBacktestPanel({
  records,
  countries,
  onAddBacktest,
  onResolveBacktest,
  onDeleteBacktest,
}: ForecastBacktestPanelProps) {
  const [question, setQuestion] = useState('');
  const [countryId, setCountryId] = useState(countries[0]?.id ?? '');
  const [horizon, setHorizon] = useState('60 Days');
  const [predictedPct, setPredictedPct] = useState('65');
  const [rangeLow, setRangeLow] = useState('50');
  const [rangeHigh, setRangeHigh] = useState('80');
  const [resolutionNotes, setResolutionNotes] = useState<Record<string, string>>({});

  const summary = useMemo(() => computeBacktestMetrics(records), [records]);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim()) return;
    const pred = Math.min(99, Math.max(1, Number(predictedPct) || 50));
    const low = Math.min(pred, Math.max(1, Number(rangeLow) || Math.max(5, pred - 15)));
    const high = Math.max(pred, Math.min(99, Number(rangeHigh) || Math.min(95, pred + 15)));
    onAddBacktest({
      question: question.trim(),
      countryId: countryId || undefined,
      horizon: horizon.trim() || '60 Days',
      forecastDate: nowIstDate(),
      predictedPct: pred,
      rangeLow: low,
      rangeHigh: high,
      outcome: 'Pending',
    });
    setQuestion('');
  };

  const getCountryName = (id?: string) =>
    countries.find((c) => c.id === id)?.name ?? 'Global';

  return (
    <div className="bg-white border border-[#E2E6EA] rounded-lg p-5 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900 flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-[#0F4C5C]" />
            Forecast Backtesting &amp; Calibration Scoring (Brier Score)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Track point probabilities with uncertainty bands over time, resolve outcomes once horizons close, and measure calibration error and Brier accuracy (0.000 = perfect).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs font-mono">
          <div className="px-3 py-1.5 rounded bg-[#F8F9FA] border border-[#E2E6EA]">
            <span className="text-slate-500">Brier Score: </span>
            <span className="font-bold text-[#0F4C5C] tabular-nums">
              {summary.brierScore !== null ? summary.brierScore.toFixed(3) : '—'}
            </span>
          </div>
          <div className="px-3 py-1.5 rounded bg-[#F8F9FA] border border-[#E2E6EA]">
            <span className="text-slate-500">Hit Rate: </span>
            <span className="font-bold text-slate-900 tabular-nums">
              {summary.hitRatePct !== null ? `${summary.hitRatePct}%` : '—'}
            </span>
          </div>
          <div className="px-3 py-1.5 rounded bg-[#F8F9FA] border border-[#E2E6EA]">
            <span className="text-slate-500">Resolved: </span>
            <span className="font-bold text-slate-900 tabular-nums">
              {summary.resolvedCount}/{summary.totalCount}
            </span>
          </div>
        </div>
      </div>

      {/* Calibration Buckets & Inline SVG Calibration Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-center">
        <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-3 gap-3">
          {summary.calibrationBuckets.map((b) => (
            <div
              key={b.label}
              className="p-3.5 rounded-lg bg-[#F8F9FA] border border-[#E2E6EA] space-y-1.5 text-xs"
            >
              <p className="font-semibold text-slate-900">{b.label}</p>
              <p className="text-[11px] font-mono text-slate-500">
                Samples: {b.count}
              </p>
              <div className="flex items-center justify-between pt-1 border-t border-slate-200/70">
                <span className="text-slate-600">Mean Forecast</span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">
                  {b.count > 0 ? `${b.avgPredictedPct}%` : '—'}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-600">Actual Outcome</span>
                <span className="font-mono font-semibold text-[#0F4C5C] tabular-nums">
                  {b.count > 0 ? `${b.actualOutcomePct}%` : '—'}
                </span>
              </div>
            </div>
          ))}
        </div>

        <div className="p-3.5 rounded-lg border border-[#E2E6EA] bg-[#F8F9FA] flex flex-col items-center">
          <span className="text-[11px] font-mono uppercase tracking-wider text-slate-500 mb-1">
            Calibration Curve (Predicted vs Observed)
          </span>
          <svg
            viewBox="0 0 220 120"
            className="w-full max-w-[240px] h-28"
            role="img"
            aria-label="Forecast calibration curve comparing predicted probabilities to actual outcomes"
          >
            <line x1="25" y1="100" x2="205" y2="100" stroke="#CBD5E1" strokeWidth="1" />
            <line x1="25" y1="10" x2="25" y2="100" stroke="#CBD5E1" strokeWidth="1" />
            {/* Perfect calibration dashed diagonal */}
            <line
              x1="25"
              y1="100"
              x2="205"
              y2="10"
              stroke="#94A3B8"
              strokeDasharray="4 3"
              strokeWidth="1.2"
            />
            {summary.calibrationBuckets
              .filter((b) => b.count > 0)
              .map((b) => {
                const cx = 25 + (b.avgPredictedPct / 100) * 180;
                const cy = 100 - (b.actualOutcomePct / 100) * 90;
                return (
                  <g key={b.label}>
                    <circle cx={cx} cy={cy} r="5" fill="#0F4C5C" />
                    <text
                      x={cx}
                      y={Math.max(14, cy - 8)}
                      textAnchor="middle"
                      fontSize="8"
                      fill="#0F172A"
                      fontFamily="monospace"
                    >
                      {b.actualOutcomePct}%
                    </text>
                  </g>
                );
              })}
          </svg>
        </div>
      </div>

      {/* AI Forecast Question Structurer */}
      <AiAutofillBar
        kind="backtest"
        placeholder="Describe forecast idea (e.g. Red Sea freight spikes or Bhutan hydro imports)..."
        seedPrompt={question}
        context={getCountryName(countryId)}
        onFill={(f) => {
          if (typeof f.question === 'string') setQuestion(f.question);
          if (typeof f.horizon === 'string') setHorizon(f.horizon);
          if (typeof f.predictedPct === 'number') {
            setPredictedPct(String(Math.min(99, Math.max(1, Math.round(f.predictedPct)))));
          }
          if (typeof f.rangeLow === 'number') {
            setRangeLow(String(Math.min(99, Math.max(1, Math.round(f.rangeLow)))));
          }
          if (typeof f.rangeHigh === 'number') {
            setRangeHigh(String(Math.min(99, Math.max(1, Math.round(f.rangeHigh)))));
          }
        }}
      />

      {/* Add Backtestable Forecast Form */}
      <form
        onSubmit={handleAdd}
        className="p-4 rounded-lg bg-[#F8F9FA] border border-[#E2E6EA] grid grid-cols-1 md:grid-cols-6 gap-2.5 items-end"
      >
        <div className="md:col-span-2">
          <label className="block text-[11px] text-slate-600 mb-1">Forecast Question (Binary / Time-Bound)</label>
          <input
            type="text"
            required
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="e.g. LNG spot freight spreads exceed $90k/day before Mar 31"
            aria-label="New backtest forecast question"
            className="w-full text-xs bg-white border border-[#E2E6EA] rounded px-3 py-2"
          />
        </div>
        <div>
          <label className="block text-[11px] text-slate-600 mb-1">Country</label>
          <select
            value={countryId}
            onChange={(e) => setCountryId(e.target.value)}
            aria-label="Backtest country"
            className="w-full text-xs bg-white border border-[#E2E6EA] rounded px-2.5 py-2"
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
          <label className="block text-[11px] text-slate-600 mb-1">Horizon</label>
          <input
            type="text"
            value={horizon}
            onChange={(e) => setHorizon(e.target.value)}
            aria-label="Backtest horizon"
            className="w-full text-xs bg-white border border-[#E2E6EA] rounded px-2.5 py-2"
          />
        </div>
        <div>
          <label className="block text-[11px] text-slate-600 mb-1">Prob % (Low–High)</label>
          <div className="flex items-center gap-1">
            <input
              type="number"
              min={1}
              max={99}
              value={predictedPct}
              onChange={(e) => setPredictedPct(e.target.value)}
              aria-label="Predicted probability percent"
              className="w-14 font-mono text-xs bg-white border border-[#E2E6EA] rounded px-2 py-2"
            />
            <input
              type="number"
              min={1}
              max={99}
              value={rangeLow}
              onChange={(e) => setRangeLow(e.target.value)}
              aria-label="Uncertainty range low"
              className="w-12 font-mono text-xs bg-white border border-[#E2E6EA] rounded px-1.5 py-2"
            />
            <input
              type="number"
              min={1}
              max={99}
              value={rangeHigh}
              onChange={(e) => setRangeHigh(e.target.value)}
              aria-label="Uncertainty range high"
              className="w-12 font-mono text-xs bg-white border border-[#E2E6EA] rounded px-1.5 py-2"
            />
          </div>
        </div>
        <button
          type="submit"
          className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-xs font-medium"
        >
          <Plus className="h-3.5 w-3.5" />
          Log Forecast
        </button>
      </form>

      {/* Forecast Ledger */}
      <div className="overflow-x-auto border border-[#E2E6EA] rounded-lg">
        <table className="w-full text-left border-collapse min-w-[760px]">
          <thead>
            <tr className="bg-[#F8F9FA] border-b border-[#E2E6EA] text-xs font-medium text-slate-500">
              <th className="py-2.5 px-4">Forecast Question</th>
              <th className="py-2.5 px-3">Country · Horizon</th>
              <th className="py-2.5 px-3">Prediction (Band)</th>
              <th className="py-2.5 px-3">Outcome &amp; Resolution</th>
              <th className="py-2.5 px-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E2E6EA] text-xs">
            {records.map((rec) => {
              const p = Math.min(1, Math.max(0, rec.predictedPct / 100));
              const brier =
                rec.outcome === 'Pending'
                  ? null
                  : Math.pow(p - (rec.outcome === 'Occurred' ? 1 : 0), 2);
              return (
                <tr key={rec.id} className="hover:bg-slate-50/70">
                  <td className="py-3 px-4">
                    <p className="font-semibold text-slate-900">{rec.question}</p>
                    <p className="text-[11px] font-mono text-slate-500 mt-0.5">
                      Issued {rec.forecastDate}
                      {rec.actualNotes ? ` · ${rec.actualNotes}` : ''}
                    </p>
                  </td>
                  <td className="py-3 px-3 text-slate-700 whitespace-nowrap">
                    {getCountryName(rec.countryId)} · {rec.horizon}
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums whitespace-nowrap">
                    <span className="font-semibold text-[#0F4C5C]">{rec.predictedPct}%</span>
                    {rec.rangeLow !== undefined && rec.rangeHigh !== undefined && (
                      <span className="text-slate-500 ml-1">
                        ({rec.rangeLow}–{rec.rangeHigh}%)
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-3">
                    {rec.outcome === 'Pending' ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <input
                          type="text"
                          value={resolutionNotes[rec.id] ?? ''}
                          onChange={(e) =>
                            setResolutionNotes((prev) => ({ ...prev, [rec.id]: e.target.value }))
                          }
                          placeholder="Resolution note..."
                          aria-label={`Resolution note for ${rec.question}`}
                          className="text-[11px] border border-[#E2E6EA] rounded px-2 py-1 w-36"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            onResolveBacktest(rec.id, 'Occurred', resolutionNotes[rec.id])
                          }
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-medium"
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          Occurred
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onResolveBacktest(rec.id, 'Did Not Occur', resolutionNotes[rec.id])
                          }
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-700 hover:bg-slate-800 text-white text-[11px] font-medium"
                        >
                          <XCircle className="h-3 w-3" />
                          Did Not Occur
                        </button>
                      </div>
                    ) : (
                      <div className="font-mono text-[11px]">
                        <span
                          className={`font-semibold ${
                            rec.outcome === 'Occurred' ? 'text-emerald-700' : 'text-slate-700'
                          }`}
                        >
                          {rec.outcome}
                        </span>
                        {brier !== null && (
                          <span className="text-slate-500 ml-2">
                            (Brier {brier.toFixed(3)})
                          </span>
                        )}
                      </div>
                    )}
                  </td>
                  <td className="py-3 px-3 text-right">
                    <button
                      type="button"
                      onClick={() => onDeleteBacktest(rec.id)}
                      aria-label={`Delete forecast ${rec.question}`}
                      className="p-1 text-slate-400 hover:text-red-600 rounded"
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
  );
}
