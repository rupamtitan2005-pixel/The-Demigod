import { useState } from 'react';
import {
  Check,
  Compass,
  Copy,
  FileDown,
  Globe,
  Loader2,
  PhoneCall,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import {
  COUNTRY_PARAMETERS,
  EVIDENCE_CLASSES,
  type ConfidenceRating,
  type CountryParameterKey,
  type CountryProfile,
  type EvidenceClass,
  type IndicatorAlert,
  type MapPin,
  type RiskDependencyItem,
  type StatisticalIndicator,
  type TimelineEvent,
} from '../types/intel';
import { countByEvidenceClass } from '../utils/research';
import { computeCountryRiskProfile } from '../utils/analytics';
import { computeAdvancedCountryAssessment } from '../utils/intelEngines';
import {
  generateCountryBriefAi,
  synthesizeParameterAi,
  type CountryBriefResponse,
} from '../utils/ai';
import { InlineTranslateButton } from './InlineTranslateButton';
import { AiAutofillBar } from './AiAutofillBar';
import { AiDraftNotice } from './AiDraftNotice';
import { downloadReportPdf, type PdfReportSection } from '../utils/pdf';
import type { CommsHubContext } from './LiveCommsModal';
import {
  DonutArcGauge,
  RadarHexChart,
  SectionMasthead,
  WorldCoordinatePlot,
  buildCountryRadarAxes,
} from './ExecutiveGraphics';
import { EditorialPhotoBanner } from './EditorialPhotoBanner';
import { getCountryEditorialImage } from '../utils/editorialMedia';

interface CountryProfilesViewProps {
  countries: CountryProfile[];
  activeCountryId: string;
  timelineEvents: TimelineEvent[];
  riskDependencies?: RiskDependencyItem[];
  alerts?: IndicatorAlert[];
  pins?: MapPin[];
  onSelectCountry: (id: string) => void;
  onAddCountry: (data: {
    name: string;
    isoCode: string;
    region: string;
    capital: string;
    lat: number;
    lng: number;
    overview: string;
  }) => void;
  onUpdateCountry: (id: string, patch: Partial<CountryProfile>) => void;
  onUpdateParameter: (
    countryId: string,
    key: CountryParameterKey,
    patch: { notes?: string; evidenceClass?: EvidenceClass; sources?: string }
  ) => void;
  onAddIndicator: (countryId: string, ind: Omit<StatisticalIndicator, 'id'>) => void;
  onMergeLiveIndicators: (countryId: string, inds: Array<Omit<StatisticalIndicator, 'id'>>) => void;
  onDeleteIndicator: (countryId: string, indId: string) => void;
  onDeleteCountry: (countryId: string) => void;
  onJumpToMap: (lat: number, lng: number, label: string) => void;
  onLaunchInvestigation?: (countryId: string) => void;
  onOpenComms: (ctx: CommsHubContext) => void;
  onNotify: (msg: string) => void;
}

type DossierTab = 'parameters' | 'indicators' | 'risk' | 'dependencies' | 'compare' | 'timeline' | 'assessment';

const INDICATOR_CATEGORIES: StatisticalIndicator['category'][] = [
  'Economy',
  'Demographics',
  'Trade',
  'Energy',
  'Governance',
  'Environment',
];

export function CountryProfilesView({
  countries,
  activeCountryId,
  timelineEvents,
  riskDependencies = [],
  alerts = [],
  pins = [],
  onSelectCountry,
  onAddCountry,
  onUpdateCountry,
  onUpdateParameter,
  onAddIndicator,
  onMergeLiveIndicators,
  onDeleteIndicator,
  onDeleteCountry,
  onJumpToMap,
  onLaunchInvestigation,
  onOpenComms,
  onNotify,
}: CountryProfilesViewProps) {
  const [search, setSearch] = useState('');
  const [dossierTab, setDossierTab] = useState<DossierTab>('parameters');
  const [compareIds, setCompareIds] = useState<string[]>(() =>
    countries.slice(0, 3).map((c) => c.id)
  );
  const [expandedParam, setExpandedParam] = useState<CountryParameterKey | 'all'>('all');
  const [showNewForm, setShowNewForm] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);

  const [briefLoading, setBriefLoading] = useState(false);
  const [briefError, setBriefError] = useState<string | null>(null);
  const [briefResult, setBriefResult] = useState<CountryBriefResponse | null>(null);
  const [copiedBrief, setCopiedBrief] = useState(false);
  const [synthesizingKey, setSynthesizingKey] = useState<CountryParameterKey | null>(null);
  const [synthesizingAll, setSynthesizingAll] = useState(false);
  const [synthProgress, setSynthProgress] = useState<{ done: number; total: number } | null>(null);
  const [synthError, setSynthError] = useState<string | null>(null);
  const [lastSynthParam, setLastSynthParam] = useState<string | null>(null);

  const [newName, setNewName] = useState('');
  const [newIso, setNewIso] = useState('');
  const [newRegion, setNewRegion] = useState('');
  const [newCapital, setNewCapital] = useState('');
  const [newLat, setNewLat] = useState('');
  const [newLng, setNewLng] = useState('');
  const [newOverview, setNewOverview] = useState('');

  const [indCat, setIndCat] = useState<StatisticalIndicator['category']>('Economy');
  const [indLabel, setIndLabel] = useState('');
  const [indValue, setIndValue] = useState('');
  const [indUnit, setIndUnit] = useState('');
  const [indYear, setIndYear] = useState('2026');
  const [indSource, setIndSource] = useState('World Bank Open Data');

  const filtered = countries.filter((c) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      c.name.toLowerCase().includes(q) ||
      c.region.toLowerCase().includes(q) ||
      c.isoCode.toLowerCase().includes(q)
    );
  });

  const selected =
    countries.find((c) => c.id === activeCountryId) ?? filtered[0] ?? countries[0];

  const countryEvents = selected
    ? timelineEvents
        .filter((e) => e.countryId === selected.id)
        .sort((a, b) => b.date.localeCompare(a.date))
    : [];

  const paramEvidenceCounts = selected
    ? countByEvidenceClass(
        COUNTRY_PARAMETERS.map((p) => ({
          evidenceClass: selected.parameters[p.key].evidenceClass,
        }))
      )
    : null;

  const selectedRisk = selected
    ? computeCountryRiskProfile(selected, timelineEvents, riskDependencies)
    : null;

  const selectedAdvanced = selected
    ? computeAdvancedCountryAssessment(
        selected,
        countries,
        timelineEvents,
        riskDependencies,
        alerts,
        pins
      )
    : null;

  const toggleCompareId = (id: string) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) {
        return prev.length > 1 ? prev.filter((x) => x !== id) : prev;
      }
      return prev.length >= 4 ? [...prev.slice(1), id] : [...prev, id];
    });
  };

  const handleGenerateCountryBrief = async () => {
    if (!selected) return;
    setBriefLoading(true);
    setBriefError(null);
    try {
      const paramSummary = COUNTRY_PARAMETERS.slice(0, 8)
        .map((p) => {
          const entry = selected.parameters[p.key];
          return `${p.label} (${entry.evidenceClass}): ${entry.notes || 'No baseline notes'}`;
        })
        .join('\n');

      const res = await generateCountryBriefAi({
        countryName: selected.name,
        isoCode: selected.isoCode,
        region: selected.region,
        capital: selected.capital,
        existingOverview: selected.overview,
        parametersSummary: paramSummary,
      });

      setBriefResult(res);
      const combinedAssessment = `${res.strategicOutlook}\n\nKey Geopolitical Vulnerabilities:\n${res.geopoliticalVulnerabilities
        .map((v) => `• ${v}`)
        .join('\n')}\n\nCritical Infrastructure & Corridors:\n${res.criticalInfrastructure}\n\nDiplomatic & Security Posture:\n${
        res.diplomaticSecurityStance
      }\n\nEarly Warning Watchpoints:\n${res.keyWatchpoints.map((w) => `• ${w}`).join('\n')}\n\nAnalyst Confidence: ${
        res.analystConfidence
      } — ${res.confidenceRationale}`;

      onUpdateCountry(selected.id, {
        overview: selected.overview.trim() ? selected.overview : res.executiveSummary,
        analystAssessment: combinedAssessment,
      });
      onNotify(`In-depth AI country briefing generated and saved for ${selected.name}.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to generate country briefing.';
      setBriefError(msg);
      onNotify(`AI Briefing error: ${msg}`);
    } finally {
      setBriefLoading(false);
    }
  };

  const handleSynthesizeParameter = async (
    key: CountryParameterKey,
    label: string,
    opts?: { silent?: boolean }
  ): Promise<boolean> => {
    if (!selected) return false;
    setSynthesizingKey(key);
    setSynthError(null);
    try {
      const current = selected.parameters[key];
      const res = await synthesizeParameterAi({
        countryName: selected.name,
        isoCode: selected.isoCode,
        region: selected.region,
        capital: selected.capital,
        parameterKey: key,
        parameterLabel: label,
        existingNotes: current.notes,
        existingSources: current.sources,
        overview: selected.overview,
      });
      onUpdateParameter(selected.id, key, {
        notes: res.notes,
        evidenceClass: res.evidenceClass,
        sources: res.sources,
      });
      setLastSynthParam(`${selected.name} — ${label}`);
      if (!opts?.silent) {
        onNotify(`AI drafted "${label}" for ${selected.name} (Pending Human Review).`);
      }
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : `Failed to synthesize ${label}.`;
      setSynthError(msg);
      if (!opts?.silent) {
        onNotify(`Parameter synthesis error: ${msg}`);
      }
      return false;
    } finally {
      setSynthesizingKey((prev) => (prev === key ? null : prev));
    }
  };

  const handleSynthesizeAllParameters = async () => {
    if (!selected || synthesizingAll) return;
    setSynthesizingAll(true);
    setSynthError(null);
    setExpandedParam('all');
    const total = COUNTRY_PARAMETERS.length;
    setSynthProgress({ done: 0, total });
    let succeeded = 0;
    try {
      for (let i = 0; i < total; i++) {
        const meta = COUNTRY_PARAMETERS[i];
        const ok = await handleSynthesizeParameter(meta.key, meta.label, { silent: true });
        if (ok) succeeded++;
        setSynthProgress({ done: i + 1, total });
        if (!ok && i === 0) break;
      }
      onNotify(
        succeeded === total
          ? `Completed AI synthesis for all 15 parameters of ${selected.name}.`
          : `Synthesized ${succeeded} of ${total} parameters for ${selected.name}.`
      );
    } finally {
      setSynthesizingAll(false);
      setSynthesizingKey(null);
      setSynthProgress(null);
    }
  };

  const handleCreateCountry = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newRegion.trim()) return;
    onAddCountry({
      name: newName.trim(),
      isoCode: (newIso.trim() || newName.trim().slice(0, 2)).toUpperCase(),
      region: newRegion.trim(),
      capital: newCapital.trim() || 'Pending',
      lat: Number.isFinite(Number(newLat)) && newLat !== '' ? Number(newLat) : 0,
      lng: Number.isFinite(Number(newLng)) && newLng !== '' ? Number(newLng) : 0,
      overview:
        newOverview.trim() ||
        'Initial country research profile queued for multi-parameter baseline collection.',
    });
    setNewName('');
    setNewIso('');
    setNewRegion('');
    setNewCapital('');
    setNewLat('');
    setNewLng('');
    setNewOverview('');
    setShowNewForm(false);
    onNotify(`Created country profile for ${newName.trim()}.`);
  };

  const handleAddIndicator = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !indLabel.trim() || !indValue.trim()) return;
    onAddIndicator(selected.id, {
      category: indCat,
      label: indLabel.trim(),
      value: indValue.trim(),
      unit: indUnit.trim() || undefined,
      year: indYear.trim() || 'Baseline',
      source: indSource.trim() || 'Analyst entry',
    });
    setIndLabel('');
    setIndValue('');
    setIndUnit('');
    onNotify(`Added indicator "${indLabel.trim()}" to ${selected.name}.`);
  };

  const handleFetchWorldBank = async () => {
    if (!selected) return;
    setLiveLoading(true);
    setLiveError(null);
    try {
      const resp = await fetch(`/api/live/country?iso=${encodeURIComponent(selected.isoCode)}`);
      const data = (await resp.json()) as {
        indicators?: Array<Omit<StatisticalIndicator, 'id'>>;
        error?: string;
      };
      if (!resp.ok || !Array.isArray(data.indicators)) {
        setLiveError(data.error || 'Could not retrieve live World Bank indicators.');
      } else {
        onMergeLiveIndicators(selected.id, data.indicators);
        onNotify(`Fetched ${data.indicators.length} live World Bank indicators for ${selected.name}.`);
      }
    } catch {
      setLiveError('Offline or unable to reach the live World Bank data service.');
    } finally {
      setLiveLoading(false);
    }
  };

  const handleExportCountryPdf = () => {
    if (!selected) return;
    const sections: PdfReportSection[] = [
      {
        heading: 'Country Overview',
        body: [
          `ISO Code: ${selected.isoCode} | Region: ${selected.region} | Capital: ${selected.capital}`,
          `Coordinates: ${selected.lat.toFixed(4)}, ${selected.lng.toFixed(4)} | Status: ${selected.researchStatus}`,
          '',
          selected.overview || 'No overview recorded yet.',
        ].join('\n'),
      },
      {
        heading: '15-Parameter Intelligence Assessment',
        body: COUNTRY_PARAMETERS.map((p) => {
          const entry = selected.parameters[p.key];
          return `${p.label} [${entry.evidenceClass}]\n${entry.notes || 'Pending baseline collection.'}${
            entry.sources ? `\nSources: ${entry.sources}` : ''
          }`;
        }).join('\n\n'),
      },
      {
        heading: `Statistical Indicators (${selected.indicators.length})`,
        body:
          selected.indicators.length > 0
            ? selected.indicators
                .map(
                  (ind) =>
                    `[${ind.category}] ${ind.label}: ${ind.value}${ind.unit ? ` ${ind.unit}` : ''} (${ind.year}) — ${ind.source}`
                )
                .join('\n')
            : 'No statistical indicators recorded.',
      },
      {
        heading: 'Analyst Assessment',
        body: selected.analystAssessment || 'No consolidated analyst assessment recorded yet.',
      },
    ];

    if (countryEvents.length > 0) {
      sections.push({
        heading: `Timeline Events (${countryEvents.length})`,
        body: countryEvents
          .slice(0, 20)
          .map((ev) => `${ev.date} [${ev.category}] ${ev.title}\n${ev.description}`)
          .join('\n\n'),
      });
    }

    downloadReportPdf(
      `meridian-country-${selected.isoCode.toLowerCase()}.pdf`,
      `${selected.name} (${selected.isoCode}) — Country Intelligence Dossier`,
      sections,
      `Meridian Desk · 15-Parameter Country Profile (${selected.region})`
    );
    onNotify(`Downloaded ${selected.name} PDF dossier.`);
  };

  const totalFilledAvg =
    countries.length > 0
      ? (
          countries.reduce(
            (sum, c) =>
              sum + Object.values(c.parameters).filter((p) => Boolean(p?.notes?.trim())).length,
            0
          ) / countries.length
        ).toFixed(1)
      : '0.0';
  const watchedCount = countries.filter((c) => c.watched).length;
  const totalIndicatorsCount = countries.reduce((s, c) => s + c.indicators.length, 0);
  const selectedFilledCount = selected
    ? COUNTRY_PARAMETERS.filter((p) => Boolean(selected.parameters[p.key]?.notes?.trim())).length
    : 0;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
      <SectionMasthead
        kicker="Module 04 · Sovereign Dossiers · 15-Parameter Framework"
        title="Country Intelligence Profiles"
        description="Structured digital dossiers with global coordinate targeting, evidence-classified parameters, statistical indicators, timelines, and analyst assessments."
        actions={
          <button
            type="button"
            onClick={() => setShowNewForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0F4C5C] hover:bg-[#146175] text-white text-xs font-medium whitespace-nowrap transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
            New Country Profile
          </button>
        }
        graphic={
          <WorldCoordinatePlot
            countries={countries}
            pins={pins}
            activeCountryId={selected?.id}
            caption="Global tracked dossier projection"
          />
        }
        metrics={[
          {
            label: 'Tracked Dossiers',
            value: countries.length,
            detail: `${watchedCount} on priority watchlist`,
          },
          {
            label: 'Mean Coverage',
            value: `${totalFilledAvg}/15`,
            detail: 'Parameters populated',
            tone: 'teal',
          },
          {
            label: 'Statistical Indicators',
            value: totalIndicatorsCount,
            detail: 'Macro, energy & trade series',
          },
          {
            label: 'Active Focus',
            value: selected ? selected.isoCode : '—',
            detail: selected ? `${selected.capital} · ${selected.confidenceRating} conf.` : 'Select dossier',
            tone: 'emerald',
          },
        ]}
      />

      {showNewForm && (
        <form
          onSubmit={handleCreateCountry}
          className="bg-white border border-[#E2E6EA] rounded-lg p-5 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-semibold text-slate-900">
              Create Country Dossier
            </h2>
            <button
              type="button"
              onClick={() => setShowNewForm(false)}
              aria-label="Close new country form"
              className="text-slate-400 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <AiAutofillBar
            kind="country"
            placeholder="Country name (e.g. Switzerland, Japan, Brazil)..."
            seedPrompt={newName}
            onNotify={onNotify}
            onFill={(f) => {
              if (typeof f.name === 'string') setNewName(f.name);
              if (typeof f.isoCode === 'string') setNewIso(f.isoCode.toUpperCase().slice(0, 3));
              if (typeof f.region === 'string') setNewRegion(f.region);
              if (typeof f.capital === 'string') setNewCapital(f.capital);
              if (typeof f.lat === 'number' && Number.isFinite(f.lat)) setNewLat(String(f.lat));
              if (typeof f.lng === 'number' && Number.isFinite(f.lng)) setNewLng(String(f.lng));
              if (typeof f.overview === 'string') setNewOverview(f.overview);
            }}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Country name (e.g. Switzerland)"
              aria-label="Country name"
              className="text-sm border border-[#E2E6EA] rounded-md px-3 py-2"
            />
            <input
              type="text"
              maxLength={3}
              value={newIso}
              onChange={(e) => setNewIso(e.target.value)}
              placeholder="ISO code (e.g. CH)"
              aria-label="ISO code"
              className="text-sm font-mono uppercase border border-[#E2E6EA] rounded-md px-3 py-2"
            />
            <input
              type="text"
              required
              value={newRegion}
              onChange={(e) => setNewRegion(e.target.value)}
              placeholder="Region (e.g. Central Europe)"
              aria-label="Region"
              className="text-sm border border-[#E2E6EA] rounded-md px-3 py-2"
            />
            <input
              type="text"
              value={newCapital}
              onChange={(e) => setNewCapital(e.target.value)}
              placeholder="Capital city"
              aria-label="Capital city"
              className="text-sm border border-[#E2E6EA] rounded-md px-3 py-2"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <input
              type="text"
              value={newLat}
              onChange={(e) => setNewLat(e.target.value)}
              placeholder="Latitude (optional)"
              aria-label="Latitude"
              className="text-xs font-mono border border-[#E2E6EA] rounded-md px-3 py-2"
            />
            <input
              type="text"
              value={newLng}
              onChange={(e) => setNewLng(e.target.value)}
              placeholder="Longitude (optional)"
              aria-label="Longitude"
              className="text-xs font-mono border border-[#E2E6EA] rounded-md px-3 py-2"
            />
            <input
              type="text"
              value={newOverview}
              onChange={(e) => setNewOverview(e.target.value)}
              placeholder="Brief country overview..."
              aria-label="Brief overview"
              className="sm:col-span-2 text-sm border border-[#E2E6EA] rounded-md px-3 py-2"
            />
          </div>
          <button
            type="submit"
            className="px-4 py-2 rounded-md bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-xs font-medium"
          >
            Save Profile
          </button>
        </form>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Country List Rail */}
        <aside className="lg:col-span-3 bg-white border border-[#E2E6EA] rounded-lg overflow-hidden">
          <div className="p-3 border-b border-[#E2E6EA]">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter countries..."
                aria-label="Filter countries"
                className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-[#F8F9FA] border border-[#E2E6EA] rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
              />
            </div>
          </div>
          <div className="divide-y divide-[#E2E6EA] max-h-[600px] overflow-y-auto desk-scroll">
            {filtered.map((country) => {
              const isActive = selected?.id === country.id;
              return (
                <button
                  key={country.id}
                  type="button"
                  onClick={() => onSelectCountry(country.id)}
                  className={`w-full text-left px-4 py-3 transition-colors flex items-start justify-between gap-2 ${
                    isActive ? 'bg-[#0F4C5C]/10' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                      <span className="font-mono text-[11px] text-slate-400">{country.isoCode}</span>
                      <span className="truncate">{country.name}</span>
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500 truncate">
                      {country.region} · {country.researchStatus}
                    </p>
                  </div>
                  {country.watched && (
                    <Star className="h-3.5 w-3.5 text-amber-600 fill-amber-500 shrink-0 mt-0.5" />
                  )}
                </button>
              );
            })}
            {filtered.length === 0 && (
              <div className="p-5 text-xs text-slate-500 text-center">No matching countries.</div>
            )}
          </div>
        </aside>

        {/* Active Dossier */}
        {selected && (
          <section className="lg:col-span-9 bg-white border border-[#E2E6EA] rounded-lg overflow-hidden">
            <EditorialPhotoBanner
              photo={getCountryEditorialImage(selected)}
              eyebrow={`${selected.isoCode} · ${selected.region}`}
              title={selected.name}
              subtitle={`Capital: ${selected.capital} · Research Status: ${selected.researchStatus}`}
              metaRight={`${selected.lat.toFixed(2)}°, ${selected.lng.toFixed(2)}°`}
              heightClass="h-44 sm:h-52"
              aiContext={{
                kind: 'country',
                title: `${selected.name} (${selected.capital})`,
                region: selected.region,
                summary: selected.overview.slice(0, 320),
                subjectKey: `country:${selected.id}:${selected.isoCode}`,
              }}
              autoGenerateAi
            />
            <div className="p-5 border-b border-[#E2E6EA] space-y-4">
              <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <h2 className="font-display text-xl font-bold text-slate-900">
                      {selected.name}
                    </h2>
                    <span className="font-mono text-xs text-slate-500">
                      {selected.isoCode} · {selected.region} · Capital: {selected.capital}
                    </span>
                  </div>
                  <p className="text-sm text-slate-600 leading-relaxed max-w-3xl">
                    {selected.overview}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateCountry(selected.id, { watched: !selected.watched })
                    }
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border text-xs font-medium whitespace-nowrap ${
                      selected.watched
                        ? 'border-amber-300 bg-amber-50 text-amber-900'
                        : 'border-[#E2E6EA] bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <Star
                      className={`h-3.5 w-3.5 ${
                        selected.watched ? 'fill-amber-500 text-amber-600' : 'text-slate-400'
                      }`}
                    />
                    {selected.watched ? 'Watching' : 'Watch'}
                  </button>

                  <button
                    type="button"
                    onClick={() => onJumpToMap(selected.lat, selected.lng, selected.name)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#E2E6EA] bg-white hover:bg-slate-50 text-xs font-medium text-slate-800 whitespace-nowrap"
                  >
                    <Compass className="h-3.5 w-3.5 text-[#0F4C5C]" />
                    Open in Atlas
                  </button>

                  {onLaunchInvestigation && (
                    <button
                      type="button"
                      onClick={() => onLaunchInvestigation(selected.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#0F4C5C] bg-[#0F4C5C] hover:bg-[#0A3642] text-xs font-medium text-white whitespace-nowrap"
                    >
                      <Globe className="h-3.5 w-3.5" />
                      Launch Investigation
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={handleExportCountryPdf}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#0F4C5C]/35 bg-[#0F4C5C]/5 hover:bg-[#0F4C5C]/10 text-xs font-semibold text-[#0F4C5C] whitespace-nowrap"
                  >
                    <FileDown className="h-3.5 w-3.5" />
                    PDF Dossier
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      onOpenComms({
                        roomLabel: `${selected.isoCode.toLowerCase()}-country-brief`,
                        initialTab: 'video',
                        initialText: `${selected.name} (${selected.isoCode})\nOverview: ${selected.overview}\nAssessment: ${selected.analystAssessment}`,
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0B1220] hover:bg-slate-800 text-xs font-medium text-white whitespace-nowrap"
                  >
                    <PhoneCall className="h-3.5 w-3.5 text-[#6FD0DF]" />
                    Briefing Call
                  </button>

                  {confirmDeleteId === selected.id ? (
                    <div className="inline-flex items-center gap-1.5 px-2 py-1 rounded-md border border-red-200 bg-red-50">
                      <span className="text-[11px] font-medium text-red-800">Delete?</span>
                      <button
                        type="button"
                        onClick={() => {
                          onDeleteCountry(selected.id);
                          setConfirmDeleteId(null);
                          onNotify(`Deleted country profile: ${selected.name}.`);
                        }}
                        className="px-2 py-0.5 rounded bg-red-600 hover:bg-red-700 text-white text-[11px] font-medium"
                      >
                        Yes
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="px-1.5 py-0.5 rounded text-[11px] text-slate-600 hover:bg-white"
                      >
                        No
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(selected.id)}
                      aria-label={`Delete country ${selected.name}`}
                      title={`Delete ${selected.name}`}
                      className="p-1.5 rounded-md border border-[#E2E6EA] bg-white text-slate-400 hover:text-red-600 hover:border-red-200 hover:bg-red-50 transition-colors"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
              <div>
                <InlineTranslateButton
                  text={`${selected.name}\n\nOverview:\n${selected.overview}\n\nAssessment:\n${selected.analystAssessment}`}
                  label="Translate Dossier Brief"
                  onNotify={onNotify}
                />
              </div>

              {/* Institutional Dossier Telemetry Strip: Coverage Gauge, 6-Domain Radar & Evidence Split */}
              <div className="rounded-lg bg-[#0B1220] border border-[#1E293B] desk-graticule-fine p-4 grid grid-cols-1 md:grid-cols-12 gap-4 items-center text-white">
                <div className="md:col-span-4 flex items-center justify-start">
                  <DonutArcGauge
                    value={selectedFilledCount}
                    max={COUNTRY_PARAMETERS.length}
                    label="Dossier Completeness"
                    sublabel={`${selected.researchStatus} · ${selected.confidenceRating} confidence`}
                    strokeColor="#5EEAD4"
                    dark
                  />
                </div>
                <div className="md:col-span-4 flex items-center justify-center md:border-x md:border-[#1E293B] md:px-3">
                  <RadarHexChart axes={buildCountryRadarAxes(selected)} dark size={146} />
                </div>
                <div className="md:col-span-4 space-y-2">
                  <p className="font-mono text-[10px] text-slate-400">
                    Evidence Distribution ({COUNTRY_PARAMETERS.length} params)
                  </p>
                  <div className="space-y-1.5 text-[11px]">
                    {[
                      { label: 'Verified Fact', count: paramEvidenceCounts?.['Verified fact'] ?? 0, color: '#0F6C7A' },
                      { label: 'Corroborated', count: paramEvidenceCounts?.['Multiple-source corroboration'] ?? 0, color: '#5EEAD4' },
                      { label: 'Single Source', count: paramEvidenceCounts?.['Single-source reporting'] ?? 0, color: '#D97706' },
                      { label: 'Inference', count: paramEvidenceCounts?.['Analytical inference'] ?? 0, color: '#64748B' },
                    ].map((row) => (
                      <div key={row.label} className="space-y-0.5">
                        <div className="flex items-center justify-between text-[10.5px]">
                          <span className="text-slate-300">{row.label}</span>
                          <span className="font-mono tabular-nums text-slate-100">{row.count}</span>
                        </div>
                        <div className="h-1 w-full bg-[#162235] rounded-sm overflow-hidden">
                          <div
                            className="h-full"
                            style={{
                              width: `${(row.count / COUNTRY_PARAMETERS.length) * 100}%`,
                              backgroundColor: row.color,
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#E2E6EA] text-xs">
                <div className="flex flex-wrap items-center gap-4">
                  <label className="flex items-center gap-1.5 text-slate-500">
                    Status
                    <select
                      value={selected.researchStatus}
                      onChange={(e) =>
                        onUpdateCountry(selected.id, {
                          researchStatus: e.target.value as CountryProfile['researchStatus'],
                        })
                      }
                      className="text-xs text-slate-900 bg-[#F8F9FA] border border-[#E2E6EA] rounded px-2 py-1"
                    >
                      <option value="Active">Active</option>
                      <option value="Completed">Completed</option>
                      <option value="Queued">Queued</option>
                    </select>
                  </label>
                  <label className="flex items-center gap-1.5 text-slate-500">
                    Confidence
                    <select
                      value={selected.confidenceRating}
                      onChange={(e) =>
                        onUpdateCountry(selected.id, {
                          confidenceRating: e.target.value as ConfidenceRating,
                        })
                      }
                      className="text-xs text-slate-900 bg-[#F8F9FA] border border-[#E2E6EA] rounded px-2 py-1"
                    >
                      <option value="High">High</option>
                      <option value="Moderate">Moderate</option>
                      <option value="Low">Low</option>
                    </select>
                  </label>
                </div>

                <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                  Updated {selected.updatedAt}
                </span>
              </div>

              <div
                role="tablist"
                aria-label="Country dossier sections"
                className="inline-flex flex-wrap items-center gap-1 bg-[#F1F3F5] p-1 rounded-lg"
              >
                {(
                  [
                    { id: 'parameters', label: '15 Research Parameters' },
                    { id: 'indicators', label: `Indicators (${selected.indicators.length})` },
                    { id: 'risk', label: `Vulnerability${selectedRisk ? ` (${selectedRisk.compositeScore})` : ''}` },
                    { id: 'dependencies', label: 'Dependencies & Forecast' },
                    { id: 'compare', label: 'Compare Countries' },
                    { id: 'timeline', label: `Trends (${countryEvents.length})` },
                    { id: 'assessment', label: 'Assessment' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={dossierTab === t.id}
                    onClick={() => setDossierTab(t.id)}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                      dossierTab === t.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Tab Content */}
            {dossierTab === 'parameters' && (
              <div className="divide-y divide-[#E2E6EA]">
                <div className="px-5 py-3 bg-[#F8F9FA] flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <span>
                    Evidence summary:{' '}
                    <span className="font-mono tabular-nums text-slate-900">
                      {paramEvidenceCounts?.['Verified fact'] ?? 0} verified ·{' '}
                      {paramEvidenceCounts?.['Multiple-source corroboration'] ?? 0} corroborated ·{' '}
                      {paramEvidenceCounts?.['Single-source reporting'] ?? 0} single-source
                    </span>
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={synthesizingAll || synthesizingKey !== null}
                      onClick={() => void handleSynthesizeAllParameters()}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#0F4C5C] hover:bg-[#0A3642] disabled:opacity-60 text-white text-xs font-medium whitespace-nowrap"
                    >
                      {synthesizingAll ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      {synthesizingAll && synthProgress
                        ? `Synthesizing ${synthProgress.done}/${synthProgress.total}...`
                        : 'Synthesize All 15'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpandedParam('all')}
                      className="text-[#0F4C5C] hover:underline font-medium"
                    >
                      Show all 15
                    </button>
                  </div>
                </div>

                {lastSynthParam && (
                  <div className="mx-5 my-3">
                    <AiDraftNotice
                      compact
                      isAiGeneratedFallback
                      onAcceptReview={() => setLastSynthParam(null)}
                    />
                  </div>
                )}

                {synthError && (
                  <div
                    role="alert"
                    className="mx-5 my-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <span>{synthError}</span>
                    <button
                      type="button"
                      onClick={() => setSynthError(null)}
                      aria-label="Dismiss synthesis error"
                      className="text-red-500 hover:text-red-800"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}

                {COUNTRY_PARAMETERS.filter(
                  (p) => expandedParam === 'all' || expandedParam === p.key
                ).map((meta) => {
                  const entry = selected.parameters[meta.key];
                  const isSynth = synthesizingKey === meta.key;
                  return (
                    <div key={meta.key} className="p-5 space-y-2.5">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold text-slate-900">
                          <span className="font-mono text-xs text-[#0F4C5C] mr-2 tabular-nums">
                            {String(meta.index).padStart(2, '0')}
                          </span>
                          {meta.label}
                        </h3>
                        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
                          <button
                            type="button"
                            disabled={synthesizingKey !== null || synthesizingAll}
                            onClick={() => void handleSynthesizeParameter(meta.key, meta.label)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#0F4C5C]/30 bg-white hover:bg-[#0F4C5C]/5 disabled:opacity-60 text-[#0F4C5C] text-xs font-medium whitespace-nowrap"
                          >
                            {isSynth ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Sparkles className="h-3 w-3" />
                            )}
                            {isSynth ? 'Synthesizing...' : 'AI Synthesize'}
                          </button>
                          <select
                            aria-label={`Evidence classification for ${meta.label}`}
                            value={entry.evidenceClass}
                            onChange={(e) =>
                              onUpdateParameter(selected.id, meta.key, {
                                evidenceClass: e.target.value as EvidenceClass,
                              })
                            }
                            className="text-xs border border-[#E2E6EA] bg-[#F8F9FA] rounded px-2.5 py-1 text-slate-700"
                          >
                            {EVIDENCE_CLASSES.map((cls) => (
                              <option key={cls} value={cls}>
                                {cls}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <textarea
                        rows={2}
                        value={entry.notes}
                        onChange={(e) =>
                          onUpdateParameter(selected.id, meta.key, {
                            notes: e.target.value,
                          })
                        }
                        placeholder={`Record structured notes for ${meta.label.toLowerCase()}...`}
                        aria-label={`Notes for ${meta.label}`}
                        className="w-full text-sm text-slate-800 bg-white border border-[#E2E6EA] rounded-md px-3 py-2 leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#0F4C5C] resize-y"
                      />

                      <div className="flex items-center gap-2">
                        <span className="text-[11px] text-slate-400 shrink-0">Sources:</span>
                        <input
                          type="text"
                          value={entry.sources}
                          onChange={(e) =>
                            onUpdateParameter(selected.id, meta.key, {
                              sources: e.target.value,
                            })
                          }
                          placeholder="World Bank, UN Data, OpenStreetMap, report title..."
                          aria-label={`Sources for ${meta.label}`}
                          className="flex-1 text-xs text-slate-600 bg-[#F8F9FA] border border-[#E2E6EA] rounded px-2.5 py-1 focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {dossierTab === 'indicators' && (
              <div className="p-5 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-slate-600">
                    Pull current official indicators live from World Bank Open Data ({selected.isoCode}) or add custom entries below.
                  </p>
                  <button
                    type="button"
                    disabled={liveLoading}
                    onClick={() => void handleFetchWorldBank()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#0F4C5C] text-[#0F4C5C] hover:bg-[#0F4C5C]/5 disabled:opacity-60 text-xs font-medium whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${liveLoading ? 'animate-spin' : ''}`} />
                    {liveLoading ? 'Fetching Live Data...' : 'Fetch Live World Bank Data'}
                  </button>
                </div>
                {liveError && (
                  <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
                    {liveError}
                  </p>
                )}
                <div className="overflow-x-auto border border-[#E2E6EA] rounded-lg">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-[#F8F9FA] border-b border-[#E2E6EA] text-xs font-medium text-slate-500">
                        <th className="py-2.5 px-4">Category</th>
                        <th className="py-2.5 px-4">Indicator</th>
                        <th className="py-2.5 px-4">Value</th>
                        <th className="py-2.5 px-4">Year</th>
                        <th className="py-2.5 px-4">Source</th>
                        <th className="py-2.5 px-4 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E6EA] text-sm">
                      {selected.indicators.map((ind) => (
                        <tr key={ind.id}>
                          <td className="py-2.5 px-4 text-xs text-slate-500">{ind.category}</td>
                          <td className="py-2.5 px-4 font-medium text-slate-900">{ind.label}</td>
                          <td className="py-2.5 px-4 font-mono text-xs text-slate-900 tabular-nums">
                            {ind.value}
                            {ind.unit ? <span className="text-slate-500"> · {ind.unit}</span> : null}
                          </td>
                          <td className="py-2.5 px-4 font-mono text-xs text-slate-600 tabular-nums">
                            {ind.year}
                          </td>
                          <td className="py-2.5 px-4 text-xs text-slate-600">{ind.source}</td>
                          <td className="py-2.5 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => onDeleteIndicator(selected.id, ind.id)}
                              aria-label={`Delete indicator ${ind.label}`}
                              className="p-1 text-slate-400 hover:text-red-600 rounded"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))}
                      {selected.indicators.length === 0 && (
                        <tr>
                          <td colSpan={6} className="py-6 text-center text-xs text-slate-500">
                            No indicators recorded yet for {selected.name}.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>

                <form
                  onSubmit={handleAddIndicator}
                  className="bg-[#F8F9FA] border border-[#E2E6EA] rounded-lg p-4 space-y-3"
                >
                  <h3 className="text-xs font-semibold text-slate-900">Add Statistical Indicator</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    <select
                      value={indCat}
                      onChange={(e) => setIndCat(e.target.value as StatisticalIndicator['category'])}
                      aria-label="Indicator category"
                      className="text-xs bg-white border border-[#E2E6EA] rounded px-2.5 py-2"
                    >
                      {INDICATOR_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      required
                      value={indLabel}
                      onChange={(e) => setIndLabel(e.target.value)}
                      placeholder="Label (e.g. Electricity Access)"
                      aria-label="Indicator label"
                      className="text-xs bg-white border border-[#E2E6EA] rounded px-2.5 py-2"
                    />
                    <input
                      type="text"
                      required
                      value={indValue}
                      onChange={(e) => setIndValue(e.target.value)}
                      placeholder="Value (e.g. 99.8%)"
                      aria-label="Indicator value"
                      className="text-xs font-mono bg-white border border-[#E2E6EA] rounded px-2.5 py-2"
                    />
                    <input
                      type="text"
                      value={indUnit}
                      onChange={(e) => setIndUnit(e.target.value)}
                      placeholder="Unit / qualifier (optional)"
                      aria-label="Indicator unit"
                      className="text-xs bg-white border border-[#E2E6EA] rounded px-2.5 py-2"
                    />
                    <input
                      type="text"
                      value={indYear}
                      onChange={(e) => setIndYear(e.target.value)}
                      placeholder="Year (e.g. 2025)"
                      aria-label="Indicator year"
                      className="text-xs font-mono bg-white border border-[#E2E6EA] rounded px-2.5 py-2"
                    />
                    <input
                      type="text"
                      value={indSource}
                      onChange={(e) => setIndSource(e.target.value)}
                      placeholder="Source citation"
                      aria-label="Indicator source"
                      className="text-xs bg-white border border-[#E2E6EA] rounded px-2.5 py-2"
                    />
                  </div>
                  <button
                    type="submit"
                    className="px-3.5 py-2 rounded bg-[#0F4C5C] hover:bg-[#0A3642] text-white text-xs font-medium"
                  >
                    Add Indicator
                  </button>
                </form>
              </div>
            )}

            {dossierTab === 'timeline' && (
              <div className="p-5 space-y-3">
                {countryEvents.length === 0 ? (
                  <p className="text-sm text-slate-500">
                    No historical timeline events linked to {selected.name} yet. Add events in the
                    Timeline Engine.
                  </p>
                ) : (
                  <div className="divide-y divide-[#E2E6EA] border border-[#E2E6EA] rounded-lg">
                    {countryEvents.map((ev) => (
                      <div key={ev.id} className="p-4 flex flex-col sm:flex-row sm:items-start gap-3">
                        <span className="font-mono text-xs text-[#0F4C5C] tabular-nums shrink-0 w-24">
                          {ev.date}
                        </span>
                        <div className="min-w-0 space-y-1">
                          <p className="text-sm font-semibold text-slate-900">{ev.title}</p>
                          <p className="text-xs text-slate-600 leading-relaxed">{ev.description}</p>
                          <p className="text-[11px] text-slate-500">
                            {ev.category} · {ev.evidenceClass} · Source: {ev.sourceRef}
                          </p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {dossierTab === 'risk' && selectedRisk && (
              <div className="p-5 space-y-5">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="p-4 rounded-lg border border-[#E2E6EA] bg-[#F8F9FA]">
                    <p className="text-[11px] font-medium text-slate-500">Composite Risk Index</p>
                    <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                      {selectedRisk.compositeScore}
                      <span className="text-xs font-normal text-slate-500"> / 100</span>
                    </p>
                    <p className={`text-[11px] font-semibold mt-0.5 ${selectedRisk.riskTier === 'Elevated' ? 'text-red-700' : selectedRisk.riskTier === 'Moderate' ? 'text-amber-700' : 'text-emerald-700'}`}>
                      {selectedRisk.riskTier} Exposure
                    </p>
                  </div>
                  <div className="p-4 rounded-lg border border-[#E2E6EA] bg-[#F8F9FA]">
                    <p className="text-[11px] font-medium text-slate-500">Uncertainty Score</p>
                    <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
                      {selectedRisk.uncertaintyScore}%
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">Lower is higher certainty</p>
                  </div>
                  <div className="p-4 rounded-lg border border-[#E2E6EA] bg-[#F8F9FA]">
                    <p className="text-[11px] font-medium text-slate-500">Evidence Reliability</p>
                    <p className="mt-1 font-mono text-2xl font-bold text-[#0F4C5C] tabular-nums">
                      {selectedRisk.evidenceReliabilityAvg}
                      <span className="text-xs font-normal text-slate-500"> / 100</span>
                    </p>
                    <p className="text-[11px] text-slate-500 mt-0.5">Across 15 parameters</p>
                  </div>
                  <div className="p-4 rounded-lg border border-[#E2E6EA] bg-[#F8F9FA]">
                    <p className="text-[11px] font-medium text-slate-500">Source Freshness</p>
                    <p className="mt-1 font-mono text-sm font-semibold text-emerald-700 tabular-nums">
                      {selectedRisk.freshnessCounts.Fresh} Fresh · {selectedRisk.freshnessCounts.Aging} Aging
                    </p>
                    <p className="font-mono text-[11px] text-amber-700 tabular-nums mt-0.5">
                      {selectedRisk.freshnessCounts.Stale} Stale · {selectedRisk.freshnessCounts.Undated} Undated
                    </p>
                  </div>
                </div>

                <div className="space-y-3">
                  <h3 className="font-display text-sm font-semibold text-slate-900">
                    6-Axis Vulnerability Breakdown
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {selectedRisk.axes.map((axis) => (
                      <div key={axis.axis} className="p-3.5 rounded-lg border border-[#E2E6EA] space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-900">{axis.axis}</span>
                          <span className="font-mono font-semibold tabular-nums text-slate-700">
                            {axis.score} / 100
                          </span>
                        </div>
                        <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${axis.score >= 65 ? 'bg-red-600' : axis.score >= 46 ? 'bg-amber-500' : 'bg-emerald-600'}`}
                            style={{ width: `${axis.score}%` }}
                          />
                        </div>
                        <p className="text-[11px] text-slate-500">{axis.detail}</p>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="p-4 rounded-lg border border-amber-200 bg-amber-50/60 space-y-1.5">
                  <h3 className="text-xs font-semibold text-amber-900">Key Uncertainty Drivers</h3>
                  <ul className="list-disc pl-4 space-y-1 text-xs text-amber-900/90">
                    {selectedRisk.uncertaintyDrivers.map((d, idx) => (
                      <li key={idx}>{d}</li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            {dossierTab === 'dependencies' && selectedAdvanced && (
              <div className="p-5 space-y-6">
                {/* Dependency & Regional Influence Scores */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div className="p-4 rounded-lg border border-[#E2E6EA] bg-[#F8F9FA] space-y-2">
                    <p className="text-[11px] font-medium text-slate-500">Economic Dependency</p>
                    <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                      {selectedAdvanced.economicDependency.score}
                      <span className="text-xs font-normal text-slate-500"> / 100</span>
                    </p>
                    <p className="text-[11px] font-semibold text-[#0F4C5C]">
                      {selectedAdvanced.economicDependency.band} Reliance
                    </p>
                    <ul className="text-[11px] text-slate-600 list-disc pl-4 space-y-0.5">
                      {selectedAdvanced.economicDependency.drivers.map((d, i) => (
                        <li key={i}>{d}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="p-4 rounded-lg border border-[#E2E6EA] bg-[#F8F9FA] space-y-2">
                    <p className="text-[11px] font-medium text-slate-500">Infrastructure Dependency</p>
                    <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                      {selectedAdvanced.infrastructureDependency.score}
                      <span className="text-xs font-normal text-slate-500"> / 100</span>
                    </p>
                    <p className="text-[11px] font-semibold text-amber-700">
                      {selectedAdvanced.infrastructureDependency.band} Exposure
                    </p>
                    <ul className="text-[11px] text-slate-600 list-disc pl-4 space-y-0.5">
                      {selectedAdvanced.infrastructureDependency.drivers.map((d, i) => (
                        <li key={i}>{d}</li>
                      ))}
                    </ul>
                  </div>

                  <div className="p-4 rounded-lg border border-[#E2E6EA] bg-[#F8F9FA] space-y-2">
                    <p className="text-[11px] font-medium text-slate-500">Regional Influence</p>
                    <p className="font-mono text-2xl font-bold text-[#0F4C5C] tabular-nums">
                      {selectedAdvanced.regionalInfluence.score}
                      <span className="text-xs font-normal text-slate-500"> / 100</span>
                    </p>
                    <p className="text-[11px] font-semibold text-emerald-700">
                      {selectedAdvanced.regionalInfluence.tier} Tier
                    </p>
                    <p className="text-[11px] text-slate-600 leading-relaxed">
                      {selectedAdvanced.regionalInfluence.summary}
                    </p>
                  </div>
                </div>

                {/* Trade Relationship Mapping & Strategic Chokepoints */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="border border-[#E2E6EA] rounded-lg overflow-hidden">
                    <div className="px-4 py-2.5 bg-[#F8F9FA] border-b border-[#E2E6EA]">
                      <h3 className="text-xs font-semibold text-slate-900">
                        Trade Relationship Mapping
                      </h3>
                    </div>
                    <div className="divide-y divide-[#E2E6EA]">
                      {selectedAdvanced.tradePartners.map((tp, idx) => (
                        <div key={idx} className="px-4 py-2.5 text-xs flex items-start justify-between gap-2">
                          <div>
                            <p className="font-semibold text-slate-900">{tp.partner}</p>
                            <p className="text-slate-500">{tp.relationship} · {tp.sector}</p>
                          </div>
                          <span className="text-[10px] font-mono text-[#0F4C5C] shrink-0">
                            {tp.evidence}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="border border-[#E2E6EA] rounded-lg overflow-hidden">
                    <div className="px-4 py-2.5 bg-[#F8F9FA] border-b border-[#E2E6EA]">
                      <h3 className="text-xs font-semibold text-slate-900">
                        Strategic Chokepoint Analysis
                      </h3>
                    </div>
                    <div className="divide-y divide-[#E2E6EA]">
                      {selectedAdvanced.strategicChokepoints.map((cp, idx) => (
                        <div key={idx} className="px-4 py-2.5 text-xs space-y-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <p className="font-semibold text-slate-900">{cp.name}</p>
                            <span
                              className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                                cp.exposure === 'High'
                                  ? 'bg-red-50 text-red-700'
                                  : cp.exposure === 'Moderate'
                                  ? 'bg-amber-50 text-amber-700'
                                  : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {cp.exposure}
                            </span>
                          </div>
                          <p className="text-slate-600">{cp.note}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Forecasting with Uncertainty Ranges */}
                <div className="space-y-3">
                  <h3 className="font-display text-sm font-semibold text-slate-900">
                    Forecasting with Uncertainty Ranges (Low / Base / High)
                  </h3>
                  <div className="space-y-3">
                    {selectedAdvanced.forecastsWithRanges.map((fc, idx) => (
                      <div key={idx} className="p-4 rounded-lg border border-[#E2E6EA] bg-white space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div>
                            <span className="font-semibold text-slate-900">{fc.domain}</span>
                            <span className="text-slate-400 ml-2 font-mono">{fc.horizon}</span>
                          </div>
                          <span className="font-mono text-slate-700 tabular-nums">
                            Low <strong>{fc.lowBound}</strong> · Base <strong className="text-[#0F4C5C]">{fc.baseCase}</strong> · High <strong>{fc.highBound}</strong> {fc.unit} ({fc.confidence} conf.)
                          </span>
                        </div>
                        <div className="relative h-3 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="absolute top-0 bottom-0 bg-[#0F4C5C]/25 rounded-full"
                            style={{
                              left: `${fc.lowBound}%`,
                              width: `${Math.max(4, fc.highBound - fc.lowBound)}%`,
                            }}
                          />
                          <div
                            className="absolute top-0 bottom-0 w-1.5 bg-[#0F4C5C] rounded-full"
                            style={{ left: `calc(${fc.baseCase}% - 3px)` }}
                          />
                        </div>
                        <p className="text-[11px] text-slate-500">{fc.rationale}</p>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Historical Trajectory Summary */}
                {selectedAdvanced.historicalTrends.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="font-display text-sm font-semibold text-slate-900">
                      Historical Trend Signals
                    </h3>
                    <div className="border border-[#E2E6EA] rounded-lg divide-y divide-[#E2E6EA]">
                      {selectedAdvanced.historicalTrends.map((ht, idx) => (
                        <div key={idx} className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="font-mono text-slate-500 shrink-0">{ht.date}</span>
                            <span className="font-medium text-slate-900 truncate">{ht.title}</span>
                          </div>
                          <span
                            className={`text-[10px] font-semibold px-2 py-0.5 rounded ${
                              ht.trajectory === 'Escalating'
                                ? 'bg-red-50 text-red-700'
                                : ht.trajectory === 'Constructive'
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {ht.trajectory}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {dossierTab === 'compare' && (
              <div className="p-5 space-y-4">
                <div className="space-y-2">
                  <h3 className="font-display text-sm font-semibold text-slate-900">
                    Country Comparison Engine (select up to 4 countries)
                  </h3>
                  <div className="flex flex-wrap gap-1.5">
                    {countries.map((c) => {
                      const active = compareIds.includes(c.id);
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => toggleCompareId(c.id)}
                          className={`px-2.5 py-1 rounded-md border text-xs font-medium transition-colors ${
                            active
                              ? 'border-[#0F4C5C] bg-[#0F4C5C] text-white'
                              : 'border-[#E2E6EA] bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {c.isoCode} · {c.name}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="overflow-x-auto border border-[#E2E6EA] rounded-lg">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead className="bg-[#F8F9FA] border-b border-[#E2E6EA]">
                      <tr>
                        <th className="py-2.5 px-3 font-semibold text-slate-700 min-w-[140px]">Metric</th>
                        {countries
                          .filter((c) => compareIds.includes(c.id))
                          .map((c) => (
                            <th key={c.id} className="py-2.5 px-3 font-semibold text-slate-900 min-w-[160px]">
                              {c.name} ({c.isoCode})
                            </th>
                          ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E6EA]">
                      {(() => {
                        const chosen = countries.filter((c) => compareIds.includes(c.id));
                        const risks = chosen.map((c) => computeCountryRiskProfile(c, timelineEvents, riskDependencies));
                        return (
                          <>
                            <tr>
                              <td className="py-2.5 px-3 font-medium text-slate-600">Composite Risk</td>
                              {risks.map((r) => (
                                <td key={r.countryId} className="py-2.5 px-3 font-mono tabular-nums font-semibold text-slate-900">
                                  {r.compositeScore}/100 ({r.riskTier})
                                </td>
                              ))}
                            </tr>
                            <tr>
                              <td className="py-2.5 px-3 font-medium text-slate-600">Evidence Reliability</td>
                              {risks.map((r) => (
                                <td key={r.countryId} className="py-2.5 px-3 font-mono tabular-nums text-[#0F4C5C] font-semibold">
                                  {r.evidenceReliabilityAvg}/100
                                </td>
                              ))}
                            </tr>
                            <tr>
                              <td className="py-2.5 px-3 font-medium text-slate-600">Uncertainty Score</td>
                              {risks.map((r) => (
                                <td key={r.countryId} className="py-2.5 px-3 font-mono tabular-nums text-slate-700">
                                  {r.uncertaintyScore}%
                                </td>
                              ))}
                            </tr>
                            <tr>
                              <td className="py-2.5 px-3 font-medium text-slate-600">Analyst Confidence</td>
                              {chosen.map((c) => (
                                <td key={c.id} className="py-2.5 px-3 text-slate-800">{c.confidenceRating}</td>
                              ))}
                            </tr>
                            <tr>
                              <td className="py-2.5 px-3 font-medium text-slate-600">Indicators Logged</td>
                              {chosen.map((c) => (
                                <td key={c.id} className="py-2.5 px-3 font-mono tabular-nums text-slate-700">
                                  {c.indicators.length}
                                </td>
                              ))}
                            </tr>
                            <tr>
                              <td className="py-2.5 px-3 font-medium text-slate-600 align-top">Energy Security</td>
                              {chosen.map((c) => (
                                <td key={c.id} className="py-2.5 px-3 text-slate-600 leading-relaxed">
                                  {(c.parameters.energy.notes || 'Pending research.').slice(0, 140)}
                                </td>
                              ))}
                            </tr>
                            <tr>
                              <td className="py-2.5 px-3 font-medium text-slate-600 align-top">Trade &amp; Maritime</td>
                              {chosen.map((c) => (
                                <td key={c.id} className="py-2.5 px-3 text-slate-600 leading-relaxed">
                                  {(c.parameters.trade.notes || 'Pending research.').slice(0, 140)}
                                </td>
                              ))}
                            </tr>
                          </>
                        );
                      })()}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {dossierTab === 'assessment' && (
              <div className="p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pb-2 border-b border-[#E2E6EA]">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
                      <Sparkles className="h-4 w-4 text-[#0F4C5C]" />
                      Strategic Intelligence Briefing &amp; Assessment
                    </h3>
                    <p className="text-xs text-slate-500">
                      Synthesize comprehensive geopolitical, infrastructure, and forward-looking outlook for {selected.name}.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleGenerateCountryBrief}
                    disabled={briefLoading}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0F4C5C] hover:bg-[#0A3642] disabled:opacity-50 text-white text-xs font-semibold shadow-xs transition-colors whitespace-nowrap self-start sm:self-auto"
                  >
                    {briefLoading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    <span>{briefLoading ? 'Generating In-Depth Brief...' : 'Generate AI Strategic Briefing'}</span>
                  </button>
                </div>

                {briefError && (
                  <p role="alert" className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-2.5">
                    {briefError}
                  </p>
                )}

                {briefResult && (
                  <div className="p-4 rounded-xl border border-teal-200 bg-teal-50/40 space-y-3 text-xs">
                    <AiDraftNotice compact isAiGeneratedFallback />
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-[#0F4C5C] uppercase tracking-wide text-[10px] bg-teal-100 px-2 py-0.5 rounded">
                          AI Executive Synthesis
                        </span>
                        <span className="font-mono text-slate-500 text-[10px]">
                          Confidence: <strong className="text-slate-900">{briefResult.analystConfidence}</strong>
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const text = `${briefResult.executiveSummary}\n\nStrategic Outlook:\n${briefResult.strategicOutlook}\n\nKey Vulnerabilities:\n${briefResult.geopoliticalVulnerabilities.join('\n')}\n\nCritical Infrastructure:\n${briefResult.criticalInfrastructure}\n\nDiplomatic & Security Stance:\n${briefResult.diplomaticSecurityStance}\n\nEarly Warning Watchpoints:\n${briefResult.keyWatchpoints.join('\n')}`;
                          void navigator.clipboard.writeText(text);
                          setCopiedBrief(true);
                          setTimeout(() => setCopiedBrief(false), 2000);
                          onNotify('Copied full country briefing to clipboard.');
                        }}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-[#0F4C5C] hover:underline"
                      >
                        {copiedBrief ? <Check className="h-3 w-3 text-emerald-600" /> : <Copy className="h-3 w-3" />}
                        <span>{copiedBrief ? 'Copied' : 'Copy Brief'}</span>
                      </button>
                    </div>

                    <div>
                      <p className="font-semibold text-slate-900 text-xs mb-1">Executive Summary</p>
                      <p className="text-slate-700 leading-relaxed text-xs">{briefResult.executiveSummary}</p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                      <div className="bg-white p-3 rounded-lg border border-teal-100 space-y-1">
                        <p className="font-semibold text-slate-900 text-[11px] flex items-center gap-1">
                          <ShieldAlert className="h-3.5 w-3.5 text-amber-600" />
                          Key Geopolitical Vulnerabilities
                        </p>
                        <ul className="list-disc list-inside text-[11px] text-slate-700 space-y-0.5">
                          {briefResult.geopoliticalVulnerabilities.map((v, idx) => (
                            <li key={idx}>{v}</li>
                          ))}
                        </ul>
                      </div>

                      <div className="bg-white p-3 rounded-lg border border-teal-100 space-y-1">
                        <p className="font-semibold text-slate-900 text-[11px] flex items-center gap-1">
                          <Compass className="h-3.5 w-3.5 text-[#0F4C5C]" />
                          Early Warning Watchpoints
                        </p>
                        <ul className="list-disc list-inside text-[11px] text-slate-700 space-y-0.5">
                          {briefResult.keyWatchpoints.map((w, idx) => (
                            <li key={idx}>{w}</li>
                          ))}
                        </ul>
                      </div>
                    </div>

                    <p className="text-[10px] text-slate-500 italic pt-0.5">
                      Analytical Rationale: {briefResult.confidenceRationale}
                    </p>
                  </div>
                )}

                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-900" htmlFor="country-overview-ed">
                    Country Overview
                  </label>
                  <textarea
                    id="country-overview-ed"
                    rows={3}
                    value={selected.overview}
                    onChange={(e) =>
                      onUpdateCountry(selected.id, { overview: e.target.value })
                    }
                    className="w-full text-sm border border-[#E2E6EA] rounded-md px-3 py-2 leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-slate-900" htmlFor="country-assess-ed">
                    Analyst Assessment &amp; Strategic Outlook
                  </label>
                  <textarea
                    id="country-assess-ed"
                    rows={5}
                    value={selected.analystAssessment}
                    onChange={(e) =>
                      onUpdateCountry(selected.id, { analystAssessment: e.target.value })
                    }
                    className="w-full text-sm border border-[#E2E6EA] rounded-md px-3 py-2 leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]"
                  />
                </div>
                <div className="p-4 bg-[#F8F9FA] border border-[#E2E6EA] rounded-lg grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                  {EVIDENCE_CLASSES.map((cls) => (
                    <div key={cls}>
                      <p className="text-slate-500">{cls}</p>
                      <p className="font-mono text-base font-semibold text-slate-900 tabular-nums">
                        {paramEvidenceCounts?.[cls] ?? 0}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
