import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import {
  WARNING_CATEGORIES,
  type CountryProfile,
  type IndicatorAlert,
  type SourceReliability,
  type WarningCategory,
  type WarningStatus,
} from '../types/intel';
import { inferWarningCategory } from '../utils/intelEngines';
import { nowIstDate } from '../utils/time';
import { AiAutofillBar } from './AiAutofillBar';

interface EarlyWarningViewProps {
  alerts: IndicatorAlert[];
  countries: CountryProfile[];
  onAddAlert: (alert: Omit<IndicatorAlert, 'id'>) => void;
  onUpdateAlertStatus: (alertId: string, status: WarningStatus) => void;
  onDeleteAlert: (alertId: string) => void;
  onSelectCountry: (countryId: string) => void;
  onNotify: (msg: string) => void;
}

const RELIABILITY_OPTIONS: Array<{ code: SourceReliability; label: string }> = [
  { code: 'A', label: 'A — Completely reliable' },
  { code: 'B', label: 'B — Usually reliable' },
  { code: 'C', label: 'C — Fairly reliable' },
  { code: 'D', label: 'D — Not usually reliable' },
  { code: 'E', label: 'E — Unreliable' },
  { code: 'F', label: 'F — Cannot be judged' },
];

const STATUS_STYLES: Record<WarningStatus, string> = {
  Open: 'bg-amber-50 text-amber-800 border-amber-200',
  Escalated: 'bg-red-50 text-red-800 border-red-200',
  Acknowledged: 'bg-slate-100 text-slate-700 border-slate-200',
  Resolved: 'bg-emerald-50 text-emerald-800 border-emerald-200',
};

const SEVERITY_STYLES: Record<IndicatorAlert['severity'], string> = {
  High: 'bg-red-600 text-white',
  Elevated: 'bg-amber-500 text-white',
  Info: 'bg-slate-500 text-white',
};

export function EarlyWarningView({
  alerts,
  countries,
  onAddAlert,
  onUpdateAlertStatus,
  onDeleteAlert,
  onSelectCountry,
  onNotify,
}: EarlyWarningViewProps) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [severityFilter, setSeverityFilter] = useState<string>('all');
  const [showAdd, setShowAdd] = useState(false);

  const [countryId, setCountryId] = useState(countries[0]?.id ?? '');
  const [category, setCategory] = useState<WarningCategory>('Economic deterioration');
  const [severity, setSeverity] = useState<IndicatorAlert['severity']>('Elevated');
  const [indicator, setIndicator] = useState('');
  const [title, setTitle] = useState('');
  const [changeNote, setChangeNote] = useState('');
  const [sourceReported, setSourceReported] = useState('');
  const [sourceReliability, setSourceReliability] = useState<SourceReliability>('B');
  const [previousBaseline, setPreviousBaseline] = useState('');
  const [currentReading, setCurrentReading] = useState('');
  const [date, setDate] = useState(() => nowIstDate());

  const enrichedAlerts = useMemo(
    () =>
      alerts.map((a) => ({
        ...a,
        effectiveCategory: a.category ?? inferWarningCategory(a.indicator, a.title),
        effectiveStatus: a.status ?? (a.acknowledged ? 'Acknowledged' : 'Open'),
        effectiveReliability: a.sourceReliability ?? 'C',
      })),
    [alerts]
  );

  const counts = useMemo(() => {
    let high = 0;
    let open = 0;
    let escalated = 0;
    let resolved = 0;
    for (const a of enrichedAlerts) {
      if (a.severity === 'High' && a.effectiveStatus !== 'Resolved') high += 1;
      if (a.effectiveStatus === 'Open') open += 1;
      if (a.effectiveStatus === 'Escalated') escalated += 1;
      if (a.effectiveStatus === 'Resolved') resolved += 1;
    }
    return { high, open, escalated, resolved };
  }, [enrichedAlerts]);

  const categoryCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const c of WARNING_CATEGORIES) map[c] = 0;
    for (const a of enrichedAlerts) {
      if (a.effectiveStatus !== 'Resolved') {
        map[a.effectiveCategory] = (map[a.effectiveCategory] ?? 0) + 1;
      }
    }
    return map;
  }, [enrichedAlerts]);

  const filtered = enrichedAlerts.filter((a) => {
    if (categoryFilter !== 'all' && a.effectiveCategory !== categoryFilter) return false;
    if (statusFilter !== 'all' && a.effectiveStatus !== statusFilter) return false;
    if (severityFilter !== 'all' && a.severity !== severityFilter) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    const cName = countries.find((c) => c.id === a.countryId)?.name ?? '';
    return (
      a.title.toLowerCase().includes(q) ||
      a.indicator.toLowerCase().includes(q) ||
      a.changeNote.toLowerCase().includes(q) ||
      (a.sourceReported ?? '').toLowerCase().includes(q) ||
      cName.toLowerCase().includes(q)
    );
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !indicator.trim()) return;
    onAddAlert({
      countryId: countryId || countries[0]?.id || '',
      indicator: indicator.trim(),
      title: title.trim(),
      changeNote: changeNote.trim() || 'Significant deviation logged from public reporting.',
      severity,
      date,
      acknowledged: false,
      category,
      sourceReported: sourceReported.trim() || 'Public open-source feed',
      sourceReliability,
      previousBaseline: previousBaseline.trim() || 'Not recorded',
      currentReading: currentReading.trim() || 'Deviation flagged',
      status: 'Open',
    });
    setIndicator('');
    setTitle('');
    setChangeNote('');
    setSourceReported('');
    setPreviousBaseline('');
    setCurrentReading('');
    setShowAdd(false);
    onNotify(`Logged early warning: "${title.trim()}".`);
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#E2E6EA]">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="font-mono text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-red-50 text-red-800 border border-red-200">
              High Priority Watch
            </span>
          </div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#0F172A]">
            Strategic Warning &amp; Early Warning System
          </h1>
          <p className="text-sm text-slate-600 max-w-3xl">
            Monitor publicly available indicators and flag significant shifts across economic,
            trade, energy, maritime, political, policy, diplomatic, and natural disaster domains.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowAdd((v) => !v)}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-xs font-medium whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <Plus className="h-3.5 w-3.5" />
          Log Warning Alert
        </button>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E2E6EA] rounded-lg p-4">
          <p className="text-xs text-slate-500">Active High Severity</p>
          <p className="mt-1 font-mono text-2xl font-bold text-red-700 tabular-nums">{counts.high}</p>
        </div>
        <div className="bg-white border border-[#E2E6EA] rounded-lg p-4">
          <p className="text-xs text-slate-500">Open Alerts</p>
          <p className="mt-1 font-mono text-2xl font-bold text-amber-700 tabular-nums">{counts.open}</p>
        </div>
        <div className="bg-white border border-[#E2E6EA] rounded-lg p-4">
          <p className="text-xs text-slate-500">Escalated Watch</p>
          <p className="mt-1 font-mono text-2xl font-bold text-[#0F172A] tabular-nums">{counts.escalated}</p>
        </div>
        <div className="bg-white border border-[#E2E6EA] rounded-lg p-4">
          <p className="text-xs text-slate-500">Resolved</p>
          <p className="mt-1 font-mono text-2xl font-bold text-emerald-700 tabular-nums">{counts.resolved}</p>
        </div>
      </div>

      {/* 8-Domain Monitoring Matrix */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
        {WARNING_CATEGORIES.map((cat) => {
          const active = categoryFilter === cat;
          const cnt = categoryCounts[cat] ?? 0;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setCategoryFilter(active ? 'all' : cat)}
              className={`p-3 rounded-lg border text-left transition-colors ${
                active
                  ? 'border-[#0F4C5C] bg-[#0F4C5C]/8'
                  : 'border-[#E2E6EA] bg-white hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-slate-700 leading-tight">{cat}</span>
                <span
                  className={`font-mono text-xs font-bold tabular-nums ${
                    cnt > 0 ? 'text-amber-700' : 'text-slate-400'
                  }`}
                >
                  {cnt}
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Add Alert Form */}
      {showAdd && (
        <form
          onSubmit={handleSubmit}
          className="bg-white border border-[#E2E6EA] rounded-lg p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-slate-900 flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 text-[#0F4C5C]" />
              Record Structured Warning Alert
            </h2>
            <button
              type="button"
              onClick={() => setShowAdd(false)}
              aria-label="Close warning form"
              className="text-slate-400 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <AiAutofillBar
            kind="warning"
            placeholder="Describe signal (e.g. Container queue at Rotterdam rose 6 to 11 ships)..."
            seedPrompt={title || indicator}
            context={countries.find((c) => c.id === countryId)?.name}
            onNotify={onNotify}
            onFill={(f) => {
              if (typeof f.title === 'string') setTitle(f.title);
              if (typeof f.indicator === 'string') setIndicator(f.indicator);
              if (typeof f.category === 'string' && WARNING_CATEGORIES.includes(f.category as WarningCategory)) {
                setCategory(f.category as WarningCategory);
              }
              if (f.severity === 'High' || f.severity === 'Elevated' || f.severity === 'Info') {
                setSeverity(f.severity);
              }
              if (
                typeof f.sourceReliability === 'string' &&
                RELIABILITY_OPTIONS.some((o) => o.code === f.sourceReliability)
              ) {
                setSourceReliability(f.sourceReliability as SourceReliability);
              }
              if (typeof f.sourceReported === 'string') setSourceReported(f.sourceReported);
              if (typeof f.previousBaseline === 'string') setPreviousBaseline(f.previousBaseline);
              if (typeof f.currentReading === 'string') setCurrentReading(f.currentReading);
              if (typeof f.changeNote === 'string') setChangeNote(f.changeNote);
            }}
          />
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            <select
              value={countryId}
              onChange={(e) => setCountryId(e.target.value)}
              aria-label="Affected country"
              className="text-xs bg-white border border-[#E2E6EA] rounded-md px-2.5 py-2"
            >
              {countries.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.isoCode})
                </option>
              ))}
            </select>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as WarningCategory)}
              aria-label="Warning domain category"
              className="text-xs bg-white border border-[#E2E6EA] rounded-md px-2.5 py-2"
            >
              {WARNING_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select
              value={severity}
              onChange={(e) => setSeverity(e.target.value as IndicatorAlert['severity'])}
              aria-label="Severity"
              className="text-xs bg-white border border-[#E2E6EA] rounded-md px-2.5 py-2"
            >
              <option value="High">High Severity</option>
              <option value="Elevated">Elevated Severity</option>
              <option value="Info">Info Watch</option>
            </select>
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              aria-label="Observation date"
              className="text-xs font-mono border border-[#E2E6EA] rounded-md px-2.5 py-2"
            />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="What happened? (Alert headline)"
              aria-label="Alert headline"
              className="text-sm border border-[#E2E6EA] rounded-md px-3 py-2"
            />
            <input
              type="text"
              required
              value={indicator}
              onChange={(e) => setIndicator(e.target.value)}
              placeholder="Indicator monitored (e.g. Port dwell time, Hydro output)"
              aria-label="Indicator monitored"
              className="text-sm border border-[#E2E6EA] rounded-md px-3 py-2"
            />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            <input
              type="text"
              value={sourceReported}
              onChange={(e) => setSourceReported(e.target.value)}
              placeholder="Source reported (e.g. Port Authority)"
              aria-label="Source reported"
              className="text-xs border border-[#E2E6EA] rounded-md px-2.5 py-2"
            />
            <select
              value={sourceReliability}
              onChange={(e) => setSourceReliability(e.target.value as SourceReliability)}
              aria-label="Source reliability"
              className="text-xs bg-white border border-[#E2E6EA] rounded-md px-2.5 py-2"
            >
              {RELIABILITY_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.label}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={previousBaseline}
              onChange={(e) => setPreviousBaseline(e.target.value)}
              placeholder="Previous baseline (e.g. 2.1 days)"
              aria-label="Previous baseline"
              className="text-xs border border-[#E2E6EA] rounded-md px-2.5 py-2"
            />
            <input
              type="text"
              value={currentReading}
              onChange={(e) => setCurrentReading(e.target.value)}
              placeholder="Current reading (e.g. 4.8 days)"
              aria-label="Current reading"
              className="text-xs border border-[#E2E6EA] rounded-md px-2.5 py-2"
            />
          </div>
          <textarea
            rows={2}
            value={changeNote}
            onChange={(e) => setChangeNote(e.target.value)}
            placeholder="Analytical context: why this deviation matters and what to monitor next..."
            aria-label="Warning context note"
            className="w-full text-sm border border-[#E2E6EA] rounded-md px-3 py-2"
          />
          <button
            type="submit"
            className="px-4 py-2 rounded-md bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-xs font-medium"
          >
            Publish Warning Alert
          </button>
        </form>
      )}

      {/* Search & Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search warnings, indicators, sources, or countries..."
            aria-label="Search early warnings"
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-[#E2E6EA] rounded-lg"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter by status"
          className="text-xs bg-white border border-[#E2E6EA] rounded-lg px-3 py-2.5"
        >
          <option value="all">All statuses</option>
          <option value="Open">Open</option>
          <option value="Escalated">Escalated</option>
          <option value="Acknowledged">Acknowledged</option>
          <option value="Resolved">Resolved</option>
        </select>
        <select
          value={severityFilter}
          onChange={(e) => setSeverityFilter(e.target.value)}
          aria-label="Filter by severity"
          className="text-xs bg-white border border-[#E2E6EA] rounded-lg px-3 py-2.5"
        >
          <option value="all">All severities</option>
          <option value="High">High</option>
          <option value="Elevated">Elevated</option>
          <option value="Info">Info</option>
        </select>
        {categoryFilter !== 'all' && (
          <button
            type="button"
            onClick={() => setCategoryFilter('all')}
            className="text-xs text-[#0F4C5C] font-medium hover:underline"
          >
            Clear domain filter
          </button>
        )}
      </div>

      {/* Warning Ledger */}
      <div className="space-y-3">
        {filtered.map((a) => {
          const country = countries.find((c) => c.id === a.countryId);
          return (
            <article
              key={a.id}
              className="bg-white border border-[#E2E6EA] rounded-lg p-5 space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`font-mono text-[10px] font-bold uppercase px-2 py-0.5 rounded ${SEVERITY_STYLES[a.severity]}`}>
                      {a.severity}
                    </span>
                    <span className={`text-[11px] font-medium px-2 py-0.5 rounded border ${STATUS_STYLES[a.effectiveStatus]}`}>
                      {a.effectiveStatus}
                    </span>
                    <span className="text-[11px] font-medium text-[#0F4C5C]">
                      {a.effectiveCategory}
                    </span>
                    <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                      {a.date}
                    </span>
                  </div>
                  <h3 className="font-display text-base font-semibold text-slate-900">
                    {a.title}
                  </h3>
                  <p className="text-xs text-slate-600 leading-relaxed">{a.changeNote}</p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
                  {country && (
                    <button
                      type="button"
                      onClick={() => onSelectCountry(country.id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#E2E6EA] bg-[#F8F9FA] hover:bg-slate-100 text-[11px] font-medium text-slate-800"
                    >
                      {country.isoCode} · {country.name}
                      <ArrowUpRight className="h-3 w-3" />
                    </button>
                  )}
                  <select
                    value={a.effectiveStatus}
                    onChange={(e) => onUpdateAlertStatus(a.id, e.target.value as WarningStatus)}
                    aria-label={`Update status for ${a.title}`}
                    className="text-[11px] font-medium bg-white border border-[#E2E6EA] rounded px-2 py-1 text-slate-700"
                  >
                    <option value="Open">Open</option>
                    <option value="Escalated">Escalated</option>
                    <option value="Acknowledged">Acknowledged</option>
                    <option value="Resolved">Resolved</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => onDeleteAlert(a.id)}
                    aria-label={`Delete alert ${a.title}`}
                    className="p-1.5 text-slate-400 hover:text-red-600 rounded"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-[#E2E6EA] text-xs">
                <div>
                  <p className="text-[11px] text-slate-400">Indicator</p>
                  <p className="font-medium text-slate-800">{a.indicator}</p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-400">Source &amp; Reliability</p>
                  <p className="font-medium text-slate-800">
                    {a.sourceReported || 'Desk public monitor'}{' '}
                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 ml-1">
                      Admiralty {a.effectiveReliability}
                    </span>
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-400">Previous Baseline</p>
                  <p className="font-mono text-slate-700">{a.previousBaseline || 'Recorded in dossier'}</p>
                </div>
                <div>
                  <p className="text-[11px] text-slate-400">Current Reading</p>
                  <p className="font-mono font-semibold text-slate-900">
                    {a.currentReading || 'Shift flagged'}
                  </p>
                </div>
              </div>
            </article>
          );
        })}

        {filtered.length === 0 && (
          <div className="bg-white border border-[#E2E6EA] rounded-lg p-10 text-center space-y-2">
            {alerts.length === 0 ? (
              <>
                <CheckCircle2 className="h-6 w-6 text-emerald-600 mx-auto" />
                <p className="text-sm font-medium text-slate-800">No active early warning alerts.</p>
              </>
            ) : (
              <>
                <AlertTriangle className="h-6 w-6 text-slate-400 mx-auto" />
                <p className="text-sm text-slate-600">No warnings match the current filters.</p>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
